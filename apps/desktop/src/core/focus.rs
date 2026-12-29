use std::convert::Infallible;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, Uri};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use futures_util::stream::{Stream, unfold};
use serde::Serialize;
use tokio::sync::watch;

use super::agents::AgentSubscription;
use super::http::json_error;
use super::server::{bearer_token, query_param};
use super::windows::WindowSubscription;
use super::{Inner, Lang, devices};

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub(crate) mod herdr;
mod system;

pub(crate) use system::SystemTargetWatcher;
#[cfg(target_os = "macos")]
pub(crate) use system::raise_application_windows;

pub(crate) const EVENT_RECHECK_INTERVAL: Duration = Duration::from_secs(1);
pub(crate) const HEARTBEAT_INTERVAL: Duration = Duration::from_secs(20);
pub(crate) const MAX_EVENT_CONNECTIONS: usize = 8;
pub(crate) const EVENT_STREAM_LIFETIME: Duration = Duration::from_secs(15 * 60);
pub(crate) const MAX_APP_CHARS: usize = 80;
pub(crate) const MAX_CONTEXT_CHARS: usize = 160;
pub(crate) const MAX_ANCHOR_CHARS: usize = 120;
pub(crate) const MAX_DETAILS: usize = 8;
pub(crate) const MAX_LABEL_CHARS: usize = 12;
pub(crate) const MAX_VALUE_CHARS: usize = 200;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum TargetState {
    Target,
    None,
    Unknown,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct TargetLine {
    pub(crate) app: String,
    pub(crate) context: String,
    pub(crate) anchor: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct TargetDetail {
    pub(crate) label: String,
    pub(crate) value: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct TargetSnapshot {
    pub(crate) state: TargetState,
    pub(crate) line: TargetLine,
    pub(crate) details: Vec<TargetDetail>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum RawSnapshot {
    Target(Box<RawTarget>),
    None,
    Unknown,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct RawTarget {
    pub(crate) app: String,
    pub(crate) window_title: Option<String>,
    pub(crate) fullscreen: bool,
    pub(crate) adapter: RawAdapter,
}

#[derive(Clone, Debug, PartialEq, Eq)]
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub(crate) enum RawAdapter {
    Generic,
    Chrome {
        tab_title: Option<String>,
        domain: Option<String>,
    },
    Herdr {
        workspace: Option<String>,
        tab: Option<String>,
        pane_label: Option<String>,
        agent: Option<String>,
        agent_status: Option<String>,
        terminal_title: Option<String>,
        cwd: Option<String>,
    },
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|error| error.into_inner())
}

pub(crate) type TargetPublisher = Arc<dyn Fn(RawSnapshot) + Send + Sync>;

pub(crate) trait TargetWatcher: Send + Sync + 'static {
    fn read(&self) -> RawSnapshot;
    fn watch(&self, publish: TargetPublisher) -> Box<dyn TargetWatchHandle>;
}

pub(crate) trait TargetWatchHandle: Send + Sync {
    fn stop(self: Box<Self>);
}

struct TargetServiceInner {
    subscribers: usize,
    latest: Option<RawSnapshot>,
    handle: Option<Box<dyn TargetWatchHandle>>,
    starting: bool,
    generation: u64,
}

pub(crate) struct TargetService {
    watcher: Arc<dyn TargetWatcher>,
    notify: watch::Sender<u64>,
    inner: Mutex<TargetServiceInner>,
}

pub(crate) struct TargetSubscription {
    service: Arc<TargetService>,
}

impl TargetService {
    pub(crate) fn new(watcher: Arc<dyn TargetWatcher>) -> Arc<Self> {
        Arc::new(Self {
            watcher,
            notify: watch::Sender::new(0),
            inner: Mutex::new(TargetServiceInner {
                subscribers: 0,
                latest: None,
                handle: None,
                starting: false,
                generation: 0,
            }),
        })
    }

    fn store(&self, generation: u64, raw: RawSnapshot) {
        let accepted = {
            let mut inner = lock(&self.inner);
            if inner.generation == generation && inner.subscribers > 0 {
                inner.latest = Some(raw);
                true
            } else {
                false
            }
        };
        if accepted {
            self.notify.send_modify(|generation| {
                *generation = generation.wrapping_add(1);
            });
        }
    }

    pub(crate) fn subscribe(self: &Arc<Self>) -> TargetSubscription {
        let start_generation = {
            let mut inner = lock(&self.inner);
            inner.subscribers += 1;
            if inner.subscribers == 1 && !inner.starting {
                inner.starting = true;
                inner.generation = inner.generation.wrapping_add(1);
                Some(inner.generation)
            } else {
                None
            }
        };
        if let Some(generation) = start_generation {
            let initial = self.watcher.read();
            let weak = Arc::downgrade(self);
            let publish: TargetPublisher = Arc::new(move |raw| {
                if let Some(service) = weak.upgrade() {
                    service.store(generation, raw);
                }
            });
            let mut pending_handle = Some(self.watcher.watch(publish));
            let installed = {
                let mut inner = lock(&self.inner);
                if inner.starting && inner.generation == generation && inner.subscribers > 0 {
                    inner.handle = pending_handle.take();
                    inner.starting = false;
                    true
                } else {
                    false
                }
            };
            if installed {
                self.store(generation, initial);
            } else if let Some(handle) = pending_handle {
                handle.stop();
            }
        }
        TargetSubscription {
            service: Arc::clone(self),
        }
    }

    fn unsubscribe(&self) {
        let handle = {
            let mut inner = lock(&self.inner);
            inner.subscribers = inner.subscribers.saturating_sub(1);
            if inner.subscribers == 0 {
                inner.latest = None;
                inner.starting = false;
                inner.generation = inner.generation.wrapping_add(1);
                inner.handle.take()
            } else {
                None
            }
        };
        if let Some(handle) = handle {
            handle.stop();
        }
    }

    fn latest(&self) -> RawSnapshot {
        lock(&self.inner)
            .latest
            .clone()
            .unwrap_or(RawSnapshot::Unknown)
    }

    fn generation_receiver(&self) -> watch::Receiver<u64> {
        self.notify.subscribe()
    }
}

impl TargetSubscription {
    pub(crate) fn snapshot(&self) -> RawSnapshot {
        self.service.latest()
    }
}

impl Drop for TargetSubscription {
    fn drop(&mut self) {
        self.service.unsubscribe();
    }
}

struct Labels {
    window: &'static str,
    window_mode: &'static str,
    fullscreen: &'static str,
    workspace: &'static str,
    tab: &'static str,
    pane: &'static str,
    agent: &'static str,
    site: &'static str,
    tab_page: &'static str,
    directory: &'static str,
    no_target: &'static str,
    unknown: &'static str,
}

fn labels(lang: Lang) -> Labels {
    match lang {
        Lang::Zh => Labels {
            window: "窗口",
            window_mode: "窗口模式",
            fullscreen: "全屏",
            workspace: "工作区",
            tab: "tab",
            pane: "pane",
            agent: "agent",
            site: "站点",
            tab_page: "标签页",
            directory: "目录",
            no_target: "未指向窗口",
            unknown: "目标未知",
        },
        Lang::En => Labels {
            window: "Window",
            window_mode: "Window mode",
            fullscreen: "Full screen",
            workspace: "Workspace",
            tab: "tab",
            pane: "pane",
            agent: "agent",
            site: "Site",
            tab_page: "Tab",
            directory: "Directory",
            no_target: "No target window",
            unknown: "Target unknown",
        },
    }
}

/// Normalize whitespace/control characters and cap by characters with an ellipsis.
pub(crate) fn clean_text(raw: &str, max_chars: usize) -> String {
    let mut cleaned = String::new();
    let mut pending_space = false;
    for ch in raw.chars() {
        if matches!(
            ch,
            '\u{200B}'..='\u{200F}'
                | '\u{202A}'..='\u{202E}'
                | '\u{2060}'..='\u{2069}'
                | '\u{061C}'
                | '\u{FEFF}'
        ) {
            continue;
        }
        if ch.is_control() || ch.is_whitespace() {
            if !cleaned.is_empty() {
                pending_space = true;
            }
            continue;
        }
        if pending_space {
            cleaned.push(' ');
            pending_space = false;
        }
        cleaned.push(ch);
    }
    if cleaned.chars().count() <= max_chars {
        return cleaned;
    }
    if max_chars == 0 {
        return String::new();
    }
    let mut capped: String = cleaned.chars().take(max_chars - 1).collect();
    capped.push('…');
    capped
}

fn placeholder(state: TargetState, lang: Lang) -> TargetSnapshot {
    let labels = labels(lang);
    let app = match state {
        TargetState::None => labels.no_target,
        TargetState::Unknown | TargetState::Target => labels.unknown,
    };
    TargetSnapshot {
        state,
        line: TargetLine {
            app: app.to_string(),
            context: String::new(),
            anchor: String::new(),
        },
        details: Vec::new(),
    }
}

fn agent_status_label(status: &str, lang: Lang) -> String {
    let trimmed = clean_text(status, 24);
    let key = trimmed.to_ascii_lowercase();
    match lang {
        Lang::Zh => match key.as_str() {
            "working" => "工作中".to_string(),
            "idle" => "空闲".to_string(),
            "blocked" => "等待确认".to_string(),
            "done" => "已完成".to_string(),
            "unknown" => "未知".to_string(),
            _ => trimmed,
        },
        Lang::En => trimmed,
    }
}

/// Compact-line status stays English and title-cased (Working / Idle / ...).
fn display_status(status: &str) -> String {
    let cleaned = clean_text(status, 24);
    let mut chars = cleaned.chars();
    let Some(first) = chars.next() else {
        return String::new();
    };
    let mut out: String = first.to_uppercase().collect();
    out.extend(chars);
    out
}

fn compact_home(path: &str) -> String {
    #[cfg(not(target_os = "windows"))]
    {
        if let Ok(home) = std::env::var("HOME") {
            let home = home.trim_end_matches('/');
            if !home.is_empty() {
                if path == home {
                    return "~".to_string();
                }
                if let Some(rest) = path.strip_prefix(home)
                    && rest.starts_with('/')
                {
                    return format!("~{rest}");
                }
            }
        }
    }
    path.to_string()
}

struct DetailBuilder {
    rows: Vec<TargetDetail>,
}

impl DetailBuilder {
    fn new() -> Self {
        Self { rows: Vec::new() }
    }

    fn push(&mut self, label: &str, value: Option<String>) {
        if self.rows.len() >= MAX_DETAILS {
            return;
        }
        let value = match value {
            Some(value) => clean_text(&value, MAX_VALUE_CHARS),
            None => String::new(),
        };
        if value.is_empty() {
            return;
        }
        let label = clean_text(label, MAX_LABEL_CHARS);
        if label.is_empty() {
            return;
        }
        self.rows.push(TargetDetail { label, value });
    }

    fn finish(self) -> Vec<TargetDetail> {
        self.rows
    }
}

pub(crate) fn format_snapshot(raw: &RawSnapshot, lang: Lang) -> TargetSnapshot {
    let labels = labels(lang);
    let RawSnapshot::Target(target) = raw else {
        return placeholder(
            match raw {
                RawSnapshot::None => TargetState::None,
                _ => TargetState::Unknown,
            },
            lang,
        );
    };

    let app = {
        let cleaned = clean_text(&target.app, MAX_APP_CHARS);
        if cleaned.is_empty() {
            match lang {
                Lang::Zh => "应用".to_string(),
                Lang::En => "App".to_string(),
            }
        } else {
            cleaned
        }
    };
    let window_title = target
        .window_title
        .as_deref()
        .map(|title| clean_text(title, MAX_ANCHOR_CHARS))
        .filter(|title| !title.is_empty());

    let mut details = DetailBuilder::new();
    details.push(labels.window, window_title.clone());
    if target.fullscreen {
        details.push(labels.window_mode, Some(labels.fullscreen.to_string()));
    }

    let context;
    let anchor;

    match &target.adapter {
        RawAdapter::Generic => {
            context = String::new();
            anchor = window_title
                .as_deref()
                .filter(|title| !title.eq_ignore_ascii_case(&app))
                .unwrap_or_default()
                .to_string();
        }
        RawAdapter::Chrome { tab_title, domain } => {
            context = tab_title
                .as_deref()
                .map(|value| clean_text(value, MAX_CONTEXT_CHARS))
                .unwrap_or_default();
            let mut chrome_anchor = domain
                .as_deref()
                .map(|value| clean_text(value, MAX_ANCHOR_CHARS))
                .unwrap_or_default();
            if context.is_empty() && chrome_anchor.is_empty() {
                chrome_anchor = window_title.clone().unwrap_or_default();
            }
            anchor = chrome_anchor;
            details.push(labels.tab_page, tab_title.clone());
            details.push(labels.site, domain.clone());
        }
        RawAdapter::Herdr {
            workspace,
            tab,
            pane_label,
            agent,
            agent_status,
            terminal_title,
            cwd,
        } => {
            let clean_part = |value: &Option<String>| {
                value
                    .as_deref()
                    .map(|part| clean_text(part, MAX_CONTEXT_CHARS))
                    .filter(|part| !part.is_empty())
            };
            let workspace_text = clean_part(workspace);
            let tab_text = clean_part(tab);
            context = match (workspace_text, tab_text) {
                (Some(workspace_text), Some(tab_text)) => {
                    let separator = " › ";
                    let tab_len = tab_text.chars().count();
                    let sep_len = separator.chars().count();
                    let budget = MAX_CONTEXT_CHARS.saturating_sub(tab_len + sep_len);
                    if budget > 0 {
                        let workspace_part = clean_text(&workspace_text, budget);
                        format!("{workspace_part}{separator}{tab_text}")
                    } else {
                        clean_text(&tab_text, MAX_CONTEXT_CHARS)
                    }
                }
                (Some(workspace_text), None) => clean_text(&workspace_text, MAX_CONTEXT_CHARS),
                (None, Some(tab_text)) => clean_text(&tab_text, MAX_CONTEXT_CHARS),
                (None, None) => String::new(),
            };

            let clean_anchor_part = |value: &Option<String>| {
                value
                    .as_deref()
                    .map(|part| clean_text(part, MAX_ANCHOR_CHARS))
                    .filter(|part| !part.is_empty())
            };
            let explicit_pane =
                clean_anchor_part(pane_label).or_else(|| clean_anchor_part(terminal_title));
            let anchor_base = explicit_pane
                .clone()
                .or_else(|| clean_anchor_part(agent))
                .or_else(|| window_title.clone())
                .unwrap_or_default();
            let status = agent_status
                .as_deref()
                .map(display_status)
                .unwrap_or_default();
            anchor = match (anchor_base.is_empty(), status.is_empty()) {
                (false, false) => {
                    let suffix = format!(" · {status}");
                    let budget = MAX_ANCHOR_CHARS.saturating_sub(suffix.chars().count());
                    if budget > 0 {
                        format!("{}{}", clean_text(&anchor_base, budget), suffix)
                    } else {
                        clean_text(&status, MAX_ANCHOR_CHARS)
                    }
                }
                (false, true) => anchor_base,
                (true, false) => status,
                (true, true) => String::new(),
            };

            details.push(labels.workspace, workspace.clone());
            details.push(labels.tab, tab.clone());
            details.push(labels.pane, explicit_pane);
            let agent_line = agent.as_ref().map(|name| {
                let status = agent_status
                    .as_deref()
                    .map(|status| agent_status_label(status, lang));
                match status {
                    Some(status) if !status.is_empty() => format!("{name} · {status}"),
                    _ => name.clone(),
                }
            });
            details.push(labels.agent, agent_line);
            details.push(labels.directory, cwd.as_deref().map(compact_home));
        }
    }

    TargetSnapshot {
        state: TargetState::Target,
        line: TargetLine {
            app,
            context: clean_text(&context, MAX_CONTEXT_CHARS),
            anchor: clean_text(&anchor, MAX_ANCHOR_CHARS),
        },
        details: details.finish(),
    }
}

struct EventsStreamState {
    inner: Arc<Inner>,
    token: String,
    lang: Lang,
    subscription: TargetSubscription,
    agents_subscription: AgentSubscription,
    _permit: tokio::sync::OwnedSemaphorePermit,
    rx: watch::Receiver<u64>,
    agents_rx: watch::Receiver<u64>,
    seen_target_generation: u64,
    seen_agents_generation: u64,
    last: Option<String>,
    last_agents: Option<String>,
    recheck: tokio::time::Interval,
    expires_at: tokio::time::Instant,
}

fn build_target_stream(
    inner: Arc<Inner>,
    token: String,
    lang: Lang,
    subscription: TargetSubscription,
    agents_subscription: AgentSubscription,
    permit: tokio::sync::OwnedSemaphorePermit,
) -> impl Stream<Item = Result<Event, Infallible>> {
    let rx = inner.targets.generation_receiver();
    let agents_rx = inner.agents.generation_receiver();
    let recheck = tokio::time::interval_at(
        tokio::time::Instant::now() + EVENT_RECHECK_INTERVAL,
        EVENT_RECHECK_INTERVAL,
    );
    let expires_at = tokio::time::Instant::now() + EVENT_STREAM_LIFETIME;
    let state = EventsStreamState {
        inner,
        token,
        lang,
        subscription,
        agents_subscription,
        _permit: permit,
        rx,
        agents_rx,
        seen_target_generation: 0,
        seen_agents_generation: 0,
        last: None,
        last_agents: None,
        recheck,
        expires_at,
    };
    unfold(state, |state| async move {
        let EventsStreamState {
            inner,
            token,
            lang,
            subscription,
            agents_subscription,
            _permit,
            mut rx,
            mut agents_rx,
            mut seen_target_generation,
            mut seen_agents_generation,
            mut last,
            mut last_agents,
            mut recheck,
            expires_at,
        } = state;
        loop {
            if !devices::token_valid(&inner, &token) {
                return None;
            }
            if tokio::time::Instant::now() >= expires_at {
                return None;
            }
            let target_generation = *rx.borrow_and_update();
            if last.is_none() || target_generation != seen_target_generation {
                seen_target_generation = target_generation;
                let snapshot = format_snapshot(&subscription.snapshot(), lang);
                let Ok(json) = serde_json::to_string(&snapshot) else {
                    return None;
                };
                if last.as_deref() != Some(json.as_str()) {
                    last = Some(json.clone());
                    let event = Event::default().event("target").data(json);
                    return Some((
                        Ok::<Event, Infallible>(event),
                        EventsStreamState {
                            inner,
                            token,
                            lang,
                            subscription,
                            agents_subscription,
                            _permit,
                            rx,
                            agents_rx,
                            seen_target_generation,
                            seen_agents_generation,
                            last,
                            last_agents,
                            recheck,
                            expires_at,
                        },
                    ));
                }
            }
            let agents_generation = *agents_rx.borrow_and_update();
            if agents_generation != seen_agents_generation {
                seen_agents_generation = agents_generation;
                let agents_snapshot = agents_subscription.snapshot();
                if !agents_snapshot.is_empty() || last_agents.is_some() {
                    let Ok(agents_json) = serde_json::to_string(&agents_snapshot) else {
                        return None;
                    };
                    if last_agents.as_deref() != Some(agents_json.as_str()) {
                        last_agents = Some(agents_json.clone());
                        let event = Event::default().event("agents").data(agents_json);
                        return Some((
                            Ok::<Event, Infallible>(event),
                            EventsStreamState {
                                inner,
                                token,
                                lang,
                                subscription,
                                agents_subscription,
                                _permit,
                                rx,
                                agents_rx,
                                seen_target_generation,
                                seen_agents_generation,
                                last,
                                last_agents,
                                recheck,
                                expires_at,
                            },
                        ));
                    }
                }
            }
            tokio::select! {
                changed = rx.changed() => {
                    if changed.is_err() {
                        return None;
                    }
                }
                changed = agents_rx.changed() => {
                    if changed.is_err() {
                        return None;
                    }
                }
                _ = recheck.tick() => {}
                _ = tokio::time::sleep_until(expires_at) => {
                    return None;
                }
            }
        }
    })
}

pub(crate) async fn events_handler(
    State(inner): State<Arc<Inner>>,
    headers: HeaderMap,
    uri: Uri,
) -> Response {
    let Some(token) = bearer_token(&headers) else {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "unauthorized",
            "Missing device token",
        );
    };
    let token = token.to_string();
    if devices::authenticate_device(&inner, &token).is_none() {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "unauthorized",
            "Invalid device token",
        );
    }
    let lang = match query_param(&uri, "lang").as_deref() {
        None | Some("zh") => Lang::Zh,
        Some("en") => Lang::En,
        Some(_) => {
            return json_error(
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "lang must be zh or en",
            );
        }
    };
    let Ok(permit) = inner.event_slots.clone().try_acquire_owned() else {
        return json_error(
            StatusCode::TOO_MANY_REQUESTS,
            "too_many_connections",
            "Too many event connections",
        );
    };
    let targets = Arc::clone(&inner.targets);
    let agents = Arc::clone(&inner.agents);
    let (subscription, agents_subscription) = match tokio::task::spawn_blocking(move || {
        (targets.subscribe(), agents.subscribe())
    })
    .await
    {
        Ok(subscriptions) => subscriptions,
        Err(_) => {
            return json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal",
                "Could not start target events",
            );
        }
    };
    let stream = build_target_stream(
        inner.clone(),
        token,
        lang,
        subscription,
        agents_subscription,
        permit,
    );
    Sse::new(stream)
        .keep_alive(KeepAlive::new().interval(HEARTBEAT_INTERVAL).text("ping"))
        .into_response()
}

