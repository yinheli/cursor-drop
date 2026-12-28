use std::time::{SystemTime, UNIX_EPOCH};

use crate::core::{InterfaceKind, Lang, ServiceError};

pub struct Strings {
    pub app_name: &'static str,
    pub app_alt: &'static str,
    pub app_full: &'static str,
    pub open_settings: &'static str,
    pub settings: &'static str,
    pub back: &'static str,
    pub service_ok: &'static str,

    pub pending_title: &'static str,
    pub allow: &'static str,
    pub deny: &'static str,
    pub just_now: &'static str,

    pub scan_title: &'static str,
    pub scan_desc: &'static str,
    pub copy_link: &'static str,
    pub copy_pair_link: &'static str,
    pub copied: &'static str,
    pub qr_address: &'static str,
    pub port_label: &'static str,
    pub apply: &'static str,
    pub phone_theme: &'static str,
    pub open_custom_theme_folder: &'static str,
    pub built_in_themes: &'static str,
    pub custom_themes: &'static str,

    pub iface_wifi: &'static str,
    pub iface_wired: &'static str,
    pub iface_hotspot: &'static str,

    pub general: &'static str,
    pub language: &'static str,
    pub language_desc: &'static str,
    pub launch_at_login: &'static str,
    pub launch_desc: &'static str,
    pub remember_devices: &'static str,
    pub remember_desc: &'static str,
    pub auto_update: &'static str,
    pub auto_update_desc: &'static str,
    pub update_status: &'static str,
    pub update_button: &'static str,
    pub update_check_button: &'static str,
    pub update_retry: &'static str,
    pub update_ignore: &'static str,
    pub update_not_checked: &'static str,
    pub update_checking: &'static str,
    pub update_failed_title: &'static str,

    pub permissions_title: &'static str,
    pub accessibility: &'static str,
    pub accessibility_desc: &'static str,
    pub granted: &'static str,
    pub not_granted: &'static str,
    pub check_again: &'static str,
    pub open_system_settings: &'static str,

    pub approved_devices: &'static str,
    pub remove_all: &'static str,
    pub remove: &'static str,
    pub no_devices: &'static str,
    pub devices_hint: &'static str,

    pub themes_group: &'static str,
    pub open_folder: &'static str,
    pub themes_hint: &'static str,

    pub about: &'static str,
    pub quit_app: &'static str,
    pub quit_app_desc: &'static str,
    pub auth_warn_text: &'static str,
    pub grant: &'static str,

    pub quit_title: &'static str,
    pub quit_desc: &'static str,
    pub cancel: &'static str,
    pub quit: &'static str,
    pub about_blurb: &'static str,
    pub license: &'static str,
    pub source_code: &'static str,
    pub cert_fingerprint: &'static str,
    pub close: &'static str,

    pub autostart_on: &'static str,
    pub autostart_off: &'static str,
    pub remember_on: &'static str,
    pub remember_off: &'static str,
    pub auto_update_on: &'static str,
    pub auto_update_off: &'static str,
    pub denied_toast: &'static str,
    pub removed_all: &'static str,
    pub folder_toast: &'static str,
    pub settings_toast: &'static str,
    pub perm_ok_toast: &'static str,
    pub custom_note_empty: &'static str,
    pub no_lan_title: &'static str,
    pub no_lan_desc: &'static str,
    pub no_lan_short: &'static str,
    pub service_not_running: &'static str,
    pub accessibility_not_required: &'static str,
    pub history_group: &'static str,
    pub clear_history: &'static str,
    pub clear_history_desc: &'static str,
    pub clear_history_button: &'static str,
    pub clear_older_6_months: &'static str,
    pub clear_older_1_year: &'static str,
    pub clear_history_confirm: &'static str,
    pub clear_older_confirm: &'static str,
    pub clear_history_title: &'static str,
    pub clear_history_desc_confirm: &'static str,
    pub clear_older_6_months_title: &'static str,
    pub clear_older_6_months_desc_confirm: &'static str,
    pub clear_older_1_year_title: &'static str,
    pub clear_older_1_year_desc_confirm: &'static str,
    pub history_cleared_toast: &'static str,
    pub history_cleared_older_6_months_toast: &'static str,
    pub history_cleared_older_1_year_toast: &'static str,
    pub remove_all_title: &'static str,
    pub remove_all_desc_confirm: &'static str,
    pub remove_all_confirm: &'static str,
}

