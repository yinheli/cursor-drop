use super::*;

fn key_action(id: &str) -> Value {
    json!({
        "id": id,
        "kind": "key",
        "key": "enter",
        "modifiers": ["primary"]
    })
}

fn template_action(id: &str) -> Value {
    json!({
        "id": id,
        "kind": "template",
        "label": {"zh": "继续", "en": "Continue"},
        "content": {"zh": "继续", "en": "Continue"}
    })
}

fn profile(id: &str, name: &str, active: bool, actions: Vec<Value>) -> Value {
    json!({
        "id": id,
        "name": name,
        "active": active,
        "actions": actions
    })
}

fn valid_payload() -> Value {
    json!({
        "profiles": [
            profile("p-one", "默认", true, vec![key_action("a-1"), template_action("a-2")]),
            profile("p-two", "Coding", false, vec![key_action("a-3")])
        ]
    })
}

#[test]
fn quick_actions_api_persists_profiles_and_last_write_wins() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());

    let unauth_get = request(env.port, "GET", "/api/quick-actions", &[], None);
    assert_eq!(unauth_get.status, 401);
    assert_eq!(unauth_get.json()["error"]["code"], "unauthorized");
    let unauth_put = request(
        env.port,
        "PUT",
        "/api/quick-actions",
        &[("Content-Type", "application/json")],
        Some(&valid_payload().to_string()),
    );
    assert_eq!(unauth_put.status, 401);

    let token = pair_and_approve(&env, "device-quick-1", "Quick Phone");
    let bearer = bearer_header(&token);
    let auth = [("Authorization", bearer.as_str())];
    let put_auth = [
        ("Authorization", bearer.as_str()),
        ("Content-Type", "application/json"),
    ];

    let empty = request(env.port, "GET", "/api/quick-actions", &auth, None);
    assert_eq!(empty.status, 200);
    assert_eq!(empty.header("cache-control"), Some("no-store"));
    assert_eq!(empty.json(), json!({"profiles": []}));

    let payload = valid_payload();
    let saved = request(
        env.port,
        "PUT",
        "/api/quick-actions",
        &put_auth,
        Some(&payload.to_string()),
    );
    assert_eq!(saved.status, 200, "{}", saved.body_string());
    assert_eq!(saved.json(), payload);
    assert_eq!(read_config(&temp.0)["quickActions"], payload);

    let loaded = request(env.port, "GET", "/api/quick-actions", &auth, None);
    assert_eq!(loaded.status, 200);
    assert_eq!(loaded.json(), payload);

    let replacement = json!({
        "profiles": [
            profile("p-two", "Coding", true, vec![template_action("only")])
        ]
    });
    let overwritten = request(
        env.port,
        "PUT",
        "/api/quick-actions",
        &put_auth,
        Some(&replacement.to_string()),
    );
    assert_eq!(overwritten.status, 200);
    assert_eq!(overwritten.json(), replacement);
    assert_eq!(read_config(&temp.0)["quickActions"], replacement);

    drop(env);
    let restarted_port = free_port();
    set_config_port(&temp.0, restarted_port);
    let env2 = TestEnv::existing(&temp.0);
    let token2 = pair_and_approve(&env2, "device-quick-2", "Quick Phone 2");
    let bearer2 = bearer_header(&token2);
    let restarted = request(
        env2.port,
        "GET",
        "/api/quick-actions",
        &[("Authorization", bearer2.as_str())],
        None,
    );
    assert_eq!(restarted.status, 200);
    assert_eq!(restarted.json(), replacement);
}

