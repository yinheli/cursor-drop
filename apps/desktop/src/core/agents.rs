use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, Weak};
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;
use tokio::sync::watch;

use super::focus::clean_text;

pub(crate) const MAX_AGENTS: usize = 128;
const MAX_PROVIDERS: usize = 8;
const MAX_PROVIDER_ID_CHARS: usize = 32;
const MAX_PROVIDER_NAME_CHARS: usize = 40;
const MAX_AGENT_ID_CHARS: usize = 256;
const MAX_SPACE_CHARS: usize = 120;
const MAX_TAB_CHARS: usize = 80;
const MAX_TITLE_CHARS: usize = 160;
const MAX_APP_CHARS: usize = 80;
const MAX_MACHINE_CHARS: usize = 64;
const RECONCILE_INTERVAL: Duration = Duration::from_secs(30);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum AgentStatus {
    Blocked,
    Working,
    Done,
    Idle,
    Unknown,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct AgentProviderInfo {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) active: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct AgentPanel {
    pub(crate) provider: String,
    pub(crate) id: String,
    pub(crate) space: String,
    pub(crate) tab: String,
    pub(crate) title: String,
    pub(crate) app: String,
    pub(crate) machine: String,
    pub(crate) status: AgentStatus,
    pub(crate) since: Option<u64>,
    pub(crate) focused: bool,
    pub(crate) zoomed: bool,
    pub(crate) ssh: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
pub(crate) struct AgentSnapshot {
    pub(crate) providers: Vec<AgentProviderInfo>,
    pub(crate) agents: Vec<AgentPanel>,
}

impl AgentSnapshot {
    pub(crate) fn is_empty(&self) -> bool {
        self.providers.is_empty() && self.agents.is_empty()
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct RawAgent {
    pub(crate) id: String,
    pub(crate) space: String,
    pub(crate) tab: String,
    pub(crate) title: String,
    pub(crate) app: String,
    pub(crate) machine: String,
    pub(crate) status: AgentStatus,
    pub(crate) since: Option<u64>,
    pub(crate) focused: bool,
    pub(crate) zoomed: bool,
    pub(crate) ssh: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum AgentFocusError {
    NotFound,
    Failed(String),
    CannotZoom,
    ZoomFailed(String),
}

impl AgentFocusError {
    pub(crate) fn code(&self) -> &'static str {
        match self {
            Self::NotFound => "agent_not_found",
            Self::Failed(_) => "focus_failed",
            Self::CannotZoom => "cannot_zoom",
            Self::ZoomFailed(_) => "zoom_failed",
        }
    }

    pub(crate) fn message(&self) -> &'static str {
        match self {
            Self::NotFound => "Agent is no longer available",
            Self::Failed(_) => "Failed to focus the agent",
            Self::CannotZoom => "This agent's pane cannot be maximized",
            Self::ZoomFailed(_) => "Failed to toggle pane maximization",
        }
    }

    pub(crate) fn detail(&self) -> Option<&str> {
        match self {
            Self::Failed(detail) | Self::ZoomFailed(detail) if !detail.is_empty() => {
                Some(detail.as_str())
            }
            _ => None,
        }
    }
}

pub(crate) type AgentWake = Arc<dyn Fn() + Send + Sync>;

pub(crate) trait AgentWatchHandle: Send + Sync {
    fn stop(self: Box<Self>);
}

struct NoopAgentWatch;

impl AgentWatchHandle for NoopAgentWatch {
    fn stop(self: Box<Self>) {}
}

pub(crate) trait AgentProvider: Send + Sync + 'static {
    fn id(&self) -> &'static str;
    fn name(&self) -> &'static str;
    fn active(&self) -> bool {
        true
    }
    fn read(&self) -> Option<Vec<RawAgent>>;
    fn focus(&self, agent_id: &str) -> Result<(), AgentFocusError>;
    fn toggle_zoom(&self, _agent_id: &str) -> Result<(), AgentFocusError> {
        Err(AgentFocusError::CannotZoom)
    }
    fn watch(&self, _wake: AgentWake) -> Box<dyn AgentWatchHandle> {
        Box::new(NoopAgentWatch)
    }
}

pub(crate) fn valid_provider_id(value: &str) -> bool {
    let len = value.chars().count();
    (1..=MAX_PROVIDER_ID_CHARS).contains(&len)
        && value
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
}

pub(crate) fn valid_agent_id(value: &str) -> bool {
    let len = value.chars().count();
    (1..=MAX_AGENT_ID_CHARS).contains(&len)
        && !value.trim().is_empty()
        && !value.chars().any(char::is_control)
}

struct AgentWakeSignal {
    pending: Mutex<bool>,
    ready: Condvar,
}

impl AgentWakeSignal {
    fn new() -> Self {
        Self {
            pending: Mutex::new(false),
            ready: Condvar::new(),
        }
    }

    fn notify(&self) {
        let mut pending = self
            .pending
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        *pending = true;
        self.ready.notify_all();
    }

    fn wait(&self, timeout: Duration, stop: &AtomicBool) {
        let pending = self
            .pending
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        let (mut pending, _) = self
            .ready
            .wait_timeout_while(pending, timeout, |pending| {
                !*pending && !stop.load(Ordering::SeqCst)
            })
            .unwrap_or_else(|error| error.into_inner());
        *pending = false;
    }
}

struct AgentServiceInner {
    subscribers: usize,
    generation: u64,
    latest: AgentSnapshot,
    stop: Option<Arc<AtomicBool>>,
    wake: Option<Arc<AgentWakeSignal>>,
    watches: Vec<Box<dyn AgentWatchHandle>>,
}

pub(crate) struct AgentService {
    providers: Vec<Arc<dyn AgentProvider>>,
    notify: watch::Sender<u64>,
    inner: Mutex<AgentServiceInner>,
}

pub(crate) struct AgentSubscription {
    service: Arc<AgentService>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|error| error.into_inner())
}

impl AgentService {
    pub(crate) fn new(mut providers: Vec<Arc<dyn AgentProvider>>) -> Arc<Self> {
        providers.truncate(MAX_PROVIDERS);
        Arc::new(Self {
            providers,
            notify: watch::Sender::new(0),
            inner: Mutex::new(AgentServiceInner {
                subscribers: 0,
                generation: 0,
                latest: AgentSnapshot::default(),
                stop: None,
                wake: None,
                watches: Vec::new(),
            }),
        })
    }

    fn read_states(&self) -> Vec<(AgentProviderInfo, Option<Vec<RawAgent>>)> {
        self.providers
            .iter()
            .map(|provider| {
                let info = AgentProviderInfo {
                    id: clean_text(provider.id(), MAX_PROVIDER_ID_CHARS),
                    name: clean_text(provider.name(), MAX_PROVIDER_NAME_CHARS),
                    active: provider.active(),
                };
                (info, provider.read())
            })
            .collect()
    }

    fn store_states(
        &self,
        generation: u64,
        states: Vec<(AgentProviderInfo, Option<Vec<RawAgent>>)>,
    ) {
        {
            let mut inner = lock(&self.inner);
            if inner.generation != generation || inner.subscribers == 0 {
                return;
            }
            let snapshot = build_snapshot(states);
            if snapshot == inner.latest {
                return;
            }
            inner.latest = snapshot;
        }
        self.notify.send_modify(|generation| {
            *generation = generation.wrapping_add(1);
        });
    }

    fn reload(&self, generation: u64) {
        let states = self.read_states();
        self.store_states(generation, states);
    }

    pub(crate) fn subscribe(self: &Arc<Self>) -> AgentSubscription {
        let started = {
            let mut inner = lock(&self.inner);
            inner.subscribers += 1;
            if inner.subscribers == 1 {
                inner.generation = inner.generation.wrapping_add(1);
                let generation = inner.generation;
                let stop = Arc::new(AtomicBool::new(false));
                let wake = Arc::new(AgentWakeSignal::new());
                inner.stop = Some(Arc::clone(&stop));
                inner.wake = Some(Arc::clone(&wake));
                Some((generation, stop, wake))
            } else {
                None
            }
        };
        if let Some((generation, stop, wake)) = started {
            let weak = Arc::downgrade(self);
            let wake_callback: AgentWake = Arc::new(move || {
                if let Some(service) = weak.upgrade() {
                    service.refresh();
                }
            });
            let mut watches: Vec<Box<dyn AgentWatchHandle>> = self
                .providers
                .iter()
                .map(|provider| provider.watch(Arc::clone(&wake_callback)))
                .collect();
            let stored = {
                let mut inner = lock(&self.inner);
                if inner.generation == generation && inner.subscribers > 0 {
                    inner.watches.append(&mut watches);
                    true
                } else {
                    false
                }
            };
            if stored {
                self.reload(generation);
                let weak = Arc::downgrade(self);
                let _ = std::thread::Builder::new()
                    .name("cursordrop-agents".to_string())
                    .spawn(move || agent_watch_loop(weak, generation, stop, wake));
            } else {
                for handle in watches {
                    handle.stop();
                }
            }
        }
        AgentSubscription {
            service: Arc::clone(self),
        }
    }

    fn unsubscribe(&self) {
        let (wake, watches) = {
            let mut inner = lock(&self.inner);
            inner.subscribers = inner.subscribers.saturating_sub(1);
            if inner.subscribers == 0 {
                inner.generation = inner.generation.wrapping_add(1);
                inner.latest = AgentSnapshot::default();
                if let Some(stop) = inner.stop.take() {
                    stop.store(true, Ordering::SeqCst);
                }
                (inner.wake.take(), std::mem::take(&mut inner.watches))
            } else {
                (None, Vec::new())
            }
        };
        if let Some(wake) = wake {
            wake.notify();
        }
        for handle in watches {
            handle.stop();
        }
    }

    pub(crate) fn refresh(&self) {
        let wake = lock(&self.inner).wake.clone();
        if let Some(wake) = wake {
            wake.notify();
        }
    }

    pub(crate) fn focus(&self, provider_id: &str, agent_id: &str) -> Result<(), AgentFocusError> {
        let Some(provider) = self.providers.iter().find(|p| p.id() == provider_id) else {
            return Err(AgentFocusError::NotFound);
        };
        provider.focus(agent_id)
    }

    pub(crate) fn toggle_zoom(
        &self,
        provider_id: &str,
        agent_id: &str,
    ) -> Result<(), AgentFocusError> {
        let Some(provider) = self.providers.iter().find(|p| p.id() == provider_id) else {
            return Err(AgentFocusError::NotFound);
        };
        provider.toggle_zoom(agent_id)
    }

    fn snapshot(&self) -> AgentSnapshot {
        lock(&self.inner).latest.clone()
    }

    pub(crate) fn generation_receiver(&self) -> watch::Receiver<u64> {
        self.notify.subscribe()
    }
}

impl AgentSubscription {
    pub(crate) fn snapshot(&self) -> AgentSnapshot {
        self.service.snapshot()
    }
}

impl Drop for AgentSubscription {
    fn drop(&mut self) {
        self.service.unsubscribe();
    }
}

fn agent_watch_loop(
    service: Weak<AgentService>,
    generation: u64,
    stop: Arc<AtomicBool>,
    wake: Arc<AgentWakeSignal>,
) {
    loop {
        if stop.load(Ordering::SeqCst) {
            break;
        }
        wake.wait(RECONCILE_INTERVAL, &stop);
        if stop.load(Ordering::SeqCst) {
            break;
        }
        let Some(service) = service.upgrade() else {
            break;
        };
        service.reload(generation);
    }
}

fn build_snapshot(states: Vec<(AgentProviderInfo, Option<Vec<RawAgent>>)>) -> AgentSnapshot {
    let mut snapshot = AgentSnapshot::default();
    let mut seen: HashSet<(String, String)> = HashSet::new();

    for (info, agents) in states {
        let Some(agents) = agents else {
            continue;
        };
        if snapshot.providers.len() >= MAX_PROVIDERS {
            break;
        }
        snapshot.providers.push(info.clone());
        for raw in agents {
            if snapshot.agents.len() >= MAX_AGENTS {
                break;
            }
            if !valid_agent_id(&raw.id) {
                continue;
            }
            let key = (info.id.clone(), raw.id.clone());
            if !seen.insert(key) {
                continue;
            }
            snapshot.agents.push(AgentPanel {
                provider: info.id.clone(),
                id: raw.id,
                space: clean_text(&raw.space, MAX_SPACE_CHARS),
                tab: clean_text(&raw.tab, MAX_TAB_CHARS),
                title: clean_text(&raw.title, MAX_TITLE_CHARS),
                app: clean_text(&raw.app, MAX_APP_CHARS),
                machine: clean_text(&raw.machine, MAX_MACHINE_CHARS),
                status: raw.status,
                since: raw.since.filter(|since| *since > 0),
                focused: raw.focused,
                zoomed: raw.zoomed,
                ssh: clean_text(&raw.ssh, MAX_MACHINE_CHARS),
            });
        }
    }
    snapshot
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct AppTerminal {
    space: String,
    tab: String,
    machine: String,
    title: String,
    app: String,
    pane: String,
    status: AgentStatus,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
struct AppCache {
    focused: Option<String>,
    order: Vec<String>,
    terminals: HashMap<String, AppTerminal>,
    zoomed_panes: HashSet<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct CoreTerminalInfo {
    status_ms: Option<u64>,
    ssh: String,
}

#[derive(Default)]
struct HerdrCache {
    app: Option<AppCache>,
    app_version: u64,
    core_status: Option<HashMap<String, CoreTerminalInfo>>,
    snapshot: Option<Vec<RawAgent>>,
}

pub(crate) struct HerdrAgentProvider {
    cache: Mutex<Option<Arc<Mutex<HerdrCache>>>>,
}

impl HerdrAgentProvider {
    pub(crate) fn new() -> Self {
        Self {
            cache: Mutex::new(None),
        }
    }
}

impl AgentProvider for HerdrAgentProvider {
    fn id(&self) -> &'static str {
        "herdr"
    }

    fn name(&self) -> &'static str {
        "Herdr"
    }

    fn active(&self) -> bool {
        herdr_is_frontmost()
    }

    fn read(&self) -> Option<Vec<RawAgent>> {
        let cache = lock(&self.cache).clone()?;
        lock(&cache).snapshot.clone()
    }

    fn focus(&self, agent_id: &str) -> Result<(), AgentFocusError> {
        let Some(status) = super::focus::herdr::query("status") else {
            return Err(AgentFocusError::NotFound);
        };
        let Some(listing) = super::focus::herdr::query("ls") else {
            return Err(AgentFocusError::NotFound);
        };
        if !parse_herdr_agents(&status, &listing)
            .iter()
            .any(|agent| agent.id == agent_id)
        {
            return Err(AgentFocusError::NotFound);
        }
        activate_herdr()?;
        let response = super::focus::herdr::command(
            "agent.focus",
            &serde_json::json!({ "terminal": agent_id }),
        )
        .map_err(AgentFocusError::Failed)?;
        if response.get("ok").and_then(Value::as_bool) != Some(true) {
            let detail = response
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("Herdr rejected the focus request")
                .to_string();
            return Err(AgentFocusError::Failed(detail));
        }
        if let Some(cache) = lock(&self.cache).clone()
            && let Some(app) = read_app_cache()
        {
            store_app_cache(&cache, Some(app));
        }
        Ok(())
    }

    fn toggle_zoom(&self, agent_id: &str) -> Result<(), AgentFocusError> {
        let Some(status) = super::focus::herdr::query("status") else {
            return Err(AgentFocusError::NotFound);
        };
        let Some(listing) = super::focus::herdr::query("ls") else {
            return Err(AgentFocusError::NotFound);
        };
        if !parse_herdr_agents(&status, &listing)
            .iter()
            .any(|agent| agent.id == agent_id)
        {
            return Err(AgentFocusError::NotFound);
        }
        let Some(target) = find_herdr_zoom_target(&listing, agent_id) else {
            return Err(AgentFocusError::CannotZoom);
        };
        if target.pane.is_empty() || target.tab_terminals < 2 {
            return Err(AgentFocusError::CannotZoom);
        }
        activate_herdr()?;
        let focus_response = super::focus::herdr::command(
            "agent.focus",
            &serde_json::json!({ "terminal": agent_id }),
        )
        .map_err(AgentFocusError::Failed)?;
        if focus_response.get("ok").and_then(Value::as_bool) != Some(true) {
            let detail = focus_response
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("Herdr rejected the focus request")
                .to_string();
            return Err(AgentFocusError::Failed(detail));
        }
        let zoom_response =
            super::focus::herdr::command("pane.zoom", &serde_json::json!({ "pane": target.pane }))
                .map_err(AgentFocusError::ZoomFailed)?;
        if zoom_response.get("ok").and_then(Value::as_bool) != Some(true) {
            let detail = zoom_response
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("Herdr rejected the pane zoom request")
                .to_string();
            return Err(AgentFocusError::ZoomFailed(detail));
        }
        if let Some(cache) = lock(&self.cache).clone()
            && let Some(app) = read_app_cache()
        {
            store_app_cache(&cache, Some(app));
        }
        Ok(())
    }

    fn watch(&self, wake: AgentWake) -> Box<dyn AgentWatchHandle> {
        #[cfg(unix)]
        {
            let stop = Arc::new(AtomicBool::new(false));
            let cache = Arc::new(Mutex::new(HerdrCache::default()));
            *lock(&self.cache) = Some(Arc::clone(&cache));
            let (app_tx, app_rx) = std::sync::mpsc::sync_channel::<()>(1);
            let app_cache = Arc::clone(&cache);
            let app_stop = Arc::clone(&stop);
            let app_wake = Arc::clone(&wake);
            let _ = std::thread::Builder::new()
                .name("cursordrop-herdr-app".to_string())
                .spawn(move || app_watch_loop(app_cache, app_wake, app_stop, app_rx));
            let core_stop = Arc::clone(&stop);
            let _ = std::thread::Builder::new()
                .name("cursordrop-herdr-core".to_string())
                .spawn(move || core_watch_loop(cache, wake, core_stop, app_tx));
            Box::new(HerdrWatchHandle { stop })
        }
        #[cfg(not(unix))]
        {
            let _ = wake;
            Box::new(NoopAgentWatch)
        }
    }
}

#[cfg(unix)]
struct HerdrWatchHandle {
    stop: Arc<AtomicBool>,
}

#[cfg(unix)]
impl AgentWatchHandle for HerdrWatchHandle {
    fn stop(self: Box<Self>) {
        self.stop.store(true, Ordering::SeqCst);
    }
}

#[cfg(unix)]
const APP_WATCH_INTERVAL: Duration = Duration::from_millis(250);
#[cfg(unix)]
const APP_HEALTH_INTERVAL: Duration = Duration::from_secs(10);
#[cfg(unix)]
const CORE_RECONNECT_MIN: Duration = Duration::from_millis(500);
#[cfg(unix)]
const CORE_RECONNECT_MAX: Duration = Duration::from_secs(10);
#[cfg(unix)]
const CORE_HEARTBEAT_TIMEOUT: Duration = Duration::from_secs(35);

fn parse_app_cache(status: &Value, listing: &Value, zoomed_panes: HashSet<String>) -> AppCache {
    let focused_terminal = status
        .get("agent")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string);
    let focused_pane = status
        .get("focused_pane")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string);
    let mut cache = AppCache {
        focused: focused_terminal,
        zoomed_panes,
        ..AppCache::default()
    };
    let Some(spaces) = listing.get("spaces").and_then(Value::as_array) else {
        return cache;
    };
    for space in spaces {
        let space_name = text(space.get("name"))
            .or_else(|| {
                space
                    .get("folder")
                    .and_then(Value::as_str)
                    .and_then(folder_basename)
            })
            .unwrap_or_default();
        let machine = text(space.get("machine")).unwrap_or_default();
        let Some(tabs) = space.get("tabs").and_then(Value::as_array) else {
            continue;
        };
        for tab in tabs {
            let tab_name = text(tab.get("name")).unwrap_or_default();
            let Some(terminals) = tab.get("terminals").and_then(Value::as_array) else {
                continue;
            };
            for terminal in terminals {
                collect_app_terminal(
                    terminal,
                    &space_name,
                    &tab_name,
                    &machine,
                    focused_pane.as_deref(),
                    &mut cache,
                );
                if let Some(sub_agents) = terminal.get("sub_agents").and_then(Value::as_array) {
                    for sub in sub_agents {
                        collect_app_terminal(
                            sub,
                            &space_name,
                            &tab_name,
                            &machine,
                            focused_pane.as_deref(),
                            &mut cache,
                        );
                    }
                }
            }
        }
    }
    cache
}

