//! CPUI desktop shell. All CPUI / cpui-desktop usage is confined to this module.

pub mod art;
pub mod i18n;
pub mod panel;
pub mod platform;
pub mod theme;
pub mod widgets;

use std::time::{Duration, Instant};

use cpui::{App, AppControl, FontSet, Options, Ui, Window};
use cpui_desktop::{Acquired, SingleInstance, Tray, TrayEvent};
use cpui_notify::{Notification, Notifications};

use crate::core::{APP_ID, Backend, Lang, Notice, PendingRequestView};
use panel::{PANEL_WINDOW_W, PanelState};

fn panel_window() -> Window {
    Window::named("panel")
}

struct PanelApp {
    backend: Backend,
    instance: SingleInstance,
    tray: Option<Tray>,
    tried_tray: bool,
    tooltip_lang: Option<Lang>,
    notifications: Option<Result<Notifications, cpui_notify::Error>>,
    wake_registered: bool,
    panel: PanelState,
    panel_was_open: bool,
    panel_was_focused: bool,
    panel_focused_last: bool,
    last_paste_refresh: Instant,
    last_blur_hide: Option<Instant>,
    last_tray_toggle: Option<Instant>,
    seen_pending: Vec<String>,
    open_on_first_run: bool,
}

impl PanelApp {
    fn new(backend: Backend, instance: SingleInstance) -> Self {
        let open_on_first_run = backend.was_first_run();
        Self {
            backend,
            instance,
            tray: None,
            tried_tray: false,
            tooltip_lang: None,
            notifications: None,
            wake_registered: false,
            panel: PanelState::default(),
            panel_was_open: false,
            panel_was_focused: false,
            panel_focused_last: false,
            last_paste_refresh: Instant::now(),
            last_blur_hide: None,
            last_tray_toggle: None,
            seen_pending: Vec::new(),
            open_on_first_run,
        }
    }

    fn tooltip(&self) -> String {
        let lang = self.backend.language();
        match lang {
            Lang::Zh => "落字 Cursor Drop".into(),
            Lang::En => "Cursor Drop".into(),
        }
    }

    fn panel_options(&self, anchor: platform::PanelAnchor) -> (Options, Option<f32>) {
        let snap = self.backend.snapshot();
        let custom_count = snap.themes.iter().filter(|theme| !theme.builtin).count();
        let home_h = panel::desired_window_height(
            panel::View::Home,
            !snap.pending.is_empty(),
            !snap.paste_status.accessibility_granted,
            custom_count,
            snap.service_error.is_some() || snap.port_fallback.is_some(),
            panel::update_banner_visible(&snap.update),
        );
        let placement = platform::panel_placement(PANEL_WINDOW_W, home_h, anchor);
        let options = Options::new("落字 Cursor Drop")
            .app_id(APP_ID)
            .icon(platform::app_icon())
            .size(placement.width, placement.height)
            .position(placement.x, placement.y)
            .resizable(false)
            .decorations(false)
            .transparent(true)
            .always_on_top(true)
            .skip_taskbar(true)
            .focused(true)
            .visible(true)
            .themes(theme::light(), theme::dark());
        (options, placement.anchor_x)
    }

    fn panel_is_visible(&self, app: &AppControl<'_>) -> bool {
        let panel = panel_window();
        app.windows().contains(&panel) && app.is_window_visible(panel)
    }

    fn open_panel(&mut self, app: &mut AppControl<'_>, anchor: platform::PanelAnchor) {
        self.backend.refresh_themes();
        self.backend.refresh_paste_status();
        self.last_paste_refresh = Instant::now();
        self.panel_focused_last = false;
        self.panel.reset_for_reopen();
        self.last_blur_hide = None;
        // `panel_was_open` is updated from the live window list in `update`; setting it early
        // can trigger a spurious close-reset if CPUI lists the new window a tick later.
        let (options, anchor_x) = self.panel_options(anchor);
        self.panel.set_anchor_x(anchor_x);
        app.open_window(panel_window(), options);
        // A menu-bar app is not active just because its status item was clicked. Ask CPUI to
        // focus the new panel after it opens; otherwise it can stay visible without ever
        // becoming key, so losing focus later is never reported and the panel does not close.
        app.focus_window(panel_window());
    }

