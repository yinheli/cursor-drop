//! UI harness: renders the panel offscreen and exercises core interactions with a fake backend.
//! Set `CURSORDROP_UI_DUMP` to a directory to save screenshots for design review.

use std::cell::RefCell;
use std::path::PathBuf;

use cpui::{App, FontSet, Ui};
use cpui_test::{Harness, Role, Setup};
use cursordrop::core::{
    DeviceView, InterfaceKind, Lang, NetInterface, PasteStatus, PendingRequestView, PortError,
    PortFallback, ServiceError, Snapshot, ThemeView, UpdatePhase,
};
use cursordrop::ui::panel::{PANEL_WINDOW_H, PANEL_WINDOW_W, PanelBackend, PanelState, panel_ui};
use cursordrop::ui::theme;

struct Fake {
    snap: RefCell<Snapshot>,
    actions: RefCell<Vec<String>>,
}

impl Fake {
    fn new(snap: Snapshot) -> Self {
        Self {
            snap: RefCell::new(snap),
            actions: RefCell::new(Vec::new()),
        }
    }
    fn log(&self, which: &str) {
        self.actions.borrow_mut().push(which.to_string());
    }
}

impl PanelBackend for Fake {
    fn snapshot(&self) -> Snapshot {
        self.snap.borrow().clone()
    }
    fn set_port(&self, port: u16) -> Result<(), PortError> {
        self.log(&format!("set_port:{port}"));
        if port == 8788 {
            self.snap.borrow_mut().service_error = Some(ServiceError::PortInUse(port));
            self.snap.borrow_mut().service_running = false;
            return Err(PortError::InUse);
        }
        let mut snap = self.snap.borrow_mut();
        snap.port = port;
        snap.service_running = true;
        snap.service_error = None;
        snap.port_fallback = None;
        Ok(())
    }
    fn refresh_paste_status(&self) -> PasteStatus {
        self.log("refresh_paste");
        self.snap.borrow().paste_status
    }
    fn set_auto_update(&self, on: bool) {
        self.log(&format!("auto_update:{on}"));
        self.snap.borrow_mut().auto_update = on;
    }
    fn check_update(&self) {
        self.log("check_update");
        self.snap.borrow_mut().update = UpdatePhase::Checking;
    }
    fn install_update(&self) {
        self.log("install_update");
        let version = match &self.snap.borrow().update {
            UpdatePhase::Available { version } => Some(version.clone()),
            UpdatePhase::Failed {
                version: Some(version),
                ..
            } => Some(version.clone()),
            _ => None,
        };
        if let Some(version) = version {
            self.snap.borrow_mut().update = UpdatePhase::Downloading {
                version,
                percent: None,
            };
        }
    }
    fn dismiss_update(&self, version: &str) {
        self.log(&format!("dismiss_update:{version}"));
        self.snap.borrow_mut().update = UpdatePhase::Skipped {
            version: version.to_string(),
        };
    }
    fn clear_update_error(&self) {
        self.log("clear_update_error");
        self.snap.borrow_mut().update = UpdatePhase::Idle;
    }
    fn set_remember_devices(&self, remember: bool) {
        self.log(&format!("remember:{remember}"));
        let mut snap = self.snap.borrow_mut();
        snap.remember_devices = remember;
        if !remember {
            snap.devices.clear();
        }
    }
    fn resolve_pending(&self, request_id: &str, allow: bool) {
        self.log(&format!("resolve:{request_id}:{allow}"));
        let mut snap = self.snap.borrow_mut();
        let idx = snap.pending.iter().position(|p| p.id == request_id);
        if let Some(idx) = idx {
            let req = snap.pending.remove(idx);
            if allow && snap.remember_devices {
                snap.devices.push(DeviceView {
                    id: "iphone".into(),
                    name: req.device_name,
                    ip: req.ip,
                    last_seen_ms: 1_766_371_200_000,
                    remembered: true,
                });
            }
        }
    }
    fn remove_device(&self, device_id: &str) {
        self.log(&format!("remove:{device_id}"));
        self.snap.borrow_mut().devices.retain(|d| d.id != device_id);
    }
    fn remove_all_devices(&self) {
        self.log("remove_all");
        self.snap.borrow_mut().devices.clear();
    }
    fn clear_history(&self) -> Result<(), String> {
        self.log("clear_history");
        Ok(())
    }
    fn clear_history_older_than(&self, days: u32) -> Result<(), String> {
        self.log(&format!("clear_history_older_than:{days}"));
        Ok(())
    }