#[test]
fn quick_actions_api_rejects_invalid_payloads_without_overwriting() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-quick-3", "Quick Phone");
    let bearer = bearer_header(&token);
    let auth = [
        ("Authorization", bearer.as_str()),
        ("Content-Type", "application/json"),
    ];

    let initial = valid_payload();
    let saved = request(
        env.port,
        "PUT",
        "/api/quick-actions",
        &auth,
        Some(&initial.to_string()),
    );
    assert_eq!(saved.status, 200);

    let mut too_many_profiles = Vec::new();
    for index in 0..=20 {
        too_many_profiles.push(profile(&format!("p-{index}"), "Group", index == 0, vec![]));
    }
    let mut too_many_actions = Vec::new();
    for index in 0..=100 {
        too_many_actions.push(key_action(&format!("a-{index}")));
    }

    let invalid_payloads = vec![
        json!({}),
        json!({"profiles": []}),
        json!({"profiles": [], "extra": true}),
        json!({"profiles": [
            profile("p-one", "One", false, vec![]),
            profile("p-two", "Two", false, vec![])
        ]}),
        json!({"profiles": [
            profile("p-one", "One", true, vec![]),
            profile("p-two", "Two", true, vec![])
        ]}),
        json!({"profiles": [
            profile("p-one", "One", true, vec![]),
            profile("p-one", "Duplicate", false, vec![])
        ]}),
        json!({"profiles": [profile("bad id", "One", true, vec![])]}),
        json!({"profiles": [profile("p-one", "   ", true, vec![])]}),
        json!({"profiles": [profile("p-one", &"字".repeat(41), true, vec![])]}),
        json!({"profiles": [profile("p-one", "One", true, too_many_actions)]}),
        json!({"profiles": [{"id": "p-one", "name": "One", "active": true, "actions": [], "extra": 1}]}),
        json!({"profiles": [{"id": "p-one", "name": "One", "active": true}]}),
        json!({"profiles": [{"id": "p-one", "name": "One", "active": "yes", "actions": []}]}),
        json!({"profiles": [profile("p-one", "One", true, vec![
            json!({"id": "a-1", "kind": "key", "key": "nope", "modifiers": []})
        ])]}),
        json!({"profiles": [profile("p-one", "One", true, vec![
            json!({"id": "a-1", "kind": "key", "key": "enter", "modifiers": ["shift", "shift"]})
        ])]}),
        json!({"profiles": [profile("p-one", "One", true, vec![
            json!({"id": "a-1", "kind": "key", "key": "enter", "modifiers": ["meta"]})
        ])]}),
        json!({"profiles": [profile("p-one", "One", true, vec![
            json!({"id": "a-1", "kind": "key", "key": "enter", "modifiers": ["win", "win"]})
        ])]}),
        json!({"profiles": [profile("p-one", "One", true, vec![
            json!({"id": "a-1", "kind": "template", "label": "x", "content": ""})
        ])]}),
        json!({"profiles": [profile("p-one", "One", true, vec![
            json!({"id": "a-1", "kind": "template", "label": {"zh": "继续"}, "content": "ok"})
        ])]}),
        json!({"profiles": [profile("p-one", "One", true, vec![
            json!({"id": "a-1", "kind": "key", "key": "enter", "modifiers": [], "extra": true})
        ])]}),
        json!({"profiles": [profile("p-one", "One", true, vec![
            key_action("dup"), key_action("dup")
        ])]}),
        json!({"profiles": too_many_profiles}),
    ];

    for payload in invalid_payloads {
        let response = request(
            env.port,
            "PUT",
            "/api/quick-actions",
            &auth,
            Some(&payload.to_string()),
        );
        assert_eq!(response.status, 400, "{payload}");
        assert_eq!(
            response.json()["error"]["code"],
            "invalid_request",
            "{payload}"
        );
    }

    let loaded = request(
        env.port,
        "GET",
        "/api/quick-actions",
        &[("Authorization", bearer.as_str())],
        None,
    );
    assert_eq!(loaded.json(), initial);
    assert_eq!(read_config(&temp.0)["quickActions"], initial);
}

#[test]
fn quick_actions_api_accepts_documented_boundaries_and_reports_write_failure() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-quick-4", "Quick Phone");
    let bearer = bearer_header(&token);
    let auth = [
        ("Authorization", bearer.as_str()),
        ("Content-Type", "application/json"),
    ];

    let mut profiles = Vec::new();
    for profile_index in 0..20 {
        let mut actions = Vec::new();
        if profile_index == 0 {
            actions.push(json!({
                "id": "boundary-template",
                "kind": "template",
                "label": "字".repeat(24),
                "content": "文".repeat(2000)
            }));
        }
        while actions.len() < 100 {
            actions.push(key_action(&format!("a-{}", actions.len())));
        }
        profiles.push(profile(
            &format!("p-{profile_index}"),
            &"名".repeat(40),
            profile_index == 0,
            actions,
        ));
    }
    let boundary = json!({"profiles": profiles});
    let saved = request(
        env.port,
        "PUT",
        "/api/quick-actions",
        &auth,
        Some(&boundary.to_string()),
    );
    assert_eq!(saved.status, 200, "{}", saved.body_string());
    assert_eq!(saved.json(), boundary);

    let config_path = temp.0.join("config.json");
    fs::remove_file(&config_path).unwrap();
    fs::create_dir(&config_path).unwrap();

    let replacement = json!({
        "profiles": [profile("p-next", "Next", true, vec![key_action("a-1")])]
    });
    let failed = request(
        env.port,
        "PUT",
        "/api/quick-actions",
        &auth,
        Some(&replacement.to_string()),
    );
    assert_eq!(failed.status, 500);
    assert_eq!(failed.json()["error"]["code"], "internal");

    let loaded = request(
        env.port,
        "GET",
        "/api/quick-actions",
        &[("Authorization", bearer.as_str())],
        None,
    );
    assert_eq!(loaded.status, 200);
    assert_eq!(loaded.json(), boundary);
}

#[test]
fn quick_actions_api_rejects_oversized_body_with_payload_too_large() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-quick-5", "Quick Phone");
    let bearer = bearer_header(&token);
    let auth = [
        ("Authorization", bearer.as_str()),
        ("Content-Type", "application/json"),
    ];
    let huge = format!(
        r#"{{"profiles":[{{"id":"p","name":"P","active":true,"actions":[{{"id":"a","kind":"template","label":"x","content":"{}"}}]}}]}}"#,
        "a".repeat(2_100_000)
    );
    let response = request(env.port, "PUT", "/api/quick-actions", &auth, Some(&huge));
    assert_eq!(response.status, 413);
    assert_eq!(response.json()["error"]["code"], "payload_too_large");
    let loaded = request(
        env.port,
        "GET",
        "/api/quick-actions",
        &[("Authorization", bearer.as_str())],
        None,
    );
    assert_eq!(loaded.json(), json!({"profiles": []}));
}
