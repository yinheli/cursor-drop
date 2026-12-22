use cpui::Bitmap;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PanelAnchor {
    Tray,
    TopRight,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PanelPlacement {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub anchor_x: Option<f32>,
}

pub fn anchored_x(anchor_x: Option<f32>, window_w: f32, work_x: f32, work_w: f32) -> f32 {
    let max_x = (work_x + work_w - window_w).max(work_x);
    match anchor_x {
        Some(center_x) => (center_x - window_w / 2.0).clamp(work_x, max_x),
        None => max_x,
    }
}

pub fn show_startup_error(message: &str) {
    #[cfg(target_os = "macos")]
    {
        macos::show_startup_error(message);
    }
    #[cfg(target_os = "windows")]
    {
        windows::show_startup_error(message);
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = message;
    }
}

pub fn panel_placement(window_w: f32, window_h: f32, anchor: PanelAnchor) -> PanelPlacement {
    #[cfg(target_os = "macos")]
    {
        if let Some(placed) = macos::placement(window_w, window_h, anchor) {
            return placed;
        }
    }
    #[cfg(target_os = "windows")]
    {
        if let Some(placed) = windows::placement(window_w, window_h, anchor) {
            return placed;
        }
    }
    let _ = (window_w, window_h, anchor);
    PanelPlacement {
        x: 120.0,
        y: 80.0,
        width: window_w,
        height: window_h,
        anchor_x: None,
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSAlert, NSApplication, NSApplicationActivationPolicy, NSEvent, NSScreen};
    use objc2_foundation::{NSRect, NSString};

    use super::{PanelAnchor, PanelPlacement, anchored_x};

    pub fn show_startup_error(message: &str) {
        let Some(mtm) = MainThreadMarker::new() else {
            return;
        };
        let app = NSApplication::sharedApplication(mtm);
        let _ = app.setActivationPolicy(NSApplicationActivationPolicy::Regular);
        app.finishLaunching();
        let alert = NSAlert::new(mtm);
        alert.setMessageText(&NSString::from_str("Cursor Drop"));
        alert.setInformativeText(&NSString::from_str(message));
        #[allow(deprecated)]
        app.activateIgnoringOtherApps(true);
        let _ = alert.runModal();
    }

    fn rect_fields(r: NSRect) -> (f32, f32, f32, f32) {
        let o = r.origin;
        let s = r.size;
        (o.x as f32, o.y as f32, s.width as f32, s.height as f32)
    }

    pub fn placement(window_w: f32, window_h: f32, anchor: PanelAnchor) -> Option<PanelPlacement> {
        let mtm = MainThreadMarker::new()?;
        let mouse = NSEvent::mouseLocation();
        let screens = NSScreen::screens(mtm);
        if screens.is_empty() {
            return None;
        }
        // AppKit screen coordinates start at the bottom-left of the *primary* screen (the one
        // at origin 0, 0; NSScreen::mainScreen follows the key window instead). Convert its
        // height to the top-left origin used for window positions.
        let list = screens.to_vec();
        let primary = list
            .iter()
            .find(|screen| {
                let (fx, fy, _, _) = rect_fields(screen.frame());
                fx == 0.0 && fy == 0.0
            })
            .or_else(|| list.first())?;
        let (_, _, _, primary_h) = rect_fields(primary.frame());

        let mut chosen: Option<(f32, f32, f32, f32)> = None;
        for screen in &list {
            let (fx, fy, fw, fh) = rect_fields(screen.frame());
            let (mx, my) = (mouse.x as f32, mouse.y as f32);
            if mx >= fx && mx <= fx + fw && my >= fy && my <= fy + fh {
                let (vx, vy, vw, vh) = rect_fields(screen.visibleFrame());
                // Convert the visible frame's top to a top-left origin.
                let top = primary_h - (vy + vh);
                chosen = Some((vx, top, vw, vh));
                break;
            }
        }
        let (wx, wy, ww, wh) = chosen.or_else(|| {
            let (vx, vy, vw, vh) = rect_fields(primary.visibleFrame());
            Some((vx, primary_h - (vy + vh), vw, vh))
        })?;

        let w = window_w.min((ww - 8.0).max(320.0));
        let h = window_h.min((wh - 8.0).max(420.0));
        // With a 14 px transparent shadow margin, the visible 372 px panel keeps at least
        // 8 px inside the work area and sits just under the menu bar. `wx`/`wy` are the
        // work-area top-left.
        let anchor_x = match anchor {
            PanelAnchor::Tray => Some(mouse.x as f32),
            PanelAnchor::TopRight => None,
        };
        let x = anchored_x(anchor_x, w, wx, ww);
        let y = wy - 6.0;
        Some(PanelPlacement {
            x,
            y,
            width: w,
            height: h,
            anchor_x,
        })
    }
}

#[cfg(any(target_os = "windows", test))]
#[derive(Clone, Copy, Debug, PartialEq)]
struct MonitorBounds {
    x: f32,
    y: f32,
    w: f32,
    h: f32,
}

#[cfg(any(target_os = "windows", test))]
impl MonitorBounds {
    fn right(self) -> f32 {
        self.x + self.w
    }

    fn bottom(self) -> f32 {
        self.y + self.h
    }
}

#[cfg(any(target_os = "windows", test))]
#[derive(Clone, Copy, Debug, PartialEq)]
struct ScreenMetrics {
    physical: MonitorBounds,
    work: MonitorBounds,
    scale: f32,
    primary: bool,
}

#[cfg(any(target_os = "windows", test))]
#[derive(Clone, Copy, Debug)]
struct LogicalScreen {
    physical: MonitorBounds,
    logical: MonitorBounds,
    work_physical: MonitorBounds,
    scale: f32,
    primary: bool,
}

#[cfg(any(target_os = "windows", test))]
impl LogicalScreen {
    fn logical_point(self, point: (f32, f32)) -> (f32, f32) {
        (
            self.logical.x + (point.0 - self.physical.x) / self.scale,
            self.logical.y + (point.1 - self.physical.y) / self.scale,
        )
    }

    fn logical_area(self, area: MonitorBounds) -> MonitorBounds {
        let (x, y) = self.logical_point((area.x, area.y));
        MonitorBounds {
            x,
            y,
            w: area.w / self.scale,
            h: area.h / self.scale,
        }
    }
}

#[cfg(any(target_os = "windows", test))]
fn screen_intersection(a: MonitorBounds, b: MonitorBounds) -> Option<MonitorBounds> {
    let x0 = a.x.max(b.x);
    let y0 = a.y.max(b.y);
    let x1 = a.right().min(b.right());
    let y1 = a.bottom().min(b.bottom());
    (x1 > x0 && y1 > y0).then_some(MonitorBounds {
        x: x0,
        y: y0,
        w: x1 - x0,
        h: y1 - y0,
    })
}

/// Lays screens out in logical pixels exactly as CPUI's `screens::lay_out` does on Windows, so
/// logical coordinates computed here line up with `Ui::window_monitor` and `set_window_position`.
/// Screens touching the primary are placed edge-to-edge from it; unreachable screens keep their
/// physical origin divided by their own scale.
#[cfg(any(target_os = "windows", test))]
fn logical_screens(metrics: &[ScreenMetrics]) -> Vec<LogicalScreen> {
    let mut screens: Vec<LogicalScreen> = metrics
        .iter()
        .map(|metric| {
            let scale = if metric.scale.is_finite() && metric.scale >= 0.5 {
                metric.scale
            } else {
                1.0
            };
            let work_physical =
                screen_intersection(metric.work, metric.physical).unwrap_or(metric.physical);
            LogicalScreen {
                physical: metric.physical,
                logical: MonitorBounds {
                    x: metric.physical.x / scale,
                    y: metric.physical.y / scale,
                    w: metric.physical.w / scale,
                    h: metric.physical.h / scale,
                },
                work_physical,
                scale,
                primary: metric.primary,
            }
        })
        .collect();
    if screens.is_empty() {
        return screens;
    }
    let root = screens
        .iter()
        .position(|screen| screen.primary)
        .unwrap_or(0);
    let mut placed = vec![false; screens.len()];
    placed[root] = true;
    let mut next = vec![root];
    while let Some(parent) = next.pop() {
        for child in 0..screens.len() {
            if placed[child] {
                continue;
            }
            if let Some((x, y)) = beside(&screens[parent], &screens[child]) {
                screens[child].logical.x = x;
                screens[child].logical.y = y;
                placed[child] = true;
                next.push(child);
            }
        }
    }
    screens
}

#[cfg(any(target_os = "windows", test))]
fn beside(parent: &LogicalScreen, child: &LogicalScreen) -> Option<(f32, f32)> {
    let (p, c, l) = (parent.physical, child.physical, parent.logical);
    let (w, h) = (c.w / child.scale, c.h / child.scale);
    let (x, y) = parent.logical_point((c.x, c.y));
    if c.y < p.bottom() && p.y < c.bottom() {
        if c.x == p.right() {
            return Some((l.right(), y));
        }
        if c.right() == p.x {
            return Some((l.x - w, y));
        }
    }
    if c.x < p.right() && p.x < c.right() {
        if c.y == p.bottom() {
            return Some((x, l.bottom()));
        }
        if c.bottom() == p.y {
            return Some((x, l.y - h));
        }
    }
    None
}

#[cfg(any(target_os = "windows", test))]
fn nearest_screen(screens: &[LogicalScreen], point: (f32, f32)) -> Option<usize> {
    screens
        .iter()
        .enumerate()
        .min_by(|(_, a), (_, b)| {
            let distance = |screen: &LogicalScreen| {
                let r = screen.physical;
                let dx = (r.x - point.0).max(point.0 - r.right()).max(0.0);
                let dy = (r.y - point.1).max(point.1 - r.bottom()).max(0.0);
                dx * dx + dy * dy
            };
            distance(a).total_cmp(&distance(b))
        })
        .map(|(index, _)| index)
}

#[cfg(any(target_os = "windows", test))]
fn placement_on_screens(
    metrics: &[ScreenMetrics],
    cursor: (f32, f32),
    window_w: f32,
    window_h: f32,
    anchor: PanelAnchor,
) -> Option<PanelPlacement> {
    let screens = logical_screens(metrics);
    let screen = screens.get(nearest_screen(&screens, cursor)?)?;
    let work = screen.logical_area(screen.work_physical);
    let anchor_x = match anchor {
        PanelAnchor::Tray => Some(screen.logical_point(cursor).0),
        PanelAnchor::TopRight => None,
    };
    let w = window_w.min((work.w - 8.0).max(320.0));
    let h = window_h.min((work.h - 8.0).max(420.0));
    let x = anchored_x(anchor_x, w, work.x, work.w);
    // The outer window has a 14 px transparent shadow margin. Offsetting 6 px above the work
    // area keeps the visible panel 8 px inside it while leaving room for the shadow.
    let y = work.y - 6.0;
    Some(PanelPlacement {
        x,
        y,
        width: w,
        height: h,
        anchor_x,
    })
}

#[cfg(target_os = "windows")]
mod windows {
    use std::mem::size_of;

    use windows_sys::Win32::Foundation::{LPARAM, POINT, RECT};
    use windows_sys::Win32::Graphics::Gdi::{
        EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITOR_DEFAULTTOPRIMARY, MONITORINFO,
        MonitorFromPoint,
    };
    use windows_sys::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetCursorPos, MB_ICONERROR, MB_OK, MessageBoxW,
    };
    use windows_sys::core::BOOL;

    pub fn show_startup_error(message: &str) {
        let text: Vec<u16> = message.encode_utf16().chain(Some(0)).collect();
        let title: Vec<u16> = "Cursor Drop".encode_utf16().chain(Some(0)).collect();
        // SAFETY: Both pointers are valid NUL-terminated UTF-16 buffers for the duration
        // of the synchronous MessageBoxW call; a null owner creates a top-level dialog.
        unsafe {
            MessageBoxW(
                std::ptr::null_mut(),
                text.as_ptr(),
                title.as_ptr(),
                MB_OK | MB_ICONERROR,
            );
        }
    }

    use super::{MonitorBounds, PanelAnchor, PanelPlacement, ScreenMetrics, placement_on_screens};

    /// SAFETY: called by `EnumDisplayMonitors` with `data` pointing at the live `Vec<HMONITOR>`
    /// kept for the duration of the enumeration; the other arguments are unused.
    unsafe extern "system" fn collect_monitor(
        monitor: HMONITOR,
        _hdc: HDC,
        _clip: *mut RECT,
        data: LPARAM,
    ) -> BOOL {
        // SAFETY: `data` is the pointer passed to `EnumDisplayMonitors` by `monitor_metrics`.
        let monitors = unsafe { &mut *(data as *mut Vec<HMONITOR>) };
        monitors.push(monitor);
        1
    }

    fn rect_bounds(rect: RECT) -> MonitorBounds {
        MonitorBounds {
            x: rect.left as f32,
            y: rect.top as f32,
            w: (rect.right - rect.left) as f32,
            h: (rect.bottom - rect.top) as f32,
        }
    }

    fn monitor_metrics() -> Option<Vec<ScreenMetrics>> {
        let mut monitors: Vec<HMONITOR> = Vec::new();
        // SAFETY: the callback only appends to `monitors`, which lives through the call; the
        // remaining arguments are null / omitted as `EnumDisplayMonitors` permits.
        let enumerated = unsafe {
            EnumDisplayMonitors(
                std::ptr::null_mut(),
                std::ptr::null(),
                Some(collect_monitor),
                (&raw mut monitors) as LPARAM,
            )
        };
        if enumerated == 0 || monitors.is_empty() {
            return None;
        }
        // SAFETY: `MonitorFromPoint` is a plain query; the primary monitor is the one at the
        // desktop origin, matching winit's `primary_monitor` that CPUI lays screens out from.
        let primary = unsafe { MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY) };
        let mut metrics = Vec::with_capacity(monitors.len());
        for monitor in monitors {
            // SAFETY: all-zero `MONITORINFO` is valid; `cbSize` is filled before the call.
            let mut info: MONITORINFO = unsafe { std::mem::zeroed() };
            info.cbSize = size_of::<MONITORINFO>() as u32;
            // SAFETY: `monitor` came from `EnumDisplayMonitors` and `info` is its sized struct.
            if unsafe { GetMonitorInfoW(monitor, &raw mut info) } == 0 {
                return None;
            }
            let (mut dpi_x, mut dpi_y) = (96u32, 96u32);
            // SAFETY: `monitor` is a live monitor handle and both DPI out-pointers are valid.
            let dpi_result = unsafe {
                GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &raw mut dpi_x, &raw mut dpi_y)
            };
            let scale = if dpi_result == 0 && dpi_x > 0 {
                (dpi_x as f64 / 96.0) as f32
            } else {
                1.0
            };
            metrics.push(ScreenMetrics {
                physical: rect_bounds(info.rcMonitor),
                work: rect_bounds(info.rcWork),
                scale,
                primary: monitor == primary,
            });
        }
        Some(metrics)
    }

    fn cursor_position() -> Option<(f32, f32)> {
        let mut point = POINT { x: 0, y: 0 };
        // SAFETY: `point` is a live out-parameter; `GetCursorPos` touches no other memory.
        let ok = unsafe { GetCursorPos(&raw mut point) };
        (ok != 0).then_some((point.x as f32, point.y as f32))
    }

    pub fn placement(window_w: f32, window_h: f32, anchor: PanelAnchor) -> Option<PanelPlacement> {
        let cursor = cursor_position()?;
        let metrics = monitor_metrics()?;
        placement_on_screens(&metrics, cursor, window_w, window_h, anchor)
    }
}