    fn select_interface(&self, id: &str) {
        self.log(&format!("iface:{id}"));
        self.snap.borrow_mut().selected_interface = id.to_string();
    }
    fn select_theme(&self, id: &str) -> Result<(), String> {
        self.log(&format!("theme:{id}"));
        self.snap.borrow_mut().selected_theme = id.to_string();
        Ok(())
    }
    fn refresh_themes(&self) -> Vec<ThemeView> {
        self.snap.borrow().themes.clone()
    }
    fn set_language(&self, lang: Lang) {
        self.log(&format!("lang:{}", lang.code()));
        self.snap.borrow_mut().language = lang;
    }
    fn set_autostart(&self, on: bool) -> Result<(), String> {
        self.log(&format!("autostart:{on}"));
        self.snap.borrow_mut().autostart = on;
        Ok(())
    }
    fn open_custom_theme_dir(&self) -> Result<(), String> {
        self.log("open_theme_dir");
        Ok(())
    }
    fn open_accessibility_settings(&self) -> Result<(), String> {
        self.log("open_accessibility");
        Ok(())
    }
}

struct Preview {
    state: PanelState,
    fake: Fake,
}

impl App for Preview {
    fn ui(&mut self, ui: &mut Ui<'_>) {
        panel_ui(ui, &mut self.state, &self.fake);
    }
}

fn themes() -> Vec<ThemeView> {
    vec![
        ThemeView {
            id: "jian".into(),
            name_zh: "笺".into(),
            name_en: "Slip".into(),
            description_zh: "暖纸朱印".into(),
            description_en: "Warm paper and vermilion seal".into(),
            builtin: true,
            order: 1,
            featured: false,
        },
        ThemeView {
            id: "yehang".into(),
            name_zh: "夜航".into(),
            name_en: "Nightflight".into(),
            description_zh: "暗色链路台".into(),
            description_en: "Dark link console".into(),
            builtin: true,
            order: 2,
            featured: true,
        },
        ThemeView {
            id: "sudi".into(),
            name_zh: "速递".into(),
            name_en: "Courier".into(),
            description_zh: "高饱和投递单".into(),
            description_en: "High-contrast delivery slip".into(),
            builtin: true,
            order: 3,
            featured: false,
        },
        ThemeView {
            id: "liuxian".into(),
            name_zh: "流线".into(),
            name_en: "Streamline".into(),
            description_zh: "海雾绿聊天气泡".into(),
            description_en: "Mist-green chat bubbles".into(),
            builtin: true,
            order: 4,
            featured: false,
        },
        ThemeView {
            id: "luozitai".into(),
            name_zh: "落字台".into(),
            name_en: "Type Deck".into(),
            description_zh: "暖灰机身与读数窗".into(),
            description_en: "Warm gray deck with readout".into(),
            builtin: true,
            order: 5,
            featured: false,
        },
    ]
}

fn fixture(lang: Lang) -> Snapshot {
    Snapshot {
        port: 8787,
        service_running: true,
        service_error: None,
        port_fallback: None,
        interfaces: vec![
            NetInterface {
                id: "wifi".into(),
                name: "Wi-Fi".into(),
                kind: InterfaceKind::Wifi,
                ip: "192.168.31.24".parse().unwrap(),
            },
            NetInterface {
                id: "eth".into(),
                name: "Ethernet".into(),
                kind: InterfaceKind::Wired,
                ip: "10.0.0.12".parse().unwrap(),
            },
            NetInterface {
                id: "hotspot".into(),
                name: "iPhone Hotspot".into(),
                kind: InterfaceKind::Hotspot,
                ip: "172.20.10.3".parse().unwrap(),
            },
        ],
        selected_interface: "wifi".into(),
        pair_token: "K7M2QX9A".into(),
        devices: vec![DeviceView {
            id: "pixel".into(),
            name: "Pixel 9 · Chrome".into(),
            ip: "192.168.31.42".into(),
            last_seen_ms: cursordrop_now_ms() - 180_000,
            remembered: true,
        }],
        pending: vec![PendingRequestView {
            id: "req-1".into(),
            device_name: "iPhone · Safari".into(),
            ip: "192.168.31.57".into(),
            created_at_ms: cursordrop_now_ms(),
        }],
        themes: themes(),
        theme_issues: Vec::new(),
        selected_theme: "yehang".into(),
        custom_theme_dir: PathBuf::from(
            "/Users/test/Library/Application Support/io.github.yinheli.cursordrop/themes",
        ),
        cert_fingerprint: "00:01:02:03:04:05:06:07:08:09:0A:0B:0C:0D:0E:0F:10:11:12:13:14:15:16:17:18:19:1A:1B:1C:1D:1E:1F".into(),
        remember_devices: true,
        auto_update: true,
        update: UpdatePhase::Idle,
        language: lang,
        autostart: true,
        paste_status: PasteStatus {
            accessibility_granted: true,
            secure_input: false,
        },
        version: "0.1.0",
    }
}

