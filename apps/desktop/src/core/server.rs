use std::borrow::Cow;
use std::io;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::Arc;
use std::sync::mpsc;
use std::time::{Duration, Instant};

use axum::Json;
use axum::Router;
use axum::body::{Body, Bytes};
use axum::extract::rejection::JsonRejection;
use axum::extract::{ConnectInfo, Path, Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::serve::{Listener, ListenerExt};
use serde_json::{Value, json};
use tokio::net::{TcpListener, TcpStream};
use tokio::runtime::Runtime;
use tokio::task::JoinHandle;

use super::config;
use super::history::MessageRecord;
use super::keys;
use super::paste::PasteSuffix;
use super::themes;
use super::{
    Inner, Lang, Notice, PendingRequest, ResolvedOutcome, ResolvedPair, ct_eq, lock_notices,
    lock_state, persist_config, platform_name, refresh_themes_inner, select_theme_inner, wake,
};

const LAST_SEEN_PERSIST_INTERVAL_MS: u64 = 2 * 60 * 60 * 1000;
const MAX_PENDING_REQUESTS: usize = 32;
pub(crate) const THEME_CSP: &str = "default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

/// Only loopback, RFC1918 private networks, link-local, and CGNAT (`100.64.0.0/10`, used by
/// Tailscale and similar overlays) are allowed to reach the LAN listener. Everything else is
/// dropped at the TCP accept layer without an HTTP response.
pub(crate) fn is_lan_or_loopback(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => {
            ip.is_loopback()
                || ip.is_private()
                || ip.is_link_local()
                || (ip.octets()[0] == 100 && (ip.octets()[1] & 0xc0) == 64)
        }
        IpAddr::V6(ip) => {
            if let Some(mapped) = ip.to_ipv4_mapped() {
                return is_lan_or_loopback(IpAddr::V4(mapped));
            }
            ip.is_loopback()
                || (ip.segments()[0] & 0xfe00) == 0xfc00
                || (ip.segments()[0] & 0xffc0) == 0xfe80
        }
    }
}

pub(crate) struct ServerHandle {
    task: JoinHandle<()>,
    released: mpsc::Receiver<()>,
}

impl ServerHandle {
    pub(crate) fn abort(&self) {
        self.task.abort();
    }

    /// Aborts the serving task and waits briefly for the listening socket to
    /// be dropped so the old port is immediately reusable.
    pub(crate) fn stop(self) {
        self.task.abort();
        let _ = self.released.recv_timeout(Duration::from_secs(1));
    }
}

struct NotifyListener {
    inner: Option<TcpListener>,
    release: Option<mpsc::Sender<()>>,
}

impl NotifyListener {
    fn new(listener: TcpListener, release: mpsc::Sender<()>) -> Self {
        Self {
            inner: Some(listener),
            release: Some(release),
        }
    }
}

impl Drop for NotifyListener {
    fn drop(&mut self) {
        // Explicitly close the socket before notifying waiters.
        drop(self.inner.take());
        if let Some(tx) = self.release.take() {
            let _ = tx.send(());
        }
    }
}

impl Listener for NotifyListener {
    type Io = TcpStream;
    type Addr = SocketAddr;

    async fn accept(&mut self) -> (Self::Io, Self::Addr) {
        loop {
            let Some(listener) = self.inner.as_ref() else {
                std::future::pending::<()>().await;
                unreachable!();
            };
            match listener.accept().await {
                Ok((stream, peer)) => {
                    if !is_lan_or_loopback(peer.ip()) {
                        tracing::debug!("dropped HTTP connection from non-LAN peer {peer}");
                        drop(stream);
                        continue;
                    }
                    return (stream, peer);
                }
                Err(error) => {
                    tracing::warn!("HTTP accept error: {error}");
                    tokio::time::sleep(Duration::from_millis(50)).await;
                }
            }
        }
    }

    fn local_addr(&self) -> io::Result<Self::Addr> {
        match self.inner.as_ref() {
            Some(listener) => listener.local_addr(),
            None => Err(io::Error::new(
                io::ErrorKind::NotConnected,
                "listener already closed",
            )),
        }
    }
}