// Shared 32-unit grid and colours (mirror scripts/make_icons.ts and site).
const BEAM_X0: f32 = 9.4;
const BEAM_X1: f32 = 17.6;
const BEAM_CX: f32 = 13.5;
const BEAM_Y0: f32 = 6.6;
const BEAM_Y1: f32 = 25.4;
const BEAM_STROKE: f32 = 2.65;
const DOT_X: f32 = 23.9;
const DOT_Y: f32 = 22.3;
const DOT_R: f32 = 3.2;
const BRAND_PAPER: [u8; 3] = [0xf6, 0xf3, 0xea];
const BRAND_MINT: [u8; 3] = [0xb8, 0xf5, 0x6a];
const BRAND_INK_TOP: [u8; 3] = [0x1c, 0x26, 0x20];
const BRAND_INK_BOTTOM: [u8; 3] = [0x07, 0x0c, 0x09];

fn segment_dist(px: f32, py: f32, ax: f32, ay: f32, bx: f32, by: f32) -> f32 {
    let vx = bx - ax;
    let vy = by - ay;
    let wx = px - ax;
    let wy = py - ay;
    let denom = vx * vx + vy * vy;
    let t = if denom == 0.0 {
        0.0
    } else {
        ((wx * vx + wy * vy) / denom).clamp(0.0, 1.0)
    };
    (px - (ax + vx * t)).hypot(py - (ay + vy * t))
}