fn collect_app_terminal(
    terminal: &Value,
    space: &str,
    tab: &str,
    machine: &str,
    focused_pane: Option<&str>,
    cache: &mut AppCache,
) {
    let Some(raw_status) = terminal
        .get("status")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
    else {
        return;
    };
    let Some(id) = text(terminal.get("terminal")) else {
        return;
    };
    if cache.terminals.contains_key(&id) {
        return;
    }
    if cache.focused.is_none()
        && let Some(pane) = text(terminal.get("pane"))
        && focused_pane == Some(pane.as_str())
    {
        cache.focused = Some(id.clone());
    }
    let meta = AppTerminal {
        space: space.to_string(),
        tab: tab.to_string(),
        machine: machine.to_string(),
        title: text(terminal.get("name")).unwrap_or_default(),
        app: text(terminal.get("app")).unwrap_or_default(),
        pane: text(terminal.get("pane")).unwrap_or_default(),
        status: status_from_herdr(raw_status),
    };
    cache.order.push(id.clone());
    cache.terminals.insert(id, meta);
}

#[cfg_attr(not(unix), allow(dead_code))]
fn parse_zoomed_panes(view: &Value) -> HashSet<String> {
    let mut zoomed = HashSet::new();
    let Some(tabs) = view.get("tabs").and_then(Value::as_object) else {
        return zoomed;
    };
    for tab in tabs.values() {
        if let Some(pane) = tab
            .get("zoomed")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|pane| !pane.is_empty())
        {
            zoomed.insert(pane.to_string());
        }
    }
    zoomed
}