pub(crate) fn start(inner: &Arc<Inner>, runtime: &Runtime, port: u16) -> io::Result<ServerHandle> {
    let address = SocketAddr::from((Ipv4Addr::UNSPECIFIED, port));
    let std_listener = std::net::TcpListener::bind(address)?;
    std_listener.set_nonblocking(true)?;

    let listener = {
        let _guard = runtime.enter();
        TcpListener::from_std(std_listener)?
    };

    let app = build_router(inner.clone());
    let (release_tx, released) = mpsc::channel::<()>();

    let task = runtime.spawn(async move {
        // `tap_io` is load-bearing, not decoration: axum only implements the `Connected`
        // trait (required for `ConnectInfo<SocketAddr>` peer addresses) for its `TapIo`
        // listener wrapper, never for bare custom `Listener` impls. The closure stays empty.
        let listener = NotifyListener::new(listener, release_tx).tap_io(|_| {});
        let result = axum::serve(
            listener,
            app.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .await;
        if let Err(error) = result {
            tracing::warn!("HTTP server task ended with error: {error}");
        }
    });

    Ok(ServerHandle { task, released })
}

fn build_router(inner: Arc<Inner>) -> Router {
    Router::new()
        .route("/", get(root_handler))
        .route("/api/pair/request", post(pair_request))
        .route("/api/pair/status", get(pair_status))
        .route("/api/session", get(session_handler))
        .route("/api/messages", get(list_messages).post(send_message))
        .route("/api/messages/{id}", delete(delete_message))
        .route("/api/keys", post(send_key_chord))
        .route("/api/themes", get(list_themes))
        .route("/api/theme", post(select_theme))
        .fallback(fallback_handler)
        .method_not_allowed_fallback(method_not_allowed)
        .layer(middleware::from_fn(origin_guard))
        .with_state(inner)
}

fn json_error(status: StatusCode, code: &str, message: &str) -> Response {
    let mut response = (
        status,
        Json(json!({
            "error": { "code": code, "message": message }
        })),
    )
        .into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

fn not_found_static() -> Response {
    (
        StatusCode::NOT_FOUND,
        [(header::CONTENT_TYPE, "text/plain; charset=utf-8")],
        "Not Found",
    )
        .into_response()
}

fn failure_message(code: &str) -> &'static str {
    match code {
        "accessibility_missing" => "Accessibility permission is required",
        "secure_input" => "Secure input is active",
        "clipboard_read" => "Failed to read clipboard",
        "clipboard_write" => "Failed to write clipboard",
        "paste_failed" => "Failed to simulate paste",
        "enter_failed" => "Text was pasted, but the follow-up key failed",
        "key_failed" => "Failed to simulate key press",
        "target_not_focused" => "Cursor Drop is in front; focus the target text field first",
        _ => "Internal paste error",
    }
}

fn strip_default_port<'a>(authority: &'a str, scheme: &str) -> &'a str {
    if scheme.eq_ignore_ascii_case("http") {
        authority.strip_suffix(":80").unwrap_or(authority)
    } else if scheme.eq_ignore_ascii_case("https") {
        authority.strip_suffix(":443").unwrap_or(authority)
    } else {
        authority
    }
}

pub(crate) fn origin_matches_host(origin: &str, host: &str) -> bool {
    let origin = origin.trim();
    if origin.eq_ignore_ascii_case("null") {
        return false;
    }
    let Some((scheme, authority)) = origin.split_once("://") else {
        return false;
    };
    if !scheme.eq_ignore_ascii_case("http") && !scheme.eq_ignore_ascii_case("https") {
        return false;
    }
    let authority = authority.trim_end_matches('/');
    if authority.is_empty()
        || authority.contains('/')
        || authority.contains('?')
        || authority.contains('#')
    {
        return false;
    }
    let host = host.trim();
    if host.is_empty() {
        return false;
    }
    let origin_authority = strip_default_port(authority, scheme);
    let host_authority = strip_default_port(host, scheme);
    origin_authority.eq_ignore_ascii_case(host_authority)
}

async fn origin_guard(request: Request, next: Next) -> Response {
    let is_api = request.uri().path() == "/api" || request.uri().path().starts_with("/api/");
    if let Some(origin) = request.headers().get(header::ORIGIN) {
        let host = request.headers().get(header::HOST);
        let allowed = match (origin.to_str(), host.and_then(|value| value.to_str().ok())) {
            (Ok(origin), Some(host)) => origin_matches_host(origin, host),
            _ => false,
        };
        if !allowed {
            return json_error(
                StatusCode::FORBIDDEN,
                "forbidden_origin",
                "Origin does not match Host",
            );
        }
    }
    let mut response = next.run(request).await;
    if is_api {
        response
            .headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    response
}

fn decode_query_component(raw: &str) -> Option<String> {
    let replaced = raw.replace('+', " ");
    themes::percent_decode(&replaced)
}

fn query_param(uri: &Uri, key: &str) -> Option<String> {
    let query = uri.query()?;
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (name, value) = pair.split_once('=').unwrap_or((pair, ""));
        let Some(decoded_name) = decode_query_component(name) else {
            continue;
        };
        if decoded_name == key {
            return decode_query_component(value);
        }
    }
    None
}