fn beam_hit(x: f32, y: f32) -> bool {
    let hw = BEAM_STROKE / 2.0;
    let top = segment_dist(x, y, BEAM_X0, BEAM_Y0, BEAM_X1, BEAM_Y0);
    let stem = segment_dist(x, y, BEAM_CX, BEAM_Y0, BEAM_CX, BEAM_Y1);
    let bottom = segment_dist(x, y, BEAM_X0, BEAM_Y1, BEAM_X1, BEAM_Y1);
    top.min(stem).min(bottom) <= hw
}

fn dot_hit(x: f32, y: f32) -> bool {
    (x - DOT_X).powi(2) + (y - DOT_Y).powi(2) <= DOT_R.powi(2)
}

fn rounded_rect_cov(x: f32, y: f32, x0: f32, y0: f32, w: f32, h: f32, r: f32) -> bool {
    let cx = x.clamp(x0 + r, x0 + w - r);
    let cy = y.clamp(y0 + r, y0 + h - r);
    (x - cx).powi(2) + (y - cy).powi(2) <= r * r
        || (x >= x0 && x <= x0 + w && y >= y0 && y <= y0 + h)
}

fn coverage<F: Fn(f32, f32) -> bool>(x: f32, y: f32, inside: F) -> f32 {
    let mut hits = 0u32;
    for sy in 0..4 {
        for sx in 0..4 {
            let px = x + (sx as f32 + 0.5) / 4.0;
            let py = y + (sy as f32 + 0.5) / 4.0;
            if inside(px, py) {
                hits += 1;
            }
        }
    }
    hits as f32 / 16.0
}

