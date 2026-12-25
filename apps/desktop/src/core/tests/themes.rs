use super::*;

fn write_theme(root: &Path, id: &str, manifest: &Value, include_index: bool) {
    let dir = root.join(id);
    fs::create_dir_all(dir.join("assets")).unwrap();
    fs::write(
        dir.join("manifest.json"),
        serde_json::to_vec_pretty(manifest).unwrap(),
    )
    .unwrap();
    if include_index {
        fs::write(
            dir.join("index.html"),
            format!("<!doctype html><title>{id}</title><h1>{id}</h1>"),
        )
        .unwrap();
    }
    fs::write(dir.join("preview.png"), b"\x89PNG\r\n\x1a\npreview").unwrap();
    fs::write(
        dir.join("style.css"),
        format!("body {{ content: '{id}'; }}"),
    )
    .unwrap();
    fs::write(dir.join("assets/app.js"), format!("console.log('{id}');")).unwrap();
}

fn manifest_for(id: &str, order: u32, min_app: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "id": id,
        "name": {"zh": "演示主题", "en": "Demo Theme"},
        "description": {"zh": "中文描述", "en": "English description"},
        "version": "0.1.0",
        "author": "CursorDrop contributors",
        "license": "MIT OR Apache-2.0",
        "entry": "index.html",
        "preview": "preview.png",
        "order": order,
        "featured": true,
        "minAppVersion": min_app,
        "tags": ["demo", "test"]
    })
}

