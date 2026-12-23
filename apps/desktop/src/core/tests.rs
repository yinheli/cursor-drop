use std::collections::VecDeque;
use std::fs;
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::keys::{KeyChord, KeyId, Modifiers};
use super::paste::{PasteFailure, PasteSuffix, Paster};
use super::system::Autostart;
use super::{APP_VERSION, Backend, Lang, PasteStatus, PortError, PortFallback, ServiceError};

const TEST_PAIR_TOKEN: &str = "test_pair_token_0123456789abcdefghijklmnopqrstuvwxyz";

struct TempDir(PathBuf);

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn temp_dir() -> TempDir {
    let path = std::env::temp_dir().join(format!(
        "cursordrop-test-{}-{}",
        std::process::id(),
        super::config::random_urlsafe(8)
    ));
    fs::create_dir_all(&path).expect("create temp dir");
    TempDir(path)
}

fn free_port() -> u16 {
    let listener = TcpListener::bind(("127.0.0.1", 0)).expect("bind ephemeral port");
    listener.local_addr().expect("local addr").port()
}

/// Waits for a background listener stop to release `port` (the socket is closed off the UI
/// thread, so it can still accept for a brief moment after `set_port` returns).
fn wait_until_port_released(port: u16) {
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
struct FakePaster {
    calls: AtomicUsize,
    texts: Mutex<Vec<String>>,
    suffixes: Mutex<Vec<PasteSuffix>>,
    key_chords: Mutex<Vec<KeyChord>>,
    failures: Mutex<VecDeque<PasteFailure>>,
    key_failures: Mutex<VecDeque<PasteFailure>>,
    delay_ms: AtomicU64,
    panic_on_key: std::sync::atomic::AtomicBool,
    events: Mutex<Vec<&'static str>>,
}

impl FakePaster {
    fn set_failure(&self, failure: Option<PasteFailure>) {
        let mut failures = self.failures.lock().unwrap();
        failures.clear();
        if let Some(failure) = failure {
            failures.push_back(failure);
        }
    }

    fn set_key_failure(&self, failure: Option<PasteFailure>) {
        let mut failures = self.key_failures.lock().unwrap();
        failures.clear();
        if let Some(failure) = failure {
            failures.push_back(failure);
        }
    }

    fn set_delay_ms(&self, delay_ms: u64) {
        self.delay_ms.store(delay_ms, Ordering::SeqCst);
    }

    fn set_panic_on_key(&self, panic: bool) {
        self.panic_on_key.store(panic, Ordering::SeqCst);
    }
}

impl Paster for FakePaster {
    fn paste(&self, text: &str, suffix: PasteSuffix) -> Result<(), PasteFailure> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        self.events.lock().unwrap().push("paste-start");
        self.texts.lock().unwrap().push(text.to_string());
        self.suffixes.lock().unwrap().push(suffix);
        let delay = self.delay_ms.load(Ordering::SeqCst);
        if delay > 0 {
            std::thread::sleep(Duration::from_millis(delay));
        }
        let failure = self.failures.lock().unwrap().pop_front();
        self.events.lock().unwrap().push("paste-end");
        match failure {
            Some(failure) => Err(failure),
            None => Ok(()),
        }
    }

    fn send_key(&self, chord: &KeyChord) -> Result<(), PasteFailure> {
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
}

struct FakeAutostart {
    enabled: Mutex<bool>,
    failure: Mutex<Option<String>>,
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

struct TestEnv {
    backend: Backend,
    port: u16,
    paster: Arc<FakePaster>,
    autostart: Arc<FakeAutostart>,
    status: Arc<Mutex<PasteStatus>>,
    wake_count: Arc<AtomicUsize>,
}

impl TestEnv {
    fn new(data_dir: &Path, port: u16) -> Self {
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

    fn new_with_ttl(data_dir: &Path, port: u16, ttl: Duration) -> Self {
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

    fn existing(data_dir: &Path) -> Self {
        Self::build(data_dir, Duration::from_secs(120))
    }

    fn build(data_dir: &Path, ttl: Duration) -> Self {
        let paster = Arc::new(FakePaster::default());
        let autostart = Arc::new(FakeAutostart::default());
        let status = Arc::new(Mutex::new(PasteStatus {
            accessibility_granted: true,
            secure_input: false,
        }));
        let status_for_provider = status.clone();
        let provider: Arc<dyn Fn() -> PasteStatus + Send + Sync> =
            Arc::new(move || *status_for_provider.lock().unwrap());
        let backend = Backend::create_for_test(
            data_dir.to_path_buf(),
            paster.clone(),
            autostart.clone(),
            provider,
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
            paster,
            autostart,
            status,
            wake_count,
        }
    }

    fn wake_count(&self) -> usize {
        self.wake_count.load(Ordering::SeqCst)
    }
}

struct HttpResponse {
    status: u16,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

impl HttpResponse {
    fn body_string(&self) -> String {
        String::from_utf8_lossy(&self.body).to_string()
    }

    fn json(&self) -> Value {
        serde_json::from_slice(&self.body).unwrap_or_else(|error| {
            panic!(
                "invalid JSON response: {error}; body={:?}",
                self.body_string()
            )
        })
    }

    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(key, _)| key.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }
}

fn find_bytes(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() {
        return Some(0);
    }
    haystack
        .windows(needle.len())
        .position(|window| window == needle)
}

fn decode_chunked(mut data: &[u8]) -> Vec<u8> {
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

fn request(
    port: u16,
    method: &str,
    path: &str,
    headers: &[(&str, &str)],
    body: Option<&str>,
) -> HttpResponse {
    let mut stream = TcpStream::connect(("127.0.0.1", port))
        .unwrap_or_else(|error| panic!("connect to 127.0.0.1:{port} failed: {error}"));
    stream
        .set_read_timeout(Some(Duration::from_secs(5)))
        .unwrap();
    stream
        .set_write_timeout(Some(Duration::from_secs(5)))
        .unwrap();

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

fn bearer_header(token: &str) -> String {
    format!("Bearer {token}")
}

fn pair_request(port: u16, token: &str, device_id: &str, name: &str) -> HttpResponse {
    let body = json!({
        "token": token,
        "deviceId": device_id,
        "name": name,
        "client": "web"
    })
    .to_string();
    request(port, "POST", "/api/pair/request", &[], Some(&body))
}

fn pair_status(port: u16, request_id: &str) -> HttpResponse {
    request(
        port,
        "GET",
        &format!("/api/pair/status?requestId={request_id}"),
        &[],
        None,
    )
}

fn session(port: u16, token: &str) -> HttpResponse {
    let authorization = bearer_header(token);
    request(
        port,
        "GET",
        "/api/session",
        &[("Authorization", authorization.as_str())],
        None,
    )
}

fn post_message(port: u16, token: &str, payload: Value) -> HttpResponse {
    let authorization = bearer_header(token);
    request(
        port,
        "POST",
        "/api/messages",
        &[("Authorization", authorization.as_str())],
        Some(&payload.to_string()),
    )
}

fn post_key(port: u16, token: &str, payload: Value) -> HttpResponse {
    let authorization = bearer_header(token);
    request(
        port,
        "POST",
        "/api/keys",
        &[("Authorization", authorization.as_str())],
        Some(&payload.to_string()),
    )
}

fn get_messages(port: u16, token: &str, path: &str) -> HttpResponse {
    let authorization = bearer_header(token);
    request(
        port,
        "GET",
        path,
        &[("Authorization", authorization.as_str())],
        None,
    )
}

fn delete_message(port: u16, token: &str, id: &str) -> HttpResponse {
    let authorization = bearer_header(token);
    request(
        port,
        "DELETE",
        &format!("/api/messages/{id}"),
        &[("Authorization", authorization.as_str())],
        None,
    )
}

fn pair_and_approve(env: &TestEnv, device_id: &str, name: &str) -> String {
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

fn set_config_port(data_dir: &Path, port: u16) {
    let path = data_dir.join("config.json");
    let mut config: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
    config["port"] = json!(port);
    fs::write(&path, serde_json::to_vec_pretty(&config).unwrap()).unwrap();
}

fn read_config(data_dir: &Path) -> Value {
    serde_json::from_slice(&fs::read(data_dir.join("config.json")).unwrap()).unwrap()
}

#[test]
fn backend_is_send_and_sync() {
    fn assert_send_sync<T: Send + Sync>() {}
    assert_send_sync::<Backend>();
}

#[test]
fn corrupt_config_is_backed_up_and_recovered() {
    let temp = temp_dir();
    let config_path = temp.0.join("config.json");
    fs::write(&config_path, b"{not valid json").unwrap();

    let backend = Backend::create_for_test(
        temp.0.clone(),
        Arc::new(FakePaster::default()),
        Arc::new(FakeAutostart::default()),
        Arc::new(|| PasteStatus {
            accessibility_granted: true,
            secure_input: false,
        }),
        Duration::from_secs(120),
    )
    .expect("backend starts with repaired config");

    let snapshot = backend.snapshot();
    assert!(snapshot.pair_token.len() >= 22);
    assert!(
        snapshot
            .pair_token
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
    );
    assert_eq!(snapshot.version, APP_VERSION);
    assert!(snapshot.remember_devices);
    assert_eq!(snapshot.language, Lang::Zh);
    assert!(!snapshot.autostart);
    assert_eq!(snapshot.custom_theme_dir, temp.0.join("themes"));

    let mut backup_found = false;
    for entry in fs::read_dir(&temp.0).unwrap() {
        let entry = entry.unwrap();
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with("config.json.bak-") {
            backup_found = true;
            assert_eq!(fs::read(entry.path()).unwrap(), b"{not valid json");
        }
    }
    assert!(backup_found, "corrupt config should be backed up by rename");

    let repaired: Value = serde_json::from_slice(&fs::read(&config_path).unwrap()).unwrap();
    assert_eq!(repaired["pairToken"], snapshot.pair_token);
    assert_eq!(repaired["rememberDevices"], true);
    drop(backend);
}

#[test]
fn pairing_allow_remembered_flow() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let initial_wake = env.wake_count();

    let wrong = pair_request(env.port, "wrong-token", "device-0001", "Renamed");
    assert_eq!(wrong.status, 403);
    assert_eq!(wrong.json()["error"]["code"], "invalid_pair_token");

    let response = pair_request(env.port, TEST_PAIR_TOKEN, "device-0001", "Renamed");
    assert_eq!(response.status, 200, "{}", response.body_string());
    let body = response.json();
    assert_eq!(body["status"], "pending");
    let request_id = body["requestId"].as_str().unwrap().to_string();
    assert!(request_id.starts_with("req_"));
    assert!(env.wake_count() > initial_wake);

    let snapshot = env.backend.snapshot();
    assert_eq!(snapshot.pending.len(), 1);
    assert_eq!(snapshot.pending[0].id, request_id);
    assert_eq!(snapshot.pending[0].device_name, "Renamed");
    assert_eq!(snapshot.pending[0].ip, "127.0.0.1");
    assert!(snapshot.pending[0].created_at_ms > 0);
    let notices = env.backend.take_notices();
    assert_eq!(notices.len(), 1);
    match &notices[0] {
        super::Notice::PendingRequest(view) => assert_eq!(view.id, request_id),
    }
    assert!(env.backend.take_notices().is_empty());

    let duplicate = pair_request(env.port, TEST_PAIR_TOKEN, "device-0001", "Renamed");
    assert_eq!(duplicate.status, 200);
    assert_eq!(duplicate.json()["requestId"], request_id);
    assert_eq!(env.backend.snapshot().pending.len(), 1);
    assert!(env.backend.take_notices().is_empty());

    let pending_status = pair_status(env.port, &request_id);
    assert_eq!(pending_status.status, 200);
    assert_eq!(pending_status.json(), json!({"status": "pending"}));

    env.backend.resolve_pending(&request_id, true);
    let snapshot = env.backend.snapshot();
    assert!(snapshot.pending.is_empty());
    assert_eq!(snapshot.devices.len(), 1);
    assert_eq!(snapshot.devices[0].id, "device-0001");
    assert_eq!(snapshot.devices[0].name, "Renamed");
    assert!(snapshot.devices[0].last_seen_ms > 0);

    let approved = pair_status(env.port, &request_id);
    assert_eq!(approved.status, 200);
    let approved_body = approved.json();
    assert_eq!(approved_body["status"], "approved");
    let device_token = approved_body["deviceToken"].as_str().unwrap().to_string();
    assert!(device_token.starts_with("dt_"));
    assert!(device_token.len() > 20);
    assert_eq!(approved_body["device"]["id"], "device-0001");
    assert_eq!(approved_body["device"]["name"], "Renamed");

    let remembered_session = session(env.port, &device_token);
    assert_eq!(remembered_session.status, 200);
    assert_eq!(
        remembered_session.json(),
        json!({
            "authorized": true,
            "device": {"id": "device-0001", "name": "Renamed"},
            "remembered": true,
            "platform": super::platform_name()
        })
    );

    let invalid_session = session(env.port, "not-a-real-token");
    assert_eq!(invalid_session.status, 401);
    assert_eq!(invalid_session.json()["error"]["code"], "unauthorized");

    let message = post_message(
        env.port,
        &device_token,
        json!({"clientId": "c-1", "text": "hello", "source": "text"}),
    );
    assert_eq!(message.status, 200);
    assert_eq!(message.json()["ok"], true);

    env.backend.resolve_pending("req_does_not_exist", true);
}

#[test]
fn pairing_deny_and_ttl_expiry() {
    let temp = temp_dir();
    let env = TestEnv::new_with_ttl(&temp.0, free_port(), Duration::from_millis(500));

    let denied_request =
        pair_request(env.port, TEST_PAIR_TOKEN, "device-deny", "Deny Me").json()["requestId"]
            .as_str()
            .unwrap()
            .to_string();
    env.backend.resolve_pending(&denied_request, false);
    assert!(env.backend.snapshot().pending.is_empty());
    assert!(env.backend.snapshot().devices.is_empty());
    assert_eq!(
        pair_status(env.port, &denied_request).json(),
        json!({"status": "denied"})
    );

    let approved_request = pair_request(env.port, TEST_PAIR_TOKEN, "device-ttl", "TTL Device")
        .json()["requestId"]
        .as_str()
        .unwrap()
        .to_string();
    env.backend.resolve_pending(&approved_request, true);
    let immediately = pair_status(env.port, &approved_request).json();
    assert_eq!(immediately["status"], "approved");

    std::thread::sleep(Duration::from_millis(800));
    assert_eq!(
        pair_status(env.port, &approved_request).json(),
        json!({"status": "expired"})
    );
    assert_eq!(
        pair_status(env.port, &denied_request).json(),
        json!({"status": "expired"})
    );
    assert_eq!(
        pair_status(env.port, "req_unknown").json(),
        json!({"status": "expired"})
    );
}

#[test]
fn pairing_remember_off_uses_ephemeral_session() {
    let temp = temp_dir();
    let port = free_port();
    let env = TestEnv::new(&temp.0, port);
    env.backend.set_remember_devices(false);
    assert!(!env.backend.snapshot().remember_devices);

    let request_id = pair_request(env.port, TEST_PAIR_TOKEN, "device-ephemeral", "Temp Phone")
        .json()["requestId"]
        .as_str()
        .unwrap()
        .to_string();
    env.backend.resolve_pending(&request_id, true);
    let snapshot = env.backend.snapshot();
    assert_eq!(snapshot.devices.len(), 1);
    assert!(
        !snapshot.devices[0].remembered,
        "ephemeral session is marked as session-only"
    );

    let status_body = pair_status(env.port, &request_id).json();
    assert_eq!(status_body["status"], "approved");
    let token = status_body["deviceToken"].as_str().unwrap().to_string();

    let check = session(env.port, &token);
    assert_eq!(check.status, 401);
    assert_eq!(check.json()["error"]["code"], "reapproval_required");

    let message = post_message(
        env.port,
        &token,
        json!({"clientId": "c-ephemeral", "text": "temporary"}),
    );
    assert_eq!(message.status, 200);
    assert_eq!(message.json()["ok"], true);
    let ephemeral_key = post_key(env.port, &token, json!({"key": "enter"}));
    assert_eq!(ephemeral_key.status, 200);
    assert_eq!(ephemeral_key.json()["ok"], true);
    assert_eq!(env.backend.snapshot().devices.len(), 1);
    assert!(!env.backend.snapshot().devices[0].remembered);

    drop(env);
    let new_port = free_port();
    set_config_port(&temp.0, new_port);
    let env2 = TestEnv::existing(&temp.0);
    assert!(!env2.backend.snapshot().remember_devices);
    let after_restart = session(env2.port, &token);
    assert_eq!(after_restart.status, 401);
    assert_eq!(after_restart.json()["error"]["code"], "unauthorized");
    let rejected = post_message(
        env2.port,
        &token,
        json!({"clientId": "c-after", "text": "should fail"}),
    );
    assert_eq!(rejected.status, 401);
}

#[test]
fn pair_token_rotates_after_approval_only() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());

    let pending = pair_request(env.port, TEST_PAIR_TOKEN, "device-rotate-1", "Rotate Phone");
    assert_eq!(pending.status, 200);
    let request_id = pending.json()["requestId"].as_str().unwrap().to_string();
    env.backend.resolve_pending(&request_id, false);
    assert_eq!(env.backend.snapshot().pair_token, TEST_PAIR_TOKEN);

    let pending = pair_request(env.port, TEST_PAIR_TOKEN, "device-rotate-2", "Rotate Phone");
    assert_eq!(pending.status, 200);
    let request_id = pending.json()["requestId"].as_str().unwrap().to_string();
    env.backend.resolve_pending(&request_id, true);
    let rotated = env.backend.snapshot().pair_token;
    assert_ne!(rotated, TEST_PAIR_TOKEN);
    assert!(rotated.len() >= 22);
    assert_eq!(read_config(&temp.0)["pairToken"], rotated);

    let old_token = pair_request(env.port, TEST_PAIR_TOKEN, "device-rotate-3", "Old QR");
    assert_eq!(old_token.status, 403);
    assert_eq!(old_token.json()["error"]["code"], "invalid_pair_token");

    let new_token = pair_request(env.port, &rotated, "device-rotate-3", "New QR");
    assert_eq!(new_token.status, 200);
    let new_request_id = new_token.json()["requestId"].as_str().unwrap().to_string();
    env.backend.resolve_pending(&new_request_id, true);
    assert_ne!(env.backend.snapshot().pair_token, rotated);
}

#[test]
fn pending_requests_expire_after_ttl() {
    let temp = temp_dir();
    let env = TestEnv::new_with_ttl(&temp.0, free_port(), Duration::from_millis(400));
    let response = pair_request(env.port, TEST_PAIR_TOKEN, "device-expire-1", "Expire Phone");
    assert_eq!(response.status, 200);
    let request_id = response.json()["requestId"].as_str().unwrap().to_string();
    assert_eq!(env.backend.snapshot().pending.len(), 1);

    std::thread::sleep(Duration::from_millis(900));
    assert_eq!(
        pair_status(env.port, &request_id).json(),
        json!({"status": "expired"})
    );
    assert!(env.backend.snapshot().pending.is_empty());
    assert_eq!(env.backend.snapshot().pair_token, TEST_PAIR_TOKEN);

    let retry = pair_request(env.port, TEST_PAIR_TOKEN, "device-expire-2", "Expire Phone");
    assert_eq!(retry.status, 200);
}

#[test]
fn expired_pending_requests_release_the_pending_cap() {
    let temp = temp_dir();
    let env = TestEnv::new_with_ttl(&temp.0, free_port(), Duration::from_millis(1_000));
    for index in 0..32 {
        let response = pair_request(
            env.port,
            TEST_PAIR_TOKEN,
            &format!("device-cap-exp-{index:02}"),
            "Cap Phone",
        );
        assert_eq!(response.status, 200);
    }
    let extra = pair_request(env.port, TEST_PAIR_TOKEN, "device-cap-exp-over", "Too Many");
    assert_eq!(extra.status, 429);

    std::thread::sleep(Duration::from_millis(1_500));
    let after_expiry = pair_request(
        env.port,
        TEST_PAIR_TOKEN,
        "device-cap-exp-over",
        "After Expiry",
    );
    assert_eq!(after_expiry.status, 200);
    assert_eq!(env.backend.snapshot().pending.len(), 1);
}

#[test]
fn resolving_an_expired_pending_request_issues_nothing() {
    let temp = temp_dir();
    let env = TestEnv::new_with_ttl(&temp.0, free_port(), Duration::from_millis(400));
    let response = pair_request(
        env.port,
        TEST_PAIR_TOKEN,
        "device-resolve-exp",
        "Late Phone",
    );
    assert_eq!(response.status, 200);
    let request_id = response.json()["requestId"].as_str().unwrap().to_string();

    std::thread::sleep(Duration::from_millis(900));
    // Call resolve_pending directly before any snapshot/pair_status prunes the entry.
    env.backend.resolve_pending(&request_id, true);

    assert!(env.backend.snapshot().pending.is_empty());
    assert!(env.backend.snapshot().devices.is_empty());
    assert_eq!(env.backend.snapshot().pair_token, TEST_PAIR_TOKEN);
    assert_eq!(
        pair_status(env.port, &request_id).json(),
        json!({"status": "expired"})
    );
}

#[test]
fn inactive_remembered_devices_expire_and_are_removed() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-idle-1", "Idle Phone");
    assert_eq!(session(env.port, &token).status, 200);

    {
        let mut state = super::lock_state(&env.backend.inner);
        state.device_idle_timeout_ms = 100;
        let device = &mut state.config.devices[0];
        device.last_seen_ms = super::config::now_epoch_ms().saturating_sub(1_000);
    }

    let expired = session(env.port, &token);
    assert_eq!(expired.status, 401);
    assert_eq!(expired.json()["error"]["code"], "unauthorized");
    assert!(env.backend.snapshot().devices.is_empty());
    assert!(
        read_config(&temp.0)["devices"]
            .as_array()
            .unwrap()
            .is_empty()
    );
}

#[test]
fn inactive_ephemeral_sessions_expire_and_hide_from_snapshot() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    env.backend.set_remember_devices(false);
    let pending = pair_request(env.port, TEST_PAIR_TOKEN, "device-ephem-idle", "Temp Idle");
    let request_id = pending.json()["requestId"].as_str().unwrap().to_string();
    env.backend.resolve_pending(&request_id, true);
    let token = pair_status(env.port, &request_id).json()["deviceToken"]
        .as_str()
        .unwrap()
        .to_string();
    assert_eq!(env.backend.snapshot().devices.len(), 1);

    {
        let mut state = super::lock_state(&env.backend.inner);
        state.device_idle_timeout_ms = 100;
        let session = state.ephemeral.values_mut().next().unwrap();
        session.last_seen_ms = super::config::now_epoch_ms().saturating_sub(1_000);
    }
    assert!(env.backend.snapshot().devices.is_empty());

    let rejected = post_message(
        env.port,
        &token,
        json!({"clientId": "c-ephem-idle", "text": "too late"}),
    );
    assert_eq!(rejected.status, 401);
    assert_eq!(rejected.json()["error"]["code"], "unauthorized");
    assert!(env.backend.snapshot().devices.is_empty());
}

#[test]
fn startup_removes_inactive_remembered_devices() {
    let temp = temp_dir();
    let port = free_port();
    let old = super::config::now_epoch_ms().saturating_sub(super::DEVICE_IDLE_TIMEOUT_MS + 60_000);
    fs::write(
        temp.0.join("config.json"),
        serde_json::to_vec_pretty(&json!({
            "pairToken": TEST_PAIR_TOKEN,
            "port": port,
            "devices": [{
                "id": "device-old-1",
                "name": "Old Phone",
                "ip": "127.0.0.1",
                "lastSeenMs": old,
                "token": "dt_old_token"
            }]
        }))
        .unwrap(),
    )
    .unwrap();
    let env = TestEnv::existing(&temp.0);
    assert!(env.backend.snapshot().devices.is_empty());
    assert!(
        read_config(&temp.0)["devices"]
            .as_array()
            .unwrap()
            .is_empty()
    );
}

#[test]
fn remove_devices_revokes_tokens_immediately() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token_one = pair_and_approve(&env, "device-one-1", "Phone One");
    let token_two = pair_and_approve(&env, "device-two-2", "Phone Two");
    assert_eq!(env.backend.snapshot().devices.len(), 2);

    env.backend.remove_device("device-one-1");
    assert_eq!(env.backend.snapshot().devices.len(), 1);
    assert_eq!(session(env.port, &token_one).status, 401);
    let rejected = post_message(
        env.port,
        &token_one,
        json!({"clientId": "c-revoked", "text": "no"}),
    );
    assert_eq!(rejected.status, 401);
    assert_eq!(rejected.json()["error"]["code"], "unauthorized");
    assert_eq!(session(env.port, &token_two).status, 200);

    env.backend.remove_all_devices();
    assert!(env.backend.snapshot().devices.is_empty());
    assert_eq!(session(env.port, &token_two).status, 401);
    let rejected = post_message(
        env.port,
        &token_two,
        json!({"clientId": "c-revoked-2", "text": "no"}),
    );
    assert_eq!(rejected.status, 401);

    let config = read_config(&temp.0);
    assert_eq!(config["devices"].as_array().unwrap().len(), 0);
}

#[test]
fn message_authentication_and_validation() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-msgs-1", "Message Phone");

    let missing_auth = request(
        env.port,
        "POST",
        "/api/messages",
        &[],
        Some(&json!({"clientId": "c-1", "text": "hi"}).to_string()),
    );
    assert_eq!(missing_auth.status, 401);
    assert_eq!(missing_auth.json()["error"]["code"], "unauthorized");

    let wrong_auth = post_message(env.port, "wrong", json!({"clientId": "c-1", "text": "hi"}));
    assert_eq!(wrong_auth.status, 401);
    assert_eq!(wrong_auth.json()["error"]["code"], "unauthorized");

    let cases = [
        (
            json!({"clientId": "c-empty-1", "text": "   \n\t "}),
            "empty_text",
        ),
        (
            json!({"clientId": "c-empty-2", "text": "\r\n"}),
            "empty_text",
        ),
        (json!({"clientId": "", "text": "hi"}), "invalid_request"),
        (
            json!({"clientId": "x".repeat(129), "text": "hi"}),
            "invalid_request",
        ),
        (
            json!({"clientId": "c-src-1", "text": "hi", "source": "audio"}),
            "invalid_request",
        ),
        (json!({"clientId": "c-no-text"}), "invalid_request"),
        (json!({"text": "hi"}), "invalid_request"),
        (
            json!({"clientId": "c-num-text", "text": 42}),
            "invalid_request",
        ),
    ];
    for (payload, expected_code) in cases {
        let response = post_message(env.port, &token, payload);
        assert_eq!(response.status, 400, "expected 400 for {expected_code}");
        assert_eq!(response.json()["error"]["code"], expected_code);
    }

    let malformed = post_message(env.port, &token, json!([1, 2, 3]));
    assert_eq!(malformed.status, 400);
    assert_eq!(malformed.json()["error"]["code"], "invalid_request");

    let long_text = format!("{}😀", "字".repeat(1200));
    let accepted = post_message(
        env.port,
        &token,
        json!({"clientId": "c-long-1", "text": long_text}),
    );
    assert_eq!(accepted.status, 200, "{}", accepted.body_string());
    let body = accepted.json();
    assert_eq!(body["ok"], true);
    assert_eq!(body["message"]["text"], long_text);
    assert_eq!(body["message"]["status"], "delivered");
    assert_eq!(body["message"]["source"], "text");
    assert!(body["message"]["error"].is_null());
    assert!(body["message"]["errorDetail"].is_null());
    assert_eq!(body["message"]["deviceId"], "device-msgs-1");
    assert_eq!(body["message"]["deviceName"], "Message Phone");
    assert!(body["message"]["createdAt"].as_u64().unwrap() > 0);
    assert!(body["message"]["latencyMs"].is_number());

    let normalized = post_message(
        env.port,
        &token,
        json!({"clientId": "c-norm-1", "text": "  line1\r\nline2 \n", "source": "dictation"}),
    );
    assert_eq!(normalized.status, 200);
    let body = normalized.json();
    assert_eq!(body["message"]["text"], "line1\nline2");
    assert_eq!(body["message"]["source"], "dictation");

    let recorded = env.paster.texts.lock().unwrap().clone();
    assert!(recorded.iter().any(|text| text == "line1\nline2"));
    assert_eq!(env.paster.calls.load(Ordering::SeqCst), 2);
}