fn setup(dark: bool) -> Setup {
    let mut fonts = FontSet::default();
    fonts.cjk_language = Some("zh-CN".into());
    Setup::new()
        .size(PANEL_WINDOW_W, PANEL_WINDOW_H)
        .scale(2.0)
        .theme(if dark { theme::dark() } else { theme::light() })
        .fonts(fonts)
}

fn harness(snap: Snapshot, dark: bool) -> Harness<Preview> {
    Harness::with(
        setup(dark),
        Preview {
            state: PanelState::default(),
            fake: Fake::new(snap),
        },
    )
}

fn dump(harness: &Harness<Preview>, name: &str) {
    let Ok(dir) = std::env::var("CURSORDROP_UI_DUMP") else {
        return;
    };
    let dir = PathBuf::from(dir);
    std::fs::create_dir_all(&dir).unwrap();
    let image = harness.snapshot();
    let mut rgba = Vec::with_capacity(image.pixels.len() * 4);
    for &p in &image.pixels {
        rgba.extend_from_slice(&[(p >> 16) as u8, (p >> 8) as u8, p as u8, 0xff]);
    }
    let bytes = cpui_render::png::encode(image.width, image.height, &rgba);
    std::fs::write(dir.join(format!("{name}.png")), bytes).unwrap();
}

#[test]
fn dump_home_and_settings_states() {
    for dark in [false, true] {
        let mode = if dark { "dark" } else { "light" };
        let snap = fixture(Lang::Zh);
        let mut h = harness(snap.clone(), dark);
        dump(&h, &format!("home-zh-{mode}"));

        h.click(Role::Button, "打开设置");
        dump(&h, &format!("settings-zh-{mode}"));
        h.scroll_at((200.0, 400.0), 0.0, 900.0);
        dump(&h, &format!("settings-zh-bottom-{mode}"));

        let about = h
            .all(Role::Button)
            .into_iter()
            .find(|b| b.name().is_some_and(|n| n.starts_with("落字 Cursor Drop")))
            .expect("about row");
        h.click_at(about.center());
        dump(&h, &format!("about-zh-{mode}"));
        h.key(cpui::Key::Escape);

        h.click(Role::Button, "退出落字");
        dump(&h, &format!("quit-zh-{mode}"));
        h.key(cpui::Key::Escape);

        let mut h = harness(fixture(Lang::En), dark);
        dump(&h, &format!("home-en-{mode}"));
        h.click(Role::Button, "Open settings");
        dump(&h, &format!("settings-en-{mode}"));
        h.scroll_at((200.0, 400.0), 0.0, 900.0);
        dump(&h, &format!("settings-en-bottom-{mode}"));
    }

    let mut snap = fixture(Lang::Zh);
    snap.paste_status.accessibility_granted = false;
    let mut h = harness(snap.clone(), false);
    let unauth_h = cursordrop::ui::panel::desired_window_height(
        cursordrop::ui::panel::View::Home,
        true,
        true,
        0,
        false,
        false,
    );
    h.resize(PANEL_WINDOW_W, unauth_h);
    dump(&h, "home-unauth-light");
    let mut h = harness(snap, false);
    h.click(Role::Button, "打开设置");
    dump(&h, "settings-unauth-light");
}