static ZH: Strings = Strings {
    app_name: "落字",
    app_alt: "Cursor Drop",
    app_full: "落字 Cursor Drop",
    open_settings: "打开设置",
    settings: "设置",
    back: "返回面板",
    service_ok: "服务运行中",

    pending_title: "新设备请求连接",
    allow: "允许",
    deny: "拒绝",
    just_now: "现在",

    scan_title: "手机扫码打开",
    scan_desc: "手机和电脑在同一局域网时，用手机相机扫码。扫码后要在这台电脑上确认，允许后才能发送文字。",
    copy_link: "复制链接",
    copy_pair_link: "复制配对链接",
    copied: "已复制配对链接",
    qr_address: "二维码地址",
    port_label: "监听端口",
    apply: "应用",
    phone_theme: "手机端主题",
    open_custom_theme_folder: "打开自定义主题文件夹",
    built_in_themes: "内置主题",
    custom_themes: "自定义主题",

    iface_wifi: "Wi-Fi",
    iface_wired: "有线",
    iface_hotspot: "热点",

    general: "常规",
    language: "语言",
    language_desc: "界面与通知的显示语言",
    launch_at_login: "开机自启",
    launch_desc: "登录后在菜单栏里静默启动",
    remember_devices: "记住已允许的设备",
    remember_desc: "关闭后，每次连接都要重新确认",
    auto_update: "自动检查更新",
    auto_update_desc: "有新版本时在面板提示，点击后才会下载安装（默认开启）",
    update_status: "更新状态",
    update_button: "更新",
    update_check_button: "检查更新",
    update_retry: "重试",
    update_ignore: "忽略此版本",
    update_not_checked: "尚未检查更新",
    update_checking: "正在检查更新…",
    update_failed_title: "更新失败",

    permissions_title: "权限与状态",
    accessibility: "辅助功能权限",
    accessibility_desc: "用于落字、窗口切换与焦点控制",
    granted: "已授权",
    not_granted: "未授权",
    check_again: "重新检查",
    open_system_settings: "打开系统设置",

    approved_devices: "已授权设备",
    remove_all: "全部移除",
    remove: "移除",
    no_devices: "还没有已授权的设备。新设备首次连接要在这里确认。",
    devices_hint: "任何新设备首次连接都要先在这台电脑上确认；移除后需要重新授权。",

    themes_group: "主题",
    open_folder: "打开文件夹",
    themes_hint: "自定义主题放进文件夹后会自动出现。",

    about: "关于",
    quit_app: "退出落字",
    quit_app_desc: "停止本地服务；手机将断开连接",
    auth_warn_text: "辅助功能未授权，落字会失败",
    grant: "去授权",

    quit_title: "退出落字？",
    quit_desc: "退出后手机会断开连接，需要重新打开应用才能继续发送文字。",
    cancel: "取消",
    quit: "退出",
    about_blurb: "把手机当成电脑的随身输入板：手机浏览器发送，文字落到当前光标。",
    license: "许可",
    source_code: "源码",
    cert_fingerprint: "本地 HTTPS 证书指纹（SHA-256）",
    close: "关闭",

    autostart_on: "开机自启已开启",
    autostart_off: "开机自启已关闭",
    remember_on: "已记住允许过的设备",
    remember_off: "已关闭记住：每次连接都要确认",
    auto_update_on: "自动检查更新已开启",
    auto_update_off: "自动检查更新已关闭",
    denied_toast: "已拒绝 · 手机端会显示未获授权",
    removed_all: "已移除全部已授权设备",
    folder_toast: "已打开自定义主题文件夹",
    settings_toast: "已打开系统设置",
    perm_ok_toast: "辅助功能权限正常",
    custom_note_empty: "暂无 · 放进文件夹后自动出现",
    no_lan_title: "未连接到局域网",
    no_lan_desc: "请先让电脑连接 Wi‑Fi 或有线网络；手机暂时无法访问这台电脑。",
    no_lan_short: "无局域网",
    service_not_running: "服务未运行",
    accessibility_not_required: "无需授权",
    history_group: "历史记录",
    clear_history: "历史记录",
    clear_history_desc: "历史永久保存在本机 SQLite（history.db）中；可清理旧记录或全部清除。",
    clear_history_button: "全部清除",
    clear_older_6_months: "清理 6 个月前",
    clear_older_1_year: "清理 1 年前",
    clear_history_confirm: "清除",
    clear_older_confirm: "清理",
    clear_history_title: "清除全部历史记录？",
    clear_history_desc_confirm: "本机保存的全部消息记录会被永久删除，无法恢复。",
    clear_older_6_months_title: "清理 6 个月前的历史？",
    clear_older_6_months_desc_confirm: "将删除 6 个月前（183 天前）保存的消息记录，无法恢复。",
    clear_older_1_year_title: "清理 1 年前的历史？",
    clear_older_1_year_desc_confirm: "将删除 1 年前（365 天前）保存的消息记录，无法恢复。",
    history_cleared_toast: "历史记录已全部清除",
    history_cleared_older_6_months_toast: "已清理 6 个月前的历史记录",
    history_cleared_older_1_year_toast: "已清理 1 年前的历史记录",
    remove_all_title: "全部移除已授权设备？",
    remove_all_desc_confirm: "所有已记住的设备都会立即断开，下次连接需要在电脑上重新确认。",
    remove_all_confirm: "全部移除",
};