#[test]
fn message_idempotency_and_concurrency() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-idem-1", "Idem Phone");
    env.paster.set_delay_ms(60);

    let port = env.port;
    let payload = json!({"clientId": "c-concurrent", "text": "once"});
    let (first, second) = std::thread::scope(|scope| {
        let token_ref = token.as_str();
        let payload_ref = &payload;
        let first = scope.spawn(move || post_message(port, token_ref, payload_ref.clone()));
        let second = scope.spawn(move || post_message(port, token_ref, payload_ref.clone()));
        (first.join().unwrap(), second.join().unwrap())
    });
    assert_eq!(first.status, 200);
    assert_eq!(second.status, 200);
    assert_eq!(first.json()["ok"], true);
    assert_eq!(second.json()["ok"], true);
    let first_id = first.json()["message"]["id"].as_str().unwrap().to_string();
    let second_id = second.json()["message"]["id"].as_str().unwrap().to_string();
    assert_eq!(first_id, second_id);
    assert_eq!(env.paster.calls.load(Ordering::SeqCst), 1);

    let retry = post_message(port, &token, payload.clone());
    assert_eq!(retry.status, 200);
    assert_eq!(retry.json()["message"]["id"], first_id);
    assert_eq!(env.paster.calls.load(Ordering::SeqCst), 1);

    let token_two = pair_and_approve(&env, "device-idem-2", "Other Phone");
    env.paster.set_delay_ms(0);
    let other = post_message(port, &token_two, payload);
    assert_eq!(other.status, 200);
    assert_ne!(other.json()["message"]["id"], first_id);
    assert_eq!(env.paster.calls.load(Ordering::SeqCst), 2);
}

