use super::*;

use std::time::{Duration, Instant};

use serde_json::{Value, json};

use crate::core::action::{ActionError, ActionFailure};
use crate::core::windows::WindowActionError;

fn open_sse(env: &TestEnv, token: &str) -> SseClient {
    let authorization = bearer_header(token);
    SseClient::open(
        env.port,
        "/api/windows/events",
        &[("Authorization", authorization.as_str())],
    )
}

fn next_event_named(stream: &mut SseClient, name: &str) -> Value {
    let deadline = Instant::now() + Duration::from_secs(3);
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        let (event, data) = stream.next_event(remaining).expect("sse event");
        if event == name {
            return serde_json::from_str(&data).unwrap();
        }
    }
}

fn windows_view() -> Vec<crate::core::windows::RawWindow> {
    let mut current = sample_raw_window(
        "1042",
        "com.google.Chrome",
        "Demo",
        "2",
        "DELL U2720Q",
        true,
    );
    current.space_id = Some("3".to_string());
    current.space = Some("桌面 1".to_string());
    let mut other = sample_raw_window("7", "dev.herdr.app", "Herdr", "1", "内置显示器", false);
    other.space_id = None;
    other.space = None;
    other.zoomed = true;
    vec![current, other]
}

fn post_json(port: u16, token: &str, path: &str, payload: Value) -> HttpResponse {
    let authorization = bearer_header(token);
    request(
        port,
        "POST",
        path,
        &[("Authorization", authorization.as_str())],
        Some(&payload.to_string()),
    )
}

#[test]
fn windows_stream_snapshots_and_updates() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    env.window_source.set_windows(windows_view());
    let token = pair_and_approve(&env, "device-windows-stream", "Windows Phone");

    let mut stream = open_sse(&env, &token);
    let snapshot = next_event_named(&mut stream, "windows");
    assert_eq!(snapshot["status"], "ok");
    let windows = snapshot["windows"].as_array().unwrap();
    assert_eq!(windows.len(), 2);
    assert_eq!(windows[0]["id"], "1042");
    assert_eq!(windows[0]["appId"], "com.google.Chrome");
    assert_eq!(windows[0]["app"], "com.google.Chrome");
    assert_eq!(windows[0]["title"], "Demo");
    assert_eq!(windows[0]["displayId"], "2");
    assert_eq!(windows[0]["display"], "DELL U2720Q");
    assert_eq!(windows[0]["spaceId"], "3");
    assert_eq!(windows[0]["space"], "桌面 1");
    assert_eq!(windows[0]["current"], true);
    assert_eq!(windows[0]["pinned"], false);
    assert_eq!(windows[0]["zoomed"], false);
    assert_eq!(windows[1]["id"], "7");
    assert_eq!(windows[1]["spaceId"], Value::Null);
    assert_eq!(windows[1]["space"], Value::Null);
    assert_eq!(windows[1]["zoomed"], true);

    let pin = post_json(
        env.port,
        &token,
        "/api/windows/pin",
        json!({ "id": "1042", "pinned": true }),
    );
    assert_eq!(pin.status, 200);
    assert_eq!(pin.json()["ok"], true);
    let pinned = next_event_named(&mut stream, "windows");
    assert_eq!(pinned["windows"][0]["pinned"], true);
    assert_eq!(pinned["windows"][1]["pinned"], false);

    let focus = post_json(
        env.port,
        &token,
        "/api/windows/action",
        json!({ "action": "focus", "id": "7" }),
    );
    assert_eq!(focus.status, 200);
    assert_eq!(focus.json()["ok"], true);
    assert_eq!(env.window_source.focus_calls(), vec!["7"]);
    let focused = next_event_named(&mut stream, "windows");
    assert_eq!(focused["windows"][0]["id"], "1042");
    assert_eq!(focused["windows"][0]["current"], false);
    assert_eq!(focused["windows"][1]["id"], "7");
    assert_eq!(focused["windows"][1]["current"], true);

    env.window_source.zoom_calls.lock().unwrap().clear();
    env.window_source.focus_calls.lock().unwrap().clear();
    let zoom = post_json(
        env.port,
        &token,
        "/api/windows/action",
        json!({ "action": "toggle_zoom", "id": "1042" }),
    );
    assert_eq!(zoom.status, 200);
    assert_eq!(zoom.json()["ok"], true);
    assert_eq!(env.window_source.focus_calls(), vec!["1042"]);
    assert_eq!(env.window_source.zoom_calls(), vec!["1042"]);
    let zoomed = next_event_named(&mut stream, "windows");
    assert_eq!(zoomed["windows"][0]["id"], "1042");
    assert_eq!(zoomed["windows"][0]["current"], true);
    assert_eq!(zoomed["windows"][0]["zoomed"], true);

    let mut remaining = windows_view();
    remaining.remove(0);
    env.window_source.set_windows(remaining);
    env.backend.refresh_windows_for_test();
    let after = next_event_named(&mut stream, "windows");
    assert_eq!(after["windows"].as_array().unwrap().len(), 1);
    assert_eq!(after["windows"][0]["id"], "7");
    env.window_source.set_windows(windows_view());
    env.backend.refresh_windows_for_test();
    let back = next_event_named(&mut stream, "windows");
    let back_windows = back["windows"].as_array().unwrap();
    assert_eq!(back_windows[0]["id"], "7");
    assert_eq!(back_windows[1]["id"], "1042");
    // A single transient absence does not drop the pin until repeated reads confirm the close.
    assert_eq!(back_windows[1]["pinned"], true);
    drop(stream);
}