#[test]
fn pending_allow_and_deny() {
    let mut h = harness(fixture(Lang::Zh), false);
    let out = h.click(Role::Button, "允许");
    assert!(out.close_window, "approving closes the panel");
    assert_eq!(h.app.fake.snapshot().pending.len(), 0);
    assert_eq!(h.app.fake.snapshot().devices.len(), 2);
    assert!(
        h.app
            .fake
            .actions
            .borrow()
            .iter()
            .any(|a| a == "resolve:req-1:true")
    );

    let mut h = harness(fixture(Lang::Zh), false);
    let out = h.click(Role::Button, "拒绝");
    assert!(out.close_window, "denying closes the panel");
    assert_eq!(h.app.fake.snapshot().pending.len(), 0);
    assert_eq!(h.app.fake.snapshot().devices.len(), 1);
    assert!(
        h.app
            .fake
            .actions
            .borrow()
            .iter()
            .any(|a| a == "resolve:req-1:false")
    );
}

#[test]
fn startup_port_fallback_shows_notice() {
    let mut snap = fixture(Lang::Zh);
    snap.pending.clear();
    snap.port = 8788;
    snap.port_fallback = Some(PortFallback {
        from: 8787,
        to: 8788,
    });
    let h = harness(snap, false);
    let labels: Vec<String> = h
        .all(Role::Label)
        .into_iter()
        .filter_map(|e| e.name().map(str::to_string))
        .collect();
    assert!(
        labels
            .iter()
            .any(|l| l == "8787 已被占用，已自动改用 8788。"),
        "{labels:?}"
    );
    assert!(
        !labels
            .iter()
            .any(|l| l.contains("换一个端口再试") || l.contains("服务异常")),
        "fallback is not an error: {labels:?}"
    );
}

#[test]
fn port_apply_success_and_conflict() {
    let mut h = harness(fixture(Lang::Zh), false);
    h.click(Role::TextInput, "监听端口");
    h.shortcut(cpui::Shortcut::command('a'));
    h.type_text("8790");
    h.click(Role::Button, "应用");
    assert_eq!(h.app.fake.snapshot().port, 8790);
    assert!(
        h.app
            .fake
            .actions
            .borrow()
            .iter()
            .any(|a| a == "set_port:8790")
    );

    let mut h = harness(fixture(Lang::Zh), false);
    h.click(Role::TextInput, "监听端口");
    h.shortcut(cpui::Shortcut::command('a'));
    h.type_text("8788");
    h.click(Role::Button, "应用");
    assert_eq!(h.app.fake.snapshot().port, 8787);
    assert!(h.app.fake.snapshot().service_error.is_some());
}

#[test]
fn theme_switch_records_action() {
    let mut h = harness(fixture(Lang::Zh), false);
    h.click(Role::RadioButton, "笺");
    assert_eq!(h.app.fake.snapshot().selected_theme, "jian");
    assert!(
        h.app
            .fake
            .actions
            .borrow()
            .iter()
            .any(|a| a == "theme:jian")
    );
}

#[test]
fn accessibility_smoke() {
    let h = harness(fixture(Lang::Zh), false);
    assert!(h.find(Role::Button, "打开设置").is_some());
    assert!(h.find(Role::RadioButton, "夜航").is_some());
    assert!(h.find(Role::TextInput, "监听端口").is_some());
    assert!(h.find(Role::Button, "复制链接").is_some());
}

fn cursordrop_now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[test]
fn copy_link_and_toast() {
    let mut h = harness(fixture(Lang::Zh), false);
    h.click(Role::Button, "复制链接");
    assert_eq!(
        h.output().clipboard.as_deref(),
        Some("https://192.168.31.24:8787/#pair=K7M2QX9A")
    );
    assert!(h.find(Role::Label, "已复制配对链接").is_some());
    dump(&h, "toast-copied-light");
}