fn bearer_token(headers: &HeaderMap) -> Option<&str> {
    let raw = headers.get(header::AUTHORIZATION)?.to_str().ok()?.trim();
    let (scheme, rest) = raw.split_once(' ')?;
    if !scheme.eq_ignore_ascii_case("bearer") {
        return None;
    }
    let token = rest.trim();
    if token.is_empty() { None } else { Some(token) }
}

fn parse_json_map(
    body: Result<Json<Value>, JsonRejection>,
) -> Result<serde_json::Map<String, Value>, Response> {
    let value = body.map_err(|_| {
        json_error(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "Invalid JSON request body",
        )
    })?;
    match value.0 {
        Value::Object(map) => Ok(map),
        _ => Err(json_error(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "Request body must be a JSON object",
        )),
    }
}

fn valid_device_id(value: &str) -> bool {
    (8..=64).contains(&value.len())
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-'))
}

fn valid_client_id(value: &str) -> bool {
    let count = value.chars().count();
    (1..=128).contains(&count) && !value.trim().is_empty() && !value.chars().any(char::is_control)
}

fn prune_resolved(resolved: &mut std::collections::HashMap<String, ResolvedPair>, now: Instant) {
    resolved.retain(|_, pair| pair.expires_at > now);
}

fn unique_request_id(inner_state: &super::State) -> String {
    loop {
        let id = config::generate_request_id();
        let pending_collision = inner_state.pending.iter().any(|request| request.id == id);
        if !pending_collision && !inner_state.resolved.contains_key(&id) {
            return id;
        }
    }
}

async fn root_handler(State(inner): State<Arc<Inner>>, uri: Uri) -> Response {
    serve_static(&inner, &uri, false)
}

async fn pair_request(
    State(inner): State<Arc<Inner>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    body: Result<Json<Value>, JsonRejection>,
) -> Response {
    let map = match parse_json_map(body) {
        Ok(map) => map,
        Err(response) => return response,
    };

    let provided_token = map.get("token").and_then(Value::as_str).unwrap_or("");

    let device_id = match map.get("deviceId").and_then(Value::as_str) {
        Some(value) if valid_device_id(value) => value.to_string(),
        _ => {
            return json_error(
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "deviceId must be 8-64 characters of A-Z a-z 0-9 . _ -",
            );
        }
    };

    let language = {
        let state = lock_state(&inner);
        Lang::parse(&state.config.language).unwrap_or(Lang::Zh)
    };
    let default_name = match language {
        Lang::Zh => "未知设备",
        Lang::En => "Unknown device",
    };

    let device_name = match map.get("name") {
        None | Some(Value::Null) => default_name.to_string(),
        Some(Value::String(raw)) => {
            let cleaned: String = raw.chars().filter(|ch| !ch.is_control()).collect();
            let trimmed = cleaned.trim();
            if trimmed.is_empty() {
                default_name.to_string()
            } else if trimmed.chars().count() > 80 {
                return json_error(
                    StatusCode::BAD_REQUEST,
                    "invalid_request",
                    "name must be at most 80 characters",
                );
            } else {
                trimmed.to_string()
            }
        }
        Some(_) => {
            return json_error(
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "name must be a string",
            );
        }
    };

    let ip = peer.ip().to_string();
    let created_at_ms = config::now_epoch_ms();

    super::prune_expired_pending(&inner);
    let mut generated_notice = None;
    let mut too_many = false;
    let request_id = {
        let mut state = lock_state(&inner);
        // Validate the pairing token while holding the state lock so a concurrent approval
        // cannot rotate the token between validation and pending-request insertion.
        if provided_token.is_empty() || !ct_eq(provided_token, &state.config.pair_token) {
            return json_error(
                StatusCode::FORBIDDEN,
                "invalid_pair_token",
                "Invalid pairing token",
            );
        }
        if let Some(existing) = state
            .pending
            .iter_mut()
            .find(|request| request.device_id == device_id)
        {
            // Refresh the displayed name/IP/time if the phone retries with new details.
            existing.device_name = device_name;
            existing.ip = ip;
            existing.created_at_ms = created_at_ms;
            existing.id.clone()
        } else if state.pending.len() >= MAX_PENDING_REQUESTS {
            too_many = true;
            String::new()
        } else {
            let id = unique_request_id(&state);
            let request = PendingRequest {
                id: id.clone(),
                device_id,
                device_name,
                ip,
                created_at_ms,
            };
            generated_notice = Some(Notice::PendingRequest(request.view()));
            state.pending.push(request);
            id
        }
    };
    if too_many {
        return json_error(
            StatusCode::TOO_MANY_REQUESTS,
            "too_many_pending",
            "Too many pending connection requests; resolve them on the computer first",
        );
    }

    if let Some(notice) = generated_notice {
        {
            let mut notices = lock_notices(&inner);
            notices.push(notice);
        }
        wake(&inner);
    }

    (
        StatusCode::OK,
        Json(json!({ "status": "pending", "requestId": request_id })),
    )
        .into_response()
}

