use super::*;

use std::time::{Duration, Instant};

use serde_json::{Value, json};

use crate::core::action::{ActionError, ActionFailure};
use crate::core::agents::{AgentFocusError, AgentStatus};

fn open_sse(env: &TestEnv, token: &str) -> SseClient {
    let authorization = bearer_header(token);
    SseClient::open(
        env.port,
        "/api/events?lang=zh",
        &[("Authorization", authorization.as_str())],
    )
}

fn post_action(port: u16, token: &str, payload: Value) -> HttpResponse {
    let authorization = bearer_header(token);
    request(
        port,
        "POST",
        "/api/agents/action",
        &[("Authorization", authorization.as_str())],
        Some(&payload.to_string()),
    )
}

fn action_payload(action: &str, provider: &str, id: &str) -> Value {
    json!({"provider": provider, "id": id, "action": action})
}

fn agent_view() -> Vec<crate::core::agents::RawAgent> {
    let mut working = sample_raw_agent("t27", "cursor-drop", AgentStatus::Working, true);
    working.since = Some(1_766_280_000_000);
    working.zoomed = true;
    let mut blocked = sample_raw_agent("t9", "payment", AgentStatus::Blocked, false);
    blocked.ssh = "vsdev".to_string();
    vec![working, blocked]
}

#[test]
fn agents_stream_snapshots_updates_and_disappears_when_unavailable() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    env.agent_provider.set_available(true);
    env.agent_provider.set_agents(agent_view());
    let token = pair_and_approve(&env, "device-agents-stream", "Agents Phone");

    let mut stream = open_sse(&env, &token);
    let (event, _) = stream
        .next_event(Duration::from_secs(2))
        .expect("initial target snapshot");
    assert_eq!(event, "target");
    let (event, data) = stream
        .next_event(Duration::from_secs(3))
        .expect("initial agents snapshot");
    assert_eq!(event, "agents");
    assert!(!data.contains(&token), "token must never appear in events");
    let snapshot: Value = serde_json::from_str(&data).unwrap();
    assert_eq!(
        snapshot["providers"],
        json!([{ "id": "herdr", "name": "Herdr", "active": true }])
    );
    let agents = snapshot["agents"].as_array().unwrap();
    assert_eq!(agents.len(), 2);
    assert_eq!(agents[0]["provider"], "herdr");
    assert_eq!(agents[0]["id"], "t27");
    assert_eq!(agents[0]["space"], "cursor-drop");
    assert_eq!(agents[0]["tab"], "1");
    assert_eq!(agents[0]["title"], "Agents");
    assert_eq!(agents[0]["app"], "pi");
    assert_eq!(agents[0]["machine"], "");
    assert_eq!(agents[0]["status"], "working");
    assert_eq!(agents[0]["focused"], true);
    assert_eq!(agents[0]["zoomed"], true);
    assert_eq!(agents[0]["since"].as_u64(), Some(1_766_280_000_000));
    assert_eq!(agents[1]["id"], "t9");
    assert_eq!(agents[1]["status"], "blocked");
    assert_eq!(agents[1]["machine"], "");
    assert_eq!(agents[1]["ssh"], "vsdev");
    assert_eq!(agents[1]["zoomed"], false);
    assert!(agents[1]["since"].is_null());

    let mut working = sample_raw_agent("t27", "cursor-drop", AgentStatus::Working, false);
    working.since = Some(1_766_280_000_000);
    env.agent_provider.set_agents(vec![
        working,
        sample_raw_agent("t9", "payment", AgentStatus::Blocked, true),
    ]);
    env.backend.refresh_agents_for_test();
    let (event, data) = stream
        .next_event(Duration::from_secs(3))
        .expect("updated agents snapshot");
    assert_eq!(event, "agents");
    let updated: Value = serde_json::from_str(&data).unwrap();
    assert_eq!(updated["agents"][0]["focused"], false);
    assert_eq!(updated["agents"][1]["focused"], true);
    assert_eq!(updated["agents"][0]["zoomed"], false);
    assert_eq!(
        updated["agents"][0]["since"].as_u64(),
        Some(1_766_280_000_000)
    );

    env.agent_provider.set_agents(Vec::new());
    env.backend.refresh_agents_for_test();
    let (event, data) = stream
        .next_event(Duration::from_secs(3))
        .expect("empty agents snapshot");
    assert_eq!(event, "agents");
    let empty: Value = serde_json::from_str(&data).unwrap();
    assert_eq!(
        empty,
        json!({
            "providers": [{ "id": "herdr", "name": "Herdr", "active": true }],
            "agents": []
        })
    );

    env.agent_provider.set_available(false);
    env.backend.refresh_agents_for_test();
    let (event, data) = stream
        .next_event(Duration::from_secs(3))
        .expect("providers cleared");
    assert_eq!(event, "agents");
    let hidden: Value = serde_json::from_str(&data).unwrap();
    assert_eq!(hidden, json!({ "providers": [], "agents": [] }));

    drop(stream);
}