#[test]
fn themes_validation_selection_serving_and_traversal() {
    let temp = temp_dir();
    let port = free_port();
    let env = TestEnv::new(&temp.0, port);
    let custom_root = temp.0.join("themes");

    write_theme(
        &custom_root,
        "demo-theme",
        &manifest_for("demo-theme", 0, "0.1.0"),
        true,
    );
    write_theme(
        &custom_root,
        "alpha-theme",
        &manifest_for("alpha-theme", 9999, "0.1.0"),
        true,
    );

    write_theme(
        &custom_root,
        "mismatch-theme",
        &manifest_for("other-theme", 1, "0.1.0"),
        true,
    );
    write_theme(
        &custom_root,
        "future-theme",
        &manifest_for("future-theme", 1, "99.0.0"),
        true,
    );
    write_theme(
        &custom_root,
        "order-theme",
        &manifest_for("order-theme", 10000, "0.1.0"),
        true,
    );
    write_theme(
        &custom_root,
        "missing-theme",
        &manifest_for("missing-theme", 1, "0.1.0"),
        false,
    );
    let mut bad_name = manifest_for("badname-theme", 1, "0.1.0");
    bad_name["name"]["zh"] = json!("");
    write_theme(&custom_root, "badname-theme", &bad_name, true);
    let mut bad_tags = manifest_for("badtags-theme", 1, "0.1.0");
    bad_tags["tags"] = json!(["only"]);
    write_theme(&custom_root, "badtags-theme", &bad_tags, true);
    let mut no_license = manifest_for("nolicense-theme", 1, "0.1.0");
    no_license.as_object_mut().unwrap().remove("license");
    write_theme(&custom_root, "nolicense-theme", &no_license, true);
    let mut unknown_field = manifest_for("unknown-theme", 1, "0.1.0");
    unknown_field["surprise"] = json!(true);
    write_theme(&custom_root, "unknown-theme", &unknown_field, true);
    let mut prerelease = manifest_for("prerelease-theme", 1, "0.1.0");
    prerelease["version"] = json!("1.0.0-beta");
    write_theme(&custom_root, "prerelease-theme", &prerelease, true);
    let mut nested_extra = manifest_for("nested-extra-theme", 1, "0.1.0");
    nested_extra["name"]["ja"] = json!("余分");
    write_theme(&custom_root, "nested-extra-theme", &nested_extra, true);

    fs::write(temp.0.join("secret.txt"), b"TOP SECRET").unwrap();
    fs::write(custom_root.join("demo-theme/.hidden"), b"hidden").unwrap();
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(
            temp.0.join("secret.txt"),
            custom_root.join("demo-theme/link.txt"),
        )
        .unwrap();
    }

    let views = env.backend.refresh_themes();
    let ids: Vec<&str> = views.iter().map(|view| view.id.as_str()).collect();
    assert!(ids.contains(&"demo-theme"));
    assert!(ids.contains(&"alpha-theme"));
    for invalid in [
        "mismatch-theme",
        "future-theme",
        "order-theme",
        "missing-theme",
        "badname-theme",
        "badtags-theme",
        "nolicense-theme",
        "unknown-theme",
        "prerelease-theme",
        "nested-extra-theme",
    ] {
        assert!(!ids.contains(&invalid), "{invalid} should be skipped");
    }
    let issue_ids: Vec<String> = env
        .backend
        .snapshot()
        .theme_issues
        .iter()
        .map(|issue| issue.id.clone())
        .collect();
    for invalid in [
        "mismatch-theme",
        "future-theme",
        "order-theme",
        "missing-theme",
        "badname-theme",
        "badtags-theme",
        "nolicense-theme",
        "unknown-theme",
        "prerelease-theme",
        "nested-extra-theme",
    ] {
        assert!(
            issue_ids.iter().any(|id| id == invalid),
            "{invalid} issue should be reported"
        );
    }
    for pair in views.windows(2) {
        assert!(pair[0].order <= pair[1].order);
        if pair[0].order == pair[1].order {
            assert!(pair[0].id <= pair[1].id);
        }
    }
    let demo_before_alpha = views
        .iter()
        .position(|view| view.id == "demo-theme")
        .unwrap()
        < views
            .iter()
            .position(|view| view.id == "alpha-theme")
            .unwrap();
    assert!(demo_before_alpha);

    assert!(env.backend.select_theme("does-not-exist").is_err());
    assert_ne!(env.backend.snapshot().selected_theme, "does-not-exist");
    env.backend
        .select_theme("demo-theme")
        .expect("select demo theme");
    assert_eq!(env.backend.snapshot().selected_theme, "demo-theme");

    let index = request(env.port, "GET", "/", &[], None);
    assert_eq!(index.status, 200);
    assert!(
        index
            .header("content-type")
            .unwrap_or("")
            .starts_with("text/html")
    );
    assert_eq!(index.header("cache-control"), Some("no-store"));
    assert_eq!(index.header("x-frame-options"), Some("DENY"));
    assert_eq!(index.header("referrer-policy"), Some("no-referrer"));
    let expected_csp = crate::core::web::theme_csp(Some(&format!("127.0.0.1:{port}")));
    assert!(expected_csp.contains(&format!("ws://127.0.0.1:{port}")));
    assert!(expected_csp.contains(&format!("wss://127.0.0.1:{port}")));
    assert_eq!(
        index.header("content-security-policy"),
        Some(expected_csp.as_str())
    );
    assert!(index.body_string().contains("demo-theme"));

    let index_file = request(env.port, "GET", "/index.html", &[], None);
    assert_eq!(index_file.status, 200);
    assert!(index_file.body_string().contains("demo-theme"));

    let css = request(env.port, "GET", "/style.css", &[], None);
    assert_eq!(css.status, 200);
    assert!(
        css.header("content-type")
            .unwrap_or("")
            .starts_with("text/css")
    );
    assert_eq!(css.header("cache-control"), Some("no-cache"));
    assert!(css.header("content-security-policy").is_some());
    assert!(css.body_string().contains("demo-theme"));

    let js = request(env.port, "GET", "/assets/app.js", &[], None);
    assert_eq!(js.status, 200);
    assert!(
        js.header("content-type")
            .unwrap_or("")
            .contains("javascript")
    );
    assert!(js.body_string().contains("demo-theme"));

    let png = request(env.port, "GET", "/preview.png", &[], None);
    assert_eq!(png.status, 200);
    assert_eq!(png.header("content-type"), Some("image/png"));
    assert_eq!(png.body, b"\x89PNG\r\n\x1a\npreview");

    for traversal in [
        "/../secret.txt",
        "/%2e%2e/secret.txt",
        "/..%2fsecret.txt",
        "/assets/%2e%2e/%2e%2e/secret.txt",
        "/%2e%2e%5csecret.txt",
        "//etc/passwd",
        "/.hidden",
        "/assets/.hidden",
        "/%00",
    ] {
        let response = request(env.port, "GET", traversal, &[], None);
        assert_eq!(response.status, 404, "expected 404 for {traversal}");
        assert!(!response.body_string().contains("TOP SECRET"));
    }
    #[cfg(unix)]
    {
        let link = request(env.port, "GET", "/link.txt", &[], None);
        assert_eq!(link.status, 404);
        assert!(!link.body_string().contains("TOP SECRET"));
    }

    drop(env);
    let restarted_port = free_port();
    set_config_port(&temp.0, restarted_port);
    let env2 = TestEnv::existing(&temp.0);
    assert_eq!(env2.backend.snapshot().selected_theme, "demo-theme");
    let index_after_restart = request(env2.port, "GET", "/", &[], None);
    assert_eq!(index_after_restart.status, 200);
    assert!(index_after_restart.body_string().contains("demo-theme"));

    fs::remove_dir_all(custom_root.join("demo-theme")).unwrap();
    let refreshed = env2.backend.refresh_themes();
    assert!(!refreshed.iter().any(|view| view.id == "demo-theme"));
    let snapshot = env2.backend.snapshot();
    assert_ne!(snapshot.selected_theme, "demo-theme");
    if !snapshot.themes.is_empty() {
        assert!(
            snapshot
                .themes
                .iter()
                .any(|theme| theme.id == snapshot.selected_theme)
        );
    }
}