async fn pair_status(State(inner): State<Arc<Inner>>, uri: Uri) -> Response {
    let request_id = query_param(&uri, "requestId").unwrap_or_default();
    let now = Instant::now();
    super::prune_expired_pending(&inner);

    let body = {
        let mut state = lock_state(&inner);
        prune_resolved(&mut state.resolved, now);

        if request_id.is_empty() {
            json!({ "status": "expired" })
        } else if state.pending.iter().any(|request| request.id == request_id) {
            json!({ "status": "pending" })
        } else if let Some(resolved) = state.resolved.get(&request_id) {
            match &resolved.outcome {
                ResolvedOutcome::Approved {
                    token,
                    device_id,
                    device_name,
                } => json!({
                    "status": "approved",
                    "deviceToken": token,
                    "device": { "id": device_id, "name": device_name },
                    "platform": platform_name()
                }),
                ResolvedOutcome::Denied => json!({ "status": "denied" }),
            }
        } else {
            json!({ "status": "expired" })
        }
    };

    (StatusCode::OK, Json(body)).into_response()
}

async fn session_handler(State(inner): State<Arc<Inner>>, headers: HeaderMap) -> Response {
    let Some(token) = bearer_token(&headers) else {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "unauthorized",
            "Missing device token",
        );
    };

    let now_ms = config::now_epoch_ms();
    let mut expired_remembered = false;
    let (response, auth) = {
        let mut state = lock_state(&inner);
        let timeout_ms = state.device_idle_timeout_ms;
        let remembered_index = state
            .config
            .devices
            .iter()
            .position(|device| ct_eq(&device.token, token));

        if let Some(index) = remembered_index {
            if super::device_idle_expired(
                state.config.devices[index].last_seen_ms,
                now_ms,
                timeout_ms,
            ) {
                state.config.devices.remove(index);
                expired_remembered = true;
                (
                    json_error(
                        StatusCode::UNAUTHORIZED,
                        "unauthorized",
                        "Invalid device token",
                    ),
                    None,
                )
            } else if state.config.remember_devices {
                let device = &mut state.config.devices[index];
                let (should_persist, changed) = touch_last_seen(
                    &mut device.last_seen_ms,
                    &mut device.last_seen_persisted_ms,
                    now_ms,
                );
                let body = json!({
                    "authorized": true,
                    "device": { "id": device.id, "name": device.name },
                    "remembered": true,
                    "platform": platform_name()
                });
                let auth = MessageAuth {
                    device_id: device.id.clone(),
                    device_name: device.name.clone(),
                    should_persist,
                    changed,
                };
                ((StatusCode::OK, Json(body)).into_response(), Some(auth))
            } else {
                (
                    json_error(
                        StatusCode::UNAUTHORIZED,
                        "reapproval_required",
                        "Device must be approved again",
                    ),
                    None,
                )
            }
        } else {
            let ephemeral_key = state
                .ephemeral
                .keys()
                .find(|key| ct_eq(key.as_str(), token))
                .cloned();
            let (code, message) = match ephemeral_key {
                Some(key) => {
                    if state.ephemeral.get(&key).is_some_and(|session| {
                        super::device_idle_expired(session.last_seen_ms, now_ms, timeout_ms)
                    }) {
                        state.ephemeral.remove(&key);
                        ("unauthorized", "Invalid device token")
                    } else {
                        ("reapproval_required", "Session token requires reapproval")
                    }
                }
                None => ("unauthorized", "Invalid device token"),
            };
            (json_error(StatusCode::UNAUTHORIZED, code, message), None)
        }
    };

    if expired_remembered {
        persist_config(&inner);
        wake(&inner);
    }
    if let Some(auth) = auth {
        apply_auth_side_effects(&inner, &auth);
    }
    response
}

struct MessageAuth {
    device_id: String,
    device_name: String,
    should_persist: bool,
    changed: bool,
}

/// Advances `last_seen_ms` and returns `(should_persist, changed)`. Persistence is tracked
/// against the last persisted timestamp, so active devices write at most once per 2 hours.
fn touch_last_seen(
    last_seen_ms: &mut u64,
    last_seen_persisted_ms: &mut u64,
    now_ms: u64,
) -> (bool, bool) {
    let previous = *last_seen_ms;
    if now_ms > previous {
        *last_seen_ms = now_ms;
    }
    let changed = *last_seen_ms != previous;
    let should_persist = *last_seen_persisted_ms == 0
        || now_ms.saturating_sub(*last_seen_persisted_ms) >= LAST_SEEN_PERSIST_INTERVAL_MS;
    if should_persist {
        *last_seen_persisted_ms = now_ms;
    }
    (should_persist, changed)
}