#[test]
fn settings_switches_and_devices() {
    let mut h = harness(fixture(Lang::Zh), false);
    h.click(Role::Button, "打开设置");

    h.click(Role::Switch, "开机自启");
    assert!(!h.app.fake.snapshot().autostart);
    assert!(
        h.app
            .fake
            .actions
            .borrow()
            .iter()
            .any(|a| a == "autostart:false")
    );

    h.click(Role::Switch, "自动检查更新");
    assert!(!h.app.fake.snapshot().auto_update);
    assert!(
        h.app
            .fake
            .actions
            .borrow()
            .iter()
            .any(|a| a == "auto_update:false")
    );

    h.click(Role::Button, "移除 Pixel 9 · Chrome");
    assert!(h.app.fake.snapshot().devices.is_empty());
    assert!(
        h.app
            .fake
            .actions
            .borrow()
            .iter()
            .any(|a| a == "remove:pixel")
    );
    assert_eq!(
        h.focused()
            .and_then(|e| e.name().map(str::to_string))
            .as_deref(),
        Some("返回面板")
    );

    h.click(Role::Button, "返回面板");
    assert_eq!(
        h.focused()
            .and_then(|e| e.name().map(str::to_string))
            .as_deref(),
        Some("打开设置")
    );
    h.click(Role::Button, "打开设置");
    assert_eq!(
        h.focused()
            .and_then(|e| e.name().map(str::to_string))
            .as_deref(),
        Some("返回面板")
    );

    let mut h = harness(fixture(Lang::Zh), false);
    h.click(Role::Button, "打开设置");
    h.click(Role::Switch, "记住已允许的设备");
    assert!(!h.app.fake.snapshot().remember_devices);
    assert!(h.app.fake.snapshot().devices.is_empty());
    assert!(
        h.app
            .fake
            .actions
            .borrow()
            .iter()
            .any(|a| a == "remember:false")
    );

    let mut h = harness(fixture(Lang::Zh), false);
    h.click(Role::Button, "打开设置");
    h.click(Role::Button, "全部移除");
    let confirms: Vec<_> = h
        .all(Role::Button)
        .into_iter()
        .filter(|b| b.name() == Some("全部移除"))
        .collect();
    assert!(!confirms.is_empty());
    let target = confirms
        .iter()
        .position(|b| !b.node.is_disabled())
        .unwrap_or(confirms.len() - 1);
    h.click_at(confirms[target].center());
    assert!(
        h.app.fake.snapshot().devices.is_empty(),
        "remove all after confirm"
    );
    assert!(
        h.app
            .fake
            .actions
            .borrow()
            .iter()
            .any(|a| a == "remove_all")
    );

    let mut h = harness(fixture(Lang::Zh), false);
    h.click(Role::Button, "打开设置");
    h.click(Role::Button, "全部移除");
    assert!(h.find(Role::Button, "取消").is_some());
    h.click(Role::Button, "取消");
    assert_eq!(h.app.fake.snapshot().devices.len(), 1);
    assert_eq!(
        h.focused()
            .and_then(|e| e.name().map(str::to_string))
            .as_deref(),
        Some("全部移除")
    );

    let mut h = harness(fixture(Lang::Zh), false);
    h.click(Role::Button, "打开设置");
    h.scroll_at((200.0, 400.0), 0.0, 900.0);
    h.click(Role::Button, "清理 6 个月前");
    assert!(h.find(Role::Label, "清理 6 个月前的历史？").is_some());
    h.click(Role::Button, "清理");
    assert!(
        h.app
            .fake
            .actions
            .borrow()
            .iter()
            .any(|a| a == "clear_history_older_than:183")
    );
    assert!(h.find(Role::Label, "已清理 6 个月前的历史记录").is_some());

    h.click(Role::Button, "清理 1 年前");
    assert!(h.find(Role::Label, "清理 1 年前的历史？").is_some());
    h.click(Role::Button, "清理");
    assert!(
        h.app
            .fake
            .actions
            .borrow()
            .iter()
            .any(|a| a == "clear_history_older_than:365")
    );
    assert!(h.find(Role::Label, "已清理 1 年前的历史记录").is_some());

    h.click(Role::Button, "全部清除");
    assert!(h.find(Role::Label, "清除全部历史记录？").is_some());
    h.click(Role::Button, "取消");
    assert!(
        !h.app
            .fake
            .actions
            .borrow()
            .iter()
            .any(|a| a == "clear_history")
    );
    assert_eq!(
        h.focused()
            .and_then(|e| e.name().map(str::to_string))
            .as_deref(),
        Some("全部清除")
    );
    h.click(Role::Button, "全部清除");
    h.click(Role::Button, "清除");
    assert!(
        h.app
            .fake
            .actions
            .borrow()
            .iter()
            .any(|a| a == "clear_history")
    );
    assert!(h.find(Role::Label, "历史记录已全部清除").is_some());

    let mut h = harness(fixture(Lang::Zh), false);
    h.click(Role::Button, "打开设置");
    let group = h.get(Role::RadioGroup, "语言");
    let r = group.rect();
    h.click_at((r.x + 105.0, r.y + r.h / 2.0));
    assert_eq!(h.app.fake.snapshot().language, Lang::En);
    assert!(h.app.fake.actions.borrow().iter().any(|a| a == "lang:en"));
    assert!(h.find(Role::Label, "Settings").is_some());
}

