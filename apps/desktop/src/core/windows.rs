use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, Weak};

use serde::Serialize;
use tokio::sync::watch;

use super::focus::clean_text;

mod system;

pub(crate) const MAX_WINDOWS: usize = 256;
const MISSING_CONFIRMATION_READS: u8 = 3;
const MAX_WINDOW_ID_CHARS: usize = 64;
const MAX_APP_ID_CHARS: usize = 256;
const MAX_TITLE_CHARS: usize = 160;
const MAX_APP_CHARS: usize = 80;
const MAX_DISPLAY_CHARS: usize = 80;
const MAX_SPACE_CHARS: usize = 80;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum WindowStatus {
    Ok,
    Locked,
    AccessibilityMissing,
    Unsupported,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WindowPanel {
    pub(crate) id: String,
    pub(crate) app_id: String,
    pub(crate) app: String,
    pub(crate) title: String,
    pub(crate) display_id: String,
    pub(crate) display: String,
    pub(crate) space_id: Option<String>,
    pub(crate) space: Option<String>,
    pub(crate) current: bool,
    pub(crate) pinned: bool,
    pub(crate) zoomed: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct WindowSnapshot {
    pub(crate) status: WindowStatus,
    pub(crate) windows: Vec<WindowPanel>,
}

impl Default for WindowSnapshot {
    fn default() -> Self {
        Self {
            status: WindowStatus::Ok,
            windows: Vec::new(),
        }
    }
}

impl WindowSnapshot {
    fn unavailable(status: WindowStatus) -> Self {
        Self {
            status,
            windows: Vec::new(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct RawWindow {
    pub(crate) id: String,
    pub(crate) app_id: String,
    pub(crate) app: String,
    pub(crate) title: String,
    pub(crate) display_id: String,
    pub(crate) display: String,
    pub(crate) space_id: Option<String>,
    pub(crate) space: Option<String>,
    pub(crate) current: bool,
    pub(crate) zoomed: bool,
}

#[allow(dead_code)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum WindowReadError {
    AccessibilityMissing,
    Unsupported,
    Locked,
}

#[allow(dead_code)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum WindowActionError {
    NotFound,
    FocusFailed(String),
    ZoomFailed(String),
    Unsupported,
    Locked,
}

impl WindowActionError {
    pub(crate) fn code(&self) -> &'static str {
        match self {
            Self::NotFound => "window_not_found",
            Self::FocusFailed(_) => "focus_failed",
            Self::ZoomFailed(_) => "zoom_failed",
            Self::Unsupported => "unsupported",
            Self::Locked => "locked",
        }
    }

    pub(crate) fn message(&self) -> &'static str {
        match self {
            Self::NotFound => "Window is no longer available",
            Self::FocusFailed(_) => "Failed to focus the window",
            Self::ZoomFailed(_) => "Failed to zoom the window",
            Self::Unsupported => "Window switching is not supported on this platform",
            Self::Locked => "Computer is locked",
        }
    }

    pub(crate) fn detail(&self) -> Option<&str> {
        match self {
            Self::FocusFailed(detail) | Self::ZoomFailed(detail) if !detail.is_empty() => {
                Some(detail.as_str())
            }
            _ => None,
        }
    }
}

pub(crate) fn valid_window_id(value: &str) -> bool {
    let len = value.chars().count();
    (1..=MAX_WINDOW_ID_CHARS).contains(&len)
        && !value.trim().is_empty()
        && !value
            .chars()
            .any(|ch| ch.is_control() || ch.is_whitespace())
}

pub(crate) fn valid_app_id(value: &str) -> bool {
    let len = value.chars().count();
    (1..=MAX_APP_ID_CHARS).contains(&len)
        && !value.trim().is_empty()
        && !value.chars().any(char::is_control)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum WindowPinError {
    WindowNotFound,
    AccessibilityMissing,
    Unsupported,
    Locked,
}

impl WindowPinError {
    pub(crate) fn code(&self) -> &'static str {
        match self {
            Self::WindowNotFound => "window_not_found",
            Self::AccessibilityMissing => "accessibility_missing",
            Self::Unsupported => "unsupported",
            Self::Locked => "locked",
        }
    }

    pub(crate) fn message(&self) -> &'static str {
        match self {
            Self::WindowNotFound => "Window is no longer available",
            Self::AccessibilityMissing => "Accessibility permission is missing",
            Self::Unsupported => "Window switching is not supported on this platform",
            Self::Locked => "Computer is locked",
        }
    }
}

pub(crate) type WindowWake = Arc<dyn Fn() + Send + Sync>;

pub(crate) trait WindowWatchHandle: Send + Sync {
    fn stop(self: Box<Self>);
}

struct NoopWindowWatch;

impl WindowWatchHandle for NoopWindowWatch {
    fn stop(self: Box<Self>) {}
}

impl Drop for NoopWindowWatch {
    fn drop(&mut self) {}
}

pub(crate) trait WindowSource: Send + Sync + 'static {
    fn read(&self) -> Result<Vec<RawWindow>, WindowReadError>;
    fn is_locked(&self) -> bool {
        false
    }
    fn focus(&self, _id: &str) -> Result<(), WindowActionError> {
        Err(WindowActionError::Unsupported)
    }
    fn toggle_zoom(&self, _id: &str) -> Result<(), WindowActionError> {
        Err(WindowActionError::Unsupported)
    }
    fn watch(&self, _wake: WindowWake) -> Box<dyn WindowWatchHandle> {
        Box::new(NoopWindowWatch)
    }
    fn clear_caches(&self) {}
}