fn touch_ephemeral_last_seen(last_seen_ms: &mut u64, now_ms: u64) -> bool {
    let previous = *last_seen_ms;
    if now_ms > previous {
        *last_seen_ms = now_ms;
    }
    *last_seen_ms != previous
}

fn apply_auth_side_effects(inner: &Inner, auth: &MessageAuth) {
    if auth.should_persist {
        persist_config(inner);
    }
    if auth.changed {
        wake(inner);
    }
}

fn authorize_messages(inner: &Inner, token: &str) -> Option<MessageAuth> {
    let now_ms = config::now_epoch_ms();
    let mut state = lock_state(inner);
    let timeout_ms = state.device_idle_timeout_ms;
    let mut expired_remembered = false;

    if state.config.remember_devices {
        let remembered = state
            .config
            .devices
            .iter()
            .position(|device| ct_eq(&device.token, token));
        if let Some(index) = remembered {
            if super::device_idle_expired(
                state.config.devices[index].last_seen_ms,
                now_ms,
                timeout_ms,
            ) {
                state.config.devices.remove(index);
                expired_remembered = true;
            } else {
                let device = &mut state.config.devices[index];
                let (should_persist, changed) = touch_last_seen(
                    &mut device.last_seen_ms,
                    &mut device.last_seen_persisted_ms,
                    now_ms,
                );
                return Some(MessageAuth {
                    device_id: device.id.clone(),
                    device_name: device.name.clone(),
                    should_persist,
                    changed,
                });
            }
        }
    }

    if expired_remembered {
        drop(state);
        persist_config(inner);
        wake(inner);
        return None;
    }

    let found_key = state
        .ephemeral
        .keys()
        .find(|key| ct_eq(key.as_str(), token))
        .cloned();
    if let Some(key) = found_key {
        let expired = state.ephemeral.get(&key).is_some_and(|session| {
            super::device_idle_expired(session.last_seen_ms, now_ms, timeout_ms)
        });
        if expired {
            state.ephemeral.remove(&key);
            return None;
        }
        if let Some(session) = state.ephemeral.get_mut(&key) {
            let changed = touch_ephemeral_last_seen(&mut session.last_seen_ms, now_ms);
            return Some(MessageAuth {
                device_id: session.device_id.clone(),
                device_name: session.name.clone(),
                should_persist: false,
                changed,
            });
        }
    }

    None
}

fn authorize_api_device(inner: &Inner, headers: &HeaderMap) -> Result<(), Response> {
    let Some(token) = bearer_token(headers) else {
        return Err(json_error(
            StatusCode::UNAUTHORIZED,
            "unauthorized",
            "Missing device token",
        ));
    };
    let Some(auth) = authorize_messages(inner, token) else {
        return Err(json_error(
            StatusCode::UNAUTHORIZED,
            "unauthorized",
            "Invalid device token",
        ));
    };
    apply_auth_side_effects(inner, &auth);
    Ok(())
}

async fn list_themes(State(inner): State<Arc<Inner>>, headers: HeaderMap) -> Response {
    if let Err(response) = authorize_api_device(&inner, &headers) {
        return response;
    }
    // Custom themes may have been added/removed while the app was running; refresh before
    // serving the picker so phone and desktop see the same set.
    refresh_themes_inner(&inner);
    let (themes, selected_theme) = {
        let state = lock_state(&inner);
        let themes: Vec<Value> = state
            .themes
            .iter()
            .map(|theme| {
                json!({
                    "id": theme.view.id,
                    "nameZh": theme.view.name_zh,
                    "nameEn": theme.view.name_en,
                    "builtin": theme.view.builtin,
                })
            })
            .collect();
        (themes, state.config.selected_theme.clone())
    };
    (
        StatusCode::OK,
        Json(json!({ "themes": themes, "selectedTheme": selected_theme })),
    )
        .into_response()
}

async fn select_theme(
    State(inner): State<Arc<Inner>>,
    headers: HeaderMap,
    body: Result<Json<Value>, JsonRejection>,
) -> Response {
    if let Err(response) = authorize_api_device(&inner, &headers) {
        return response;
    }
    let map = match parse_json_map(body) {
        Ok(map) => map,
        Err(response) => return response,
    };
    let theme_id = match map.get("themeId").and_then(Value::as_str) {
        Some(value) if !value.is_empty() && value.len() <= 128 => value.to_string(),
        _ => {
            return json_error(
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "themeId must be a non-empty string of at most 128 bytes",
            );
        }
    };
    refresh_themes_inner(&inner);
    match select_theme_inner(&inner, &theme_id) {
        Ok(()) => (
            StatusCode::OK,
            Json(json!({ "ok": true, "selectedTheme": theme_id })),
        )
            .into_response(),
        Err(_) => json_error(StatusCode::BAD_REQUEST, "invalid_theme", "Unknown theme"),
    }
}

