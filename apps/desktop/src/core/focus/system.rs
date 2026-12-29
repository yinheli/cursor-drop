use super::{RawSnapshot, TargetPublisher, TargetWatchHandle, TargetWatcher};

pub(crate) struct SystemTargetWatcher;

#[cfg(target_os = "macos")]
pub(crate) fn raise_application_windows(pid: i32) -> bool {
    platform::raise_application_windows(pid)
}

impl SystemTargetWatcher {
    pub(crate) fn new() -> Self {
        Self
    }
}

impl TargetWatcher for SystemTargetWatcher {
    fn read(&self) -> RawSnapshot {
        platform::read_snapshot()
    }

    fn watch(&self, publish: TargetPublisher) -> Box<dyn TargetWatchHandle> {
        platform::start_watch(publish)
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use super::super::{RawAdapter, RawSnapshot, RawTarget, TargetPublisher, TargetWatchHandle};
    use std::collections::VecDeque;
    use std::ffi::{CString, c_void};
    use std::process;
    use std::ptr;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, OnceLock};
    use std::thread;
    use std::time::{Duration, Instant};

    type CFTypeRef = *const c_void;
    type CFStringRef = *const c_void;
    type CFArrayRef = *const c_void;
    type CFRunLoopRef = *mut c_void;
    type CFRunLoopSourceRef = *mut c_void;
    type AXUIElementRef = *const c_void;
    type AXObserverRef = *mut c_void;

    const CF_UTF8: u32 = 0x0800_0100;
    const MAX_AX_NODES: usize = 600;
    const FOCUS_RECONCILE: Duration = Duration::from_secs(1);

    type AXObserverCallback =
        unsafe extern "C" fn(AXObserverRef, AXUIElementRef, CFStringRef, *mut c_void);

    #[link(name = "ApplicationServices", kind = "framework")]
    unsafe extern "C" {
        fn AXUIElementCreateApplication(pid: i32) -> AXUIElementRef;
        fn AXUIElementGetTypeID() -> usize;
        fn AXUIElementCopyAttributeValue(
            element: AXUIElementRef,
            attribute: CFStringRef,
            value: *mut CFTypeRef,
        ) -> i32;
        fn AXUIElementSetAttributeValue(
            element: AXUIElementRef,
            attribute: CFStringRef,
            value: CFTypeRef,
        ) -> i32;
        fn AXUIElementPerformAction(element: AXUIElementRef, action: CFStringRef) -> i32;
        fn AXObserverCreate(
            application: i32,
            callback: AXObserverCallback,
            observer: *mut AXObserverRef,
        ) -> i32;
        fn AXObserverAddNotification(
            observer: AXObserverRef,
            element: AXUIElementRef,
            notification: CFStringRef,
            refcon: *mut c_void,
        ) -> i32;
        fn AXObserverGetRunLoopSource(observer: AXObserverRef) -> CFRunLoopSourceRef;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CFStringCreateWithCString(
            alloc: *const c_void,
            string: *const i8,
            encoding: u32,
        ) -> CFStringRef;
        fn CFStringGetCString(
            string: CFStringRef,
            buffer: *mut i8,
            buffer_size: isize,
            encoding: u32,
        ) -> u8;
        fn CFStringGetTypeID() -> usize;
        fn CFBooleanGetTypeID() -> usize;
        fn CFBooleanGetValue(value: CFTypeRef) -> u8;
        fn CFArrayGetTypeID() -> usize;
        fn CFArrayGetCount(array: CFArrayRef) -> isize;
        fn CFArrayGetValueAtIndex(array: CFArrayRef, index: isize) -> *const c_void;
        fn CFGetTypeID(value: CFTypeRef) -> usize;
        fn CFRetain(value: CFTypeRef) -> CFTypeRef;
        fn CFRelease(value: CFTypeRef);
        fn CFRunLoopGetCurrent() -> CFRunLoopRef;
        fn CFRunLoopAddSource(
            run_loop: CFRunLoopRef,
            source: CFRunLoopSourceRef,
            mode: CFStringRef,
        );
        fn CFRunLoopRemoveSource(
            run_loop: CFRunLoopRef,
            source: CFRunLoopSourceRef,
            mode: CFStringRef,
        );
        fn CFRunLoopRunInMode(mode: CFStringRef, seconds: f64, return_after_source: u8) -> i32;
        static kCFRunLoopDefaultMode: CFStringRef;
        static kCFBooleanTrue: CFTypeRef;
        static kCFBooleanFalse: CFTypeRef;
    }