    fn open_or_focus(&mut self, app: &mut AppControl<'_>, home: bool) {
        let panel = panel_window();
        if self.panel_is_visible(app) {
            if home {
                self.panel.reset_for_reopen();
                self.backend.refresh_themes();
            }
            app.focus_window(panel);
        } else {
            self.open_panel(app, platform::PanelAnchor::TopRight);
        }
    }

    fn toggle_panel_from_tray(&mut self, app: &mut AppControl<'_>) {
        let panel = panel_window();
        if self.panel_is_visible(app) {
            self.last_blur_hide = None;
            app.close_window(panel);
            return;
        }
        // On macOS clicking the status item may first blur (and close) the panel; treat that
        // close as the toggle instead of immediately reopening.
        if let Some(hidden_at) = self.last_blur_hide.take()
            && hidden_at.elapsed() < Duration::from_millis(350)
        {
            return;
        }
        self.open_panel(app, platform::PanelAnchor::Tray);
    }

    /// Sends a system notification for a new request. Returns true when the notification was
    /// accepted by the system; otherwise the caller opens the panel as a fallback.
    fn notify_pending(&mut self, app: &mut AppControl<'_>, request: &PendingRequestView) -> bool {
        if self.notifications.is_none() {
            self.notifications = Some(Notifications::new("落字 Cursor Drop", app.waker()));
        }
        let lang = self.backend.language();
        let title = match lang {
            Lang::Zh => "新设备请求连接",
            Lang::En => "New device wants to connect",
        };
        let body = format!("{} · {}", request.device_name, request.ip);
        let notification = Notification::new(title).body(body);
        let key = format!("pair-{}", request.id);
        match self.notifications.as_ref() {
            Some(Ok(notifications)) => match notifications.send(&key, notification) {
                Ok(()) => true,
                Err(error) => {
                    tracing::info!("system notification unavailable: {error}");
                    false
                }
            },
            Some(Err(error)) => {
                tracing::info!("system notifications unavailable: {error}");
                false
            }
            None => false,
        }
    }

    fn refresh_pending_notifications(&mut self, pending_ids: &[String]) {
        if let Some(Ok(notifications)) = &self.notifications {
            for old in &self.seen_pending {
                if !pending_ids.contains(old) {
                    notifications.remove(&format!("pair-{old}"));
                }
            }
        }
        self.seen_pending = pending_ids.to_vec();
    }

    fn sync_tray_tooltip(&mut self) {
        let lang = self.backend.language();
        if self.tooltip_lang != Some(lang) {
            self.tooltip_lang = Some(lang);
            if let Some(tray) = &self.tray {
                tray.set_tooltip(&self.tooltip());
            }
        }
    }

    fn handle_notices(&mut self, app: &mut AppControl<'_>) -> (bool, bool) {
        let notices = self.backend.take_notices();
        let mut open_home = false;
        let mut focus_home = false;
        for notice in notices {
            match notice {
                Notice::PendingRequest(req) => {
                    if self.notify_pending(app, &req) {
                        // Notification accepted; the user can click it or the tray icon.
                    } else if self.panel_is_visible(app) {
                        focus_home = true;
                    } else {
                        open_home = true;
                    }
                }
            }
        }

        let clicked: Vec<String> = match self.notifications.as_ref() {
            Some(Ok(notifications)) => notifications.clicked(),
            _ => Vec::new(),
        };
        for key in clicked {
            if key.starts_with("pair-") {
                if self.panel_is_visible(app) {
                    focus_home = true;
                } else {
                    open_home = true;
                }
            }
        }
        (open_home, focus_home)
    }
}

impl App for PanelApp {
    fn ui(&mut self, ui: &mut Ui<'_>) {
        if ui.window() != panel_window() {
            return;
        }
        let focused = ui.window_focused();
        let now = Instant::now();
        if focused {
            if !self.panel_focused_last {
                // Re-check permission/secure-input state as soon as the panel regains focus
                // (for example after granting Accessibility in System Settings).
                self.panel_focused_last = true;
                self.backend.refresh_paste_status();
                self.last_paste_refresh = now;
            }
            self.panel_was_focused = true;
        } else {
            self.panel_focused_last = false;
            if self.panel_was_focused {
                // The popover lost focus (click outside / another app): close it and let the
                // process stay in the tray.
                self.panel_was_focused = false;
                self.last_blur_hide = Some(Instant::now());
                ui.close_window();
                return;
            }
        }
        // While the panel is open, poll lightly so a permission change made beside it
        // (or a TCC update) updates the status without requiring a close/reopen.
        if now.duration_since(self.last_paste_refresh) >= Duration::from_millis(750) {
            self.last_paste_refresh = now;
            self.backend.refresh_paste_status();
        }
        panel::panel_ui(ui, &mut self.panel, &self.backend);
        ui.request_repaint_after(Duration::from_millis(750));
    }

