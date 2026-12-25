use super::*;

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
        crate::core::Notice::PendingRequest(view) => assert_eq!(view.id, request_id),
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
            "platform": crate::core::platform_name()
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
        let mut state = crate::core::lock_state(&env.backend.inner);
        state.device_idle_timeout_ms = 100;
        let device = &mut state.config.devices[0];
        device.last_seen_ms = crate::core::config::now_epoch_ms().saturating_sub(1_000);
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
        let mut state = crate::core::lock_state(&env.backend.inner);
        state.device_idle_timeout_ms = 100;
        let session = state.ephemeral.values_mut().next().unwrap();
        session.last_seen_ms = crate::core::config::now_epoch_ms().saturating_sub(1_000);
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
    let old = crate::core::config::now_epoch_ms()
        .saturating_sub(crate::core::DEVICE_IDLE_TIMEOUT_MS + 60_000);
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
    assert_eq!(status["platform"], crate::core::platform_name());
    let token = status["deviceToken"].as_str().unwrap();
    let session_body = session(env.port, token).json();
    assert_eq!(session_body["authorized"], true);
    assert_eq!(session_body["platform"], crate::core::platform_name());
    assert!(matches!(
        session_body["platform"].as_str(),
        Some("macos" | "windows" | "other")
    ));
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
    assert_eq!(env.actions.calls.load(Ordering::SeqCst), 0);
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
