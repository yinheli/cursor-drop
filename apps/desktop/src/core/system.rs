use std::path::Path;
#[cfg(any(unix, target_os = "windows"))]
use std::process::Command;

use super::PasteStatus;

#[cfg(target_os = "macos")]
mod macos_ffi {
    use std::ffi::c_void;

    use super::PasteStatus;

    type CFTypeRef = *const c_void;

    #[link(name = "ApplicationServices", kind = "framework")]
    unsafe extern "C" {
        fn AXIsProcessTrusted() -> u8;
        fn AXIsProcessTrustedWithOptions(options: CFTypeRef) -> u8;
        static kAXTrustedCheckOptionPrompt: CFTypeRef;
    }

    #[link(name = "Carbon", kind = "framework")]
    unsafe extern "C" {
        fn IsSecureEventInputEnabled() -> u8;
    }

    // Layout of CoreFoundation's static callback structs; only the address is passed through.
    #[repr(C)]
    struct CFTypeCallBacks {
        _version: std::ffi::c_long,
        _callbacks: [*const c_void; 5],
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        static kCFBooleanTrue: CFTypeRef;
        static kCFTypeDictionaryKeyCallBacks: CFTypeCallBacks;
        static kCFTypeDictionaryValueCallBacks: CFTypeCallBacks;
        fn CFDictionaryCreate(
            allocator: *const c_void,
            keys: *const CFTypeRef,
            values: *const CFTypeRef,
            num_values: isize,
            key_callbacks: *const c_void,
            value_callbacks: *const c_void,
        ) -> CFTypeRef;
        fn CFRelease(cf: CFTypeRef);
    }

    // Register this exact build with TCC and show the prompt; stale entries from older builds do not match.
    pub(super) fn request_accessibility() -> bool {
        // SAFETY: the borrowed key/value and static callbacks outlive the call; `options` is
        // non-null here and released after use; allocation failure falls back to the
        // prompt-free `AXIsProcessTrusted`.
        unsafe {
            let keys = [kAXTrustedCheckOptionPrompt];
            let values = [kCFBooleanTrue];
            let options = CFDictionaryCreate(
                std::ptr::null(),
                keys.as_ptr(),
                values.as_ptr(),
                1,
                std::ptr::addr_of!(kCFTypeDictionaryKeyCallBacks).cast::<c_void>(),
                std::ptr::addr_of!(kCFTypeDictionaryValueCallBacks).cast::<c_void>(),
            );
            if options.is_null() {
                return AXIsProcessTrusted() != 0;
            }
            let trusted = AXIsProcessTrustedWithOptions(options) != 0;
            CFRelease(options);
            trusted
        }
    }

    pub(super) fn paste_status() -> PasteStatus {
        let accessibility_granted = unsafe { AXIsProcessTrusted() != 0 };
        let secure_input = unsafe { IsSecureEventInputEnabled() != 0 };
        PasteStatus {
            accessibility_granted,
            secure_input,
        }
    }
}

#[cfg(target_os = "macos")]
pub(crate) fn platform_paste_status() -> PasteStatus {
    macos_ffi::paste_status()
}