#[test]
fn windows_lock_preserves_snapshot_and_pins_and_reports_locked_actions() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    env.window_source.set_windows(windows_view());
    let token = pair_and_approve(&env, "device-windows-lock", "Windows Phone");

    let mut stream = open_sse(&env, &token);
    let initial = next_event_named(&mut stream, "windows");
    assert_eq!(initial["status"], "ok");
    let pin = post_json(
        env.port,
        &token,
        "/api/windows/pin",
        json!({ "id": "1042", "pinned": true }),
    );
    assert_eq!(pin.json()["ok"], true);
    let pinned = next_event_named(&mut stream, "windows");
    assert_eq!(pinned["windows"][0]["pinned"], true);

    env.window_source
        .set_read_error(Some(crate::core::windows::WindowReadError::Locked));
    env.backend.refresh_windows_for_test();
    let locked = next_event_named(&mut stream, "windows");
    assert_eq!(locked["status"], "locked");
    let windows = locked["windows"].as_array().unwrap();
    assert_eq!(windows.len(), 2);
    assert_eq!(windows[0]["id"], "1042");
    assert_eq!(windows[0]["pinned"], true);

    for (path, payload) in [
        (
            "/api/windows/action",
            json!({ "action": "focus", "id": "1042" }),
        ),
        (
            "/api/windows/action",
            json!({ "action": "toggle_zoom", "id": "1042" }),
        ),
        ("/api/windows/pin", json!({ "id": "1042", "pinned": false })),
    ] {
        let response = post_json(env.port, &token, path, payload);
        assert_eq!(response.status, 200);
        assert_eq!(response.json()["ok"], false);
        assert_eq!(response.json()["code"], "locked");
    }
    assert!(env.window_source.focus_calls().is_empty());
    assert!(env.window_source.zoom_calls().is_empty());

    env.window_source.set_read_error(None);
    env.backend.refresh_windows_for_test();
    let unlocked = next_event_named(&mut stream, "windows");
    assert_eq!(unlocked["status"], "ok");
    let windows = unlocked["windows"].as_array().unwrap();
    assert_eq!(windows.len(), 2);
    assert_eq!(windows[0]["id"], "1042");
    assert_eq!(windows[0]["pinned"], true);
    drop(stream);
}