#[cfg(target_os = "macos")]
fn herdr_is_frontmost() -> bool {
    use objc2_app_kit::NSWorkspace;

    NSWorkspace::sharedWorkspace()
        .frontmostApplication()
        .and_then(|app| app.bundleIdentifier())
        .is_some_and(|id| id.to_string() == "dev.herdr.app")
}

#[cfg(not(target_os = "macos"))]
fn herdr_is_frontmost() -> bool {
    true
}

#[cfg(unix)]
fn view_file_metadata() -> Option<std::fs::Metadata> {
    use std::os::unix::fs::MetadataExt;

    unsafe extern "C" {
        fn geteuid() -> u32;
    }

    let path = super::focus::herdr::view_path()?;
    let metadata = std::fs::symlink_metadata(&path).ok()?;
    if !metadata.file_type().is_file()
        || metadata.uid() != unsafe { geteuid() }
        || metadata.len() > 1024 * 1024
    {
        return None;
    }
    Some(metadata)
}

#[cfg(unix)]
fn read_zoomed_panes() -> HashSet<String> {
    let Some(path) = super::focus::herdr::view_path() else {
        return HashSet::new();
    };
    let Some(_) = view_file_metadata() else {
        return HashSet::new();
    };
    let Ok(bytes) = std::fs::read(path) else {
        return HashSet::new();
    };
    if bytes.len() > 1024 * 1024 {
        return HashSet::new();
    }
    let Ok(view) = serde_json::from_slice::<Value>(&bytes) else {
        return HashSet::new();
    };
    parse_zoomed_panes(&view)
}

#[cfg(not(unix))]
fn read_zoomed_panes() -> HashSet<String> {
    HashSet::new()
}

fn read_app_cache() -> Option<AppCache> {
    let status = super::focus::herdr::query("status")?;
    let listing = super::focus::herdr::query("ls")?;
    if status.get("error").is_some()
        || listing.get("error").is_some()
        || !listing.get("spaces").is_some_and(Value::is_array)
    {
        return None;
    }
    Some(parse_app_cache(&status, &listing, read_zoomed_panes()))
}

