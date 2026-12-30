use std::collections::VecDeque;
use std::fs;
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{ClientConfig, ClientConnection, DigitallySignedStruct, SignatureScheme, StreamOwned};

use serde_json::{Value, json};

use crate::core::action::{ActionError, ActionFailure};
use crate::core::actuator::DesktopActions;
use crate::core::agents::{AgentFocusError, AgentProvider, AgentStatus, RawAgent};
use crate::core::focus::{RawSnapshot, TargetPublisher, TargetWatchHandle, TargetWatcher};
use crate::core::input::{MouseButton, ScrollDelta, ScrollMotion, ScrollPhase, ZoomPhase};
use crate::core::keys::KeyChord;
use crate::core::paste::PasteSuffix;
use crate::core::system::Autostart;
use crate::core::windows::{
    RawWindow, WindowActionError, WindowReadError, WindowSource, WindowWake, WindowWatchHandle,
};
use crate::core::{Backend, PasteStatus};

pub(crate) const TEST_PAIR_TOKEN: &str = "test_pair_token_0123456789abcdefghijklmnopqrstuvwxyz";

pub(crate) struct TempDir(pub(crate) PathBuf);

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

pub(crate) fn temp_dir() -> TempDir {
    let path = std::env::temp_dir().join(format!(
        "cursordrop-test-{}-{}",
        std::process::id(),
        super::config::random_urlsafe(8)
    ));
    fs::create_dir_all(&path).expect("create temp dir");
    TempDir(path)
}

pub(crate) fn free_port() -> u16 {
    let listener = TcpListener::bind(("127.0.0.1", 0)).expect("bind ephemeral port");
    listener.local_addr().expect("local addr").port()
}