#[test]
fn paste_failure_is_reported_and_not_retried() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-fail-1", "Fail Phone");
    env.paster
        .set_failure(Some(PasteFailure::new("secure_input")));

    let response = post_message(
        env.port,
        &token,
        json!({"clientId": "c-fail-1", "text": "cannot paste"}),
    );
    assert_eq!(response.status, 200);
    let body = response.json();
    assert_eq!(body["ok"], false);
    assert_eq!(body["code"], "secure_input");
    assert!(body["error"].as_str().unwrap().contains("Secure input"));
    assert_eq!(body["message"]["status"], "failed");
    assert_eq!(body["message"]["error"], "secure_input");
    assert!(body["message"]["errorDetail"].is_null());
    assert_eq!(env.paster.calls.load(Ordering::SeqCst), 1);

    let retry = post_message(
        env.port,
        &token,
        json!({"clientId": "c-fail-1", "text": "cannot paste"}),
    );
    assert_eq!(retry.status, 200);
    let retry_body = retry.json();
    assert_eq!(retry_body["ok"], false);
    assert_eq!(retry_body["code"], "secure_input");
    assert_eq!(retry_body["message"]["id"], body["message"]["id"]);
    assert_eq!(env.paster.calls.load(Ordering::SeqCst), 1);

    let history = get_messages(env.port, &token, "/api/messages").json();
    assert_eq!(history["messages"].as_array().unwrap().len(), 1);
    assert_eq!(history["messages"][0]["status"], "failed");
    assert_eq!(history["messages"][0]["error"], "secure_input");

    assert!(temp.0.join("history.db").exists());
    let config = read_config(&temp.0);
    assert!(config.get("messages").is_none());
}

#[test]
fn message_history_pagination() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-hist-1", "History Phone");

    let mut ids = Vec::new();
    for index in 0..5 {
        let response = post_message(
            env.port,
            &token,
            json!({"clientId": format!("c-hist-{index}"), "text": format!("message {index}")}),
        );
        assert_eq!(response.status, 200);
        ids.push(
            response.json()["message"]["id"]
                .as_str()
                .unwrap()
                .to_string(),
        );
    }

    let all = get_messages(env.port, &token, "/api/messages");
    assert_eq!(all.status, 200);
    let all_body = all.json();
    let messages = all_body["messages"].as_array().unwrap();
    assert_eq!(messages.len(), 5);
    for (index, message) in messages.iter().enumerate() {
        assert_eq!(message["id"], ids[4 - index]);
    }
    assert_eq!(all_body["hasMore"], false);

    let first_page = get_messages(env.port, &token, "/api/messages?limit=2").json();
    assert_eq!(first_page["messages"].as_array().unwrap().len(), 2);
    assert_eq!(first_page["messages"][0]["id"], ids[4]);
    assert_eq!(first_page["messages"][1]["id"], ids[3]);
    assert_eq!(first_page["hasMore"], true);

    let second_page = get_messages(
        env.port,
        &token,
        &format!("/api/messages?limit=2&before={}", ids[3]),
    )
    .json();
    assert_eq!(second_page["messages"].as_array().unwrap().len(), 2);
    assert_eq!(second_page["messages"][0]["id"], ids[2]);
    assert_eq!(second_page["messages"][1]["id"], ids[1]);
    assert_eq!(second_page["hasMore"], true);

    let oldest_page = get_messages(
        env.port,
        &token,
        &format!("/api/messages?before={}", ids[1]),
    )
    .json();
    assert_eq!(oldest_page["messages"].as_array().unwrap().len(), 1);
    assert_eq!(oldest_page["messages"][0]["id"], ids[0]);
    assert_eq!(oldest_page["hasMore"], false);

    let nothing_older = get_messages(
        env.port,
        &token,
        &format!("/api/messages?before={}", ids[0]),
    )
    .json();
    assert!(nothing_older["messages"].as_array().unwrap().is_empty());
    assert_eq!(nothing_older["hasMore"], false);

    let unknown_before = get_messages(env.port, &token, "/api/messages?before=m_unknown").json();
    assert!(unknown_before["messages"].as_array().unwrap().is_empty());

    for invalid in ["0", "101", "abc", "-1"] {
        let response = get_messages(env.port, &token, &format!("/api/messages?limit={invalid}"));
        assert_eq!(response.status, 400);
        assert_eq!(response.json()["error"]["code"], "invalid_request");
    }

    let unauth = get_messages(env.port, "bad-token", "/api/messages");
    assert_eq!(unauth.status, 401);
    assert_eq!(unauth.json()["error"]["code"], "unauthorized");
}

#[test]
fn message_delete_is_authenticated_idempotent_and_shared() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-del-1", "Delete Phone");
    let other_token = pair_and_approve(&env, "device-del-2", "Other Phone");

    let mut ids = Vec::new();
    for index in 0..3 {
        let response = post_message(
            env.port,
            &token,
            json!({"clientId": format!("c-del-{index}"), "text": format!("delete {index}")}),
        );
        assert_eq!(response.status, 200);
        ids.push(
            response.json()["message"]["id"]
                .as_str()
                .unwrap()
                .to_string(),
        );
    }

    let unauthorized = delete_message(env.port, "bad-token", &ids[1]);
    assert_eq!(unauthorized.status, 401);
    assert_eq!(unauthorized.json()["error"]["code"], "unauthorized");

    let removed = delete_message(env.port, &other_token, &ids[1]);
    assert_eq!(removed.status, 200);
    assert_eq!(removed.json()["ok"], true);

    let after = get_messages(env.port, &token, "/api/messages").json();
    let after_ids: Vec<&str> = after["messages"]
        .as_array()
        .unwrap()
        .iter()
        .map(|message| message["id"].as_str().unwrap())
        .collect();
    assert_eq!(after_ids, vec![ids[2].as_str(), ids[0].as_str()]);

    let again = delete_message(env.port, &token, &ids[1]);
    assert_eq!(again.status, 200);
    assert_eq!(again.json()["ok"], true);

    let unknown = delete_message(env.port, &token, "m_missing");
    assert_eq!(unknown.status, 200);
    assert_eq!(unknown.json()["ok"], true);

    drop(env);
    let env2 = TestEnv::existing(&temp.0);
    let after_restart = get_messages(env2.port, &token, "/api/messages").json();
    assert_eq!(after_restart["messages"].as_array().unwrap().len(), 2);
}

#[test]
fn suffix_option_is_validated_and_forwarded() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-enter-1", "Enter Phone");

    let plain = post_message(
        env.port,
        &token,
        json!({"clientId": "c-enter-0", "text": "first line"}),
    );
    assert_eq!(plain.status, 200);
    assert_eq!(plain.json()["ok"], true);
    assert_eq!(
        env.paster.suffixes.lock().unwrap().as_slice(),
        &[PasteSuffix::None]
    );

    let with_enter = post_message(
        env.port,
        &token,
        json!({"clientId": "c-enter-1", "text": "send this prompt", "suffix": "enter"}),
    );
    assert_eq!(with_enter.status, 200);
    assert_eq!(with_enter.json()["ok"], true);

    let with_alt_enter = post_message(
        env.port,
        &token,
        json!({"clientId": "c-enter-2", "text": "newline please", "suffix": "alt_enter"}),
    );
    assert_eq!(with_alt_enter.status, 200);
    assert_eq!(with_alt_enter.json()["ok"], true);

    let legacy = post_message(
        env.port,
        &token,
        json!({"clientId": "c-enter-3", "text": "legacy", "autoEnter": true}),
    );
    assert_eq!(legacy.status, 200);
    assert_eq!(
        env.paster.suffixes.lock().unwrap().as_slice(),
        &[
            PasteSuffix::None,
            PasteSuffix::Enter,
            PasteSuffix::AltEnter,
            PasteSuffix::Enter
        ]
    );

    for value in [json!(1), json!({}), json!([]), json!(true)] {
        let response = post_message(
            env.port,
            &token,
            json!({"clientId": "c-suffix-type", "text": "x", "suffix": value}),
        );
        assert_eq!(response.status, 400);
        assert_eq!(response.json()["error"]["code"], "invalid_request");
    }
    for value in [
        json!("cmd_enter"),
        json!("ALT_ENTER"),
        json!(""),
        json!("none "),
    ] {
        let response = post_message(
            env.port,
            &token,
            json!({"clientId": "c-suffix-bad", "text": "x", "suffix": value}),
        );
        assert_eq!(response.status, 400, "suffix {value} must be rejected");
        assert_eq!(response.json()["error"]["code"], "invalid_request");
    }
    for (index, value) in [json!("yes"), json!(1), json!({})].into_iter().enumerate() {
        let response = post_message(
            env.port,
            &token,
            json!({"clientId": format!("c-enter-bad-{index}"), "text": "x", "autoEnter": value}),
        );
        assert_eq!(response.status, 400);
        assert_eq!(response.json()["error"]["code"], "invalid_request");
    }
    assert_eq!(env.paster.calls.load(Ordering::SeqCst), 4);

    env.paster
        .set_failure(Some(PasteFailure::new("enter_failed")));
    let failed = post_message(
        env.port,
        &token,
        json!({"clientId": "c-enter-failed", "text": "partial", "suffix": "enter"}),
    );
    assert_eq!(failed.status, 200);
    let body = failed.json();
    assert_eq!(body["ok"], false);
    assert_eq!(body["code"], "enter_failed");
    assert_eq!(body["message"]["status"], "failed");
    assert_eq!(body["message"]["error"], "enter_failed");
    assert!(
        body["error"]
            .as_str()
            .is_some_and(|message| message.contains("follow-up key"))
    );
    assert_eq!(
        env.paster.suffixes.lock().unwrap().last().copied(),
        Some(PasteSuffix::Enter)
    );
}