fn store_app_cache(cache: &Mutex<HerdrCache>, app: Option<AppCache>) {
    let mut guard = lock(cache);
    guard.app = app;
    guard.app_version = guard.app_version.wrapping_add(1);
    recompute_snapshot(&mut guard);
}

fn build_raw_agents(cache: &HerdrCache) -> Option<Vec<RawAgent>> {
    let app = cache.app.as_ref()?;
    let mut agents = Vec::new();
    for id in &app.order {
        if agents.len() >= MAX_AGENTS {
            break;
        }
        let Some(meta) = app.terminals.get(id) else {
            continue;
        };
        let info = cache.core_status.as_ref().and_then(|times| times.get(id));
        agents.push(RawAgent {
            id: id.clone(),
            space: meta.space.clone(),
            tab: meta.tab.clone(),
            title: meta.title.clone(),
            app: meta.app.clone(),
            machine: meta.machine.clone(),
            status: meta.status,
            since: info.and_then(|info| info.status_ms),
            focused: app.focused.as_deref() == Some(id.as_str()),
            zoomed: !meta.pane.is_empty() && app.zoomed_panes.contains(&meta.pane),
            ssh: info.map(|info| info.ssh.clone()).unwrap_or_default(),
        });
    }
    Some(agents)
}

fn recompute_snapshot(cache: &mut HerdrCache) {
    let next = build_raw_agents(cache);
    cache.snapshot = next;
}

#[cfg_attr(not(unix), allow(dead_code))]
fn update_cache(cache: &Mutex<HerdrCache>, update: impl FnOnce(&mut HerdrCache)) -> bool {
    let mut guard = lock(cache);
    update(&mut guard);
    let next = build_raw_agents(&guard);
    let changed = guard.snapshot != next;
    if changed {
        guard.snapshot = next;
    }
    changed
}

#[cfg(unix)]
fn app_socket_ready() -> bool {
    use std::os::unix::fs::{FileTypeExt, MetadataExt};

    unsafe extern "C" {
        fn geteuid() -> u32;
    }
    let Some(path) = super::focus::herdr::socket_path() else {
        return false;
    };
    let Ok(metadata) = std::fs::symlink_metadata(&path) else {
        return false;
    };
    metadata.file_type().is_socket() && metadata.uid() == unsafe { geteuid() }
}

#[cfg(unix)]
fn app_view_fingerprint() -> Option<(std::time::SystemTime, u64)> {
    let metadata = view_file_metadata()?;
    Some((metadata.modified().ok()?, metadata.len()))
}

#[cfg(unix)]
fn app_watch_loop(
    cache: Arc<Mutex<HerdrCache>>,
    wake: AgentWake,
    stop: Arc<AtomicBool>,
    app_rx: std::sync::mpsc::Receiver<()>,
) {
    use std::sync::mpsc::{RecvTimeoutError, TryRecvError};
    use std::time::Instant;

    let mut last_ready = false;
    let mut last_view: Option<(std::time::SystemTime, u64)> = None;
    let mut last_frontmost = herdr_is_frontmost();
    let mut next_health = Instant::now();
    let mut retry_at: Option<Instant> = None;

    loop {
        if stop.load(Ordering::SeqCst) {
            break;
        }
        let now = Instant::now();
        let frontmost = herdr_is_frontmost();
        if frontmost != last_frontmost {
            last_frontmost = frontmost;
            if !stop.load(Ordering::SeqCst) {
                wake();
            }
        }
        let ready = app_socket_ready();
        let view = app_view_fingerprint();
        let mut forced = false;
        loop {
            match app_rx.try_recv() {
                Ok(()) => forced = true,
                Err(TryRecvError::Empty) => break,
                Err(TryRecvError::Disconnected) => return,
            }
        }
        let changed = ready != last_ready || view != last_view;
        let due = now >= next_health || retry_at.is_some_and(|at| now >= at);
        if changed || due || forced {
            last_ready = ready;
            last_view = view;
            let start_version = lock(&cache).app_version;
            let app = if ready { read_app_cache() } else { None };
            let had_app = app.is_some();
            let updated = {
                let mut guard = lock(&cache);
                if guard.app_version != start_version {
                    None
                } else {
                    guard.app = app;
                    guard.app_version = guard.app_version.wrapping_add(1);
                    let next = build_raw_agents(&guard);
                    let changed = guard.snapshot != next;
                    if changed {
                        guard.snapshot = next;
                    }
                    Some(changed)
                }
            };
            if updated.is_some() {
                next_health = now + APP_HEALTH_INTERVAL;
                retry_at = if had_app {
                    None
                } else if ready {
                    Some(now + Duration::from_secs(1))
                } else {
                    None
                };
            }
            if updated == Some(true) && !stop.load(Ordering::SeqCst) {
                wake();
            }
            if forced {
                continue;
            }
        }
        match app_rx.recv_timeout(APP_WATCH_INTERVAL) {
            Ok(()) => {}
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }
}

#[cfg_attr(not(unix), allow(dead_code))]
fn ssh_target_from_foreground(foreground: &Value) -> String {
    let name = foreground
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let argv: Vec<&str> = foreground
        .get("argv")
        .and_then(Value::as_array)
        .map(|items| items.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();
    let program = argv.first().copied().unwrap_or(name);
    let is_ssh = name.eq_ignore_ascii_case("ssh")
        || program
            .rsplit('/')
            .next()
            .is_some_and(|part| part.eq_ignore_ascii_case("ssh"));
    if !is_ssh {
        return String::new();
    }
    let mut skip_next = false;
    for argument in argv.iter().skip(1) {
        if skip_next {
            skip_next = false;
            continue;
        }
        if argument.starts_with('-') {
            if matches!(
                *argument,
                "-B" | "-b"
                    | "-c"
                    | "-D"
                    | "-E"
                    | "-e"
                    | "-F"
                    | "-I"
                    | "-i"
                    | "-J"
                    | "-L"
                    | "-l"
                    | "-m"
                    | "-O"
                    | "-o"
                    | "-p"
                    | "-Q"
                    | "-R"
                    | "-S"
                    | "-W"
                    | "-w"
            ) {
                skip_next = true;
            }
            continue;
        }
        return argument.trim().to_string();
    }
    String::new()
}

#[cfg_attr(not(unix), allow(dead_code))]
fn ssh_target_from_terminal(terminal: &Value) -> String {
    terminal
        .get("foreground")
        .map(ssh_target_from_foreground)
        .unwrap_or_default()
}

#[cfg_attr(not(unix), allow(dead_code))]
fn parse_core_terminal(terminal: &Value) -> Option<CoreTerminalInfo> {
    let status_ms = terminal
        .get("status_ms")
        .and_then(Value::as_u64)
        .filter(|value| *value > 0);
    Some(CoreTerminalInfo {
        status_ms,
        ssh: ssh_target_from_terminal(terminal),
    })
}

#[cfg_attr(not(unix), allow(dead_code))]
fn parse_core_terminals(result: &Value) -> HashMap<String, CoreTerminalInfo> {
    let mut terminals = HashMap::new();
    let Some(items) = result.get("terminals").and_then(Value::as_array) else {
        return terminals;
    };
    for terminal in items {
        let Some(address) = terminal
            .get("address")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|address| !address.is_empty())
        else {
            continue;
        };
        if let Some(info) = parse_core_terminal(terminal) {
            terminals.insert(address.to_string(), info);
        }
    }
    terminals
}

#[cfg(unix)]
fn core_socket_path() -> Option<std::path::PathBuf> {
    if let Some(socket) = std::env::var_os("HC_SOCKET")
        && !socket.is_empty()
    {
        return Some(std::path::PathBuf::from(socket));
    }
    let session = std::env::var("HC_SESSION")
        .ok()
        .map(|session| session.trim().to_string())
        .filter(|session| !session.is_empty())
        .unwrap_or_else(|| "default".to_string());
    if session.contains('/') || session.contains('\\') || session == "." || session == ".." {
        return None;
    }
    let state_dir = std::env::var_os("XDG_STATE_HOME")
        .filter(|value| !value.is_empty())
        .map(std::path::PathBuf::from)
        .or_else(|| {
            std::env::var_os("HOME").map(|home| std::path::PathBuf::from(home).join(".local/state"))
        })?;
    Some(
        state_dir
            .join("herdr-core")
            .join(&session)
            .join(format!("{session}.sock")),
    )
}

#[cfg(unix)]
fn core_socket_ready() -> Option<std::path::PathBuf> {
    use std::os::unix::fs::{FileTypeExt, MetadataExt};

    unsafe extern "C" {
        fn geteuid() -> u32;
    }
    let path = core_socket_path()?;
    let metadata = std::fs::symlink_metadata(&path).ok()?;
    if !metadata.file_type().is_socket() || metadata.uid() != unsafe { geteuid() } {
        return None;
    }
    Some(path)
}

#[cfg(unix)]
fn read_core_line(
    stream: &mut std::os::unix::net::UnixStream,
    pending: &mut Vec<u8>,
    deadline: std::time::Instant,
) -> Option<Value> {
    use std::io::Read;
    use std::time::Instant;

    const RESPONSE_LIMIT_BYTES: usize = 4 * 1024 * 1024;
    loop {
        if let Some(position) = pending.iter().position(|byte| *byte == b'\n') {
            let line: Vec<u8> = pending.drain(..=position).collect();
            return serde_json::from_slice(&line).ok();
        }
        if pending.len() >= RESPONSE_LIMIT_BYTES || Instant::now() >= deadline {
            return None;
        }
        let mut chunk = [0u8; 4096];
        match stream.read(&mut chunk) {
            Ok(0) => return None,
            Ok(read) => pending.extend_from_slice(&chunk[..read]),
            Err(error)
                if matches!(
                    error.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                ) =>
            {
                return None;
            }
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => return None,
        }
    }
}

#[cfg(unix)]
fn write_core_line(stream: &mut std::os::unix::net::UnixStream, payload: &Value) -> bool {
    use std::io::Write;

    let Ok(mut bytes) = serde_json::to_vec(payload) else {
        return false;
    };
    bytes.push(b'\n');
    stream.write_all(&bytes).is_ok()
}

#[cfg(unix)]
fn core_hello(stream: &mut std::os::unix::net::UnixStream, pending: &mut Vec<u8>) -> bool {
    use std::time::{Duration, Instant};

    if !write_core_line(
        stream,
        &serde_json::json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "hello",
            "params": { "generation": 1 }
        }),
    ) {
        return false;
    }
    let Some(response) =
        read_core_response(stream, pending, 1, Instant::now() + Duration::from_secs(2))
    else {
        return false;
    };
    response.get("error").is_none() && response.get("result").is_some()
}