pub(crate) fn wait_until_port_released(port: u16) {
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let deadline = Instant::now() + Duration::from_secs(2);
    loop {
        if TcpStream::connect_timeout(&address, Duration::from_millis(200)).is_err() {
            return;
        }
        assert!(
            Instant::now() < deadline,
            "port {port} was not released after switching away"
        );
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[derive(Default)]
pub(crate) struct FakeActions {
    pub(crate) calls: AtomicUsize,
    pub(crate) texts: Mutex<Vec<String>>,
    pub(crate) suffixes: Mutex<Vec<PasteSuffix>>,
    pub(crate) key_chords: Mutex<Vec<KeyChord>>,
    pub(crate) mouse_moves: Mutex<Vec<(i32, i32)>>,
    pub(crate) mouse_motion_pending: Mutex<[f64; 2]>,
    pub(crate) scrolls: Mutex<Vec<i32>>,
    pub(crate) scroll_pixels: Mutex<Vec<(ScrollDelta, Option<ScrollPhase>)>>,
    pub(crate) scroll_motion_pending: Mutex<[f64; 2]>,
    pub(crate) zoom_frames: Mutex<Vec<(i32, ZoomPhase)>>,
    pub(crate) clicks: Mutex<Vec<MouseButton>>,
    pub(crate) left_buttons: Mutex<Vec<bool>>,
    pub(crate) failures: Mutex<VecDeque<ActionFailure>>,
    pub(crate) key_failures: Mutex<VecDeque<ActionFailure>>,
    pub(crate) input_failures: Mutex<VecDeque<ActionFailure>>,
    pub(crate) delay_ms: AtomicU64,
    pub(crate) panic_on_key: std::sync::atomic::AtomicBool,
    pub(crate) panic_on_input: std::sync::atomic::AtomicBool,
    pub(crate) drag_end_fails: std::sync::atomic::AtomicBool,
    pub(crate) events: Mutex<Vec<&'static str>>,
    pub(crate) preflight_failures: Mutex<VecDeque<ActionFailure>>,
    paste_gate: PasteGate,
}

#[derive(Default)]
struct PasteGate {
    held: Mutex<bool>,
    released: std::sync::Condvar,
}

impl FakeActions {
    pub(crate) fn set_preflight_failure(&self, failure: Option<ActionFailure>) {
        let mut failures = self.preflight_failures.lock().unwrap();
        failures.clear();
        if let Some(failure) = failure {
            failures.push_back(failure);
        }
    }

    pub(crate) fn set_failure(&self, failure: Option<ActionFailure>) {
        let mut failures = self.failures.lock().unwrap();
        failures.clear();
        if let Some(failure) = failure {
            failures.push_back(failure);
        }
    }

    pub(crate) fn set_key_failure(&self, failure: Option<ActionFailure>) {
        let mut failures = self.key_failures.lock().unwrap();
        failures.clear();
        if let Some(failure) = failure {
            failures.push_back(failure);
        }
    }

    pub(crate) fn set_delay_ms(&self, delay_ms: u64) {
        self.delay_ms.store(delay_ms, Ordering::SeqCst);
    }

    pub(crate) fn hold_paste(&self) {
        *self.paste_gate.held.lock().unwrap() = true;
    }

    pub(crate) fn release_paste(&self) {
        let mut held = self.paste_gate.held.lock().unwrap();
        *held = false;
        self.paste_gate.released.notify_all();
    }

    pub(crate) fn set_panic_on_key(&self, panic: bool) {
        self.panic_on_key.store(panic, Ordering::SeqCst);
    }

    pub(crate) fn set_input_failure(&self, failure: Option<ActionFailure>) {
        let mut failures = self.input_failures.lock().unwrap();
        failures.clear();
        if let Some(failure) = failure {
            failures.push_back(failure);
        }
    }

    pub(crate) fn set_panic_on_input(&self, panic: bool) {
        self.panic_on_input.store(panic, Ordering::SeqCst);
    }

    pub(crate) fn set_drag_end_failure(&self, fail: bool) {
        self.drag_end_fails.store(fail, Ordering::SeqCst);
    }

    pub(crate) fn push_input_failure(&self, failure: ActionFailure) {
        self.input_failures.lock().unwrap().push_back(failure);
    }

    pub(crate) fn take_input_failure(&self) -> Option<ActionFailure> {
        self.input_failures.lock().unwrap().pop_front()
    }
}

impl DesktopActions for FakeActions {
    fn preflight(&self) -> Result<(), ActionFailure> {
        match self.preflight_failures.lock().unwrap().pop_front() {
            Some(failure) => Err(failure),
            None => Ok(()),
        }
    }

    fn paste(&self, text: &str, suffix: PasteSuffix) -> Result<(), ActionFailure> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        self.events.lock().unwrap().push("paste-start");
        self.texts.lock().unwrap().push(text.to_string());
        self.suffixes.lock().unwrap().push(suffix);
        let delay = self.delay_ms.load(Ordering::SeqCst);
        if delay > 0 {
            std::thread::sleep(Duration::from_millis(delay));
        }
        let mut held = self.paste_gate.held.lock().unwrap();
        while *held {
            held = self.paste_gate.released.wait(held).unwrap();
        }
        drop(held);
        let failure = self.failures.lock().unwrap().pop_front();
        self.events.lock().unwrap().push("paste-end");
        match failure {
            Some(failure) => Err(failure),
            None => Ok(()),
        }
    }

    fn send_key(&self, chord: &KeyChord) -> Result<(), ActionFailure> {
        self.events.lock().unwrap().push("key-start");
        self.key_chords.lock().unwrap().push(*chord);
        if self.panic_on_key.load(Ordering::SeqCst) {
            panic!("simulated key task panic");
        }
        let failure = self.key_failures.lock().unwrap().pop_front();
        self.events.lock().unwrap().push("key-end");
        match failure {
            Some(failure) => Err(failure),
            None => Ok(()),
        }
    }

    fn move_mouse(&self, dx: f64, dy: f64) -> Result<(), ActionFailure> {
        let (ix, iy) = {
            let mut pending = self.mouse_motion_pending.lock().unwrap();
            pending[0] += dx;
            pending[1] += dy;
            let ix = pending[0].trunc() as i32;
            let iy = pending[1].trunc() as i32;
            pending[0] -= f64::from(ix);
            pending[1] -= f64::from(iy);
            (ix, iy)
        };
        if ix == 0 && iy == 0 {
            return Ok(());
        }
        self.events.lock().unwrap().push("move-start");
        self.mouse_moves.lock().unwrap().push((ix, iy));
        if self.panic_on_input.load(Ordering::SeqCst) {
            panic!("simulated input task panic");
        }
        let failure = self.take_input_failure();
        self.events.lock().unwrap().push("move-end");
        match failure {
            Some(failure) => Err(failure),
            None => Ok(()),
        }
    }

    fn scroll(&self, steps: i32) -> Result<(), ActionFailure> {
        self.events.lock().unwrap().push("scroll-start");
        self.scrolls.lock().unwrap().push(steps);
        if self.panic_on_input.load(Ordering::SeqCst) {
            panic!("simulated input task panic");
        }
        let failure = self.take_input_failure();
        self.events.lock().unwrap().push("scroll-end");
        match failure {
            Some(failure) => Err(failure),
            None => Ok(()),
        }
    }

    fn scroll_motion(
        &self,
        delta: ScrollMotion,
        phase: Option<ScrollPhase>,
    ) -> Result<bool, ActionFailure> {
        let is_begin = matches!(
            phase,
            Some(ScrollPhase::DragBegin | ScrollPhase::MomentumBegin)
        );
        let is_end = matches!(phase, Some(ScrollPhase::DragEnd | ScrollPhase::MomentumEnd));
        let (dx, dy) = {
            let mut pending = self.scroll_motion_pending.lock().unwrap();
            if is_begin && pending[0] == 0.0 && pending[1] == 0.0 {
                *pending = [delta.x, delta.y];
            } else {
                pending[0] += delta.x;
                pending[1] += delta.y;
            }
            let dx = pending[0].trunc() as i32;
            let dy = pending[1].trunc() as i32;
            pending[0] -= f64::from(dx);
            pending[1] -= f64::from(dy);
            if is_end {
                *pending = [0.0, 0.0];
            }
            (dx, dy)
        };
        let posted = dx != 0 || dy != 0 || is_end;
        if !posted {
            return Ok(false);
        }
        self.events.lock().unwrap().push("scroll-pixels-start");
        self.scroll_pixels
            .lock()
            .unwrap()
            .push((ScrollDelta { x: dx, y: dy }, phase));
        if self.panic_on_input.load(Ordering::SeqCst) {
            panic!("simulated input task panic");
        }
        let failure = self.take_input_failure();
        self.events.lock().unwrap().push("scroll-pixels-end");
        match failure {
            Some(failure) => Err(failure),
            None => Ok(true),
        }
    }

    fn zoom(&self, delta: i32, phase: ZoomPhase) -> Result<(), ActionFailure> {
        self.events.lock().unwrap().push("zoom-start");
        self.zoom_frames.lock().unwrap().push((delta, phase));
        if self.panic_on_input.load(Ordering::SeqCst) {
            panic!("simulated input task panic");
        }
        let failure = self.take_input_failure();
        self.events.lock().unwrap().push("zoom-end");
        match failure {
            Some(failure) => Err(failure),
            None => Ok(()),
        }
    }

    fn zoom_end(&self) -> Result<(), ActionFailure> {
        self.events.lock().unwrap().push("zoom-end-frame");
        self.zoom_frames.lock().unwrap().push((0, ZoomPhase::End));
        Ok(())
    }

    fn click(&self, button: MouseButton) -> Result<(), ActionFailure> {
        self.events.lock().unwrap().push("click-start");
        self.clicks.lock().unwrap().push(button);
        if self.panic_on_input.load(Ordering::SeqCst) {
            panic!("simulated input task panic");
        }
        let failure = self.take_input_failure();
        self.events.lock().unwrap().push("click-end");
        match failure {
            Some(failure) => Err(failure),
            None => Ok(()),
        }
    }

    fn drag_begin(&self) -> Result<(), ActionFailure> {
        self.events.lock().unwrap().push("drag-begin");
        self.left_buttons.lock().unwrap().push(true);
        if self.panic_on_input.load(Ordering::SeqCst) {
            panic!("simulated input task panic");
        }
        let failure = self.take_input_failure();
        match failure {
            Some(failure) => Err(failure),
            None => Ok(()),
        }
    }

    fn drag_end(&self) -> Result<(), ActionFailure> {
        self.events.lock().unwrap().push("drag-end");
        self.left_buttons.lock().unwrap().push(false);
        if self.drag_end_fails.load(Ordering::SeqCst) {
            Err(ActionFailure::new(ActionError::MouseFailed))
        } else {
            Ok(())
        }
    }

    fn scroll_end(&self, phase: ScrollPhase) -> Result<(), ActionFailure> {
        *self.scroll_motion_pending.lock().unwrap() = [0.0, 0.0];
        self.events.lock().unwrap().push("scroll-end-frame");
        self.scroll_pixels
            .lock()
            .unwrap()
            .push((ScrollDelta::default(), Some(phase)));
        Ok(())
    }
}

pub(crate) struct FakeAutostart {
    pub(crate) enabled: Mutex<bool>,
    pub(crate) failure: Mutex<Option<String>>,
}

impl Default for FakeAutostart {
    fn default() -> Self {
        Self {
            enabled: Mutex::new(false),
            failure: Mutex::new(None),
        }
    }
}

impl Autostart for FakeAutostart {
    fn is_enabled(&self) -> Result<bool, String> {
        Ok(*self.enabled.lock().unwrap())
    }

    fn enable(&self) -> Result<(), String> {
        if let Some(message) = self.failure.lock().unwrap().clone() {
            return Err(message);
        }
        *self.enabled.lock().unwrap() = true;
        Ok(())
    }

    fn disable(&self) -> Result<(), String> {
        if let Some(message) = self.failure.lock().unwrap().clone() {
            return Err(message);
        }
        *self.enabled.lock().unwrap() = false;
        Ok(())
    }
}

pub(crate) struct FakeTargetWatcher {
    current: Mutex<RawSnapshot>,
    publisher: Mutex<Option<TargetPublisher>>,
    pub(crate) starts: AtomicUsize,
    pub(crate) reads: AtomicUsize,
    stops: Arc<AtomicUsize>,
}

impl FakeTargetWatcher {
    pub(crate) fn new() -> Arc<Self> {
        Arc::new(Self {
            current: Mutex::new(RawSnapshot::Unknown),
            publisher: Mutex::new(None),
            starts: AtomicUsize::new(0),
            reads: AtomicUsize::new(0),
            stops: Arc::new(AtomicUsize::new(0)),
        })
    }

    pub(crate) fn emit(&self, raw: RawSnapshot) {
        *self.current.lock().unwrap() = raw.clone();
        if let Some(publish) = self.publisher.lock().unwrap().clone() {
            publish(raw);
        }
    }

    pub(crate) fn stops(&self) -> usize {
        self.stops.load(Ordering::SeqCst)
    }
}

struct FakeTargetHandle {
    stops: Arc<AtomicUsize>,
}

impl TargetWatchHandle for FakeTargetHandle {
    fn stop(self: Box<Self>) {
        self.stops.fetch_add(1, Ordering::SeqCst);
    }
}

impl TargetWatcher for FakeTargetWatcher {
    fn read(&self) -> RawSnapshot {
        self.reads.fetch_add(1, Ordering::SeqCst);
        self.current.lock().unwrap().clone()
    }

    fn watch(&self, publish: TargetPublisher) -> Box<dyn TargetWatchHandle> {
        self.starts.fetch_add(1, Ordering::SeqCst);
        *self.publisher.lock().unwrap() = Some(publish);
        Box::new(FakeTargetHandle {
            stops: Arc::clone(&self.stops),
        })
    }
}

pub(crate) struct FakeAgentProvider {
    available: std::sync::atomic::AtomicBool,
    active: std::sync::atomic::AtomicBool,
    agents: Mutex<Vec<RawAgent>>,
    pub(crate) reads: AtomicUsize,
    pub(crate) focus_calls: Mutex<Vec<String>>,
    pub(crate) focus_error: Mutex<Option<AgentFocusError>>,
    pub(crate) zoom_calls: Mutex<Vec<String>>,
    pub(crate) zoom_error: Mutex<Option<AgentFocusError>>,
}

impl FakeAgentProvider {
    pub(crate) fn new() -> Arc<Self> {
        Arc::new(Self {
            available: std::sync::atomic::AtomicBool::new(false),
            active: std::sync::atomic::AtomicBool::new(true),
            agents: Mutex::new(Vec::new()),
            reads: AtomicUsize::new(0),
            focus_calls: Mutex::new(Vec::new()),
            focus_error: Mutex::new(None),
            zoom_calls: Mutex::new(Vec::new()),
            zoom_error: Mutex::new(None),
        })
    }

    pub(crate) fn set_available(&self, available: bool) {
        self.available.store(available, Ordering::SeqCst);
    }

    pub(crate) fn set_active(&self, active: bool) {
        self.active.store(active, Ordering::SeqCst);
    }

    pub(crate) fn set_agents(&self, agents: Vec<RawAgent>) {
        *self.agents.lock().unwrap() = agents;
    }

    pub(crate) fn set_focus_error(&self, error: Option<AgentFocusError>) {
        *self.focus_error.lock().unwrap() = error;
    }

    pub(crate) fn focus_calls(&self) -> Vec<String> {
        self.focus_calls.lock().unwrap().clone()
    }

    pub(crate) fn set_zoom_error(&self, error: Option<AgentFocusError>) {
        *self.zoom_error.lock().unwrap() = error;
    }

    pub(crate) fn zoom_calls(&self) -> Vec<String> {
        self.zoom_calls.lock().unwrap().clone()
    }
}

impl AgentProvider for FakeAgentProvider {
    fn id(&self) -> &'static str {
        "herdr"
    }

    fn name(&self) -> &'static str {
        "Herdr"
    }

    fn active(&self) -> bool {
        self.active.load(Ordering::SeqCst)
    }

    fn read(&self) -> Option<Vec<RawAgent>> {
        self.reads.fetch_add(1, Ordering::SeqCst);
        if !self.available.load(Ordering::SeqCst) {
            return None;
        }
        Some(self.agents.lock().unwrap().clone())
    }

    fn focus(&self, agent_id: &str) -> Result<(), AgentFocusError> {
        self.focus_calls.lock().unwrap().push(agent_id.to_string());
        match self.focus_error.lock().unwrap().clone() {
            Some(error) => Err(error),
            None => Ok(()),
        }
    }

    fn toggle_zoom(&self, agent_id: &str) -> Result<(), AgentFocusError> {
        self.zoom_calls.lock().unwrap().push(agent_id.to_string());
        match self.zoom_error.lock().unwrap().clone() {
            Some(error) => Err(error),
            None => Ok(()),
        }
    }
}