static EN: Strings = Strings {
    app_name: "Cursor Drop",
    app_alt: "",
    app_full: "Cursor Drop",
    open_settings: "Open settings",
    settings: "Settings",
    back: "Back to panel",
    service_ok: "Service running",

    pending_title: "New device wants to connect",
    allow: "Allow",
    deny: "Deny",
    just_now: "Now",

    scan_title: "Scan with your phone",
    scan_desc: "Scan with your phone on the same local network. Approve it on this computer before it can send text.",
    copy_link: "Copy link",
    copy_pair_link: "Copy pairing link",
    copied: "Pairing link copied",
    qr_address: "QR address",
    port_label: "Port",
    apply: "Apply",
    phone_theme: "Phone theme",
    open_custom_theme_folder: "Open custom theme folder",
    built_in_themes: "Built-in themes",
    custom_themes: "Custom themes",

    iface_wifi: "Wi-Fi",
    iface_wired: "Ethernet",
    iface_hotspot: "Hotspot",

    general: "General",
    language: "Language",
    language_desc: "Applies to the panel, alerts and dialogs",
    launch_at_login: "Launch at login",
    launch_desc: "Start quietly in the background after you log in",
    remember_devices: "Remember approved devices",
    remember_desc: "When off, every connection needs approval",
    auto_update: "Check for updates automatically",
    auto_update_desc: "Show a panel prompt when a newer version exists; install only after you click (on by default)",
    update_status: "Update status",
    update_button: "Update",
    update_check_button: "Check for updates",
    update_retry: "Retry",
    update_ignore: "Skip this version",
    update_not_checked: "Not checked yet",
    update_checking: "Checking for updates…",
    update_failed_title: "Update failed",

    permissions_title: "Permissions & status",
    accessibility: "Accessibility access",
    accessibility_desc: "Used for dropping text, switching windows, and focus control",
    granted: "Granted",
    not_granted: "Not granted",
    check_again: "Check again",
    open_system_settings: "Open System Settings",

    approved_devices: "Approved devices",
    remove_all: "Remove all",
    remove: "Remove",
    no_devices: "No approved devices yet. New devices must be confirmed here before they can connect.",
    devices_hint: "Every new device must be confirmed on this computer before its first connection. Removed devices must be approved again.",

    themes_group: "Themes",
    open_folder: "Open folder",
    themes_hint: "Custom themes appear automatically once placed in their folder.",

    about: "About",
    quit_app: "Quit Cursor Drop",
    quit_app_desc: "Stops the local server and disconnects your phone",
    auth_warn_text: "Accessibility not granted — sending will fail",
    grant: "Grant",

    quit_title: "Quit Cursor Drop?",
    quit_desc: "Your phone will be disconnected. Reopen the app to start sending text again.",
    cancel: "Cancel",
    quit: "Quit",
    about_blurb: "Use your phone as a portable input pad for your computer: send text from the phone browser and it lands at the cursor.",
    license: "License",
    source_code: "Source",
    cert_fingerprint: "Local HTTPS certificate fingerprint (SHA-256)",
    close: "Close",

    autostart_on: "Launch at login on",
    autostart_off: "Launch at login off",
    remember_on: "Approved devices will be remembered",
    remember_off: "Not remembered — confirm every connection",
    auto_update_on: "Automatic update checks on",
    auto_update_off: "Automatic update checks off",
    denied_toast: "Connection request denied",
    removed_all: "All approved devices removed",
    folder_toast: "Opened the custom theme folder",
    settings_toast: "Opened System Settings",
    perm_ok_toast: "Accessibility access is working",
    custom_note_empty: "None yet · add via folder",
    no_lan_title: "Not connected to a LAN",
    no_lan_desc: "Connect this computer to Wi‑Fi or Ethernet first; your phone cannot reach it yet.",
    no_lan_short: "No LAN",
    service_not_running: "Service not running",
    accessibility_not_required: "Not required",
    history_group: "History",
    clear_history: "History",
    clear_history_desc: "Messages are kept permanently in SQLite (history.db) on this computer; clear old messages or everything when you want.",
    clear_history_button: "Clear all",
    clear_older_6_months: "Over 6 months",
    clear_older_1_year: "Over 1 year",
    clear_history_confirm: "Clear",
    clear_older_confirm: "Clean",
    clear_history_title: "Clear all history?",
    clear_history_desc_confirm: "All message history saved on this computer will be permanently deleted.",
    clear_older_6_months_title: "Delete history older than 6 months?",
    clear_older_6_months_desc_confirm: "Messages saved more than 6 months (183 days) ago will be permanently deleted.",
    clear_older_1_year_title: "Delete history older than 1 year?",
    clear_older_1_year_desc_confirm: "Messages saved more than 1 year (365 days) ago will be permanently deleted.",
    history_cleared_toast: "All history cleared",
    history_cleared_older_6_months_toast: "History older than 6 months cleared",
    history_cleared_older_1_year_toast: "History older than 1 year cleared",
    remove_all_title: "Remove all approved devices?",
    remove_all_desc_confirm: "All remembered devices will be disconnected and must be confirmed again next time.",
    remove_all_confirm: "Remove all",
};