#[cfg(target_os = "windows")]
pub(crate) fn platform_paste_status() -> PasteStatus {
    PasteStatus {
        accessibility_granted: true,
        secure_input: false,
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub(crate) fn platform_paste_status() -> PasteStatus {
    PasteStatus::default()
}

#[cfg(target_os = "macos")]
pub(crate) fn frontmost_is_self_or_absent() -> bool {
    use objc2_app_kit::NSWorkspace;
    NSWorkspace::sharedWorkspace()
        .frontmostApplication()
        .is_none_or(|app| app.processIdentifier() == std::process::id() as i32)
}

#[cfg(target_os = "windows")]
pub(crate) fn frontmost_is_self_or_absent() -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId,
    };
    // SAFETY: plain Win32 queries on the current desktop session; a null foreground window and
    // a zero process id are treated as "no paste target" rather than permission to inject keys.
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return true;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        pid == 0 || pid == std::process::id()
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub(crate) fn frontmost_is_self_or_absent() -> bool {
    false
}

pub(crate) trait Autostart: Send + Sync {
    fn is_enabled(&self) -> Result<bool, String>;
    fn enable(&self) -> Result<(), String>;
    fn disable(&self) -> Result<(), String>;
}

pub(crate) struct SystemAutostart;

#[cfg(any(
    target_os = "macos",
    target_os = "windows",
    target_os = "linux",
    target_os = "freebsd"
))]
impl SystemAutostart {
    fn launch(&self) -> Result<auto_launch::AutoLaunch, String> {
        let exe = std::env::current_exe()
            .map_err(|error| format!("Cannot locate the application executable: {error}"))?;
        let exe_str = exe
            .to_str()
            .ok_or_else(|| "Application path is not valid UTF-8".to_string())?;

        let mut builder = auto_launch::AutoLaunchBuilder::new();
        builder.set_app_name("CursorDrop").set_app_path(exe_str);

        #[cfg(target_os = "macos")]
        {
            builder.set_macos_launch_mode(auto_launch::MacOSLaunchMode::LaunchAgent);
            builder.set_bundle_identifiers(&[super::APP_ID]);
        }

        #[cfg(target_os = "windows")]
        {
            builder.set_windows_enable_mode(auto_launch::WindowsEnableMode::CurrentUser);
        }

        builder
            .build()
            .map_err(|error| format!("Cannot configure autostart: {error}"))
    }
}

impl Autostart for SystemAutostart {
    fn is_enabled(&self) -> Result<bool, String> {
        #[cfg(any(
            target_os = "macos",
            target_os = "windows",
            target_os = "linux",
            target_os = "freebsd"
        ))]
        {
            self.launch()?
                .is_enabled()
                .map_err(|error| format!("Cannot read autostart state: {error}"))
        }
        #[cfg(not(any(
            target_os = "macos",
            target_os = "windows",
            target_os = "linux",
            target_os = "freebsd"
        )))]
        {
            Err("Autostart is not supported on this platform".to_string())
        }
    }

    fn enable(&self) -> Result<(), String> {
        #[cfg(any(
            target_os = "macos",
            target_os = "windows",
            target_os = "linux",
            target_os = "freebsd"
        ))]
        {
            self.launch()?
                .enable()
                .map_err(|error| format!("Cannot enable autostart: {error}"))
        }
        #[cfg(not(any(
            target_os = "macos",
            target_os = "windows",
            target_os = "linux",
            target_os = "freebsd"
        )))]
        {
            Err("Autostart is not supported on this platform".to_string())
        }
    }

    fn disable(&self) -> Result<(), String> {
        #[cfg(any(
            target_os = "macos",
            target_os = "windows",
            target_os = "linux",
            target_os = "freebsd"
        ))]
        {
            self.launch()?
                .disable()
                .map_err(|error| format!("Cannot disable autostart: {error}"))
        }
        #[cfg(not(any(
            target_os = "macos",
            target_os = "windows",
            target_os = "linux",
            target_os = "freebsd"
        )))]
        {
            Err("Autostart is not supported on this platform".to_string())
        }
    }
}

#[cfg(any(unix, target_os = "windows"))]
fn spawn_detached(mut command: Command) -> Result<(), String> {
    let mut child = command
        .spawn()
        .map_err(|error| format!("Failed to open system window: {error}"))?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

pub(crate) fn open_path_in_file_manager(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let mut command = Command::new("open");
        command.arg(path);
        spawn_detached(command)
    }

    #[cfg(target_os = "windows")]
    {
        let mut command = Command::new("explorer");
        command.arg(path);
        spawn_detached(command)
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let mut command = Command::new("xdg-open");
        command.arg(path);
        spawn_detached(command)
    }

    #[cfg(not(any(unix, target_os = "windows")))]
    {
        let _ = path;
        Err("Opening folders is not supported on this platform".to_string())
    }
}

pub(crate) fn open_accessibility_settings() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let _ = macos_ffi::request_accessibility();
        let mut command = Command::new("open");
        command
            .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility");
        spawn_detached(command)
    }

    #[cfg(target_os = "windows")]
    {
        Ok(())
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Err("Accessibility settings are not available on this platform".to_string())
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;

    #[test]
    fn macos_paste_status_ffi_returns() {
        let status = platform_paste_status();
        let _ = status.accessibility_granted;
        let _ = status.secure_input;
        let _ = frontmost_is_self_or_absent();
    }
}