pub(crate) struct FakeWindowSource {
    windows: Mutex<Vec<RawWindow>>,
    read_error: Mutex<Option<WindowReadError>>,
    pub(crate) focus_calls: Mutex<Vec<String>>,
    pub(crate) zoom_calls: Mutex<Vec<String>>,
    pub(crate) focus_error: Mutex<Option<WindowActionError>>,
    pub(crate) zoom_error: Mutex<Option<WindowActionError>>,
    wake: Mutex<Option<WindowWake>>,
}

struct FakeWindowHandle;

impl WindowWatchHandle for FakeWindowHandle {
    fn stop(self: Box<Self>) {}
}

impl FakeWindowSource {
    pub(crate) fn new() -> Arc<Self> {
        Arc::new(Self {
            windows: Mutex::new(Vec::new()),
            read_error: Mutex::new(None),
            focus_calls: Mutex::new(Vec::new()),
            zoom_calls: Mutex::new(Vec::new()),
            focus_error: Mutex::new(None),
            zoom_error: Mutex::new(None),
            wake: Mutex::new(None),
        })
    }

    pub(crate) fn set_windows(&self, windows: Vec<RawWindow>) {
        *self.windows.lock().unwrap() = windows;
        let wake = self.wake.lock().unwrap().clone();
        if let Some(wake) = wake {
            wake();
        }
    }

