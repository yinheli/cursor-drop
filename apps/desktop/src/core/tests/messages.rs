use super::*;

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

    let recorded = env.actions.texts.lock().unwrap().clone();
    assert!(recorded.iter().any(|text| text == "line1\nline2"));
    assert_eq!(env.actions.calls.load(Ordering::SeqCst), 2);
}

#[test]
fn message_idempotency_and_concurrency() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-idem-1", "Idem Phone");
    env.actions.set_delay_ms(60);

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
    assert_eq!(env.actions.calls.load(Ordering::SeqCst), 1);

    let retry = post_message(port, &token, payload.clone());
    assert_eq!(retry.status, 200);
    assert_eq!(retry.json()["message"]["id"], first_id);
    assert_eq!(env.actions.calls.load(Ordering::SeqCst), 1);

    let token_two = pair_and_approve(&env, "device-idem-2", "Other Phone");
    env.actions.set_delay_ms(0);
    let other = post_message(port, &token_two, payload);
    assert_eq!(other.status, 200);
    assert_ne!(other.json()["message"]["id"], first_id);
    assert_eq!(env.actions.calls.load(Ordering::SeqCst), 2);
}

#[test]
fn paste_failure_is_reported_and_not_retried() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-fail-1", "Fail Phone");
    env.actions
        .set_failure(Some(ActionFailure::new(ActionError::SecureInput)));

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
    assert_eq!(env.actions.calls.load(Ordering::SeqCst), 1);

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
    assert_eq!(env.actions.calls.load(Ordering::SeqCst), 1);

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
        env.actions.suffixes.lock().unwrap().as_slice(),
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
        env.actions.suffixes.lock().unwrap().as_slice(),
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
    assert_eq!(env.actions.calls.load(Ordering::SeqCst), 4);

    env.actions
        .set_failure(Some(ActionFailure::new(ActionError::EnterFailed)));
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
        env.actions.suffixes.lock().unwrap().last().copied(),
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

    let calls_before = env.actions.calls.load(Ordering::SeqCst);
    let bad_suffix_type = post_message(
        env.port,
        &token,
        json!({"clientId": "c-prec-4", "text": "x", "suffix": 5, "autoEnter": true}),
    );
    assert_eq!(bad_suffix_type.status, 400);
    assert_eq!(bad_suffix_type.json()["error"]["code"], "invalid_request");
    assert_eq!(env.actions.calls.load(Ordering::SeqCst), calls_before);

    assert_eq!(
        env.actions.suffixes.lock().unwrap().as_slice(),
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
    let calls_after_first = env.actions.calls.load(Ordering::SeqCst);
    let suffixes_after_first = env.actions.suffixes.lock().unwrap().len();

    let replay = post_message(
        env.port,
        &token,
        json!({"clientId": "c-replay-suffix", "text": "replay me", "suffix": "enter"}),
    );
    assert_eq!(replay.status, 200);
    assert_eq!(replay.json()["ok"], true);
    assert_eq!(replay.json()["message"]["id"].as_str().unwrap(), record_id);
    assert_eq!(env.actions.calls.load(Ordering::SeqCst), calls_after_first);
    assert_eq!(
        env.actions.suffixes.lock().unwrap().len(),
        suffixes_after_first
    );
    assert_eq!(
        env.actions.suffixes.lock().unwrap().last().copied(),
        Some(PasteSuffix::Enter)
    );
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
    use crate::core::history::MessageRecord;

    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-clean-1", "Cleanup Phone");
    let now = crate::core::config::now_epoch_ms();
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
    use crate::core::history::MessageRecord;

    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-many-1", "Many Phone");
    let now = crate::core::config::now_epoch_ms();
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
fn frontmost_failure_code_is_reported() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-front", "Front Phone");
    env.actions
        .set_failure(Some(ActionFailure::new(ActionError::TargetNotFocused)));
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