    unsafe fn cfstr(name: &'static str) -> Option<CFStringRef> {
        macro_rules! cached {
            ($literal:literal) => {{
                static VALUE: OnceLock<usize> = OnceLock::new();
                let raw = *VALUE.get_or_init(|| unsafe {
                    let c = CString::new($literal).expect("static CFString name");
                    CFStringCreateWithCString(ptr::null(), c.as_ptr(), CF_UTF8) as usize
                });
                (raw != 0).then_some(raw as CFStringRef)
            }};
        }
        match name {
            "AXChildren" => cached!("AXChildren"),
            "AXFocused" => cached!("AXFocused"),
            "AXFocusedUIElementChanged" => cached!("AXFocusedUIElementChanged"),
            "AXFocusedWindow" => cached!("AXFocusedWindow"),
            "AXFocusedWindowChanged" => cached!("AXFocusedWindowChanged"),
            "AXFullScreen" => cached!("AXFullScreen"),
            "AXMain" => cached!("AXMain"),
            "AXMinimized" => cached!("AXMinimized"),
            "AXRaise" => cached!("AXRaise"),
            "AXRole" => cached!("AXRole"),
            "AXSelected" => cached!("AXSelected"),
            "AXTitle" => cached!("AXTitle"),
            "AXTitleChanged" => cached!("AXTitleChanged"),
            "AXURL" => cached!("AXURL"),
            "AXValue" => cached!("AXValue"),
            "AXWindowCreated" => cached!("AXWindowCreated"),
            "AXWindows" => cached!("AXWindows"),
            _ => None,
        }
    }

    unsafe fn cf_string_value(value: CFTypeRef) -> Option<String> {
        if value.is_null() || unsafe { CFGetTypeID(value) } != unsafe { CFStringGetTypeID() } {
            return None;
        }
        let mut buffer = [0i8; 4096];
        let ok = unsafe {
            CFStringGetCString(value, buffer.as_mut_ptr(), buffer.len() as isize, CF_UTF8)
        };
        if ok == 0 {
            return None;
        }
        let bytes: Vec<u8> = buffer
            .iter()
            .take_while(|byte| **byte != 0)
            .map(|byte| *byte as u8)
            .collect();
        String::from_utf8(bytes).ok()
    }

    unsafe fn ax_copy(element: AXUIElementRef, attribute: &'static str) -> Option<CFTypeRef> {
        let attr = unsafe { cfstr(attribute) }?;
        let mut value: CFTypeRef = ptr::null();
        let error = unsafe { AXUIElementCopyAttributeValue(element, attr, &mut value) };
        if error == 0 && !value.is_null() {
            Some(value)
        } else {
            None
        }
    }

    unsafe fn ax_string(element: AXUIElementRef, attribute: &'static str) -> Option<String> {
        let value = unsafe { ax_copy(element, attribute) }?;
        let text = unsafe { cf_string_value(value) };
        unsafe { CFRelease(value) };
        text
    }

    unsafe fn ax_bool(element: AXUIElementRef, attribute: &'static str) -> Option<bool> {
        let value = unsafe { ax_copy(element, attribute) }?;
        let is_bool = unsafe { CFGetTypeID(value) } == unsafe { CFBooleanGetTypeID() };
        let result = if is_bool {
            Some(unsafe { CFBooleanGetValue(value) } != 0)
        } else {
            None
        };
        unsafe { CFRelease(value) };
        result
    }