#[test]
fn suffix_precedence_and_idempotent_replay() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-suffix-1", "Suffix Phone");

    let provided_none = post_message(
        env.port,
        &token,
        json!({"clientId": "c-prec-1", "text": "x", "suffix": "none", "autoEnter": true}),
    );
    assert_eq!(provided_none.status, 200);
    assert_eq!(provided_none.json()["ok"], true);

    let provided_alt = post_message(
        env.port,
        &token,
        json!({"clientId": "c-prec-2", "text": "x", "suffix": "alt_enter", "autoEnter": "ignored"}),
    );
    assert_eq!(provided_alt.status, 200);
    assert_eq!(provided_alt.json()["ok"], true);

    let null_suffix = post_message(
        env.port,
        &token,
        json!({"clientId": "c-prec-3", "text": "x", "suffix": null, "autoEnter": true}),
    );
    assert_eq!(null_suffix.status, 200);
    assert_eq!(null_suffix.json()["ok"], true);

    let calls_before = env.paster.calls.load(Ordering::SeqCst);
    let bad_suffix_type = post_message(
        env.port,
        &token,
        json!({"clientId": "c-prec-4", "text": "x", "suffix": 5, "autoEnter": true}),
    );
    assert_eq!(bad_suffix_type.status, 400);
    assert_eq!(bad_suffix_type.json()["error"]["code"], "invalid_request");
    assert_eq!(env.paster.calls.load(Ordering::SeqCst), calls_before);

    assert_eq!(
        env.paster.suffixes.lock().unwrap().as_slice(),
        &[PasteSuffix::None, PasteSuffix::AltEnter, PasteSuffix::Enter]
    );

    let first = post_message(
        env.port,
        &token,
        json!({"clientId": "c-replay-suffix", "text": "replay me", "suffix": "enter"}),
    );
    assert_eq!(first.status, 200);
    assert_eq!(first.json()["ok"], true);
    let record_id = first.json()["message"]["id"].as_str().unwrap().to_string();
    let calls_after_first = env.paster.calls.load(Ordering::SeqCst);
    let suffixes_after_first = env.paster.suffixes.lock().unwrap().len();

    let replay = post_message(
        env.port,
        &token,
        json!({"clientId": "c-replay-suffix", "text": "replay me", "suffix": "enter"}),
    );
    assert_eq!(replay.status, 200);
    assert_eq!(replay.json()["ok"], true);
    assert_eq!(replay.json()["message"]["id"].as_str().unwrap(), record_id);
    assert_eq!(env.paster.calls.load(Ordering::SeqCst), calls_after_first);
    assert_eq!(
        env.paster.suffixes.lock().unwrap().len(),
        suffixes_after_first
    );
    assert_eq!(
        env.paster.suffixes.lock().unwrap().last().copied(),
        Some(PasteSuffix::Enter)
    );
}

#[test]
fn key_chord_waits_for_in_flight_paste_to_finish() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-serial-1", "Serial Phone");
    env.paster.set_delay_ms(120);

    let port = env.port;
    let thread_token = token.clone();
    let message_thread = std::thread::spawn(move || {
        post_message(
            port,
            &thread_token,
            json!({"clientId": "c-serial-1", "text": "slow paste", "suffix": "enter"}),
        )
    });

    let deadline = Instant::now() + Duration::from_secs(3);
    loop {
        if env.paster.events.lock().unwrap().contains(&"paste-start") {
            break;
        }
        assert!(Instant::now() < deadline, "paste did not start in time");
        std::thread::sleep(Duration::from_millis(5));
    }

    let key = post_key(env.port, &token, json!({"key": "enter"}));
    assert_eq!(key.status, 200);
    assert_eq!(key.json()["ok"], true);

    let message = message_thread.join().expect("message thread");
    assert_eq!(message.status, 200);
    assert_eq!(message.json()["ok"], true);

    let events = env.paster.events.lock().unwrap().clone();
    assert_eq!(
        events,
        vec!["paste-start", "paste-end", "key-start", "key-end"]
    );
}

#[test]
fn key_endpoint_validates_and_sends_chords_without_history() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-key-1", "Key Phone");

    let unauth = request(
        env.port,
        "POST",
        "/api/keys",
        &[("Content-Type", "application/json")],
        Some(r#"{"key":"enter"}"#),
    );
    assert_eq!(unauth.status, 401);
    assert_eq!(unauth.header("cache-control"), Some("no-store"));

    let bad_token = post_key(env.port, "bad-token", json!({"key": "enter"}));
    assert_eq!(bad_token.status, 401);

    let ok_enter = post_key(env.port, &token, json!({"key": "enter"}));
    assert_eq!(ok_enter.status, 200);
    assert_eq!(ok_enter.json()["ok"], true);

    let ok_combo = post_key(
        env.port,
        &token,
        json!({"key": "p", "modifiers": ["primary", "shift"]}),
    );
    assert_eq!(ok_combo.status, 200);
    assert_eq!(ok_combo.json()["ok"], true);

    let ok_f5 = post_key(
        env.port,
        &token,
        json!({"key": "f5", "modifiers": ["control"]}),
    );
    assert_eq!(ok_f5.status, 200);

    assert_eq!(
        env.paster.key_chords.lock().unwrap().as_slice(),
        &[
            KeyChord {
                key: KeyId::Enter,
                modifiers: Modifiers::default()
            },
            KeyChord {
                key: KeyId::Letter(b'p'),
                modifiers: Modifiers {
                    primary: true,
                    shift: true,
                    ..Modifiers::default()
                }
            },
            KeyChord {
                key: KeyId::Function(5),
                modifiers: Modifiers {
                    control: true,
                    ..Modifiers::default()
                }
            }
        ]
    );

    for payload in [
        json!({}),
        json!({"key": "enter", "modifiers": "shift"}),
        json!({"key": "enter", "modifiers": ["meta"]}),
        json!({"key": "enter", "modifiers": ["shift", "shift"]}),
        json!({"key": "f13"}),
        json!({"key": "ab"}),
        json!({"key": 7}),
        json!({"key": "enter", "modifiers": ["primary", "control", "alt", "shift", "shift"]}),
    ] {
        let response = post_key(env.port, &token, payload);
        assert_eq!(response.status, 400);
        assert_eq!(response.json()["error"]["code"], "invalid_request");
    }
    assert_eq!(env.paster.key_chords.lock().unwrap().len(), 3);

    env.paster
        .set_key_failure(Some(PasteFailure::new("target_not_focused")));
    let failed = post_key(env.port, &token, json!({"key": "enter"}));
    assert_eq!(failed.status, 200);
    let body = failed.json();
    assert_eq!(body["ok"], false);
    assert_eq!(body["code"], "target_not_focused");
    assert!(body["error"].as_str().unwrap().contains("in front"));

    env.paster
        .set_key_failure(Some(PasteFailure::new("key_failed")));
    let failed = post_key(env.port, &token, json!({"key": "esc"}));
    assert_eq!(failed.status, 200);
    assert_eq!(failed.json()["code"], "key_failed");
    assert!(
        failed.json()["error"]
            .as_str()
            .unwrap()
            .contains("key press")
    );

    let unknown_field = post_key(env.port, &token, json!({"key": "enter", "extra": 1}));
    assert_eq!(unknown_field.status, 400);
    assert_eq!(unknown_field.json()["error"]["code"], "invalid_request");
    assert_eq!(unknown_field.header("cache-control"), Some("no-store"));

    let ok_header = post_key(env.port, &token, json!({"key": "enter"}));
    assert_eq!(ok_header.status, 200);
    assert_eq!(ok_header.header("cache-control"), Some("no-store"));

    let bearer = bearer_header(&token);
    for body in ["{not json", "[1,2]", "\"enter\""] {
        let malformed = request(
            env.port,
            "POST",
            "/api/keys",
            &[
                ("Authorization", bearer.as_str()),
                ("Content-Type", "application/json"),
            ],
            Some(body),
        );
        assert_eq!(malformed.status, 400, "body {body}");
        assert_eq!(malformed.json()["error"]["code"], "invalid_request");
    }
    let wrong_method = request(
        env.port,
        "GET",
        "/api/keys",
        &[("Authorization", bearer.as_str())],
        None,
    );
    assert_eq!(wrong_method.status, 405);
    assert_eq!(wrong_method.json()["error"]["code"], "method_not_allowed");

    let chords_before = env.paster.key_chords.lock().unwrap().len();
    env.paster.set_panic_on_key(true);
    let panicked = post_key(env.port, &token, json!({"key": "enter"}));
    assert_eq!(panicked.status, 500);
    assert_eq!(panicked.json()["error"]["code"], "internal");
    env.paster.set_panic_on_key(false);
    let recovered = post_key(env.port, &token, json!({"key": "enter"}));
    assert_eq!(recovered.status, 200);
    assert_eq!(recovered.json()["ok"], true);
    assert_eq!(
        env.paster.key_chords.lock().unwrap().len(),
        chords_before + 2
    );

    let history = get_messages(env.port, &token, "/api/messages").json();
    assert_eq!(history["messages"].as_array().unwrap().len(), 0);
    assert_eq!(env.paster.calls.load(Ordering::SeqCst), 0);
}

#[test]
fn session_and_approved_pairing_report_host_platform() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let response = pair_request(
        env.port,
        TEST_PAIR_TOKEN,
        "device-platform-1",
        "Platform Phone",
    );
    assert_eq!(response.status, 200);
    let request_id = response.json()["requestId"].as_str().unwrap().to_string();
    env.backend.resolve_pending(&request_id, true);
    let status = pair_status(env.port, &request_id).json();
    assert_eq!(status["status"], "approved");
    assert_eq!(status["platform"], super::platform_name());
    let token = status["deviceToken"].as_str().unwrap();
    let session_body = session(env.port, token).json();
    assert_eq!(session_body["authorized"], true);
    assert_eq!(session_body["platform"], super::platform_name());
    assert!(matches!(
        session_body["platform"].as_str(),
        Some("macos" | "windows" | "other")
    ));
}

