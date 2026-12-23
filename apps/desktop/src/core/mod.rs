//! Framework-agnostic backend for CursorDrop.
//!
//! HTTP endpoints and pairing flow live in `server`, theme manifest rules in
//! `themes`, config persistence in `config`, and history storage in `history`.
//! No GUI framework types appear here; the UI consumes [`Snapshot`] and the
//! methods on [`Backend`].

use std::collections::HashMap;
use std::fmt;
use std::net::Ipv4Addr;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use tokio::runtime::Runtime;

mod config;
mod history;
mod history_migrations;
mod keys;
mod net;
mod paste;
mod server;
mod system;
mod themes;
mod updater;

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
    /// False for a temporary "this session only" approval (remember devices off).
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
        /// Some when a download/install failed after the user chose to update.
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
    /// Actively serving port, or the configured port when the service failed to start.
    /// `config.port` keeps the user's preference when startup fell back to another port.
    pub port: u16,
    pub service_running: bool,
    pub service_error: Option<ServiceError>,
    /// Set when startup picked a different free port because the configured one was busy.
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

pub(crate) struct Inner {
    pub(crate) config_path: PathBuf,
    pub(crate) custom_theme_dir: PathBuf,
    pub(crate) state: Mutex<State>,
    pub(crate) persist_lock: Mutex<()>,
    pub(crate) notices: Mutex<Vec<Notice>>,
    pub(crate) wake: Mutex<Option<Arc<dyn Fn() + Send + Sync>>>,
    pub(crate) history: history::History,
    pub(crate) paster: Arc<dyn paste::Paster>,
    pub(crate) autostart: Arc<dyn system::Autostart>,
    pub(crate) paste_status_provider: Arc<dyn Fn() -> PasteStatus + Send + Sync>,
    pub(crate) resolved_ttl: Duration,
    pub(crate) pending_ttl: Duration,
    pub(crate) send_gate: Arc<tokio::sync::Semaphore>,
    pub(crate) server_task: Mutex<Option<server::ServerHandle>>,
    pub(crate) port_lock: Mutex<()>,
    /// Background release of the previous listener; joined before the next bind.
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

/// Removes pending pairing requests older than `pending_ttl`, notifying the UI/listeners
/// when anything was dropped. Returns whether at least one request expired.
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

pub(crate) fn persist_config(inner: &Inner) {
    let _guard = inner
        .persist_lock
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    let config = {
        let state = lock_state(inner);
        state.config.clone()
    };
    if let Err(error) = config::write_json_atomic(&inner.config_path, &config) {
        tracing::warn!("failed to persist config: {error}");
    }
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

/// Binds `initial_port`, falling back to nearby free ports when it is busy. Fallback only
/// updates runtime state (`active_port`/`port_fallback`) and never `config.port`.
fn start_service(inner: &Arc<Inner>, runtime: &Runtime, initial_port: u16) -> ServiceStartup {
    match server::start(inner, runtime, initial_port) {
        Ok(handle) => ServiceStartup::Started {
            handle,
            port: initial_port,
            fallback_from: None,
        },
        Err(error) => {
            let (_, service_error) = classify_bind_error(initial_port, &error);
            tracing::warn!("failed to start HTTP server on port {initial_port}: {error}");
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
                        "port {initial_port} was busy; started HTTP server on port {port}"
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
            Arc::new(paste::SystemPaster),
            Arc::new(system::SystemAutostart),
            status_provider,
            Duration::from_secs(120),
        )?;
        updater::spawn(backend.inner.clone());
        Ok(backend)
    }

    fn create(
        data_dir: PathBuf,
        paster: Arc<dyn paste::Paster>,
        autostart: Arc<dyn system::Autostart>,
        paste_status_provider: Arc<dyn Fn() -> PasteStatus + Send + Sync>,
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
        let devices_before = config.devices.len();
        config.devices.retain(|device| {
            !device_idle_expired(device.last_seen_ms, now_ms, DEVICE_IDLE_TIMEOUT_MS)
        });
        if config.devices.len() != devices_before {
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
            .thread_name("cursordrop-http")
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
            paster,
            autostart,
            paste_status_provider,
            resolved_ttl,
            pending_ttl: resolved_ttl,
            send_gate: Arc::new(tokio::sync::Semaphore::new(1)),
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
    pub(crate) fn create_for_test(
        data_dir: PathBuf,
        paster: Arc<dyn paste::Paster>,
        autostart: Arc<dyn system::Autostart>,
        paste_status_provider: Arc<dyn Fn() -> PasteStatus + Send + Sync>,
        resolved_ttl: Duration,
    ) -> Result<Self, CoreError> {
        Self::create(
            data_dir,
            paster,
            autostart,
            paste_status_provider,
            resolved_ttl,
        )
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
        // Active "this session only" approvals are listed too so they can be removed from
        // the panel; they disappear when the process exits. Hide ones that already crossed
        // the idle timeout even before a request lazily removes them.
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
            remember_devices: state.config.remember_devices,
            auto_update: state.config.auto_update,
            update: state.update.clone(),
            language,
            autostart: state.autostart,
            paste_status: state.paste_status,
            version: APP_VERSION,
        }
    }

    /// Reads the configured UI language without building a [`Snapshot`].
    pub fn language(&self) -> Lang {
        let language = lock_state(&self.inner).config.language.clone();
        Lang::parse(&language).unwrap_or(Lang::Zh)
    }

    pub fn take_notices(&self) -> Vec<Notice> {
        let mut notices = lock_notices(&self.inner);
        std::mem::take(&mut *notices)
    }

    /// Switches the listening port synchronously; on error the previous port keeps serving.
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
                // Explicit apply adopts the active fallback port into config instead of
                // leaving the old busy port recorded.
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
                    // Release the old socket off the UI thread (stop() waits up to 1 s). The
                    // next set_port joins this thread before binding.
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
                tracing::warn!("failed to bind HTTP server on port {port}: {error}");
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
        {
            let mut state = lock_state(&self.inner);
            state.config.remember_devices = remember;
            if !remember {
                // Turning off "remember approved devices" forgets remembered devices so
                // re-enabling the switch cannot silently re-authorize old tokens.
                state.config.devices.clear();
            }
        }
        persist_config(&self.inner);
        wake(&self.inner);
    }

    pub fn resolve_pending(&self, request_id: &str, allow: bool) {
        let now_ms = config::now_epoch_ms();
        let now = Instant::now();
        let resolved_ttl = self.inner.resolved_ttl;
        let mut should_persist = false;
        let ttl_ms = u64::try_from(self.inner.pending_ttl.as_millis()).unwrap_or(u64::MAX);

        let expired_request = {
            let mut state = lock_state(&self.inner);
            let Some(index) = state
                .pending
                .iter()
                .position(|request| request.id == request_id)
            else {
                return;
            };
            let pending = state.pending.remove(index);
            state.resolved.retain(|_, pair| pair.expires_at > now);
            let expired = now_ms.saturating_sub(pending.created_at_ms) >= ttl_ms;
            // Drop an expired request without issuing a token or rotating pair_token.
            if !expired {
                let resolved = if allow {
                    let token = config::generate_device_token();
                    // Rotate the QR pairing token after every successful approval so a previously
                    // photographed/shared QR cannot start new pairing requests. Existing device
                    // tokens are unaffected.
                    state.config.pair_token = config::generate_pair_token();

                    // Invalidate any previous active tokens for the same device. Phones re-pair
                    // after changing the server port because localStorage is per-origin; replace
                    // a remembered device with the same name+IP so the list does not accumulate
                    // duplicates for the same phone.
                    let pending_name = pending.device_name.clone();
                    let pending_ip = pending.ip.clone();
                    state.config.devices.retain(|device| {
                        device.id != pending.device_id
                            && !(device.name == pending_name && device.ip == pending_ip)
                    });
                    state
                        .ephemeral
                        .retain(|_, session| session.device_id != pending.device_id);

                    if state.config.remember_devices {
                        state.config.devices.push(config::StoredDevice {
                            id: pending.device_id.clone(),
                            name: pending.device_name.clone(),
                            ip: pending.ip.clone(),
                            last_seen_ms: now_ms,
                            last_seen_persisted_ms: now_ms,
                            token: token.clone(),
                        });
                        should_persist = true;
                    } else {
                        state.ephemeral.insert(
                            token.clone(),
                            EphemeralSession {
                                device_id: pending.device_id.clone(),
                                name: pending.device_name.clone(),
                                ip: pending.ip.clone(),
                                last_seen_ms: now_ms,
                            },
                        );
                        should_persist = true;
                    }

                    ResolvedPair {
                        outcome: ResolvedOutcome::Approved {
                            token,
                            device_id: pending.device_id,
                            device_name: pending.device_name,
                        },
                        expires_at: now + resolved_ttl,
                    }
                } else {
                    ResolvedPair {
                        outcome: ResolvedOutcome::Denied,
                        expires_at: now + resolved_ttl,
                    }
                };

                state.resolved.insert(request_id.to_string(), resolved);
            }
            expired
        };

        if expired_request {
            wake(&self.inner);
            return;
        }
        if should_persist {
            persist_config(&self.inner);
        }
        wake(&self.inner);
    }

    pub fn remove_device(&self, device_id: &str) {
        {
            let mut state = lock_state(&self.inner);
            state.config.devices.retain(|device| device.id != device_id);
            state
                .ephemeral
                .retain(|_, session| session.device_id != device_id);
        }
        persist_config(&self.inner);
        wake(&self.inner);
    }

    pub fn remove_all_devices(&self) {
        {
            let mut state = lock_state(&self.inner);
            state.config.devices.clear();
            state.ephemeral.clear();
        }
        persist_config(&self.inner);
        wake(&self.inner);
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

    /// Starts a user-requested update check. Manual checks clear the skipped version so
    /// an explicitly requested check can surface a previously dismissed release.
    pub fn check_update(&self) {
        updater::check_now(&self.inner);
    }

    /// Downloads, verifies and installs the available update after explicit user consent.
    pub fn install_update(&self) {
        updater::install_now(&self.inner);
    }

    /// Permanently skips the given version until a newer release appears.
    pub fn dismiss_update(&self, version: &str) {
        updater::dismiss(&self.inner, version);
    }

    /// Clears a failed download/install banner without skipping the version.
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
        // Best-effort flush of remembered devices' latest activity on a normal exit. A kill
        // loses at most the last persistence interval, which is harmless for idle expiry.
        {
            let mut state = lock_state(&self.inner);
            for device in &mut state.config.devices {
                if device.last_seen_ms != 0 {
                    device.last_seen_persisted_ms = device.last_seen_ms;
                }
            }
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
