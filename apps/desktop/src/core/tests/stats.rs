use super::*;

use crate::core::history::MessageRecord;

fn record(id: &str, created_at: u64, status: &str, text: &str, device: &str) -> MessageRecord {
    MessageRecord {
        id: id.to_string(),
        client_id: format!("client-{id}"),
        text: text.to_string(),
        source: "text".to_string(),
        created_at,
        status: status.to_string(),
        error: if status == "failed" {
            Some("paste_failed".to_string())
        } else {
            None
        },
        error_detail: None,
        latency_ms: 4,
        device_id: format!("device-{device}"),
        device_name: device.to_string(),
    }
}

fn stats_path(froms: &[u64], tz_mod: Option<u64>) -> String {
    let from = froms
        .iter()
        .map(u64::to_string)
        .collect::<Vec<_>>()
        .join(",");
    match tz_mod {
        Some(value) => format!("/api/stats?from={from}&tzMod={value}"),
        None => format!("/api/stats?from={from}"),
    }
}

fn assert_stats_shape(body: &Value) {
    let mut keys: Vec<&str> = body
        .as_object()
        .unwrap()
        .keys()
        .map(String::as_str)
        .collect();
    keys.sort_unstable();
    assert_eq!(keys, ["firstAt", "hours", "ranges", "total"]);
    let mut total_keys: Vec<&str> = body["total"]
        .as_object()
        .unwrap()
        .keys()
        .map(String::as_str)
        .collect();
    total_keys.sort_unstable();
    assert_eq!(total_keys, ["chars", "messages"]);
    for range in body["ranges"].as_array().unwrap() {
        let mut range_keys: Vec<&str> = range
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        range_keys.sort_unstable();
        assert_eq!(
            range_keys,
            ["chars", "longestChars", "messages", "topDevice"]
        );
    }
}

#[test]
fn stats_require_auth_and_validate_query() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());

    let unauthorized = get_messages(env.port, "bad-token", "/api/stats?from=0");
    assert_eq!(unauthorized.status, 401);
    assert_eq!(unauthorized.json()["error"]["code"], "unauthorized");

    let token = pair_and_approve(&env, "device-stats-1", "Stats Phone");

    for path in [
        "/api/stats",
        "/api/stats?from=",
        "/api/stats?from=abc",
        "/api/stats?from=1,2,3,4,5",
        "/api/stats?from=99999999999999999999",
        "/api/stats?from=5000000000000",
        "/api/stats?from=0&tzMod=abc",
        "/api/stats?from=0&tzMod=-15",
        "/api/stats?from=0&tzMod=10",
        "/api/stats?from=0&tzMod=60",
    ] {
        let response = get_messages(env.port, &token, path);
        assert_eq!(response.status, 400, "{path}: {}", response.body_string());
        assert_eq!(
            response.json()["error"]["code"],
            "invalid_request",
            "{path}"
        );
    }

    let empty = get_messages(env.port, &token, &stats_path(&[0], Some(30)));
    assert_eq!(empty.status, 200, "{}", empty.body_string());
    let body = empty.json();
    assert_stats_shape(&body);
    assert!(body["firstAt"].is_null());
    assert_eq!(body["total"], json!({"messages": 0, "chars": 0}));
    assert_eq!(body["ranges"].as_array().unwrap().len(), 1);
    assert_eq!(body["ranges"][0]["messages"], 0);
    assert_eq!(body["ranges"][0]["chars"], 0);
    assert_eq!(body["ranges"][0]["longestChars"], 0);
    assert!(body["ranges"][0]["topDevice"].is_null());
    assert_eq!(body["hours"].as_array().unwrap().len(), 0);
}