struct WindowWakeSignal {
    pending: Mutex<bool>,
    ready: Condvar,
}

impl WindowWakeSignal {
    fn new() -> Self {
        Self {
            pending: Mutex::new(false),
            ready: Condvar::new(),
        }
    }

    fn notify(&self) {
        let mut pending = self
            .pending
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        *pending = true;
        self.ready.notify_all();
    }

    fn wait(&self, stop: &AtomicBool) {
        let pending = self
            .pending
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        let mut pending = self
            .ready
            .wait_while(pending, |pending| !*pending && !stop.load(Ordering::SeqCst))
            .unwrap_or_else(|error| error.into_inner());
        *pending = false;
    }

    fn clear_pending(&self) {
        let mut pending = self
            .pending
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        *pending = false;
    }
}

struct WindowServiceInner {
    subscribers: usize,
    generation: u64,
    latest: WindowSnapshot,
    pinned_windows: HashSet<String>,
    missing_pinned: HashMap<String, u8>,
    empty_reads: u8,
    order: Vec<String>,
    stop: Option<Arc<AtomicBool>>,
    wake: Option<Arc<WindowWakeSignal>>,
    watch: Option<Box<dyn WindowWatchHandle>>,
}

pub(crate) struct WindowService {
    source: Arc<dyn WindowSource>,
    notify: watch::Sender<u64>,
    read_lock: Mutex<()>,
    inner: Mutex<WindowServiceInner>,
}

pub(crate) struct WindowSubscription {
    service: Arc<WindowService>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|error| error.into_inner())
}

impl WindowService {
    pub(crate) fn new(source: Arc<dyn WindowSource>) -> Arc<Self> {
        Arc::new(Self {
            source,
            notify: watch::Sender::new(0),
            read_lock: Mutex::new(()),
            inner: Mutex::new(WindowServiceInner {
                subscribers: 0,
                generation: 0,
                latest: WindowSnapshot::default(),
                pinned_windows: HashSet::new(),
                missing_pinned: HashMap::new(),
                empty_reads: 0,
                order: Vec::new(),
                stop: None,
                wake: None,
                watch: None,
            }),
        })
    }

    fn notify_changed(&self) {
        self.notify.send_modify(|generation| {
            *generation = generation.wrapping_add(1);
        });
    }

    fn reload(&self, generation: u64) {
        let _read = lock(&self.read_lock);
        let read = self.source.read();
        let (changed, confirm_pending) = {
            let mut inner = lock(&self.inner);
            if inner.generation != generation || inner.subscribers == 0 {
                return;
            }
            apply_read_locked(&mut inner, read)
        };
        drop(_read);
        if changed {
            self.notify_changed();
        }
        if confirm_pending {
            self.refresh();
        }
    }