#[test]
fn theme_switching_api_lists_and_applies_themes() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());

    let unauth_list = request(env.port, "GET", "/api/themes", &[], None);
    assert_eq!(unauth_list.status, 401);
    assert_eq!(unauth_list.header("cache-control"), Some("no-store"));
    let unauth_post = request(
        env.port,
        "POST",
        "/api/theme",
        &[("Content-Type", "application/json")],
        Some(r#"{"themeId":"jian"}"#),
    );
    assert_eq!(unauth_post.status, 401);

    let token = pair_and_approve(&env, "device-theme-1", "Theme Phone");
    let bearer = bearer_header(&token);
    let auth = [("Authorization", bearer.as_str())];
    let post_auth = [
        ("Authorization", bearer.as_str()),
        ("Content-Type", "application/json"),
    ];

    let list = request(env.port, "GET", "/api/themes", &auth, None);
    assert_eq!(list.status, 200);
    assert_eq!(list.header("cache-control"), Some("no-store"));
    let body = list.json();
    let ids: Vec<&str> = body["themes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|theme| theme["id"].as_str().unwrap())
        .collect();
    assert_eq!(ids, ["jian", "yehang", "sudi", "liuxian", "luozitai"]);
    assert_eq!(body["selectedTheme"], "yehang");
    let jian = &body["themes"][0];
    assert_eq!(jian["nameZh"], "笺");
    assert_eq!(jian["nameEn"], "Slip");
    assert_eq!(jian["builtin"], true);

    for (payload, code) in [
        ("{}", "invalid_request"),
        (r#"{"themeId":7}"#, "invalid_request"),
        (r#"{"themeId":""}"#, "invalid_request"),
        (r#"{"themeId":"does-not-exist"}"#, "invalid_theme"),
    ] {
        let response = request(env.port, "POST", "/api/theme", &post_auth, Some(payload));
        assert_eq!(response.status, 400, "{payload}");
        assert_eq!(response.json()["error"]["code"], code, "{payload}");
        assert_eq!(env.backend.snapshot().selected_theme, "yehang");
    }

    let switch = request(
        env.port,
        "POST",
        "/api/theme",
        &post_auth,
        Some(r#"{"themeId":"liuxian"}"#),
    );
    assert_eq!(switch.status, 200);
    assert_eq!(
        switch.json(),
        json!({"ok": true, "selectedTheme": "liuxian"})
    );
    assert_eq!(env.backend.snapshot().selected_theme, "liuxian");
    assert_eq!(read_config(&temp.0)["selectedTheme"], "liuxian");
    let index = request(env.port, "GET", "/", &[], None);
    assert_eq!(index.status, 200);
    assert!(index.body_string().contains("落字 · 流线"));

    let same = request(
        env.port,
        "POST",
        "/api/theme",
        &post_auth,
        Some(r#"{"themeId":"liuxian"}"#),
    );
    assert_eq!(same.status, 200);
    assert_eq!(same.json(), json!({"ok": true, "selectedTheme": "liuxian"}));

    write_theme(
        &temp.0.join("themes"),
        "demo-theme",
        &manifest_for("demo-theme", 0, "0.1.0"),
        true,
    );
    let refreshed = request(env.port, "GET", "/api/themes", &auth, None);
    assert_eq!(refreshed.status, 200);
    let refreshed_body = refreshed.json();
    let custom = refreshed_body["themes"]
        .as_array()
        .unwrap()
        .iter()
        .find(|theme| theme["id"] == "demo-theme")
        .expect("refreshed list includes custom theme");
    assert_eq!(custom["builtin"], false);
    assert_eq!(custom["nameZh"], "演示主题");
    let custom_switch = request(
        env.port,
        "POST",
        "/api/theme",
        &post_auth,
        Some(r#"{"themeId":"demo-theme"}"#),
    );
    assert_eq!(custom_switch.status, 200);
    assert_eq!(env.backend.snapshot().selected_theme, "demo-theme");
    let custom_index = request(env.port, "GET", "/", &[], None);
    assert!(custom_index.body_string().contains("demo-theme"));
}

#[test]
fn origin_and_unknown_api_handling() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-origin-1", "Origin Phone");

    let evil = request(
        env.port,
        "GET",
        "/api/session",
        &[
            ("Authorization", &bearer_header(&token)),
            ("Origin", "http://evil.example"),
        ],
        None,
    );
    assert_eq!(evil.status, 403);
    assert_eq!(evil.json()["error"]["code"], "forbidden_origin");

    let evil_public = request(
        env.port,
        "GET",
        "/api/pair/status?requestId=req_x",
        &[("Origin", "http://evil.example")],
        None,
    );
    assert_eq!(evil_public.status, 403);

    let null_origin = request(env.port, "GET", "/", &[("Origin", "null")], None);
    assert_eq!(null_origin.status, 403);

    let matching_origin = format!("http://127.0.0.1:{}", env.port);
    let good = request(
        env.port,
        "GET",
        "/api/session",
        &[
            ("Authorization", &bearer_header(&token)),
            ("Origin", matching_origin.as_str()),
        ],
        None,
    );
    assert_eq!(good.status, 200);
    assert!(good.header("access-control-allow-origin").is_none());

    let unknown_api = request(env.port, "GET", "/api/does-not-exist", &[], None);
    assert_eq!(unknown_api.status, 404);
    assert_eq!(unknown_api.json()["error"]["code"], "not_found");
    assert!(
        unknown_api
            .header("content-type")
            .unwrap_or("")
            .contains("application/json")
    );

    let unknown_api_post = request(env.port, "POST", "/api/also-missing", &[], Some("{}"));
    assert_eq!(unknown_api_post.status, 404);
    assert_eq!(unknown_api_post.json()["error"]["code"], "not_found");

    let wrong_method = request(env.port, "POST", "/api/session", &[], Some("{}"));
    assert_eq!(wrong_method.status, 405);
    assert_eq!(wrong_method.json()["error"]["code"], "method_not_allowed");

    let unknown_static = request(env.port, "GET", "/does-not-exist.js", &[], None);
    assert_eq!(unknown_static.status, 404);
    assert!(
        unknown_static
            .header("content-type")
            .unwrap_or("")
            .starts_with("text/plain")
    );
}

#[test]
fn state_persists_across_restart() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-persist-1", "Persist Phone");
    env.backend.set_language(Lang::En);
    assert!(env.backend.set_autostart(true).is_ok());

    let delivered = post_message(
        env.port,
        &token,
        json!({"clientId": "c-persist-1", "text": "persist me"}),
    );
    assert_eq!(delivered.json()["ok"], true);
    env.paster
        .set_failure(Some(PasteFailure::new("clipboard_write")));
    let failed = post_message(
        env.port,
        &token,
        json!({"clientId": "c-persist-2", "text": "fail but persist"}),
    );
    assert_eq!(failed.json()["ok"], false);

    let new_port = free_port();
    env.backend.set_port(new_port).expect("switch port");
    assert_eq!(env.backend.snapshot().port, new_port);
    let config = read_config(&temp.0);
    assert_eq!(config["port"], new_port);
    assert_eq!(config["language"], "en");
    assert_eq!(config["autostart"], true);
    assert!(config.get("messages").is_none());
    assert!(temp.0.join("history.db").exists());

    drop(env);
    let env2 = TestEnv::existing(&temp.0);
    let snapshot = env2.backend.snapshot();
    assert_eq!(snapshot.port, new_port);
    assert_ne!(snapshot.pair_token, TEST_PAIR_TOKEN);
    assert_eq!(read_config(&temp.0)["pairToken"], snapshot.pair_token);
    assert_eq!(snapshot.language, Lang::En);
    assert_eq!(snapshot.devices.len(), 1);
    assert_eq!(snapshot.devices[0].id, "device-persist-1");
    assert!(snapshot.themes.iter().all(|theme| !theme.id.is_empty()));

    assert_eq!(session(env2.port, &token).status, 200);
    let history = get_messages(env2.port, &token, "/api/messages").json();
    let messages = history["messages"].as_array().unwrap();
    assert_eq!(messages.len(), 2);
    assert_eq!(messages[0]["status"], "failed");
    assert_eq!(messages[0]["error"], "clipboard_write");
    assert_eq!(messages[1]["text"], "persist me");
}

#[test]
fn port_switch_failures_keep_old_server() {
    let temp = temp_dir();
    let original_port = free_port();
    let env = TestEnv::new(&temp.0, original_port);
    assert!(env.backend.snapshot().service_running);
    assert_eq!(env.backend.snapshot().port, original_port);

    for invalid in [0u16, 80, 1023] {
        assert_eq!(env.backend.set_port(invalid), Err(PortError::InvalidPort));
        let snapshot = env.backend.snapshot();
        assert_eq!(snapshot.port, original_port);
        assert!(snapshot.service_running);
        assert!(snapshot.service_error.is_some());
        assert_eq!(request(env.port, "GET", "/api/nope", &[], None).status, 404);
    }

    assert_eq!(env.backend.set_port(original_port), Ok(()));
    assert!(env.backend.snapshot().service_error.is_none());

    let busy_port = free_port();
    let busy_listener = TcpListener::bind(("0.0.0.0", busy_port)).expect("occupy port");
    let wake_before = env.wake_count();
    assert_eq!(env.backend.set_port(busy_port), Err(PortError::InUse));
    assert!(env.wake_count() > wake_before);
    let snapshot = env.backend.snapshot();
    assert_eq!(snapshot.port, original_port);
    assert!(snapshot.service_running);
    assert_eq!(
        snapshot.service_error,
        Some(ServiceError::PortInUse(busy_port))
    );
    assert_eq!(read_config(&temp.0)["port"], original_port);
    assert_eq!(
        request(
            original_port,
            "GET",
            "/api/pair/status?requestId=x",
            &[],
            None
        )
        .status,
        200
    );

    drop(busy_listener);

    let new_port = free_port();
    env.backend.set_port(new_port).expect("switch to free port");
    let snapshot = env.backend.snapshot();
    assert_eq!(snapshot.port, new_port);
    assert!(snapshot.service_running);
    assert!(snapshot.service_error.is_none());
    assert_eq!(read_config(&temp.0)["port"], new_port);
    assert_eq!(
        request(new_port, "GET", "/api/pair/status?requestId=x", &[], None).status,
        200
    );
    wait_until_port_released(original_port);
}

#[test]
fn immediate_port_switch_back_waits_for_background_stop() {
    let temp = temp_dir();
    let original_port = free_port();
    let env = TestEnv::new(&temp.0, original_port);
    let mut other_port = free_port();
    while other_port == original_port {
        other_port = free_port();
    }

    env.backend.set_port(other_port).expect("switch away");
    // The old listener may still be releasing; switching back must not hit AddrInUse.
    env.backend
        .set_port(original_port)
        .expect("switch back immediately");

    let snapshot = env.backend.snapshot();
    assert_eq!(snapshot.port, original_port);
    assert!(snapshot.service_running);
    assert!(snapshot.service_error.is_none());
    assert_eq!(read_config(&temp.0)["port"], original_port);
    assert_eq!(
        request(
            original_port,
            "GET",
            "/api/pair/status?requestId=x",
            &[],
            None
        )
        .status,
        200
    );
}

#[test]
fn startup_bind_conflict_falls_back_to_free_port() {
    let temp = temp_dir();
    let occupied_port = free_port();
    let occupied_listener = TcpListener::bind(("0.0.0.0", occupied_port)).expect("occupy port");
    let env = TestEnv::new(&temp.0, occupied_port);

    let snapshot = env.backend.snapshot();
    assert!(
        snapshot.service_running,
        "startup must fall back to a free port"
    );
    assert_ne!(snapshot.port, occupied_port);
    assert_eq!(
        snapshot.port_fallback,
        Some(PortFallback {
            from: occupied_port,
            to: snapshot.port,
        })
    );
    assert!(snapshot.service_error.is_none());
    // Startup fallback is runtime-only: config keeps the configured port.
    assert_eq!(read_config(&temp.0)["port"], occupied_port);
    assert_eq!(
        request(
            snapshot.port,
            "GET",
            "/api/pair/status?requestId=x",
            &[],
            None
        )
        .status,
        200
    );

    env.backend
        .set_port(snapshot.port)
        .expect("apply active fallback port");
    assert!(env.backend.snapshot().port_fallback.is_none());
    // Applying the active fallback port adopts it as the configured port.
    assert_eq!(read_config(&temp.0)["port"], snapshot.port);

    assert_eq!(env.backend.set_port(occupied_port), Err(PortError::InUse));
    let snapshot = env.backend.snapshot();
    assert!(snapshot.service_running);
    assert_eq!(
        snapshot.service_error,
        Some(ServiceError::PortInUse(occupied_port))
    );
    // Failed switches never touch the configured port either.
    assert_eq!(read_config(&temp.0)["port"], snapshot.port);
    assert_eq!(
        request(
            snapshot.port,
            "GET",
            "/api/pair/status?requestId=x",
            &[],
            None
        )
        .status,
        200
    );
    drop(occupied_listener);
}

fn write_theme(root: &Path, id: &str, manifest: &Value, include_index: bool) {
    let dir = root.join(id);
    fs::create_dir_all(dir.join("assets")).unwrap();
    fs::write(
        dir.join("manifest.json"),
        serde_json::to_vec_pretty(manifest).unwrap(),
    )
    .unwrap();
    if include_index {
        fs::write(
            dir.join("index.html"),
            format!("<!doctype html><title>{id}</title><h1>{id}</h1>"),
        )
        .unwrap();
    }
    fs::write(dir.join("preview.png"), b"\x89PNG\r\n\x1a\npreview").unwrap();
    fs::write(
        dir.join("style.css"),
        format!("body {{ content: '{id}'; }}"),
    )
    .unwrap();
    fs::write(dir.join("assets/app.js"), format!("console.log('{id}');")).unwrap();
}

fn manifest_for(id: &str, order: u32, min_app: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "id": id,
        "name": {"zh": "演示主题", "en": "Demo Theme"},
        "description": {"zh": "中文描述", "en": "English description"},
        "version": "0.1.0",
        "author": "CursorDrop contributors",
        "license": "MIT OR Apache-2.0",
        "entry": "index.html",
        "preview": "preview.png",
        "order": order,
        "featured": true,
        "minAppVersion": min_app,
        "tags": ["demo", "test"]
    })
}

#[test]
fn themes_validation_selection_serving_and_traversal() {
    let temp = temp_dir();
    let port = free_port();
    let env = TestEnv::new(&temp.0, port);
    let custom_root = temp.0.join("themes");

    write_theme(
        &custom_root,
        "demo-theme",
        &manifest_for("demo-theme", 0, "0.1.0"),
        true,
    );
    write_theme(
        &custom_root,
        "alpha-theme",
        &manifest_for("alpha-theme", 9999, "0.1.0"),
        true,
    );

    write_theme(
        &custom_root,
        "mismatch-theme",
        &manifest_for("other-theme", 1, "0.1.0"),
        true,
    );
    write_theme(
        &custom_root,
        "future-theme",
        &manifest_for("future-theme", 1, "99.0.0"),
        true,
    );
    write_theme(
        &custom_root,
        "order-theme",
        &manifest_for("order-theme", 10000, "0.1.0"),
        true,
    );
    write_theme(
        &custom_root,
        "missing-theme",
        &manifest_for("missing-theme", 1, "0.1.0"),
        false,
    );
    let mut bad_name = manifest_for("badname-theme", 1, "0.1.0");
    bad_name["name"]["zh"] = json!("");
    write_theme(&custom_root, "badname-theme", &bad_name, true);
    let mut bad_tags = manifest_for("badtags-theme", 1, "0.1.0");
    bad_tags["tags"] = json!(["only"]);
    write_theme(&custom_root, "badtags-theme", &bad_tags, true);
    let mut no_license = manifest_for("nolicense-theme", 1, "0.1.0");
    no_license.as_object_mut().unwrap().remove("license");
    write_theme(&custom_root, "nolicense-theme", &no_license, true);
    let mut unknown_field = manifest_for("unknown-theme", 1, "0.1.0");
    unknown_field["surprise"] = json!(true);
    write_theme(&custom_root, "unknown-theme", &unknown_field, true);
    let mut prerelease = manifest_for("prerelease-theme", 1, "0.1.0");
    prerelease["version"] = json!("1.0.0-beta");
    write_theme(&custom_root, "prerelease-theme", &prerelease, true);
    let mut nested_extra = manifest_for("nested-extra-theme", 1, "0.1.0");
    nested_extra["name"]["ja"] = json!("余分");
    write_theme(&custom_root, "nested-extra-theme", &nested_extra, true);

    fs::write(temp.0.join("secret.txt"), b"TOP SECRET").unwrap();
    fs::write(custom_root.join("demo-theme/.hidden"), b"hidden").unwrap();
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(
            temp.0.join("secret.txt"),
            custom_root.join("demo-theme/link.txt"),
        )
        .unwrap();
    }

    let views = env.backend.refresh_themes();
    let ids: Vec<&str> = views.iter().map(|view| view.id.as_str()).collect();
    assert!(ids.contains(&"demo-theme"));
    assert!(ids.contains(&"alpha-theme"));
    for invalid in [
        "mismatch-theme",
        "future-theme",
        "order-theme",
        "missing-theme",
        "badname-theme",
        "badtags-theme",
        "nolicense-theme",
        "unknown-theme",
        "prerelease-theme",
        "nested-extra-theme",
    ] {
        assert!(!ids.contains(&invalid), "{invalid} should be skipped");
    }
    let issue_ids: Vec<String> = env
        .backend
        .snapshot()
        .theme_issues
        .iter()
        .map(|issue| issue.id.clone())
        .collect();
    for invalid in [
        "mismatch-theme",
        "future-theme",
        "order-theme",
        "missing-theme",
        "badname-theme",
        "badtags-theme",
        "nolicense-theme",
        "unknown-theme",
        "prerelease-theme",
        "nested-extra-theme",
    ] {
        assert!(
            issue_ids.iter().any(|id| id == invalid),
            "{invalid} issue should be reported"
        );
    }
    for pair in views.windows(2) {
        assert!(pair[0].order <= pair[1].order);
        if pair[0].order == pair[1].order {
            assert!(pair[0].id <= pair[1].id);
        }
    }
    let demo_before_alpha = views
        .iter()
        .position(|view| view.id == "demo-theme")
        .unwrap()
        < views
            .iter()
            .position(|view| view.id == "alpha-theme")
            .unwrap();
    assert!(demo_before_alpha);

    assert!(env.backend.select_theme("does-not-exist").is_err());
    assert_ne!(env.backend.snapshot().selected_theme, "does-not-exist");
    env.backend
        .select_theme("demo-theme")
        .expect("select demo theme");
    assert_eq!(env.backend.snapshot().selected_theme, "demo-theme");

    let index = request(env.port, "GET", "/", &[], None);
    assert_eq!(index.status, 200);
    assert!(
        index
            .header("content-type")
            .unwrap_or("")
            .starts_with("text/html")
    );
    assert_eq!(index.header("cache-control"), Some("no-store"));
    assert_eq!(index.header("x-frame-options"), Some("DENY"));
    assert_eq!(index.header("referrer-policy"), Some("no-referrer"));
    assert_eq!(
        index.header("content-security-policy"),
        Some(super::server::THEME_CSP)
    );
    assert!(index.body_string().contains("demo-theme"));

    let index_file = request(env.port, "GET", "/index.html", &[], None);
    assert_eq!(index_file.status, 200);
    assert!(index_file.body_string().contains("demo-theme"));

    let css = request(env.port, "GET", "/style.css", &[], None);
    assert_eq!(css.status, 200);
    assert!(
        css.header("content-type")
            .unwrap_or("")
            .starts_with("text/css")
    );
    assert_eq!(css.header("cache-control"), Some("no-cache"));
    assert!(css.header("content-security-policy").is_some());
    assert!(css.body_string().contains("demo-theme"));

    let js = request(env.port, "GET", "/assets/app.js", &[], None);
    assert_eq!(js.status, 200);
    assert!(
        js.header("content-type")
            .unwrap_or("")
            .contains("javascript")
    );
    assert!(js.body_string().contains("demo-theme"));

    let png = request(env.port, "GET", "/preview.png", &[], None);
    assert_eq!(png.status, 200);
    assert_eq!(png.header("content-type"), Some("image/png"));
    assert_eq!(png.body, b"\x89PNG\r\n\x1a\npreview");

    for traversal in [
        "/../secret.txt",
        "/%2e%2e/secret.txt",
        "/..%2fsecret.txt",
        "/assets/%2e%2e/%2e%2e/secret.txt",
        "/%2e%2e%5csecret.txt",
        "//etc/passwd",
        "/.hidden",
        "/assets/.hidden",
        "/%00",
    ] {
        let response = request(env.port, "GET", traversal, &[], None);
        assert_eq!(response.status, 404, "expected 404 for {traversal}");
        assert!(!response.body_string().contains("TOP SECRET"));
    }
    #[cfg(unix)]
    {
        let link = request(env.port, "GET", "/link.txt", &[], None);
        assert_eq!(link.status, 404);
        assert!(!link.body_string().contains("TOP SECRET"));
    }

    drop(env);
    let restarted_port = free_port();
    set_config_port(&temp.0, restarted_port);
    let env2 = TestEnv::existing(&temp.0);
    assert_eq!(env2.backend.snapshot().selected_theme, "demo-theme");
    let index_after_restart = request(env2.port, "GET", "/", &[], None);
    assert_eq!(index_after_restart.status, 200);
    assert!(index_after_restart.body_string().contains("demo-theme"));

    fs::remove_dir_all(custom_root.join("demo-theme")).unwrap();
    let refreshed = env2.backend.refresh_themes();
    assert!(!refreshed.iter().any(|view| view.id == "demo-theme"));
    let snapshot = env2.backend.snapshot();
    assert_ne!(snapshot.selected_theme, "demo-theme");
    if !snapshot.themes.is_empty() {
        assert!(
            snapshot
                .themes
                .iter()
                .any(|theme| theme.id == snapshot.selected_theme)
        );
    }
}

#[test]
fn builtin_themes_load_with_valid_metadata() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let snapshot = env.backend.snapshot();
    for theme in &snapshot.themes {
        assert!(!theme.id.is_empty());
        assert!(!theme.name_zh.is_empty());
        assert!(!theme.name_en.is_empty());
        assert!(!theme.description_zh.is_empty());
        assert!(!theme.description_en.is_empty());
    }
    let yehang = snapshot
        .themes
        .iter()
        .find(|theme| theme.id == "yehang")
        .expect("yehang built-in theme is present");
    assert!(yehang.builtin);
    assert!(yehang.featured);
    assert_eq!(snapshot.selected_theme, "yehang");
    let liuxian = snapshot
        .themes
        .iter()
        .find(|theme| theme.id == "liuxian")
        .expect("liuxian built-in theme is present");
    assert!(!liuxian.featured);
}

fn first_stylesheet_path(html: &str) -> String {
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

fn first_script_path(html: &str) -> String {
    let tag_index = html
        .find("<script type=\"module\"")
        .expect("index.html should reference a module script");
    let rest = &html[tag_index..];
    let src_index = rest.find("src=\"").expect("module script should have src");
    let after = &rest[src_index + 5..];
    let end = after.find('"').expect("script src should be quoted");
    after[..end].trim_start_matches("./").to_string()
}

#[test]
fn builtin_theme_assets_serve() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let snapshot = env.backend.snapshot();
    let selected = snapshot
        .themes
        .iter()
        .find(|theme| theme.id == snapshot.selected_theme);
    if let Some(theme) = selected
        && theme.builtin
    {
        let selected_id = theme.id.clone();
        let index = request(env.port, "GET", "/", &[], None);
        assert_eq!(index.status, 200);
        assert!(
            index
                .header("content-type")
                .unwrap_or("")
                .starts_with("text/html")
        );
        assert_eq!(index.header("cache-control"), Some("no-store"));
        assert!(!index.body.is_empty());

        let html = index.body_string();
        assert!(!html.contains("__CURSORDROP_THEME__"));
        assert!(html.contains(&format!("data-theme=\"{selected_id}\"")));
        let css_path = first_stylesheet_path(&html);
        let css = request(env.port, "GET", &format!("/{css_path}"), &[], None);
        assert_eq!(css.status, 200);
        assert!(
            css.header("content-type")
                .unwrap_or("")
                .starts_with("text/css")
        );
        assert!(!css.body.is_empty());
        let js_path = first_script_path(&html);
        let js = request(env.port, "GET", &format!("/{js_path}"), &[], None);
        assert_eq!(js.status, 200);
        assert!(
            js.header("content-type")
                .unwrap_or("")
                .contains("javascript")
        );
        let preview = request(env.port, "GET", "/preview.png", &[], None);
        assert_eq!(preview.status, 404);
    }
}

#[test]
fn interfaces_scan_and_selection_persist() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let snapshot = env.backend.snapshot();
    if !snapshot.interfaces.is_empty() {
        assert!(
            snapshot
                .interfaces
                .iter()
                .any(|interface| interface.id == snapshot.selected_interface)
        );
    }
    if snapshot.interfaces.len() >= 2 {
        let chosen = snapshot
            .interfaces
            .iter()
            .find(|interface| interface.id != snapshot.selected_interface)
            .unwrap()
            .id
            .clone();
        env.backend.select_interface(&chosen);
        assert_eq!(env.backend.snapshot().selected_interface, chosen);
        assert_eq!(read_config(&temp.0)["selectedInterface"], chosen);

        env.backend.select_interface("not-an-interface");
        assert_eq!(env.backend.snapshot().selected_interface, chosen);

        drop(env);
        let new_port = free_port();
        set_config_port(&temp.0, new_port);
        let env2 = TestEnv::existing(&temp.0);
        let snapshot2 = env2.backend.snapshot();
        if snapshot2
            .interfaces
            .iter()
            .any(|interface| interface.id == chosen)
        {
            assert_eq!(snapshot2.selected_interface, chosen);
        }
    }
}

