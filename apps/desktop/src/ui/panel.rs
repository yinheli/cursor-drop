use std::sync::Arc;
use std::time::{Duration, Instant};

use cpui::{BoxShadow, Edges, FontWeight, Key, Rect, Sizing, Style, Ui};

use crate::core::{
    Backend, DeviceView, Lang, PasteStatus, PortError, ServiceError, Snapshot, ThemeView,
    UpdatePhase,
};

use super::art::QrMatrix;
use super::i18n::{self, Strings, s};
use super::theme::Palette;
use super::widgets::{self, IconButton};

pub const PANEL_WINDOW_W: f32 = 372.0 + 28.0;
pub const PANEL_WINDOW_H: f32 = 661.0 + 28.0;
const MARGIN: f32 = 14.0;

pub trait PanelBackend {
    fn snapshot(&self) -> Snapshot;
    fn set_port(&self, port: u16) -> Result<(), PortError>;
    fn refresh_paste_status(&self) -> PasteStatus;
    fn set_remember_devices(&self, remember: bool);
    fn set_auto_update(&self, on: bool);
    fn check_update(&self);
    fn install_update(&self);
    fn dismiss_update(&self, version: &str);
    fn clear_update_error(&self);
    fn resolve_pending(&self, request_id: &str, allow: bool);
    fn remove_device(&self, device_id: &str);
    fn remove_all_devices(&self);
    fn clear_history(&self) -> Result<(), String>;
    fn clear_history_older_than(&self, days: u32) -> Result<(), String>;
    fn select_interface(&self, id: &str);
    fn select_theme(&self, id: &str) -> Result<(), String>;
    fn refresh_themes(&self) -> Vec<ThemeView>;
    fn set_language(&self, lang: Lang);
    fn set_autostart(&self, on: bool) -> Result<(), String>;
    fn open_custom_theme_dir(&self) -> Result<(), String>;
    fn open_accessibility_settings(&self) -> Result<(), String>;
}

