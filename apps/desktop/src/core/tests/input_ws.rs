use super::*;

use std::io::Read;

#[test]
fn input_websocket_authenticates_and_sends_mouse_without_history() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-1", "Control Phone");

    let forbidden = request(
        env.port,
        "GET",
        "/api/input",
        &[
            ("Connection", "Upgrade"),
            ("Upgrade", "websocket"),
            ("Sec-WebSocket-Version", "13"),
            ("Sec-WebSocket-Key", "dGhlIHNhbXBsZSBub25jZQ=="),
            ("Origin", "http://evil.example"),
        ],
        None,
    );
    assert_eq!(forbidden.status, 403);
    assert_eq!(forbidden.json()["error"]["code"], "forbidden_origin");

    let plain_get = request(env.port, "GET", "/api/input", &[], None);
    assert_eq!(plain_get.status, 400);
    assert_eq!(plain_get.json()["error"]["code"], "invalid_request");
    assert_eq!(plain_get.header("cache-control"), Some("no-store"));

    let origin = format!("https://127.0.0.1:{}", env.port);
    let mut bad_auth = WsClient::connect(env.port, Some(&origin));
    bad_auth.send_text(r#"{"type":"auth","token":"bad"}"#);
    let rejected = bad_auth.next_json().expect("expected auth error frame");
    assert_eq!(rejected["type"], "error");
    assert_eq!(rejected["code"], "unauthorized");
    assert!(bad_auth.next_json().is_none(), "rejected socket must close");

    let mut wrong_first = WsClient::connect(env.port, Some(&origin));
    wrong_first.send_text(r#"{"type":"move","dx":1,"dy":0}"#);
    let rejected = wrong_first.next_json().expect("expected error frame");
    assert_eq!(rejected["code"], "invalid_request");
    assert!(wrong_first.next_json().is_none());
    assert!(env.actions.mouse_moves.lock().unwrap().is_empty());

    let mut client = ws_authenticated(env.port, &token);
    client.send_text(r#"{"type":"move","dx":12,"dy":-7}"#);
    client.send_text(r#"{"type":"scroll","steps":-2}"#);
    client.send_text(r#"{"type":"scroll","pixels":-120}"#);
    client.send_text(r#"{"type":"scroll","pixels":-24,"phase":"drag_begin"}"#);
    client.send_text(r#"{"type":"scroll","pixels":0,"phase":"drag_end"}"#);
    client.send_text(r#"{"type":"click","button":"left"}"#);
    client.send_text(r#"{"type":"click","button":"right"}"#);
    client.send_text(r#"{"type":"bogus"}"#);
    let rejected = client.next_json().expect("expected invalid_request frame");
    assert_eq!(rejected["type"], "error");
    assert_eq!(rejected["code"], "invalid_request");
    assert_eq!(
        env.actions.mouse_moves.lock().unwrap().as_slice(),
        &[(12, -7)]
    );
    assert_eq!(env.actions.scrolls.lock().unwrap().as_slice(), &[-2]);
    assert_eq!(
        env.actions.scroll_pixels.lock().unwrap().as_slice(),
        &[
            (ScrollDelta { x: 0, y: -120 }, None),
            (ScrollDelta { x: 0, y: -24 }, Some(ScrollPhase::DragBegin)),
            (ScrollDelta { x: 0, y: 0 }, Some(ScrollPhase::DragEnd))
        ]
    );
    assert_eq!(
        env.actions.clicks.lock().unwrap().as_slice(),
        &[MouseButton::Left, MouseButton::Right]
    );

    let history = get_messages(env.port, &token, "/api/messages").json();
    assert_eq!(history["messages"].as_array().unwrap().len(), 0);
    assert_eq!(env.actions.calls.load(Ordering::SeqCst), 0);
}

#[test]
fn input_websocket_reports_failures_clears_them_and_handles_panics() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-2", "Control Phone");
    let mut client = ws_authenticated(env.port, &token);

    env.actions
        .set_input_failure(Some(ActionFailure::new(ActionError::AccessibilityMissing)));
    client.send_text(r#"{"type":"move","dx":1,"dy":0}"#);
    let error = client.next_json().expect("expected failure frame");
    assert_eq!(error["type"], "error");
    assert_eq!(error["code"], "accessibility_missing");
    assert!(error["error"].as_str().unwrap().contains("Accessibility"));

    client.send_text(r#"{"type":"move","dx":2,"dy":0}"#);
    let cleared = client
        .next_json()
        .expect("expected ok frame after recovery");
    assert_eq!(cleared["type"], "ok");

    env.actions
        .set_input_failure(Some(ActionFailure::new(ActionError::MouseFailed)));
    client.send_text(r#"{"type":"scroll","steps":3}"#);
    let error = client.next_json().expect("expected scroll failure frame");
    assert_eq!(error["code"], "mouse_failed");
    assert!(error["error"].as_str().unwrap().contains("mouse input"));

    env.actions
        .set_input_failure(Some(ActionFailure::new(ActionError::SecureInput)));
    client.send_text(r#"{"type":"click","button":"right"}"#);
    let mut click_error = None;
    for _ in 0..4 {
        let frame = client.next_json().expect("expected click failure frame");
        if frame["type"] == "error" {
            click_error = Some(frame);
            break;
        }
    }
    let error = click_error.expect("expected secure_input error");
    assert_eq!(error["code"], "secure_input");
    assert!(error["error"].as_str().unwrap().contains("Secure input"));

    env.actions.set_panic_on_input(true);
    client.send_text(r#"{"type":"move","dx":0,"dy":5}"#);
    let mut panic_error = None;
    for _ in 0..6 {
        let frame = client.next_json().expect("expected panic frame");
        if frame["type"] == "error" {
            panic_error = Some(frame);
            break;
        }
    }
    let error = panic_error.expect("expected panic error frame");
    assert_eq!(error["code"], "internal");
    assert_eq!(error["error"], "Internal input error");
    env.actions.set_panic_on_input(false);

    client.send_text(r#"{"type":"move","dx":0,"dy":6}"#);
    let mut recovered = false;
    for _ in 0..12 {
        let frame = client
            .next_json()
            .expect("expected ok frame after internal error");
        if frame["type"] == "ok" {
            recovered = true;
            break;
        }
    }
    assert!(recovered);
    // The pointer engine smooths moves over time: the ok ack can arrive while
    // later interpolation steps are still queued on the scroll ticks, so the
    // recorded sum may briefly trail the full delta. Wait for delivery to
    // complete instead of assuming it finished before the ok frame.
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(2);
    let delivered = loop {
        let mouse_moves = env.actions.mouse_moves.lock().unwrap().clone();
        let sum = mouse_moves
            .iter()
            .fold((0, 0), |(x, y), (dx, dy)| (x + dx, y + dy));
        if sum == (3, 11) || std::time::Instant::now() >= deadline {
            break sum;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    };
    assert_eq!(delivered, (3, 11));
    assert_eq!(env.actions.scrolls.lock().unwrap().as_slice(), &[3]);

    for _ in 0..3 {
        env.actions
            .push_input_failure(ActionFailure::new(ActionError::SecureInput));
    }
    client.send_text(r#"{"type":"move","dx":1,"dy":1}"#);
    client.send_text(r#"{"type":"move","dx":1,"dy":2}"#);
    client.send_text(r#"{"type":"move","dx":1,"dy":3}"#);
    client.send_text(r#"{"type":"move","dx":1,"dy":4}"#);
    let error = client
        .next_json()
        .expect("expected secure_input failure frame");
    assert_eq!(error["code"], "secure_input");
    env.actions.set_input_failure(None);
    client.send_text(r#"{"type":"move","dx":2,"dy":0}"#);
    let mut saw_ok = false;
    for _ in 0..20 {
        let frame = client.next_json().expect("expected recovery ok frame");
        if frame["type"] == "ok" {
            saw_ok = true;
            break;
        }
    }
    assert!(saw_ok, "expected one ok frame after failures");

    client.send_text(r#"{"type":"auth","token":"again"}"#);
    let error = client
        .next_json()
        .expect("expected already-authenticated error");
    assert_eq!(error["code"], "invalid_request");
    assert!(client.next_json().is_none());
}

#[test]
fn input_websocket_caps_pre_auth_handshakes() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let origin = format!("https://127.0.0.1:{}", env.port);
    let mut clients = Vec::new();
    for _ in 0..crate::core::input::MAX_INPUT_HANDSHAKES {
        clients.push(WsClient::connect(env.port, Some(&origin)));
    }
    let (status, headers, body) = ws_rejection(env.port, &origin);
    assert_eq!(status, 429);
    assert_eq!(body["error"]["code"], "too_many_connections");
    assert!(
        headers
            .to_ascii_lowercase()
            .contains("cache-control: no-store")
    );
    drop(clients);
}

#[test]
fn input_websocket_caps_authenticated_sessions() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-cap", "Control Phone");
    let mut clients = Vec::new();
    for _ in 0..crate::core::input::MAX_INPUT_CONNECTIONS {
        clients.push(ws_authenticated(env.port, &token));
    }
    let origin = format!("https://127.0.0.1:{}", env.port);
    let mut extra = WsClient::connect(env.port, Some(&origin));
    extra.send_text(&json!({"type": "auth", "token": token}).to_string());
    let error = extra.next_json().expect("expected session cap error");
    assert_eq!(error["type"], "error");
    assert_eq!(error["code"], "too_many_connections");
    assert!(extra.next_json().is_none());
    drop(clients);
}

#[test]
fn input_websocket_handles_a_realistic_high_rate_stream() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-stream", "Control Phone");
    let mut client = ws_authenticated(env.port, &token);

    let mut moves = 0;
    for frame in 0..150 {
        if frame % 3 == 0 {
            client.send_text(&json!({"type": "move", "dx": 12, "dy": -7}).to_string());
            moves += 1;
        } else if frame % 3 == 1 {
            client.send_text(
                &json!({"type": "scroll", "pixels": -(40 - frame / 4).max(4)}).to_string(),
            );
        } else {
            client.send_text(&json!({"type": "click", "button": "left"}).to_string());
        }
        std::thread::sleep(Duration::from_millis(8));
    }
    std::thread::sleep(Duration::from_millis(1100));
    client.send_text(r#"{"type":"move","dx":2,"dy":3}"#);
    client.send_text(r#"{"type":"bogus"}"#);
    let rejected = client.next_json().expect("expected invalid_request frame");
    assert_eq!(rejected["type"], "error");
    assert_eq!(rejected["code"], "invalid_request");
    assert_eq!(env.actions.mouse_moves.lock().unwrap().len(), moves + 1);
    let pixel_scrolls = env.actions.scroll_pixels.lock().unwrap();
    assert_eq!(pixel_scrolls.len(), 50);
    assert!(pixel_scrolls.iter().all(|(_, phase)| phase.is_none()));
    assert_eq!(env.actions.clicks.lock().unwrap().len(), 50);
}

#[test]
fn input_websocket_handles_zoom_and_closes_open_zoom_on_disconnect() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-zoom", "Control Phone");

    let mut client = ws_authenticated(env.port, &token);
    client.send_text(r#"{"type":"zoom","delta":500,"phase":"begin"}"#);
    client.send_text(r#"{"type":"zoom","delta":-200,"phase":"change"}"#);
    client.send_text(r#"{"type":"zoom","delta":0,"phase":"end"}"#);
    client.send_text(r#"{"type":"bogus"}"#);
    let rejected = client.next_json().expect("expected invalid_request frame");
    assert_eq!(rejected["code"], "invalid_request");
    assert_eq!(
        env.actions.zoom_frames.lock().unwrap().as_slice(),
        &[
            (500, ZoomPhase::Begin),
            (-200, ZoomPhase::Change),
            (0, ZoomPhase::End)
        ]
    );
    drop(client);
    std::thread::sleep(Duration::from_millis(150));
    assert_eq!(
        env.actions.zoom_frames.lock().unwrap().as_slice(),
        &[
            (500, ZoomPhase::Begin),
            (-200, ZoomPhase::Change),
            (0, ZoomPhase::End)
        ]
    );

    let mut abandoned = ws_authenticated(env.port, &token);
    abandoned.send_text(r#"{"type":"zoom","delta":-300,"phase":"begin"}"#);
    abandoned.send_text(r#"{"type":"zoom","delta":100,"phase":"change"}"#);
    drop(abandoned);
    std::thread::sleep(Duration::from_millis(250));
    assert_eq!(
        env.actions.zoom_frames.lock().unwrap().as_slice(),
        &[
            (500, ZoomPhase::Begin),
            (-200, ZoomPhase::Change),
            (0, ZoomPhase::End),
            (-300, ZoomPhase::Begin),
            (100, ZoomPhase::Change),
            (0, ZoomPhase::End),
        ]
    );
}

#[test]
fn input_websocket_zoom_end_bypasses_preflight_and_cleanup_ends_rejected_or_panicked_gestures() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-zoom-cleanup", "Control Phone");

    let mut client = ws_authenticated(env.port, &token);
    client.send_text(r#"{"type":"zoom","delta":400,"phase":"begin"}"#);
    let deadline = Instant::now() + Duration::from_secs(2);
    loop {
        let begin_recorded = env
            .actions
            .zoom_frames
            .lock()
            .unwrap()
            .iter()
            .any(|(delta, phase)| *delta == 400 && *phase == ZoomPhase::Begin);
        let finished = env.actions.events.lock().unwrap().contains(&"zoom-end");
        if begin_recorded && finished {
            break;
        }
        assert!(Instant::now() < deadline, "zoom begin was not processed");
        std::thread::sleep(Duration::from_millis(10));
    }
    env.actions
        .set_input_failure(Some(ActionFailure::new(ActionError::SecureInput)));
    client.send_text(r#"{"type":"zoom","delta":0,"phase":"end"}"#);
    client.send_text(r#"{"type":"bogus"}"#);
    let rejected = client.next_json().expect("expected invalid_request frame");
    assert_eq!(rejected["code"], "invalid_request");
    env.actions.set_input_failure(None);
    assert_eq!(
        env.actions.zoom_frames.lock().unwrap().as_slice(),
        &[(400, ZoomPhase::Begin), (0, ZoomPhase::End)]
    );
    drop(client);
    std::thread::sleep(Duration::from_millis(150));
    assert_eq!(env.actions.zoom_frames.lock().unwrap().len(), 2);

    let mut invalid = ws_authenticated(env.port, &token);
    invalid.send_text(r#"{"type":"zoom","delta":250,"phase":"begin"}"#);
    invalid.send_text(r#"{"type":"zoom","delta":0,"phase":"bogus"}"#);
    let rejected = invalid.next_json().expect("expected invalid_request frame");
    assert_eq!(rejected["code"], "invalid_request");
    std::thread::sleep(Duration::from_millis(250));
    assert_eq!(
        env.actions.zoom_frames.lock().unwrap().as_slice(),
        &[
            (400, ZoomPhase::Begin),
            (0, ZoomPhase::End),
            (250, ZoomPhase::Begin),
            (0, ZoomPhase::End),
        ]
    );

    let mut panicked = ws_authenticated(env.port, &token);
    env.actions.set_panic_on_input(true);
    panicked.send_text(r#"{"type":"zoom","delta":300,"phase":"begin"}"#);
    let error = panicked.next_json().expect("expected internal error frame");
    assert_eq!(error["code"], "internal");
    env.actions.set_panic_on_input(false);
    drop(panicked);
    std::thread::sleep(Duration::from_millis(250));
    assert_eq!(
        env.actions.zoom_frames.lock().unwrap().as_slice(),
        &[
            (400, ZoomPhase::Begin),
            (0, ZoomPhase::End),
            (250, ZoomPhase::Begin),
            (0, ZoomPhase::End),
            (300, ZoomPhase::Begin),
            (0, ZoomPhase::End),
        ]
    );
}

#[test]
fn input_websocket_zoom_stops_host_momentum() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-zoom-momentum", "Control Phone");
    let mut client = ws_authenticated(env.port, &token);
    client.send_text(r#"{"type":"scroll","pixels":0,"phase":"drag_end","momentum":1500}"#);

    let deadline = Instant::now() + Duration::from_secs(2);
    loop {
        let has_momentum = env
            .actions
            .scroll_pixels
            .lock()
            .unwrap()
            .iter()
            .any(|(_, phase)| {
                matches!(
                    phase,
                    Some(ScrollPhase::MomentumBegin | ScrollPhase::MomentumChange)
                )
            });
        if has_momentum {
            break;
        }
        assert!(Instant::now() < deadline, "host momentum did not start");
        std::thread::sleep(Duration::from_millis(10));
    }

    client.send_text(r#"{"type":"zoom","delta":200,"phase":"begin"}"#);
    let deadline = Instant::now() + Duration::from_secs(2);
    loop {
        if env
            .actions
            .zoom_frames
            .lock()
            .unwrap()
            .iter()
            .any(|(delta, phase)| *delta == 200 && *phase == ZoomPhase::Begin)
        {
            break;
        }
        assert!(Instant::now() < deadline, "zoom frame was not processed");
        std::thread::sleep(Duration::from_millis(10));
    }
    let settled = env.actions.scroll_pixels.lock().unwrap().len();
    std::thread::sleep(Duration::from_millis(150));
    assert_eq!(env.actions.scroll_pixels.lock().unwrap().len(), settled);
}

#[test]
fn input_websocket_closes_open_scroll_phase_on_disconnect() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-phase", "Control Phone");
    let mut client = ws_authenticated(env.port, &token);
    client.send_text(r#"{"type":"scroll","pixels":-30,"phase":"drag_begin"}"#);
    client.send_text(r#"{"type":"click","button":"left"}"#);
    drop(client);
    std::thread::sleep(Duration::from_millis(250));
    let recorded = env.actions.scroll_pixels.lock().unwrap().clone();
    assert_eq!(
        recorded,
        vec![
            (ScrollDelta { x: 0, y: -30 }, Some(ScrollPhase::DragBegin)),
            (ScrollDelta { x: 0, y: 0 }, Some(ScrollPhase::DragEnd))
        ]
    );
}

#[test]
fn input_websocket_runs_momentum_on_host_with_native_phases() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-momentum", "Control Phone");
    let mut client = ws_authenticated(env.port, &token);
    client.send_text(r#"{"type":"scroll","pixels":-27,"phase":"drag_begin"}"#);
    client.send_text(r#"{"type":"scroll","pixels":-12,"phase":"drag_change"}"#);
    client.send_text(r#"{"type":"scroll","pixels":0,"phase":"drag_end","momentum":120}"#);

    let deadline = Instant::now() + Duration::from_secs(2);
    loop {
        let recorded = env.actions.scroll_pixels.lock().unwrap().clone();
        if recorded
            .last()
            .is_some_and(|(_, phase)| *phase == Some(ScrollPhase::MomentumEnd))
        {
            break;
        }
        assert!(
            Instant::now() < deadline,
            "host momentum did not finish: {recorded:?}"
        );
        std::thread::sleep(Duration::from_millis(20));
    }
    let recorded = env.actions.scroll_pixels.lock().unwrap().clone();
    assert_eq!(
        recorded[0],
        (ScrollDelta { x: 0, y: -27 }, Some(ScrollPhase::DragBegin))
    );
    assert_eq!(
        recorded[1],
        (ScrollDelta { x: 0, y: -12 }, Some(ScrollPhase::DragChange))
    );
    assert_eq!(
        recorded[2],
        (ScrollDelta { x: 0, y: 0 }, Some(ScrollPhase::DragEnd))
    );
    assert_eq!(recorded[3].1, Some(ScrollPhase::MomentumBegin));
    assert!(recorded[3].0.y < 0, "positive wheel velocity scrolls up");
    assert!(
        recorded[3..]
            .iter()
            .any(|(_, phase)| { *phase == Some(ScrollPhase::MomentumChange) })
    );
    let last = recorded.last().unwrap();
    assert_eq!(
        *last,
        (ScrollDelta { x: 0, y: 0 }, Some(ScrollPhase::MomentumEnd))
    );
    assert!(
        recorded[3..recorded.len() - 1]
            .iter()
            .all(|(pixels, _)| pixels.x != 0 || pixels.y != 0)
    );
}

#[test]
fn input_websocket_supports_two_axis_scroll_and_momentum() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-pan", "Control Phone");
    let mut client = ws_authenticated(env.port, &token);
    client.send_text(r#"{"type":"scroll","pixels":-30,"pixelsX":90,"phase":"drag_begin"}"#);
    client.send_text(
        r#"{"type":"scroll","pixels":0,"phase":"drag_end","momentum":200,"momentumX":-300}"#,
    );

    let deadline = Instant::now() + Duration::from_secs(2);
    loop {
        let recorded = env.actions.scroll_pixels.lock().unwrap().clone();
        if recorded
            .last()
            .is_some_and(|(_, phase)| *phase == Some(ScrollPhase::MomentumEnd))
        {
            break;
        }
        assert!(
            Instant::now() < deadline,
            "two-axis host momentum did not finish: {recorded:?}"
        );
        std::thread::sleep(Duration::from_millis(20));
    }
    let recorded = env.actions.scroll_pixels.lock().unwrap().clone();
    assert_eq!(
        recorded[0],
        (ScrollDelta { x: 90, y: -30 }, Some(ScrollPhase::DragBegin))
    );
    assert_eq!(
        recorded[1],
        (ScrollDelta { x: 0, y: 0 }, Some(ScrollPhase::DragEnd))
    );
    assert_eq!(recorded[2].1, Some(ScrollPhase::MomentumBegin));
    let momentum = &recorded[2..recorded.len() - 1];
    assert!(
        momentum
            .iter()
            .all(|(pixels, _)| pixels.x >= 0 && pixels.y <= 0),
        "positive vertical momentum scrolls up and negative horizontal momentum scrolls right: {momentum:?}"
    );
    let sum_x: i32 = momentum.iter().map(|(pixels, _)| pixels.x).sum();
    let sum_y: i32 = momentum.iter().map(|(pixels, _)| pixels.y).sum();
    assert!(
        sum_x > 0 && sum_y < 0,
        "positive vertical momentum scrolls up and negative horizontal momentum scrolls right: {momentum:?}"
    );
    let last = recorded.last().unwrap();
    assert_eq!(
        *last,
        (ScrollDelta { x: 0, y: 0 }, Some(ScrollPhase::MomentumEnd))
    );
}

#[test]
fn input_websocket_drag_selection_copy_releases_before_chord() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-select-copy", "Control Phone");
    let mut client = ws_authenticated(env.port, &token);
    client.send_text(r#"{"type":"drag","phase":"begin"}"#);
    client.send_text(r#"{"type":"move","dx":4,"dy":5}"#);
    client.send_text(r#"{"type":"selection","action":"copy"}"#);
    client.send_text(r#"{"type":"bogus"}"#);
    let rejected = client.next_json().expect("expected invalid_request frame");
    assert_eq!(rejected["code"], "invalid_request");

    assert_eq!(
        env.actions.left_buttons.lock().unwrap().as_slice(),
        &[true, false]
    );
    assert_eq!(
        env.actions.mouse_moves.lock().unwrap().as_slice(),
        &[(4, 5)]
    );
    assert_eq!(
        env.actions.key_chords.lock().unwrap().as_slice(),
        &[crate::core::keys::copy_chord()]
    );
    let events = env.actions.events.lock().unwrap().clone();
    let drag_end = events
        .iter()
        .position(|event| *event == "drag-end")
        .unwrap();
    let key_start = events
        .iter()
        .position(|event| *event == "key-start")
        .unwrap();
    assert!(
        drag_end < key_start,
        "copy must release the left button first: {events:?}"
    );
}

#[test]
fn input_websocket_drag_selection_cancel_and_paste_actions() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-select-actions", "Control Phone");
    let mut client = ws_authenticated(env.port, &token);
    client.send_text(r#"{"type":"drag","phase":"begin"}"#);
    client.send_text(r#"{"type":"selection","action":"cancel"}"#);
    client.send_text(r#"{"type":"selection","action":"paste"}"#);
    client.send_text(r#"{"type":"bogus"}"#);
    let rejected = client.next_json().expect("expected invalid_request frame");
    assert_eq!(rejected["code"], "invalid_request");

    assert_eq!(
        env.actions.left_buttons.lock().unwrap().as_slice(),
        &[true, false]
    );
    assert_eq!(
        env.actions.key_chords.lock().unwrap().as_slice(),
        &[crate::core::keys::paste_chord()]
    );
}

#[test]
fn input_websocket_disconnect_releases_held_drag_button() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-drag-drop", "Control Phone");
    let mut client = ws_authenticated(env.port, &token);
    client.send_text(r#"{"type":"drag","phase":"begin"}"#);
    client.send_text(r#"{"type":"move","dx":1,"dy":0}"#);
    let deadline = Instant::now() + Duration::from_secs(2);
    while env.actions.mouse_moves.lock().unwrap().is_empty() {
        assert!(Instant::now() < deadline, "drag begin was not processed");
        std::thread::sleep(Duration::from_millis(10));
    }
    drop(client);
    let deadline = Instant::now() + Duration::from_secs(2);
    while !env.actions.left_buttons.lock().unwrap().ends_with(&[false]) {
        assert!(
            Instant::now() < deadline,
            "held drag button was not released"
        );
        std::thread::sleep(Duration::from_millis(10));
    }
    assert_eq!(
        env.actions.left_buttons.lock().unwrap().as_slice(),
        &[true, false]
    );
}

#[test]
fn input_websocket_drag_end_when_not_held_is_idempotent() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-drag-end", "Control Phone");
    let mut client = ws_authenticated(env.port, &token);
    client.send_text(r#"{"type":"drag","phase":"end"}"#);
    client.send_text(r#"{"type":"selection","action":"cancel"}"#);
    client.send_text(r#"{"type":"selection","action":"paste"}"#);
    client.send_text(r#"{"type":"bogus"}"#);
    let rejected = client.next_json().expect("expected invalid_request frame");
    assert_eq!(rejected["code"], "invalid_request");
    assert!(env.actions.left_buttons.lock().unwrap().is_empty());
    assert_eq!(
        env.actions.key_chords.lock().unwrap().as_slice(),
        &[crate::core::keys::paste_chord()]
    );
}

#[test]
fn input_websocket_gesture_directions_send_platform_shortcuts_without_history() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-gesture", "Control Phone");
    let mut client = ws_authenticated(env.port, &token);
    client.send_text(r#"{"type":"gesture","direction":"up"}"#);
    client.send_text(r#"{"type":"gesture","direction":"down"}"#);
    client.send_text(r#"{"type":"gesture","direction":"left"}"#);
    client.send_text(r#"{"type":"gesture","direction":"right"}"#);
    client.send_text(r#"{"type":"bogus"}"#);
    let rejected = client.next_json().expect("expected invalid_request frame");
    assert_eq!(rejected["code"], "invalid_request");

    let directions = [
        crate::core::input::SwipeDirection::Up,
        crate::core::input::SwipeDirection::Down,
        crate::core::input::SwipeDirection::Left,
        crate::core::input::SwipeDirection::Right,
    ];
    let expected: Vec<_> = directions
        .into_iter()
        .map(crate::core::keys::gesture_chord)
        .collect();
    assert_eq!(
        env.actions.key_chords.lock().unwrap().as_slice(),
        expected.as_slice()
    );
    let history = get_messages(env.port, &token, "/api/messages").json();
    assert_eq!(history["messages"].as_array().unwrap().len(), 0);
    assert_eq!(env.actions.calls.load(Ordering::SeqCst), 0);
}

#[test]
fn input_websocket_scroll_stop_cancels_host_momentum() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-stop", "Control Phone");
    let mut client = ws_authenticated(env.port, &token);
    client.send_text(r#"{"type":"scroll","pixels":-27,"phase":"drag_begin"}"#);
    client.send_text(r#"{"type":"scroll","pixels":0,"phase":"drag_end","momentum":3000}"#);
    std::thread::sleep(Duration::from_millis(70));
    client.send_text(r#"{"type":"scroll_stop"}"#);
    client.send_text(r#"{"type":"bogus"}"#);
    let rejected = client.next_json().expect("expected invalid_request frame");
    assert_eq!(rejected["code"], "invalid_request");
    let recorded = env.actions.scroll_pixels.lock().unwrap().clone();
    assert!(
        recorded
            .iter()
            .any(|(_, phase)| *phase == Some(ScrollPhase::MomentumEnd)),
        "cancelling momentum must end its scroll phase: {recorded:?}"
    );
    let count = recorded.len();
    std::thread::sleep(Duration::from_millis(180));
    assert_eq!(
        env.actions.scroll_pixels.lock().unwrap().len(),
        count,
        "no momentum frames may be emitted after scroll_stop"
    );
}

#[test]
fn input_websocket_survives_idle_valid_revalidation() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-idle-ok", "Control Phone");
    let mut client = ws_authenticated(env.port, &token);
    std::thread::sleep(Duration::from_millis(1250));
    client.send_text(r#"{"type":"move","dx":3,"dy":-4}"#);
    client.send_text(r#"{"type":"click","button":"left"}"#);
    client.send_text(r#"{"type":"bogus"}"#);
    let rejected = client.next_json().expect("expected invalid_request frame");
    assert_eq!(rejected["type"], "error");
    assert_eq!(rejected["code"], "invalid_request");
    assert_eq!(
        env.actions.mouse_moves.lock().unwrap().as_slice(),
        &[(3, -4)]
    );
    assert_eq!(
        env.actions.clicks.lock().unwrap().as_slice(),
        &[MouseButton::Left]
    );
}

#[test]
fn input_websocket_closes_idle_revoked_socket() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-idle", "Control Phone");
    let mut client = ws_authenticated(env.port, &token);
    env.backend.remove_device("device-input-idle");
    std::thread::sleep(Duration::from_millis(1600));
    let error = client
        .next_json()
        .expect("expected idle unauthorized frame");
    assert_eq!(error["type"], "error");
    assert_eq!(error["code"], "unauthorized");
    assert!(client.next_json().is_none());
}

#[test]
fn input_websocket_stops_when_device_is_revoked() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-3", "Control Phone");
    let mut client = ws_authenticated(env.port, &token);

    env.backend.remove_device("device-input-3");
    client.send_text(r#"{"type":"scroll","steps":1}"#);
    let error = client.next_json().expect("expected unauthorized frame");
    assert_eq!(error["type"], "error");
    assert_eq!(error["code"], "unauthorized");
    assert!(client.next_json().is_none());
    assert!(env.actions.scrolls.lock().unwrap().is_empty());
}

#[test]
fn input_websocket_retries_release_after_failed_drag_end() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-drag-retry", "Control Phone");
    let mut client = ws_authenticated(env.port, &token);

    client.send_text(r#"{"type":"drag","phase":"begin"}"#);
    env.actions.set_drag_end_failure(true);
    client.send_text(r#"{"type":"drag","phase":"end"}"#);
    let error = client.next_json().expect("expected failed release frame");
    assert_eq!(error["code"], "mouse_failed");

    env.actions.set_drag_end_failure(false);
    client.send_text(r#"{"type":"drag","phase":"end"}"#);
    let cleared = client
        .next_json()
        .expect("expected ok after retried release");
    assert_eq!(cleared["type"], "ok");
    assert_eq!(
        env.actions
            .events
            .lock()
            .unwrap()
            .iter()
            .filter(|event| **event == "drag-end")
            .count(),
        2
    );

    client.send_text(r#"{"type":"drag","phase":"end"}"#);
    client.send_text(r#"{"type":"bogus"}"#);
    let rejected = client.next_json().expect("expected invalid_request frame");
    assert_eq!(rejected["code"], "invalid_request");
    assert_eq!(
        env.actions.left_buttons.lock().unwrap().as_slice(),
        &[true, false, false]
    );
}

#[test]
fn input_websocket_close_sends_tls_close_notify() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-close", "Control Phone");
    let mut client = ws_authenticated(env.port, &token);

    client.send_text(r#"{"type":"auth","token":"again"}"#);
    let error = client.next_json().expect("expected error frame");
    assert_eq!(error["type"], "error");
    assert_eq!(error["code"], "invalid_request");
    assert!(
        client.next_json().is_none(),
        "server must send WebSocket close"
    );

    let mut byte = [0u8; 1];
    let read = client.stream.read(&mut byte);
    assert!(
        matches!(read, Ok(0)),
        "expected clean TLS close_notify EOF, got {read:?}"
    );
}

#[test]
fn input_websocket_ping_echoes_without_actions_or_history() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-input-ping", "Ping Phone");
    let mut client = ws_authenticated(env.port, &token);

    client.send_text(r#"{"type":"ping","id":7}"#);
    let pong = client.next_json().expect("expected pong frame");
    assert_eq!(pong, json!({"type": "pong", "id": 7}));

    client.send_text(r#"{"type":"ping","id":1000001}"#);
    let error = client.next_json().expect("expected invalid_request frame");
    assert_eq!(error["type"], "error");
    assert_eq!(error["code"], "invalid_request");
    assert!(client.next_json().is_none());

    assert_eq!(env.actions.calls.load(Ordering::SeqCst), 0);
    assert!(env.actions.mouse_moves.lock().unwrap().is_empty());
    assert!(env.actions.scrolls.lock().unwrap().is_empty());
    assert!(env.actions.key_chords.lock().unwrap().is_empty());
    let history = get_messages(env.port, &token, "/api/messages?limit=30");
    assert_eq!(history.json()["messages"].as_array().unwrap().len(), 0);
}