fn message_response(record: MessageRecord) -> Response {
    let ok = record.status == "delivered";
    let body = if ok {
        json!({ "ok": true, "message": record })
    } else {
        let code = record
            .error
            .clone()
            .unwrap_or_else(|| "internal".to_string());
        let message = failure_message(&code).to_string();
        json!({
            "ok": false,
            "code": code,
            "error": message,
            "message": record
        })
    };
    (StatusCode::OK, Json(body)).into_response()
}

async fn send_message(
    State(inner): State<Arc<Inner>>,
    headers: HeaderMap,
    body: Result<Json<Value>, JsonRejection>,
) -> Response {
    let Some(token) = bearer_token(&headers).map(str::to_string) else {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "unauthorized",
            "Missing device token",
        );
    };
    let Some(auth) = authorize_messages(&inner, &token) else {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "unauthorized",
            "Invalid device token",
        );
    };
    apply_auth_side_effects(&inner, &auth);

    let map = match parse_json_map(body) {
        Ok(map) => map,
        Err(response) => return response,
    };

    let client_id = match map.get("clientId").and_then(Value::as_str) {
        Some(value) if valid_client_id(value) => value.to_string(),
        _ => {
            return json_error(
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "clientId must be 1-128 characters",
            );
        }
    };

    let Some(raw_text) = map.get("text").and_then(Value::as_str) else {
        return json_error(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "text must be a string",
        );
    };
    let normalized = raw_text.replace("\r\n", "\n");
    let text = normalized.trim();
    if text.is_empty() {
        return json_error(
            StatusCode::BAD_REQUEST,
            "empty_text",
            "Message text is empty",
        );
    }
    let source = match map.get("source") {
        None | Some(Value::Null) => "text",
        Some(Value::String(value)) if value == "text" || value == "dictation" => value.as_str(),
        _ => {
            return json_error(
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "source must be text or dictation",
            );
        }
    };

    let suffix = match map.get("suffix") {
        Some(Value::String(value)) => match PasteSuffix::parse(value) {
            Some(suffix) => suffix,
            None => {
                return json_error(
                    StatusCode::BAD_REQUEST,
                    "invalid_request",
                    "suffix must be none, enter or alt_enter",
                );
            }
        },
        Some(Value::Null) | None => match map.get("autoEnter") {
            None | Some(Value::Null) => PasteSuffix::None,
            Some(Value::Bool(true)) => PasteSuffix::Enter,
            Some(Value::Bool(false)) => PasteSuffix::None,
            Some(_) => {
                return json_error(
                    StatusCode::BAD_REQUEST,
                    "invalid_request",
                    "autoEnter must be a boolean",
                );
            }
        },
        Some(_) => {
            return json_error(
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "suffix must be none, enter or alt_enter",
            );
        }
    };

    let pending = PendingMessage {
        auth,
        client_id,
        text: text.to_string(),
        source: source.to_string(),
        suffix,
    };
    let (reply_tx, reply_rx) = tokio::sync::oneshot::channel();
    let task_inner = inner.clone();
    tokio::spawn(async move {
        let permit = match task_inner.send_gate.clone().acquire_owned().await {
            Ok(permit) => permit,
            Err(_) => {
                let _ = reply_tx.send(json_error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "internal",
                    "Send queue is unavailable",
                ));
                return;
            }
        };
        let response = finish_message(task_inner, pending).await;
        drop(permit);
        let _ = reply_tx.send(response);
    });
    match reply_rx.await {
        Ok(response) => response,
        Err(_) => json_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "internal",
            "Send task did not complete",
        ),
    }
}

struct PendingMessage {
    auth: MessageAuth,
    client_id: String,
    text: String,
    source: String,
    suffix: PasteSuffix,
}