    pub(crate) fn set_read_error(&self, error: Option<WindowReadError>) {
        *self.read_error.lock().unwrap() = error;
    }

    pub(crate) fn focus_calls(&self) -> Vec<String> {
        self.focus_calls.lock().unwrap().clone()
    }

    pub(crate) fn zoom_calls(&self) -> Vec<String> {
        self.zoom_calls.lock().unwrap().clone()
    }
}

impl WindowSource for FakeWindowSource {
    fn read(&self) -> Result<Vec<RawWindow>, WindowReadError> {
        if let Some(error) = *self.read_error.lock().unwrap() {
            return Err(error);
        }
        Ok(self.windows.lock().unwrap().clone())
    }

    fn focus(&self, id: &str) -> Result<(), WindowActionError> {
        self.focus_calls.lock().unwrap().push(id.to_string());
        if let Some(error) = self.focus_error.lock().unwrap().clone() {
            return Err(error);
        }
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
        Box::new(FakeWindowHandle)
    }
}

pub(crate) fn sample_raw_window(
    id: &str,
    app_id: &str,
    title: &str,
    display_id: &str,
    display: &str,
    current: bool,
) -> RawWindow {
    RawWindow {
        id: id.to_string(),
        app_id: app_id.to_string(),
        app: app_id.to_string(),
        title: title.to_string(),
        display_id: display_id.to_string(),
        display: display.to_string(),
        space_id: Some("1".to_string()),
        space: Some("桌面 1".to_string()),
        current,
        zoomed: false,
    }
}

pub(crate) fn sample_raw_agent(
    id: &str,
    space: &str,
    status: AgentStatus,
    focused: bool,
) -> RawAgent {
    RawAgent {
        id: id.to_string(),
        space: space.to_string(),
        tab: "1".to_string(),
        title: "Agents".to_string(),
        app: "pi".to_string(),
        machine: String::new(),
        status,
        since: None,
        focused,
        zoomed: false,
        ssh: String::new(),
    }
}

pub(crate) struct TestEnv {
    pub(crate) backend: Backend,
    pub(crate) port: u16,
    pub(crate) actions: Arc<FakeActions>,
    pub(crate) autostart: Arc<FakeAutostart>,
    pub(crate) status: Arc<Mutex<PasteStatus>>,
    pub(crate) wake_count: Arc<AtomicUsize>,
    pub(crate) target_watcher: Arc<FakeTargetWatcher>,
    pub(crate) agent_provider: Arc<FakeAgentProvider>,
    pub(crate) window_source: Arc<FakeWindowSource>,
}