#[test]
fn agents_stream_reports_provider_active_state() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    env.agent_provider.set_available(true);
    env.agent_provider.set_agents(agent_view());
    let token = pair_and_approve(&env, "device-agents-active", "Agents Phone");

    let mut stream = open_sse(&env, &token);
    let _ = stream
        .next_event(Duration::from_secs(2))
        .expect("initial target snapshot");
    let (event, data) = stream
        .next_event(Duration::from_secs(3))
        .expect("initial agents snapshot");
    assert_eq!(event, "agents");
    let first: Value = serde_json::from_str(&data).unwrap();
    assert_eq!(first["providers"][0]["active"], true);

    env.agent_provider.set_active(false);
    env.backend.refresh_agents_for_test();
    let (event, data) = stream
        .next_event(Duration::from_secs(3))
        .expect("inactive provider snapshot");
    assert_eq!(event, "agents");
    let inactive: Value = serde_json::from_str(&data).unwrap();
    assert_eq!(inactive["providers"][0]["active"], false);
    assert_eq!(inactive["agents"].as_array().unwrap().len(), 2);
    drop(stream);
}

#[test]
fn agent_action_endpoint_validates_and_dispatches_actions() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    env.agent_provider.set_available(true);
    env.agent_provider.set_agents(agent_view());
    let token = pair_and_approve(&env, "device-agents-focus", "Agents Phone");
    let focus = action_payload("focus", "herdr", "t27");

    let missing = request(
        env.port,
        "POST",
        "/api/agents/action",
        &[("Content-Type", "application/json")],
        Some(&focus.to_string()),
    );
    assert_eq!(missing.status, 401);
    assert_eq!(missing.json()["error"]["code"], "unauthorized");

    let bad_token = post_action(env.port, "bad", focus.clone());
    assert_eq!(bad_token.status, 401);

    let authorization = bearer_header(&token);
    let bad_origin = request(
        env.port,
        "POST",
        "/api/agents/action",
        &[
            ("Authorization", authorization.as_str()),
            ("Origin", "http://evil.example"),
        ],
        Some(&focus.to_string()),
    );
    assert_eq!(bad_origin.status, 403);
    assert_eq!(bad_origin.json()["error"]["code"], "forbidden_origin");

    for payload in [
        json!({"provider": "herdr", "id": "t27"}),
        json!({"provider": "herdr", "action": "focus"}),
        json!({"id": "t27", "action": "focus"}),
        json!({"provider": "herdr", "id": "t27", "action": "approve"}),
        json!({"provider": "Herdr", "id": "t27", "action": "focus"}),
        json!({"provider": "herdr", "id": "", "action": "focus"}),
        json!({"provider": "herdr", "id": "bad\nid", "action": "focus"}),
        json!({"provider": "herdr", "id": "t27", "action": "focus", "extra": true}),
        json!({"provider": 1, "id": "t27", "action": "focus"}),
    ] {
        let response = post_action(env.port, &token, payload.clone());
        assert_eq!(response.status, 400, "payload {payload} should be rejected");
        assert_eq!(response.json()["error"]["code"], "invalid_request");
    }
    let long_id = "x".repeat(300);
    assert_eq!(
        post_action(env.port, &token, action_payload("focus", "herdr", &long_id)).status,
        400
    );

    let ok = post_action(env.port, &token, focus);
    assert_eq!(ok.status, 200);
    assert_eq!(ok.json()["ok"], true);
    assert_eq!(env.agent_provider.focus_calls(), vec!["t27"]);
    assert!(env.agent_provider.zoom_calls().is_empty());

    let zoom = post_action(
        env.port,
        &token,
        action_payload("toggle_zoom", "herdr", "t27"),
    );
    assert_eq!(zoom.status, 200);
    assert_eq!(zoom.json()["ok"], true);
    assert_eq!(env.agent_provider.zoom_calls(), vec!["t27"]);
    assert_eq!(env.agent_provider.focus_calls(), vec!["t27"]);

    assert_eq!(env.actions.calls.load(Ordering::SeqCst), 0);
    let messages = get_messages(env.port, &token, "/api/messages?limit=30");
    assert_eq!(messages.json()["messages"], json!([]));

    let unknown_provider = post_action(env.port, &token, action_payload("focus", "moka", "t27"));
    assert_eq!(unknown_provider.status, 200);
    assert_eq!(unknown_provider.json()["ok"], false);
    assert_eq!(unknown_provider.json()["code"], "agent_not_found");
    assert_eq!(
        unknown_provider.json()["error"],
        "Agent is no longer available"
    );

    env.agent_provider
        .set_focus_error(Some(AgentFocusError::NotFound));
    let not_found = post_action(env.port, &token, action_payload("focus", "herdr", "gone"));
    assert_eq!(not_found.status, 200);
    assert_eq!(not_found.json()["ok"], false);
    assert_eq!(not_found.json()["code"], "agent_not_found");

    env.agent_provider
        .set_focus_error(Some(AgentFocusError::Failed("boom".to_string())));
    let failed = post_action(env.port, &token, action_payload("focus", "herdr", "t27"));
    assert_eq!(failed.status, 200);
    assert_eq!(failed.json()["ok"], false);
    assert_eq!(failed.json()["code"], "focus_failed");
    assert_eq!(failed.json()["errorDetail"], "boom");
    env.agent_provider.set_focus_error(None);

    env.agent_provider
        .set_zoom_error(Some(AgentFocusError::CannotZoom));
    let cannot = post_action(
        env.port,
        &token,
        action_payload("toggle_zoom", "herdr", "t27"),
    );
    assert_eq!(cannot.status, 200);
    assert_eq!(cannot.json()["ok"], false);
    assert_eq!(cannot.json()["code"], "cannot_zoom");
    assert_eq!(
        cannot.json()["error"],
        "This agent's pane cannot be maximized"
    );

    env.agent_provider
        .set_zoom_error(Some(AgentFocusError::ZoomFailed("pane boom".to_string())));
    let zoom_failed = post_action(
        env.port,
        &token,
        action_payload("toggle_zoom", "herdr", "t27"),
    );
    assert_eq!(zoom_failed.status, 200);
    assert_eq!(zoom_failed.json()["ok"], false);
    assert_eq!(zoom_failed.json()["code"], "zoom_failed");
    assert_eq!(zoom_failed.json()["errorDetail"], "pane boom");
    env.agent_provider.set_zoom_error(None);

    env.actions
        .set_preflight_failure(Some(ActionFailure::new(ActionError::SecureInput)));
    let before = env.agent_provider.focus_calls().len();
    let before_zoom = env.agent_provider.zoom_calls().len();
    let blocked = post_action(env.port, &token, action_payload("focus", "herdr", "t27"));
    assert_eq!(blocked.status, 200);
    assert_eq!(blocked.json()["ok"], false);
    assert_eq!(blocked.json()["code"], "secure_input");
    assert_eq!(env.agent_provider.focus_calls().len(), before);
    env.actions
        .set_preflight_failure(Some(ActionFailure::new(ActionError::TargetNotFocused)));
    let blocked_zoom = post_action(
        env.port,
        &token,
        action_payload("toggle_zoom", "herdr", "t27"),
    );
    assert_eq!(blocked_zoom.status, 200);
    assert_eq!(blocked_zoom.json()["ok"], false);
    assert_eq!(blocked_zoom.json()["code"], "target_not_focused");
    assert_eq!(env.agent_provider.zoom_calls().len(), before_zoom);
}

#[test]
fn agent_action_waits_for_in_flight_paste() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    env.agent_provider.set_available(true);
    env.agent_provider.set_agents(agent_view());
    let token = pair_and_approve(&env, "device-agents-serial", "Agents Phone");
    env.actions.set_delay_ms(120);

    let port = env.port;
    let thread_token = token.clone();
    let message_thread = std::thread::spawn(move || {
        post_message(
            port,
            &thread_token,
            json!({"clientId": "c-focus-serial", "text": "slow paste"}),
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

    let action_thread = {
        let token = token.clone();
        let port = env.port;
        std::thread::spawn(move || {
            post_action(port, &token, action_payload("focus", "herdr", "t27"))
        })
    };
    std::thread::sleep(Duration::from_millis(40));
    assert!(
        env.agent_provider.focus_calls().is_empty(),
        "focus must wait for the in-flight paste"
    );
    let focus = action_thread.join().expect("action thread");
    assert_eq!(focus.status, 200);
    assert_eq!(focus.json()["ok"], true);
    let message = message_thread.join().expect("message thread");
    assert_eq!(message.status, 200);
    assert_eq!(env.agent_provider.focus_calls(), vec!["t27"]);
}