#[test]
fn overlays_close_and_quit() {
    let mut h = harness(fixture(Lang::Zh), false);
    h.click(Role::Button, "打开设置");
    h.scroll_at((200.0, 400.0), 0.0, 900.0);
    let about = h
        .all(Role::Button)
        .into_iter()
        .find(|b| b.name().is_some_and(|n| n.starts_with("落字 Cursor Drop")))
        .expect("about row");
    h.click_at(about.center());
    assert!(h.find(Role::Button, "关闭").is_some());
    h.click_at((30.0, 30.0));
    assert!(h.find(Role::Button, "关闭").is_none());
    assert!(h.find(Role::Button, "返回面板").is_some());

    let about = h
        .all(Role::Button)
        .into_iter()
        .find(|b| b.name().is_some_and(|n| n.starts_with("落字 Cursor Drop")))
        .expect("about row");
    h.click_at(about.center());
    h.key(cpui::Key::Escape);
    assert!(h.find(Role::Button, "返回面板").is_some());

    h.click(Role::Button, "退出落字");
    h.click(Role::Button, "退出");
    assert!(h.output().quit);
}

#[test]
fn port_conflict_shows_error() {
    let mut h = harness(fixture(Lang::Zh), false);
    h.click(Role::TextInput, "监听端口");
    h.shortcut(cpui::Shortcut::command('a'));
    h.type_text("8788");
    h.click(Role::Button, "应用");
    let labels: Vec<String> = h
        .all(Role::Label)
        .into_iter()
        .filter_map(|e| e.name().map(str::to_string))
        .collect();
    assert!(
        labels.iter().any(|l| l.contains("8788 已被占用")),
        "{labels:?}"
    );
    let error_h = cursordrop::ui::panel::desired_window_height(
        cursordrop::ui::panel::View::Home,
        true,
        false,
        0,
        true,
        false,
    );
    h.resize(PANEL_WINDOW_W, error_h);
    dump(&h, "home-port-error-light");

    h.click(Role::TextInput, "监听端口");
    h.shortcut(cpui::Shortcut::command('a'));
    h.type_text("8790");
    h.click(Role::Button, "应用");
    assert_eq!(h.app.fake.snapshot().port, 8790);
    let labels: Vec<String> = h
        .all(Role::Label)
        .into_iter()
        .filter_map(|e| e.name().map(str::to_string))
        .collect();
    assert!(
        labels.iter().any(|l| l.contains("已改为端口 8790")),
        "{labels:?}"
    );
}

#[test]
fn home_without_pending_and_custom_theme() {
    let mut snap = fixture(Lang::Zh);
    snap.pending.clear();
    snap.themes.push(ThemeView {
        id: "my-theme".into(),
        name_zh: "我的主题".into(),
        name_en: "My Theme".into(),
        description_zh: "自定义".into(),
        description_en: "Custom".into(),
        builtin: false,
        order: 10,
        featured: false,
    });
    snap.selected_theme = "my-theme".into();
    let mut h = harness(snap, false);
    let expected = cursordrop::ui::panel::desired_window_height(
        cursordrop::ui::panel::View::Home,
        false,
        true,
        1,
        false,
        false,
    );
    h.resize(PANEL_WINDOW_W, expected);
    dump(&h, "home-no-pending-custom-light");
}

#[test]
fn no_lan_interface_shows_warning_placeholder() {
    let mut snap = fixture(Lang::Zh);
    snap.pending.clear();
    snap.interfaces = vec![NetInterface {
        id: "lo0@127.0.0.1".into(),
        name: "lo0".into(),
        kind: InterfaceKind::Other,
        ip: "127.0.0.1".parse().unwrap(),
    }];
    snap.selected_interface = "lo0@127.0.0.1".into();
    let mut h = harness(snap, false);
    let labels: Vec<String> = h
        .all(Role::Label)
        .into_iter()
        .filter_map(|e| e.name().map(str::to_string))
        .collect();
    assert!(labels.iter().any(|l| l == "未连接到局域网"), "{labels:?}");
    assert!(
        labels
            .iter()
            .any(|l| l.contains("请先让电脑连接 Wi‑Fi 或有线网络"))
    );
    assert!(h.find(Role::Image, "无局域网").is_some());
    h.click(Role::Button, "复制链接");
    assert!(h.output().clipboard.is_none());
    dump(&h, "home-no-lan-light");
}

