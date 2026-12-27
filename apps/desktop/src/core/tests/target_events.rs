use super::*;

use std::time::{Duration, Instant};

use serde_json::Value;

use crate::core::focus::{RawAdapter, RawSnapshot, RawTarget};

fn herdr_target() -> RawSnapshot {
    RawSnapshot::Target(Box::new(RawTarget {
        app: "Herdr".to_string(),
        window_title: Some("Herdr — resume".to_string()),
        fullscreen: false,
        adapter: RawAdapter::Herdr {
            workspace: Some("resume".to_string()),
            tab: Some("1".to_string()),
            pane_label: None,
            agent: Some("omp".to_string()),
            agent_status: Some("working".to_string()),
            terminal_title: Some("pi".to_string()),
            cwd: Some("/Users/henry/workspace/resume".to_string()),
        },
    }))
}

fn open_sse(env: &TestEnv, token: &str, lang: &str) -> SseClient {
    let authorization = bearer_header(token);
    SseClient::open(
        env.port,
        &format!("/api/events?lang={lang}"),
        &[("Authorization", authorization.as_str())],
    )
}

fn wait_for(deadline: Duration, mut predicate: impl FnMut() -> bool) -> bool {
    let end = Instant::now() + deadline;
    loop {
        if predicate() {
            return true;
        }
        if Instant::now() >= end {
            return false;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[test]
fn events_require_auth_origin_and_valid_lang() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-target-auth", "Target Phone");

    let missing = request(env.port, "GET", "/api/events", &[], None);
    assert_eq!(missing.status, 401);
    assert_eq!(missing.json()["error"]["code"], "unauthorized");

    let bad_token = request(
        env.port,
        "GET",
        "/api/events",
        &[("Authorization", "Bearer nope")],
        None,
    );
    assert_eq!(bad_token.status, 401);

    let evil = request(
        env.port,
        "GET",
        "/api/events",
        &[
            ("Authorization", &bearer_header(&token)),
            ("Origin", "http://evil.example"),
        ],
        None,
    );
    assert_eq!(evil.status, 403);
    assert_eq!(evil.json()["error"]["code"], "forbidden_origin");

    let authorization = bearer_header(&token);
    let bad_lang = request(
        env.port,
        "GET",
        "/api/events?lang=fr",
        &[("Authorization", authorization.as_str())],
        None,
    );
    assert_eq!(bad_lang.status, 400);
    assert_eq!(bad_lang.json()["error"]["code"], "invalid_request");
    assert_eq!(env.target_watcher.starts.load(Ordering::SeqCst), 0);
}

#[test]
fn events_stream_initial_snapshot_updates_dedup_and_language() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-target-stream", "Target Phone");

    let mut stream = open_sse(&env, &token, "zh");
    let (event, data) = stream
        .next_event(Duration::from_secs(2))
        .expect("initial snapshot");
    assert_eq!(event, "target");
    assert!(!data.contains(&token), "token must never appear in events");
    let initial: Value = serde_json::from_str(&data).unwrap();
    assert_eq!(initial["state"], "unknown");
    assert_eq!(initial["line"]["app"], "目标未知");
    assert_eq!(initial["details"], serde_json::json!([]));
    assert_eq!(env.target_watcher.starts.load(Ordering::SeqCst), 1);
    assert_eq!(env.target_watcher.reads.load(Ordering::SeqCst), 1);

    env.target_watcher.emit(herdr_target());
    let (event, data) = stream
        .next_event(Duration::from_secs(2))
        .expect("updated snapshot");
    assert_eq!(event, "target");
    let updated: Value = serde_json::from_str(&data).unwrap();
    assert_eq!(updated["state"], "target");
    assert_eq!(updated["line"]["app"], "Herdr");
    assert_eq!(updated["line"]["context"], "resume › 1");
    assert_eq!(updated["line"]["anchor"], "pi · Working");
    let labels: Vec<&str> = updated["details"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["label"].as_str().unwrap())
        .collect();
    assert_eq!(
        labels,
        vec!["窗口", "工作区", "tab", "pane", "agent", "目录"]
    );

    env.target_watcher.emit(herdr_target());
    assert!(stream.next_event(Duration::from_millis(300)).is_none());

    let mut english = open_sse(&env, &token, "en");
    let (_, data) = english
        .next_event(Duration::from_secs(2))
        .expect("english snapshot");
    let english_snapshot: Value = serde_json::from_str(&data).unwrap();
    assert_eq!(english_snapshot["details"][0]["label"], "Window");
    assert_eq!(env.target_watcher.starts.load(Ordering::SeqCst), 1);

    env.target_watcher.emit(RawSnapshot::None);
    let (_, data) = stream.next_event(Duration::from_secs(2)).unwrap();
    let none: Value = serde_json::from_str(&data).unwrap();
    assert_eq!(none["state"], "none");
    assert_eq!(none["line"]["app"], "未指向窗口");
    assert_eq!(none["details"], serde_json::json!([]));

    drop(english);
    env.target_watcher.emit(herdr_target());
    assert!(stream.next_event(Duration::from_secs(2)).is_some());
    assert_eq!(env.target_watcher.stops(), 0);
    drop(stream);
    env.target_watcher.emit(RawSnapshot::Unknown);
    assert!(
        wait_for(Duration::from_secs(2), || env.target_watcher.stops() == 1),
        "watcher should stop after the last subscriber disconnects"
    );
}

#[test]
fn events_stream_closes_when_device_is_revoked() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-target-revoke", "Target Phone");
    let mut stream = open_sse(&env, &token, "zh");
    assert!(stream.next_event(Duration::from_secs(2)).is_some());
    env.backend.remove_device("device-target-revoke");
    let closed = stream.next_event(Duration::from_secs(3));
    assert!(
        closed.is_none(),
        "revoked device must stop receiving events"
    );
    assert!(
        wait_for(Duration::from_secs(2), || env.target_watcher.stops() == 1),
        "watcher should stop after stream closes"
    );
}

#[test]
fn events_default_language_and_connection_cap() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-target-cap", "Target Phone");
    let authorization = bearer_header(&token);

    let mut streams = Vec::new();
    for _ in 0..super::super::focus::MAX_EVENT_CONNECTIONS {
        let client = SseClient::open(
            env.port,
            "/api/events",
            &[("Authorization", authorization.as_str())],
        );
        streams.push(client);
    }
    let (event, data) = streams[0]
        .next_event(Duration::from_secs(2))
        .expect("default language snapshot");
    assert_eq!(event, "target");
    let snapshot: Value = serde_json::from_str(&data).unwrap();
    assert_eq!(snapshot["line"]["app"], "目标未知");
    assert_eq!(env.target_watcher.starts.load(Ordering::SeqCst), 1);

    let extra = request(
        env.port,
        "GET",
        "/api/events?lang=zh",
        &[("Authorization", authorization.as_str())],
        None,
    );
    assert_eq!(extra.status, 429);
    assert_eq!(extra.json()["error"]["code"], "too_many_connections");

    drop(streams);
}