    pub(crate) fn subscribe(self: &Arc<Self>) -> WindowSubscription {
        let started = {
            let mut inner = lock(&self.inner);
            inner.subscribers += 1;
            if inner.subscribers == 1 {
                inner.generation = inner.generation.wrapping_add(1);
                let generation = inner.generation;
                let stop = Arc::new(AtomicBool::new(false));
                let wake = Arc::new(WindowWakeSignal::new());
                inner.stop = Some(Arc::clone(&stop));
                inner.wake = Some(Arc::clone(&wake));
                Some((generation, stop, wake))
            } else {
                None
            }
        };
        if let Some((generation, stop, wake)) = started {
            let weak = Arc::downgrade(self);
            let wake_callback: WindowWake = Arc::new(move || {
                if let Some(service) = weak.upgrade() {
                    service.refresh();
                }
            });
            let watch = self.source.watch(Arc::clone(&wake_callback));
            let watch = {
                let mut inner = lock(&self.inner);
                if inner.generation == generation && inner.subscribers > 0 {
                    inner.watch = Some(watch);
                    None
                } else {
                    Some(watch)
                }
            };
            if let Some(watch) = watch {
                watch.stop();
            }
            self.reload(generation);
            let weak = Arc::downgrade(self);
            let _ = std::thread::Builder::new()
                .name("cursordrop-windows".to_string())
                .spawn(move || window_watch_loop(weak, generation, stop, wake));
        }
        WindowSubscription {
            service: Arc::clone(self),
        }
    }

    fn unsubscribe(&self) {
        let (wake, watch, last) = {
            let mut inner = lock(&self.inner);
            inner.subscribers = inner.subscribers.saturating_sub(1);
            let last = inner.subscribers == 0;
            if inner.subscribers == 0 {
                inner.generation = inner.generation.wrapping_add(1);
                inner.missing_pinned.clear();
                inner.empty_reads = 0;
                if let Some(stop) = inner.stop.take() {
                    stop.store(true, Ordering::SeqCst);
                }
                (inner.wake.take(), inner.watch.take(), last)
            } else {
                (None, None, last)
            }
        };
        if let Some(wake) = wake {
            wake.notify();
        }
        if let Some(watch) = watch {
            watch.stop();
        }
        if last {
            self.source.clear_caches();
        }
    }

    pub(crate) fn refresh(&self) {
        let wake = lock(&self.inner).wake.clone();
        if let Some(wake) = wake {
            wake.notify();
        }
    }

    pub(crate) fn is_locked(&self) -> bool {
        let status_locked = lock(&self.inner).latest.status == WindowStatus::Locked;
        status_locked || self.source.is_locked()
    }

    pub(crate) fn focus(&self, id: &str) -> Result<(), WindowActionError> {
        if self.is_locked() {
            return Err(WindowActionError::Locked);
        }
        self.source.focus(id)
    }

    pub(crate) fn toggle_zoom(&self, id: &str) -> Result<(), WindowActionError> {
        if self.is_locked() {
            return Err(WindowActionError::Locked);
        }
        self.source.focus(id)?;
        self.source.toggle_zoom(id)
    }

    pub(crate) fn set_pinned(&self, window_id: &str, pinned: bool) -> Result<(), WindowPinError> {
        if self.is_locked() {
            return Err(WindowPinError::Locked);
        }
        let needs_refresh = pinned
            && !lock(&self.inner)
                .latest
                .windows
                .iter()
                .any(|w| w.id == window_id);
        // Hold read_lock across the on-demand refresh and pin update, matching reload's lock order.
        let _read = needs_refresh.then(|| lock(&self.read_lock));
        let read = needs_refresh.then(|| self.source.read());
        let mut inner = lock(&self.inner);
        let mut confirm_pending = false;
        let mut snapshot_changed = match read {
            Some(read) => {
                let (changed, confirm) = apply_read_locked(&mut inner, read);
                confirm_pending |= confirm;
                changed
            }
            None => false,
        };

        let result = if pinned {
            match inner.latest.status {
                WindowStatus::Unsupported => Err(WindowPinError::Unsupported),
                WindowStatus::AccessibilityMissing => Err(WindowPinError::AccessibilityMissing),
                WindowStatus::Locked => Err(WindowPinError::Locked),
                WindowStatus::Ok => {
                    if !inner.latest.windows.iter().any(|w| w.id == window_id) {
                        Err(WindowPinError::WindowNotFound)
                    } else {
                        inner.pinned_windows.insert(window_id.to_string());
                        inner.missing_pinned.remove(window_id);
                        snapshot_changed |= sync_pinned_flags(&mut inner);
                        Ok(())
                    }
                }
            }
        } else if inner.latest.status == WindowStatus::Unsupported {
            Err(WindowPinError::Unsupported)
        } else if inner.latest.status == WindowStatus::Locked {
            Err(WindowPinError::Locked)
        } else {
            inner.pinned_windows.remove(window_id);
            inner.missing_pinned.remove(window_id);
            snapshot_changed |= sync_pinned_flags(&mut inner);
            Ok(())
        };

        drop(inner);
        drop(_read);
        if snapshot_changed {
            self.notify_changed();
        }
        if confirm_pending {
            self.refresh();
        }
        result
    }