struct WindowsStreamState {
    inner: Arc<Inner>,
    token: String,
    subscription: WindowSubscription,
    _permit: tokio::sync::OwnedSemaphorePermit,
    rx: watch::Receiver<u64>,
    last: Option<String>,
    seen_generation: u64,
    recheck: tokio::time::Interval,
    expires_at: tokio::time::Instant,
}

pub(crate) async fn windows_events_handler(
    State(inner): State<Arc<Inner>>,
    headers: HeaderMap,
) -> Response {
    let Some(token) = bearer_token(&headers) else {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "unauthorized",
            "Missing device token",
        );
    };
    let token = token.to_string();
    if devices::authenticate_device(&inner, &token).is_none() {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "unauthorized",
            "Invalid device token",
        );
    }
    let Ok(permit) = inner.event_slots.clone().try_acquire_owned() else {
        return json_error(
            StatusCode::TOO_MANY_REQUESTS,
            "too_many_connections",
            "Too many event connections",
        );
    };
    let windows = Arc::clone(&inner.windows);
    let subscription = match tokio::task::spawn_blocking(move || windows.subscribe()).await {
        Ok(subscription) => subscription,
        Err(_) => {
            return json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal",
                "Could not start window events",
            );
        }
    };
    let rx = inner.windows.generation_receiver();
    let recheck = tokio::time::interval_at(
        tokio::time::Instant::now() + EVENT_RECHECK_INTERVAL,
        EVENT_RECHECK_INTERVAL,
    );
    let expires_at = tokio::time::Instant::now() + EVENT_STREAM_LIFETIME;
    let state = WindowsStreamState {
        inner,
        token,
        subscription,
        _permit: permit,
        rx,
        last: None,
        seen_generation: 0,
        recheck,
        expires_at,
    };
    let stream = unfold(state, |state| async move {
        let WindowsStreamState {
            inner,
            token,
            subscription,
            _permit,
            mut rx,
            mut last,
            mut seen_generation,
            mut recheck,
            expires_at,
        } = state;
        loop {
            if !devices::token_valid(&inner, &token) {
                return None;
            }
            if tokio::time::Instant::now() >= expires_at {
                return None;
            }
            let generation = *rx.borrow();
            if last.is_none() || generation != seen_generation {
                seen_generation = generation;
                let Ok(json) = serde_json::to_string(&subscription.snapshot()) else {
                    return None;
                };
                if last.as_deref() != Some(json.as_str()) {
                    last = Some(json.clone());
                    let event = Event::default().event("windows").data(json);
                    return Some((
                        Ok::<Event, Infallible>(event),
                        WindowsStreamState {
                            inner,
                            token,
                            subscription,
                            _permit,
                            rx,
                            last,
                            seen_generation,
                            recheck,
                            expires_at,
                        },
                    ));
                }
            }
            tokio::select! {
                changed = rx.changed() => {
                    if changed.is_err() {
                        return None;
                    }
                }
                _ = recheck.tick() => {}
                _ = tokio::time::sleep_until(expires_at) => {
                    return None;
                }
            }
        }
    });
    Sse::new(stream)
        .keep_alive(KeepAlive::new().interval(HEARTBEAT_INTERVAL).text("ping"))
        .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct FakeWatcher {
        current: Mutex<RawSnapshot>,
        publisher: Mutex<Option<TargetPublisher>>,
        reads: AtomicUsize,
        starts: AtomicUsize,
        stops: Arc<AtomicUsize>,
    }

    impl FakeWatcher {
        fn new(current: RawSnapshot) -> Arc<Self> {
            Arc::new(Self {
                current: Mutex::new(current),
                publisher: Mutex::new(None),
                reads: AtomicUsize::new(0),
                starts: AtomicUsize::new(0),
                stops: Arc::new(AtomicUsize::new(0)),
            })
        }

        fn emit(&self, raw: RawSnapshot) {
            if let Some(publish) = self.publisher.lock().unwrap().clone() {
                publish(raw);
            }
        }
    }

    struct FakeHandle {
        stops: Arc<AtomicUsize>,
    }

    impl TargetWatchHandle for FakeHandle {
        fn stop(self: Box<Self>) {
            self.stops.fetch_add(1, Ordering::SeqCst);
        }
    }

    impl TargetWatcher for FakeWatcher {
        fn read(&self) -> RawSnapshot {
            self.reads.fetch_add(1, Ordering::SeqCst);
            self.current.lock().unwrap().clone()
        }

        fn watch(&self, publish: TargetPublisher) -> Box<dyn TargetWatchHandle> {
            self.starts.fetch_add(1, Ordering::SeqCst);
            *self.publisher.lock().unwrap() = Some(publish);
            Box::new(FakeHandle {
                stops: Arc::clone(&self.stops),
            })
        }
    }

    fn sample_cwd() -> String {
        let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".to_string());
        format!(
            "{}/workspace/github/yinheli/resume",
            home.trim_end_matches('/')
        )
    }

    fn sample_target() -> RawSnapshot {
        RawSnapshot::Target(Box::new(RawTarget {
            app: "Herdr".to_string(),
            window_title: Some("Herdr — resume".to_string()),
            fullscreen: false,
            adapter: RawAdapter::Herdr {
                workspace: Some("resume".to_string()),
                tab: Some("1".to_string()),
                pane_label: None,
                agent: Some("omp".to_string()),
                agent_status: Some("working".to_string()),
                terminal_title: None,
                cwd: Some(sample_cwd()),
            },
        }))
    }

    #[test]
    fn formats_herdr_snapshot_with_realistic_labels() {
        let snapshot = format_snapshot(&sample_target(), Lang::Zh);
        assert_eq!(snapshot.state, TargetState::Target);
        assert_eq!(snapshot.line.app, "Herdr");
        assert_eq!(snapshot.line.context, "resume › 1");
        assert_eq!(snapshot.line.anchor, "omp · Working");
        let labels: Vec<&str> = snapshot
            .details
            .iter()
            .map(|row| row.label.as_str())
            .collect();
        assert_eq!(labels, vec!["窗口", "工作区", "tab", "agent", "目录"]);
        assert_eq!(snapshot.details[3].value, "omp · 工作中");
        assert_eq!(snapshot.details[4].value, compact_home(&sample_cwd()));
        #[cfg(not(target_os = "windows"))]
        assert!(snapshot.details[4].value.starts_with("~/"));

        let english = format_snapshot(&sample_target(), Lang::En);
        assert_eq!(english.details[3].value, "omp · working");
        assert_eq!(english.details[0].label, "Window");
    }

    #[test]
    fn formats_chrome_and_generic_and_placeholders() {
        let chrome = RawSnapshot::Target(Box::new(RawTarget {
            app: "Chrome".to_string(),
            window_title: Some("项目计划 - Google Chrome".to_string()),
            fullscreen: true,
            adapter: RawAdapter::Chrome {
                tab_title: Some("项目计划".to_string()),
                domain: Some("github.com".to_string()),
            },
        }));
        let snapshot = format_snapshot(&chrome, Lang::Zh);
        assert_eq!(snapshot.line.context, "项目计划");
        assert_eq!(snapshot.line.anchor, "github.com");
        assert_eq!(snapshot.details[1].label, "窗口模式");
        assert_eq!(snapshot.details[1].value, "全屏");

        let generic = RawSnapshot::Target(Box::new(RawTarget {
            app: "Terminal".to_string(),
            window_title: Some("henry — zsh — 80×24".to_string()),
            fullscreen: false,
            adapter: RawAdapter::Generic,
        }));
        let snapshot = format_snapshot(&generic, Lang::Zh);
        assert_eq!(snapshot.line.context, "");
        assert_eq!(snapshot.line.anchor, "henry — zsh — 80×24");
        assert_eq!(snapshot.details.len(), 1);

        let none = format_snapshot(&RawSnapshot::None, Lang::Zh);
        assert_eq!(none.state, TargetState::None);
        assert_eq!(none.line.app, "未指向窗口");
        assert!(none.details.is_empty());

        let unknown = format_snapshot(&RawSnapshot::Unknown, Lang::En);
        assert_eq!(unknown.state, TargetState::Unknown);
        assert_eq!(unknown.line.app, "Target unknown");
    }

    #[test]
    fn generic_dedups_window_title_equal_to_app_name() {
        let snapshot = format_snapshot(
            &RawSnapshot::Target(Box::new(RawTarget {
                app: "元宝".to_string(),
                window_title: Some("元宝".to_string()),
                fullscreen: false,
                adapter: RawAdapter::Generic,
            })),
            Lang::Zh,
        );
        assert_eq!(snapshot.line.app, "元宝");
        assert_eq!(snapshot.line.context, "");
        assert_eq!(snapshot.line.anchor, "");
        assert_eq!(snapshot.details.len(), 1);

        let different = format_snapshot(
            &RawSnapshot::Target(Box::new(RawTarget {
                app: "ego (lite)".to_string(),
                window_title: Some("EGO Lite".to_string()),
                fullscreen: false,
                adapter: RawAdapter::Generic,
            })),
            Lang::Zh,
        );
        assert_eq!(different.line.app, "ego (lite)");
        assert_eq!(different.line.anchor, "EGO Lite");
    }

    #[test]
    fn strips_bidi_and_zero_width_controls() {
        let value = "Her\u{202E}dr\u{200B} \u{2066}ok\u{2069}\u{FEFF}";
        assert_eq!(clean_text(value, 80), "Herdr ok");
    }

    #[test]
    fn chrome_whitespace_tab_title_falls_back_to_window_title() {
        let snapshot = format_snapshot(
            &RawSnapshot::Target(Box::new(RawTarget {
                app: "Chrome".to_string(),
                window_title: Some("Plan - Google Chrome".to_string()),
                fullscreen: false,
                adapter: RawAdapter::Chrome {
                    tab_title: Some("   \n ".to_string()),
                    domain: None,
                },
            })),
            Lang::En,
        );
        assert_eq!(snapshot.line.context, "");
        assert_eq!(snapshot.line.anchor, "Plan - Google Chrome");
    }

    #[test]
    fn cleans_caps_and_clamps_details() {
        assert_eq!(clean_text("  a\n\t b  ", 20), "a b");
        let long = "x".repeat(300);
        let cleaned = clean_text(&long, MAX_APP_CHARS);
        assert_eq!(cleaned.chars().count(), MAX_APP_CHARS);
        assert!(cleaned.ends_with('…'));

        let snapshot = format_snapshot(
            &RawSnapshot::Target(Box::new(RawTarget {
                app: "Chrome".to_string(),
                window_title: Some("window".to_string()),
                fullscreen: true,
                adapter: RawAdapter::Chrome {
                    tab_title: Some("t".repeat(400)),
                    domain: Some("example.com".to_string()),
                },
            })),
            Lang::Zh,
        );
        assert_eq!(snapshot.line.context.chars().count(), MAX_CONTEXT_CHARS);
        assert!(
            snapshot
                .details
                .iter()
                .all(|row| row.label.chars().count() <= MAX_LABEL_CHARS)
        );
        assert!(
            snapshot
                .details
                .iter()
                .all(|row| row.value.chars().count() <= MAX_VALUE_CHARS)
        );
        assert!(snapshot.details.len() <= MAX_DETAILS);
    }

    #[test]
    fn service_ignores_stale_publishes_and_stops_old_watchers() {
        let watcher = FakeWatcher::new(sample_target());
        let service = TargetService::new(watcher.clone());
        let first = service.subscribe();
        let stale_publisher = watcher.publisher.lock().unwrap().clone().unwrap();
        drop(first);
        assert_eq!(watcher.stops.load(Ordering::SeqCst), 1);
        assert_eq!(service.latest(), RawSnapshot::Unknown);

        let second = service.subscribe();
        assert_eq!(watcher.starts.load(Ordering::SeqCst), 2);
        stale_publisher(RawSnapshot::None);
        assert_eq!(second.snapshot(), sample_target());
        drop(second);
        assert_eq!(watcher.stops.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn service_starts_and_stops_watcher_with_subscribers() {
        let watcher = FakeWatcher::new(sample_target());
        let service = TargetService::new(watcher.clone());
        assert_eq!(watcher.starts.load(Ordering::SeqCst), 0);

        let first = service.subscribe();
        assert_eq!(watcher.starts.load(Ordering::SeqCst), 1);
        assert_eq!(watcher.reads.load(Ordering::SeqCst), 1);
        assert_eq!(watcher.stops.load(Ordering::SeqCst), 0);
        let mut rx = service.generation_receiver();
        let before = *rx.borrow_and_update();

        watcher.emit(RawSnapshot::None);
        assert!(rx.has_changed().unwrap());
        assert_ne!(*rx.borrow_and_update(), before);
        assert_eq!(first.snapshot(), RawSnapshot::None);

        let second = service.subscribe();
        assert_eq!(watcher.starts.load(Ordering::SeqCst), 1);
        drop(first);
        assert_eq!(watcher.stops.load(Ordering::SeqCst), 0);
        drop(second);
        assert_eq!(watcher.stops.load(Ordering::SeqCst), 1);
    }
}