impl PanelBackend for Backend {
    fn snapshot(&self) -> Snapshot {
        Backend::snapshot(self)
    }
    fn set_port(&self, port: u16) -> Result<(), PortError> {
        Backend::set_port(self, port)
    }
    fn refresh_paste_status(&self) -> PasteStatus {
        Backend::refresh_paste_status(self)
    }
    fn set_remember_devices(&self, remember: bool) {
        Backend::set_remember_devices(self, remember);
    }
    fn set_auto_update(&self, on: bool) {
        Backend::set_auto_update(self, on);
    }
    fn check_update(&self) {
        Backend::check_update(self);
    }
    fn install_update(&self) {
        Backend::install_update(self);
    }
    fn dismiss_update(&self, version: &str) {
        Backend::dismiss_update(self, version);
    }
    fn clear_update_error(&self) {
        Backend::clear_update_error(self);
    }
    fn resolve_pending(&self, request_id: &str, allow: bool) {
        Backend::resolve_pending(self, request_id, allow);
    }
    fn remove_device(&self, device_id: &str) {
        Backend::remove_device(self, device_id);
    }
    fn remove_all_devices(&self) {
        Backend::remove_all_devices(self);
    }
    fn clear_history(&self) -> Result<(), String> {
        Backend::clear_history(self)
    }
    fn clear_history_older_than(&self, days: u32) -> Result<(), String> {
        Backend::clear_history_older_than(self, days)
    }
    fn select_interface(&self, id: &str) {
        Backend::select_interface(self, id);
    }
    fn select_theme(&self, id: &str) -> Result<(), String> {
        Backend::select_theme(self, id)
    }
    fn refresh_themes(&self) -> Vec<ThemeView> {
        Backend::refresh_themes(self)
    }
    fn set_language(&self, lang: Lang) {
        Backend::set_language(self, lang);
    }
    fn set_autostart(&self, on: bool) -> Result<(), String> {
        Backend::set_autostart(self, on)
    }
    fn open_custom_theme_dir(&self) -> Result<(), String> {
        Backend::open_custom_theme_dir(self)
    }
    fn open_accessibility_settings(&self) -> Result<(), String> {
        Backend::open_accessibility_settings(self)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum View {
    Home,
    Settings,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HistoryCleanup {
    All,
    OlderThanSixMonths,
    OlderThanOneYear,
}

impl HistoryCleanup {
    const SIX_MONTHS_DAYS: u32 = 183;
    const ONE_YEAR_DAYS: u32 = 365;

    fn days(self) -> Option<u32> {
        match self {
            Self::All => None,
            Self::OlderThanSixMonths => Some(Self::SIX_MONTHS_DAYS),
            Self::OlderThanOneYear => Some(Self::ONE_YEAR_DAYS),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Overlay {
    Quit,
    About,
    RemoveAllDevices,
    ClearHistory(HistoryCleanup),
}

struct PanelCtx<'a, B: PanelBackend> {
    state: &'a mut PanelState,
    snap: &'a Snapshot,
    lang: Lang,
    t: &'static Strings,
    pal: &'a Palette,
    backend: &'a B,
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum PortFeedback {
    Invalid,
    Range,
    Same,
    Switched(u16),
    Recovered(u16),
    Error(u16, PortError),
}

#[derive(Clone, Debug)]
enum ToastMsg {
    Copied,
    IfaceSwitched { name: String, ip: String },
    Autostart(bool),
    Remember(bool),
    AutoUpdate(bool),
    Allowed { name: String, remembered: bool },
    Denied,
    DeviceRemoved { name: String },
    RemovedAll,
    HistoryCleared(HistoryCleanup),
    FolderOpened,
    FolderFailed(String),
    SettingsOpened,
    SettingsFailed(String),
    PermOk,
    PermMissing,
    ActionFailed(String),
}

#[derive(Clone, Debug)]
struct Toast {
    msg: ToastMsg,
    expires: Instant,
}

impl ToastMsg {
    fn render(&self, lang: Lang) -> String {
        match self {
            ToastMsg::Copied => s(lang).copied.to_string(),
            ToastMsg::IfaceSwitched { name, ip } => i18n::iface_switched(lang, name, ip),
            ToastMsg::Autostart(on) => {
                let st = s(lang);
                if *on {
                    st.autostart_on.to_string()
                } else {
                    st.autostart_off.to_string()
                }
            }
            ToastMsg::Remember(on) => {
                let st = s(lang);
                if *on {
                    st.remember_on.to_string()
                } else {
                    st.remember_off.to_string()
                }
            }
            ToastMsg::AutoUpdate(on) => {
                let st = s(lang);
                if *on {
                    st.auto_update_on.to_string()
                } else {
                    st.auto_update_off.to_string()
                }
            }
            ToastMsg::Allowed { name, remembered } => i18n::allowed_toast(lang, name, *remembered),
            ToastMsg::Denied => s(lang).denied_toast.to_string(),
            ToastMsg::DeviceRemoved { name } => i18n::removed_device_toast(lang, name),
            ToastMsg::RemovedAll => s(lang).removed_all.to_string(),
            ToastMsg::HistoryCleared(scope) => match scope {
                HistoryCleanup::All => s(lang).history_cleared_toast.to_string(),
                HistoryCleanup::OlderThanSixMonths => {
                    s(lang).history_cleared_older_6_months_toast.to_string()
                }
                HistoryCleanup::OlderThanOneYear => {
                    s(lang).history_cleared_older_1_year_toast.to_string()
                }
            },
            ToastMsg::FolderOpened => s(lang).folder_toast.to_string(),
            ToastMsg::FolderFailed(detail) => i18n::folder_failed(lang, detail),
            ToastMsg::SettingsOpened => s(lang).settings_toast.to_string(),
            ToastMsg::SettingsFailed(detail) => i18n::settings_failed(lang, detail),
            ToastMsg::PermOk => s(lang).perm_ok_toast.to_string(),
            ToastMsg::PermMissing => i18n::perm_missing_toast(lang).to_string(),
            ToastMsg::ActionFailed(text) => text.clone(),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum FocusTarget {
    SettingsBack,
    HomeSettings,
    AboutRow,
    QuitRow,
    DeviceRemove(usize),
    PermissionsGrant,
    RemoveAll,
    ClearHistory,
}

pub struct PanelState {
    view: View,
    overlay: Option<Overlay>,
    port_input: String,
    synced_port: u16,
    port_feedback: Option<PortFeedback>,
    port_dirty: bool,
    toast: Option<Toast>,
    qr_url: String,
    qr: Option<Arc<QrMatrix>>,
    scroll_to_permissions: bool,
    focus_overlay: bool,
    pending_focus: Option<FocusTarget>,
    reanchor: bool,
    anchor: bool,
    anchor_x: Option<f32>,
}

impl Default for PanelState {
    fn default() -> Self {
        Self {
            view: View::Home,
            overlay: None,
            port_input: String::new(),
            synced_port: 0,
            port_feedback: None,
            port_dirty: false,
            toast: None,
            qr_url: String::new(),
            qr: None,
            scroll_to_permissions: false,
            focus_overlay: false,
            pending_focus: None,
            reanchor: false,
            anchor: true,
            anchor_x: None,
        }
    }
}

impl PanelState {
    pub fn reset_for_reopen(&mut self) {
        self.view = View::Home;
        self.overlay = None;
        self.port_input.clear();
        self.synced_port = 0;
        self.port_feedback = None;
        self.port_dirty = false;
        self.toast = None;
        self.scroll_to_permissions = false;
        self.focus_overlay = false;
        self.pending_focus = None;
        // Keep `anchor_x`/`anchor` across content resets so an already-open panel that refreshes
        // in place doesn't jump away from the tray icon. `open_panel` calls `set_anchor_x` to
        // choose a fresh anchor for every reopen.
    }

    pub fn set_anchor_x(&mut self, anchor_x: Option<f32>) {
        self.anchor_x = anchor_x;
        self.reanchor = false;
        self.anchor = true;
    }

    fn take_focus(&mut self, target: FocusTarget) -> bool {
        if self.pending_focus == Some(target) {
            self.pending_focus = None;
            true
        } else {
            false
        }
    }

    fn take_device_focus(&mut self, index: usize) -> bool {
        if let Some(FocusTarget::DeviceRemove(target)) = self.pending_focus
            && target == index
        {
            self.pending_focus = None;
            true
        } else {
            false
        }
    }

    fn close_overlay(&mut self) {
        let Some(overlay) = self.overlay.take() else {
            return;
        };
        self.pending_focus = Some(match overlay {
            Overlay::About => FocusTarget::AboutRow,
            Overlay::Quit => FocusTarget::QuitRow,
            Overlay::RemoveAllDevices => FocusTarget::RemoveAll,
            Overlay::ClearHistory(_) => FocusTarget::ClearHistory,
        });
    }

    fn toast(&mut self, msg: ToastMsg) {
        self.toast = Some(Toast {
            msg,
            expires: Instant::now() + Duration::from_millis(2100),
        });
    }

    fn sync(&mut self, snap: &Snapshot) {
        if self.synced_port != snap.port {
            self.synced_port = snap.port;
            self.port_dirty = false;
            self.port_input = match &snap.service_error {
                Some(ServiceError::PortInUse(port))
                | Some(ServiceError::PermissionDenied(port)) => port.to_string(),
                _ => snap.port.to_string(),
            };
        }
        let url = pair_url(snap);
        if self.qr_url != url {
            self.qr_url = url.clone();
            self.qr = QrMatrix::encode(&url).map(Arc::new);
        }
    }
}

/// Home height increments matching `pending_card`/`auth_footer`/`home_body`; keep in sync
/// when their layout changes.
const PENDING_CARD_EXTRA: f32 = 86.0;
const ACCESSIBILITY_FOOTER_EXTRA: f32 = 51.0;
const THEME_TILE_H: f32 = 39.0;
const THEME_TILE_ROW_GAP: f32 = 6.0;
const PORT_HINT_EXTRA: f32 = 44.0;
const UPDATE_BANNER_EXTRA: f32 = 51.0;

pub fn update_banner_visible(phase: &UpdatePhase) -> bool {
    matches!(
        phase,
        UpdatePhase::Available { .. }
            | UpdatePhase::Downloading { .. }
            | UpdatePhase::Verifying { .. }
            | UpdatePhase::Installing { .. }
            | UpdatePhase::Failed {
                version: Some(_),
                ..
            }
    )
}

pub fn desired_window_height(
    view: View,
    has_pending: bool,
    show_footer: bool,
    custom_themes: usize,
    port_hint: bool,
    show_update: bool,
) -> f32 {
    match view {
        View::Settings => PANEL_WINDOW_H,
        View::Home => {
            let base = PANEL_WINDOW_H - PENDING_CARD_EXTRA;
            let pending_extra = if has_pending { PENDING_CARD_EXTRA } else { 0.0 };
            let footer_extra = if show_footer {
                ACCESSIBILITY_FOOTER_EXTRA
            } else {
                0.0
            };
            let rows = custom_themes.div_ceil(2);
            let custom_extra = if rows == 0 {
                0.0
            } else {
                rows as f32 * THEME_TILE_H + rows.saturating_sub(1) as f32 * THEME_TILE_ROW_GAP
            };
            let hint_extra = if port_hint { PORT_HINT_EXTRA } else { 0.0 };
            let update_extra = if show_update {
                UPDATE_BANNER_EXTRA
            } else {
                0.0
            };
            base + pending_extra + footer_extra + custom_extra + hint_extra + update_extra
        }
    }
}

pub fn pair_address(snap: &Snapshot) -> (String, u16) {
    let iface = snap
        .interfaces
        .iter()
        .find(|i| i.id == snap.selected_interface)
        .or_else(|| snap.interfaces.first());
    let ip = iface
        .map(|i| i.ip.to_string())
        .unwrap_or_else(|| "127.0.0.1".into());
    (ip, snap.port)
}

pub fn pair_url(snap: &Snapshot) -> String {
    let (ip, port) = pair_address(snap);
    format!("https://{ip}:{port}/#pair={}", snap.pair_token)
}

fn apply_port(
    state: &mut PanelState,
    backend: &impl PanelBackend,
    snap: &Snapshot,
    port_text: &str,
) {
    state.port_dirty = false;
    let raw = port_text.trim();
    if raw.is_empty() || raw.len() > 5 || !raw.bytes().all(|b| b.is_ascii_digit()) {
        state.port_feedback = Some(PortFeedback::Invalid);
        return;
    }
    let Ok(port) = raw.parse::<u32>() else {
        state.port_feedback = Some(PortFeedback::Invalid);
        return;
    };
    if !(1024..=65535).contains(&port) {
        state.port_feedback = Some(PortFeedback::Range);
        return;
    }
    let port = port as u16;
    let previous = snap.port;
    let had_error = snap.service_error.is_some() || !snap.service_running;
    match backend.set_port(port) {
        Ok(()) => {
            state.port_input = port.to_string();
            state.synced_port = port;
            state.port_feedback = Some(if port == previous {
                if had_error {
                    PortFeedback::Recovered(port)
                } else {
                    PortFeedback::Same
                }
            } else {
                PortFeedback::Switched(port)
            });
        }
        Err(error) => {
            state.port_feedback = Some(PortFeedback::Error(port, error));
        }
    }
}

fn hint_for(
    state: &PanelState,
    snap: &Snapshot,
    lang: Lang,
    pal: &Palette,
) -> Option<(String, cpui::Color)> {
    if let Some(feedback) = &state.port_feedback {
        return Some(match feedback {
            PortFeedback::Invalid => (i18n::port_invalid(lang).to_string(), pal.err),
            PortFeedback::Range => (i18n::port_range(lang).to_string(), pal.err),
            PortFeedback::Same => (i18n::port_same(lang).to_string(), pal.muted),
            PortFeedback::Switched(port) => (i18n::port_switched(lang, *port), pal.ok),
            PortFeedback::Recovered(port) => (i18n::port_recovered(lang, *port), pal.ok),
            PortFeedback::Error(port, error) => {
                let text = match error {
                    PortError::InvalidPort => i18n::port_range(lang).to_string(),
                    PortError::InUse if snap.service_running && snap.port != *port => {
                        i18n::port_occupied_still_running(lang, *port, snap.port)
                    }
                    PortError::InUse => i18n::port_occupied(lang, *port),
                    PortError::PermissionDenied => i18n::port_permission_denied(lang, *port),
                    PortError::Other(message) => i18n::port_switch_failed(lang, message),
                };
                (text, pal.err)
            }
        });
    }
    if state.port_dirty {
        return None;
    }
    if let Some(error) = &snap.service_error {
        let text = match error {
            ServiceError::PortInUse(port) if snap.service_running && snap.port != *port => {
                i18n::port_occupied_still_running(lang, *port, snap.port)
            }
            other => i18n::service_error(lang, other),
        };
        return Some((text, pal.err));
    }
    snap.port_fallback.map(|fallback| {
        (
            i18n::port_fallback(lang, fallback.from, fallback.to),
            pal.ok,
        )
    })
}

fn effective_service_error<'a>(state: &PanelState, snap: &'a Snapshot) -> Option<&'a ServiceError> {
    if state.port_dirty {
        None
    } else {
        snap.service_error.as_ref()
    }
}

pub fn panel_ui<B: PanelBackend>(ui: &mut Ui<'_>, state: &mut PanelState, backend: &B) {
    let snap = backend.snapshot();
    let lang = snap.language;
    let t = s(lang);
    let pal = Palette::for_theme(&ui.theme());
    state.sync(&snap);

    let now = Instant::now();
    if state
        .toast
        .as_ref()
        .is_some_and(|toast| now >= toast.expires)
    {
        state.toast = None;
    }

    let has_pending = !snap.pending.is_empty();
    let show_footer = state.view == View::Home && !snap.paste_status.accessibility_granted;
    let custom_count = snap.themes.iter().filter(|theme| !theme.builtin).count();
    let port_hint = hint_for(state, &snap, lang, &pal).is_some();
    let show_update = state.view == View::Home && update_banner_visible(&snap.update);
    let desired_height = desired_window_height(
        state.view,
        has_pending,
        show_footer,
        custom_count,
        port_hint,
        show_update,
    );
    let monitor = ui.window_monitor();
    let max_height = monitor
        .map(|monitor| (monitor.work_area.h - 8.0).max(430.0))
        .unwrap_or(PANEL_WINDOW_H);
    let desired_height = desired_height.min(max_height);
    if (ui.window_size().1 - desired_height).abs() > 0.5 {
        ui.set_window_size(PANEL_WINDOW_W, desired_height);
        // macOS keeps the bottom-left fixed when a window resizes. Apply the position on
        // the follow-up frame (after the new size is in effect) using the saved anchor.
        state.reanchor = true;
        ui.request_repaint();
    } else if state.reanchor || state.anchor {
        state.reanchor = false;
        state.anchor = false;
        if let Some(monitor) = monitor {
            let area = monitor.work_area;
            let x = super::platform::anchored_x(state.anchor_x, PANEL_WINDOW_W, area.x, area.w);
            ui.set_window_position(x, area.y - 6.0);
        }
    }

    // Escape closes an open sheet first; otherwise it hides the panel. Popup Escapes (selects)
    // are excluded by CPUI.
    if ui.key_pressed(Key::Escape) {
        if state.overlay.is_some() {
            state.close_overlay();
        } else {
            ui.close_window();
        }
    }

    let view = state.view;
    let mut ctx = PanelCtx {
        state,
        snap: &snap,
        lang,
        t,
        pal: &pal,
        backend,
    };

    ui.column().fill().p(MARGIN).children(|ui| {
        let panel_shadow = BoxShadow::new(30.0, pal.shadow)
            .offset(0.0, 12.0)
            .spread(-6.0);
        ui.container(
            Style::column()
                .fill()
                .rounded(13.0)
                .bg(pal.panel)
                .border(1.0, pal.line_strong)
                .box_shadow(panel_shadow),
        )
        .overflow_hidden()
        .children(|ui| {
            let overlay_open = ctx.state.overlay.is_some();
            ui.column().fill().disabled(overlay_open).children(|ui| {
                match view {
                    View::Home => home_header(ui, &mut ctx),
                    View::Settings => settings_header(ui, &mut ctx),
                }

                if show_update {
                    update_banner(ui, &mut ctx);
                }

                ui.scroll()
                    .w_fill()
                    .h_fill()
                    .px(16)
                    .pt(13)
                    .pb(12)
                    .scrollbar(cpui::Scrollbar::Auto)
                    .children(|ui| match view {
                        View::Home => home_body(ui, &mut ctx),
                        View::Settings => settings_body(ui, &mut ctx),
                    });

                if view == View::Home
                    && ctx.state.overlay.is_none()
                    && !ctx.snap.paste_status.accessibility_granted
                {
                    auth_footer(ui, &mut ctx);
                }
            });

            if let Some(overlay) = ctx.state.overlay {
                overlay_ui(ui, &mut ctx, overlay);
            }
            if let Some(toast) = &ctx.state.toast {
                toast_ui(ui, toast, lang, &pal, now);
            }
        });
    });

    // Ensure the toast disappears even when no other event arrives.
    if let Some(toast) = &ctx.state.toast
        && let Some(remaining) = toast.expires.checked_duration_since(Instant::now())
    {
        ui.request_repaint_after(remaining.max(Duration::from_millis(1)));
    }
}

fn separator(ui: &mut Ui<'_>, pal: &Palette) {
    let _ = ui.container(Style::row().w_fill().h(1.0).bg(pal.line));
}

fn update_banner<B: PanelBackend>(ui: &mut Ui<'_>, ctx: &mut PanelCtx<'_, B>) {
    let snap = ctx.snap;
    let lang = ctx.lang;
    let t = ctx.t;
    let pal = ctx.pal;
    let backend = ctx.backend;
    let phase = &snap.update;
    let current = snap.version;
    let (dot_color, title, subtitle) = match phase {
        UpdatePhase::Available { version } => (
            pal.ok,
            i18n::update_available(lang, version),
            i18n::update_current(lang, current),
        ),
        UpdatePhase::Downloading { version, percent } => (
            pal.ink,
            i18n::update_progress(lang, version, *percent),
            i18n::update_current(lang, current),
        ),
        UpdatePhase::Verifying { version } => (
            pal.ink,
            i18n::update_verifying(lang, version),
            i18n::update_current(lang, current),
        ),
        UpdatePhase::Installing { version } => (
            pal.ink,
            i18n::update_installing(lang, version),
            i18n::update_current(lang, current),
        ),
        UpdatePhase::Failed { message, .. } => {
            (pal.err, t.update_failed_title.to_string(), message.clone())
        }
        _ => return,
    };
    ui.column().w_fill().bg(pal.panel2).children(|ui| {
        ui.row()
            .w_fill()
            .pl(14)
            .pr(10)
            .py(8)
            .gap(8)
            .items_center()
            .children(|ui| {
                widgets::dot(ui, dot_color, 6.0);
                ui.column()
                    .w_fill()
                    .min_w(0)
                    .layout_priority(0.2)
                    .gap(0)
                    .children(|ui| {
                        ui.text(title)
                            .text_size(12.5)
                            .font_weight(FontWeight(650))
                            .text_color(pal.ink)
                            .line_height(17.0)
                            .truncate();
                        ui.text(subtitle)
                            .text_size(11.0)
                            .text_color(pal.muted)
                            .line_height(15.0)
                            .truncate();
                    });
                match phase {
                    UpdatePhase::Available { version } => {
                        if ui.button(t.update_button).primary().small().clicked() {
                            backend.install_update();
                        }
                        if widgets::icon_button(
                            ui,
                            IconButton::Close,
                            t.update_ignore,
                            t.update_ignore,
                            *pal,
                            false,
                        ) {
                            backend.dismiss_update(version);
                        }
                    }
                    UpdatePhase::Failed {
                        version: Some(_), ..
                    } => {
                        if ui.button(t.update_retry).primary().small().clicked() {
                            backend.install_update();
                        }
                        if widgets::icon_button(
                            ui,
                            IconButton::Close,
                            t.update_ignore,
                            t.update_ignore,
                            *pal,
                            false,
                        ) {
                            backend.clear_update_error();
                        }
                    }
                    _ => {}
                }
            });
        if let UpdatePhase::Downloading { percent, .. } = phase {
            let percent = *percent;
            ui.canvas(Sizing::FILL, 2).pointer_events_none().paint(|p| {
                let (w, h) = p.size();
                p.rounded(Rect::new(0.0, 0.0, w, h), 1.0, pal.line);
                if let Some(value) = percent {
                    let filled = w * f32::from(value.min(100)) / 100.0;
                    if filled > 0.0 {
                        p.rounded(Rect::new(0.0, 0.0, filled, h), 1.0, pal.ink);
                    }
                }
            });
        }
    });
    separator(ui, pal);
}

fn home_header<B: PanelBackend>(ui: &mut Ui<'_>, ctx: &mut PanelCtx<'_, B>) {
    let state = &mut *ctx.state;
    let snap = ctx.snap;
    let lang = ctx.lang;
    let t = ctx.t;
    let pal = ctx.pal;
    ui.column().w_fill().children(|ui| {
        ui.row()
            .w_fill()
            .h(56)
            .pl(15)
            .pr(12)
            .gap(10)
            .items_center()
            .children(|ui| {
                widgets::brand_mark(ui, *pal);
                ui.row().gap(6).items_center().children(|ui| {
                    let name_row = ui.row().gap(5).items_baseline();
                    name_row.children(|ui| {
                        ui.text(t.app_name)
                            .text_size(14.0)
                            .font_weight(FontWeight(650))
                            .text_color(pal.ink)
                            .line_height(18.0);
                        ui.text(t.app_alt)
                            .text_size(11.0)
                            .font_weight(FontWeight(500))
                            .text_color(pal.muted)
                            .letter_spacing(0.2)
                            .line_height(18.0);
                    });
                    let (dot_color, label) = match effective_service_error(state, snap) {
                        Some(error) => (pal.err, i18n::service_error_title(lang, error)),
                        None if !snap.service_running => {
                            (pal.err, t.service_not_running.to_string())
                        }
                        None => (pal.ok, t.service_ok.to_string()),
                    };
                    widgets::status_dot(ui, dot_color, &label);
                });
                ui.spacer();
                let focus_settings = state.take_focus(FocusTarget::HomeSettings);
                if widgets::icon_button(
                    ui,
                    IconButton::Sliders,
                    t.open_settings,
                    t.settings,
                    *pal,
                    focus_settings,
                ) {
                    state.view = View::Settings;
                    state.pending_focus = Some(FocusTarget::SettingsBack);
                }
            });
        separator(ui, pal);
    });
}

fn settings_header<B: PanelBackend>(ui: &mut Ui<'_>, ctx: &mut PanelCtx<'_, B>) {
    let state = &mut *ctx.state;
    let t = ctx.t;
    let pal = ctx.pal;
    ui.column().w_fill().children(|ui| {
        ui.row()
            .w_fill()
            .h(56)
            .pl(10)
            .pr(12)
            .gap(5)
            .items_center()
            .children(|ui| {
                let focus_back = state.take_focus(FocusTarget::SettingsBack);
                if widgets::icon_button(ui, IconButton::Back, t.back, t.back, *pal, focus_back) {
                    state.view = View::Home;
                    state.pending_focus = Some(FocusTarget::HomeSettings);
                }
                ui.text(t.settings)
                    .text_size(14.0)
                    .font_weight(FontWeight(650))
                    .text_color(pal.ink)
                    .line_height(19.0);
            });
        separator(ui, pal);
    });
}

fn auth_footer<B: PanelBackend>(ui: &mut Ui<'_>, ctx: &mut PanelCtx<'_, B>) {
    let state = &mut *ctx.state;
    let t = ctx.t;
    let pal = ctx.pal;
    ui.column().w_fill().children(|ui| {
        separator(ui, pal);
        ui.row()
            .w_fill()
            .px(12)
            .pl(14)
            .py(9)
            .gap(8)
            .items_center()
            .children(|ui| {
                widgets::dot(ui, pal.dot_warn, 6.0);
                ui.text(t.auth_warn_text)
                    .text_size(12.0)
                    .text_color(pal.ink)
                    .line_height(16.0)
                    .w_fill();
                if ui.button(t.grant).outline().small().clicked() {
                    state.view = View::Settings;
                    state.scroll_to_permissions = true;
                    state.pending_focus = Some(FocusTarget::PermissionsGrant);
                }
            });
    });
}

fn pending_card<B: PanelBackend>(
    ui: &mut Ui<'_>,
    state: &mut PanelState,
    snap: &Snapshot,
    lang: Lang,
    t: &Strings,
    pal: &Palette,
    backend: &B,
) {
    let Some(req) = snap.pending.first() else {
        return;
    };
    ui.container(
        Style::column()
            .w_fill()
            .padding(Edges::xy(10, 8))
            .rounded(10.0)
            .bg(pal.panel2)
            .border(1.0, pal.req_line)
            .gap(6)
            .mb(10),
    )
    .children(|ui| {
        ui.row().w_fill().items_center().gap(6).children(|ui| {
            widgets::dot(ui, pal.dot_warn, 6.0);
            ui.text(t.pending_title)
                .text_size(12.0)
                .font_weight(FontWeight(650))
                .text_color(pal.ink)
                .line_height(17.0);
            ui.spacer();
            let more = snap.pending.len().saturating_sub(1);
            let when = i18n::pending_when(lang, req.created_at_ms);
            let time_text = if more > 0 {
                format!("+{more} · {when}")
            } else {
                when
            };
            let time_tip = if more > 0 {
                Some(i18n::pending_more(lang, more))
            } else {
                None
            };
            let mut time = ui
                .text(time_text)
                .text_size(11.0)
                .text_color(pal.muted)
                .line_height(17.0);
            if let Some(tip) = time_tip {
                time = time.tooltip(tip);
            }
            let _ = time.response();
        });
        ui.row()
            .w_fill()
            .items_center()
            .justify_between()
            .gap(10)
            .children(|ui| {
                ui.column()
                    .w_fill()
                    .gap(0)
                    .layout_priority(0.2)
                    .children(|ui| {
                        ui.text(&req.device_name)
                            .text_size(13.0)
                            .font_weight(FontWeight(600))
                            .text_color(pal.ink)
                            .line_height(18.0)
                            .truncate();
                        ui.text(&req.ip)
                            .text_size(11.5)
                            .mono()
                            .text_color(pal.muted)
                            .line_height(16.0);
                    });
                ui.row().gap(6).items_center().children(|ui| {
                    let deny = ui.button(t.deny).outline().small().clicked();
                    let allow = ui.button(t.allow).primary().small().clicked();
                    if deny || allow {
                        let remembered = snap.remember_devices;
                        backend.resolve_pending(&req.id, allow);
                        if allow {
                            state.toast(ToastMsg::Allowed {
                                name: req.device_name.clone(),
                                remembered,
                            });
                        } else {
                            state.toast(ToastMsg::Denied);
                        }
                        // Dismiss the popover after a decision: the next paste should go to
                        // whatever app the user focuses, never into CursorDrop's own panel.
                        ui.close_window();
                    }
                });
            });
    });
}

fn home_body<B: PanelBackend>(ui: &mut Ui<'_>, ctx: &mut PanelCtx<'_, B>) {
    let state = &mut *ctx.state;
    let snap = ctx.snap;
    let lang = ctx.lang;
    let t = ctx.t;
    let pal = ctx.pal;
    let backend = ctx.backend;
    pending_card(ui, state, snap, lang, t, pal, backend);

    let (ip, port) = pair_address(snap);
    let addr = format!("{ip}:{port}");
    let url = pair_url(snap);
    let qr_aria = i18n::qr_aria(lang, &addr);
    let lan_available = snap.interfaces.iter().any(|iface| !iface.ip.is_loopback());
    let (scan_title, scan_desc) = if lan_available {
        (t.scan_title, t.scan_desc)
    } else {
        (t.no_lan_title, t.no_lan_desc)
    };

    ui.row().w_fill().gap(14).items_center().children(|ui| {
        if lan_available {
            widgets::qr_card(ui, state.qr.as_deref(), &qr_aria, *pal);
        } else {
            widgets::qr_placeholder(ui, t.no_lan_short, *pal);
        }
        ui.column().w_fill().gap(0).children(|ui| {
            ui.text(scan_title)
                .text_size(15.0)
                .font_weight(FontWeight(650))
                .text_color(pal.ink)
                .line_height(21.0)
                .mb(3);
            ui.text(scan_desc)
                .text_size(12.5)
                .text_color(pal.muted)
                .line_height(20.0);
        });
    });

    ui.row()
        .w_fill()
        .mt(8)
        .min_h(36)
        .pl(10)
        .pr(3)
        .py(3)
        .items_center()
        .justify_between()
        .gap(8)
        .rounded(9.0)
        .bg(pal.panel2)
        .border(1.0, pal.line)
        .children(|ui| {
            let addr_text = if lan_available { addr.as_str() } else { "—" };
            ui.text(addr_text)
                .text_size(12.5)
                .mono()
                .text_color(pal.ink)
                .letter_spacing(-0.1)
                .line_height(18.0)
                .w_fill()
                .truncate();
            if ui
                .button(t.copy_link)
                .outline()
                .small()
                .disabled(!lan_available)
                .tooltip(t.copy_pair_link)
                .clicked()
                && lan_available
            {
                ui.copy_text(url.clone());
                state.toast(ToastMsg::Copied);
            }
        });

    ui.row()
        .w_fill()
        .mt(8)
        .items_center()
        .justify_between()
        .gap(10)
        .children(|ui| {
            ui.text(t.qr_address)
                .text_size(12.0)
                .font_weight(FontWeight(600))
                .text_color(pal.muted)
                .line_height(17.0);
            let options: Vec<(String, String)> = snap
                .interfaces
                .iter()
                .map(|iface| {
                    (
                        iface.id.clone(),
                        i18n::iface_label(lang, iface.kind, &iface.name, &iface.ip.to_string()),
                    )
                })
                .collect();
            let mut selected = snap.selected_interface.clone();
            if !options.iter().any(|(id, _)| id == &selected)
                && let Some((id, _)) = options.first()
            {
                selected = id.clone();
            }
            if options.is_empty() {
                ui.text("—").text_size(12.5).text_color(pal.muted);
            } else {
                let changed = ui
                    .select(&mut selected, &options)
                    .w(224)
                    .aria_label(t.qr_address)
                    .disabled(!lan_available)
                    .changed();
                if changed && let Some(iface) = snap.interfaces.iter().find(|i| i.id == selected) {
                    let kind_name =
                        i18n::iface_kind_label(lang, iface.kind, &iface.name).to_string();
                    let ip_text = iface.ip.to_string();
                    backend.select_interface(&selected);
                    state.toast(ToastMsg::IfaceSwitched {
                        name: kind_name,
                        ip: ip_text,
                    });
                }
            }
        });

    let _ = ui
        .container(Style::row().w_fill().h(1.0).bg(pal.line))
        .mt(10);
    ui.column().w_fill().pt(10).gap(0).children(|ui| {
        let mut apply_requested = false;
        let mut edited = false;
        ui.row()
            .w_fill()
            .items_center()
            .justify_between()
            .gap(10)
            .children(|ui| {
                ui.text(t.port_label)
                    .text_size(12.0)
                    .font_weight(FontWeight(600))
                    .text_color(pal.muted)
                    .line_height(17.0);
                ui.row().gap(6).items_center().children(|ui| {
                    let mut port_value = state.port_input.clone();
                    let input = ui
                        .text_input(&mut port_value)
                        .w(76)
                        .h(32)
                        .mono()
                        .max_length(5)
                        .aria_label(t.port_label)
                        .response();
                    edited = input.changed();
                    let entered = input.submitted();
                    state.port_input = port_value;
                    let clicked = ui.button(t.apply).outline().clicked();
                    if entered || clicked {
                        apply_requested = true;
                    }
                });
            });
        if edited {
            state.port_feedback = None;
            state.port_dirty = true;
        }
        if apply_requested {
            let text = state.port_input.clone();
            apply_port(state, backend, snap, &text);
        }
        if let Some((text, color)) = hint_for(state, snap, lang, pal) {
            let full = text.clone();
            ui.text(text)
                .text_size(11.5)
                .text_color(color)
                .line_height(17.0)
                .line_clamp(2)
                .tooltip(full)
                .mt(6);
        }
    });

    let _ = ui
        .container(Style::row().w_fill().h(1.0).bg(pal.line))
        .mt(10);
    ui.column().w_fill().pt(10).gap(0).children(|ui| {
        ui.row()
            .w_fill()
            .items_center()
            .justify_between()
            .gap(10)
            .mb(8)
            .children(|ui| {
                ui.text(t.phone_theme)
                    .text_size(12.0)
                    .font_weight(FontWeight(600))
                    .text_color(pal.muted)
                    .line_height(17.0);
                if widgets::text_action(ui, t.open_custom_theme_folder, 158.0, *pal) {
                    match backend.open_custom_theme_dir() {
                        Ok(()) => state.toast(ToastMsg::FolderOpened),
                        Err(error) => state.toast(ToastMsg::FolderFailed(error)),
                    }
                }
            });

        let builtin: Vec<&ThemeView> = snap.themes.iter().filter(|theme| theme.builtin).collect();
        let custom: Vec<&ThemeView> = snap.themes.iter().filter(|theme| !theme.builtin).collect();

        ui.row()
            .w_fill()
            .items_baseline()
            .justify_between()
            .gap(8)
            .mb(6)
            .children(|ui| {
                ui.text(t.built_in_themes)
                    .text_size(11.5)
                    .font_weight(FontWeight(600))
                    .text_color(pal.ink)
                    .line_height(16.0);
                ui.text(i18n::built_in_note(lang, builtin.len()))
                    .text_size(11.0)
                    .text_color(pal.muted)
                    .line_height(16.0);
            });

        if !builtin.is_empty() {
            ui.grid_cols(2).w_fill().gap_x(8).gap_y(6).children(|ui| {
                for theme in builtin {
                    let selected = snap.selected_theme == theme.id;
                    let name = theme_name(theme, lang);
                    if widgets::theme_tile(ui, &theme.id, name, selected, *pal, lang)
                        && !selected
                        && let Err(error) = backend.select_theme(&theme.id)
                    {
                        state.toast(ToastMsg::ActionFailed(i18n::theme_switch_failed(
                            lang, &error,
                        )));
                    }
                }
            });
        }

        ui.row()
            .w_fill()
            .items_baseline()
            .justify_between()
            .gap(8)
            .mt(10)
            .mb(6)
            .children(|ui| {
                ui.text(t.custom_themes)
                    .text_size(11.5)
                    .font_weight(FontWeight(600))
                    .text_color(pal.ink)
                    .line_height(16.0);
                if snap.theme_issues.is_empty() {
                    ui.text(i18n::custom_note(lang, custom.len()))
                        .text_size(11.0)
                        .text_color(pal.muted)
                        .line_height(16.0);
                } else {
                    let details = snap
                        .theme_issues
                        .iter()
                        .map(|issue| format!("{}: {}", issue.id, issue.reason))
                        .collect::<Vec<_>>()
                        .join("\n");
                    ui.text(i18n::custom_issues_note(lang, snap.theme_issues.len()))
                        .text_size(11.0)
                        .font_weight(FontWeight(550))
                        .text_color(pal.warn)
                        .line_height(16.0)
                        .tooltip(details);
                }
            });

        if !custom.is_empty() {
            ui.grid_cols(2).w_fill().gap_x(8).gap_y(6).children(|ui| {
                for theme in custom {
                    let selected = snap.selected_theme == theme.id;
                    let name = theme_name(theme, lang);
                    if widgets::theme_tile(ui, &theme.id, name, selected, *pal, lang)
                        && !selected
                        && let Err(error) = backend.select_theme(&theme.id)
                    {
                        state.toast(ToastMsg::ActionFailed(i18n::theme_switch_failed(
                            lang, &error,
                        )));
                    }
                }
            });
        }
    });
}

fn theme_name(theme: &ThemeView, lang: Lang) -> &str {
    match lang {
        Lang::Zh => &theme.name_zh,
        Lang::En => &theme.name_en,
    }
}

fn group_title(ui: &mut Ui<'_>, text: &str, pal: &Palette) -> cpui::Response {
    ui.text(text)
        .text_size(12.0)
        .font_weight(FontWeight(600))
        .text_color(pal.muted)
        .line_height(17.0)
        .mb(7)
        .response()
}

fn settings_copy(ui: &mut Ui<'_>, title: &str, desc: &str, pal: &Palette) {
    ui.column()
        .w_fill()
        .min_w(0)
        .layout_priority(0.2)
        .gap(1)
        .children(|ui| {
            ui.text(title)
                .text_size(13.0)
                .font_weight(FontWeight(550))
                .text_color(pal.ink)
                .line_height(18.0);
            ui.text(desc)
                .text_size(11.5)
                .text_color(pal.muted)
                .line_height(17.0);
        });
}

fn boxed(ui: &mut Ui<'_>, pal: &Palette, f: impl FnOnce(&mut Ui<'_>)) {
    ui.column()
        .w_fill()
        .rounded(10.0)
        .border(1.0, pal.line)
        .children(f);
}

fn settings_body<B: PanelBackend>(ui: &mut Ui<'_>, ctx: &mut PanelCtx<'_, B>) {
    let snap = ctx.snap;
    let lang = ctx.lang;
    let t = ctx.t;
    let pal = ctx.pal;
    let backend = ctx.backend;
    let _ = group_title(ui, t.general, pal);
    boxed(ui, pal, |ui| {
        ui.row()
            .w_fill()
            .min_h(50)
            .px(11)
            .py(9)
            .gap(12)
            .items_center()
            .justify_between()
            .children(|ui| {
                settings_copy(ui, t.language, t.language_desc, pal);
                let mut choice = snap.language;
                if widgets::language_switch(ui, &mut choice, t.language, *pal)
                    && choice != snap.language
                {
                    backend.set_language(choice);
                }
            });
        separator(ui, pal);
        ui.row()
            .w_fill()
            .min_h(50)
            .px(11)
            .py(9)
            .gap(12)
            .items_center()
            .justify_between()
            .children(|ui| {
                settings_copy(ui, t.launch_at_login, t.launch_desc, pal);
                let mut value = snap.autostart;
                if widgets::switch(ui, &mut value, t.launch_at_login) {
                    match backend.set_autostart(value) {
                        Ok(()) => ctx.state.toast(ToastMsg::Autostart(value)),
                        Err(error) => ctx
                            .state
                            .toast(ToastMsg::ActionFailed(i18n::autostart_failed(lang, &error))),
                    }
                }
            });
        separator(ui, pal);
        ui.row()
            .w_fill()
            .min_h(50)
            .px(11)
            .py(9)
            .gap(12)
            .items_center()
            .justify_between()
            .children(|ui| {
                settings_copy(ui, t.auto_update, t.auto_update_desc, pal);
                let mut value = snap.auto_update;
                if widgets::switch(ui, &mut value, t.auto_update) {
                    backend.set_auto_update(value);
                    ctx.state.toast(ToastMsg::AutoUpdate(value));
                }
            });
        separator(ui, pal);
        ui.row()
            .w_fill()
            .min_h(50)
            .px(11)
            .py(9)
            .gap(12)
            .items_center()
            .justify_between()
            .children(|ui| {
                let desc = match &snap.update {
                    UpdatePhase::Idle => t.update_not_checked.to_string(),
                    UpdatePhase::Checking => t.update_checking.to_string(),
                    UpdatePhase::UpToDate => i18n::update_up_to_date(lang, snap.version),
                    UpdatePhase::Skipped { version } => i18n::update_skipped(lang, version),
                    UpdatePhase::Available { version } => i18n::update_available(lang, version),
                    UpdatePhase::Downloading { version, percent } => {
                        i18n::update_progress(lang, version, *percent)
                    }
                    UpdatePhase::Verifying { version } => i18n::update_verifying(lang, version),
                    UpdatePhase::Installing { version } => i18n::update_installing(lang, version),
                    UpdatePhase::Failed { version, message } => match version {
                        Some(_) => i18n::update_failed(lang, message),
                        None => i18n::update_check_failed(lang, message),
                    },
                };
                settings_copy(ui, t.update_status, &desc, pal);
                match &snap.update {
                    UpdatePhase::Available { .. } => {
                        if ui.button(t.update_button).primary().small().clicked() {
                            backend.install_update();
                        }
                    }
                    UpdatePhase::Failed {
                        version: Some(_), ..
                    } => {
                        if ui.button(t.update_retry).primary().small().clicked() {
                            backend.install_update();
                        }
                    }
                    UpdatePhase::Checking
                    | UpdatePhase::Downloading { .. }
                    | UpdatePhase::Verifying { .. }
                    | UpdatePhase::Installing { .. } => {}
                    _ => {
                        if ui.button(t.update_check_button).outline().small().clicked() {
                            backend.check_update();
                        }
                    }
                }
            });
        separator(ui, pal);
        ui.row()
            .w_fill()
            .min_h(50)
            .px(11)
            .py(9)
            .gap(12)
            .items_center()
            .justify_between()
            .children(|ui| {
                settings_copy(ui, t.remember_devices, t.remember_desc, pal);
                let mut value = snap.remember_devices;
                if widgets::switch(ui, &mut value, t.remember_devices) {
                    backend.set_remember_devices(value);
                    ctx.state.toast(ToastMsg::Remember(value));
                }
            });
    });

    ui.column().w_fill().mt(16).gap(0).children(|ui| {
        let title = group_title(ui, t.permissions_title, pal);
        if ctx.state.scroll_to_permissions {
            ui.scroll_into_view(&title);
            ctx.state.scroll_to_permissions = false;
        }
        let perm = snap.paste_status;
        let accessibility_required = cfg!(target_os = "macos");
        boxed(ui, pal, |ui| {
            ui.row()
                .w_fill()
                .min_h(50)
                .px(11)
                .py(9)
                .gap(12)
                .items_center()
                .justify_between()
                .children(|ui| {
                    ui.column()
                        .w_fill()
                        .min_w(0)
                        .layout_priority(0.2)
                        .gap(1)
                        .children(|ui| {
                            ui.row().items_center().gap(6).children(|ui| {
                                ui.text(t.accessibility)
                                    .text_size(13.0)
                                    .font_weight(FontWeight(550))
                                    .text_color(pal.ink)
                                    .line_height(18.0);
                                if accessibility_required && !perm.accessibility_granted {
                                    ui.text(t.not_granted)
                                        .text_size(11.5)
                                        .font_weight(FontWeight(600))
                                        .text_color(pal.warn)
                                        .line_height(17.0);
                                } else if accessibility_required {
                                    ui.text(t.granted)
                                        .text_size(11.5)
                                        .font_weight(FontWeight(600))
                                        .text_color(pal.ok)
                                        .line_height(17.0);
                                } else {
                                    ui.text(t.accessibility_not_required)
                                        .text_size(11.5)
                                        .font_weight(FontWeight(600))
                                        .text_color(pal.muted)
                                        .line_height(17.0);
                                }
                            });
                            ui.text(t.accessibility_desc)
                                .text_size(11.5)
                                .text_color(pal.muted)
                                .line_height(17.0);
                        });
                    if accessibility_required && perm.accessibility_granted {
                        if ui.button(t.check_again).outline().small().clicked() {
                            let next = backend.refresh_paste_status();
                            ctx.state.toast(if next.accessibility_granted {
                                ToastMsg::PermOk
                            } else {
                                ToastMsg::PermMissing
                            });
                        }
                    } else if accessibility_required {
                        let focus_grant = ctx.state.take_focus(FocusTarget::PermissionsGrant);
                        let button = ui
                            .button(t.open_system_settings)
                            .outline()
                            .small()
                            .response();
                        if focus_grant {
                            ui.focus(&button);
                        }
                        if button.clicked() {
                            match backend.open_accessibility_settings() {
                                Ok(()) => ctx.state.toast(ToastMsg::SettingsOpened),
                                Err(error) => ctx.state.toast(ToastMsg::SettingsFailed(error)),
                            }
                        }
                    }
                });
        });
    });

    ui.column().w_fill().mt(16).gap(0).children(|ui| {
        ui.row()
            .w_fill()
            .items_center()
            .justify_between()
            .gap(10)
            .mb(7)
            .children(|ui| {
                ui.text(t.approved_devices)
                    .text_size(12.0)
                    .font_weight(FontWeight(600))
                    .text_color(pal.muted)
                    .line_height(17.0);
                if !snap.devices.is_empty() {
                    let focus_all = ctx.state.take_focus(FocusTarget::RemoveAll);
                    if widgets::text_action_named(
                        ui,
                        t.remove_all,
                        t.remove_all,
                        72.0,
                        *pal,
                        focus_all,
                    ) {
                        ctx.state.overlay = Some(Overlay::RemoveAllDevices);
                        ctx.state.focus_overlay = true;
                    }
                }
            });

        if snap.devices.is_empty() {
            boxed(ui, pal, |ui| {
                ui.container(Style::row().w_fill().p(11)).children(|ui| {
                    ui.text(t.no_devices)
                        .text_size(12.0)
                        .text_color(pal.muted)
                        .line_height(18.5);
                });
            });
        } else {
            boxed(ui, pal, |ui| {
                let total = snap.devices.len();
                for (index, device) in snap.devices.iter().enumerate() {
                    if index > 0 {
                        separator(ui, pal);
                    }
                    device_row(ui, ctx, device, index, total);
                }
            });
        }
        ui.text(t.devices_hint)
            .text_size(11.5)
            .text_color(pal.muted)
            .line_height(17.0)
            .mt(6);
    });

    ui.column().w_fill().mt(16).gap(0).children(|ui| {
        let _ = group_title(ui, t.themes_group, pal);
        boxed(ui, pal, |ui| {
            ui.row()
                .w_fill()
                .min_h(50)
                .px(11)
                .py(9)
                .gap(12)
                .items_center()
                .justify_between()
                .children(|ui| {
                    ui.column()
                        .w_fill()
                        .min_w(0)
                        .layout_priority(0.2)
                        .gap(1)
                        .children(|ui| {
                            ui.text(t.custom_themes)
                                .text_size(13.0)
                                .font_weight(FontWeight(550))
                                .text_color(pal.ink)
                                .line_height(18.0);
                            let full = snap.custom_theme_dir.display().to_string();
                            ui.text(short_path(&snap.custom_theme_dir))
                                .text_size(11.0)
                                .mono()
                                .text_color(pal.muted)
                                .line_height(17.0)
                                .truncate()
                                .tooltip(full);
                        });
                    if ui.button(t.open_folder).outline().small().clicked() {
                        match backend.open_custom_theme_dir() {
                            Ok(()) => ctx.state.toast(ToastMsg::FolderOpened),
                            Err(error) => ctx.state.toast(ToastMsg::FolderFailed(error)),
                        }
                    }
                });
        });
        ui.text(t.themes_hint)
            .text_size(11.5)
            .text_color(pal.muted)
            .line_height(17.0)
            .mt(6);
    });

    ui.column().w_fill().mt(16).gap(0).children(|ui| {
        let _ = group_title(ui, t.history_group, pal);
        boxed(ui, pal, |ui| {
            ui.container(Style::column().w_fill().px(11).py(9).gap(8))
                .children(|ui| {
                    settings_copy(ui, t.clear_history, t.clear_history_desc, pal);
                    ui.row().w_fill().gap(6).items_center().children(|ui| {
                        if ui
                            .button(t.clear_older_6_months)
                            .outline()
                            .small()
                            .clicked()
                        {
                            ctx.state.overlay =
                                Some(Overlay::ClearHistory(HistoryCleanup::OlderThanSixMonths));
                            ctx.state.focus_overlay = true;
                        }
                        if ui.button(t.clear_older_1_year).outline().small().clicked() {
                            ctx.state.overlay =
                                Some(Overlay::ClearHistory(HistoryCleanup::OlderThanOneYear));
                            ctx.state.focus_overlay = true;
                        }
                        let focus_clear = ctx.state.take_focus(FocusTarget::ClearHistory);
                        let clear_all = ui
                            .button(t.clear_history_button)
                            .danger()
                            .small()
                            .response();
                        if focus_clear {
                            ui.focus(&clear_all);
                        }
                        if clear_all.clicked() {
                            ctx.state.overlay = Some(Overlay::ClearHistory(HistoryCleanup::All));
                            ctx.state.focus_overlay = true;
                        }
                    });
                });
        });
    });

    ui.column().w_fill().mt(16).gap(0).children(|ui| {
        let _ = group_title(ui, t.about, pal);
        let version = i18n::version_line(lang, snap.version);
        let focus_about = ctx.state.take_focus(FocusTarget::AboutRow);
        if widgets::row_button(
            ui,
            t.app_full,
            &version,
            true,
            &format!("{}, {version}", t.app_full),
            *pal,
            focus_about,
        ) {
            ctx.state.overlay = Some(Overlay::About);
            ctx.state.focus_overlay = true;
        }
    });

    ui.column().w_fill().mt(16).gap(0).children(|ui| {
        let focus_quit = ctx.state.take_focus(FocusTarget::QuitRow);
        if widgets::row_button(
            ui,
            t.quit_app,
            t.quit_app_desc,
            false,
            t.quit_app,
            *pal,
            focus_quit,
        ) {
            ctx.state.overlay = Some(Overlay::Quit);
            ctx.state.focus_overlay = true;
        }
    });
}

fn device_row<B: PanelBackend>(
    ui: &mut Ui<'_>,
    ctx: &mut PanelCtx<'_, B>,
    device: &DeviceView,
    index: usize,
    total: usize,
) {
    let state = &mut *ctx.state;
    let lang = ctx.lang;
    let t = ctx.t;
    let pal = ctx.pal;
    let backend = ctx.backend;
    ui.row()
        .w_fill()
        .min_h(50)
        .px(11)
        .py(9)
        .gap(12)
        .items_center()
        .justify_between()
        .children(|ui| {
            ui.column()
                .w_fill()
                .min_w(0)
                .layout_priority(0.2)
                .gap(1)
                .children(|ui| {
                    ui.text(&device.name)
                        .text_size(13.0)
                        .font_weight(FontWeight(550))
                        .text_color(pal.ink)
                        .line_height(18.0)
                        .truncate();
                    let suffix = if device.remembered {
                        String::new()
                    } else {
                        format!(" · {}", i18n::session_only(lang))
                    };
                    ui.text(format!(
                        "{} · {}{suffix}",
                        device.ip,
                        i18n::relative_seen(lang, device.last_seen_ms)
                    ))
                    .text_size(11.5)
                    .text_color(pal.muted)
                    .line_height(17.0);
                });
            let aria = i18n::remove_device_aria(lang, &device.name);
            let focus_remove = state.take_device_focus(index);
            if widgets::text_action_named(ui, t.remove, &aria, 46.0, *pal, focus_remove) {
                backend.remove_device(&device.id);
                state.toast(ToastMsg::DeviceRemoved {
                    name: device.name.clone(),
                });
                let remaining = total.saturating_sub(1);
                state.pending_focus = if remaining == 0 {
                    Some(FocusTarget::SettingsBack)
                } else {
                    Some(FocusTarget::DeviceRemove(index.min(remaining - 1)))
                };
            }
        });
}

fn short_path(path: &std::path::Path) -> String {
    let parts: Vec<String> = path
        .components()
        .rev()
        .take(2)
        .map(|c| c.as_os_str().to_string_lossy().to_string())
        .collect();
    let tail = parts.into_iter().rev().collect::<Vec<_>>().join("/");
    format!("…/{tail}")
}

enum SheetChoice {
    None,
    Cancel,
    Confirm,
}

struct SheetSpec<'a> {
    title: &'a str,
    desc: &'a str,
    confirm: &'a str,
    confirm_w: f32,
    danger: bool,
}

/// Shared confirmation sheet; stores the cancel response in `focus_target` for focus
/// restoration after the overlay closes.
fn confirm_sheet(
    ui: &mut Ui<'_>,
    t: &Strings,
    pal: &Palette,
    spec: &SheetSpec<'_>,
    focus_target: &mut Option<cpui::Response>,
) -> SheetChoice {
    ui.text(spec.title)
        .text_size(15.0)
        .font_weight(FontWeight(650))
        .text_color(pal.ink)
        .line_height(21.0)
        .mb(6);
    ui.text(spec.desc)
        .text_size(12.5)
        .text_color(pal.muted)
        .line_height(20.0);
    let mut choice = SheetChoice::None;
    ui.row()
        .w_fill()
        .justify_end()
        .gap(8)
        .mt(15)
        .children(|ui| {
            let cancel = ui.button(t.cancel).outline().w(64).response();
            *focus_target = Some(cancel);
            if cancel.clicked() {
                choice = SheetChoice::Cancel;
            }
            let confirm_button = if spec.danger {
                ui.button(spec.confirm)
                    .danger()
                    .w(spec.confirm_w)
                    .response()
            } else {
                ui.button(spec.confirm)
                    .primary()
                    .w(spec.confirm_w)
                    .response()
            };
            if confirm_button.clicked() {
                choice = SheetChoice::Confirm;
            }
        });
    choice
}

fn overlay_ui<B: PanelBackend>(ui: &mut Ui<'_>, ctx: &mut PanelCtx<'_, B>, overlay: Overlay) {
    let state = &mut *ctx.state;
    let snap = ctx.snap;
    let lang = ctx.lang;
    let t = ctx.t;
    let pal = ctx.pal;
    let backend = ctx.backend;
    let mut close = false;
    let mut quit = false;
    let mut confirm_remove_all = false;
    let mut confirm_clear_history: Option<HistoryCleanup> = None;
    let mut focus_target: Option<cpui::Response> = None;
    ui.stack().absolute().inset(0).center().children(|ui| {
        let back = ui
            .container(Style::stack().absolute().inset(0).bg(pal.scrim))
            .children(|ui| ui.canvas(Sizing::FILL, Sizing::FILL).paint(|_| {}));
        if back.clicked() {
            close = true;
        }
        let sheet_shadow = BoxShadow::new(24.0, pal.shadow)
            .offset(0.0, 10.0)
            .spread(-4.0);
        ui.container(
            Style::column()
                .w(296)
                .p(16)
                .rounded(12.0)
                .bg(pal.panel)
                .border(1.0, pal.line_strong)
                .box_shadow(sheet_shadow),
        )
        .children(|ui| match overlay {
            Overlay::Quit => {
                match confirm_sheet(
                    ui,
                    t,
                    pal,
                    &SheetSpec {
                        title: t.quit_title,
                        desc: t.quit_desc,
                        confirm: t.quit,
                        confirm_w: 64.0,
                        danger: false,
                    },
                    &mut focus_target,
                ) {
                    SheetChoice::Cancel => close = true,
                    SheetChoice::Confirm => quit = true,
                    SheetChoice::None => {}
                }
            }
            Overlay::RemoveAllDevices => {
                match confirm_sheet(
                    ui,
                    t,
                    pal,
                    &SheetSpec {
                        title: t.remove_all_title,
                        desc: t.remove_all_desc_confirm,
                        confirm: t.remove_all_confirm,
                        confirm_w: 88.0,
                        danger: true,
                    },
                    &mut focus_target,
                ) {
                    SheetChoice::Cancel => close = true,
                    SheetChoice::Confirm => confirm_remove_all = true,
                    SheetChoice::None => {}
                }
            }
            Overlay::ClearHistory(scope) => {
                let spec = match scope {
                    HistoryCleanup::All => SheetSpec {
                        title: t.clear_history_title,
                        desc: t.clear_history_desc_confirm,
                        confirm: t.clear_history_confirm,
                        confirm_w: 64.0,
                        danger: true,
                    },
                    HistoryCleanup::OlderThanSixMonths => SheetSpec {
                        title: t.clear_older_6_months_title,
                        desc: t.clear_older_6_months_desc_confirm,
                        confirm: t.clear_older_confirm,
                        confirm_w: 64.0,
                        danger: true,
                    },
                    HistoryCleanup::OlderThanOneYear => SheetSpec {
                        title: t.clear_older_1_year_title,
                        desc: t.clear_older_1_year_desc_confirm,
                        confirm: t.clear_older_confirm,
                        confirm_w: 64.0,
                        danger: true,
                    },
                };
                match confirm_sheet(ui, t, pal, &spec, &mut focus_target) {
                    SheetChoice::Cancel => close = true,
                    SheetChoice::Confirm => confirm_clear_history = Some(scope),
                    SheetChoice::None => {}
                }
            }
            Overlay::About => {
                ui.row()
                    .w_fill()
                    .gap(10)
                    .items_center()
                    .mb(12)
                    .children(|ui| {
                        widgets::about_mark(ui, *pal);
                        ui.column().gap(1).children(|ui| {
                            ui.text(t.app_full)
                                .text_size(15.0)
                                .font_weight(FontWeight(650))
                                .text_color(pal.ink)
                                .line_height(20.0);
                            ui.text(i18n::version_line(lang, snap.version))
                                .text_size(11.5)
                                .text_color(pal.muted)
                                .line_height(16.0);
                        });
                    });
                ui.text(t.about_blurb)
                    .text_size(12.5)
                    .text_color(pal.muted)
                    .line_height(20.0);
                ui.column().w_fill().mt(12).gap(8).children(|ui| {
                    fact_row(ui, t.license, "MIT OR Apache-2.0", *pal);
                    fact_row(ui, t.source_code, "github.com/yinheli/cursor-drop", *pal);
                });
                ui.column().w_fill().mt(10).gap(2).children(|ui| {
                    ui.text(t.cert_fingerprint)
                        .w_fill()
                        .text_size(11.5)
                        .text_color(pal.muted)
                        .line_height(16.0);
                    ui.text(&snap.cert_fingerprint)
                        .w_fill()
                        .text_size(10.0)
                        .mono()
                        .text_color(pal.ink)
                        .line_height(15.0);
                });
                ui.row()
                    .w_fill()
                    .justify_end()
                    .gap(8)
                    .mt(15)
                    .children(|ui| {
                        let close_button = ui.button(t.close).primary().w(64).response();
                        focus_target = Some(close_button);
                        if close_button.clicked() {
                            close = true;
                        }
                    });
            }
        });
    });
    if state.focus_overlay {
        state.focus_overlay = false;
        if let Some(target) = focus_target {
            ui.focus(&target);
        }
    }
    if close {
        state.close_overlay();
    }
    if quit {
        ui.quit();
    }
    if confirm_remove_all {
        backend.remove_all_devices();
        state.overlay = None;
        state.pending_focus = Some(FocusTarget::SettingsBack);
        state.toast(ToastMsg::RemovedAll);
    }
    if let Some(scope) = confirm_clear_history {
        let result = match scope {
            HistoryCleanup::All => backend.clear_history(),
            HistoryCleanup::OlderThanSixMonths | HistoryCleanup::OlderThanOneYear => {
                match scope.days() {
                    Some(days) => backend.clear_history_older_than(days),
                    None => Ok(()),
                }
            }
        };
        state.overlay = None;
        state.pending_focus = Some(FocusTarget::ClearHistory);
        match result {
            Ok(()) => state.toast(ToastMsg::HistoryCleared(scope)),
            Err(error) => state.toast(ToastMsg::ActionFailed(i18n::history_clear_failed(
                lang, &error,
            ))),
        }
    }
}

fn fact_row(ui: &mut Ui<'_>, label: &str, value: &str, pal: Palette) {
    ui.row().w_fill().gap(8).items_start().children(|ui| {
        ui.text(label)
            .text_size(11.5)
            .text_color(pal.muted)
            .line_height(18.0)
            .w(76);
        ui.text(value)
            .text_size(12.0)
            .text_color(pal.ink)
            .line_height(18.0)
            .w_fill();
    });
}

fn toast_ui(ui: &mut Ui<'_>, toast: &Toast, lang: Lang, pal: &Palette, now: Instant) {
    if now >= toast.expires {
        return;
    }
    let text = toast.msg.render(lang);
    ui.container(
        Style::row()
            .absolute()
            .left(0)
            .right(0)
            .bottom(56)
            .justify_center()
            .items_center(),
    )
    .children(|ui| {
        ui.container(
            Style::row()
                .max_w(340)
                .px(12)
                .py(7)
                .rounded(9.0)
                .bg(pal.ink)
                .shadow(16.0, 6.0, pal.shadow)
                .items_center(),
        )
        .children(|ui| {
            ui.text(text)
                .text_size(12.0)
                .text_color(pal.panel)
                .line_height(17.0)
                .text_align(cpui::Align::Center);
        });
    });
}