pub fn s(lang: Lang) -> &'static Strings {
    match lang {
        Lang::Zh => &ZH,
        Lang::En => &EN,
    }
}

pub fn version_line(lang: Lang, version: &str) -> String {
    match lang {
        Lang::Zh => format!("版本 {version} · 预览版"),
        Lang::En => format!("Version {version} · Preview"),
    }
}

pub fn update_available(lang: Lang, version: &str) -> String {
    match lang {
        Lang::Zh => format!("发现新版本 {version}"),
        Lang::En => format!("Version {version} available"),
    }
}

pub fn update_current(lang: Lang, version: &str) -> String {
    match lang {
        Lang::Zh => format!("当前版本 {version}"),
        Lang::En => format!("Current version {version}"),
    }
}

pub fn update_up_to_date(lang: Lang, version: &str) -> String {
    match lang {
        Lang::Zh => format!("已是最新版本 {version}"),
        Lang::En => format!("Up to date · version {version}"),
    }
}

pub fn update_skipped(lang: Lang, version: &str) -> String {
    match lang {
        Lang::Zh => format!("已忽略版本 {version}"),
        Lang::En => format!("Version {version} skipped"),
    }
}

pub fn update_progress(lang: Lang, version: &str, percent: Option<u8>) -> String {
    match (lang, percent) {
        (Lang::Zh, Some(value)) => format!("正在下载 {version} · {value}%"),
        (Lang::Zh, None) => format!("正在下载 {version}…"),
        (Lang::En, Some(value)) => format!("Downloading {version} · {value}%"),
        (Lang::En, None) => format!("Downloading {version}…"),
    }
}

pub fn update_verifying(lang: Lang, version: &str) -> String {
    match lang {
        Lang::Zh => format!("正在校验 {version}…"),
        Lang::En => format!("Verifying {version}…"),
    }
}

pub fn update_installing(lang: Lang, version: &str) -> String {
    match lang {
        Lang::Zh => format!("正在安装 {version} 并重启…"),
        Lang::En => format!("Installing {version} and restarting…"),
    }
}

pub fn update_failed(lang: Lang, detail: &str) -> String {
    match lang {
        Lang::Zh => format!("更新失败：{detail}"),
        Lang::En => format!("Update failed: {detail}"),
    }
}

pub fn update_check_failed(lang: Lang, detail: &str) -> String {
    match lang {
        Lang::Zh => format!("检查更新失败：{detail}"),
        Lang::En => format!("Update check failed: {detail}"),
    }
}

pub fn built_in_note(lang: Lang, count: usize) -> String {
    match lang {
        Lang::Zh => format!("已编译进应用 · {count} 套"),
        Lang::En => format!("Compiled in · {count}"),
    }
}

pub fn custom_issues_note(lang: Lang, count: usize) -> String {
    match lang {
        Lang::Zh => format!("{count} 个未加载"),
        Lang::En => format!("{count} failed to load"),
    }
}