async fn finish_message(inner: Arc<Inner>, pending: PendingMessage) -> Response {
    let existing = match inner
        .history
        .find_by_client(&pending.auth.device_id, &pending.client_id)
    {
        Ok(record) => record,
        Err(error) => {
            tracing::warn!("failed to look up idempotent message: {error}");
            return json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal",
                "History storage is unavailable",
            );
        }
    };
    if let Some(record) = existing {
        return message_response(record);
    }

    let started = Instant::now();
    let paster = inner.paster.clone();
    let paste_text = pending.text.clone();
    let suffix = pending.suffix;
    let paste_result = tokio::task::spawn_blocking(move || paster.paste(&paste_text, suffix)).await;
    let latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);

    let (status, error, error_detail) = match paste_result {
        Ok(Ok(())) => ("delivered".to_string(), None, None),
        Ok(Err(failure)) => (
            "failed".to_string(),
            Some(failure.code.to_string()),
            failure.detail,
        ),
        Err(join_error) => {
            tracing::warn!("paste task did not complete: {join_error}");
            (
                "failed".to_string(),
                Some("internal".to_string()),
                Some("Paste task failed".to_string()),
            )
        }
    };

    let record = MessageRecord {
        id: config::generate_message_id(),
        client_id: pending.client_id,
        text: pending.text,
        source: pending.source,
        created_at: config::now_epoch_ms(),
        status,
        error,
        error_detail,
        latency_ms,
        device_id: pending.auth.device_id,
        device_name: pending.auth.device_name,
    };

    if let Err(error) = inner.history.insert(&record) {
        tracing::warn!("failed to store message history: {error}");
    }
    wake(&inner);

    message_response(record)
}

async fn send_key_chord(
    State(inner): State<Arc<Inner>>,
    headers: HeaderMap,
    body: Result<Json<Value>, JsonRejection>,
) -> Response {
    if let Err(response) = authorize_api_device(&inner, &headers) {
        return response;
    }
    let map = match parse_json_map(body) {
        Ok(map) => map,
        Err(response) => return response,
    };
    let chord = match keys::KeyChord::parse(&map) {
        Ok(chord) => chord,
        Err(message) => {
            return json_error(StatusCode::BAD_REQUEST, "invalid_request", message);
        }
    };

    let permit = match inner.send_gate.clone().acquire_owned().await {
        Ok(permit) => permit,
        Err(_) => {
            return json_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "internal",
                "Send queue is unavailable",
            );
        }
    };
    let paster = inner.paster.clone();
    let result = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        paster.send_key(&chord)
    })
    .await;
    match result {
        Ok(Ok(())) => (StatusCode::OK, Json(json!({ "ok": true }))).into_response(),
        Ok(Err(failure)) => {
            let code = failure.code;
            let error = failure_message(code);
            let mut body = json!({ "ok": false, "code": code, "error": error });
            if let Some(detail) = failure.detail {
                body["errorDetail"] = Value::String(detail);
            }
            (StatusCode::OK, Json(body)).into_response()
        }
        Err(join_error) => {
            tracing::warn!("key simulation task did not complete: {join_error}");
            json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal",
                "Key simulation task failed",
            )
        }
    }
}

async fn delete_message(
    State(inner): State<Arc<Inner>>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    if let Err(response) = authorize_api_device(&inner, &headers) {
        return response;
    }

    let id_count = id.chars().count();
    if !(1..=128).contains(&id_count) || id.chars().any(char::is_control) {
        return json_error(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "Invalid message id",
        );
    }
    match inner.history.delete(&id) {
        Ok(_) => (StatusCode::OK, Json(json!({ "ok": true }))).into_response(),
        Err(error) => {
            tracing::warn!("failed to delete message history: {error}");
            json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal",
                "History storage is unavailable",
            )
        }
    }
}

async fn list_messages(State(inner): State<Arc<Inner>>, headers: HeaderMap, uri: Uri) -> Response {
    if let Err(response) = authorize_api_device(&inner, &headers) {
        return response;
    }

    let limit = match query_param(&uri, "limit") {
        Some(raw) => match raw.parse::<usize>() {
            Ok(value) if (1..=100).contains(&value) => value,
            _ => {
                return json_error(
                    StatusCode::BAD_REQUEST,
                    "invalid_request",
                    "limit must be an integer between 1 and 100",
                );
            }
        },
        None => 30,
    };
    let before = query_param(&uri, "before").filter(|value| !value.is_empty());

    let (messages, has_more) = match inner.history.list(before.as_deref(), limit) {
        Ok(result) => result,
        Err(error) => {
            tracing::warn!("failed to read message history: {error}");
            return json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal",
                "History storage is unavailable",
            );
        }
    };

    (
        StatusCode::OK,
        Json(json!({ "messages": messages, "hasMore": has_more })),
    )
        .into_response()
}