    fn snapshot(&self) -> WindowSnapshot {
        lock(&self.inner).latest.clone()
    }

    pub(crate) fn generation_receiver(&self) -> watch::Receiver<u64> {
        self.notify.subscribe()
    }
}

impl WindowSubscription {
    pub(crate) fn snapshot(&self) -> WindowSnapshot {
        self.service.snapshot()
    }
}

impl Drop for WindowSubscription {
    fn drop(&mut self) {
        self.service.unsubscribe();
    }
}

fn window_watch_loop(
    service: Weak<WindowService>,
    generation: u64,
    stop: Arc<AtomicBool>,
    wake: Arc<WindowWakeSignal>,
) {
    loop {
        if stop.load(Ordering::SeqCst) {
            break;
        }
        wake.wait(&stop);
        if stop.load(Ordering::SeqCst) {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(120));
        wake.clear_pending();
        let Some(service) = service.upgrade() else {
            break;
        };
        service.reload(generation);
    }
}

/// Applies one source read to the locked service state.
/// Returns (snapshot_changed, needs_confirmation_read).
fn apply_read_locked(
    inner: &mut WindowServiceInner,
    read: Result<Vec<RawWindow>, WindowReadError>,
) -> (bool, bool) {
    let mut confirm_pending = false;
    let (next, new_order) = match read {
        Ok(raw) => {
            let (mut candidate, order) = build_snapshot(raw, &inner.pinned_windows, &inner.order);
            let present: HashSet<&str> = candidate
                .windows
                .iter()
                .map(|window| window.id.as_str())
                .collect();
            let mut pinned_next = inner.pinned_windows.clone();
            let mut missing_next = HashMap::new();
            for id in &inner.pinned_windows {
                if present.contains(id.as_str()) {
                    continue;
                }
                let count = inner
                    .missing_pinned
                    .get(id)
                    .copied()
                    .unwrap_or(0)
                    .saturating_add(1);
                if count >= MISSING_CONFIRMATION_READS {
                    pinned_next.remove(id);
                } else {
                    missing_next.insert(id.clone(), count);
                }
            }
            inner.pinned_windows = pinned_next;
            inner.missing_pinned = missing_next;
            if !inner.missing_pinned.is_empty() {
                confirm_pending = true;
            }
            if candidate.windows.is_empty() && !inner.latest.windows.is_empty() {
                inner.empty_reads = inner.empty_reads.saturating_add(1);
                if inner.empty_reads < MISSING_CONFIRMATION_READS {
                    confirm_pending = true;
                    let mut preserved = inner.latest.clone();
                    preserved.status = WindowStatus::Ok;
                    for window in &mut preserved.windows {
                        window.pinned = inner.pinned_windows.contains(&window.id);
                    }
                    (preserved, None)
                } else {
                    inner.empty_reads = 0;
                    candidate.status = WindowStatus::Ok;
                    (candidate, Some(order))
                }
            } else {
                inner.empty_reads = 0;
                candidate.status = WindowStatus::Ok;
                (candidate, Some(order))
            }
        }
        Err(WindowReadError::AccessibilityMissing) => {
            inner.empty_reads = 0;
            inner.missing_pinned.clear();
            (
                WindowSnapshot::unavailable(WindowStatus::AccessibilityMissing),
                None,
            )
        }
        Err(WindowReadError::Unsupported) => {
            inner.empty_reads = 0;
            inner.missing_pinned.clear();
            inner.pinned_windows.clear();
            (
                WindowSnapshot::unavailable(WindowStatus::Unsupported),
                Some(Vec::new()),
            )
        }
        Err(WindowReadError::Locked) => {
            inner.empty_reads = 0;
            inner.missing_pinned.clear();
            let mut preserved = inner.latest.clone();
            preserved.status = WindowStatus::Locked;
            for window in &mut preserved.windows {
                window.pinned = inner.pinned_windows.contains(&window.id);
            }
            (preserved, None)
        }
    };
    if let Some(order) = new_order {
        inner.order = order;
    }
    if next == inner.latest {
        return (false, confirm_pending);
    }
    inner.latest = next;
    (true, confirm_pending)
}