    unsafe fn ax_element(
        element: AXUIElementRef,
        attribute: &'static str,
    ) -> Option<AXUIElementRef> {
        let value = unsafe { ax_copy(element, attribute) }?;
        let ax_type = unsafe { AXUIElementGetTypeID() };
        if unsafe { CFGetTypeID(value) } != ax_type {
            unsafe { CFRelease(value) };
            return None;
        }
        Some(value as AXUIElementRef)
    }

    unsafe fn ax_children(element: AXUIElementRef, limit: usize) -> Vec<AXUIElementRef> {
        if limit == 0 {
            return Vec::new();
        }
        let Some(value) = (unsafe { ax_copy(element, "AXChildren") }) else {
            return Vec::new();
        };
        let is_array = unsafe { CFGetTypeID(value) } == unsafe { CFArrayGetTypeID() };
        if !is_array {
            unsafe { CFRelease(value) };
            return Vec::new();
        }
        let array = value as CFArrayRef;
        let count = unsafe { CFArrayGetCount(array) }.max(0);
        let mut children = Vec::new();
        for index in 0..count.min(limit as isize) {
            let child = unsafe { CFArrayGetValueAtIndex(array, index) };
            if child.is_null() {
                continue;
            }
            let child = unsafe { CFRetain(child as CFTypeRef) } as AXUIElementRef;
            children.push(child);
        }
        unsafe { CFRelease(value) };
        children
    }

    fn domain_from_url(url: &str) -> Option<String> {
        let (_, rest) = url.split_once("://")?;
        let authority = rest.split(['/', '?', '#']).next()?;
        let authority = authority.rsplit('@').next().unwrap_or(authority);
        let host = authority.split(':').next().unwrap_or(authority);
        if host.is_empty() {
            None
        } else {
            Some(host.to_string())
        }
    }

    fn chrome_adapter(window: AXUIElementRef, window_title: Option<&str>) -> Option<RawAdapter> {
        let mut tab_title: Option<String> = None;
        let mut address_url: Option<String> = None;
        let mut web_url: Option<String> = None;
        let mut queue: VecDeque<(AXUIElementRef, usize)> = VecDeque::new();
        // Retain the borrowed root; every queued node is released below.
        unsafe { CFRetain(window) };
        queue.push_back((window, 0));
        let mut visited = 0usize;
        while let Some((element, depth)) = queue.pop_front() {
            visited += 1;
            if depth <= 10 && visited <= MAX_AX_NODES {
                let role = unsafe { ax_string(element, "AXRole") };
                match role.as_deref() {
                    Some("AXRadioButton") if tab_title.is_none() => {
                        let selected = unsafe { ax_bool(element, "AXSelected") }.unwrap_or(false);
                        if selected {
                            tab_title = unsafe { ax_string(element, "AXTitle") }
                                .filter(|title| !title.is_empty());
                        }
                    }
                    Some("AXTextField") if address_url.is_none() => {
                        if let Some(value) = unsafe { ax_string(element, "AXValue") }
                            && (value.starts_with("https://") || value.starts_with("http://"))
                        {
                            address_url = Some(value);
                        }
                    }
                    Some("AXWebArea") if web_url.is_none() => {
                        if let Some(value) = unsafe { ax_string(element, "AXURL") }
                            && (value.starts_with("https://") || value.starts_with("http://"))
                        {
                            web_url = Some(value);
                        }
                    }
                    _ => {}
                }
                let found_both =
                    tab_title.is_some() && (address_url.is_some() || web_url.is_some());
                if found_both {
                    unsafe { CFRelease(element as CFTypeRef) };
                    for (queued, _) in queue.drain(..) {
                        unsafe { CFRelease(queued as CFTypeRef) };
                    }
                    break;
                }
                if depth < 10 {
                    let remaining = MAX_AX_NODES.saturating_sub(visited + queue.len());
                    if remaining > 0 {
                        for child in unsafe { ax_children(element, remaining) } {
                            queue.push_back((child, depth + 1));
                        }
                    }
                }
            }
            unsafe { CFRelease(element as CFTypeRef) };
        }
        let title = tab_title.or_else(|| {
            window_title
                .map(|title| {
                    title
                        .strip_suffix(" - Google Chrome")
                        .or_else(|| title.strip_suffix(" - Chromium"))
                        .unwrap_or(title)
                        .to_string()
                })
                .filter(|title| !title.is_empty())
        });
        let domain = address_url
            .as_deref()
            .and_then(domain_from_url)
            .or_else(|| web_url.as_deref().and_then(domain_from_url));
        if title.is_none() && domain.is_none() {
            return None;
        }
        Some(RawAdapter::Chrome {
            tab_title: title,
            domain,
        })
    }