#[test]
fn autostart_updates_snapshot_and_persists_on_success_only() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    assert!(!env.backend.snapshot().autostart);

    let wake_before = env.wake_count();
    env.backend.set_autostart(true).expect("enable autostart");
    assert!(env.wake_count() > wake_before);
    assert!(env.backend.snapshot().autostart);
    assert!(*env.autostart.enabled.lock().unwrap());
    assert_eq!(read_config(&temp.0)["autostart"], true);

    *env.autostart.failure.lock().unwrap() = Some("simulated failure".to_string());
    let error = env.backend.set_autostart(false).unwrap_err();
    assert!(error.contains("simulated failure"));
    assert!(env.backend.snapshot().autostart);
    assert_eq!(read_config(&temp.0)["autostart"], true);

    *env.autostart.failure.lock().unwrap() = None;
    env.backend.set_autostart(false).expect("disable autostart");
    assert!(!env.backend.snapshot().autostart);
    assert!(!*env.autostart.enabled.lock().unwrap());
    assert_eq!(read_config(&temp.0)["autostart"], false);
}

#[test]
fn refresh_paste_status_updates_snapshot() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let snapshot = env.backend.snapshot();
    assert!(snapshot.paste_status.accessibility_granted);
    assert!(!snapshot.paste_status.secure_input);

    *env.status.lock().unwrap() = PasteStatus {
        accessibility_granted: false,
        secure_input: true,
    };
    let wake_before = env.wake_count();
    let refreshed = env.backend.refresh_paste_status();
    assert_eq!(
        refreshed,
        PasteStatus {
            accessibility_granted: false,
            secure_input: true
        }
    );
    assert_eq!(env.backend.snapshot().paste_status, refreshed);
    assert!(env.wake_count() > wake_before);

    let wake_unchanged = env.wake_count();
    assert_eq!(env.backend.refresh_paste_status(), refreshed);
    assert_eq!(env.wake_count(), wake_unchanged);
}