#[cfg(unix)]
fn read_core_response(
    stream: &mut std::os::unix::net::UnixStream,
    pending: &mut Vec<u8>,
    id: u64,
    deadline: std::time::Instant,
) -> Option<Value> {
    loop {
        let response = read_core_line(stream, pending, deadline)?;
        if response.get("id").and_then(Value::as_u64) == Some(id) {
            return Some(response);
        }
    }
}

#[cfg(unix)]
fn core_request(method: &str, params: Value) -> Option<Value> {
    use std::time::Duration;

    let path = core_socket_ready()?;
    let mut stream = std::os::unix::net::UnixStream::connect(path).ok()?;
    stream
        .set_write_timeout(Some(Duration::from_millis(1000)))
        .ok()?;
    stream
        .set_read_timeout(Some(Duration::from_millis(1000)))
        .ok()?;
    let mut pending = Vec::new();
    if !core_hello(&mut stream, &mut pending) {
        return None;
    }
    if !write_core_line(
        &mut stream,
        &serde_json::json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": method,
            "params": params
        }),
    ) {
        return None;
    }
    let response = read_core_response(
        &mut stream,
        &mut pending,
        2,
        std::time::Instant::now() + Duration::from_secs(2),
    )?;
    if response.get("error").is_some() {
        return None;
    }
    response.get("result").cloned()
}

#[cfg(unix)]
fn core_get_terminal_info(address: &str) -> Option<CoreTerminalInfo> {
    let result = core_request("terminal.get", serde_json::json!({ "terminal": address }))?;
    parse_core_terminal(&result)
}

#[cfg(unix)]
fn update_core_status(
    cache: &Mutex<HerdrCache>,
    wake: &AgentWake,
    stop: &AtomicBool,
    update: impl FnOnce(&mut HashMap<String, CoreTerminalInfo>),
) {
    let changed = update_cache(cache, |cache| {
        if let Some(times) = cache.core_status.as_mut() {
            update(times);
        }
    });
    if changed && !stop.load(Ordering::SeqCst) {
        wake();
    }
}

#[cfg(unix)]
fn handle_core_event(
    cache: &Mutex<HerdrCache>,
    wake: &AgentWake,
    stop: &AtomicBool,
    app_tx: &std::sync::mpsc::SyncSender<()>,
    message: &Value,
) {
    let Some(params) = message.get("params") else {
        return;
    };
    let event_type = params
        .get("type")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let address = params
        .get("terminal")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|address| !address.is_empty());
    match event_type {
        "created" => {
            if let Some(address) = address {
                let info = params
                    .get("data")
                    .filter(|data| {
                        data.get("status_ms").is_some() || data.get("foreground").is_some()
                    })
                    .and_then(parse_core_terminal)
                    .or_else(|| core_get_terminal_info(address));
                update_core_status(cache, wake, stop, |terminals| match info {
                    Some(info) => {
                        terminals.insert(address.to_string(), info);
                    }
                    None => {
                        terminals.remove(address);
                    }
                });
            }
            let _ = app_tx.try_send(());
        }
        "removed" | "lost" | "finished" => {
            if let Some(address) = address {
                update_core_status(cache, wake, stop, |terminals| {
                    terminals.remove(address);
                });
            }
            let _ = app_tx.try_send(());
        }
        "foreground" => {
            if let Some(address) = address {
                if let Some(foreground) = params.get("data") {
                    let ssh = ssh_target_from_foreground(foreground);
                    update_core_status(cache, wake, stop, |terminals| {
                        if let Some(info) = terminals.get_mut(address) {
                            info.ssh = ssh;
                        } else {
                            terminals.remove(address);
                        }
                    });
                } else if let Some(info) = core_get_terminal_info(address) {
                    update_core_status(cache, wake, stop, |terminals| {
                        terminals.insert(address.to_string(), info);
                    });
                }
            }
        }
        "status" | "labels" | "restarted" | "keep" => {
            if let Some(address) = address
                && let Some(info) = core_get_terminal_info(address)
            {
                update_core_status(cache, wake, stop, |terminals| {
                    terminals.insert(address.to_string(), info);
                });
            }
            let _ = app_tx.try_send(());
        }
        _ => {}
    }
}

#[cfg(unix)]
fn run_core_session(
    cache: &Mutex<HerdrCache>,
    wake: &AgentWake,
    stop: &AtomicBool,
    app_tx: &std::sync::mpsc::SyncSender<()>,
) -> bool {
    use std::io::Read;
    use std::time::{Duration, Instant};

    let Some(path) = core_socket_ready() else {
        return false;
    };
    let Ok(mut stream) = std::os::unix::net::UnixStream::connect(path) else {
        return false;
    };
    if stream
        .set_write_timeout(Some(Duration::from_millis(1000)))
        .is_err()
        || stream
            .set_read_timeout(Some(Duration::from_millis(500)))
            .is_err()
    {
        return false;
    }
    let mut pending = Vec::new();
    if !core_hello(&mut stream, &mut pending) {
        return false;
    }
    if !write_core_line(
        &mut stream,
        &serde_json::json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "events.subscribe",
            "params": {}
        }),
    ) {
        return false;
    }
    let Some(subscribed) = read_core_response(
        &mut stream,
        &mut pending,
        2,
        Instant::now() + Duration::from_secs(2),
    ) else {
        return false;
    };
    if subscribed.get("error").is_some() {
        return false;
    }
    let Some(result) = subscribed.get("result") else {
        return false;
    };
    let initial_times = parse_core_terminals(result);
    let changed = update_cache(cache, |cache| {
        cache.core_status = Some(initial_times);
    });
    if changed && !stop.load(Ordering::SeqCst) {
        wake();
    }
    let _ = app_tx.try_send(());
    let session_start = Instant::now();
    let mut saw_traffic = false;
    let mut last_seen = session_start;
    loop {
        if stop.load(Ordering::SeqCst) {
            return true;
        }
        if last_seen.elapsed() > CORE_HEARTBEAT_TIMEOUT {
            return true;
        }
        while let Some(position) = pending.iter().position(|byte| *byte == b'\n') {
            let line: Vec<u8> = pending.drain(..=position).collect();
            let Ok(message) = serde_json::from_slice::<Value>(&line) else {
                continue;
            };
            last_seen = Instant::now();
            match message.get("method").and_then(Value::as_str) {
                Some("heartbeat") => saw_traffic = true,
                Some("event") => {
                    saw_traffic = true;
                    handle_core_event(cache, wake, stop, app_tx, &message);
                }
                _ => return false,
            }
        }
        if pending.len() > 4 * 1024 * 1024 {
            return false;
        }
        let mut chunk = [0u8; 4096];
        let stable = saw_traffic || session_start.elapsed() >= Duration::from_secs(5);
        match stream.read(&mut chunk) {
            Ok(0) => return stable,
            Ok(read) => pending.extend_from_slice(&chunk[..read]),
            Err(error)
                if matches!(
                    error.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                ) => {}
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => {}
            Err(_) => return stable,
        }
    }
}