impl TestEnv {
    pub(crate) fn new(data_dir: &Path, port: u16) -> Self {
        fs::create_dir_all(data_dir).expect("create data dir");
        fs::write(
            data_dir.join("config.json"),
            serde_json::to_vec_pretty(&json!({
                "pairToken": TEST_PAIR_TOKEN,
                "port": port,
            }))
            .unwrap(),
        )
        .expect("write test config");
        Self::build(data_dir, Duration::from_secs(120))
    }

    pub(crate) fn new_with_ttl(data_dir: &Path, port: u16, ttl: Duration) -> Self {
        fs::create_dir_all(data_dir).expect("create data dir");
        fs::write(
            data_dir.join("config.json"),
            serde_json::to_vec_pretty(&json!({
                "pairToken": TEST_PAIR_TOKEN,
                "port": port,
            }))
            .unwrap(),
        )
        .expect("write test config");
        Self::build(data_dir, ttl)
    }

    pub(crate) fn existing(data_dir: &Path) -> Self {
        Self::build(data_dir, Duration::from_secs(120))
    }

    pub(crate) fn build(data_dir: &Path, ttl: Duration) -> Self {
        let actions = Arc::new(FakeActions::default());
        let autostart = Arc::new(FakeAutostart::default());
        let status = Arc::new(Mutex::new(PasteStatus {
            accessibility_granted: true,
            secure_input: false,
        }));
        let status_for_provider = status.clone();
        let provider: Arc<dyn Fn() -> PasteStatus + Send + Sync> =
            Arc::new(move || *status_for_provider.lock().unwrap());
        let target_watcher = FakeTargetWatcher::new();
        let agent_provider = FakeAgentProvider::new();
        let window_source = FakeWindowSource::new();
        let backend = Backend::create_for_test(
            data_dir.to_path_buf(),
            actions.clone(),
            autostart.clone(),
            provider,
            target_watcher.clone(),
            vec![agent_provider.clone()],
            window_source.clone(),
            ttl,
        )
        .expect("create backend");

        let wake_count = Arc::new(AtomicUsize::new(0));
        let wake_count_clone = wake_count.clone();
        backend.set_wake(Box::new(move || {
            wake_count_clone.fetch_add(1, Ordering::SeqCst);
        }));

        let port = backend.snapshot().port;
        Self {
            backend,
            port,
            actions,
            autostart,
            status,
            wake_count,
            target_watcher,
            agent_provider,
            window_source,
        }
    }

    pub(crate) fn wake_count(&self) -> usize {
        self.wake_count.load(Ordering::SeqCst)
    }
}

type TestTlsStream = StreamOwned<ClientConnection, TcpStream>;

#[derive(Debug)]
struct AcceptAnyServerCert;

impl ServerCertVerifier for AcceptAnyServerCert {
    fn verify_server_cert(
        &self,
        _end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls12_signature(
            message,
            cert,
            dss,
            &rustls::crypto::ring::default_provider().signature_verification_algorithms,
        )
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls13_signature(
            message,
            cert,
            dss,
            &rustls::crypto::ring::default_provider().signature_verification_algorithms,
        )
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        rustls::crypto::ring::default_provider()
            .signature_verification_algorithms
            .supported_schemes()
    }
}

fn test_tls_config() -> Arc<ClientConfig> {
    static CONFIG: OnceLock<Arc<ClientConfig>> = OnceLock::new();
    CONFIG
        .get_or_init(|| {
            let provider = Arc::new(rustls::crypto::ring::default_provider());
            let config = ClientConfig::builder_with_provider(provider)
                .with_safe_default_protocol_versions()
                .expect("client TLS versions")
                .dangerous()
                .with_custom_certificate_verifier(Arc::new(AcceptAnyServerCert))
                .with_no_client_auth();
            Arc::new(config)
        })
        .clone()
}

fn connect_tls(port: u16) -> TestTlsStream {
    let stream = TcpStream::connect(("127.0.0.1", port))
        .unwrap_or_else(|error| panic!("connect to 127.0.0.1:{port} failed: {error}"));
    stream
        .set_read_timeout(Some(Duration::from_secs(5)))
        .unwrap();
    stream
        .set_write_timeout(Some(Duration::from_secs(5)))
        .unwrap();
    let name = ServerName::from(std::net::Ipv4Addr::LOCALHOST);
    let connection =
        ClientConnection::new(test_tls_config(), name).expect("create TLS client connection");
    StreamOwned::new(connection, stream)
}

pub(crate) struct HttpResponse {
    pub(crate) status: u16,
    pub(crate) headers: Vec<(String, String)>,
    pub(crate) body: Vec<u8>,
}

impl HttpResponse {
    pub(crate) fn body_string(&self) -> String {
        String::from_utf8_lossy(&self.body).to_string()
    }

    pub(crate) fn json(&self) -> Value {
        serde_json::from_slice(&self.body).unwrap_or_else(|error| {
            panic!(
                "invalid JSON response: {error}; body={:?}",
                self.body_string()
            )
        })
    }

    pub(crate) fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(key, _)| key.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }
}

pub(crate) fn find_bytes(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() {
        return Some(0);
    }
    haystack
        .windows(needle.len())
        .position(|window| window == needle)
}