    pub(super) fn read_snapshot() -> RawSnapshot {
        use objc2_app_kit::NSWorkspace;

        let Some(app) = NSWorkspace::sharedWorkspace().frontmostApplication() else {
            return RawSnapshot::None;
        };
        let pid = app.processIdentifier();
        if pid == process::id() as i32 {
            return RawSnapshot::None;
        }
        let app_name = app
            .localizedName()
            .map(|name| name.to_string())
            .unwrap_or_else(|| "App".to_string());
        let bundle_id = app.bundleIdentifier().map(|id| id.to_string());

        let mut window_title = None;
        let mut fullscreen = false;
        let mut adapter = RawAdapter::Generic;

        let app_element = unsafe { AXUIElementCreateApplication(pid) };
        if !app_element.is_null() {
            if let Some(window) = unsafe { ax_element(app_element, "AXFocusedWindow") } {
                window_title = unsafe { ax_string(window, "AXTitle") };
                fullscreen = unsafe { ax_bool(window, "AXFullScreen") }.unwrap_or(false);
                if bundle_id.as_deref() == Some("com.google.Chrome")
                    && let Some(chrome) = chrome_adapter(window, window_title.as_deref())
                {
                    adapter = chrome;
                }
                unsafe { CFRelease(window as CFTypeRef) };
            }
            unsafe { CFRelease(app_element as CFTypeRef) };
        }

        let app_name = if bundle_id.as_deref() == Some("com.google.Chrome") {
            "Chrome".to_string()
        } else if bundle_id.as_deref() == Some("dev.herdr.app") {
            "Herdr".to_string()
        } else {
            app_name
        };

        if bundle_id.as_deref() == Some("dev.herdr.app")
            && let Some(herdr) = super::super::herdr::read_adapter()
        {
            adapter = herdr;
        }

        RawSnapshot::Target(Box::new(RawTarget {
            app: app_name,
            window_title,
            fullscreen,
            adapter,
        }))
    }

    unsafe extern "C" fn observer_callback(
        _observer: AXObserverRef,
        _element: AXUIElementRef,
        _notification: CFStringRef,
        refcon: *mut c_void,
    ) {
        if !refcon.is_null() {
            let dirty = unsafe { &*(refcon as *const AtomicBool) };
            dirty.store(true, Ordering::SeqCst);
        }
    }

    fn frontmost_pid() -> i32 {
        use objc2_app_kit::NSWorkspace;
        NSWorkspace::sharedWorkspace()
            .frontmostApplication()
            .map(|app| app.processIdentifier())
            .unwrap_or(0)
    }