#[test]
fn windows_action_endpoint_validates_and_reports_errors() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    env.window_source.set_windows(windows_view());
    let token = pair_and_approve(&env, "device-windows-action", "Windows Phone");

    let payload = json!({ "action": "focus", "id": "1042" });
    let missing = request(
        env.port,
        "POST",
        "/api/windows/action",
        &[("Content-Type", "application/json")],
        Some(&payload.to_string()),
    );
    assert_eq!(missing.status, 401);
    assert_eq!(
        post_json(env.port, "bad", "/api/windows/action", payload.clone()).status,
        401
    );

    for bad in [
        json!({ "action": "focus" }),
        json!({ "id": "1042" }),
        json!({ "action": "pin", "id": "1042" }),
        json!({ "action": "focus", "id": "" }),
        json!({ "action": "focus", "id": "has space" }),
        json!({ "action": "focus", "id": 5 }),
        json!({ "action": "focus", "id": "1042", "extra": true }),
    ] {
        let response = post_json(env.port, &token, "/api/windows/action", bad.clone());
        assert_eq!(response.status, 400, "payload {bad} should be rejected");
        assert_eq!(response.json()["error"]["code"], "invalid_request");
    }

    let unknown = post_json(
        env.port,
        &token,
        "/api/windows/action",
        json!({ "action": "focus", "id": "missing" }),
    );
    assert_eq!(unknown.status, 200);
    assert_eq!(unknown.json()["ok"], false);
    assert_eq!(unknown.json()["code"], "window_not_found");

    env.window_source
        .focus_error
        .lock()
        .unwrap()
        .replace(WindowActionError::FocusFailed("denied".to_string()));
    let failed = post_json(env.port, &token, "/api/windows/action", payload.clone());
    assert_eq!(failed.json()["ok"], false);
    assert_eq!(failed.json()["code"], "focus_failed");
    assert_eq!(failed.json()["errorDetail"], "denied");
    env.window_source.focus_error.lock().unwrap().take();

    env.window_source
        .zoom_error
        .lock()
        .unwrap()
        .replace(WindowActionError::ZoomFailed("fixed".to_string()));
    let zoom = post_json(
        env.port,
        &token,
        "/api/windows/action",
        json!({ "action": "toggle_zoom", "id": "1042" }),
    );
    assert_eq!(zoom.json()["ok"], false);
    assert_eq!(zoom.json()["code"], "zoom_failed");
    assert_eq!(zoom.json()["errorDetail"], "fixed");
    env.window_source.zoom_error.lock().unwrap().take();

    env.actions
        .set_preflight_failure(Some(ActionFailure::new(ActionError::AccessibilityMissing)));
    let blocked = post_json(env.port, &token, "/api/windows/action", payload);
    assert_eq!(blocked.status, 200);
    assert_eq!(blocked.json()["ok"], false);
    assert_eq!(blocked.json()["code"], "accessibility_missing");
    env.actions.set_preflight_failure(None);
}

#[test]
fn windows_pin_endpoint_validates_and_is_scoped_to_running_windows() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    env.window_source.set_windows(windows_view());
    let token = pair_and_approve(&env, "device-windows-pin", "Windows Phone");

    let mut stream = open_sse(&env, &token);
    let _ = next_event_named(&mut stream, "windows");

    let unauthorized = request(
        env.port,
        "POST",
        "/api/windows/pin",
        &[("Content-Type", "application/json")],
        Some(&json!({ "id": "1042", "pinned": true }).to_string()),
    );
    assert_eq!(unauthorized.status, 401);

    for bad in [
        json!({ "id": "1042" }),
        json!({ "pinned": true }),
        json!({ "id": "", "pinned": true }),
        json!({ "id": "has space", "pinned": true }),
        json!({ "appId": "com.google.Chrome", "pinned": true }),
        json!({ "id": "1042", "pinned": "yes" }),
        json!({ "id": "1042", "pinned": true, "extra": 1 }),
    ] {
        let response = post_json(env.port, &token, "/api/windows/pin", bad.clone());
        assert_eq!(response.status, 400, "payload {bad} should be rejected");
        assert_eq!(response.json()["error"]["code"], "invalid_request");
    }

    let missing = post_json(
        env.port,
        &token,
        "/api/windows/pin",
        json!({ "id": "missing", "pinned": true }),
    );
    assert_eq!(missing.status, 200);
    assert_eq!(missing.json()["ok"], false);
    assert_eq!(missing.json()["code"], "window_not_found");

    let ok = post_json(
        env.port,
        &token,
        "/api/windows/pin",
        json!({ "id": "1042", "pinned": false }),
    );
    assert_eq!(ok.status, 200);
    assert_eq!(ok.json()["ok"], true);
    drop(stream);
}