pub(crate) fn decode_chunked(mut data: &[u8]) -> Vec<u8> {
    let mut output = Vec::new();
    while let Some(position) = find_bytes(data, b"\r\n") {
        let size_text = String::from_utf8_lossy(&data[..position]);
        let size = usize::from_str_radix(size_text.trim(), 16).unwrap_or(0);
        data = &data[position + 2..];
        if size == 0 {
            break;
        }
        if data.len() < size {
            output.extend_from_slice(data);
            break;
        }
        output.extend_from_slice(&data[..size]);
        data = &data[size..];
        if data.starts_with(b"\r\n") {
            data = &data[2..];
        }
    }
    output
}

pub(crate) fn request(
    port: u16,
    method: &str,
    path: &str,
    headers: &[(&str, &str)],
    body: Option<&str>,
) -> HttpResponse {
    let mut stream = connect_tls(port);

    let mut raw =
        format!("{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n");
    for (name, value) in headers {
        raw.push_str(&format!("{name}: {value}\r\n"));
    }
    if let Some(body) = body {
        raw.push_str("Content-Type: application/json\r\n");
        raw.push_str(&format!("Content-Length: {}\r\n", body.len()));
    }
    raw.push_str("\r\n");
    if let Some(body) = body {
        raw.push_str(body);
    }
    use std::io::{Read, Write};
    stream.write_all(raw.as_bytes()).unwrap();
    stream.flush().unwrap();

    let mut buffer = Vec::new();
    stream.read_to_end(&mut buffer).unwrap();

    let header_end = find_bytes(&buffer, b"\r\n\r\n").unwrap_or_else(|| {
        panic!(
            "no header terminator in response: {:?}",
            String::from_utf8_lossy(&buffer)
        )
    });
    let header_text = String::from_utf8_lossy(&buffer[..header_end]).to_string();
    let mut lines = header_text.split("\r\n");
    let status_line = lines.next().unwrap_or("");
    let status = status_line
        .split_whitespace()
        .nth(1)
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or_else(|| panic!("bad status line: {status_line:?}"));
    let headers = lines
        .filter_map(|line| {
            line.split_once(':')
                .map(|(name, value)| (name.trim().to_string(), value.trim().to_string()))
        })
        .collect::<Vec<_>>();
    let raw_body = &buffer[header_end + 4..];
    let chunked = headers.iter().any(|(name, value)| {
        name.eq_ignore_ascii_case("transfer-encoding") && value.contains("chunked")
    });
    let body = if chunked {
        decode_chunked(raw_body)
    } else {
        raw_body.to_vec()
    };
    HttpResponse {
        status,
        headers,
        body,
    }
}

pub(crate) fn bearer_header(token: &str) -> String {
    format!("Bearer {token}")
}

pub(crate) fn pair_request(port: u16, token: &str, device_id: &str, name: &str) -> HttpResponse {
    let body = json!({
        "token": token,
        "deviceId": device_id,
        "name": name,
        "client": "web"
    })
    .to_string();
    request(port, "POST", "/api/pair/request", &[], Some(&body))
}

pub(crate) fn pair_status(port: u16, request_id: &str) -> HttpResponse {
    request(
        port,
        "GET",
        &format!("/api/pair/status?requestId={request_id}"),
        &[],
        None,
    )
}

pub(crate) fn session(port: u16, token: &str) -> HttpResponse {
    let authorization = bearer_header(token);
    request(
        port,
        "GET",
        "/api/session",
        &[("Authorization", authorization.as_str())],
        None,
    )
}

pub(crate) fn post_message(port: u16, token: &str, payload: Value) -> HttpResponse {
    let authorization = bearer_header(token);
    request(
        port,
        "POST",
        "/api/messages",
        &[("Authorization", authorization.as_str())],
        Some(&payload.to_string()),
    )
}

pub(crate) fn post_key(port: u16, token: &str, payload: Value) -> HttpResponse {
    let authorization = bearer_header(token);
    request(
        port,
        "POST",
        "/api/keys",
        &[("Authorization", authorization.as_str())],
        Some(&payload.to_string()),
    )
}

pub(crate) fn get_messages(port: u16, token: &str, path: &str) -> HttpResponse {
    let authorization = bearer_header(token);
    request(
        port,
        "GET",
        path,
        &[("Authorization", authorization.as_str())],
        None,
    )
}

pub(crate) fn delete_message(port: u16, token: &str, id: &str) -> HttpResponse {
    let authorization = bearer_header(token);
    request(
        port,
        "DELETE",
        &format!("/api/messages/{id}"),
        &[("Authorization", authorization.as_str())],
        None,
    )
}

pub(crate) fn pair_and_approve(env: &TestEnv, device_id: &str, name: &str) -> String {
    let pair_token = env.backend.snapshot().pair_token;
    let response = pair_request(env.port, &pair_token, device_id, name);
    assert_eq!(response.status, 200, "{}", response.body_string());
    let body = response.json();
    let request_id = body["requestId"].as_str().unwrap().to_string();
    env.backend.resolve_pending(&request_id, true);
    let status = pair_status(env.port, &request_id);
    assert_eq!(status.status, 200);
    let status_body = status.json();
    assert_eq!(status_body["status"], "approved");
    status_body["deviceToken"].as_str().unwrap().to_string()
}

pub(crate) fn set_config_port(data_dir: &Path, port: u16) {
    let path = data_dir.join("config.json");
    let mut config: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
    config["port"] = json!(port);
    fs::write(&path, serde_json::to_vec_pretty(&config).unwrap()).unwrap();
}

pub(crate) fn read_config(data_dir: &Path) -> Value {
    serde_json::from_slice(&fs::read(data_dir.join("config.json")).unwrap()).unwrap()
}

pub(crate) struct WsClient {
    pub(crate) stream: TestTlsStream,
    pub(crate) buffered: Vec<u8>,
}