pub fn custom_note(lang: Lang, count: usize) -> String {
    if count == 0 {
        return s(lang).custom_note_empty.to_string();
    }
    match lang {
        Lang::Zh => format!("已加载 {count} 套"),
        Lang::En => format!("{count} loaded"),
    }
}

pub fn iface_label(lang: Lang, kind: InterfaceKind, name: &str, ip: &str) -> String {
    let st = s(lang);
    let kind_name = match kind {
        InterfaceKind::Wifi => st.iface_wifi,
        InterfaceKind::Wired => st.iface_wired,
        InterfaceKind::Hotspot => st.iface_hotspot,
        InterfaceKind::Other => name,
    };
    format!("{kind_name} · {ip}")
}

pub fn iface_kind_label(lang: Lang, kind: InterfaceKind, fallback: &str) -> &str {
    let st = s(lang);
    match kind {
        InterfaceKind::Wifi => st.iface_wifi,
        InterfaceKind::Wired => st.iface_wired,
        InterfaceKind::Hotspot => st.iface_hotspot,
        InterfaceKind::Other => fallback,
    }
}

pub fn qr_aria(lang: Lang, addr: &str) -> String {
    match lang {
        Lang::Zh => format!("配对二维码，手机扫码打开 {addr}"),
        Lang::En => format!("Pairing QR code — scan with your phone to open {addr}"),
    }
}

pub fn iface_switched(lang: Lang, kind_name: &str, ip: &str) -> String {
    match lang {
        Lang::Zh => format!("二维码地址已切到「{kind_name}」· {ip}（二维码已更新）"),
        Lang::En => format!("QR address set to {kind_name} · {ip} (QR code updated)"),
    }
}

pub fn allowed_toast(lang: Lang, name: &str, remembered: bool) -> String {
    match (lang, remembered) {
        (Lang::Zh, true) => format!("已允许「{name}」连接"),
        (Lang::Zh, false) => format!("已允许「{name}」本次连接（未记住）"),
        (Lang::En, true) => format!("Allowed “{name}” to connect"),
        (Lang::En, false) => format!("Allowed “{name}” for this connection (not remembered)"),
    }
}

pub fn removed_device_toast(lang: Lang, name: &str) -> String {
    match lang {
        Lang::Zh => format!("已移除「{name}」，下次连接需重新确认"),
        Lang::En => format!("Removed “{name}”. It will need approval again."),
    }
}

pub fn remove_device_aria(lang: Lang, name: &str) -> String {
    match lang {
        Lang::Zh => format!("移除 {name}"),
        Lang::En => format!("Remove {name}"),
    }
}

pub fn port_invalid(lang: Lang) -> &'static str {
    match lang {
        Lang::Zh => "请输入 1024–65535 之间的端口号。",
        Lang::En => "Enter a port number between 1024 and 65535.",
    }
}

pub fn port_range(lang: Lang) -> &'static str {
    match lang {
        Lang::Zh => "端口需在 1024–65535 之间。",
        Lang::En => "Port must be between 1024 and 65535.",
    }
}

pub fn port_same(lang: Lang) -> &'static str {
    match lang {
        Lang::Zh => "已经是当前端口。",
        Lang::En => "Already the current port.",
    }
}

pub fn port_switched(lang: Lang, port: u16) -> String {
    match lang {
        Lang::Zh => format!("已改为端口 {port}；二维码和地址已更新，手机需重新扫码确认。"),
        Lang::En => format!(
            "Port changed to {port}. QR and address updated; scan again to pair your phone."
        ),
    }
}

pub fn port_occupied_still_running(lang: Lang, port: u16, current: u16) -> String {
    match lang {
        Lang::Zh => format!("{port} 已被占用，服务仍在 {current} 上运行；请换一个端口再试。"),
        Lang::En => format!("Port {port} is in use. Still serving on {current}; try another port."),
    }
}

pub fn port_switch_failed(lang: Lang, detail: &str) -> String {
    match lang {
        Lang::Zh => format!("切换端口失败：{detail}"),
        Lang::En => format!("Could not change port: {detail}"),
    }
}

pub fn theme_switch_failed(lang: Lang, detail: &str) -> String {
    match lang {
        Lang::Zh => format!("切换主题失败：{detail}"),
        Lang::En => format!("Could not switch theme: {detail}"),
    }
}

pub fn port_recovered(lang: Lang, port: u16) -> String {
    match lang {
        Lang::Zh => format!("端口 {port} 已开始正常监听。"),
        Lang::En => format!("Port {port} is listening again."),
    }
}