#[test]
fn stats_aggregate_delivered_only_and_follow_history_changes() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-stats-2", "Stats Phone");

    let bucket_ms = 15 * 60 * 1000_u64;
    let hour_ms = 60 * 60 * 1000_u64;
    let base = 1_780_000_000_000_u64 / hour_ms * hour_ms;
    let rows = [
        record(
            "f0",
            base - 5_000,
            "failed",
            "failed before everything",
            "Phone B",
        ),
        record("m1", base + 1_000, "delivered", "hello", "Phone A"),
        record("m2", base + 2_000, "delivered", "你好😀", "Phone B"),
        record(
            "m3",
            base + 50_000,
            "failed",
            "long failed text that is ignored",
            "Phone A",
        ),
        record("m4", base + 60_000, "pending", "pending ignored", "Phone B"),
        record("f1", base + 70_000, "failed", "another failed B", "Phone B"),
        record("f2", base + 80_000, "failed", "more failed B", "Phone B"),
        record(
            "m5",
            base + bucket_ms + 5_000,
            "delivered",
            "later drop",
            "Phone A",
        ),
        record(
            "m6",
            base + 2 * bucket_ms + 500,
            "delivered",
            "longest delivered text",
            "Phone A",
        ),
    ];
    for item in &rows {
        env.backend.inner.history.insert(item).unwrap();
    }

    let froms = [base, base + bucket_ms, base + 2 * bucket_ms];
    let response = get_messages(env.port, &token, &stats_path(&froms, Some(0)));
    assert_eq!(response.status, 200, "{}", response.body_string());
    let body = response.json();
    assert_stats_shape(&body);
    assert_eq!(body["firstAt"], base + 1_000);
    assert_eq!(body["total"], json!({"messages": 4, "chars": 40}));
    let ranges = body["ranges"].as_array().unwrap();
    assert_eq!(
        ranges[0],
        json!({"messages": 4, "chars": 40, "longestChars": 22, "topDevice": "Phone A"})
    );
    assert_eq!(
        ranges[1],
        json!({"messages": 2, "chars": 32, "longestChars": 22, "topDevice": "Phone A"})
    );
    assert_eq!(
        ranges[2],
        json!({"messages": 1, "chars": 22, "longestChars": 22, "topDevice": "Phone A"})
    );
    assert_eq!(body["hours"], json!([[base, 4, 40]]));

    let aligned = get_messages(env.port, &token, &stats_path(&[base], Some(30))).json();
    assert_eq!(
        aligned["hours"],
        json!([[base - hour_ms / 2, 3, 18], [base + hour_ms / 2, 1, 22]])
    );

    let deleted = delete_message(env.port, &token, "m6");
    assert_eq!(deleted.status, 200);
    let after = get_messages(env.port, &token, &stats_path(&froms, Some(0))).json();
    assert_eq!(after["ranges"][0]["messages"], 3);
    assert_eq!(after["ranges"][0]["chars"], 18);
    assert_eq!(after["ranges"][0]["longestChars"], 10);
    assert_eq!(after["total"], json!({"messages": 3, "chars": 18}));
    assert_eq!(after["ranges"][2]["messages"], 0);
    assert_eq!(after["hours"], json!([[base, 3, 18]]));

    env.backend.clear_history().unwrap();
    let cleared = get_messages(env.port, &token, &stats_path(&froms, Some(0))).json();
    for range in cleared["ranges"].as_array().unwrap() {
        assert_eq!(range["messages"], 0);
        assert_eq!(range["chars"], 0);
        assert!(range["topDevice"].is_null());
    }
    assert!(cleared["firstAt"].is_null());
    assert_eq!(cleared["total"], json!({"messages": 0, "chars": 0}));
    assert_eq!(cleared["hours"].as_array().unwrap().len(), 0);
}

#[test]
fn stats_top_device_tie_break_and_empty_names() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-stats-3", "Stats Phone");
    let bucket_ms = 15 * 60 * 1000_u64;
    let base = 1_780_000_000_000_u64 / bucket_ms * bucket_ms;

    for (index, device) in ["Beta", "Beta", "Alpha", "Alpha", "", "", ""]
        .iter()
        .enumerate()
    {
        env.backend
            .inner
            .history
            .insert(&record(
                &format!("d{index}"),
                base + index as u64 * 1_000,
                "delivered",
                "x",
                device,
            ))
            .unwrap();
    }
    let body = get_messages(env.port, &token, &stats_path(&[base], Some(0))).json();
    assert_eq!(body["ranges"][0]["topDevice"], "Alpha");
    assert_eq!(body["ranges"][0]["messages"], 7);
    assert_eq!(body["total"], json!({"messages": 7, "chars": 7}));

    env.backend.clear_history().unwrap();
    env.backend
        .inner
        .history
        .insert(&record("only-empty", base, "delivered", "x", ""))
        .unwrap();
    let body = get_messages(env.port, &token, &stats_path(&[base], Some(0))).json();
    assert!(body["ranges"][0]["topDevice"].is_null());
    assert_eq!(body["total"], json!({"messages": 1, "chars": 1}));

    env.backend.clear_history().unwrap();
    env.backend
        .inner
        .history
        .insert(&MessageRecord {
            id: "negative".to_string(),
            client_id: "client-negative".to_string(),
            text: "wrapped".to_string(),
            source: "text".to_string(),
            created_at: u64::MAX,
            status: "delivered".to_string(),
            error: None,
            error_detail: None,
            latency_ms: 0,
            device_id: "device-neg".to_string(),
            device_name: "Neg".to_string(),
        })
        .unwrap();
    let body = get_messages(env.port, &token, &stats_path(&[0], Some(0))).json();
    assert_eq!(body["ranges"][0]["messages"], 0);
    assert_eq!(body["total"], json!({"messages": 0, "chars": 0}));
    assert!(body["firstAt"].is_null());
    assert!(body["hours"].as_array().unwrap().is_empty());
}