fn sync_pinned_flags(inner: &mut WindowServiceInner) -> bool {
    let mut changed = false;
    for window in &mut inner.latest.windows {
        let next = inner.pinned_windows.contains(&window.id);
        if window.pinned != next {
            window.pinned = next;
            changed = true;
        }
    }
    changed
}

fn build_snapshot(
    raw: Vec<RawWindow>,
    pinned: &HashSet<String>,
    previous_order: &[String],
) -> (WindowSnapshot, Vec<String>) {
    let mut by_id: HashMap<String, RawWindow> = HashMap::new();
    let mut raw_order: Vec<String> = Vec::new();
    let mut current_id: Option<String> = None;

    for item in raw {
        if by_id.len() >= MAX_WINDOWS {
            break;
        }
        if !valid_window_id(&item.id) || !valid_app_id(&item.app_id) {
            continue;
        }
        let mut item = item;
        item.app_id = clean_text(&item.app_id, MAX_APP_ID_CHARS);
        if !valid_app_id(&item.app_id) {
            continue;
        }
        if item.current {
            current_id = Some(item.id.clone());
        }
        if by_id.contains_key(&item.id) {
            continue;
        }
        raw_order.push(item.id.clone());
        by_id.insert(item.id.clone(), item);
    }

    let mut order: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for id in previous_order {
        if by_id.contains_key(id) && seen.insert(id.clone()) {
            order.push(id.clone());
        }
    }
    for id in &raw_order {
        if seen.insert(id.clone()) {
            order.push(id.clone());
        }
    }

    let mut windows = Vec::with_capacity(order.len());
    for id in &order {
        let item = &by_id[id];
        windows.push(WindowPanel {
            id: item.id.clone(),
            app_id: clean_text(&item.app_id, MAX_APP_ID_CHARS),
            app: clean_text(&item.app, MAX_APP_CHARS),
            title: clean_text(&item.title, MAX_TITLE_CHARS),
            display_id: clean_text(&item.display_id, MAX_DISPLAY_CHARS),
            display: clean_text(&item.display, MAX_DISPLAY_CHARS),
            space_id: item
                .space_id
                .as_deref()
                .map(|value| clean_text(value, MAX_SPACE_CHARS))
                .filter(|value| !value.is_empty()),
            space: item
                .space
                .as_deref()
                .map(|value| clean_text(value, MAX_SPACE_CHARS))
                .filter(|value| !value.is_empty()),
            current: current_id.as_deref() == Some(item.id.as_str()),
            pinned: pinned.contains(&item.id),
            zoomed: item.zoomed,
        });
    }

    (
        WindowSnapshot {
            status: WindowStatus::Ok,
            windows,
        },
        order,
    )
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
pub(crate) fn system_window_source() -> Arc<dyn WindowSource> {
    Arc::new(system::SystemWindowSource::new())
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub(crate) fn system_window_source() -> Arc<dyn WindowSource> {
    Arc::new(UnsupportedWindowSource)
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
struct UnsupportedWindowSource;

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
impl WindowSource for UnsupportedWindowSource {
    fn read(&self) -> Result<Vec<RawWindow>, WindowReadError> {
        Err(WindowReadError::Unsupported)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    struct FakeSource {
        windows: Mutex<Vec<RawWindow>>,
        read_error: Mutex<Option<WindowReadError>>,
        focus_calls: Mutex<Vec<String>>,
        zoom_calls: Mutex<Vec<String>>,
        zoom_error: Mutex<Option<WindowActionError>>,
        wake: Mutex<Option<WindowWake>>,
    }

    impl FakeSource {
        fn new(windows: Vec<RawWindow>) -> Arc<Self> {
            Arc::new(Self {
                windows: Mutex::new(windows),
                read_error: Mutex::new(None),
                focus_calls: Mutex::new(Vec::new()),
                zoom_calls: Mutex::new(Vec::new()),
                zoom_error: Mutex::new(None),
                wake: Mutex::new(None),
            })
        }

        fn set(&self, windows: Vec<RawWindow>) {
            *self.windows.lock().unwrap() = windows;
            let wake = self.wake.lock().unwrap().clone();
            if let Some(wake) = wake {
                wake();
            }
        }

        fn set_read_error(&self, error: Option<WindowReadError>) {
            *self.read_error.lock().unwrap() = error;
        }
    }

    impl WindowSource for FakeSource {
        fn read(&self) -> Result<Vec<RawWindow>, WindowReadError> {
            if let Some(error) = *self.read_error.lock().unwrap() {
                return Err(error);
            }
            Ok(self.windows.lock().unwrap().clone())
        }

        fn focus(&self, id: &str) -> Result<(), WindowActionError> {
            self.focus_calls.lock().unwrap().push(id.to_string());
            let mut windows = self.windows.lock().unwrap();
            if !windows.iter().any(|w| w.id == id) {
                return Err(WindowActionError::NotFound);
            }
            for w in windows.iter_mut() {
                w.current = w.id == id;
            }
            Ok(())
        }

        fn toggle_zoom(&self, id: &str) -> Result<(), WindowActionError> {
            self.zoom_calls.lock().unwrap().push(id.to_string());
            if let Some(error) = self.zoom_error.lock().unwrap().clone() {
                return Err(error);
            }
            let mut windows = self.windows.lock().unwrap();
            let Some(window) = windows.iter_mut().find(|w| w.id == id) else {
                return Err(WindowActionError::NotFound);
            };
            window.zoomed = !window.zoomed;
            Ok(())
        }

        fn watch(&self, wake: WindowWake) -> Box<dyn WindowWatchHandle> {
            *self.wake.lock().unwrap() = Some(wake);
            Box::new(NoopWindowWatch)
        }
    }

    fn raw(
        id: &str,
        app_id: &str,
        title: &str,
        display: &str,
        space: Option<&str>,
        current: bool,
    ) -> RawWindow {
        RawWindow {
            id: id.to_string(),
            app_id: app_id.to_string(),
            app: app_id.to_string(),
            title: title.to_string(),
            display_id: display.to_string(),
            display: display.to_string(),
            space_id: space.map(str::to_string),
            space: space.map(str::to_string),
            current,
            zoomed: false,
        }
    }

    fn wait_for(
        service: &Arc<WindowService>,
        check: impl Fn(&WindowSnapshot) -> bool,
    ) -> WindowSnapshot {
        let deadline = Instant::now() + Duration::from_secs(2);
        loop {
            let snapshot = service.snapshot();
            if check(&snapshot) || Instant::now() >= deadline {
                return snapshot;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    fn ids(snapshot: &WindowSnapshot) -> Vec<&str> {
        snapshot
            .windows
            .iter()
            .map(|window| window.id.as_str())
            .collect()
    }

    #[test]
    fn snapshot_keeps_stable_order_and_marks_current_and_pinned() {
        let source = FakeSource::new(vec![
            raw("1", "com.example.a", "  A  ", "D1", Some("Desk 1"), false),
            raw("2", "com.example.b", "B", "D1", None, true),
        ]);
        let service = WindowService::new(source);
        let sub = service.subscribe();
        let snap = sub.snapshot();
        assert_eq!(snap.status, WindowStatus::Ok);
        assert_eq!(snap.windows.len(), 2);
        assert_eq!(ids(&snap), ["1", "2"]);
        assert!(!snap.windows[0].current);
        assert!(snap.windows[1].current);
        assert_eq!(snap.windows[0].title, "A");

        service.set_pinned("1", true).unwrap();
        let snap = sub.snapshot();
        assert_eq!(ids(&snap), ["1", "2"]);
        assert!(snap.windows[0].pinned);
        assert!(!snap.windows[1].pinned);

        service.focus("1").unwrap();
        service.refresh();
        let snap = wait_for(&service, |snapshot| {
            snapshot
                .windows
                .first()
                .is_some_and(|window| window.current)
        });
        assert_eq!(ids(&snap), ["1", "2"]);
        assert_eq!(snap.windows[0].id, "1");
        assert_eq!(snap.windows[0].app_id, "com.example.a");
        assert!(snap.windows[0].pinned);
        assert!(!snap.windows[1].current);
    }

    #[test]
    fn focus_moves_current_flag_without_reordering() {
        let source = FakeSource::new(vec![
            raw("1", "com.example.a", "A", "D1", None, true),
            raw("2", "com.example.b", "B", "D1", None, false),
            raw("3", "com.example.c", "C", "D1", None, false),
        ]);
        let service = WindowService::new(source);
        let sub = service.subscribe();
        assert_eq!(ids(&sub.snapshot()), ["1", "2", "3"]);

        service.focus("3").unwrap();
        service.refresh();
        let snap = wait_for(&service, |snapshot| {
            snapshot
                .windows
                .iter()
                .any(|window| window.id == "3" && window.current)
        });
        assert_eq!(ids(&snap), ["1", "2", "3"]);
        assert!(!snap.windows[0].current);
        assert!(!snap.windows[1].current);
        assert!(snap.windows[2].current);
    }

    #[test]
    fn new_windows_append_without_shifting_existing_cards() {
        let source = FakeSource::new(vec![
            raw("1", "com.example.a", "A", "D1", None, true),
            raw("2", "com.example.b", "B", "D1", None, false),
        ]);
        let service = WindowService::new(source.clone());
        let sub = service.subscribe();
        assert_eq!(ids(&sub.snapshot()), ["1", "2"]);

        source.set(vec![
            raw("2", "com.example.b", "B", "D1", None, false),
            raw("1", "com.example.a", "A", "D1", None, true),
            raw("3", "com.example.c", "C", "D1", None, false),
        ]);
        service.refresh();
        let snap = wait_for(&service, |snapshot| snapshot.windows.len() == 3);
        assert_eq!(ids(&snap), ["1", "2", "3"]);
        assert!(snap.windows[0].current);
    }

    #[test]
    fn pin_is_scoped_to_one_window_of_an_app() {
        let source = FakeSource::new(vec![
            raw("1", "com.example.a", "A1", "D1", None, true),
            raw("2", "com.example.a", "A2", "D1", None, false),
        ]);
        let service = WindowService::new(source);
        let sub = service.subscribe();
        service.set_pinned("1", true).unwrap();
        let snap = sub.snapshot();
        assert_eq!(snap.windows.len(), 2);
        assert!(snap.windows.iter().find(|w| w.id == "1").unwrap().pinned);
        assert!(!snap.windows.iter().find(|w| w.id == "2").unwrap().pinned);
        service.set_pinned("1", false).unwrap();
        let snap = sub.snapshot();
        assert!(snap.windows.iter().all(|w| !w.pinned));
    }

    #[test]
    fn pin_reports_missing_accessibility_and_unpin_stays_idempotent() {
        let source = FakeSource::new(vec![raw("1", "com.example.a", "A", "D1", None, true)]);
        let service = WindowService::new(source.clone());
        let sub = service.subscribe();
        service.set_pinned("1", true).unwrap();
        let mut changes = service.generation_receiver();
        let _ = changes.borrow_and_update();

        source.set_read_error(Some(WindowReadError::AccessibilityMissing));
        let error = service.set_pinned("2", true).unwrap_err();
        assert_eq!(error, WindowPinError::AccessibilityMissing);
        assert_eq!(error.code(), "accessibility_missing");
        assert!(changes.has_changed().unwrap());
        let snap = sub.snapshot();
        assert_eq!(snap.status, WindowStatus::AccessibilityMissing);
        assert!(snap.windows.is_empty());

        service.set_pinned("1", false).unwrap();
        source.set_read_error(None);
        service.refresh();
        let snap = wait_for(&service, |snapshot| {
            snapshot.windows.first().map(|window| window.id.as_str()) == Some("1")
        });
        assert!(!snap.windows[0].pinned);
    }

    #[test]
    fn pin_and_unpin_report_unsupported_without_mutating_state() {
        let source = FakeSource::new(vec![raw("1", "com.example.a", "A", "D1", None, true)]);
        source.set_read_error(Some(WindowReadError::Unsupported));
        let service = WindowService::new(source.clone());
        let sub = service.subscribe();
        assert_eq!(sub.snapshot().status, WindowStatus::Unsupported);

        assert_eq!(
            service.set_pinned("1", true).unwrap_err(),
            WindowPinError::Unsupported
        );
        assert_eq!(
            service.set_pinned("1", false).unwrap_err(),
            WindowPinError::Unsupported
        );

        source.set_read_error(None);
        service.refresh();
        let snap = wait_for(&service, |snapshot| {
            snapshot.status == WindowStatus::Ok && !snapshot.windows.is_empty()
        });
        assert!(snap.windows.iter().all(|window| !window.pinned));
    }

    #[test]
    fn lock_preserves_snapshot_pins_and_blocks_actions() {
        let source = FakeSource::new(vec![
            raw("1", "com.example.a", "A", "D1", None, true),
            raw("2", "com.example.b", "B", "D1", None, false),
        ]);
        let service = WindowService::new(source.clone());
        let sub = service.subscribe();
        service.set_pinned("1", true).unwrap();

        source.set_read_error(Some(WindowReadError::Locked));
        service.refresh();
        let snap = wait_for(&service, |snapshot| snapshot.status == WindowStatus::Locked);
        assert_eq!(snap.windows.len(), 2);
        assert!(snap.windows.iter().find(|w| w.id == "1").unwrap().pinned);
        assert_eq!(service.focus("1").unwrap_err(), WindowActionError::Locked);
        assert_eq!(
            service.toggle_zoom("1").unwrap_err(),
            WindowActionError::Locked
        );
        assert_eq!(
            service.set_pinned("1", false).unwrap_err(),
            WindowPinError::Locked
        );
        assert!(source.focus_calls.lock().unwrap().is_empty());
        assert!(source.zoom_calls.lock().unwrap().is_empty());

        source.set_read_error(None);
        service.refresh();
        let snap = wait_for(&service, |snapshot| snapshot.status == WindowStatus::Ok);
        assert_eq!(snap.windows.len(), 2);
        assert!(snap.windows.iter().find(|w| w.id == "1").unwrap().pinned);
        drop(sub);
    }

    #[test]
    fn lock_preserves_snapshot_across_unsubscribe_and_resubscribe() {
        let source = FakeSource::new(vec![raw("1", "com.example.a", "A", "D1", None, true)]);
        let service = WindowService::new(source.clone());
        let sub = service.subscribe();
        service.set_pinned("1", true).unwrap();
        drop(sub);

        source.set_read_error(Some(WindowReadError::Locked));
        let sub = service.subscribe();
        let snap = sub.snapshot();
        assert_eq!(snap.status, WindowStatus::Locked);
        assert_eq!(snap.windows.len(), 1);
        assert!(snap.windows[0].pinned);
        assert_eq!(
            service.set_pinned("1", false).unwrap_err(),
            WindowPinError::Locked
        );
        drop(sub);
    }

    #[test]
    fn pin_is_dropped_when_window_closes_and_never_persisted() {
        let source = FakeSource::new(vec![raw("1", "com.example.a", "A", "D1", None, true)]);
        let service = WindowService::new(source.clone());
        let _sub = service.subscribe();
        service.set_pinned("1", true).unwrap();
        source.set(Vec::new());
        let snap = wait_for(&service, |snapshot| snapshot.windows.is_empty());
        assert!(snap.windows.is_empty());
        source.set(vec![raw("1", "com.example.a", "A", "D1", None, true)]);
        let snap = wait_for(&service, |snapshot| !snapshot.windows.is_empty());
        assert!(!snap.windows[0].pinned);
        assert!(!service.set_pinned("missing", true).is_ok());
    }

    #[test]
    fn toggle_zoom_focuses_first_and_keeps_order() {
        let source = FakeSource::new(vec![
            raw("1", "com.example.a", "A", "D1", None, true),
            raw("2", "com.example.b", "B", "D1", None, false),
        ]);
        let service = WindowService::new(source.clone());
        let _sub = service.subscribe();
        service.toggle_zoom("2").unwrap();
        assert_eq!(source.focus_calls.lock().unwrap().as_slice(), ["2"]);
        assert_eq!(source.zoom_calls.lock().unwrap().as_slice(), ["2"]);
        assert!(
            source
                .windows
                .lock()
                .unwrap()
                .iter()
                .find(|w| w.id == "2")
                .unwrap()
                .zoomed
        );
        service.refresh();
        let snap = wait_for(&service, |snapshot| {
            snapshot
                .windows
                .iter()
                .any(|window| window.id == "2" && window.current)
        });
        assert_eq!(ids(&snap), ["1", "2"]);
        assert!(snap.windows[1].zoomed);
        assert!(snap.windows[1].current);
    }
}