impl WsClient {
    pub(crate) fn connect(port: u16, origin: Option<&str>) -> Self {
        use std::io::{Read, Write};

        let mut stream = connect_tls(port);
        let mut raw = format!(
            "GET /api/input HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n"
        );
        if let Some(origin) = origin {
            raw.push_str(&format!("Origin: {origin}\r\n"));
        }
        raw.push_str("\r\n");
        stream.write_all(raw.as_bytes()).unwrap();
        stream.flush().unwrap();

        let mut header = Vec::new();
        let mut byte = [0u8; 1];
        loop {
            stream.read_exact(&mut byte).unwrap();
            header.push(byte[0]);
            if header.ends_with(b"\r\n\r\n") {
                break;
            }
            assert!(
                header.len() < 8192,
                "oversized WebSocket handshake response"
            );
        }
        let text = String::from_utf8_lossy(&header);
        let status = text.lines().next().unwrap_or("");
        assert!(
            status.starts_with("HTTP/1.1 101"),
            "WebSocket handshake failed: {status}; headers={text}"
        );
        Self {
            stream,
            buffered: Vec::new(),
        }
    }

    pub(crate) fn write_all(&mut self, bytes: &[u8]) {
        use std::io::Write;
        self.stream.write_all(bytes).unwrap();
        self.stream.flush().unwrap();
    }

    pub(crate) fn send_text(&mut self, text: &str) {
        let payload = text.as_bytes();
        let mask = [0x12u8, 0x34, 0x56, 0x78];
        let mut frame = Vec::with_capacity(payload.len() + 14);
        frame.push(0x81);
        if payload.len() < 126 {
            frame.push(0x80 | payload.len() as u8);
        } else if payload.len() <= 65535 {
            frame.push(0x80 | 126);
            frame.extend_from_slice(&(payload.len() as u16).to_be_bytes());
        } else {
            frame.push(0x80 | 127);
            frame.extend_from_slice(&(payload.len() as u64).to_be_bytes());
        }
        frame.extend_from_slice(&mask);
        for (index, byte) in payload.iter().enumerate() {
            frame.push(byte ^ mask[index % 4]);
        }
        self.write_all(&frame);
    }

    pub(crate) fn read_exact_bytes(&mut self, out: &mut [u8]) -> bool {
        use std::io::Read;
        let mut filled = 0;
        while filled < out.len() {
            if !self.buffered.is_empty() {
                let take = (out.len() - filled).min(self.buffered.len());
                out[filled..filled + take].copy_from_slice(&self.buffered[..take]);
                self.buffered.drain(..take);
                filled += take;
                continue;
            }
            match self.stream.read(&mut out[filled..]) {
                Ok(0) => return false,
                Ok(read) => filled += read,
                Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(error) => panic!("WebSocket read failed: {error}"),
            }
        }
        true
    }

    pub(crate) fn read_frame(&mut self) -> Option<(u8, Vec<u8>)> {
        let mut head = [0u8; 2];
        if !self.read_exact_bytes(&mut head) {
            return None;
        }
        let opcode = head[0] & 0x0f;
        let masked = head[1] & 0x80 != 0;
        let mut length = usize::from(head[1] & 0x7f);
        if length == 126 {
            let mut bytes = [0u8; 2];
            if !self.read_exact_bytes(&mut bytes) {
                return None;
            }
            length = usize::from(u16::from_be_bytes(bytes));
        } else if length == 127 {
            let mut bytes = [0u8; 8];
            if !self.read_exact_bytes(&mut bytes) {
                return None;
            }
            length = usize::try_from(u64::from_be_bytes(bytes)).unwrap();
        }
        let mut mask = [0u8; 4];
        if masked && !self.read_exact_bytes(&mut mask) {
            return None;
        }
        let mut payload = vec![0u8; length];
        if !self.read_exact_bytes(&mut payload) {
            return None;
        }
        if masked {
            for (index, byte) in payload.iter_mut().enumerate() {
                *byte ^= mask[index % 4];
            }
        }
        Some((opcode, payload))
    }

    pub(crate) fn next_json(&mut self) -> Option<Value> {
        loop {
            let (opcode, payload) = self.read_frame()?;
            match opcode {
                0x1 => {
                    return Some(
                        serde_json::from_slice(&payload).expect("server sent invalid JSON frame"),
                    );
                }
                0x8 => return None,
                0x9 | 0xa => continue,
                other => panic!("unexpected server frame opcode {other}"),
            }
        }
    }
}

pub(crate) fn ws_rejection(port: u16, origin: &str) -> (u16, String, Value) {
    use std::io::{Read, Write};

    let mut stream = connect_tls(port);
    let raw = format!(
        "GET /api/input HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\nOrigin: {origin}\r\n\r\n"
    );
    stream.write_all(raw.as_bytes()).unwrap();
    stream.flush().unwrap();

    let mut header = Vec::new();
    let mut byte = [0u8; 1];
    loop {
        stream.read_exact(&mut byte).unwrap();
        header.push(byte[0]);
        if header.ends_with(b"\r\n\r\n") {
            break;
        }
        assert!(header.len() < 8192, "oversized rejection response");
    }
    let text = String::from_utf8_lossy(&header).to_string();
    let status = text
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .and_then(|value| value.parse::<u16>().ok())
        .expect("status line");
    let content_length = text
        .lines()
        .filter_map(|line| line.split_once(':'))
        .find(|(name, _)| name.eq_ignore_ascii_case("content-length"))
        .and_then(|(_, value)| value.trim().parse::<usize>().ok())
        .unwrap_or(0);
    let mut body = vec![0u8; content_length];
    if content_length > 0 {
        stream.read_exact(&mut body).unwrap();
    }
    let json: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
    (status, text, json)
}