#[test]
fn stats_rollup_stays_consistent_after_age_cleanup() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-stats-4", "Stats Phone");
    let now = crate::core::config::now_epoch_ms();
    let day = 24 * 60 * 60 * 1000_u64;
    for (id, age_days, text) in [
        ("old", 400, "old message text"),
        ("mid", 100, "middle message"),
        ("new", 1, "latest message"),
    ] {
        env.backend
            .inner
            .history
            .insert(&record(
                id,
                now.saturating_sub(age_days * day),
                "delivered",
                text,
                "Phone",
            ))
            .unwrap();
    }

    env.backend.clear_history_older_than(183).unwrap();
    let body = get_messages(env.port, &token, &stats_path(&[0], Some(0))).json();
    assert_eq!(body["ranges"][0]["messages"], 2);
    assert_eq!(body["ranges"][0]["chars"], 14 + 14);
    assert_eq!(body["total"], json!({"messages": 2, "chars": 28}));
    let current = get_messages(env.port, &token, &stats_path(&[now - 365 * day], Some(0))).json();
    assert_eq!(current["ranges"][0]["messages"], 2);
    assert_eq!(current["ranges"][0]["topDevice"], "Phone");
}

/// Run with `cargo test --release -p cursordrop --locked stats_bench_three_years -- --ignored --nocapture`.
#[test]
#[ignore]
fn stats_bench_three_years() {
    use crate::core::history::History;
    let temp = temp_dir();
    let dir = &temp.0;
    drop(History::open(dir).unwrap());
    let path = dir.join("history.db");
    let conn = rusqlite::Connection::open(&path).unwrap();
    let now = crate::core::config::now_epoch_ms();
    let day = 86_400_000_u64;
    let total = 365 * 3;
    let per_day = 1000u64;
    let start = now.saturating_sub(total * day);
    conn.execute_batch("BEGIN;").unwrap();
    {
        let mut stmt = conn
            .prepare("INSERT INTO messages (id, client_id, device_id, device_name, text, source, created_at, status, error, error_detail, latency_ms) VALUES (?1,?2,?3,?4,?5,'text',?6,'delivered',NULL,NULL,10)")
            .unwrap();
        let mut id = 0u64;
        for d in 0..total {
            for i in 0..per_day {
                let created = start + d * day + (i * 86_400_000 / per_day);
                let text = if i % 100 == 0 {
                    "a longer message from the stats benchmark of three years of history"
                } else {
                    "hello"
                };
                let name = if d % 3 == 0 { "Phone" } else { "Tablet" };
                stmt.execute(rusqlite::params![
                    format!("id-{id}"),
                    format!("client-{id}"),
                    format!("device-{name}"),
                    name,
                    text,
                    created as i64
                ])
                .unwrap();
                id += 1;
            }
        }
    }
    conn.execute_batch(
        "INSERT INTO stats_buckets (bucket_ms, device_name, count, chars, max_chars, min_created_at)
         SELECT (created_at / 900000) * 900000, device_name, COUNT(*), COALESCE(SUM(LENGTH(text)), 0), MAX(LENGTH(text)), MIN(created_at)
         FROM messages WHERE status = 'delivered' AND created_at >= 0
         GROUP BY 1, 2;",
    )
    .unwrap();
    conn.execute_batch("COMMIT;").unwrap();
    drop(conn);

    let history = History::open(dir).unwrap();
    let froms = [now - 90 * day, now - 180 * day, now - 365 * day];
    let mut best = u128::MAX;
    let mut stats = None;
    for _ in 0..7 {
        let t = std::time::Instant::now();
        let result = history.stats(&froms, 0).unwrap();
        best = best.min(t.elapsed().as_micros());
        stats = Some(result);
    }
    let stats = stats.unwrap();
    let t = std::time::Instant::now();
    let json = serde_json::to_string(&stats).unwrap();
    println!(
        "perf: best stats query {} ms, json {} bytes in {} ms, ranges {:?}",
        best as f64 / 1000.0,
        json.len(),
        t.elapsed().as_micros() as f64 / 1000.0,
        stats.ranges
    );
    let first = history.stats(&froms, 0).unwrap();
    println!(
        "rows hours={} firstAt={:?}",
        first.hours.len(),
        first.first_at
    );
}

