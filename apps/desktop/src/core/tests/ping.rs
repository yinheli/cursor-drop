use super::*;

#[test]
fn ping_requires_auth_and_returns_minimal_server_time() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());

    let missing = request(env.port, "GET", "/api/ping", &[], None);
    assert_eq!(missing.status, 401);
    assert_eq!(missing.json()["error"]["code"], "unauthorized");
    assert_eq!(missing.header("cache-control"), Some("no-store"));

    let wrong_auth = bearer_header("not-a-real-token");
    let wrong = request(
        env.port,
        "GET",
        "/api/ping",
        &[("Authorization", wrong_auth.as_str())],
        None,
    );
    assert_eq!(wrong.status, 401);
    assert_eq!(wrong.json()["error"]["code"], "unauthorized");

    let token = pair_and_approve(&env, "device-ping-1", "Ping Phone");
    let auth = bearer_header(&token);
    let ok = request(
        env.port,
        "GET",
        "/api/ping",
        &[("Authorization", auth.as_str())],
        None,
    );
    assert_eq!(ok.status, 200, "{}", ok.body_string());
    assert_eq!(ok.header("cache-control"), Some("no-store"));
    let body = ok.json();
    assert_eq!(body["ok"], true);
    assert!(body["serverTimeMs"].as_u64().unwrap() > 0);
    assert_eq!(env.actions.calls.load(Ordering::SeqCst), 0);

    let history = get_messages(env.port, &token, "/api/messages?limit=30");
    assert_eq!(history.status, 200);
    assert_eq!(history.json()["messages"].as_array().unwrap().len(), 0);
}