#[test]
fn legacy_config_messages_migrate_to_sqlite_once() {
    let temp = temp_dir();
    let port = free_port();
    let legacy = json!([
        {
            "id": "m_legacy_1",
            "clientId": "c-legacy-1",
            "text": "old message one",
            "source": "text",
            "createdAt": 1700000000000_u64,
            "status": "delivered",
            "error": null,
            "errorDetail": null,
            "latencyMs": 12,
            "deviceId": "d-legacy-1",
            "deviceName": "Old Phone"
        },
        {
            "id": "m_legacy_2",
            "clientId": "c-legacy-2",
            "text": "old message two",
            "source": "dictation",
            "createdAt": 1700000001000_u64,
            "status": "failed",
            "error": "secure_input",
            "errorDetail": null,
            "latencyMs": 4,
            "deviceId": "d-legacy-1",
            "deviceName": "Old Phone"
        }
    ]);
    fs::write(
        temp.0.join("config.json"),
        serde_json::to_vec_pretty(&json!({
            "pairToken": TEST_PAIR_TOKEN,
            "port": port,
            "messages": legacy,
        }))
        .unwrap(),
    )
    .unwrap();

    let env = TestEnv::existing(&temp.0);
    let config = read_config(&temp.0);
    assert!(
        config.get("messages").is_none(),
        "migrated history must be removed from config.json"
    );
    let token = pair_and_approve(&env, "device-migrated", "Migrated Phone");
    let history = get_messages(env.port, &token, "/api/messages").json();
    let messages = history["messages"].as_array().unwrap();
    assert_eq!(messages.len(), 2);
    assert_eq!(messages[0]["id"], "m_legacy_2");
    assert_eq!(messages[0]["status"], "failed");
    assert_eq!(messages[0]["error"], "secure_input");
    assert_eq!(messages[1]["id"], "m_legacy_1");
    assert_eq!(messages[1]["text"], "old message one");

    drop(env);
    let env2 = TestEnv::existing(&temp.0);
    let history = get_messages(env2.port, &token, "/api/messages").json();
    let messages = history["messages"].as_array().unwrap();
    assert_eq!(messages.len(), 2);
    assert_eq!(messages[0]["id"], "m_legacy_2");
    assert_eq!(messages[1]["id"], "m_legacy_1");
}

#[test]
fn history_cleanup_all_and_by_age() {
    use super::history::MessageRecord;

    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-clean-1", "Cleanup Phone");
    let now = super::config::now_epoch_ms();
    let day = 24 * 60 * 60 * 1000_u64;
    let record = |id: &str, age_days: u64| MessageRecord {
        id: id.to_string(),
        client_id: format!("client-{id}"),
        text: format!("message {id}"),
        source: "text".to_string(),
        created_at: now.saturating_sub(age_days * day),
        status: "delivered".to_string(),
        error: None,
        error_detail: None,
        latency_ms: 5,
        device_id: "device-clean-1".to_string(),
        device_name: "Cleanup Phone".to_string(),
    };
    for item in [
        record("recent", 1),
        record("six-months", 200),
        record("one-year", 400),
    ] {
        env.backend.inner.history.insert(&item).unwrap();
    }
    assert_eq!(
        get_messages(env.port, &token, "/api/messages").json()["messages"]
            .as_array()
            .unwrap()
            .len(),
        3
    );

    env.backend.clear_history_older_than(183).unwrap();
    let history = get_messages(env.port, &token, "/api/messages").json();
    let messages = history["messages"].as_array().unwrap();
    assert_eq!(messages.len(), 1);
    assert_eq!(messages[0]["id"], "recent");

    env.backend
        .inner
        .history
        .insert(&record("one-year-2", 400))
        .unwrap();
    env.backend.clear_history_older_than(365).unwrap();
    let history = get_messages(env.port, &token, "/api/messages").json();
    let messages = history["messages"].as_array().unwrap();
    assert_eq!(messages.len(), 1);
    assert_eq!(messages[0]["id"], "recent");

    env.backend.clear_history().unwrap();
    let history = get_messages(env.port, &token, "/api/messages").json();
    assert!(history["messages"].as_array().unwrap().is_empty());
}

#[test]
fn sqlite_history_is_unbounded_and_paginates_lazily() {
    use super::history::MessageRecord;

    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-many-1", "Many Phone");
    let now = super::config::now_epoch_ms();
    for index in 0..520u64 {
        let id = format!("m_many_{index:04}");
        env.backend
            .inner
            .history
            .insert(&MessageRecord {
                id: id.clone(),
                client_id: format!("client-many-{index}"),
                text: format!("message {index}"),
                source: "text".to_string(),
                created_at: now + index,
                status: "delivered".to_string(),
                error: None,
                error_detail: None,
                latency_ms: 5,
                device_id: "device-many-1".to_string(),
                device_name: "Many Phone".to_string(),
            })
            .unwrap();
    }
    let mut total = 0usize;
    let mut before: Option<String> = None;
    for _ in 0..10 {
        let path = match &before {
            Some(id) => format!("/api/messages?limit=100&before={id}"),
            None => "/api/messages?limit=100".to_string(),
        };
        let page = get_messages(env.port, &token, &path).json();
        let messages = page["messages"].as_array().unwrap();
        total += messages.len();
        if page["hasMore"] != true {
            assert!(messages.len() < 100 || total == 520);
            break;
        }
        before = Some(messages.last().unwrap()["id"].as_str().unwrap().to_string());
    }
    assert_eq!(total, 520);
}

#[test]
fn auto_update_defaults_on_and_persists_toggle() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    assert!(env.backend.snapshot().auto_update);
    let wake_before = env.wake_count();
    env.backend.set_auto_update(false);
    assert!(!env.backend.snapshot().auto_update);
    assert_eq!(read_config(&temp.0)["autoUpdate"], false);
    assert!(env.wake_count() > wake_before);
    let wake_after = env.wake_count();
    env.backend.set_auto_update(false);
    assert_eq!(env.wake_count(), wake_after);
    env.backend.set_auto_update(true);
    assert!(env.backend.snapshot().auto_update);
    assert_eq!(read_config(&temp.0)["autoUpdate"], true);
}

#[test]
fn skipped_update_version_persists() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    assert_eq!(env.backend.snapshot().update, super::UpdatePhase::Idle);
    let wake_before = env.wake_count();
    env.backend.dismiss_update("v0.2.0");
    assert_eq!(
        env.backend.snapshot().update,
        super::UpdatePhase::Skipped {
            version: "0.2.0".to_string()
        }
    );
    assert_eq!(read_config(&temp.0)["skippedUpdateVersion"], "0.2.0");
    assert!(env.wake_count() > wake_before);
    env.backend.clear_update_error();
    assert!(matches!(
        env.backend.snapshot().update,
        super::UpdatePhase::Skipped { .. }
    ));
}

#[test]
fn language_selection_persists_and_wakes() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let wake_before = env.wake_count();
    env.backend.set_language(Lang::En);
    assert_eq!(env.backend.snapshot().language, Lang::En);
    assert_eq!(read_config(&temp.0)["language"], "en");
    assert!(env.wake_count() > wake_before);
    env.backend.set_language(Lang::Zh);
    assert_eq!(env.backend.snapshot().language, Lang::Zh);
    assert_eq!(read_config(&temp.0)["language"], "zh");
}

#[test]
fn unit_helpers_validation() {
    assert!(super::themes::validate_theme_rel("index.html"));
    assert!(super::themes::validate_theme_rel("assets/fonts/a.woff2"));
    for bad in [
        "",
        "/index.html",
        "../secret",
        "a/../../b",
        "a\\b",
        ".env",
        "assets/.hidden",
        "a//b",
        "a/\0b",
        "C:foo",
    ] {
        assert!(
            !super::themes::validate_theme_rel(bad),
            "{bad:?} should be rejected"
        );
    }
    assert_eq!(
        super::themes::percent_decode("a%20b%2Fc").as_deref(),
        Some("a b/c")
    );
    assert_eq!(super::themes::percent_decode("bad%2"), None);
    assert_eq!(super::themes::percent_decode("bad%zz"), None);

    assert!(super::server::origin_matches_host(
        "http://192.168.1.5:8787",
        "192.168.1.5:8787"
    ));
    assert!(super::server::origin_matches_host(
        "http://example.com",
        "example.com:80"
    ));
    assert!(!super::server::origin_matches_host(
        "http://evil.example",
        "192.168.1.5:8787"
    ));
    assert!(!super::server::origin_matches_host(
        "null",
        "192.168.1.5:8787"
    ));
    assert!(!super::server::origin_matches_host(
        "http://192.168.1.5:8787/path",
        "192.168.1.5:8787"
    ));

    let en0_kind = if cfg!(target_os = "macos") {
        super::InterfaceKind::Wifi
    } else {
        super::InterfaceKind::Wired
    };
    assert_eq!(super::net::infer_kind("en0"), en0_kind);
    assert_eq!(super::net::infer_kind("Wi-Fi"), super::InterfaceKind::Wifi);
    assert_eq!(
        super::net::infer_kind("Ethernet 2"),
        super::InterfaceKind::Wired
    );
    assert_eq!(
        super::net::infer_kind("bridge100"),
        super::InterfaceKind::Hotspot
    );
    assert_eq!(super::net::infer_kind("wlan0"), super::InterfaceKind::Wifi);
}

#[test]
fn preferred_interface_deprioritizes_virtual_adapters() {
    use super::net::{is_likely_virtual, preferred_interface};
    use super::{InterfaceKind, NetInterface};

    let iface = |name: &str, ip: &str, kind: InterfaceKind| NetInterface {
        id: format!("{name}@{ip}"),
        name: name.to_string(),
        kind,
        ip: ip.parse().unwrap(),
    };
    let all = vec![
        iface("vEthernet (WSL)", "172.20.0.1", InterfaceKind::Wired),
        iface("Tailscale", "100.64.0.2", InterfaceKind::Other),
        iface(
            "Local Area Connection* 10",
            "192.168.137.1",
            InterfaceKind::Hotspot,
        ),
        iface("Wi-Fi", "192.168.31.24", InterfaceKind::Wifi),
    ];
    assert_eq!(preferred_interface(&all).unwrap().name, "Wi-Fi");
    let wired = vec![
        iface(
            "vEthernet (Default Switch)",
            "172.24.0.1",
            InterfaceKind::Wired,
        ),
        iface("Ethernet", "10.0.0.5", InterfaceKind::Wired),
    ];
    assert_eq!(preferred_interface(&wired).unwrap().name, "Ethernet");
    assert_eq!(
        preferred_interface(&wired[..1]).unwrap().name,
        "vEthernet (Default Switch)"
    );
    assert!(is_likely_virtual("vEthernet (Default Switch)"));
    assert!(is_likely_virtual("WireGuard Tunnel"));
    assert!(!is_likely_virtual("Ethernet 2"));
    assert!(!is_likely_virtual("Wi-Fi"));
}

#[cfg(target_os = "macos")]
#[test]
fn macos_paste_status_ffi_returns() {
    let status = super::system::platform_paste_status();
    let _ = status.accessibility_granted;
    let _ = status.secure_input;
    let _ = super::system::frontmost_is_self_or_absent();
}

#[test]
fn disabling_remember_forgets_devices() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-remember", "Remembered Phone");
    assert_eq!(env.backend.snapshot().devices.len(), 1);
    assert_eq!(session(env.port, &token).status, 200);

    env.backend.set_remember_devices(false);
    assert!(env.backend.snapshot().devices.is_empty());
    let rejected = post_message(
        env.port,
        &token,
        json!({"clientId": "c-forgotten", "text": "should not paste"}),
    );
    assert_eq!(rejected.status, 401);
    assert_eq!(env.paster.calls.load(Ordering::SeqCst), 0);
}

#[test]
fn api_responses_are_not_cached() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let status = pair_status(env.port, "missing");
    assert_eq!(status.header("cache-control"), Some("no-store"));
    let unauthorized = request(env.port, "GET", "/api/messages", &[], None);
    assert_eq!(unauthorized.status, 401);
    assert_eq!(unauthorized.header("cache-control"), Some("no-store"));
    let index = request(env.port, "GET", "/", &[], None);
    assert_eq!(index.status, 200);
    let css_path = first_stylesheet_path(&index.body_string());
    let css = request(env.port, "GET", &format!("/{css_path}"), &[], None);
    assert_eq!(css.status, 200);
    assert_eq!(css.header("cache-control"), Some("no-cache"));
    let head = request(env.port, "HEAD", &format!("/{css_path}"), &[], None);
    assert_eq!(head.status, 200);
    assert!(head.body.is_empty());
    assert_eq!(head.header("cache-control"), Some("no-cache"));
}

#[test]
fn pending_requests_are_capped() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    for index in 0..32 {
        let response = pair_request(
            env.port,
            TEST_PAIR_TOKEN,
            &format!("device-cap-{index:02}"),
            "Cap Phone",
        );
        assert_eq!(response.status, 200);
    }
    let extra = pair_request(env.port, TEST_PAIR_TOKEN, "device-cap-over", "Too Many");
    assert_eq!(extra.status, 429);
    assert_eq!(extra.json()["error"]["code"], "too_many_pending");
    assert_eq!(env.backend.snapshot().pending.len(), 32);
}

