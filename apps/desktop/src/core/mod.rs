use std::collections::HashMap;
use std::fmt;
use std::net::Ipv4Addr;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use tokio::runtime::Runtime;

mod action;
mod actuator;
mod agents;
mod assets;
mod config;
mod devices;
mod focus;
mod history;
mod history_migrations;
mod http;
mod input;
mod input_session;
mod keys;
mod motion;
mod net;
mod paste;
mod quick_actions;
mod server;
mod system;
mod themes;
mod tls;
mod updater;
mod web;
mod windows;

#[cfg(test)]
mod test_support;
#[cfg(test)]
mod tests;

pub const APP_ID: &str = "io.github.yinheli.cursordrop";
pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const DEFAULT_PORT: u16 = 8787;
pub const DEFAULT_THEME_ID: &str = "yehang";
pub(crate) const DEVICE_IDLE_TIMEOUT_MS: u64 = 30 * 24 * 60 * 60 * 1000;

pub(crate) fn device_idle_expired(last_seen_ms: u64, now_ms: u64, timeout_ms: u64) -> bool {
    last_seen_ms != 0 && now_ms.saturating_sub(last_seen_ms) > timeout_ms
}

pub(crate) fn platform_name() -> &'static str {
    #[cfg(target_os = "macos")]
    {
        "macos"
    }
    #[cfg(target_os = "windows")]
    {
        "windows"
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        "other"
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Lang {
    Zh,
    En,
}

impl Lang {
    pub fn code(self) -> &'static str {
        match self {
            Lang::Zh => "zh",
            Lang::En => "en",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "zh" | "zh-CN" => Some(Lang::Zh),
            "en" | "en-US" => Some(Lang::En),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum InterfaceKind {
    Wifi,
    Wired,
    Hotspot,
    Other,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NetInterface {
    pub id: String,
    pub name: String,
    pub kind: InterfaceKind,
    pub ip: Ipv4Addr,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ServiceError {
    PortInUse(u16),
    PermissionDenied(u16),
    Other(String),
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct PasteStatus {
    pub accessibility_granted: bool,
    pub secure_input: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ThemeIssueView {
    pub id: String,
    pub reason: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ThemeView {
    pub id: String,
    pub name_zh: String,
    pub name_en: String,
    pub description_zh: String,
    pub description_en: String,
    pub builtin: bool,
    pub order: u32,
    pub featured: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PendingRequestView {
    pub id: String,
    pub device_name: String,
    pub ip: String,
    pub created_at_ms: u64,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DeviceView {
    pub id: String,
    pub name: String,
    pub ip: String,
    pub last_seen_ms: u64,
    pub remembered: bool,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub enum UpdatePhase {
    #[default]
    Idle,
    Checking,
    UpToDate,
    Available {
        version: String,
    },
    Downloading {
        version: String,
        percent: Option<u8>,
    },
    Verifying {
        version: String,
    },
    Installing {
        version: String,
    },
    Skipped {
        version: String,
    },
    Failed {
        version: Option<String>,
        message: String,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PortFallback {
    pub from: u16,
    pub to: u16,
}

#[derive(Clone, Debug)]
pub struct Snapshot {
    pub port: u16,
    pub service_running: bool,
    pub service_error: Option<ServiceError>,
    pub port_fallback: Option<PortFallback>,
    pub interfaces: Vec<NetInterface>,
    pub selected_interface: String,
    pub pair_token: String,
    pub devices: Vec<DeviceView>,
    pub pending: Vec<PendingRequestView>,
    pub themes: Vec<ThemeView>,
    pub theme_issues: Vec<ThemeIssueView>,
    pub selected_theme: String,
    pub custom_theme_dir: PathBuf,
    pub cert_fingerprint: String,
    pub remember_devices: bool,
    pub auto_update: bool,
    pub update: UpdatePhase,
    pub language: Lang,
    pub autostart: bool,
    pub paste_status: PasteStatus,
    pub version: &'static str,
}

#[derive(Clone, Debug)]
pub enum Notice {
    PendingRequest(PendingRequestView),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PortError {
    InvalidPort,
    InUse,
    PermissionDenied,
    Other(String),
}

#[derive(Debug)]
pub enum CoreError {
    Io(std::io::Error),
    Other(String),
}

impl fmt::Display for CoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            CoreError::Io(error) => write!(f, "{error}"),
            CoreError::Other(message) => f.write_str(message),
        }
    }
}

impl std::error::Error for CoreError {}

#[derive(Clone, Debug)]
pub(crate) struct PendingRequest {
    pub(crate) id: String,
    pub(crate) device_id: String,
    pub(crate) device_name: String,
    pub(crate) ip: String,
    pub(crate) created_at_ms: u64,
}

impl PendingRequest {
    fn view(&self) -> PendingRequestView {
        PendingRequestView {
            id: self.id.clone(),
            device_name: self.device_name.clone(),
            ip: self.ip.clone(),
            created_at_ms: self.created_at_ms,
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) struct ResolvedPair {
    pub(crate) outcome: ResolvedOutcome,
    pub(crate) expires_at: Instant,
}

#[derive(Clone, Debug)]
pub(crate) enum ResolvedOutcome {
    Approved {
        token: String,
        device_id: String,
        device_name: String,
    },
    Denied,
}

#[derive(Clone, Debug)]
pub(crate) struct EphemeralSession {
    pub(crate) device_id: String,
    pub(crate) name: String,
    pub(crate) ip: String,
    pub(crate) last_seen_ms: u64,
}

pub(crate) struct State {
    pub(crate) config: config::Config,
    pub(crate) update: UpdatePhase,
    pub(crate) update_busy: bool,
    pub(crate) interfaces: Vec<NetInterface>,
    pub(crate) themes: Vec<themes::ThemeEntry>,
    pub(crate) theme_issues: Vec<ThemeIssueView>,
    pub(crate) pending: Vec<PendingRequest>,
    pub(crate) resolved: HashMap<String, ResolvedPair>,
    pub(crate) ephemeral: HashMap<String, EphemeralSession>,
    pub(crate) device_idle_timeout_ms: u64,
    pub(crate) paste_status: PasteStatus,
    pub(crate) autostart: bool,
    pub(crate) service_running: bool,
    pub(crate) service_error: Option<ServiceError>,
    pub(crate) port_fallback: Option<PortFallback>,
    pub(crate) active_port: u16,
}

pub(crate) struct ActionRunner {
    tx: std::sync::mpsc::Sender<Box<dyn FnOnce() + Send + 'static>>,
}

impl ActionRunner {
    fn new() -> Self {
        let (tx, rx) = std::sync::mpsc::channel::<Box<dyn FnOnce() + Send + 'static>>();
        let _ = std::thread::Builder::new()
            .name("cursordrop-actions".to_string())
            .stack_size(256 * 1024)
            .spawn(move || {
                while let Ok(job) = rx.recv() {
                    let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(job));
                }
            });
        Self { tx }
    }

    pub(crate) async fn run<T: Send + 'static>(
        &self,
        job: impl FnOnce() -> T + Send + 'static,
    ) -> Result<T, tokio::sync::oneshot::error::RecvError> {
        let (tx, rx) = tokio::sync::oneshot::channel();
        let _ = self.tx.send(Box::new(move || {
            let _ = tx.send(job());
        }));
        rx.await
    }
}

pub(crate) struct Inner {
    pub(crate) config_path: PathBuf,
    pub(crate) custom_theme_dir: PathBuf,
    pub(crate) state: Mutex<State>,
    pub(crate) persist_lock: Mutex<()>,
    pub(crate) notices: Mutex<Vec<Notice>>,
    pub(crate) wake: Mutex<Option<Arc<dyn Fn() + Send + Sync>>>,
    pub(crate) history: history::History,
    pub(crate) actions: Arc<dyn actuator::DesktopActions>,
    pub(crate) action_runner: ActionRunner,
    pub(crate) targets: Arc<focus::TargetService>,
    pub(crate) agents: Arc<agents::AgentService>,
    pub(crate) windows: Arc<windows::WindowService>,
    pub(crate) autostart: Arc<dyn system::Autostart>,
    pub(crate) paste_status_provider: Arc<dyn Fn() -> PasteStatus + Send + Sync>,
    pub(crate) tls: tls::TlsIdentity,
    pub(crate) resolved_ttl: Duration,
    pub(crate) pending_ttl: Duration,
    pub(crate) send_gate: Arc<tokio::sync::Semaphore>,
    pub(crate) input_slots: Arc<tokio::sync::Semaphore>,
    pub(crate) input_handshakes: Arc<tokio::sync::Semaphore>,
    pub(crate) event_slots: Arc<tokio::sync::Semaphore>,
    pub(crate) auth_epoch: AtomicU64,
    pub(crate) server_task: Mutex<Option<server::ServerHandle>>,
    pub(crate) port_lock: Mutex<()>,
    pub(crate) pending_stop: Mutex<Option<std::thread::JoinHandle<()>>>,
}

pub(crate) fn lock_state(inner: &Inner) -> MutexGuard<'_, State> {
    inner
        .state
        .lock()
        .unwrap_or_else(|error| error.into_inner())
}

fn lock_server_task(inner: &Inner) -> MutexGuard<'_, Option<server::ServerHandle>> {
    inner
        .server_task
        .lock()
        .unwrap_or_else(|error| error.into_inner())
}

fn lock_pending_stop(inner: &Inner) -> MutexGuard<'_, Option<std::thread::JoinHandle<()>>> {
    inner
        .pending_stop
        .lock()
        .unwrap_or_else(|error| error.into_inner())
}

fn lock_notices(inner: &Inner) -> MutexGuard<'_, Vec<Notice>> {
    inner
        .notices
        .lock()
        .unwrap_or_else(|error| error.into_inner())
}

pub(crate) fn bump_auth_epoch(inner: &Inner) {
    inner.auth_epoch.fetch_add(1, Ordering::Release);
}

pub(crate) fn ct_eq(first: &str, second: &str) -> bool {
    use subtle::ConstantTimeEq;
    first.as_bytes().ct_eq(second.as_bytes()).into()
}

pub(crate) fn wake(inner: &Inner) {
    let callback = {
        inner
            .wake
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .clone()
    };
    if let Some(callback) = callback {
        callback();
    }
}

pub(crate) fn prune_expired_pending(inner: &Inner) -> bool {
    let now_ms = config::now_epoch_ms();
    let ttl_ms = u64::try_from(inner.pending_ttl.as_millis()).unwrap_or(u64::MAX);
    let removed = {
        let mut state = lock_state(inner);
        let before = state.pending.len();
        state
            .pending
            .retain(|request| now_ms.saturating_sub(request.created_at_ms) < ttl_ms);
        before != state.pending.len()
    };
    if removed {
        wake(inner);
    }
    removed
}

// Lock order: persist_lock then state; callers must drop state before persisting.
pub(crate) fn persist_config(inner: &Inner) {
    if let Err(error) = persist_config_result(inner) {
        tracing::warn!("failed to persist config: {error}");
    }
}

fn persist_config_result(inner: &Inner) -> std::io::Result<()> {
    let _guard = inner
        .persist_lock
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    let config = {
        let state = lock_state(inner);
        state.config.clone()
    };
    config::write_json_atomic(&inner.config_path, &config)
}

pub(crate) fn set_quick_actions_inner(
    inner: &Inner,
    next: quick_actions::QuickActionsState,
) -> Result<(), String> {
    let _guard = inner
        .persist_lock
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    let mut candidate = {
        let state = lock_state(inner);
        state.config.clone()
    };
    candidate.quick_actions = next.clone();
    if let Err(error) = config::write_json_atomic(&inner.config_path, &candidate) {
        tracing::warn!("failed to persist quick actions: {error}");
        return Err("Could not save quick actions".to_string());
    }
    lock_state(inner).config.quick_actions = next;
    Ok(())
}

fn startup_fallback_ports(initial: u16) -> impl Iterator<Item = u16> {
    let above = (initial.saturating_add(1)..=u16::MAX).filter(move |port| *port != initial);
    let below = (1024..initial).rev();
    above.take(64).chain(below.take(64))
}

fn classify_bind_error(port: u16, error: &std::io::Error) -> (PortError, ServiceError) {
    match error.kind() {
        std::io::ErrorKind::AddrInUse => (PortError::InUse, ServiceError::PortInUse(port)),
        std::io::ErrorKind::PermissionDenied => (
            PortError::PermissionDenied,
            ServiceError::PermissionDenied(port),
        ),
        _ => {
            let message = format!("Failed to bind port {port}: {error}");
            (
                PortError::Other(message.clone()),
                ServiceError::Other(message),
            )
        }
    }
}

enum ServiceStartup {
    Started {
        handle: server::ServerHandle,
        port: u16,
        fallback_from: Option<u16>,
    },
    Failed(ServiceError),
}

fn start_service(inner: &Arc<Inner>, runtime: &Runtime, initial_port: u16) -> ServiceStartup {
    match server::start(inner, runtime, initial_port) {
        Ok(handle) => ServiceStartup::Started {
            handle,
            port: initial_port,
            fallback_from: None,
        },
        Err(error) => {
            let (_, service_error) = classify_bind_error(initial_port, &error);
            tracing::warn!("failed to start HTTPS server on port {initial_port}: {error}");
            let fallback =
                startup_fallback_ports(initial_port).find_map(|port| {
                    match server::start(inner, runtime, port) {
                        Ok(handle) => Some((port, handle)),
                        Err(candidate_error) => {
                            tracing::debug!(
                                "fallback port {port} is unavailable: {candidate_error}"
                            );
                            None
                        }
                    }
                });
            match fallback {
                Some((port, handle)) => {
                    tracing::warn!(
                        "port {initial_port} was busy; started HTTPS server on port {port}"
                    );
                    ServiceStartup::Started {
                        handle,
                        port,
                        fallback_from: Some(initial_port),
                    }
                }
                None => ServiceStartup::Failed(service_error),
            }
        }
    }
}

pub(crate) fn select_theme_inner(inner: &Inner, id: &str) -> Result<(), String> {
    let changed = {
        let mut state = lock_state(inner);
        if !state.themes.iter().any(|theme| theme.view.id == id) {
            return Err(format!("Unknown theme: {id}"));
        }
        if state.config.selected_theme == id {
            false
        } else {
            state.config.selected_theme = id.to_string();
            true
        }
    };
    if changed {
        persist_config(inner);
        wake(inner);
    }
    Ok(())
}

pub(crate) fn refresh_themes_inner(inner: &Inner) -> Vec<ThemeView> {
    let (theme_entries, theme_issues) = themes::scan_themes(&inner.custom_theme_dir);
    let views = theme_entries
        .iter()
        .map(|theme| theme.view.clone())
        .collect::<Vec<_>>();
    let mut should_persist = false;

    {
        let mut state = lock_state(inner);
        state.themes = theme_entries;
        state.theme_issues = theme_issues;
        if !state
            .themes
            .iter()
            .any(|theme| theme.view.id == state.config.selected_theme)
        {
            let fallback = themes::fallback_theme_id(&state.themes);
            if state.config.selected_theme != fallback {
                state.config.selected_theme = fallback;
                should_persist = true;
            }
        }
    }

    if should_persist {
        persist_config(inner);
    }
    wake(inner);
    views
}

pub struct Backend {
    inner: Arc<Inner>,
    runtime: Option<tokio::runtime::Runtime>,
    first_run: bool,
}

impl Backend {
    pub fn new() -> Result<Self, CoreError> {
        let data_dir = config::data_dir()?;
        let status_provider: Arc<dyn Fn() -> PasteStatus + Send + Sync> =
            Arc::new(system::platform_paste_status);
        let backend = Self::create(
            data_dir,
            Arc::new(actuator::SystemActions::system()),
            Arc::new(system::SystemAutostart),
            status_provider,
            Arc::new(focus::SystemTargetWatcher::new()),
            vec![Arc::new(agents::HerdrAgentProvider::new())],
            windows::system_window_source(),
            Duration::from_secs(120),
        )?;
        updater::spawn(backend.inner.clone());
        Ok(backend)
    }

    #[allow(clippy::too_many_arguments)]
    fn create(
        data_dir: PathBuf,
        actions: Arc<dyn actuator::DesktopActions>,
        autostart: Arc<dyn system::Autostart>,
        paste_status_provider: Arc<dyn Fn() -> PasteStatus + Send + Sync>,
        target_watcher: Arc<dyn focus::TargetWatcher>,
        agent_providers: Vec<Arc<dyn agents::AgentProvider>>,
        window_source: Arc<dyn windows::WindowSource>,
        resolved_ttl: Duration,
    ) -> Result<Self, CoreError> {
        std::fs::create_dir_all(&data_dir).map_err(CoreError::Io)?;

        let config_path = data_dir.join("config.json");
        let custom_theme_dir = data_dir.join("themes");
        let first_run = !config_path.exists();
        let mut config = config::load_or_init(&config_path);
        let history = history::History::open(&data_dir).map_err(CoreError::Other)?;

        let mut config_dirty = false;
        if !config.legacy_messages.is_empty() {
            let legacy = std::mem::take(&mut config.legacy_messages);
            match history.migrate_legacy(&legacy) {
                Ok(count) => {
                    tracing::info!("migrated {count} message(s) from config.json into history.db");
                    config_dirty = true;
                }
                Err(error) => {
                    tracing::warn!("failed to migrate legacy message history: {error}");
                    config.legacy_messages = legacy;
                }
            }
        }

        let now_ms = config::now_epoch_ms();
        if devices::retain_active_devices(&mut config, now_ms, DEVICE_IDLE_TIMEOUT_MS) {
            config_dirty = true;
        }

        let interfaces = net::scan_interfaces();
        if !interfaces
            .iter()
            .any(|interface| interface.id == config.selected_interface)
        {
            let selected = net::preferred_interface(&interfaces)
                .map(|interface| interface.id.clone())
                .unwrap_or_default();
            if config.selected_interface != selected {
                config.selected_interface = selected;
                config_dirty = true;
            }
        }

        let tls_identity = tls::load_or_generate(&data_dir, &interfaces)
            .map_err(|error| CoreError::Other(format!("failed to initialize TLS: {error}")))?;

        let (theme_entries, theme_issues) = themes::scan_themes(&custom_theme_dir);
        if !theme_entries
            .iter()
            .any(|theme| theme.view.id == config.selected_theme)
        {
            let fallback = themes::fallback_theme_id(&theme_entries);
            if config.selected_theme != fallback {
                config.selected_theme = fallback;
                config_dirty = true;
            }
        }
        if config_dirty && let Err(error) = config::write_json_atomic(&config_path, &config) {
            tracing::warn!("failed to persist config: {error}");
        }

        let autostart_state = match autostart.is_enabled() {
            Ok(enabled) => enabled,
            Err(error) => {
                tracing::debug!("autostart state unavailable: {error}");
                config.autostart
            }
        };
        let paste_status = paste_status_provider();

        let runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .thread_name("cursordrop-net")
            .build()
            .map_err(CoreError::Io)?;

        let initial_port = config.port;
        let state = State {
            config,
            update: UpdatePhase::Idle,
            update_busy: false,
            interfaces,
            themes: theme_entries,
            theme_issues,
            pending: Vec::new(),
            resolved: HashMap::new(),
            ephemeral: HashMap::new(),
            device_idle_timeout_ms: DEVICE_IDLE_TIMEOUT_MS,
            paste_status,
            autostart: autostart_state,
            service_running: false,
            service_error: None,
            port_fallback: None,
            active_port: 0,
        };

        let inner = Arc::new(Inner {
            config_path,
            custom_theme_dir,
            state: Mutex::new(state),
            persist_lock: Mutex::new(()),
            notices: Mutex::new(Vec::new()),
            wake: Mutex::new(None),
            history,
            actions,
            action_runner: ActionRunner::new(),
            targets: focus::TargetService::new(target_watcher),
            agents: agents::AgentService::new(agent_providers),
            windows: windows::WindowService::new(window_source),
            autostart,
            paste_status_provider,
            tls: tls_identity,
            resolved_ttl,
            pending_ttl: resolved_ttl,
            send_gate: Arc::new(tokio::sync::Semaphore::new(1)),
            input_slots: Arc::new(tokio::sync::Semaphore::new(input::MAX_INPUT_CONNECTIONS)),
            input_handshakes: Arc::new(tokio::sync::Semaphore::new(input::MAX_INPUT_HANDSHAKES)),
            event_slots: Arc::new(tokio::sync::Semaphore::new(focus::MAX_EVENT_CONNECTIONS)),
            auth_epoch: AtomicU64::new(0),
            server_task: Mutex::new(None),
            port_lock: Mutex::new(()),
            pending_stop: Mutex::new(None),
        });

        match start_service(&inner, &runtime, initial_port) {
            ServiceStartup::Started {
                handle,
                port,
                fallback_from,
            } => {
                let mut state = lock_state(&inner);
                state.service_running = true;
                state.service_error = None;
                state.active_port = port;
                if let Some(from) = fallback_from {
                    state.port_fallback = Some(PortFallback { from, to: port });
                }
                drop(state);
                *lock_server_task(&inner) = Some(handle);
            }
            ServiceStartup::Failed(service_error) => {
                let mut state = lock_state(&inner);
                state.service_running = false;
                state.service_error = Some(service_error);
                state.active_port = 0;
            }
        }

        Ok(Self {
            inner,
            runtime: Some(runtime),
            first_run,
        })
    }

    #[cfg(test)]
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn create_for_test(
        data_dir: PathBuf,
        actions: Arc<dyn actuator::DesktopActions>,
        autostart: Arc<dyn system::Autostart>,
        paste_status_provider: Arc<dyn Fn() -> PasteStatus + Send + Sync>,
        target_watcher: Arc<dyn focus::TargetWatcher>,
        agent_providers: Vec<Arc<dyn agents::AgentProvider>>,
        window_source: Arc<dyn windows::WindowSource>,
        resolved_ttl: Duration,
    ) -> Result<Self, CoreError> {
        Self::create(
            data_dir,
            actions,
            autostart,
            paste_status_provider,
            target_watcher,
            agent_providers,
            window_source,
            resolved_ttl,
        )
    }

    #[cfg(test)]
    pub(crate) fn refresh_agents_for_test(&self) {
        self.inner.agents.refresh();
    }

    #[cfg(test)]
    pub(crate) fn refresh_windows_for_test(&self) {
        self.inner.windows.refresh();
    }

    pub fn was_first_run(&self) -> bool {
        self.first_run
    }

    pub fn set_wake(&self, wake: Box<dyn Fn() + Send + Sync>) {
        let callback: Arc<dyn Fn() + Send + Sync> = Arc::from(wake);
        *self
            .inner
            .wake
            .lock()
            .unwrap_or_else(|error| error.into_inner()) = Some(callback);
    }

    pub fn snapshot(&self) -> Snapshot {
        prune_expired_pending(&self.inner);
        let state = lock_state(&self.inner);
        let language = Lang::parse(&state.config.language).unwrap_or(Lang::Zh);
        let now_ms = config::now_epoch_ms();
        let timeout_ms = state.device_idle_timeout_ms;
        let mut devices: Vec<DeviceView> = state
            .config
            .devices
            .iter()
            .map(|device| DeviceView {
                id: device.id.clone(),
                name: device.name.clone(),
                ip: device.ip.clone(),
                last_seen_ms: device.last_seen_ms,
                remembered: true,
            })
            .collect();
        devices.extend(
            state
                .ephemeral
                .values()
                .filter(|session| !device_idle_expired(session.last_seen_ms, now_ms, timeout_ms))
                .map(|session| DeviceView {
                    id: session.device_id.clone(),
                    name: session.name.clone(),
                    ip: session.ip.clone(),
                    last_seen_ms: session.last_seen_ms,
                    remembered: false,
                }),
        );
        let pending = state.pending.iter().map(PendingRequest::view).collect();
        let theme_views = state
            .themes
            .iter()
            .map(|theme| theme.view.clone())
            .collect();
        let theme_issues = state.theme_issues.clone();
        Snapshot {
            port: if state.service_running {
                state.active_port
            } else {
                state.config.port
            },
            service_running: state.service_running,
            service_error: state.service_error.clone(),
            port_fallback: state.port_fallback,
            interfaces: state.interfaces.clone(),
            selected_interface: state.config.selected_interface.clone(),
            pair_token: state.config.pair_token.clone(),
            devices,
            pending,
            themes: theme_views,
            theme_issues,
            selected_theme: state.config.selected_theme.clone(),
            custom_theme_dir: self.inner.custom_theme_dir.clone(),
            cert_fingerprint: self.inner.tls.fingerprint.clone(),
            remember_devices: state.config.remember_devices,
            auto_update: state.config.auto_update,
            update: state.update.clone(),
            language,
            autostart: state.autostart,
            paste_status: state.paste_status,
            version: APP_VERSION,
        }
    }

    pub fn language(&self) -> Lang {
        let language = lock_state(&self.inner).config.language.clone();
        Lang::parse(&language).unwrap_or(Lang::Zh)
    }

    pub fn take_notices(&self) -> Vec<Notice> {
        let mut notices = lock_notices(&self.inner);
        std::mem::take(&mut *notices)
    }

    pub fn set_port(&self, port: u16) -> Result<(), PortError> {
        if !(1024..=65535).contains(&port) {
            {
                let mut state = lock_state(&self.inner);
                state.service_error = Some(ServiceError::Other(format!("Invalid port {port}")));
            }
            wake(&self.inner);
            return Err(PortError::InvalidPort);
        }

        let port_guard = self
            .inner
            .port_lock
            .lock()
            .unwrap_or_else(|error| error.into_inner());

        {
            let mut state = lock_state(&self.inner);
            if state.service_running && state.active_port == port {
                let had_error = state.service_error.take().is_some();
                let had_fallback = state.port_fallback.take().is_some();
                let config_changed = state.config.port != port;
                if config_changed {
                    state.config.port = port;
                }
                drop(state);
                if config_changed {
                    persist_config(&self.inner);
                }
                drop(port_guard);
                if had_error || had_fallback || config_changed {
                    wake(&self.inner);
                }
                return Ok(());
            }
        }

        let Some(runtime) = self.runtime.as_ref() else {
            return Err(PortError::Other("Server runtime is stopped".to_string()));
        };

        if let Some(stop_thread) = lock_pending_stop(&self.inner).take() {
            let _ = stop_thread.join();
        }

        match server::start(&self.inner, runtime, port) {
            Ok(new_handle) => {
                let old_handle = {
                    let mut state = lock_state(&self.inner);
                    state.config.port = port;
                    state.service_running = true;
                    state.service_error = None;
                    state.port_fallback = None;
                    state.active_port = port;
                    let mut task = lock_server_task(&self.inner);
                    task.replace(new_handle)
                };
                if let Some(old_handle) = old_handle {
                    let stop_thread = std::thread::spawn(move || old_handle.stop());
                    *lock_pending_stop(&self.inner) = Some(stop_thread);
                }
                persist_config(&self.inner);
                drop(port_guard);
                wake(&self.inner);
                Ok(())
            }
            Err(error) => {
                let (port_error, service_error) = classify_bind_error(port, &error);
                tracing::warn!("failed to bind HTTPS server on port {port}: {error}");
                {
                    let mut state = lock_state(&self.inner);
                    state.service_error = Some(service_error);
                }
                drop(port_guard);
                wake(&self.inner);
                Err(port_error)
            }
        }
    }

    pub fn refresh_paste_status(&self) -> PasteStatus {
        let status = (self.inner.paste_status_provider)();
        let changed = {
            let mut state = lock_state(&self.inner);
            let changed = state.paste_status != status;
            state.paste_status = status;
            changed
        };
        if changed {
            wake(&self.inner);
        }
        status
    }

    pub fn set_remember_devices(&self, remember: bool) {
        devices::set_remember_devices(&self.inner, remember);
    }

    pub fn resolve_pending(&self, request_id: &str, allow: bool) {
        devices::resolve_pending(&self.inner, request_id, allow);
    }

    pub fn remove_device(&self, device_id: &str) {
        devices::remove_device(&self.inner, device_id);
    }

    pub fn remove_all_devices(&self) {
        devices::remove_all_devices(&self.inner);
    }

    pub fn select_interface(&self, id: &str) {
        let changed = {
            let mut state = lock_state(&self.inner);
            if state.interfaces.iter().any(|interface| interface.id == id)
                && state.config.selected_interface != id
            {
                state.config.selected_interface = id.to_string();
                true
            } else {
                false
            }
        };
        if changed {
            persist_config(&self.inner);
            wake(&self.inner);
        }
    }

    pub fn select_theme(&self, id: &str) -> Result<(), String> {
        select_theme_inner(&self.inner, id)
    }

    pub fn refresh_themes(&self) -> Vec<ThemeView> {
        refresh_themes_inner(&self.inner)
    }

    pub fn set_auto_update(&self, on: bool) {
        let changed = {
            let mut state = lock_state(&self.inner);
            if state.config.auto_update == on {
                false
            } else {
                state.config.auto_update = on;
                true
            }
        };
        if changed {
            persist_config(&self.inner);
            wake(&self.inner);
        }
    }

    pub fn check_update(&self) {
        updater::check_now(&self.inner);
    }

    pub fn install_update(&self) {
        updater::install_now(&self.inner);
    }

    pub fn dismiss_update(&self, version: &str) {
        updater::dismiss(&self.inner, version);
    }

    pub fn clear_update_error(&self) {
        updater::clear_update_error(&self.inner);
    }

    pub fn set_language(&self, lang: Lang) {
        {
            let mut state = lock_state(&self.inner);
            state.config.language = lang.code().to_string();
        }
        persist_config(&self.inner);
        wake(&self.inner);
    }

    pub fn set_autostart(&self, on: bool) -> Result<(), String> {
        let result = if on {
            self.inner.autostart.enable()
        } else {
            self.inner.autostart.disable()
        };

        match result {
            Ok(()) => {
                {
                    let mut state = lock_state(&self.inner);
                    state.config.autostart = on;
                    state.autostart = on;
                }
                persist_config(&self.inner);
                wake(&self.inner);
                Ok(())
            }
            Err(message) => {
                if let Ok(actual) = self.inner.autostart.is_enabled() {
                    let mut state = lock_state(&self.inner);
                    state.autostart = actual;
                }
                wake(&self.inner);
                Err(message)
            }
        }
    }

    pub fn clear_history(&self) -> Result<(), String> {
        self.inner.history.delete_all().map(|_| ())?;
        wake(&self.inner);
        Ok(())
    }

    pub fn clear_history_older_than(&self, days: u32) -> Result<(), String> {
        let cutoff = config::now_epoch_ms().saturating_sub(u64::from(days) * 24 * 60 * 60 * 1000);
        self.inner.history.delete_older_than(cutoff)?;
        wake(&self.inner);
        Ok(())
    }

    pub fn open_custom_theme_dir(&self) -> Result<(), String> {
        std::fs::create_dir_all(&self.inner.custom_theme_dir)
            .map_err(|error| format!("Failed to create custom theme directory: {error}"))?;
        let _ = self.refresh_themes();
        system::open_path_in_file_manager(&self.inner.custom_theme_dir)
    }

    pub fn open_accessibility_settings(&self) -> Result<(), String> {
        system::open_accessibility_settings()
    }
}

impl Drop for Backend {
    fn drop(&mut self) {
        {
            let mut state = lock_state(&self.inner);
            devices::flush_last_seen(&mut state.config);
        }
        persist_config(&self.inner);
        if let Some(stop_thread) = lock_pending_stop(&self.inner).take() {
            let _ = stop_thread.join();
        }
        if let Some(handle) = lock_server_task(&self.inner).take() {
            handle.abort();
        }
        if let Some(runtime) = self.runtime.take() {
            runtime.shutdown_timeout(Duration::from_millis(500));
        }
    }
}