fn serve_static(inner: &Inner, uri: &Uri, head_only: bool) -> Response {
    let Some(decoded) = themes::percent_decode(uri.path()) else {
        return not_found_static();
    };
    let Some(rest) = decoded.strip_prefix('/') else {
        return not_found_static();
    };
    let rel = if rest.is_empty() { "index.html" } else { rest };
    if !themes::validate_theme_rel(rel) {
        return not_found_static();
    }

    let entry = {
        let state = lock_state(inner);
        let selected = state.config.selected_theme.as_str();
        state
            .themes
            .iter()
            .find(|theme| theme.view.id == selected)
            .cloned()
    };
    let Some(entry) = entry else {
        return not_found_static();
    };
    let Some(asset) = themes::load_asset(&entry, rel) else {
        return not_found_static();
    };

    // Theme files are served at theme-independent URLs (`/style.css`, `/app.js`, ...), so
    // caching them would mix a previously selected theme's JS/CSS with the new theme's HTML.
    let cache_control = if asset.no_store {
        "no-store"
    } else {
        "no-cache"
    };
    let builder = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, asset.content_type)
        .header(header::CACHE_CONTROL, cache_control)
        .header("x-content-type-options", "nosniff")
        .header("content-security-policy", THEME_CSP)
        .header("x-frame-options", "DENY")
        .header("referrer-policy", "no-referrer");
    let body = if head_only {
        Body::empty()
    } else {
        Body::from(match asset.bytes {
            Cow::Borrowed(slice) => Bytes::from_static(slice),
            Cow::Owned(owned) => Bytes::from(owned),
        })
    };
    match builder.body(body) {
        Ok(response) => response,
        Err(_) => not_found_static(),
    }
}

async fn fallback_handler(State(inner): State<Arc<Inner>>, method: Method, uri: Uri) -> Response {
    let path = uri.path();
    if path == "/api" || path.starts_with("/api/") {
        return json_error(StatusCode::NOT_FOUND, "not_found", "Unknown API endpoint");
    }
    if method == Method::GET || method == Method::HEAD {
        serve_static(&inner, &uri, method == Method::HEAD)
    } else {
        not_found_static()
    }
}

async fn method_not_allowed() -> Response {
    json_error(
        StatusCode::METHOD_NOT_ALLOWED,
        "method_not_allowed",
        "Method not allowed",
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lan_filter_allows_only_private_loopback_link_local_and_cgnat() {
        for allowed in [
            "127.0.0.1",
            "127.10.20.30",
            "10.0.0.1",
            "10.255.255.254",
            "172.16.0.1",
            "172.31.255.254",
            "192.168.0.1",
            "169.254.1.2",
            "100.64.0.1",
            "100.127.255.254",
            "::1",
            "fc00::1",
            "fd12:3456::1",
            "fe80::1",
            "::ffff:192.168.1.2",
        ] {
            let ip: IpAddr = allowed.parse().unwrap();
            assert!(is_lan_or_loopback(ip), "{allowed} should be allowed");
        }
        for denied in [
            "8.8.8.8",
            "1.1.1.1",
            "100.63.255.255",
            "100.128.0.1",
            "172.15.255.255",
            "172.32.0.1",
            "192.169.0.1",
            "169.253.0.1",
            "2606:4700:4700::1111",
        ] {
            let ip: IpAddr = denied.parse().unwrap();
            assert!(!is_lan_or_loopback(ip), "{denied} should be dropped");
        }
    }

    #[test]
    fn theme_csp_matches_the_agreed_policy_literal() {
        assert_eq!(
            THEME_CSP,
            "default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
        );
    }

    #[test]
    fn last_seen_persistence_is_throttled_by_last_persisted_time() {
        let hour = 60 * 60 * 1000u64;
        let mut last_seen = 0u64;
        let mut persisted = 0u64;

        let (should_persist, changed) = touch_last_seen(&mut last_seen, &mut persisted, 10 * hour);
        assert!(should_persist);
        assert!(changed);
        assert_eq!(last_seen, 10 * hour);
        assert_eq!(persisted, 10 * hour);

        // A request one second later must not rewrite config.
        let (should_persist, changed) =
            touch_last_seen(&mut last_seen, &mut persisted, 10 * hour + 1_000);
        assert!(!should_persist);
        assert!(changed);
        assert_eq!(last_seen, 10 * hour + 1_000);
        assert_eq!(persisted, 10 * hour);

        // Still inside the two-hour window: in-memory time advances, nothing persists.
        let (should_persist, changed) =
            touch_last_seen(&mut last_seen, &mut persisted, 11 * hour + 59 * 60 * 1000);
        assert!(!should_persist);
        assert!(changed);
        assert_eq!(persisted, 10 * hour);

        // Two hours after the last persistence, write the latest activity once.
        let (should_persist, changed) = touch_last_seen(&mut last_seen, &mut persisted, 12 * hour);
        assert!(should_persist);
        assert!(changed);
        assert_eq!(last_seen, 12 * hour);
        assert_eq!(persisted, 12 * hour);
    }
}