#[test]
fn editing_port_clears_old_error_until_apply() {
    let mut h = harness(fixture(Lang::Zh), false);
    h.click(Role::TextInput, "监听端口");
    h.shortcut(cpui::Shortcut::command('a'));
    h.type_text("8788");
    h.click(Role::Button, "应用");
    assert!(h.app.fake.snapshot().service_error.is_some());
    h.click(Role::TextInput, "监听端口");
    h.shortcut(cpui::Shortcut::command('a'));
    h.type_text("8791");
    let labels: Vec<String> = h
        .all(Role::Label)
        .into_iter()
        .filter_map(|e| e.name().map(str::to_string))
        .collect();
    assert!(
        !labels.iter().any(|l| l.contains("8788 已被占用")),
        "{labels:?}"
    );
    h.click(Role::Button, "应用");
    assert_eq!(h.app.fake.snapshot().port, 8791);
}

#[test]
fn wrapped_english_hint_stays_inside_home_height() {
    let mut snap = fixture(Lang::En);
    snap.pending.clear();
    let mut h = harness(snap, false);
    h.click(Role::TextInput, "Port");
    h.shortcut(cpui::Shortcut::command('a'));
    h.type_text("8790");
    h.click(Role::Button, "Apply");
    assert_eq!(h.app.fake.snapshot().port, 8790);
    let labels: Vec<String> = h
        .all(Role::Label)
        .into_iter()
        .filter_map(|e| e.name().map(str::to_string))
        .collect();
    assert!(
        labels
            .iter()
            .any(|l| l.contains("Port changed to 8790. QR and address updated")),
        "{labels:?}"
    );
    let h_needed = cursordrop::ui::panel::desired_window_height(
        cursordrop::ui::panel::View::Home,
        false,
        false,
        0,
        true,
        false,
    );
    assert!(h_needed >= 603.0 + 40.0);
    h.resize(PANEL_WINDOW_W, h_needed);
    let custom = h.get(Role::Label, "Custom themes");
    let c = custom.center();
    assert!(
        c.1 < h_needed,
        "Custom themes label at {:?} inside {h_needed}",
        c
    );
    dump(&h, "home-en-port-switched-light");
}

#[test]
fn multiple_pending_requests_show_count() {
    let mut snap = fixture(Lang::Zh);
    let mut second = snap.pending[0].clone();
    second.id = "req-2".into();
    second.device_name = "Pixel 9 · Chrome".into();
    second.ip = "192.168.31.42".into();
    snap.pending.push(second);
    let h = harness(snap, false);
    let labels: Vec<String> = h
        .all(Role::Label)
        .into_iter()
        .filter_map(|e| e.name().map(str::to_string))
        .collect();
    assert!(labels.iter().any(|l| l.starts_with("+1 · ")), "{labels:?}");
    assert!(labels.iter().any(|l| l == "iPhone · Safari"));
}

#[test]
fn invalid_custom_theme_issue_is_shown() {
    let mut snap = fixture(Lang::Zh);
    snap.pending.clear();
    snap.theme_issues = vec![cursordrop::core::ThemeIssueView {
        id: "broken-theme".into(),
        reason: "missing manifest.json".into(),
    }];
    let h = harness(snap, false);
    let labels: Vec<String> = h
        .all(Role::Label)
        .into_iter()
        .filter_map(|e| e.name().map(str::to_string))
        .collect();
    assert!(labels.iter().any(|l| l == "1 个未加载"), "{labels:?}");
}

