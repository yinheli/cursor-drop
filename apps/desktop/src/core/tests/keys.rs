use super::*;

#[test]
fn key_chord_waits_for_in_flight_paste_to_finish() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-serial-1", "Serial Phone");
    env.actions.set_delay_ms(120);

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
        if env.actions.events.lock().unwrap().contains(&"paste-start") {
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

    let events = env.actions.events.lock().unwrap().clone();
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

    let ok_punct = post_key(
        env.port,
        &token,
        json!({"key": "left_bracket", "modifiers": ["shift"]}),
    );
    assert_eq!(ok_punct.status, 200);

    let ok_win = post_key(env.port, &token, json!({"key": "r", "modifiers": ["win"]}));
    assert_eq!(ok_win.status, 200);

    assert_eq!(
        env.actions.key_chords.lock().unwrap().as_slice(),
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
            },
            KeyChord {
                key: KeyId::LeftBracket,
                modifiers: Modifiers {
                    shift: true,
                    ..Modifiers::default()
                }
            },
            KeyChord {
                key: KeyId::Letter(b'r'),
                modifiers: Modifiers {
                    meta: true,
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
        json!({"key": "enter", "modifiers": ["meta"]}),
        json!({"key": "enter", "modifiers": ["win", "win"]}),
        json!({"key": "enter", "modifiers": ["primary", "control", "alt", "shift", "win", "alt"]}),
        json!({"key": "enter", "modifiers": ["primary", "control", "alt", "shift", "shift"]}),
    ] {
        let response = post_key(env.port, &token, payload);
        assert_eq!(response.status, 400);
        assert_eq!(response.json()["error"]["code"], "invalid_request");
    }
    assert_eq!(env.actions.key_chords.lock().unwrap().len(), 5);

    env.actions
        .set_key_failure(Some(ActionFailure::new(ActionError::KeyFailed)));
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

    let chords_before = env.actions.key_chords.lock().unwrap().len();
    env.actions.set_panic_on_key(true);
    let panicked = post_key(env.port, &token, json!({"key": "enter"}));
    assert_eq!(panicked.status, 500);
    assert_eq!(panicked.json()["error"]["code"], "internal");
    env.actions.set_panic_on_key(false);
    let recovered = post_key(env.port, &token, json!({"key": "enter"}));
    assert_eq!(recovered.status, 200);
    assert_eq!(recovered.json()["ok"], true);
    assert_eq!(
        env.actions.key_chords.lock().unwrap().len(),
        chords_before + 2
    );

    let history = get_messages(env.port, &token, "/api/messages").json();
    assert_eq!(history["messages"].as_array().unwrap().len(), 0);
    assert_eq!(env.actions.calls.load(Ordering::SeqCst), 0);
}