pub(crate) fn ws_authenticated(port: u16, token: &str) -> WsClient {
    let origin = format!("https://127.0.0.1:{port}");
    let mut client = WsClient::connect(port, Some(&origin));
    client.send_text(&json!({"type": "auth", "token": token}).to_string());
    let ready = client.next_json().expect("expected ready frame");
    assert_eq!(ready["type"], "ready");
    assert_eq!(ready["platform"], super::platform_name());
    client
}

pub(crate) fn first_stylesheet_path(html: &str) -> String {
    let tag_index = html
        .find("rel=\"stylesheet\"")
        .expect("index.html should reference a stylesheet");
    let rest = &html[tag_index..];
    let href_index = rest
        .find("href=\"")
        .expect("stylesheet link should have href");
    let after = &rest[href_index + 6..];
    let end = after.find('"').expect("stylesheet href should be quoted");
    after[..end].trim_start_matches("./").to_string()
}

pub(crate) struct SseClient {
    stream: TestTlsStream,
    raw: Vec<u8>,
    body: Vec<u8>,
    chunked: bool,
    eof: bool,
}

impl SseClient {
    pub(crate) fn open(port: u16, path: &str, headers: &[(&str, &str)]) -> Self {
        use std::io::{Read, Write};
        let mut stream = connect_tls(port);
        let mut raw =
            format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n");
        for (name, value) in headers {
            raw.push_str(&format!("{name}: {value}\r\n"));
        }
        raw.push_str("\r\n");
        stream.write_all(raw.as_bytes()).unwrap();
        stream.flush().unwrap();

        let mut buffer = Vec::new();
        let mut chunk = [0u8; 1024];
        let header_end = loop {
            if let Some(index) = find_bytes(&buffer, b"\r\n\r\n") {
                break index;
            }
            let read = stream.read(&mut chunk).unwrap();
            assert!(read > 0, "connection closed before SSE headers");
            buffer.extend_from_slice(&chunk[..read]);
        };
        let header_text = String::from_utf8_lossy(&buffer[..header_end]).to_string();
        let mut lines = header_text.split("\r\n");
        let status_line = lines.next().unwrap_or("");
        let status = status_line
            .split_whitespace()
            .nth(1)
            .and_then(|value| value.parse::<u16>().ok())
            .unwrap_or_else(|| panic!("bad status line: {status_line:?}"));
        assert_eq!(status, 200, "SSE headers: {header_text}");
        let chunked = lines.any(|line| {
            line.split_once(':').is_some_and(|(name, value)| {
                name.eq_ignore_ascii_case("transfer-encoding") && value.contains("chunked")
            })
        });
        let rest = buffer[header_end + 4..].to_vec();
        let mut client = Self {
            stream,
            raw: Vec::new(),
            body: Vec::new(),
            chunked,
            eof: false,
        };
        if chunked {
            client.raw = rest;
            client.decode_chunks();
        } else {
            client.body = rest;
        }
        client
    }

    fn decode_chunks(&mut self) {
        loop {
            let Some(line_end) = find_bytes(&self.raw, b"\r\n") else {
                return;
            };
            let size_text = String::from_utf8_lossy(&self.raw[..line_end]);
            let size = usize::from_str_radix(size_text.trim(), 16).unwrap_or(0);
            if size == 0 {
                self.eof = true;
                return;
            }
            let data_start = line_end + 2;
            let data_end = data_start + size;
            if self.raw.len() < data_end + 2 {
                return;
            }
            self.body.extend_from_slice(&self.raw[data_start..data_end]);
            self.raw.drain(..data_end + 2);
        }
    }

    fn pump(&mut self, timeout: Duration) -> bool {
        use std::io::Read;
        let deadline = Instant::now() + timeout;
        loop {
            if self.chunked {
                self.decode_chunks();
            }
            if self.body.windows(2).any(|window| window == b"\n\n") {
                return true;
            }
            if self.eof {
                return false;
            }
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return false;
            }
            let _ = self
                .stream
                .get_ref()
                .set_read_timeout(Some(remaining.min(Duration::from_millis(100))));
            let mut chunk = [0u8; 1024];
            match self.stream.read(&mut chunk) {
                Ok(0) => {
                    self.eof = true;
                    return false;
                }
                Ok(read) => {
                    if self.chunked {
                        self.raw.extend_from_slice(&chunk[..read]);
                        self.decode_chunks();
                    } else {
                        self.body.extend_from_slice(&chunk[..read]);
                    }
                }
                Err(error)
                    if matches!(
                        error.kind(),
                        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                    ) =>
                {
                    if Instant::now() >= deadline {
                        return false;
                    }
                }
                Err(_) => return false,
            }
        }
    }

    pub(crate) fn next_event(&mut self, timeout: Duration) -> Option<(String, String)> {
        let deadline = Instant::now() + timeout;
        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if !self.pump(remaining) {
                if self.eof && self.body.windows(2).all(|w| w != b"\n\n") {
                    return None;
                }
                if Instant::now() >= deadline {
                    return None;
                }
                continue;
            }
            let end = self
                .body
                .windows(2)
                .position(|window| window == b"\n\n")
                .expect("event delimiter");
            let frame: Vec<u8> = self.body.drain(..end + 2).collect();
            let text = String::from_utf8_lossy(&frame);
            let mut event = "message".to_string();
            let mut data = String::new();
            for line in text.lines() {
                if let Some(rest) = line.strip_prefix("event:") {
                    event = rest.trim().to_string();
                } else if let Some(rest) = line.strip_prefix("data:") {
                    if !data.is_empty() {
                        data.push('\n');
                    }
                    data.push_str(rest.trim_start());
                }
            }
            if data.is_empty() && event == "message" {
                continue;
            }
            return Some((event, data));
        }
    }
}