    fn create_observer(pid: i32, dirty: &AtomicBool, run_loop: CFRunLoopRef) -> AXObserverRef {
        if pid <= 0 || pid == process::id() as i32 {
            return ptr::null_mut();
        }
        let mut observer: AXObserverRef = ptr::null_mut();
        let error = unsafe { AXObserverCreate(pid, observer_callback, &mut observer) };
        if error != 0 || observer.is_null() {
            return ptr::null_mut();
        }
        let app_element = unsafe { AXUIElementCreateApplication(pid) };
        if app_element.is_null() {
            unsafe { CFRelease(observer as CFTypeRef) };
            return ptr::null_mut();
        }
        let refcon = (dirty as *const AtomicBool) as *mut c_void;
        for name in [
            "AXFocusedWindowChanged",
            "AXFocusedUIElementChanged",
            "AXTitleChanged",
            "AXWindowCreated",
        ] {
            if let Some(notification) = unsafe { cfstr(name) } {
                unsafe {
                    AXObserverAddNotification(observer, app_element, notification, refcon);
                }
            }
        }
        unsafe { CFRelease(app_element as CFTypeRef) };
        let source = unsafe { AXObserverGetRunLoopSource(observer) };
        if source.is_null() {
            unsafe { CFRelease(observer as CFTypeRef) };
            return ptr::null_mut();
        }
        unsafe {
            CFRunLoopAddSource(run_loop, source, kCFRunLoopDefaultMode);
        }
        observer
    }

    fn release_observer(observer: &mut AXObserverRef, run_loop: CFRunLoopRef) {
        if observer.is_null() {
            return;
        }
        unsafe {
            let source = AXObserverGetRunLoopSource(*observer);
            if !source.is_null() {
                CFRunLoopRemoveSource(run_loop, source, kCFRunLoopDefaultMode);
            }
            CFRelease(*observer as CFTypeRef);
        }
        *observer = ptr::null_mut();
    }

    struct MacWatchHandle {
        stop: Arc<AtomicBool>,
    }

    impl Drop for MacWatchHandle {
        fn drop(&mut self) {
            self.stop.store(true, Ordering::SeqCst);
        }
    }

    impl TargetWatchHandle for MacWatchHandle {
        fn stop(self: Box<Self>) {
            self.stop.store(true, Ordering::SeqCst);
        }
    }

    unsafe fn set_ax_bool(element: AXUIElementRef, attribute: &'static str, value: bool) -> bool {
        let Some(attr) = (unsafe { cfstr(attribute) }) else {
            return false;
        };
        let cf_value = if value {
            unsafe { kCFBooleanTrue }
        } else {
            unsafe { kCFBooleanFalse }
        };
        let error = unsafe { AXUIElementSetAttributeValue(element, attr, cf_value) };
        error == 0
    }

    pub(super) fn raise_application_windows(pid: i32) -> bool {
        if pid <= 0 {
            return false;
        }
        let app = unsafe { AXUIElementCreateApplication(pid) };
        if app.is_null() {
            return false;
        }
        let Some(windows_value) = (unsafe { ax_copy(app, "AXWindows") }) else {
            unsafe { CFRelease(app) };
            return false;
        };
        let is_array = unsafe { CFGetTypeID(windows_value) } == unsafe { CFArrayGetTypeID() };
        if !is_array {
            unsafe {
                CFRelease(windows_value);
                CFRelease(app);
            }
            return false;
        }
        let array = windows_value as CFArrayRef;
        let count = unsafe { CFArrayGetCount(array) }.max(0);
        let mut windows: Vec<AXUIElementRef> = Vec::new();
        for index in 0..count {
            let child = unsafe { CFArrayGetValueAtIndex(array, index) };
            if child.is_null()
                || unsafe { CFGetTypeID(child as CFTypeRef) } != unsafe { AXUIElementGetTypeID() }
            {
                continue;
            }
            let retained = unsafe { CFRetain(child as CFTypeRef) } as AXUIElementRef;
            windows.push(retained);
        }
        unsafe {
            CFRelease(windows_value);
            CFRelease(app);
        }
        for window in &windows {
            let _ = unsafe { set_ax_bool(*window, "AXMinimized", false) };
        }
        let target = windows
            .iter()
            .copied()
            .find(|window| unsafe { ax_bool(*window, "AXFocused") }.unwrap_or(false))
            .or_else(|| {
                windows
                    .iter()
                    .copied()
                    .find(|window| unsafe { ax_bool(*window, "AXMain") }.unwrap_or(false))
            })
            .or_else(|| windows.first().copied());
        let mut raised = false;
        if let Some(window) = target {
            let _ = unsafe { set_ax_bool(window, "AXMain", true) };
            let _ = unsafe { set_ax_bool(window, "AXFocused", true) };
            if let Some(action) = unsafe { cfstr("AXRaise") } {
                let error = unsafe { AXUIElementPerformAction(window, action) };
                raised = error == 0;
            }
        }
        for window in windows {
            unsafe { CFRelease(window as CFTypeRef) };
        }
        raised || target.is_some()
    }