#[test]
fn builtin_themes_load_with_valid_metadata() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let snapshot = env.backend.snapshot();
    for theme in &snapshot.themes {
        assert!(!theme.id.is_empty());
        assert!(!theme.name_zh.is_empty());
        assert!(!theme.name_en.is_empty());
        assert!(!theme.description_zh.is_empty());
        assert!(!theme.description_en.is_empty());
    }
    let yehang = snapshot
        .themes
        .iter()
        .find(|theme| theme.id == "yehang")
        .expect("yehang built-in theme is present");
    assert!(yehang.builtin);
    assert!(yehang.featured);
    assert_eq!(snapshot.selected_theme, "yehang");
    let liuxian = snapshot
        .themes
        .iter()
        .find(|theme| theme.id == "liuxian")
        .expect("liuxian built-in theme is present");
    assert!(!liuxian.featured);
}

fn first_script_path(html: &str) -> String {
    let tag_index = html
        .find("<script type=\"module\"")
        .expect("index.html should reference a module script");
    let rest = &html[tag_index..];
    let src_index = rest.find("src=\"").expect("module script should have src");
    let after = &rest[src_index + 5..];
    let end = after.find('"').expect("script src should be quoted");
    after[..end].trim_start_matches("./").to_string()
}

#[test]
fn builtin_theme_assets_serve() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());
    let snapshot = env.backend.snapshot();
    let selected = snapshot
        .themes
        .iter()
        .find(|theme| theme.id == snapshot.selected_theme);
    if let Some(theme) = selected
        && theme.builtin
    {
        let selected_id = theme.id.clone();
        let index = request(env.port, "GET", "/", &[], None);
        assert_eq!(index.status, 200);
        assert!(
            index
                .header("content-type")
                .unwrap_or("")
                .starts_with("text/html")
        );
        assert_eq!(index.header("cache-control"), Some("no-store"));
        assert!(!index.body.is_empty());

        let html = index.body_string();
        assert!(!html.contains("__CURSORDROP_THEME__"));
        assert!(html.contains(&format!("data-theme=\"{selected_id}\"")));
        let css_path = first_stylesheet_path(&html);
        let css = request(env.port, "GET", &format!("/{css_path}"), &[], None);
        assert_eq!(css.status, 200);
        assert!(
            css.header("content-type")
                .unwrap_or("")
                .starts_with("text/css")
        );
        assert!(!css.body.is_empty());
        let js_path = first_script_path(&html);
        let js = request(env.port, "GET", &format!("/{js_path}"), &[], None);
        assert_eq!(js.status, 200);
        assert!(
            js.header("content-type")
                .unwrap_or("")
                .contains("javascript")
        );
        let preview = request(env.port, "GET", "/preview.png", &[], None);
        assert_eq!(preview.status, 404);
    }
}