fn mark_coord(px: f32, py: f32, size: f32) -> (f32, f32) {
    let span = size * 0.8;
    let offset = (size - span) / 2.0;
    ((px - offset) / span * 32.0, (py - offset) / span * 32.0)
}

fn draw_mark_icon(size: u32, template: bool) -> Bitmap {
    let s = size as f32;
    let margin = s * 0.085;
    let tile = s - margin * 2.0;
    let radius = tile * 0.225;
    let mut rgba = vec![0u8; (size * size * 4) as usize];
    for py in 0..size {
        for px in 0..size {
            let x = px as f32;
            let y = py as f32;
            let beam = coverage(x, y, |sx, sy| {
                let (mx, my) = mark_coord(sx, sy, s);
                beam_hit(mx, my)
            });
            let dot = coverage(x, y, |sx, sy| {
                let (mx, my) = mark_coord(sx, sy, s);
                dot_hit(mx, my)
            });
            let i = ((py * size + px) * 4) as usize;
            if template {
                let a = (beam + dot).clamp(0.0, 1.0);
                rgba[i] = 0;
                rgba[i + 1] = 0;
                rgba[i + 2] = 0;
                rgba[i + 3] = (a * 255.0).round() as u8;
                continue;
            }

            let bg = coverage(x, y, |sx, sy| {
                rounded_rect_cov(sx, sy, margin, margin, tile, tile, radius)
            });
            if bg <= 0.0 && beam <= 0.0 && dot <= 0.0 {
                continue;
            }
            let t = ((py as f32 - margin) / tile).clamp(0.0, 1.0);
            let mut bg_rgb = [0.0f32; 3];
            for c in 0..3 {
                bg_rgb[c] = BRAND_INK_TOP[c] as f32
                    + (BRAND_INK_BOTTOM[c] as f32 - BRAND_INK_TOP[c] as f32) * t;
            }
            let mut a = bg;
            let mut r = bg_rgb[0] * bg;
            let mut g = bg_rgb[1] * bg;
            let mut b = bg_rgb[2] * bg;
            r = BRAND_PAPER[0] as f32 * beam + r * (1.0 - beam);
            g = BRAND_PAPER[1] as f32 * beam + g * (1.0 - beam);
            b = BRAND_PAPER[2] as f32 * beam + b * (1.0 - beam);
            a = beam + a * (1.0 - beam);
            r = BRAND_MINT[0] as f32 * dot + r * (1.0 - dot);
            g = BRAND_MINT[1] as f32 * dot + g * (1.0 - dot);
            b = BRAND_MINT[2] as f32 * dot + b * (1.0 - dot);
            a = dot + a * (1.0 - dot);
            if a <= 0.0 {
                continue;
            }
            rgba[i] = (r / a).clamp(0.0, 255.0).round() as u8;
            rgba[i + 1] = (g / a).clamp(0.0, 255.0).round() as u8;
            rgba[i + 2] = (b / a).clamp(0.0, 255.0).round() as u8;
            rgba[i + 3] = (a * 255.0).round().clamp(0.0, 255.0) as u8;
        }
    }
    Bitmap::from_rgba(size, size, rgba).expect("icon dimensions")
}