#[test]
fn windows_pin_only_marks_the_target_window() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let mut windows = windows_view();
    let mut sibling = sample_raw_window(
        "1043",
        "com.google.Chrome",
        "Other Chrome",
        "2",
        "DELL U2720Q",
        false,
    );
    sibling.space_id = Some("3".to_string());
    sibling.space = Some("桌面 1".to_string());
    windows.push(sibling);
    env.window_source.set_windows(windows);
    let token = pair_and_approve(&env, "device-windows-pin-one", "Windows Phone");

    let mut stream = open_sse(&env, &token);
    let _ = next_event_named(&mut stream, "windows");
    let ok = post_json(
        env.port,
        &token,
        "/api/windows/pin",
        json!({ "id": "1042", "pinned": true }),
    );
    assert_eq!(ok.status, 200);
    assert_eq!(ok.json()["ok"], true);
    let pinned = next_event_named(&mut stream, "windows");
    let pinned_by_id = |id: &str| {
        pinned["windows"]
            .as_array()
            .unwrap()
            .iter()
            .find(|window| window["id"] == id)
            .unwrap()["pinned"]
            .as_bool()
            .unwrap()
    };
    assert!(pinned_by_id("1042"));
    assert!(!pinned_by_id("1043"));
    assert!(!pinned_by_id("7"));
    drop(stream);
}

#[test]
fn windows_pin_reports_missing_accessibility_and_allows_unpin() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    env.window_source.set_windows(windows_view());
    let token = pair_and_approve(&env, "device-windows-pin-accessibility", "Windows Phone");
    let first = post_json(
        env.port,
        &token,
        "/api/windows/pin",
        json!({ "id": "1042", "pinned": true }),
    );
    assert_eq!(first.status, 200);
    assert_eq!(first.json()["ok"], true);

    env.window_source.set_read_error(Some(
        crate::core::windows::WindowReadError::AccessibilityMissing,
    ));
    let pin = post_json(
        env.port,
        &token,
        "/api/windows/pin",
        json!({ "id": "9999", "pinned": true }),
    );
    assert_eq!(pin.status, 200);
    assert_eq!(pin.json()["ok"], false);
    assert_eq!(pin.json()["code"], "accessibility_missing");

    let unpin = post_json(
        env.port,
        &token,
        "/api/windows/pin",
        json!({ "id": "1042", "pinned": false }),
    );
    assert_eq!(unpin.status, 200);
    assert_eq!(unpin.json()["ok"], true);

    env.window_source.set_read_error(None);
    let mut stream = open_sse(&env, &token);
    let snapshot = next_event_named(&mut stream, "windows");
    assert_eq!(snapshot["status"], "ok");
    let windows = snapshot["windows"].as_array().unwrap();
    assert!(
        windows
            .iter()
            .all(|window| window["pinned"].as_bool() == Some(false))
    );
    drop(stream);
}

#[test]
fn windows_pin_can_refresh_before_any_sse_subscriber() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    env.window_source.set_windows(windows_view());
    let token = pair_and_approve(&env, "device-windows-pin-early", "Windows Phone");

    let ok = post_json(
        env.port,
        &token,
        "/api/windows/pin",
        json!({ "id": "1042", "pinned": true }),
    );
    assert_eq!(ok.status, 200);
    assert_eq!(ok.json()["ok"], true);

    let mut stream = open_sse(&env, &token);
    let snapshot = next_event_named(&mut stream, "windows");
    assert_eq!(snapshot["windows"][0]["id"], "1042");
    assert_eq!(snapshot["windows"][0]["pinned"], true);
    drop(stream);
}