#[test]
fn update_banner_update_and_ignore() {
    let mut snap = fixture(Lang::Zh);
    snap.pending.clear();
    snap.update = UpdatePhase::Available {
        version: "0.2.0".into(),
    };
    let mut h = harness(snap.clone(), false);
    let banner_h = cursordrop::ui::panel::desired_window_height(
        cursordrop::ui::panel::View::Home,
        false,
        true,
        0,
        false,
        true,
    );
    h.resize(PANEL_WINDOW_W, banner_h);
    dump(&h, "home-update-available-light");
    let labels: Vec<String> = h
        .all(Role::Label)
        .into_iter()
        .filter_map(|e| e.name().map(str::to_string))
        .collect();
    assert!(labels.iter().any(|l| l == "发现新版本 0.2.0"), "{labels:?}");
    assert!(labels.iter().any(|l| l == "当前版本 0.1.0"), "{labels:?}");
    h.click(Role::Button, "更新");
    assert!(
        h.app
            .fake
            .actions
            .borrow()
            .iter()
            .any(|a| a == "install_update")
    );
    assert!(matches!(
        h.app.fake.snapshot().update,
        UpdatePhase::Downloading { .. }
    ));

    let mut h = harness(snap, false);
    h.click(Role::Button, "忽略此版本");
    assert!(
        h.app
            .fake
            .actions
            .borrow()
            .iter()
            .any(|a| a == "dismiss_update:0.2.0")
    );
    assert_eq!(
        h.app.fake.snapshot().update,
        UpdatePhase::Skipped {
            version: "0.2.0".into()
        }
    );

    let mut snap = fixture(Lang::En);
    snap.pending.clear();
    snap.update = UpdatePhase::Available {
        version: "0.2.0".into(),
    };
    let h = harness(snap, false);
    let labels: Vec<String> = h
        .all(Role::Label)
        .into_iter()
        .filter_map(|e| e.name().map(str::to_string))
        .collect();
    assert!(
        labels.iter().any(|l| l == "Version 0.2.0 available"),
        "{labels:?}"
    );
    assert!(
        labels.iter().any(|l| l == "Current version 0.1.0"),
        "{labels:?}"
    );
    assert!(h.find(Role::Button, "Update").is_some());
    assert!(h.find(Role::Button, "Skip this version").is_some());
}

#[test]
fn update_progress_and_failure_states() {
    let mut snap = fixture(Lang::Zh);
    snap.pending.clear();
    snap.update = UpdatePhase::Downloading {
        version: "0.2.0".into(),
        percent: Some(43),
    };
    let h = harness(snap, false);
    let labels: Vec<String> = h
        .all(Role::Label)
        .into_iter()
        .filter_map(|e| e.name().map(str::to_string))
        .collect();
    assert!(
        labels.iter().any(|l| l == "正在下载 0.2.0 · 43%"),
        "{labels:?}"
    );

    let mut snap = fixture(Lang::Zh);
    snap.pending.clear();
    snap.update = UpdatePhase::Failed {
        version: Some("0.2.0".into()),
        message: "checksum mismatch".into(),
    };
    let mut h = harness(snap, false);
    let labels: Vec<String> = h
        .all(Role::Label)
        .into_iter()
        .filter_map(|e| e.name().map(str::to_string))
        .collect();
    assert!(labels.iter().any(|l| l == "更新失败"), "{labels:?}");
    assert!(
        labels.iter().any(|l| l == "checksum mismatch"),
        "{labels:?}"
    );
    h.click(Role::Button, "重试");
    assert!(
        h.app
            .fake
            .actions
            .borrow()
            .iter()
            .any(|a| a == "install_update")
    );

    // A background check failure only shows in settings, never as a home banner.
    let mut snap = fixture(Lang::Zh);
    snap.pending.clear();
    snap.update = UpdatePhase::Failed {
        version: None,
        message: "network unavailable".into(),
    };
    let mut h = harness(snap, false);
    assert!(h.find(Role::Label, "更新失败").is_none());
    h.click(Role::Button, "打开设置");
    let labels: Vec<String> = h
        .all(Role::Label)
        .into_iter()
        .filter_map(|e| e.name().map(str::to_string))
        .collect();
    assert!(
        labels
            .iter()
            .any(|l| l.contains("检查更新失败：network unavailable")),
        "{labels:?}"
    );
}

#[test]
fn settings_manual_update_check_and_banner_height() {
    let mut h = harness(fixture(Lang::Zh), false);
    h.click(Role::Button, "打开设置");
    let labels: Vec<String> = h
        .all(Role::Label)
        .into_iter()
        .filter_map(|e| e.name().map(str::to_string))
        .collect();
    assert!(labels.iter().any(|l| l == "尚未检查更新"), "{labels:?}");
    h.click(Role::Button, "检查更新");
    assert!(
        h.app
            .fake
            .actions
            .borrow()
            .iter()
            .any(|a| a == "check_update")
    );
    assert_eq!(h.app.fake.snapshot().update, UpdatePhase::Checking);

    let without = cursordrop::ui::panel::desired_window_height(
        cursordrop::ui::panel::View::Home,
        false,
        false,
        0,
        false,
        false,
    );
    let with = cursordrop::ui::panel::desired_window_height(
        cursordrop::ui::panel::View::Home,
        false,
        false,
        0,
        false,
        true,
    );
    assert_eq!(with - without, 51.0);
}