pub fn tray_icon() -> Bitmap {
    #[cfg(target_os = "macos")]
    {
        draw_mark_icon(32, true)
    }
    #[cfg(not(target_os = "macos"))]
    {
        draw_mark_icon(32, false)
    }
}

pub fn app_icon() -> Bitmap {
    draw_mark_icon(64, false)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn screen(
        physical: (f32, f32, f32, f32),
        work: (f32, f32, f32, f32),
        scale: f32,
        primary: bool,
    ) -> ScreenMetrics {
        let bounds = |(x, y, w, h): (f32, f32, f32, f32)| MonitorBounds { x, y, w, h };
        ScreenMetrics {
            physical: bounds(physical),
            work: bounds(work),
            scale,
            primary,
        }
    }

    fn assert_near(actual: f32, expected: f32) {
        assert!(
            (actual - expected).abs() < 0.01,
            "expected {expected}, got {actual}"
        );
    }

    #[test]
    fn screen_layout_matches_cpui_on_mixed_dpi_displays() {
        let metrics = [
            screen(
                (0.0, 0.0, 3840.0, 2160.0),
                (0.0, 0.0, 3840.0, 2080.0),
                2.0,
                true,
            ),
            screen(
                (3840.0, 0.0, 1920.0, 1080.0),
                (3840.0, 0.0, 1920.0, 1040.0),
                1.0,
                false,
            ),
            screen(
                (0.0, 2160.0, 1920.0, 1080.0),
                (0.0, 2160.0, 1920.0, 1080.0),
                1.5,
                false,
            ),
        ];
        let screens = logical_screens(&metrics);
        assert_near(screens[0].logical.x, 0.0);
        assert_near(screens[0].logical.y, 0.0);
        assert_near(screens[0].logical.w, 1920.0);
        assert_near(screens[0].logical.h, 1080.0);
        assert_near(screens[1].logical.x, 1920.0);
        assert_near(screens[1].logical.y, 0.0);
        assert_near(screens[1].logical.w, 1920.0);
        assert_near(screens[2].logical.x, 0.0);
        assert_near(screens[2].logical.y, 1080.0);
        assert_near(screens[2].logical.w, 1280.0);
        assert_near(screens[2].logical.h, 720.0);

        let placed =
            placement_on_screens(&metrics, (3940.0, 500.0), 400.0, 631.0, PanelAnchor::Tray)
                .expect("placement");
        assert_near(placed.anchor_x.expect("tray anchor"), 2020.0);
        assert_near(placed.x, 1920.0);
        assert_near(placed.y, -6.0);
        assert_near(placed.width, 400.0);
        assert_near(placed.height, 631.0);

        let placed =
            placement_on_screens(&metrics, (4800.0, 500.0), 400.0, 631.0, PanelAnchor::Tray)
                .expect("placement");
        assert_near(placed.anchor_x.expect("tray anchor"), 2880.0);
        assert_near(placed.x, 2680.0);

        let placed = placement_on_screens(
            &metrics,
            (3940.0, 500.0),
            400.0,
            631.0,
            PanelAnchor::TopRight,
        )
        .expect("placement");
        assert_eq!(placed.anchor_x, None);
        assert_near(placed.x, 1920.0 + 1920.0 - 400.0);

        let placed =
            placement_on_screens(&metrics, (200.0, 2660.0), 400.0, 631.0, PanelAnchor::Tray)
                .expect("placement");
        assert_near(placed.anchor_x.expect("tray anchor"), 200.0 / 1.5);
        assert_near(placed.y, 1080.0 - 6.0);
        assert_near(placed.height, 631.0);
    }

    #[test]
    fn screen_layout_handles_negative_origins_and_small_work_areas() {
        let metrics = [
            screen(
                (0.0, 0.0, 2560.0, 1440.0),
                (0.0, 0.0, 2560.0, 1400.0),
                1.0,
                true,
            ),
            screen(
                (-1600.0, 0.0, 1600.0, 900.0),
                (-1600.0, 0.0, 1600.0, 860.0),
                1.0,
                false,
            ),
        ];
        let placed =
            placement_on_screens(&metrics, (-800.0, 445.0), 400.0, 631.0, PanelAnchor::Tray)
                .expect("placement");
        assert_near(placed.anchor_x.expect("tray anchor"), -800.0);
        assert_near(placed.x, -1000.0);
        assert_near(placed.y, -6.0);
        assert_near(placed.height, 631.0);

        let tiny = [screen(
            (0.0, 0.0, 320.0, 400.0),
            (0.0, 0.0, 320.0, 400.0),
            1.0,
            true,
        )];
        let placed = placement_on_screens(&tiny, (100.0, 100.0), 400.0, 631.0, PanelAnchor::Tray)
            .expect("placement");
        assert_near(placed.x, 0.0);
        assert_near(placed.width, 320.0);
        assert_near(placed.height, 420.0);
    }

    #[test]
    fn anchor_follows_tray_and_clamps_inside_work_area() {
        assert_eq!(anchored_x(None, 400.0, 0.0, 1440.0), 1040.0);
        assert_eq!(anchored_x(Some(280.0), 400.0, 0.0, 1440.0), 80.0);
        assert_eq!(anchored_x(Some(30.0), 400.0, 0.0, 1440.0), 0.0);
        assert_eq!(anchored_x(Some(1430.0), 400.0, 0.0, 1440.0), 1040.0);
        assert_eq!(anchored_x(Some(-700.0), 400.0, -1920.0, 1920.0), -900.0);
        assert_eq!(anchored_x(Some(-1900.0), 400.0, -1920.0, 1920.0), -1920.0);
    }

    #[test]
    fn icons_render_the_landed_cursor_mark_in_paper_and_mint() {
        let app = draw_mark_icon(64, false);
        assert_eq!(app.size(), (64, 64));
        let px = app.rgba();
        let at = |bitmap: &[u8], size: u32, x: u32, y: u32| -> [u8; 4] {
            let i = ((y * size + x) * 4) as usize;
            [bitmap[i], bitmap[i + 1], bitmap[i + 2], bitmap[i + 3]]
        };
        let beam = at(px, 64, 29, 32);
        assert!(beam[0] > 220 && beam[1] > 220 && beam[2] > 200 && beam[3] == 255);
        let dot = at(px, 64, 42, 40);
        assert!(dot[0] > 140 && dot[1] > 220 && dot[2] < 150 && dot[3] == 255);
        assert_eq!(at(px, 64, 0, 0)[3], 0);

        let template = draw_mark_icon(32, true);
        assert_eq!(template.size(), (32, 32));
        let tpx = template.rgba();
        let tdot = at(tpx, 32, 22, 21);
        assert_eq!(tdot, [0, 0, 0, 255]);
        assert_eq!(at(tpx, 32, 0, 0)[3], 0);
    }
}