    fn update(&mut self, app: &mut AppControl<'_>) {
        if !self.wake_registered {
            self.wake_registered = true;
            let waker = app.waker();
            self.backend.set_wake(Box::new(move || waker.wake()));
            self.instance.wake_with(app.waker());
        }

        if self.instance.activations().next().is_some() {
            self.open_or_focus(app, false);
        }

        if !self.tried_tray {
            self.tried_tray = true;
            match Tray::new(APP_ID, &platform::tray_icon()) {
                Ok(tray) => {
                    tray.wake_with(app.waker());
                    tray.set_tooltip(&self.tooltip());
                    // Deliberately no tray menu: on macOS an NSMenu would swallow left clicks.
                    self.tray = Some(tray);
                }
                Err(error) => {
                    tracing::warn!("tray icon unavailable: {error}");
                    self.open_on_first_run = false;
                    self.open_or_focus(app, true);
                }
            }
        }

        if self.open_on_first_run {
            self.open_on_first_run = false;
            if !self.panel_is_visible(app) {
                self.open_panel(app, platform::PanelAnchor::TopRight);
            }
        }

        self.sync_tray_tooltip();

        let events: Vec<TrayEvent> = self.tray.iter().flat_map(|tray| tray.events()).collect();
        let mut last_tray_toggle = self.last_tray_toggle;
        for event in events {
            if matches!(event, TrayEvent::Clicked) {
                // Windows reports both clicks of a double click as NIN_SELECT; without this
                // debounce the first opens the panel and the second immediately closes it again.
                // Keep the window above the default 500 ms double-click interval.
                let now = Instant::now();
                if last_tray_toggle
                    .is_none_or(|last| now.duration_since(last) >= Duration::from_millis(600))
                {
                    last_tray_toggle = Some(now);
                    self.toggle_panel_from_tray(app);
                }
            }
        }
        self.last_tray_toggle = last_tray_toggle;

        let (open_home, focus_home) = self.handle_notices(app);
        if open_home {
            self.open_panel(app, platform::PanelAnchor::TopRight);
        } else if focus_home {
            self.open_or_focus(app, true);
        }

        let snap = self.backend.snapshot();
        let pending_ids: Vec<String> = snap.pending.iter().map(|p| p.id.clone()).collect();
        self.refresh_pending_notifications(&pending_ids);

        let open_now = app.windows().contains(&panel_window());
        if self.panel_was_open && !open_now {
            self.panel.reset_for_reopen();
            self.panel_was_focused = false;
        }
        self.panel_was_open = open_now;
    }
}

pub fn launch() -> Result<(), Box<dyn std::error::Error>> {
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("cursordrop=info")),
        )
        .with_writer(std::io::stderr)
        .try_init();

    let instance = match SingleInstance::acquire(APP_ID) {
        Ok(Acquired::Held(instance)) => instance,
        Ok(Acquired::Forwarded) => return Ok(()),
        Err(error) => return Err(format!("cannot check the single instance lock: {error}").into()),
    };
    let backend = match Backend::new() {
        Ok(backend) => backend,
        Err(error) => {
            let message = format!("Cursor Drop 未能启动 / failed to start:\n\n{error}");
            platform::show_startup_error(&message);
            return Err(message.into());
        }
    };

    let mut fonts = FontSet::default();
    fonts.cjk_language = Some("zh-CN".into());
    let options = Options::new("落字 Cursor Drop")
        .app_id(APP_ID)
        .icon(platform::app_icon())
        .themes(theme::light(), theme::dark())
        .fonts(fonts);

    cpui::run_in_background(options, PanelApp::new(backend, instance))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn panel_window_helpers_compile() {
        let _ = PANEL_WINDOW_W;
        assert_eq!(panel_window(), Window::named("panel"));
    }
}
