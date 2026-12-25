use super::*;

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

    let downgrade_origin = format!("http://127.0.0.1:{}", env.port);
    let downgrade = request(
        env.port,
        "GET",
        "/api/session",
        &[
            ("Authorization", &bearer_header(&token)),
            ("Origin", downgrade_origin.as_str()),
        ],
        None,
    );
    assert_eq!(downgrade.status, 403);
    assert_eq!(downgrade.json()["error"]["code"], "forbidden_origin");

    let matching_origin = format!("https://127.0.0.1:{}", env.port);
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
    env.actions
        .set_failure(Some(ActionFailure::new(ActionError::ClipboardWrite)));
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
    assert_eq!(read_config(&temp.0)["port"], snapshot.port);

    assert_eq!(env.backend.set_port(occupied_port), Err(PortError::InUse));
    let snapshot = env.backend.snapshot();
    assert!(snapshot.service_running);
    assert_eq!(
        snapshot.service_error,
        Some(ServiceError::PortInUse(occupied_port))
    );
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
    assert_eq!(
        env.backend.snapshot().update,
        crate::core::UpdatePhase::Idle
    );
    let wake_before = env.wake_count();
    env.backend.dismiss_update("v0.2.0");
    assert_eq!(
        env.backend.snapshot().update,
        crate::core::UpdatePhase::Skipped {
            version: "0.2.0".to_string()
        }
    );
    assert_eq!(read_config(&temp.0)["skippedUpdateVersion"], "0.2.0");
    assert!(env.wake_count() > wake_before);
    env.backend.clear_update_error();
    assert!(matches!(
        env.backend.snapshot().update,
        crate::core::UpdatePhase::Skipped { .. }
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
fn backend_is_send_and_sync() {
    fn assert_send_sync<T: Send + Sync>() {}
    assert_send_sync::<Backend>();
}