#[test]
fn theme_switching_api_lists_and_applies_themes() {
    let temp = temp_dir();
    let env = TestEnv::new(&temp.0, free_port());

    let unauth_list = request(env.port, "GET", "/api/themes", &[], None);
    assert_eq!(unauth_list.status, 401);
    assert_eq!(unauth_list.header("cache-control"), Some("no-store"));
    let unauth_post = request(
        env.port,
        "POST",
        "/api/theme",
        &[("Content-Type", "application/json")],
        Some(r#"{"themeId":"jian"}"#),
    );
    assert_eq!(unauth_post.status, 401);

    let token = pair_and_approve(&env, "device-theme-1", "Theme Phone");
    let bearer = bearer_header(&token);
    let auth = [("Authorization", bearer.as_str())];
    let post_auth = [
        ("Authorization", bearer.as_str()),
        ("Content-Type", "application/json"),
    ];

    let list = request(env.port, "GET", "/api/themes", &auth, None);
    assert_eq!(list.status, 200);
    assert_eq!(list.header("cache-control"), Some("no-store"));
    let body = list.json();
    let ids: Vec<&str> = body["themes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|theme| theme["id"].as_str().unwrap())
        .collect();
    assert_eq!(ids, ["jian", "yehang", "sudi", "liuxian", "luozitai"]);
    assert_eq!(body["selectedTheme"], "yehang");
    let jian = &body["themes"][0];
    assert_eq!(jian["nameZh"], "笺");
    assert_eq!(jian["nameEn"], "Slip");
    assert_eq!(jian["builtin"], true);

    for (payload, code) in [
        ("{}", "invalid_request"),
        (r#"{"themeId":7}"#, "invalid_request"),
        (r#"{"themeId":""}"#, "invalid_request"),
        (r#"{"themeId":"does-not-exist"}"#, "invalid_theme"),
    ] {
        let response = request(env.port, "POST", "/api/theme", &post_auth, Some(payload));
        assert_eq!(response.status, 400, "{payload}");
        assert_eq!(response.json()["error"]["code"], code, "{payload}");
        assert_eq!(env.backend.snapshot().selected_theme, "yehang");
    }

    let switch = request(
        env.port,
        "POST",
        "/api/theme",
        &post_auth,
        Some(r#"{"themeId":"liuxian"}"#),
    );
    assert_eq!(switch.status, 200);
    assert_eq!(
        switch.json(),
        json!({"ok": true, "selectedTheme": "liuxian"})
    );
    assert_eq!(env.backend.snapshot().selected_theme, "liuxian");
    assert_eq!(read_config(&temp.0)["selectedTheme"], "liuxian");
    let index = request(env.port, "GET", "/", &[], None);
    assert_eq!(index.status, 200);
    assert!(index.body_string().contains("落字 · 流线"));

    let same = request(
        env.port,
        "POST",
        "/api/theme",
        &post_auth,
        Some(r#"{"themeId":"liuxian"}"#),
    );
    assert_eq!(same.status, 200);
    assert_eq!(same.json(), json!({"ok": true, "selectedTheme": "liuxian"}));

    write_theme(
        &temp.0.join("themes"),
        "demo-theme",
        &manifest_for("demo-theme", 0, "0.1.0"),
        true,
    );
    let refreshed = request(env.port, "GET", "/api/themes", &auth, None);
    assert_eq!(refreshed.status, 200);
    let refreshed_body = refreshed.json();
    let custom = refreshed_body["themes"]
        .as_array()
        .unwrap()
        .iter()
        .find(|theme| theme["id"] == "demo-theme")
        .expect("refreshed list includes custom theme");
    assert_eq!(custom["builtin"], false);
    assert_eq!(custom["nameZh"], "演示主题");
    let custom_switch = request(
        env.port,
        "POST",
        "/api/theme",
        &post_auth,
        Some(r#"{"themeId":"demo-theme"}"#),
    );
    assert_eq!(custom_switch.status, 200);
    assert_eq!(env.backend.snapshot().selected_theme, "demo-theme");
    let custom_index = request(env.port, "GET", "/", &[], None);
    assert!(custom_index.body_string().contains("demo-theme"));
}