#[cfg(unix)]
fn core_watch_loop(
    cache: Arc<Mutex<HerdrCache>>,
    wake: AgentWake,
    stop: Arc<AtomicBool>,
    app_tx: std::sync::mpsc::SyncSender<()>,
) {
    use std::time::{Duration, Instant};

    let mut backoff = CORE_RECONNECT_MIN;
    while !stop.load(Ordering::SeqCst) {
        let connected = run_core_session(&cache, &wake, &stop, &app_tx);
        let changed = update_cache(&cache, |cache| cache.core_status = None);
        if changed && !stop.load(Ordering::SeqCst) {
            wake();
        }
        if stop.load(Ordering::SeqCst) {
            break;
        }
        backoff = if connected {
            CORE_RECONNECT_MIN
        } else {
            (backoff * 2).min(CORE_RECONNECT_MAX)
        };
        let deadline = Instant::now() + backoff;
        while !stop.load(Ordering::SeqCst) && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(100));
        }
    }
}

#[cfg(target_os = "macos")]
fn activate_herdr() -> Result<(), AgentFocusError> {
    use objc2_app_kit::{NSRunningApplication, NSWorkspace};
    use objc2_foundation::NSString;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    const BUNDLE_ID: &str = "dev.herdr.app";

    let bundle_id = NSString::from_str(BUNDLE_ID);
    let apps = NSRunningApplication::runningApplicationsWithBundleIdentifier(&bundle_id);
    let Some(app) = apps.firstObject() else {
        return Err(AgentFocusError::Failed(
            "Herdr window is not running".to_string(),
        ));
    };
    let pid = app.processIdentifier();
    if app.isHidden() {
        let _ = app.unhide();
    }
    let _ = super::focus::raise_application_windows(pid);
    let requested = Command::new("/usr/bin/open")
        .args(["-b", BUNDLE_ID])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|status| status.success())
        .unwrap_or(false);
    let deadline = Instant::now() + Duration::from_millis(if requested { 1500 } else { 200 });
    let is_frontmost = || {
        NSWorkspace::sharedWorkspace()
            .frontmostApplication()
            .and_then(|app| app.bundleIdentifier())
            .is_some_and(|id| id.to_string() == BUNDLE_ID)
    };
    while !is_frontmost() && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(20));
    }
    if app.isHidden() {
        let _ = app.unhide();
    }
    let _ = super::focus::raise_application_windows(pid);
    if is_frontmost() {
        Ok(())
    } else {
        Err(AgentFocusError::Failed(
            "Could not bring Herdr to the front".to_string(),
        ))
    }
}

#[cfg(not(target_os = "macos"))]
fn activate_herdr() -> Result<(), AgentFocusError> {
    Ok(())
}

fn text(value: Option<&Value>) -> Option<String> {
    value
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| value.chars().take(2048).collect())
}

fn folder_basename(folder: &str) -> Option<String> {
    folder
        .trim_end_matches('/')
        .rsplit('/')
        .next()
        .filter(|name| !name.is_empty())
        .map(str::to_string)
}

fn status_from_herdr(raw: &str) -> AgentStatus {
    match raw.trim().to_ascii_lowercase().as_str() {
        "blocked" => AgentStatus::Blocked,
        "working" => AgentStatus::Working,
        "done" => AgentStatus::Done,
        "idle" => AgentStatus::Idle,
        _ => AgentStatus::Unknown,
    }
}

fn collect_herdr_terminal(
    terminal: &Value,
    space: &str,
    tab: &str,
    machine: &str,
    focused_terminal: Option<&str>,
    focused_pane: Option<&str>,
    out: &mut Vec<RawAgent>,
) {
    let Some(raw_status) = terminal
        .get("status")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
    else {
        return;
    };
    let Some(id) = text(terminal.get("terminal")) else {
        return;
    };
    let pane = text(terminal.get("pane"));
    let focused = match focused_terminal {
        Some(focused) => focused == id,
        None => pane
            .as_deref()
            .zip(focused_pane)
            .is_some_and(|(pane, focused_pane)| pane == focused_pane),
    };
    out.push(RawAgent {
        id,
        space: space.to_string(),
        tab: tab.to_string(),
        title: text(terminal.get("name")).unwrap_or_default(),
        app: text(terminal.get("app")).unwrap_or_default(),
        machine: machine.to_string(),
        status: status_from_herdr(raw_status),
        since: None,
        focused,
        zoomed: false,
        ssh: String::new(),
    });
}

struct HerdrZoomTarget {
    pane: String,
    tab_terminals: usize,
}

fn terminal_matches_id(terminal: &Value, agent_id: &str) -> bool {
    text(terminal.get("terminal")).as_deref() == Some(agent_id)
}

fn find_herdr_zoom_target(listing: &Value, agent_id: &str) -> Option<HerdrZoomTarget> {
    let spaces = listing.get("spaces").and_then(Value::as_array)?;
    for space in spaces {
        let Some(tabs) = space.get("tabs").and_then(Value::as_array) else {
            continue;
        };
        for tab in tabs {
            let Some(terminals) = tab.get("terminals").and_then(Value::as_array) else {
                continue;
            };
            let tab_terminals = terminals
                .iter()
                .filter(|terminal| text(terminal.get("terminal")).is_some())
                .count();
            for terminal in terminals {
                if terminal_matches_id(terminal, agent_id) {
                    return Some(HerdrZoomTarget {
                        pane: text(terminal.get("pane")).unwrap_or_default(),
                        tab_terminals,
                    });
                }
                if let Some(sub_agents) = terminal.get("sub_agents").and_then(Value::as_array) {
                    for sub in sub_agents {
                        if terminal_matches_id(sub, agent_id) {
                            return Some(HerdrZoomTarget {
                                pane: text(sub.get("pane")).unwrap_or_default(),
                                tab_terminals,
                            });
                        }
                    }
                }
            }
        }
    }
    None
}