#[test]
fn stats_delete_rebuilds_same_bucket_per_device() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-stats-5", "Stats Phone");
    let bucket_ms = 15 * 60 * 1000_u64;
    let base = 1_780_000_000_000_u64 / bucket_ms * bucket_ms;
    for (id, offset, status, text, device) in [
        ("a1", 10_000, "delivered", "longest-a", "Alpha"),
        ("a2", 20_000, "delivered", "a", "Alpha"),
        ("b1", 30_000, "delivered", "bbb", "Beta"),
        ("failed", 40_000, "failed", "ignored", "Alpha"),
    ] {
        env.backend
            .inner
            .history
            .insert(&record(id, base + offset, status, text, device))
            .unwrap();
    }

    let body = get_messages(env.port, &token, &stats_path(&[base], Some(0))).json();
    assert_eq!(
        body["ranges"][0],
        json!({"messages": 3, "chars": 13, "longestChars": 9, "topDevice": "Alpha"})
    );

    assert_eq!(delete_message(env.port, &token, "a1").status, 200);
    let body = get_messages(env.port, &token, &stats_path(&[base], Some(0))).json();
    assert_eq!(
        body["ranges"][0],
        json!({"messages": 2, "chars": 4, "longestChars": 3, "topDevice": "Alpha"})
    );
    assert_eq!(body["total"], json!({"messages": 2, "chars": 4}));

    assert_eq!(delete_message(env.port, &token, "failed").status, 200);
    let body = get_messages(env.port, &token, &stats_path(&[base], Some(0))).json();
    assert_eq!(
        body["ranges"][0],
        json!({"messages": 2, "chars": 4, "longestChars": 3, "topDevice": "Alpha"})
    );

    assert_eq!(delete_message(env.port, &token, "a2").status, 200);
    let body = get_messages(env.port, &token, &stats_path(&[base], Some(0))).json();
    assert_eq!(
        body["ranges"][0],
        json!({"messages": 1, "chars": 3, "longestChars": 3, "topDevice": "Beta"})
    );
    assert_eq!(body["total"], json!({"messages": 1, "chars": 3}));
}

#[test]
fn stats_age_cleanup_rebuilds_partial_bucket() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let token = pair_and_approve(&env, "device-stats-6", "Stats Phone");
    let bucket_ms = 15 * 60 * 1000_u64;
    let base = 1_780_000_000_000_u64 / bucket_ms * bucket_ms;
    let cutoff = base + 60_000;
    for (id, offset, status, text, device) in [
        ("old", 30_000, "delivered", "old", "Alpha"),
        ("keep", 120_000, "delivered", "kept-msg", "Beta"),
        ("pending", 150_000, "pending", "pendinglong", "Alpha"),
    ] {
        env.backend
            .inner
            .history
            .insert(&record(id, base + offset, status, text, device))
            .unwrap();
    }

    let deleted = env.backend.inner.history.delete_older_than(cutoff).unwrap();
    assert_eq!(deleted, 1);
    let body = get_messages(env.port, &token, &stats_path(&[base], Some(0))).json();
    assert_eq!(
        body["ranges"][0],
        json!({"messages": 1, "chars": 8, "longestChars": 8, "topDevice": "Beta"})
    );
    assert_eq!(body["total"], json!({"messages": 1, "chars": 8}));
    let hour_start = base / (60 * 60 * 1000) * (60 * 60 * 1000);
    assert_eq!(body["hours"], json!([[hour_start, 1, 8]]));
}