    pub(super) fn start_watch(publish: TargetPublisher) -> Box<dyn TargetWatchHandle> {
        let stop = Arc::new(AtomicBool::new(false));
        let dirty = Arc::new(AtomicBool::new(false));
        let thread_stop = Arc::clone(&stop);
        let thread_dirty = Arc::clone(&dirty);
        let _ = thread::Builder::new()
            .name("cursordrop-target".to_string())
            .spawn(move || watch_loop(publish, thread_stop, thread_dirty));
        let _ = super::super::herdr::spawn_watch(Arc::clone(&dirty), Arc::clone(&stop));
        Box::new(MacWatchHandle { stop })
    }

    fn watch_loop(publish: TargetPublisher, stop: Arc<AtomicBool>, dirty: Arc<AtomicBool>) {
        let run_loop = unsafe { CFRunLoopGetCurrent() };
        let mut observer: AXObserverRef = ptr::null_mut();
        let mut observer_pid = 0i32;
        let mut last_observer_attempt = Instant::now()
            .checked_sub(FOCUS_RECONCILE)
            .unwrap_or_else(Instant::now);
        let mut last_snapshot: Option<RawSnapshot> = None;
        let mut last_publish = Instant::now()
            .checked_sub(FOCUS_RECONCILE)
            .unwrap_or_else(Instant::now);

        while !stop.load(Ordering::SeqCst) {
            let pid = frontmost_pid();
            let needs_observer = pid != observer_pid
                || (observer.is_null() && last_observer_attempt.elapsed() >= FOCUS_RECONCILE);
            if needs_observer {
                if pid != observer_pid {
                    release_observer(&mut observer, run_loop);
                }
                observer = create_observer(pid, dirty.as_ref(), run_loop);
                observer_pid = pid;
                last_observer_attempt = Instant::now();
                dirty.store(true, Ordering::SeqCst);
            }
            if observer.is_null() {
                // CFRunLoopRunInMode returns immediately with no run-loop sources.
                thread::sleep(Duration::from_millis(100));
            } else {
                unsafe {
                    CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.25, 0);
                }
            }
            if stop.load(Ordering::SeqCst) {
                break;
            }
            let fired = dirty.swap(false, Ordering::SeqCst);
            if fired || last_publish.elapsed() >= FOCUS_RECONCILE {
                let snapshot = read_snapshot();
                if last_snapshot.as_ref() != Some(&snapshot) {
                    last_snapshot = Some(snapshot.clone());
                    publish(snapshot);
                }
                last_publish = Instant::now();
            }
        }
        release_observer(&mut observer, run_loop);
    }
}