fn parse_herdr_agents(status: &Value, listing: &Value) -> Vec<RawAgent> {
    let focused_terminal = status
        .get("agent")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let focused_pane = status
        .get("focused_pane")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let Some(spaces) = listing.get("spaces").and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for space in spaces {
        let space_name = text(space.get("name"))
            .or_else(|| {
                space
                    .get("folder")
                    .and_then(Value::as_str)
                    .and_then(folder_basename)
            })
            .unwrap_or_default();
        let machine = text(space.get("machine")).unwrap_or_default();
        let Some(tabs) = space.get("tabs").and_then(Value::as_array) else {
            continue;
        };
        for tab in tabs {
            let tab_name = text(tab.get("name")).unwrap_or_default();
            let Some(terminals) = tab.get("terminals").and_then(Value::as_array) else {
                continue;
            };
            for terminal in terminals {
                collect_herdr_terminal(
                    terminal,
                    &space_name,
                    &tab_name,
                    &machine,
                    focused_terminal,
                    focused_pane,
                    &mut out,
                );
                if let Some(sub_agents) = terminal.get("sub_agents").and_then(Value::as_array) {
                    for sub in sub_agents {
                        collect_herdr_terminal(
                            sub,
                            &space_name,
                            &tab_name,
                            &machine,
                            focused_terminal,
                            focused_pane,
                            &mut out,
                        );
                    }
                }
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::atomic::AtomicUsize;

    struct FakeProvider {
        id: &'static str,
        name: &'static str,
        agents: Mutex<Option<Vec<RawAgent>>>,
        reads: AtomicUsize,
        focus_error: Mutex<Option<AgentFocusError>>,
        focused: Mutex<Vec<String>>,
    }

    impl FakeProvider {
        fn new(id: &'static str, name: &'static str) -> Arc<Self> {
            Arc::new(Self {
                id,
                name,
                agents: Mutex::new(Some(Vec::new())),
                reads: AtomicUsize::new(0),
                focus_error: Mutex::new(None),
                focused: Mutex::new(Vec::new()),
            })
        }

        fn set_agents(&self, agents: Option<Vec<RawAgent>>) {
            *self.agents.lock().unwrap() = agents;
        }
    }

    impl AgentProvider for FakeProvider {
        fn id(&self) -> &'static str {
            self.id
        }
        fn name(&self) -> &'static str {
            self.name
        }
        fn read(&self) -> Option<Vec<RawAgent>> {
            self.reads.fetch_add(1, Ordering::SeqCst);
            self.agents.lock().unwrap().clone()
        }
        fn focus(&self, agent_id: &str) -> Result<(), AgentFocusError> {
            self.focused.lock().unwrap().push(agent_id.to_string());
            match self.focus_error.lock().unwrap().clone() {
                Some(error) => Err(error),
                None => Ok(()),
            }
        }
    }

    fn raw(id: &str, status: AgentStatus) -> RawAgent {
        RawAgent {
            id: id.to_string(),
            space: "space".to_string(),
            tab: "1".to_string(),
            title: "title".to_string(),
            app: "pi".to_string(),
            machine: String::new(),
            status,
            since: None,
            focused: false,
            zoomed: false,
            ssh: String::new(),
        }
    }

    #[test]
    fn parses_reported_agents_in_space_order_and_ignores_plain_terminals() {
        let status = json!({ "agent": "t27", "focused_pane": "p2" });
        let listing = json!({
            "spaces": [
                {
                    "id": "sp1",
                    "name": "cursor-drop",
                    "folder": "/Users/x/cursor-drop",
                    "machine": null,
                    "tabs": [
                        {
                            "id": "tb1",
                            "name": "1",
                            "terminals": [
                                { "terminal": "t25", "pane": "p1", "status": null, "app": "pi", "name": null },
                                { "terminal": "t27", "pane": "p2", "status": "working", "app": "pi", "name": "Agents" }
                            ]
                        }
                    ]
                },
                {
                    "id": "vs/sp2",
                    "name": "",
                    "folder": "/home/x/payment/",
                    "machine": "vs",
                    "tabs": [
                        {
                            "id": "vs/tb2",
                            "name": "2",
                            "terminals": [
                                { "terminal": "vs/t7", "pane": "vs/p7", "status": "blocked", "app": "codex", "name": null }
                            ]
                        }
                    ]
                }
            ]
        });
        let agents = parse_herdr_agents(&status, &listing);
        assert_eq!(agents.len(), 2);
        assert_eq!(agents[0].id, "t27");
        assert_eq!(agents[0].space, "cursor-drop");
        assert_eq!(agents[0].tab, "1");
        assert_eq!(agents[0].title, "Agents");
        assert_eq!(agents[0].app, "pi");
        assert_eq!(agents[0].machine, "");
        assert_eq!(agents[0].status, AgentStatus::Working);
        assert!(agents[0].focused);
        assert_eq!(agents[1].id, "vs/t7");
        assert_eq!(agents[1].space, "payment");
        assert_eq!(agents[1].machine, "vs");
        assert_eq!(agents[1].status, AgentStatus::Blocked);
        assert!(!agents[1].focused);
    }

    #[test]
    fn filters_empty_provider_and_enforces_snapshot_bounds_and_ids() {
        let provider = FakeProvider::new("herdr", "Herdr");
        let service = AgentService::new(vec![provider.clone()]);
        let subscription = service.subscribe();
        assert_eq!(subscription.snapshot().providers.len(), 1);
        assert!(subscription.snapshot().agents.is_empty());

        provider.set_agents(None);
        let generation = lock(&service.inner).generation;
        service.reload(generation);
        assert!(subscription.snapshot().providers.is_empty());
        drop(subscription);
    }

    #[test]
    fn preserves_provider_since_and_dispatches_focus() {
        let provider = FakeProvider::new("herdr", "Herdr");
        let mut agent = raw("t1", AgentStatus::Working);
        agent.since = Some(1_766_280_000_000);
        provider.set_agents(Some(vec![agent.clone()]));
        let service = AgentService::new(vec![provider.clone()]);
        let subscription = service.subscribe();
        let first = subscription.snapshot();
        assert_eq!(first.agents.len(), 1);
        assert_eq!(first.agents[0].provider, "herdr");
        assert_eq!(first.agents[0].since, Some(1_766_280_000_000));

        let generation = lock(&service.inner).generation;
        service.reload(generation);
        assert_eq!(
            subscription.snapshot().agents[0].since,
            Some(1_766_280_000_000)
        );

        let mut blocked = agent;
        blocked.status = AgentStatus::Blocked;
        blocked.since = None;
        provider.set_agents(Some(vec![blocked]));
        service.reload(generation);
        let changed = subscription.snapshot();
        assert_eq!(changed.agents[0].status, AgentStatus::Blocked);
        assert_eq!(changed.agents[0].since, None);

        let mut zero = raw("t2", AgentStatus::Idle);
        zero.since = Some(0);
        provider.set_agents(Some(vec![zero]));
        service.reload(generation);
        assert_eq!(subscription.snapshot().agents[0].since, None);

        assert_eq!(
            service.focus("missing", "t1"),
            Err(AgentFocusError::NotFound)
        );
        assert_eq!(service.focus("herdr", "t1"), Ok(()));
        assert_eq!(provider.focused.lock().unwrap().as_slice(), ["t1"]);
        *provider.focus_error.lock().unwrap() = Some(AgentFocusError::Failed("boom".to_string()));
        assert_eq!(
            service.focus("herdr", "t1"),
            Err(AgentFocusError::Failed("boom".to_string()))
        );
        drop(subscription);
    }

    #[test]
    fn parses_app_cache_in_order_with_focus_and_pane_names() {
        let status = json!({ "agent": "t27", "focused_pane": "p2" });
        let listing = json!({
            "spaces": [
                {
                    "id": "sp1",
                    "name": "cursor-drop",
                    "folder": "/Users/x/cursor-drop",
                    "machine": null,
                    "tabs": [
                        {
                            "id": "tb1",
                            "name": "1",
                            "terminals": [
                                { "terminal": "t25", "pane": "p1", "status": null, "app": "pi", "name": null },
                                { "terminal": "t27", "pane": "p2", "status": "working", "app": "pi", "name": "Agents" }
                            ]
                        }
                    ]
                },
                {
                    "id": "vs/sp2",
                    "name": "",
                    "folder": "/home/x/payment/",
                    "machine": "vs",
                    "tabs": [
                        {
                            "id": "vs/tb2",
                            "name": "2",
                            "terminals": [
                                { "terminal": "vs/t7", "pane": "vs/p7", "status": "blocked", "app": "codex", "name": null }
                            ]
                        }
                    ]
                }
            ]
        });
        let app = parse_app_cache(&status, &listing, HashSet::new());
        assert_eq!(app.focused.as_deref(), Some("t27"));
        assert_eq!(app.order, vec!["t27", "vs/t7"]);
        assert_eq!(app.terminals["t27"].space, "cursor-drop");
        assert_eq!(app.terminals["t27"].title, "Agents");
        assert_eq!(app.terminals["t27"].status, AgentStatus::Working);
        assert_eq!(app.terminals["vs/t7"].space, "payment");
        assert_eq!(app.terminals["vs/t7"].machine, "vs");
        assert_eq!(app.terminals["vs/t7"].status, AgentStatus::Blocked);
    }

    #[test]
    fn combines_app_metadata_with_core_status_times_without_synthesizing() {
        let status = json!({ "agent": "t27" });
        let listing = json!({
            "spaces": [{
                "id": "sp1",
                "name": "cursor-drop",
                "folder": "/Users/x/cursor-drop",
                "machine": null,
                "tabs": [{
                    "id": "tb1",
                    "name": "1",
                    "terminals": [
                        { "terminal": "t27", "pane": "p2", "status": "working", "app": "pi", "name": "Agents" },
                        { "terminal": "t9", "pane": "p3", "status": "blocked", "app": "pi", "name": null }
                    ]
                }]
            }]
        });
        let mut cache = HerdrCache {
            app: Some(parse_app_cache(
                &status,
                &listing,
                HashSet::from(["p2".to_string()]),
            )),
            app_version: 0,
            core_status: Some(HashMap::from([(
                "t27".to_string(),
                CoreTerminalInfo {
                    status_ms: Some(1_766_280_000_000),
                    ssh: "vsdev".to_string(),
                },
            )])),
            snapshot: None,
        };
        recompute_snapshot(&mut cache);
        let agents = cache.snapshot.as_ref().unwrap();
        assert_eq!(agents.len(), 2);
        assert_eq!(agents[0].id, "t27");
        assert_eq!(agents[0].since, Some(1_766_280_000_000));
        assert_eq!(agents[0].ssh, "vsdev");
        assert!(agents[0].focused);
        assert!(agents[0].zoomed);
        assert_eq!(agents[1].id, "t9");
        assert_eq!(agents[1].since, None);
        assert!(!agents[1].focused);
        assert!(!agents[1].zoomed);

        cache.core_status = None;
        recompute_snapshot(&mut cache);
        assert!(
            cache
                .snapshot
                .as_ref()
                .unwrap()
                .iter()
                .all(|agent| agent.since.is_none())
        );

        cache.app = None;
        recompute_snapshot(&mut cache);
        assert!(cache.snapshot.is_none());
    }

    #[test]
    fn parses_zoomed_panes_from_view_and_locates_zoom_targets() {
        let view = json!({
            "tabs": {
                "tb1": { "focused": "p1", "zoomed": "p2" },
                "tb2": { "focused": "p3", "zoomed": null },
                "tb3": { "zoomed": "" }
            }
        });
        assert_eq!(parse_zoomed_panes(&view), HashSet::from(["p2".to_string()]));
        let listing = json!({
            "spaces": [{
                "id": "sp1",
                "name": "cursor-drop",
                "tabs": [{
                    "id": "tb1",
                    "name": "1",
                    "terminals": [
                        { "terminal": "t1", "pane": "p1", "status": "idle", "app": "pi" },
                        { "terminal": "t2", "pane": "p2", "status": "working", "app": "pi" }
                    ]
                }]
            }]
        });
        let target = find_herdr_zoom_target(&listing, "t2").expect("target");
        assert_eq!(target.pane, "p2");
        assert_eq!(target.tab_terminals, 2);
        assert!(find_herdr_zoom_target(&listing, "missing").is_none());
    }

    #[test]
    fn parses_core_terminals_status_times_and_ssh_foreground() {
        let terminals = parse_core_terminals(&json!({
            "hidden_finished": 0,
            "machines": [],
            "terminals": [
                { "address": "t27", "status": { "app": "pi", "state": "working" }, "status_ms": 1766280000000u64, "foreground": { "argv": ["pi", ""], "name": "node" } },
                { "address": "t1s", "status": { "app": "pi", "state": "done" }, "status_ms": 1766270000000u64, "foreground": { "argv": ["ssh", "vsdev"], "name": "ssh" } },
                { "address": "vsdev/t7g", "status": { "app": "pi", "state": "done" }, "status_ms": 1766260000000u64, "foreground": { "argv": ["pi"], "name": "pi" } },
                { "address": "t1w", "status_ms": null, "foreground": { "argv": ["ssh", "-p", "22", "user@host"], "name": "ssh" } },
                { "address": "t1b", "status_ms": null }
            ]
        }));
        assert_eq!(terminals["t27"].status_ms, Some(1_766_280_000_000));
        assert_eq!(terminals["t27"].ssh, "");
        assert_eq!(terminals["t1s"].status_ms, Some(1_766_270_000_000));
        assert_eq!(terminals["t1s"].ssh, "vsdev");
        assert_eq!(terminals["vsdev/t7g"].ssh, "");
        assert_eq!(terminals["t1w"].ssh, "user@host");
        assert_eq!(terminals["t1b"].ssh, "");
        assert_eq!(terminals.len(), 5);
    }

    #[test]
    fn parses_ssh_argv_variants() {
        let host = |argv: &[&str], name: &str| {
            ssh_target_from_foreground(&json!({ "argv": argv, "name": name }))
        };
        assert_eq!(host(&["ssh", "-p", "22", "user@host"], "ssh"), "user@host");
        assert_eq!(
            host(
                &[
                    "ssh",
                    "-o",
                    "StrictHostKeyChecking=no",
                    "-i",
                    "key",
                    "devbox"
                ],
                "ssh"
            ),
            "devbox"
        );
        assert_eq!(
            host(&["/usr/bin/ssh", "-4", "host", "uptime"], "ssh"),
            "host"
        );
        assert_eq!(host(&["ssh"], "ssh"), "");
        assert_eq!(host(&["pi", "-e", "ssh"], "pi"), "");
    }

    #[test]
    fn enforces_snapshot_bounds_ids_and_dedup() {
        let info = AgentProviderInfo {
            id: "herdr".to_string(),
            name: "Herdr".to_string(),
            active: true,
        };
        let mut agents = vec![
            raw("bad\nid", AgentStatus::Working),
            raw("", AgentStatus::Working),
            raw("t1", AgentStatus::Working),
            raw("t1", AgentStatus::Blocked),
        ];
        for index in 0..(MAX_AGENTS + 4) {
            agents.push(raw(&format!("t{index}"), AgentStatus::Idle));
        }
        let snapshot = build_snapshot(vec![(info.clone(), Some(agents))]);
        assert_eq!(snapshot.providers, vec![info.clone()]);
        assert_eq!(snapshot.agents.len(), MAX_AGENTS);
        assert_eq!(snapshot.agents[0].id, "t1");
        assert_eq!(snapshot.agents[0].status, AgentStatus::Working);
        assert_eq!(
            snapshot
                .agents
                .iter()
                .filter(|agent| agent.id == "t1")
                .count(),
            1
        );
        assert!(!snapshot.agents.iter().any(|agent| agent.id.contains('\n')));

        let mut long = raw("clamped", AgentStatus::Done);
        long.space = "s".repeat(MAX_SPACE_CHARS + 20);
        long.ssh = "h".repeat(MAX_MACHINE_CHARS + 20);
        let clamped = build_snapshot(vec![(info, Some(vec![long]))]);
        assert_eq!(clamped.agents[0].space.chars().count(), MAX_SPACE_CHARS);
        assert_eq!(clamped.agents[0].ssh.chars().count(), MAX_MACHINE_CHARS);

        let providers: Vec<_> = (0..(MAX_PROVIDERS + 3))
            .map(|index| {
                (
                    AgentProviderInfo {
                        id: format!("p{index}"),
                        name: format!("Provider {index}"),
                        active: true,
                    },
                    Some(vec![raw(&format!("a{index}"), AgentStatus::Idle)]),
                )
            })
            .collect();
        let bounded = build_snapshot(providers);
        assert_eq!(bounded.providers.len(), MAX_PROVIDERS);
    }

    #[test]
    fn validates_protocol_identifiers() {
        assert!(valid_provider_id("herdr"));
        assert!(valid_provider_id("moka-2"));
        assert!(!valid_provider_id("Herdr"));
        assert!(!valid_provider_id(""));
        assert!(valid_agent_id("t27"));
        assert!(valid_agent_id("vsdev/t7g"));
        assert!(!valid_agent_id("bad\nid"));
        assert!(!valid_agent_id(""));
    }
}