pub fn port_occupied(lang: Lang, port: u16) -> String {
    match lang {
        Lang::Zh => format!("{port} 已被占用，换一个端口再试。"),
        Lang::En => format!("Port {port} is already in use. Try another port."),
    }
}

pub fn port_fallback(lang: Lang, from: u16, to: u16) -> String {
    match lang {
        Lang::Zh => format!("{from} 已被占用，已自动改用 {to}。"),
        Lang::En => format!("Port {from} was busy; switched to {to} automatically."),
    }
}

pub fn port_permission_denied(lang: Lang, port: u16) -> String {
    match lang {
        Lang::Zh => format!("没有权限监听端口 {port}，换一个端口再试。"),
        Lang::En => format!("Not allowed to listen on port {port}. Try another port."),
    }
}

pub fn service_error(lang: Lang, error: &ServiceError) -> String {
    match error {
        ServiceError::PortInUse(port) => port_occupied(lang, *port),
        ServiceError::PermissionDenied(port) => port_permission_denied(lang, *port),
        ServiceError::Other(message) => match lang {
            Lang::Zh => format!("服务异常：{message}"),
            Lang::En => format!("Service error: {message}"),
        },
    }
}

pub fn service_error_title(lang: Lang, error: &ServiceError) -> String {
    match lang {
        Lang::Zh => format!("服务异常：{}", service_error(lang, error)),
        Lang::En => format!("Service error: {}", service_error(lang, error)),
    }
}

pub fn history_clear_failed(lang: Lang, detail: &str) -> String {
    match lang {
        Lang::Zh => format!("清理历史记录失败：{detail}"),
        Lang::En => format!("Could not clear history: {detail}"),
    }
}

pub fn folder_failed(lang: Lang, detail: &str) -> String {
    match lang {
        Lang::Zh => format!("打开文件夹失败：{detail}"),
        Lang::En => format!("Could not open the folder: {detail}"),
    }
}

pub fn settings_failed(lang: Lang, detail: &str) -> String {
    match lang {
        Lang::Zh => format!("打开系统设置失败：{detail}"),
        Lang::En => format!("Could not open System Settings: {detail}"),
    }
}

pub fn perm_missing_toast(lang: Lang) -> &'static str {
    match lang {
        Lang::Zh => "辅助功能仍未授权",
        Lang::En => "Accessibility access is still off",
    }
}

pub fn autostart_failed(lang: Lang, detail: &str) -> String {
    match lang {
        Lang::Zh => format!("设置开机自启失败：{detail}"),
        Lang::En => format!("Could not change launch at login: {detail}"),
    }
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn session_only(lang: Lang) -> &'static str {
    match lang {
        Lang::Zh => "本次会话",
        Lang::En => "this session",
    }
}

pub fn relative_seen(lang: Lang, last_seen_ms: u64) -> String {
    let now = now_ms();
    let secs = now.saturating_sub(last_seen_ms) / 1000;
    match lang {
        Lang::Zh => {
            if secs < 60 {
                "刚刚连接".into()
            } else if secs < 3600 {
                format!("上次连接：{} 分钟前", secs / 60)
            } else if secs < 24 * 3600 {
                format!("上次连接：{} 小时前", secs / 3600)
            } else if secs < 48 * 3600 {
                "上次连接：昨天".into()
            } else {
                format!("上次连接：{} 天前", secs / 86400)
            }
        }
        Lang::En => {
            if secs < 60 {
                "Connected just now".into()
            } else if secs < 3600 {
                format!("Last seen: {} min ago", secs / 60)
            } else if secs < 24 * 3600 {
                format!("Last seen: {} h ago", secs / 3600)
            } else if secs < 48 * 3600 {
                "Last seen: yesterday".into()
            } else {
                format!("Last seen: {} d ago", secs / 86400)
            }
        }
    }
}

pub fn pending_more(lang: Lang, more: usize) -> String {
    match lang {
        Lang::Zh => format!("还有 {more} 个待确认请求"),
        Lang::En => format!("{more} more pending request(s)"),
    }
}

pub fn pending_when(lang: Lang, created_at_ms: u64) -> String {
    let secs = now_ms().saturating_sub(created_at_ms) / 1000;
    if secs < 60 {
        return s(lang).just_now.to_string();
    }
    match lang {
        Lang::Zh => format!("{} 分钟前", secs / 60),
        Lang::En => format!("{} min ago", secs / 60),
    }
}