#[test]
fn frontmost_failure_code_is_reported() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-front", "Front Phone");
    env.paster
        .set_failure(Some(PasteFailure::new("target_not_focused")));
    let response = post_message(
        env.port,
        &token,
        json!({"clientId": "c-front", "text": "panel is in front"}),
    );
    assert_eq!(response.status, 200);
    let body = response.json();
    assert_eq!(body["ok"], false);
    assert_eq!(body["code"], "target_not_focused");
    assert_eq!(body["message"]["status"], "failed");
    assert!(
        body["error"]
            .as_str()
            .is_some_and(|text| text.contains("Cursor Drop is in front"))
    );
}

const LEGACY_HISTORY_SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS messages (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    client_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    device_name TEXT NOT NULL,
    text TEXT NOT NULL,
    source TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    status TEXT NOT NULL,
    error TEXT,
    error_detail TEXT,
    latency_ms INTEGER NOT NULL,
    UNIQUE(device_id, client_id)
);
CREATE INDEX IF NOT EXISTS messages_created_at ON messages(created_at);
";

fn legacy_history_schema_only(path: &Path) {
    let conn = rusqlite::Connection::open(path).unwrap();
    conn.execute_batch(LEGACY_HISTORY_SCHEMA).unwrap();
}

fn history_pragma_i32(path: &Path, pragma: &str) -> i32 {
    let conn = rusqlite::Connection::open(path).unwrap();
    conn.pragma_query_value(None, pragma, |row| row.get(0))
        .unwrap()
}

fn history_pragma_text(path: &Path, pragma: &str) -> String {
    let conn = rusqlite::Connection::open(path).unwrap();
    conn.pragma_query_value(None, pragma, |row| row.get(0))
        .unwrap()
}

fn history_backups(data_dir: &Path) -> Vec<String> {
    fs::read_dir(data_dir)
        .unwrap()
        .filter_map(Result::ok)
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| name.starts_with("history.db.bak-"))
        .collect()
}

fn history_should_not_run(
    _tx: &rusqlite::Transaction<'_>,
) -> Result<(), super::history_migrations::MigrationError> {
    Err(super::history_migrations::MigrationError::Message(
        "migration must not run".to_string(),
    ))
}

fn history_failing_v2(
    tx: &rusqlite::Transaction<'_>,
) -> Result<(), super::history_migrations::MigrationError> {
    tx.execute_batch("CREATE TABLE migration_rollback_probe (id INTEGER);")
        .unwrap();
    Err(super::history_migrations::MigrationError::Message(
        "forced migration failure".to_string(),
    ))
}

#[test]
fn history_migration_initializes_fresh_database() {
    let temp = temp_dir();
    let path = temp.0.join("history.db");
    let history = match super::history::History::open_with(
        &temp.0,
        super::history_migrations::migrations(),
        super::history_migrations::CURRENT_SCHEMA_VERSION,
    ) {
        Ok(history) => history,
        Err(error) => panic!("fresh history open failed: {error}"),
    };
    drop(history);

    assert_eq!(history_pragma_i32(&path, "user_version"), 1);
    assert_eq!(history_pragma_i32(&path, "auto_vacuum"), 2);
    assert_eq!(
        history_pragma_text(&path, "journal_mode").to_ascii_lowercase(),
        "wal"
    );
    let conn = rusqlite::Connection::open(&path).unwrap();
    assert_eq!(
        conn.query_row("SELECT count(*) FROM messages", [], |row| row
            .get::<_, i64>(0))
            .unwrap(),
        0
    );
    drop(conn);
    assert!(history_backups(&temp.0).is_empty());

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            fs::metadata(&temp.0).unwrap().permissions().mode() & 0o777,
            0o700
        );
        assert_eq!(
            fs::metadata(&path).unwrap().permissions().mode() & 0o777,
            0o600
        );
    }
}

#[test]
fn history_migration_adopts_unversioned_database_without_data_loss() {
    let temp = temp_dir();
    let path = temp.0.join("history.db");
    {
        let conn = rusqlite::Connection::open(&path).unwrap();
        conn.execute_batch(LEGACY_HISTORY_SCHEMA).unwrap();
        conn.execute(
            "INSERT INTO messages
             (id, client_id, device_id, device_name, text, source, created_at, status, error, error_detail, latency_ms)
             VALUES ('m_old_1', 'c_old_1', 'd_old', 'Old Phone', 'old text', 'text', 100, 'delivered', NULL, NULL, 9)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO messages
             (id, client_id, device_id, device_name, text, source, created_at, status, error, error_detail, latency_ms)
             VALUES ('m_old_2', 'c_old_2', 'd_old', 'Old Phone', 'old failed text', 'dictation', 200, 'failed', 'secure_input', 'detail', 4)",
            [],
        )
        .unwrap();
    }
    assert_eq!(history_pragma_i32(&path, "user_version"), 0);

    let history = super::history::History::open(&temp.0)
        .unwrap_or_else(|error| panic!("legacy history adopt failed: {error}"));
    assert_eq!(history_pragma_i32(&path, "user_version"), 1);
    let (messages, has_more) = history.list(None, 10).unwrap();
    assert!(!has_more);
    assert_eq!(messages.len(), 2);
    assert_eq!(messages[0].id, "m_old_2");
    assert_eq!(messages[0].status, "failed");
    assert_eq!(messages[0].error.as_deref(), Some("secure_input"));
    assert_eq!(messages[0].error_detail.as_deref(), Some("detail"));
    assert_eq!(messages[0].source, "dictation");
    assert_eq!(messages[1].id, "m_old_1");
    assert_eq!(messages[1].text, "old text");
    assert_eq!(messages[1].latency_ms, 9);
    drop(history);

    let conn = rusqlite::Connection::open(&path).unwrap();
    let created_index: i64 = conn
        .query_row(
            "SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name = 'messages_created_at'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(created_index, 1);
    let high_water: i64 = conn
        .query_row(
            "SELECT seq FROM sqlite_sequence WHERE name = 'messages'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(high_water, 2);
    drop(conn);
    assert!(history_backups(&temp.0).is_empty());

    let plan = [super::history_migrations::Migration {
        version: 1,
        name: "should_not_run",
        apply: history_should_not_run,
        rebuild: false,
    }];
    assert!(
        super::history::History::open_with(&temp.0, &plan, 1).is_ok(),
        "already-v1 database must skip migrations"
    );
}

#[test]
fn history_migration_rejects_newer_version_and_preserves_files() {
    let temp = temp_dir();
    let path = temp.0.join("history.db");
    {
        let history = super::history::History::open(&temp.0).unwrap();
        drop(history);
        let conn = rusqlite::Connection::open(&path).unwrap();
        conn.execute(
            "INSERT INTO messages
             (id, client_id, device_id, device_name, text, source, created_at, status, error, error_detail, latency_ms)
             VALUES ('m_secret', 'c_secret', 'd_secret', 'Secret Phone', 'SECRET_MESSAGE_TEXT', 'text', 1, 'delivered', NULL, NULL, 5)",
            [],
        )
        .unwrap();
        conn.pragma_update(None, "user_version", 2).unwrap();
    }
    let db_before = fs::read(&path).unwrap();
    let config_path = temp.0.join("config.json");
    fs::write(
        &config_path,
        serde_json::to_vec_pretty(&json!({
            "pairToken": TEST_PAIR_TOKEN,
            "port": 12345,
            "messages": [{"id": "legacy", "text": "SECRET_CONFIG_TEXT"}]
        }))
        .unwrap(),
    )
    .unwrap();
    let config_before = fs::read(&config_path).unwrap();

    let error = match super::history::History::open(&temp.0) {
        Ok(_) => panic!("newer schema version must be rejected"),
        Err(error) => error,
    };
    assert!(
        error.contains("schema version 2"),
        "unexpected error: {error}"
    );
    assert_eq!(fs::read(&path).unwrap(), db_before);
    assert_eq!(fs::read(&config_path).unwrap(), config_before);
    assert!(history_backups(&temp.0).is_empty());

    let log_path = temp.0.join("history-error.log");
    let log = fs::read_to_string(&log_path).unwrap();
    assert!(log.contains("category=unsupported_version"));
    assert!(log.contains("found 2") || log.contains("schema version 2"));
    assert!(!log.contains("SECRET_MESSAGE_TEXT"));
    assert!(!log.contains("SECRET_CONFIG_TEXT"));
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            fs::metadata(&log_path).unwrap().permissions().mode() & 0o777,
            0o600
        );
    }
}

#[test]
fn history_migration_failure_rolls_back_and_keeps_database_untouched() {
    let temp = temp_dir();
    let path = temp.0.join("history.db");
    {
        let history = super::history::History::open(&temp.0).unwrap();
        history
            .insert(&super::history::MessageRecord {
                id: "m_keep".to_string(),
                client_id: "c_keep".to_string(),
                text: "keep this message".to_string(),
                source: "text".to_string(),
                created_at: 1,
                status: "delivered".to_string(),
                error: None,
                error_detail: None,
                latency_ms: 3,
                device_id: "d_keep".to_string(),
                device_name: "Keep Phone".to_string(),
            })
            .unwrap();
    }
    let config_path = temp.0.join("config.json");
    let config_bytes = b"{\"messages\":[{\"id\":\"legacy-keep\"}]}".to_vec();
    fs::write(&config_path, &config_bytes).unwrap();
    let base = &super::history_migrations::migrations()[0];
    let plan = [
        super::history_migrations::Migration {
            version: base.version,
            name: base.name,
            apply: base.apply,
            rebuild: base.rebuild,
        },
        super::history_migrations::Migration {
            version: 2,
            name: "test_fail",
            apply: history_failing_v2,
            rebuild: false,
        },
    ];
    let error = match super::history::History::open_with(&temp.0, &plan, 2) {
        Ok(_) => panic!("failing migration must fail open"),
        Err(error) => error,
    };
    assert!(
        matches!(
            &error,
            super::history_migrations::HistoryOpenError::Migration { version: 2, .. }
        ),
        "unexpected error: {error}"
    );
    assert_eq!(history_pragma_i32(&path, "user_version"), 1);
    let conn = rusqlite::Connection::open(&path).unwrap();
    let probe: i64 = conn
        .query_row(
            "SELECT count(*) FROM sqlite_master WHERE name = 'migration_rollback_probe'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(probe, 0);
    let text: String = conn
        .query_row("SELECT text FROM messages WHERE id = 'm_keep'", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(text, "keep this message");
    drop(conn);
    assert!(history_backups(&temp.0).is_empty());
    assert_eq!(fs::read(&config_path).unwrap(), config_bytes);
}

#[test]
fn history_corrupt_database_is_backed_up_and_recreated() {
    let temp = temp_dir();
    let path = temp.0.join("history.db");
    let corrupt_bytes = b"this is definitely not a sqlite database file".to_vec();
    fs::write(&path, &corrupt_bytes).unwrap();

    let history = super::history::History::open(&temp.0)
        .unwrap_or_else(|error| panic!("corrupt history recovery failed: {error}"));
    drop(history);
    assert_eq!(history_pragma_i32(&path, "user_version"), 1);
    let backups = history_backups(&temp.0);
    assert_eq!(backups.len(), 1, "expected one backup, got {backups:?}");
    let backup_path = temp.0.join(&backups[0]);
    assert_eq!(fs::read(&backup_path).unwrap(), corrupt_bytes);
}

#[test]
fn history_header_valid_page_corruption_recovers() {
    let temp = temp_dir();
    let path = temp.0.join("history.db");
    legacy_history_schema_only(&path);
    let mut bytes = fs::read(&path).unwrap();
    assert!(bytes.len() >= 4096);
    let corrupt_end = bytes.len().min(1000);
    for byte in &mut bytes[100..corrupt_end] {
        *byte = 0xff;
    }
    fs::write(&path, &bytes).unwrap();

    let history = super::history::History::open(&temp.0)
        .unwrap_or_else(|error| panic!("page-corrupt history recovery failed: {error}"));
    drop(history);
    assert_eq!(history_pragma_i32(&path, "user_version"), 1);
    assert_eq!(history_backups(&temp.0).len(), 1);
}

#[cfg(unix)]
#[test]
fn history_backup_failure_keeps_source_file() {
    use std::os::unix::fs::PermissionsExt;

    let temp = temp_dir();
    let read_only_dir = temp.0.join("readonly");
    fs::create_dir(&read_only_dir).unwrap();
    let path = read_only_dir.join("history.db");
    let corrupt_bytes = b"still not a sqlite database".to_vec();
    fs::write(&path, &corrupt_bytes).unwrap();
    fs::set_permissions(&read_only_dir, fs::Permissions::from_mode(0o500)).unwrap();

    let error = super::history::backup_database(&path)
        .expect_err("backup must fail in a read-only directory");

    fs::set_permissions(&read_only_dir, fs::Permissions::from_mode(0o700)).unwrap();
    assert!(
        error.contains("failed to back up"),
        "unexpected error: {error}"
    );
    assert_eq!(fs::read(&path).unwrap(), corrupt_bytes);
    assert!(history_backups(&read_only_dir).is_empty());
}
