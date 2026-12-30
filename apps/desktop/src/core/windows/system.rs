use super::{
    RawWindow, WindowActionError, WindowReadError, WindowSource, WindowWake, WindowWatchHandle,
};

#[cfg(target_os = "macos")]
pub(crate) use macos::SystemWindowSource;

#[cfg(target_os = "windows")]
pub(crate) use windows_impl::SystemWindowSource;

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub(crate) struct SystemWindowSource;

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
impl SystemWindowSource {
    pub(crate) fn new() -> Self {
        Self
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
impl WindowSource for SystemWindowSource {
    fn read(&self) -> Result<Vec<RawWindow>, WindowReadError> {
        Err(WindowReadError::Unsupported)
    }
}

struct StopHandle {
    stop: std::sync::Arc<std::sync::atomic::AtomicBool>,
}

impl WindowWatchHandle for StopHandle {
    fn stop(self: Box<Self>) {
        self.stop.store(true, std::sync::atomic::Ordering::SeqCst);
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use super::*;
    use std::collections::{HashMap, HashSet};
    use std::ffi::{CString, c_void};
    use std::ptr;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex, OnceLock};
    use std::thread;

    use block2::RcBlock;
    use objc2::msg_send;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyObject, ProtocolObject};
    use objc2_app_kit::{
        NSApplicationActivationOptions, NSApplicationActivationPolicy,
        NSApplicationDidChangeScreenParametersNotification, NSWorkspace,
        NSWorkspaceActiveSpaceDidChangeNotification, NSWorkspaceDidActivateApplicationNotification,
        NSWorkspaceDidDeactivateApplicationNotification, NSWorkspaceDidHideApplicationNotification,
        NSWorkspaceDidLaunchApplicationNotification,
        NSWorkspaceDidTerminateApplicationNotification,
        NSWorkspaceDidUnhideApplicationNotification, NSWorkspaceDidWakeNotification,
        NSWorkspaceScreensDidSleepNotification, NSWorkspaceScreensDidWakeNotification,
    };
    use objc2_foundation::{
        NSNotification, NSNotificationCenter, NSObjectProtocol, NSRect, NSString,
    };

    type CFTypeRef = *const c_void;
    type CFStringRef = *const c_void;
    type CFArrayRef = *const c_void;
    type CFDictionaryRef = *const c_void;
    type CFNumberRef = *const c_void;
    type AXUIElementRef = *const c_void;
    type AXObserverRef = *mut c_void;

    const CF_UTF8: u32 = 0x0800_0100;
    const AX_VALUE_CGPOINT: u32 = 1;
    const AX_VALUE_CGSIZE: u32 = 2;
    const CF_NUMBER_SINT64: i32 = 4;

    #[repr(C)]
    #[derive(Clone, Copy, Default, Debug)]
    struct CGPoint {
        x: f64,
        y: f64,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default, Debug)]
    struct CGSize {
        width: f64,
        height: f64,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default, Debug)]
    struct CGRect {
        origin: CGPoint,
        size: CGSize,
    }

    #[derive(Clone, Debug)]
    struct Screen {
        id: u32,
        name: String,
        frame: CGRect,
        visible: CGRect,
    }

    #[derive(Clone, Copy, Debug)]
    struct SavedFrame {
        x: f64,
        y: f64,
        w: f64,
        h: f64,
    }

    type AXObserverCallback =
        unsafe extern "C" fn(AXObserverRef, AXUIElementRef, CFStringRef, *mut c_void);
    type GetWindowIdFn = unsafe extern "C" fn(AXUIElementRef, *mut u32) -> i32;
    type CgsMainConnectionFn = unsafe extern "C" fn() -> u32;
    type CgsCopySpacesForWindowsFn = unsafe extern "C" fn(u32, i32, CFArrayRef) -> *mut c_void;
    type CgsCopyManagedDisplaySpacesFn = unsafe extern "C" fn(u32) -> *mut c_void;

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
        fn AXValueGetValue(value: CFTypeRef, the_type: u32, value_out: *mut c_void) -> u8;
        fn AXValueCreate(the_type: u32, value: *const c_void) -> CFTypeRef;
        fn AXIsProcessTrusted() -> u8;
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
        fn AXObserverGetRunLoopSource(observer: AXObserverRef) -> *mut c_void;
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
        fn CFArrayCreate(
            alloc: *const c_void,
            values: *const *const c_void,
            num_values: isize,
            callbacks: *const c_void,
        ) -> CFArrayRef;
        fn CFDictionaryGetValue(dict: CFDictionaryRef, key: *const c_void) -> CFTypeRef;
        fn CFNumberGetTypeID() -> usize;
        fn CFNumberGetValue(number: CFNumberRef, the_type: i32, value: *mut c_void) -> u8;
        fn CFNumberCreate(alloc: *const c_void, the_type: i64, value: *const c_void)
        -> CFNumberRef;
        fn CFGetTypeID(value: CFTypeRef) -> usize;
        fn CFRetain(value: CFTypeRef) -> CFTypeRef;
        fn CFRelease(value: CFTypeRef);
        fn CFRunLoopGetCurrent() -> *mut c_void;
        fn CFRunLoopAddSource(run_loop: *mut c_void, source: *mut c_void, mode: CFStringRef);
        fn CFRunLoopRemoveSource(run_loop: *mut c_void, source: *mut c_void, mode: CFStringRef);
        fn CFRunLoopRunInMode(mode: CFStringRef, seconds: f64, return_after_source: u8) -> i32;
        static kCFRunLoopDefaultMode: CFStringRef;
        static kCFBooleanTrue: CFTypeRef;
        static kCFBooleanFalse: CFTypeRef;
        static kCFTypeArrayCallBacks: u8;
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGGetActiveDisplayList(
            max_displays: u32,
            active_displays: *mut u32,
            count: *mut u32,
        ) -> i32;
        fn CGDisplayBounds(display: u32) -> CGRect;
        fn CGDisplayIsBuiltin(display: u32) -> i32;
        fn CGSessionCopyCurrentDictionary() -> CFDictionaryRef;
    }

    #[link(name = "AppKit", kind = "framework")]
    unsafe extern "C" {}

    unsafe extern "C" {
        fn dlsym(handle: *mut c_void, symbol: *const i8) -> *mut c_void;
    }

    const RTLD_DEFAULT: *mut c_void = (-2isize) as *mut c_void;

    fn load_symbol<T: Copy>(name: &str) -> Option<T> {
        let c = CString::new(name).ok()?;
        let ptr = unsafe { dlsym(RTLD_DEFAULT, c.as_ptr()) };
        if ptr.is_null() {
            None
        } else {
            Some(unsafe { std::mem::transmute_copy(&ptr) })
        }
    }

    fn ax_window_id_fn() -> Option<GetWindowIdFn> {
        static FN: OnceLock<Option<GetWindowIdFn>> = OnceLock::new();
        *FN.get_or_init(|| load_symbol("_AXUIElementGetWindow"))
    }

    struct CgsFns {
        connection_id: u32,
        spaces_for_windows: CgsCopySpacesForWindowsFn,
        managed_display_spaces: Option<CgsCopyManagedDisplaySpacesFn>,
    }

    fn cgs() -> Option<&'static CgsFns> {
        static CGS: OnceLock<Option<CgsFns>> = OnceLock::new();
        CGS.get_or_init(|| {
            let main: CgsMainConnectionFn = load_symbol("CGSMainConnectionID")?;
            let spaces_for_windows: CgsCopySpacesForWindowsFn =
                load_symbol("CGSCopySpacesForWindows")?;
            let managed_display_spaces: Option<CgsCopyManagedDisplaySpacesFn> =
                load_symbol("CGSCopyManagedDisplaySpaces");
            Some(CgsFns {
                connection_id: unsafe { main() },
                spaces_for_windows,
                managed_display_spaces,
            })
        })
        .as_ref()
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
            "AXApplication" => cached!("AXApplication"),
            "AXApplicationHidden" => cached!("AXApplicationHidden"),
            "AXApplicationShown" => cached!("AXApplicationShown"),
            "AXFocused" => cached!("AXFocused"),
            "AXFocusedWindowChanged" => cached!("AXFocusedWindowChanged"),
            "AXFrontmost" => cached!("AXFrontmost"),
            "AXMain" => cached!("AXMain"),
            "AXMainWindowChanged" => cached!("AXMainWindowChanged"),
            "AXMinimized" => cached!("AXMinimized"),
            "AXPosition" => cached!("AXPosition"),
            "AXRaise" => cached!("AXRaise"),
            "AXRole" => cached!("AXRole"),
            "AXSize" => cached!("AXSize"),
            "AXSubrole" => cached!("AXSubrole"),
            "AXTitle" => cached!("AXTitle"),
            "AXTitleChanged" => cached!("AXTitleChanged"),
            "AXWindow" => cached!("AXWindow"),
            "AXWindowCreated" => cached!("AXWindowCreated"),
            "AXWindowDeminiaturized" => cached!("AXWindowDeminiaturized"),
            "AXWindowMiniaturized" => cached!("AXWindowMiniaturized"),
            "AXWindowMoved" => cached!("AXWindowMoved"),
            "AXWindowResized" => cached!("AXWindowResized"),
            "AXWindows" => cached!("AXWindows"),
            "Spaces" => cached!("Spaces"),
            "ManagedSpaceID" => cached!("ManagedSpaceID"),
            "type" => cached!("type"),
            "CGSSessionScreenIsLocked" => cached!("CGSSessionScreenIsLocked"),
            _ => None,
        }
    }

    fn screen_locked() -> bool {
        let Some(key) = (unsafe { cfstr("CGSSessionScreenIsLocked") }) else {
            return false;
        };
        let dictionary = unsafe { CGSessionCopyCurrentDictionary() };
        if dictionary.is_null() {
            return false;
        }
        let value = unsafe { CFDictionaryGetValue(dictionary, key) };
        let locked = if value.is_null() {
            false
        } else {
            let value_type = unsafe { CFGetTypeID(value) };
            if value_type == unsafe { CFBooleanGetTypeID() } {
                unsafe { CFBooleanGetValue(value) != 0 }
            } else if value_type == unsafe { CFNumberGetTypeID() } {
                let mut number = 0i64;
                let ok = unsafe {
                    CFNumberGetValue(
                        value,
                        CF_NUMBER_SINT64,
                        &mut number as *mut i64 as *mut c_void,
                    ) != 0
                };
                ok && number != 0
            } else {
                false
            }
        };
        unsafe { CFRelease(dictionary) };
        locked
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
        if error != 0 || value.is_null() {
            None
        } else {
            Some(value)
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

    unsafe fn ax_point(element: AXUIElementRef, attribute: &'static str) -> Option<CGPoint> {
        let value = unsafe { ax_copy(element, attribute) }?;
        let mut point = CGPoint::default();
        let ok = unsafe {
            AXValueGetValue(
                value,
                AX_VALUE_CGPOINT,
                &mut point as *mut CGPoint as *mut c_void,
            )
        };
        unsafe { CFRelease(value) };
        (ok != 0).then_some(point)
    }

    unsafe fn ax_size(element: AXUIElementRef, attribute: &'static str) -> Option<CGSize> {
        let value = unsafe { ax_copy(element, attribute) }?;
        let mut size = CGSize::default();
        let ok = unsafe {
            AXValueGetValue(
                value,
                AX_VALUE_CGSIZE,
                &mut size as *mut CGSize as *mut c_void,
            )
        };
        unsafe { CFRelease(value) };
        (ok != 0).then_some(size)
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

    unsafe fn set_ax_point(
        element: AXUIElementRef,
        attribute: &'static str,
        point: CGPoint,
    ) -> bool {
        let Some(attr) = (unsafe { cfstr(attribute) }) else {
            return false;
        };
        let value =
            unsafe { AXValueCreate(AX_VALUE_CGPOINT, &point as *const CGPoint as *const c_void) };
        if value.is_null() {
            return false;
        }
        let error = unsafe { AXUIElementSetAttributeValue(element, attr, value) };
        unsafe { CFRelease(value) };
        error == 0
    }

    unsafe fn set_ax_size(element: AXUIElementRef, attribute: &'static str, size: CGSize) -> bool {
        let Some(attr) = (unsafe { cfstr(attribute) }) else {
            return false;
        };
        let value =
            unsafe { AXValueCreate(AX_VALUE_CGSIZE, &size as *const CGSize as *const c_void) };
        if value.is_null() {
            return false;
        }
        let error = unsafe { AXUIElementSetAttributeValue(element, attr, value) };
        unsafe { CFRelease(value) };
        error == 0
    }

    unsafe fn window_id(element: AXUIElementRef) -> Option<u32> {
        let get = ax_window_id_fn()?;
        let mut id = 0u32;
        let error = unsafe { get(element, &mut id) };
        (error == 0 && id != 0).then_some(id)
    }

    unsafe fn ax_array(value: CFTypeRef) -> Vec<AXUIElementRef> {
        let mut out = Vec::new();
        if value.is_null() || unsafe { CFGetTypeID(value) } != unsafe { CFArrayGetTypeID() } {
            return out;
        }
        let count = unsafe { CFArrayGetCount(value as CFArrayRef) }.max(0);
        for index in 0..count {
            let child = unsafe { CFArrayGetValueAtIndex(value as CFArrayRef, index) };
            if child.is_null()
                || unsafe { CFGetTypeID(child as CFTypeRef) } != unsafe { AXUIElementGetTypeID() }
            {
                continue;
            }
            out.push(unsafe { CFRetain(child as CFTypeRef) } as AXUIElementRef);
        }
        out
    }

    unsafe fn window_children(pid: i32) -> (AXUIElementRef, Vec<AXUIElementRef>) {
        if pid <= 0 || pid == std::process::id() as i32 {
            return (ptr::null(), Vec::new());
        }
        let app = unsafe { AXUIElementCreateApplication(pid) };
        if app.is_null() {
            return (ptr::null(), Vec::new());
        }
        let windows = match unsafe { ax_copy(app, "AXWindows") } {
            Some(value) => {
                let list = unsafe { ax_array(value) };
                unsafe { CFRelease(value) };
                list
            }
            None => Vec::new(),
        };
        (app, windows)
    }

    unsafe fn window_rect(element: AXUIElementRef) -> Option<CGRect> {
        let pos = unsafe { ax_point(element, "AXPosition") }?;
        let size = unsafe { ax_size(element, "AXSize") }?;
        Some(CGRect { origin: pos, size })
    }

    fn nsstring_to_string(value: *mut AnyObject) -> Option<String> {
        if value.is_null() {
            return None;
        }
        unsafe { cf_string_value(value as CFTypeRef) }
    }

    fn screens() -> Vec<Screen> {
        let mut out = Vec::new();
        unsafe {
            let list: *mut AnyObject = msg_send![objc2::class!(NSScreen), screens];
            if !list.is_null() {
                let count: usize = msg_send![list, count];
                for index in 0..count {
                    let screen: *mut AnyObject = msg_send![list, objectAtIndex: index];
                    if screen.is_null() {
                        continue;
                    }
                    let name_ptr: *mut AnyObject = msg_send![screen, localizedName];
                    let desc: *mut AnyObject = msg_send![screen, deviceDescription];
                    let key = NSString::from_str("NSScreenNumber");
                    let number: *mut AnyObject = msg_send![desc, objectForKey: &*key];
                    if number.is_null() {
                        continue;
                    }
                    let display_id: u32 = msg_send![number, unsignedIntValue];
                    let frame: NSRect = msg_send![screen, frame];
                    let visible: NSRect = msg_send![screen, visibleFrame];
                    let to_rect = |rect: NSRect| -> CGRect {
                        CGRect {
                            origin: CGPoint {
                                x: rect.origin.x,
                                y: rect.origin.y,
                            },
                            size: CGSize {
                                width: rect.size.width,
                                height: rect.size.height,
                            },
                        }
                    };
                    out.push(Screen {
                        id: display_id,
                        name: nsstring_to_string(name_ptr).unwrap_or_else(|| "显示器".to_string()),
                        frame: to_rect(frame),
                        visible: to_rect(visible),
                    });
                }
            }
        }
        if out.is_empty() {
            let mut ids = [0u32; 16];
            let mut count = 0u32;
            let ok =
                unsafe { CGGetActiveDisplayList(ids.len() as u32, ids.as_mut_ptr(), &mut count) };
            if ok == 0 {
                for &id in ids.iter().take(count as usize) {
                    let frame = unsafe { CGDisplayBounds(id) };
                    let name = if unsafe { CGDisplayIsBuiltin(id) } != 0 {
                        "内置显示器".to_string()
                    } else {
                        format!("外接显示器 {id}")
                    };
                    out.push(Screen {
                        id,
                        name,
                        frame,
                        visible: frame,
                    });
                }
            }
        }
        out
    }

    fn to_top_left(screen: &Screen, primary_height: f64) -> CGRect {
        CGRect {
            origin: CGPoint {
                x: screen.frame.origin.x,
                y: primary_height - (screen.frame.origin.y + screen.frame.size.height),
            },
            size: screen.frame.size,
        }
    }

    fn visible_top_left(screen: &Screen, primary_height: f64) -> CGRect {
        CGRect {
            origin: CGPoint {
                x: screen.visible.origin.x,
                y: primary_height - (screen.visible.origin.y + screen.visible.size.height),
            },
            size: screen.visible.size,
        }
    }

    fn primary_height(screens: &[Screen]) -> f64 {
        screens
            .iter()
            .find(|screen| screen.frame.origin.x == 0.0 && screen.frame.origin.y == 0.0)
            .or_else(|| screens.first())
            .map(|screen| screen.frame.size.height)
            .unwrap_or(900.0)
    }

    fn intersection_area(a: CGRect, b: CGRect) -> f64 {
        let left = a.origin.x.max(b.origin.x);
        let top = a.origin.y.max(b.origin.y);
        let right = (a.origin.x + a.size.width).min(b.origin.x + b.size.width);
        let bottom = (a.origin.y + a.size.height).min(b.origin.y + b.size.height);
        (right - left).max(0.0) * (bottom - top).max(0.0)
    }

    fn screen_for_rect(screens: &[Screen], rect: CGRect) -> Option<Screen> {
        let primary = primary_height(screens);
        screens
            .iter()
            .cloned()
            .max_by(|a, b| {
                let a_frame = to_top_left(a, primary);
                let b_frame = to_top_left(b, primary);
                intersection_area(a_frame, rect)
                    .partial_cmp(&intersection_area(b_frame, rect))
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
            .or_else(|| screens.first().cloned())
    }

    unsafe fn parse_space_labels() -> HashMap<i64, String> {
        let Some(cgs) = cgs() else {
            return HashMap::new();
        };
        let Some(fn_managed) = cgs.managed_display_spaces else {
            return HashMap::new();
        };
        let mut labels = HashMap::new();
        let displays = unsafe { fn_managed(cgs.connection_id) };
        if displays.is_null() {
            return labels;
        }
        if unsafe { CFGetTypeID(displays as CFTypeRef) } != unsafe { CFArrayGetTypeID() } {
            unsafe { CFRelease(displays as CFTypeRef) };
            return labels;
        }
        let count = unsafe { CFArrayGetCount(displays as CFArrayRef) }.max(0);
        let key_spaces = unsafe { cfstr("Spaces") };
        let key_id = unsafe { cfstr("ManagedSpaceID") };
        let key_type = unsafe { cfstr("type") };
        for index in 0..count {
            let display =
                unsafe { CFArrayGetValueAtIndex(displays as CFArrayRef, index) as CFDictionaryRef };
            if display.is_null() {
                continue;
            }
            let Some(key_spaces) = key_spaces else {
                continue;
            };
            let spaces_value = unsafe { CFDictionaryGetValue(display, key_spaces) };
            if spaces_value.is_null()
                || unsafe { CFGetTypeID(spaces_value) } != unsafe { CFArrayGetTypeID() }
            {
                continue;
            }
            let spaces_count = unsafe { CFArrayGetCount(spaces_value as CFArrayRef) }.max(0);
            let mut ordinal = 0usize;
            let mut display_spaces: Vec<(i64, usize)> = Vec::new();
            for space_index in 0..spaces_count {
                let space = unsafe {
                    CFArrayGetValueAtIndex(spaces_value as CFArrayRef, space_index)
                        as CFDictionaryRef
                };
                if space.is_null() {
                    continue;
                }
                let mut type_value = 0i64;
                if let Some(key_type) = key_type {
                    let value = unsafe { CFDictionaryGetValue(space, key_type) };
                    if !value.is_null()
                        && unsafe { CFGetTypeID(value) } == unsafe { CFNumberGetTypeID() }
                    {
                        let mut tmp = 0i64;
                        if unsafe {
                            CFNumberGetValue(
                                value as CFNumberRef,
                                CF_NUMBER_SINT64,
                                &mut tmp as *mut i64 as *mut c_void,
                            )
                        } != 0
                        {
                            type_value = tmp;
                        }
                    }
                }
                if type_value != 0 {
                    continue;
                }
                let Some(key_id) = key_id else {
                    continue;
                };
                let value = unsafe { CFDictionaryGetValue(space, key_id) };
                if value.is_null()
                    || unsafe { CFGetTypeID(value) } != unsafe { CFNumberGetTypeID() }
                {
                    continue;
                }
                let mut id = 0i64;
                if unsafe {
                    CFNumberGetValue(
                        value as CFNumberRef,
                        CF_NUMBER_SINT64,
                        &mut id as *mut i64 as *mut c_void,
                    )
                } != 0
                {
                    ordinal += 1;
                    display_spaces.push((id, ordinal));
                }
            }
            let multiple = display_spaces.len() > 1;
            for (id, ordinal) in display_spaces {
                let label = if multiple {
                    format!("桌面 {ordinal}")
                } else {
                    String::new()
                };
                labels.insert(id, label);
            }
        }
        unsafe { CFRelease(displays as CFTypeRef) };
        labels
    }

    unsafe fn window_space(
        labels: &HashMap<i64, String>,
        window_id: u32,
    ) -> Option<(String, String)> {
        let cgs = cgs()?;
        let number = unsafe {
            CFNumberCreate(
                ptr::null(),
                CF_NUMBER_SINT64 as i64,
                &(window_id as i64) as *const i64 as *const c_void,
            )
        };
        if number.is_null() {
            return None;
        }
        let values = [number];
        let array = unsafe {
            CFArrayCreate(
                ptr::null(),
                values.as_ptr(),
                1,
                &kCFTypeArrayCallBacks as *const u8 as *const c_void,
            )
        };
        unsafe { CFRelease(number) };
        if array.is_null() {
            return None;
        }
        let result = unsafe { (cgs.spaces_for_windows)(cgs.connection_id, 7, array) };
        unsafe { CFRelease(array) };
        if result.is_null() {
            return None;
        }
        let result_ref = result as CFTypeRef;
        let mut found = None;
        if unsafe { CFGetTypeID(result_ref) } == unsafe { CFArrayGetTypeID() } {
            let count = unsafe { CFArrayGetCount(result as CFArrayRef) }.max(0);
            for index in 0..count {
                let item = unsafe { CFArrayGetValueAtIndex(result as CFArrayRef, index) };
                if item.is_null()
                    || unsafe { CFGetTypeID(item as CFTypeRef) } != unsafe { CFNumberGetTypeID() }
                {
                    continue;
                }
                let mut id = 0i64;
                if unsafe {
                    CFNumberGetValue(
                        item as CFNumberRef,
                        CF_NUMBER_SINT64,
                        &mut id as *mut i64 as *mut c_void,
                    )
                } != 0
                {
                    let label = labels
                        .get(&id)
                        .cloned()
                        .unwrap_or_else(|| "其他桌面".to_string());
                    found = Some((id.to_string(), label));
                    break;
                }
            }
        }
        unsafe { CFRelease(result_ref) };
        found
    }

    fn running_regular_apps() -> Vec<(i32, String, String)> {
        let workspace = NSWorkspace::sharedWorkspace();
        let apps = workspace.runningApplications();
        let mut out = Vec::new();
        for app in apps.iter() {
            if app.activationPolicy() != NSApplicationActivationPolicy::Regular {
                continue;
            }
            let pid = app.processIdentifier();
            if pid <= 0 || pid == std::process::id() as i32 {
                continue;
            }
            let name = app
                .localizedName()
                .map(|value| value.to_string())
                .unwrap_or_default();
            let bundle = app.bundleIdentifier().map(|value| value.to_string());
            let app_id = bundle
                .filter(|value| !value.is_empty())
                .or_else(|| {
                    if name.is_empty() {
                        None
                    } else {
                        Some(format!("name:{name}"))
                    }
                })
                .unwrap_or_else(|| format!("pid:{pid}"));
            let app_name = if name.is_empty() {
                app_id.clone()
            } else {
                name
            };
            out.push((pid, app_id, app_name));
        }
        out
    }

    pub(crate) struct SystemWindowSource {
        zoomed: Mutex<HashMap<String, SavedFrame>>,
        spaces: Mutex<Option<HashMap<i64, String>>>,
        window_spaces: Mutex<HashMap<u32, Option<(String, String)>>>,
        window_roles: Mutex<HashMap<u32, bool>>,
        screens_cache: Mutex<Option<Vec<Screen>>>,
        space_dirty: Arc<AtomicBool>,
        screens_dirty: Arc<AtomicBool>,
    }

    impl SystemWindowSource {
        pub(crate) fn new() -> Self {
            Self {
                zoomed: Mutex::new(HashMap::new()),
                spaces: Mutex::new(None),
                window_spaces: Mutex::new(HashMap::new()),
                window_roles: Mutex::new(HashMap::new()),
                screens_cache: Mutex::new(None),
                space_dirty: Arc::new(AtomicBool::new(true)),
                screens_dirty: Arc::new(AtomicBool::new(true)),
            }
        }

        fn find_window(
            &self,
            id: &str,
        ) -> Result<(i32, AXUIElementRef, AXUIElementRef), WindowActionError> {
            let wanted: u32 = id.parse().map_err(|_| WindowActionError::NotFound)?;
            for (pid, _, _) in running_regular_apps() {
                let (app, windows) = unsafe { window_children(pid) };
                if app.is_null() {
                    continue;
                }
                let mut found = None;
                for window in &windows {
                    if unsafe { window_id(*window) } == Some(wanted) {
                        found = Some(unsafe { CFRetain(*window as CFTypeRef) } as AXUIElementRef);
                        break;
                    }
                }
                for item in windows {
                    unsafe { CFRelease(item as CFTypeRef) };
                }
                if let Some(window) = found {
                    return Ok((pid, app, window));
                }
                unsafe { CFRelease(app as CFTypeRef) };
            }
            Err(WindowActionError::NotFound)
        }

        #[allow(clippy::redundant_closure_call)]
        fn focus_impl(&self, id: &str) -> Result<(), WindowActionError> {
            use std::process::{Command, Stdio};
            use std::time::{Duration, Instant};

            let (pid, app_ref, window) = self.find_window(id)?;
            let result: Result<(), WindowActionError> = (|| {
                let workspace = NSWorkspace::sharedWorkspace();
                let apps = workspace.runningApplications();
                let running = apps.iter().find(|app| app.processIdentifier() == pid);
                let bundle_id = running
                    .as_ref()
                    .and_then(|app| app.bundleIdentifier())
                    .map(|value| value.to_string());

                unsafe {
                    set_ax_bool(app_ref, "AXFrontmost", true);
                    set_ax_bool(window, "AXMinimized", false);
                    set_ax_bool(window, "AXMain", true);
                    set_ax_bool(window, "AXFocused", true);
                }
                if let Some(action) = unsafe { cfstr("AXRaise") } {
                    let _ = unsafe { AXUIElementPerformAction(window, action) };
                }

                if let Some(app) = &running {
                    let _ = app.unhide();
                }
                if let Some(bundle_id) = bundle_id.as_deref() {
                    let _ = Command::new("/usr/bin/open")
                        .args(["-b", bundle_id])
                        .stdin(Stdio::null())
                        .stdout(Stdio::null())
                        .stderr(Stdio::null())
                        .status();
                } else if let Some(app) = &running {
                    let _ =
                        app.activateWithOptions(NSApplicationActivationOptions::ActivateAllWindows);
                }

                let deadline = Instant::now() + Duration::from_millis(1200);
                let mut frontmost = false;
                while Instant::now() < deadline {
                    if NSWorkspace::sharedWorkspace()
                        .frontmostApplication()
                        .is_some_and(|app| app.processIdentifier() == pid)
                    {
                        frontmost = true;
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(25));
                }
                if !frontmost {
                    return Err(WindowActionError::FocusFailed(
                        "macOS did not activate the window's application".to_string(),
                    ));
                }

                unsafe {
                    set_ax_bool(window, "AXMinimized", false);
                    set_ax_bool(window, "AXMain", true);
                    set_ax_bool(window, "AXFocused", true);
                }
                let raised = if let Some(action) = unsafe { cfstr("AXRaise") } {
                    unsafe { AXUIElementPerformAction(window, action) == 0 }
                } else {
                    false
                };

                let key_deadline = Instant::now() + Duration::from_millis(500);
                let mut focused = false;
                while Instant::now() < key_deadline {
                    if unsafe { ax_bool(window, "AXFocused") }.unwrap_or(false)
                        || unsafe { ax_bool(window, "AXMain") }.unwrap_or(false)
                    {
                        focused = true;
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(25));
                }
                if raised || focused {
                    Ok(())
                } else {
                    Err(WindowActionError::FocusFailed(
                        "macOS rejected the window raise".to_string(),
                    ))
                }
            })();
            unsafe {
                CFRelease(window as CFTypeRef);
                CFRelease(app_ref as CFTypeRef);
            }
            result
        }

        #[allow(clippy::redundant_closure_call)]
        fn toggle_zoom_impl(&self, id: &str) -> Result<(), WindowActionError> {
            let (_pid, app_ref, window) = self.find_window(id)?;
            let result: Result<(), WindowActionError> = (|| {
                let Some(rect) = (unsafe { window_rect(window) }) else {
                    return Err(WindowActionError::ZoomFailed(
                        "Window geometry is unavailable".to_string(),
                    ));
                };
                let screens = screens();
                let Some(screen) = screen_for_rect(&screens, rect) else {
                    return Err(WindowActionError::ZoomFailed(
                        "No display found for the window".to_string(),
                    ));
                };
                let primary = primary_height(&screens);
                let saved = self
                    .zoomed
                    .lock()
                    .unwrap_or_else(|error| error.into_inner())
                    .get(id)
                    .cloned();
                if let Some(saved) = saved {
                    let pos = CGPoint {
                        x: saved.x,
                        y: saved.y,
                    };
                    let size = CGSize {
                        width: saved.w,
                        height: saved.h,
                    };
                    let ok = unsafe {
                        set_ax_point(window, "AXPosition", pos)
                            && set_ax_size(window, "AXSize", size)
                    };
                    if !ok {
                        return Err(WindowActionError::ZoomFailed(
                            "macOS rejected restoring the window frame".to_string(),
                        ));
                    }
                    self.zoomed
                        .lock()
                        .unwrap_or_else(|error| error.into_inner())
                        .remove(id);
                    return Ok(());
                }
                let visible = visible_top_left(&screen, primary);
                let previous = SavedFrame {
                    x: rect.origin.x,
                    y: rect.origin.y,
                    w: rect.size.width,
                    h: rect.size.height,
                };
                let pos = CGPoint {
                    x: visible.origin.x,
                    y: visible.origin.y,
                };
                let size = CGSize {
                    width: visible.size.width,
                    height: visible.size.height,
                };
                let ok = unsafe {
                    set_ax_point(window, "AXPosition", pos) && set_ax_size(window, "AXSize", size)
                };
                if !ok {
                    return Err(WindowActionError::ZoomFailed(
                        "macOS rejected maximizing the window".to_string(),
                    ));
                }
                self.zoomed
                    .lock()
                    .unwrap_or_else(|error| error.into_inner())
                    .insert(id.to_string(), previous);
                Ok(())
            })();
            unsafe {
                CFRelease(window as CFTypeRef);
                CFRelease(app_ref as CFTypeRef);
            }
            result
        }
    }

    impl WindowSource for SystemWindowSource {
        fn is_locked(&self) -> bool {
            screen_locked()
        }

        fn read(&self) -> Result<Vec<RawWindow>, WindowReadError> {
            if screen_locked() {
                return Err(WindowReadError::Locked);
            }
            if unsafe { AXIsProcessTrusted() } == 0 {
                return Err(WindowReadError::AccessibilityMissing);
            }
            if self.screens_dirty.swap(false, Ordering::SeqCst) {
                self.screens_cache
                    .lock()
                    .unwrap_or_else(|error| error.into_inner())
                    .take();
            }
            let screens = {
                let mut cache = self
                    .screens_cache
                    .lock()
                    .unwrap_or_else(|error| error.into_inner());
                if cache.is_none() {
                    *cache = Some(screens());
                }
                cache.clone().unwrap_or_default()
            };
            if self.space_dirty.swap(false, Ordering::SeqCst) {
                self.spaces
                    .lock()
                    .unwrap_or_else(|error| error.into_inner())
                    .take();
                self.window_spaces
                    .lock()
                    .unwrap_or_else(|error| error.into_inner())
                    .clear();
            }
            let labels = {
                let mut spaces = self
                    .spaces
                    .lock()
                    .unwrap_or_else(|error| error.into_inner());
                if spaces.is_none() {
                    *spaces = Some(unsafe { parse_space_labels() });
                }
                spaces.clone().unwrap_or_default()
            };
            let mut window_spaces = self
                .window_spaces
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            let mut seen_wids: HashSet<u32> = HashSet::new();
            let frontmost_pid = NSWorkspace::sharedWorkspace()
                .frontmostApplication()
                .map(|app| app.processIdentifier());
            let mut window_roles = self
                .window_roles
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            let mut windows = Vec::new();
            let mut current_id: Option<String> = None;
            let mut seen_ids: HashSet<String> = HashSet::new();

            for (pid, app_id, app_name) in running_regular_apps() {
                let (app_ref, app_windows) = unsafe { window_children(pid) };
                if app_ref.is_null() {
                    continue;
                }
                let mut focused_here: Option<String> = None;
                let mut main_here: Option<String> = None;
                let is_frontmost_app = frontmost_pid == Some(pid);
                for element in &app_windows {
                    let Some(wid) = (unsafe { window_id(*element) }) else {
                        continue;
                    };
                    let valid_window = match window_roles.get(&wid) {
                        Some(valid) => *valid,
                        None => {
                            let valid = unsafe { ax_string(*element, "AXRole") }
                                .as_deref()
                                .is_none_or(|role| role == "AXWindow")
                                && unsafe { ax_string(*element, "AXSubrole") }.as_deref()
                                    != Some("AXSystemDialog");
                            window_roles.insert(wid, valid);
                            valid
                        }
                    };
                    if !valid_window {
                        continue;
                    }
                    let id = wid.to_string();
                    if !seen_ids.insert(id.clone()) {
                        continue;
                    }
                    let rect = unsafe { window_rect(*element) };
                    if let Some(rect) = rect
                        && (rect.size.width < 40.0 || rect.size.height < 30.0)
                    {
                        continue;
                    }
                    let title = unsafe { ax_string(*element, "AXTitle") }.unwrap_or_default();
                    let (display_id, display) =
                        match rect.and_then(|r| screen_for_rect(&screens, r)) {
                            Some(screen) => (screen.id.to_string(), screen.name.clone()),
                            None => {
                                let screen = screens.first();
                                (
                                    screen
                                        .map(|s| s.id.to_string())
                                        .unwrap_or_else(|| "0".to_string()),
                                    screen
                                        .map(|s| s.name.clone())
                                        .unwrap_or_else(|| "显示器".to_string()),
                                )
                            }
                        };
                    seen_wids.insert(wid);
                    let cached_space = if let Some(cached) = window_spaces.get(&wid) {
                        cached.clone()
                    } else {
                        let computed = unsafe { window_space(&labels, wid) };
                        window_spaces.insert(wid, computed.clone());
                        computed
                    };
                    let (space_id, space) = cached_space
                        .map(|(id, label)| (Some(id), Some(label)))
                        .unwrap_or((None, None));
                    let (focused, main) = if is_frontmost_app {
                        let focused = unsafe { ax_bool(*element, "AXFocused") }.unwrap_or(false);
                        let main = unsafe { ax_bool(*element, "AXMain") }.unwrap_or(false);
                        if focused {
                            focused_here = Some(id.clone());
                        }
                        if main {
                            main_here = Some(id.clone());
                        }
                        (focused, main)
                    } else {
                        (false, false)
                    };
                    let zoomed = self
                        .zoomed
                        .lock()
                        .unwrap_or_else(|error| error.into_inner())
                        .contains_key(&id);
                    let current = is_frontmost_app && current_id.is_none() && (focused || main);
                    if current {
                        current_id = Some(id.clone());
                    }
                    windows.push(RawWindow {
                        id,
                        app_id: app_id.clone(),
                        app: app_name.clone(),
                        title,
                        display_id,
                        display,
                        space_id,
                        space,
                        current,
                        zoomed,
                    });
                }
                if is_frontmost_app
                    && current_id.is_none()
                    && let Some(chosen) = focused_here.or(main_here)
                {
                    if let Some(window) = windows.iter_mut().find(|w| w.id == chosen) {
                        window.current = true;
                    }
                    current_id = Some(chosen);
                }
                for item in app_windows {
                    unsafe { CFRelease(item as CFTypeRef) };
                }
                unsafe { CFRelease(app_ref as CFTypeRef) };
            }

            window_spaces.retain(|id, _| seen_wids.contains(id));
            window_roles.retain(|id, _| seen_wids.contains(id));
            drop(window_spaces);
            drop(window_roles);
            {
                let mut zoomed = self
                    .zoomed
                    .lock()
                    .unwrap_or_else(|error| error.into_inner());
                zoomed.retain(|id, _| seen_ids.contains(id));
            }
            Ok(windows)
        }

        fn focus(&self, id: &str) -> Result<(), WindowActionError> {
            self.focus_impl(id)
        }

        fn toggle_zoom(&self, id: &str) -> Result<(), WindowActionError> {
            self.toggle_zoom_impl(id)
        }

        fn clear_caches(&self) {
            self.zoomed
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .clear();
            self.spaces
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .take();
            self.window_spaces
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .clear();
            self.window_roles
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .clear();
            self.screens_cache
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .take();
            self.space_dirty.store(true, Ordering::SeqCst);
            self.screens_dirty.store(true, Ordering::SeqCst);
        }

        fn watch(&self, wake: WindowWake) -> Box<dyn WindowWatchHandle> {
            let stop = Arc::new(AtomicBool::new(false));
            let thread_stop = Arc::clone(&stop);
            let space_dirty = Arc::clone(&self.space_dirty);
            let screens_dirty = Arc::clone(&self.screens_dirty);
            let _ = thread::Builder::new()
                .name("cursordrop-windows-watch".to_string())
                .spawn(move || watch_thread(wake, thread_stop, space_dirty, screens_dirty));
            Box::new(StopHandle { stop })
        }
    }

    struct AxCtx {
        wake: WindowWake,
    }

    unsafe extern "C" fn ax_callback(
        _observer: AXObserverRef,
        element: AXUIElementRef,
        notification: CFStringRef,
        refcon: *mut c_void,
    ) {
        if refcon.is_null() || notification.is_null() {
            return;
        }
        let Some(name) = (unsafe { cf_string_value(notification) }) else {
            return;
        };
        let role = unsafe { ax_string(element, "AXRole") };
        let relevant = match name.as_str() {
            "AXFocusedWindowChanged" | "AXMainWindowChanged" | "AXWindowCreated" => {
                matches!(role.as_deref(), Some("AXWindow" | "AXApplication"))
            }
            "AXTitleChanged"
            | "AXWindowMoved"
            | "AXWindowResized"
            | "AXWindowMiniaturized"
            | "AXWindowDeminiaturized" => role.as_deref() == Some("AXWindow"),
            "AXApplicationHidden" | "AXApplicationShown" => {
                role.as_deref() == Some("AXApplication")
            }
            _ => false,
        };
        if relevant {
            let ctx = unsafe { &*(refcon as *const AxCtx) };
            (ctx.wake)();
        }
    }

    fn create_observer(pid: i32, run_loop: *mut c_void, ctx: &Arc<AxCtx>) -> AXObserverRef {
        if pid <= 0 || pid == std::process::id() as i32 {
            return ptr::null_mut();
        }
        let mut observer: AXObserverRef = ptr::null_mut();
        let error = unsafe { AXObserverCreate(pid, ax_callback, &mut observer) };
        if error != 0 || observer.is_null() {
            return ptr::null_mut();
        }
        let app = unsafe { AXUIElementCreateApplication(pid) };
        if app.is_null() {
            unsafe { CFRelease(observer as CFTypeRef) };
            return ptr::null_mut();
        }
        let refcon = Arc::as_ptr(ctx) as *mut c_void;
        for name in [
            "AXWindowCreated",
            "AXTitleChanged",
            "AXFocusedWindowChanged",
            "AXMainWindowChanged",
            "AXWindowMiniaturized",
            "AXWindowDeminiaturized",
            "AXWindowMoved",
            "AXWindowResized",
            "AXApplicationHidden",
            "AXApplicationShown",
        ] {
            if let Some(notification) = unsafe { cfstr(name) } {
                unsafe {
                    AXObserverAddNotification(observer, app, notification, refcon);
                }
            }
        }
        unsafe { CFRelease(app as CFTypeRef) };
        let source = unsafe { AXObserverGetRunLoopSource(observer) };
        if source.is_null() {
            unsafe { CFRelease(observer as CFTypeRef) };
            return ptr::null_mut();
        }
        unsafe { CFRunLoopAddSource(run_loop, source, kCFRunLoopDefaultMode) };
        observer
    }

    fn release_observer(observer: &mut AXObserverRef, run_loop: *mut c_void) {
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

    fn watch_thread(
        wake: WindowWake,
        stop: Arc<AtomicBool>,
        space_dirty: Arc<AtomicBool>,
        screens_dirty: Arc<AtomicBool>,
    ) {
        let run_loop = unsafe { CFRunLoopGetCurrent() };
        let ctx = Arc::new(AxCtx {
            wake: Arc::clone(&wake),
        });
        let observers_dirty = Arc::new(AtomicBool::new(true));
        let mut observers: HashMap<i32, AXObserverRef> = HashMap::new();
        let mut tokens_workspace: Vec<Retained<ProtocolObject<dyn NSObjectProtocol>>> = Vec::new();
        let mut tokens_default: Vec<Retained<ProtocolObject<dyn NSObjectProtocol>>> = Vec::new();

        let workspace_center = NSWorkspace::sharedWorkspace().notificationCenter();
        let default_center = NSNotificationCenter::defaultCenter();
        let workspace_names: Vec<&'static NSString> = unsafe {
            vec![
                NSWorkspaceDidLaunchApplicationNotification,
                NSWorkspaceDidTerminateApplicationNotification,
                NSWorkspaceDidActivateApplicationNotification,
                NSWorkspaceDidDeactivateApplicationNotification,
                NSWorkspaceDidHideApplicationNotification,
                NSWorkspaceDidUnhideApplicationNotification,
                NSWorkspaceActiveSpaceDidChangeNotification,
                NSWorkspaceDidWakeNotification,
                NSWorkspaceScreensDidWakeNotification,
                NSWorkspaceScreensDidSleepNotification,
            ]
        };
        for name in workspace_names {
            let wake_closure = Arc::clone(&wake);
            let dirty = Arc::clone(&observers_dirty);
            let space_dirty = Arc::clone(&space_dirty);
            let is_space_change =
                std::ptr::eq(name, unsafe { NSWorkspaceActiveSpaceDidChangeNotification });
            let block = RcBlock::new(move |_note: std::ptr::NonNull<NSNotification>| {
                dirty.store(true, Ordering::SeqCst);
                if is_space_change {
                    space_dirty.store(true, Ordering::SeqCst);
                }
                (wake_closure)();
            });
            let token = unsafe {
                workspace_center.addObserverForName_object_queue_usingBlock(
                    Some(name),
                    None,
                    None,
                    &block,
                )
            };
            tokens_workspace.push(token);
        }
        {
            let wake_closure = Arc::clone(&wake);
            let dirty = Arc::clone(&observers_dirty);
            let screens_dirty = Arc::clone(&screens_dirty);
            let block = RcBlock::new(move |_note: std::ptr::NonNull<NSNotification>| {
                dirty.store(true, Ordering::SeqCst);
                screens_dirty.store(true, Ordering::SeqCst);
                (wake_closure)();
            });
            let token = unsafe {
                default_center.addObserverForName_object_queue_usingBlock(
                    Some(NSApplicationDidChangeScreenParametersNotification),
                    None,
                    None,
                    &block,
                )
            };
            tokens_default.push(token);
        }

        let mut was_locked = screen_locked();
        while !stop.load(Ordering::SeqCst) {
            let locked = screen_locked();
            if locked != was_locked {
                was_locked = locked;
                (wake)();
            }
            if observers_dirty.swap(false, Ordering::SeqCst) && unsafe { AXIsProcessTrusted() } != 0
            {
                let pids: HashSet<i32> = running_regular_apps()
                    .into_iter()
                    .map(|(pid, _, _)| pid)
                    .collect();
                let stale: Vec<i32> = observers
                    .keys()
                    .cloned()
                    .filter(|pid| !pids.contains(pid))
                    .collect();
                for pid in stale {
                    if let Some(mut observer) = observers.remove(&pid) {
                        release_observer(&mut observer, run_loop);
                    }
                }
                for pid in pids {
                    if let std::collections::hash_map::Entry::Vacant(entry) = observers.entry(pid) {
                        let observer = create_observer(pid, run_loop, &ctx);
                        if !observer.is_null() {
                            entry.insert(observer);
                        }
                    }
                }
            }
            unsafe { CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.5, 0) };
        }

        for (_, mut observer) in observers {
            release_observer(&mut observer, run_loop);
        }
        for token in tokens_workspace {
            unsafe { workspace_center.removeObserver(AsRef::<AnyObject>::as_ref(&token)) };
        }
        for token in tokens_default {
            unsafe { default_center.removeObserver(AsRef::<AnyObject>::as_ref(&token)) };
        }
    }
}

#[cfg(target_os = "windows")]
mod windows_impl {
    use super::*;
    use std::collections::HashSet;
    use std::ffi::c_void;
    use std::ptr;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::thread;

    use windows_sys::Win32::Foundation::{CloseHandle, HWND, LPARAM};
    use windows_sys::Win32::Graphics::Dwm::{DWMWA_CLOAKED, DwmGetWindowAttribute};
    use windows_sys::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MONITORINFOEXW, MonitorFromWindow,
    };
    use windows_sys::Win32::System::RemoteDesktop::{
        WTS_CURRENT_SERVER_HANDLE, WTS_CURRENT_SESSION, WTS_SESSIONSTATE_LOCK, WTSFreeMemory,
        WTSINFOEXW, WTSQuerySessionInformationW, WTSSessionInfoEx,
    };
    use windows_sys::Win32::System::Threading::{
        AttachThreadInput, GetCurrentThreadId, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
        QueryFullProcessImageNameW,
    };
    use windows_sys::Win32::UI::Accessibility::{HWINEVENTHOOK, SetWinEventHook, UnhookWinEvent};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        BringWindowToTop, DispatchMessageW, EVENT_OBJECT_CLOAKED, EVENT_OBJECT_CREATE,
        EVENT_OBJECT_DESTROY, EVENT_OBJECT_HIDE, EVENT_OBJECT_NAMECHANGE, EVENT_OBJECT_SHOW,
        EVENT_OBJECT_UNCLOAKED, EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_MINIMIZEEND,
        EVENT_SYSTEM_MINIMIZESTART, EnumChildWindows, EnumWindows, GW_OWNER, GWL_EXSTYLE,
        GetClassNameW, GetForegroundWindow, GetWindow, GetWindowLongW, GetWindowTextLengthW,
        GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindowVisible, IsZoomed, MSG,
        MsgWaitForMultipleObjects, PM_REMOVE, PeekMessageW, QS_ALLINPUT, SW_MAXIMIZE, SW_RESTORE,
        SW_SHOW, SetForegroundWindow, ShowWindow, WINEVENT_OUTOFCONTEXT, WS_EX_APPWINDOW,
        WS_EX_TOOLWINDOW,
    };
    use windows_sys::core::BOOL;

    fn wide_string(buffer: &[u16]) -> String {
        let end = buffer.iter().position(|c| *c == 0).unwrap_or(buffer.len());
        String::from_utf16_lossy(&buffer[..end])
    }

    fn window_title(hwnd: HWND) -> String {
        let length = unsafe { GetWindowTextLengthW(hwnd) };
        if length <= 0 {
            return String::new();
        }
        let mut buffer = vec![0u16; (length + 1) as usize];
        let written = unsafe { GetWindowTextW(hwnd, buffer.as_mut_ptr(), buffer.len() as i32) };
        if written <= 0 {
            String::new()
        } else {
            String::from_utf16_lossy(&buffer[..written as usize])
        }
    }

    fn class_name(hwnd: HWND) -> String {
        let mut buffer = vec![0u16; 256];
        let written = unsafe { GetClassNameW(hwnd, buffer.as_mut_ptr(), buffer.len() as i32) };
        if written <= 0 {
            String::new()
        } else {
            String::from_utf16_lossy(&buffer[..written as usize])
        }
    }

    fn process_path(pid: u32) -> Option<String> {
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
            None
        } else {
            Some(String::from_utf16_lossy(&buffer[..size as usize]))
        }
    }

    fn file_name(path: &str) -> &str {
        path.rsplit(['\\', '/']).next().unwrap_or(path)
    }

    fn file_stem(path: &str) -> String {
        let name = file_name(path);
        let bytes = name.as_bytes();
        if bytes.len() >= 4 && bytes[bytes.len() - 4..].eq_ignore_ascii_case(b".exe") {
            name.get(..name.len() - 4).unwrap_or(name).to_string()
        } else {
            name.to_string()
        }
    }

    unsafe extern "system" fn child_callback(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let found = unsafe { &mut *(lparam as *mut Option<u32>) };
        if class_name(hwnd) == "Windows.UI.Core.CoreWindow" {
            let mut pid = 0u32;
            unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
            if pid != 0 {
                *found = Some(pid);
                return 0;
            }
        }
        1
    }

    fn resolve_process(hwnd: HWND) -> Option<(String, String)> {
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
        if pid == 0 || pid == std::process::id() {
            return None;
        }
        let mut path = process_path(pid)?;
        if file_name(&path).eq_ignore_ascii_case("ApplicationFrameHost.exe") {
            let mut child_pid: Option<u32> = None;
            unsafe {
                EnumChildWindows(
                    hwnd,
                    Some(child_callback),
                    &mut child_pid as *mut Option<u32> as LPARAM,
                );
            }
            if let Some(child_pid) = child_pid
                && let Some(child_path) = process_path(child_pid)
            {
                path = child_path;
            }
        }
        let app_name = file_stem(&path);
        Some((path, app_name))
    }

    fn hwnd_id(hwnd: HWND) -> String {
        format!("{:x}", hwnd as usize)
    }

    unsafe extern "system" fn enum_callback(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let list = unsafe { &mut *(lparam as *mut Vec<HWND>) };
        list.push(hwnd);
        1
    }

    fn all_windows() -> Vec<HWND> {
        let mut list: Vec<HWND> = Vec::new();
        unsafe {
            EnumWindows(Some(enum_callback), &mut list as *mut Vec<HWND> as LPARAM);
        }
        list
    }

    fn session_locked() -> bool {
        let mut buffer: *mut u16 = ptr::null_mut();
        let mut bytes = 0u32;
        let ok = unsafe {
            WTSQuerySessionInformationW(
                WTS_CURRENT_SERVER_HANDLE,
                WTS_CURRENT_SESSION,
                WTSSessionInfoEx,
                &mut buffer,
                &mut bytes,
            )
        };
        if ok == 0 || buffer.is_null() || (bytes as usize) < std::mem::size_of::<WTSINFOEXW>() {
            if !buffer.is_null() {
                unsafe { WTSFreeMemory(buffer as *mut c_void) };
            }
            return false;
        }
        let info = unsafe { &*(buffer as *const WTSINFOEXW) };
        let flags = if info.Level == 1 {
            Some(unsafe { info.Data.WTSInfoExLevel1.SessionFlags })
        } else {
            None
        };
        let locked = flags == Some(WTS_SESSIONSTATE_LOCK as i32);
        unsafe { WTSFreeMemory(buffer as *mut c_void) };
        locked
    }

    fn cloaked(hwnd: HWND) -> bool {
        let mut value = 0u32;
        let hr = unsafe {
            DwmGetWindowAttribute(
                hwnd,
                DWMWA_CLOAKED as u32,
                &mut value as *mut u32 as *mut c_void,
                std::mem::size_of::<u32>() as u32,
            )
        };
        hr >= 0 && value != 0
    }

    fn display_info(hwnd: HWND) -> (String, String) {
        let monitor = unsafe { MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST) };
        if monitor.is_null() {
            return ("0".to_string(), "显示器".to_string());
        }
        let mut info: MONITORINFOEXW = unsafe { std::mem::zeroed() };
        info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        let ok = unsafe {
            GetMonitorInfoW(
                monitor,
                &mut info as *mut MONITORINFOEXW as *mut MONITORINFO,
            )
        };
        if ok == 0 {
            return ("0".to_string(), "显示器".to_string());
        }
        let device = wide_string(&info.szDevice);
        let id = if device.is_empty() {
            "0".to_string()
        } else {
            device.clone()
        };
        let digits: String = device
            .chars()
            .rev()
            .take_while(|ch| ch.is_ascii_digit())
            .collect();
        let name = if digits.is_empty() {
            "显示器".to_string()
        } else {
            format!("显示器 {}", digits.chars().rev().collect::<String>())
        };
        (id, name)
    }

    fn is_candidate(hwnd: HWND) -> bool {
        if hwnd.is_null() {
            return false;
        }
        let title = window_title(hwnd);
        if title.is_empty() {
            return false;
        }
        if unsafe { IsWindowVisible(hwnd) } == 0 && unsafe { IsIconic(hwnd) } == 0 {
            return false;
        }
        let exstyle = unsafe { GetWindowLongW(hwnd, GWL_EXSTYLE) } as u32;
        let owner = unsafe { GetWindow(hwnd, GW_OWNER) };
        let app_window = exstyle & WS_EX_APPWINDOW != 0;
        if !owner.is_null() && !app_window {
            return false;
        }
        if exstyle & WS_EX_TOOLWINDOW != 0 && !app_window {
            return false;
        }
        let class = class_name(hwnd);
        if matches!(
            class.as_str(),
            "Progman"
                | "WorkerW"
                | "Shell_TrayWnd"
                | "Shell_SecondaryTrayWnd"
                | "Windows.UI.Core.CoreWindow"
        ) {
            return false;
        }
        if cloaked(hwnd) {
            return false;
        }
        true
    }

    pub(crate) struct SystemWindowSource;

    impl SystemWindowSource {
        pub(crate) fn new() -> Self {
            Self
        }

        fn find_window(&self, id: &str) -> Option<HWND> {
            all_windows()
                .into_iter()
                .find(|hwnd| hwnd_id(*hwnd) == id && is_candidate(*hwnd))
        }
    }

    impl WindowSource for SystemWindowSource {
        fn is_locked(&self) -> bool {
            session_locked()
        }

        fn read(&self) -> Result<Vec<RawWindow>, WindowReadError> {
            if session_locked() {
                return Err(WindowReadError::Locked);
            }
            let foreground = unsafe { GetForegroundWindow() };
            let mut out = Vec::new();
            let mut seen = HashSet::new();
            for hwnd in all_windows() {
                if !is_candidate(hwnd) {
                    continue;
                }
                let Some((path, app_name)) = resolve_process(hwnd) else {
                    continue;
                };
                let id = hwnd_id(hwnd);
                if !seen.insert(id.clone()) {
                    continue;
                }
                let (display_id, display) = display_info(hwnd);
                out.push(RawWindow {
                    id,
                    app_id: path,
                    app: app_name,
                    title: window_title(hwnd),
                    display_id,
                    display,
                    space_id: None,
                    space: None,
                    current: hwnd == foreground,
                    zoomed: unsafe { IsZoomed(hwnd) } != 0,
                });
            }
            Ok(out)
        }

        fn focus(&self, id: &str) -> Result<(), WindowActionError> {
            let hwnd = self.find_window(id).ok_or(WindowActionError::NotFound)?;
            unsafe {
                if IsIconic(hwnd) != 0 {
                    ShowWindow(hwnd, SW_RESTORE);
                } else {
                    ShowWindow(hwnd, SW_SHOW);
                }
                let foreground = GetForegroundWindow();
                let foreground_thread = if foreground.is_null() {
                    0
                } else {
                    GetWindowThreadProcessId(foreground, ptr::null_mut())
                };
                let current_thread = GetCurrentThreadId();
                let attached = foreground_thread != 0
                    && foreground_thread != current_thread
                    && AttachThreadInput(current_thread, foreground_thread, 1) != 0;
                BringWindowToTop(hwnd);
                SetForegroundWindow(hwnd);
                if attached {
                    AttachThreadInput(current_thread, foreground_thread, 0);
                }
                if GetForegroundWindow() == hwnd {
                    Ok(())
                } else {
                    Err(WindowActionError::FocusFailed(
                        "Windows did not bring the window to the foreground".to_string(),
                    ))
                }
            }
        }

        fn toggle_zoom(&self, id: &str) -> Result<(), WindowActionError> {
            let hwnd = self.find_window(id).ok_or(WindowActionError::NotFound)?;
            unsafe {
                let want_zoomed = IsZoomed(hwnd) == 0;
                if want_zoomed {
                    ShowWindow(hwnd, SW_MAXIMIZE);
                } else {
                    ShowWindow(hwnd, SW_RESTORE);
                }
                if (IsZoomed(hwnd) != 0) == want_zoomed {
                    Ok(())
                } else {
                    Err(WindowActionError::ZoomFailed(
                        "Windows did not toggle the window maximized state".to_string(),
                    ))
                }
            }
        }

        fn watch(&self, wake: WindowWake) -> Box<dyn WindowWatchHandle> {
            let stop = Arc::new(AtomicBool::new(false));
            let thread_stop = Arc::clone(&stop);
            let _ = thread::Builder::new()
                .name("cursordrop-windows-watch".to_string())
                .spawn(move || windows_watch_thread(wake, thread_stop));
            Box::new(StopHandle { stop })
        }
    }

    static DIRTY: AtomicBool = AtomicBool::new(false);

    unsafe extern "system" fn win_event_callback(
        _hook: HWINEVENTHOOK,
        _event: u32,
        _hwnd: HWND,
        id_object: i32,
        id_child: i32,
        _thread: u32,
        _time: u32,
    ) {
        if id_child == 0 && (id_object == 0 || id_object == -4) {
            DIRTY.store(true, Ordering::SeqCst);
        }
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

    fn windows_watch_thread(wake: WindowWake, stop: Arc<AtomicBool>) {
        let mut hooks: Vec<HWINEVENTHOOK> = Vec::new();
        let ranges = [
            (EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND),
            (EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_MINIMIZEEND),
            (EVENT_OBJECT_CREATE, EVENT_OBJECT_SHOW),
            (EVENT_OBJECT_DESTROY, EVENT_OBJECT_HIDE),
            (EVENT_OBJECT_NAMECHANGE, EVENT_OBJECT_NAMECHANGE),
            (EVENT_OBJECT_CLOAKED, EVENT_OBJECT_UNCLOAKED),
        ];
        for (min, max) in ranges {
            let hook = unsafe {
                SetWinEventHook(
                    min,
                    max,
                    ptr::null_mut(),
                    Some(win_event_callback),
                    0,
                    0,
                    WINEVENT_OUTOFCONTEXT,
                )
            };
            if !hook.is_null() {
                hooks.push(hook);
            }
        }
        let mut was_locked = session_locked();
        while !stop.load(Ordering::SeqCst) {
            pump_messages();
            let locked = session_locked();
            if locked != was_locked {
                was_locked = locked;
                (wake)();
            }
            if DIRTY.swap(false, Ordering::SeqCst) {
                (wake)();
            }
        }
        for hook in hooks {
            unsafe { UnhookWinEvent(hook) };
        }
    }
}