#[cfg(target_os = "windows")]
mod platform {
    use super::super::{RawAdapter, RawSnapshot, RawTarget, TargetPublisher, TargetWatchHandle};
    use std::ptr;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::thread;
    use std::time::{Duration, Instant};
    use windows_sys::Win32::Foundation::{CloseHandle, HWND, RECT};
    use windows_sys::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromWindow,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
    };
    use windows_sys::Win32::UI::Accessibility::{HWINEVENTHOOK, SetWinEventHook, UnhookWinEvent};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        DispatchMessageW, EVENT_OBJECT_FOCUS, EVENT_SYSTEM_FOREGROUND, GetForegroundWindow,
        GetWindowRect, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId, IsZoomed,
        MSG, MsgWaitForMultipleObjects, PM_REMOVE, PeekMessageW, QS_ALLINPUT,
        WINEVENT_OUTOFCONTEXT,
    };

    const FOCUS_RECONCILE: Duration = Duration::from_secs(1);
    static DIRTY: AtomicBool = AtomicBool::new(false);

    fn wide_title(hwnd: HWND) -> Option<String> {
        let length = unsafe { GetWindowTextLengthW(hwnd) };
        if length <= 0 {
            return None;
        }
        let mut buffer = vec![0u16; (length + 1) as usize];
        let written = unsafe { GetWindowTextW(hwnd, buffer.as_mut_ptr(), buffer.len() as i32) };
        if written <= 0 {
            return None;
        }
        let title = String::from_utf16_lossy(&buffer[..written as usize]);
        if title.is_empty() { None } else { Some(title) }
    }

    fn process_name(pid: u32) -> Option<String> {
        if pid == 0 || pid == std::process::id() {
            return None;
        }
        let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
        if handle.is_null() {
            return None;
        }
        let mut buffer = vec![0u16; 1024];
        let mut size = buffer.len() as u32;
        let ok = unsafe { QueryFullProcessImageNameW(handle, 0, buffer.as_mut_ptr(), &mut size) };
        unsafe { CloseHandle(handle) };
        if ok == 0 || size == 0 {
            return None;
        }
        let path = String::from_utf16_lossy(&buffer[..size as usize]);
        let file_name = path.rsplit(['\\', '/']).next()?;
        let name = if file_name.len() >= 4
            && file_name[file_name.len() - 4..].eq_ignore_ascii_case(".exe")
        {
            &file_name[..file_name.len() - 4]
        } else {
            file_name
        };
        if name.is_empty() {
            None
        } else {
            Some(name.to_string())
        }
    }

    pub(super) fn read_snapshot() -> RawSnapshot {
        let hwnd = unsafe { GetForegroundWindow() };
        if hwnd.is_null() {
            return RawSnapshot::None;
        }
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
        if pid == 0 || pid == std::process::id() {
            return RawSnapshot::None;
        }
        let app = process_name(pid).unwrap_or_else(|| "App".to_string());
        let window_title = wide_title(hwnd);
        let fullscreen = if unsafe { IsZoomed(hwnd) } != 0 {
            false
        } else {
            let monitor = unsafe { MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST) };
            let mut info: MONITORINFO = unsafe { std::mem::zeroed() };
            info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
            let mut rect = RECT {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            };
            !monitor.is_null()
                && unsafe { GetMonitorInfoW(monitor, &mut info) } != 0
                && unsafe { GetWindowRect(hwnd, &mut rect) } != 0
                && rect.left <= info.rcMonitor.left
                && rect.top <= info.rcMonitor.top
                && rect.right >= info.rcMonitor.right
                && rect.bottom >= info.rcMonitor.bottom
        };
        RawSnapshot::Target(Box::new(RawTarget {
            app,
            window_title,
            fullscreen,
            adapter: RawAdapter::Generic,
        }))
    }

    unsafe extern "system" fn event_callback(
        _hook: HWINEVENTHOOK,
        _event: u32,
        _hwnd: HWND,
        _id_object: i32,
        _id_child: i32,
        _thread: u32,
        _time: u32,
    ) {
        DIRTY.store(true, Ordering::SeqCst);
    }

    struct WindowsWatchHandle {
        stop: Arc<AtomicBool>,
    }

    impl Drop for WindowsWatchHandle {
        fn drop(&mut self) {
            self.stop.store(true, Ordering::SeqCst);
        }
    }

    impl TargetWatchHandle for WindowsWatchHandle {
        fn stop(self: Box<Self>) {
            self.stop.store(true, Ordering::SeqCst);
        }
    }

    pub(super) fn start_watch(publish: TargetPublisher) -> Box<dyn TargetWatchHandle> {
        let stop = Arc::new(AtomicBool::new(false));
        let thread_stop = Arc::clone(&stop);
        let _ = thread::Builder::new()
            .name("cursordrop-target".to_string())
            .spawn(move || watch_loop(publish, thread_stop));
        Box::new(WindowsWatchHandle { stop })
    }

    fn pump_messages() {
        unsafe {
            MsgWaitForMultipleObjects(0, ptr::null(), 0, 200, QS_ALLINPUT);
            let mut msg: MSG = std::mem::zeroed();
            while PeekMessageW(&mut msg, ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
                DispatchMessageW(&msg);
            }
        }
    }

    fn watch_loop(publish: TargetPublisher, stop: Arc<AtomicBool>) {
        let hook_foreground = unsafe {
            SetWinEventHook(
                EVENT_SYSTEM_FOREGROUND,
                EVENT_SYSTEM_FOREGROUND,
                ptr::null_mut(),
                Some(event_callback),
                0,
                0,
                WINEVENT_OUTOFCONTEXT,
            )
        };
        let hook_focus = unsafe {
            SetWinEventHook(
                EVENT_OBJECT_FOCUS,
                EVENT_OBJECT_FOCUS,
                ptr::null_mut(),
                Some(event_callback),
                0,
                0,
                WINEVENT_OUTOFCONTEXT,
            )
        };
        let mut last_snapshot: Option<RawSnapshot> = None;
        let mut last_publish = Instant::now()
            .checked_sub(FOCUS_RECONCILE)
            .unwrap_or_else(Instant::now);
        while !stop.load(Ordering::SeqCst) {
            pump_messages();
            if stop.load(Ordering::SeqCst) {
                break;
            }
            let fired = DIRTY.swap(false, Ordering::SeqCst);
            if fired || last_publish.elapsed() >= FOCUS_RECONCILE {
                let snapshot = read_snapshot();
                if last_snapshot.as_ref() != Some(&snapshot) {
                    last_snapshot = Some(snapshot.clone());
                    publish(snapshot);
                }
                last_publish = Instant::now();
            }
        }
        unsafe {
            if !hook_foreground.is_null() {
                UnhookWinEvent(hook_foreground);
            }
            if !hook_focus.is_null() {
                UnhookWinEvent(hook_focus);
            }
        }
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
mod platform {
    use super::super::{RawSnapshot, TargetPublisher, TargetWatchHandle};
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::thread::{self, JoinHandle};
    use std::time::Duration;

    pub(super) fn read_snapshot() -> RawSnapshot {
        RawSnapshot::Unknown
    }

    struct FallbackHandle {
        stop: Arc<AtomicBool>,
    }

    impl Drop for FallbackHandle {
        fn drop(&mut self) {
            self.stop.store(true, Ordering::SeqCst);
        }
    }

    impl TargetWatchHandle for FallbackHandle {
        fn stop(self: Box<Self>) {
            self.stop.store(true, Ordering::SeqCst);
        }
    }

    pub(super) fn start_watch(_publish: TargetPublisher) -> Box<dyn TargetWatchHandle> {
        let stop = Arc::new(AtomicBool::new(false));
        let thread_stop = Arc::clone(&stop);
        let _ = thread::Builder::new()
            .name("cursordrop-target".to_string())
            .spawn(move || {
                while !thread_stop.load(Ordering::SeqCst) {
                    thread::sleep(Duration::from_millis(200));
                }
            });
        Box::new(FallbackHandle { stop })
    }
}
