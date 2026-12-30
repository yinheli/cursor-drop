use std::borrow::Cow;
use std::io;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::pin::Pin;
use std::sync::Arc;
use std::sync::mpsc;
use std::task::{Context, Poll};
use std::time::{Duration, Instant};

use axum::Json;
use axum::Router;
use axum::extract::rejection::JsonRejection;
use axum::extract::{ConnectInfo, Path, State};
use axum::http::{HeaderMap, StatusCode, Uri, header};
use axum::middleware;
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::serve::{Listener, ListenerExt};
use serde_json::{Value, json};
use tokio::io::{AsyncRead, AsyncWrite, ReadBuf};
use tokio::net::{TcpListener, TcpStream};
use tokio::runtime::Runtime;
use tokio::sync::Semaphore;
use tokio::task::{JoinHandle, JoinSet};
use tokio_rustls::TlsAcceptor;
use tokio_rustls::server::TlsStream;

use super::action::failure_message;
use super::assets;
use super::config;
use super::devices;
use super::history::MessageRecord;
use super::http::json_error;
use super::input_session;
use super::keys;
use super::paste::PasteSuffix;
use super::quick_actions;
use super::web;
use super::{
    Inner, Lang, ResolvedOutcome, ResolvedPair, lock_state, platform_name, refresh_themes_inner,
    select_theme_inner, set_quick_actions_inner, wake,
};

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

    pub(crate) fn stop(self) {
        self.task.abort();
        let _ = self.released.recv_timeout(Duration::from_secs(1));
    }
}

const TLS_HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_TLS_HANDSHAKES: usize = 32;
const TLS_CONNECTION_QUEUE: usize = 32;
const TLS_SHUTDOWN_TIMEOUT: Duration = Duration::from_secs(1);

/// Ensures a server-side TLS connection that is dropped without an explicit
/// `poll_shutdown` (notably WebSocket upgrades) still sends `close_notify`.
struct TlsConnection {
    stream: Option<TlsStream<TcpStream>>,
    shutdown_complete: bool,
}

impl TlsConnection {
    fn new(stream: TlsStream<TcpStream>) -> Self {
        Self {
            stream: Some(stream),
            shutdown_complete: false,
        }
    }
}

impl AsyncRead for TlsConnection {
    fn poll_read(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        match self.stream.as_mut() {
            Some(stream) => Pin::new(stream).poll_read(cx, buf),
            None => Poll::Ready(Ok(())),
        }
    }
}

impl AsyncWrite for TlsConnection {
    fn poll_write(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &[u8],
    ) -> Poll<io::Result<usize>> {
        match self.stream.as_mut() {
            Some(stream) => Pin::new(stream).poll_write(cx, buf),
            None => Poll::Ready(Err(io::ErrorKind::NotConnected.into())),
        }
    }

    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        match self.stream.as_mut() {
            Some(stream) => Pin::new(stream).poll_flush(cx),
            None => Poll::Ready(Ok(())),
        }
    }

    fn poll_shutdown(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        let this = self.get_mut();
        let Some(stream) = this.stream.as_mut() else {
            return Poll::Ready(Ok(()));
        };
        let result = Pin::new(stream).poll_shutdown(cx);
        if matches!(result, Poll::Ready(Ok(()))) {
            this.shutdown_complete = true;
        }
        result
    }
}

impl Drop for TlsConnection {
    fn drop(&mut self) {
        if self.shutdown_complete {
            return;
        }
        let Some(mut stream) = self.stream.take() else {
            return;
        };
        let Ok(handle) = tokio::runtime::Handle::try_current() else {
            return;
        };
        handle.spawn(async move {
            use tokio::io::AsyncWriteExt;
            let _ = tokio::time::timeout(TLS_SHUTDOWN_TIMEOUT, stream.shutdown()).await;
        });
    }
}

struct TlsListener {
    receiver: tokio::sync::mpsc::Receiver<(TlsConnection, SocketAddr)>,
    local_addr: SocketAddr,
    driver: JoinHandle<()>,
}

impl TlsListener {
    fn new(
        receiver: tokio::sync::mpsc::Receiver<(TlsConnection, SocketAddr)>,
        local_addr: SocketAddr,
        driver: JoinHandle<()>,
    ) -> Self {
        Self {
            receiver,
            local_addr,
            driver,
        }
    }
}

impl Drop for TlsListener {
    fn drop(&mut self) {
        self.driver.abort();
    }
}

struct DriverRelease(Option<mpsc::Sender<()>>);

impl Drop for DriverRelease {
    fn drop(&mut self) {
        if let Some(tx) = self.0.take() {
            let _ = tx.send(());
        }
    }
}

impl Listener for TlsListener {
    type Io = TlsConnection;
    type Addr = SocketAddr;

    async fn accept(&mut self) -> (Self::Io, Self::Addr) {
        match self.receiver.recv().await {
            Some(connection) => connection,
            None => std::future::pending::<(Self::Io, Self::Addr)>().await,
        }
    }

    fn local_addr(&self) -> io::Result<Self::Addr> {
        Ok(self.local_addr)
    }
}

async fn accept_tls_loop(
    listener: TcpListener,
    acceptor: TlsAcceptor,
    handshake_slots: Arc<Semaphore>,
    sender: tokio::sync::mpsc::Sender<(TlsConnection, SocketAddr)>,
    release: DriverRelease,
) {
    // Keep both as body locals in this order: on cancellation, Rust drops them
    // in reverse declaration order, so the listener closes before `_release`
    // notifies `ServerHandle::stop` (and handshake tasks abort first).
    let _release = release;
    let listener = listener;
    let mut handshake_tasks = JoinSet::new();
    loop {
        while handshake_tasks.try_join_next().is_some() {}
        let (stream, peer) = match listener.accept().await {
            Ok(connection) => connection,
            Err(error) => {
                tracing::warn!("HTTPS accept error: {error}");
                tokio::time::sleep(Duration::from_millis(50)).await;
                continue;
            }
        };
        if !is_lan_or_loopback(peer.ip()) {
            tracing::debug!("dropped HTTPS connection from non-LAN peer {peer}");
            drop(stream);
            continue;
        }
        let Ok(permit) = handshake_slots.clone().try_acquire_owned() else {
            tracing::debug!("dropped HTTPS connection: TLS handshake limit reached");
            drop(stream);
            continue;
        };
        let acceptor = acceptor.clone();
        let sender = sender.clone();
        handshake_tasks.spawn(async move {
            let _permit = permit;
            let _ = stream.set_nodelay(true);
            match tokio::time::timeout(TLS_HANDSHAKE_TIMEOUT, acceptor.accept(stream)).await {
                Ok(Ok(stream)) => {
                    let connection = TlsConnection::new(stream);
                    if sender.send((connection, peer)).await.is_err() {
                        tracing::debug!("HTTPS connection dropped while server is stopping");
                    }
                }
                Ok(Err(error)) => {
                    tracing::debug!("TLS handshake failed from {peer}: {error}");
                }
                Err(_) => {
                    tracing::debug!("TLS handshake timed out from {peer}");
                }
            }
        });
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
    let local_addr = listener.local_addr()?;
    let acceptor = TlsAcceptor::from(inner.tls.config.clone());

    let app = build_router(inner.clone());
    let (release_tx, released) = mpsc::channel::<()>();

    let task = runtime.spawn(async move {
        let (sender, receiver) =
            tokio::sync::mpsc::channel::<(TlsConnection, SocketAddr)>(TLS_CONNECTION_QUEUE);
        let handshakes = Arc::new(Semaphore::new(MAX_TLS_HANDSHAKES));
        let driver = tokio::spawn(accept_tls_loop(
            listener,
            acceptor,
            handshakes,
            sender,
            DriverRelease(Some(release_tx)),
        ));
        // axum only implements `Connected` (needed for `ConnectInfo`) for `TapIo` listeners.
        let listener = TlsListener::new(receiver, local_addr, driver).tap_io(|_| {});
        let result = axum::serve(
            listener,
            app.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .await;
        if let Err(error) = result {
            tracing::warn!("HTTPS server task ended with error: {error}");
        }
    });

    Ok(ServerHandle { task, released })
}

fn build_router(inner: Arc<Inner>) -> Router {
    Router::new()
        .route("/", get(web::root_handler))
        .route("/api/pair/request", post(pair_request))
        .route("/api/pair/status", get(pair_status))
        .route("/api/session", get(session_handler))
        .route("/api/messages", get(list_messages).post(send_message))
        .route("/api/messages/{id}", delete(delete_message))
        .route("/api/stats", get(stats_handler))
        .route("/api/ping", get(ping_handler))
        .route("/api/keys", post(send_key_chord))
        .route("/api/agents/action", post(agent_action))
        .route("/api/windows/action", post(window_action))
        .route("/api/windows/pin", post(window_pin))
        .route("/api/input", get(input_session::input_socket))
        .route("/api/events", get(super::focus::events_handler))
        .route(
            "/api/windows/events",
            get(super::focus::windows_events_handler),
        )
        .route("/api/themes", get(list_themes))
        .route("/api/theme", post(select_theme))
        .route(
            "/api/quick-actions",
            get(get_quick_actions).put(put_quick_actions),
        )
        .fallback(web::fallback_handler)
        .method_not_allowed_fallback(web::method_not_allowed)
        .layer(middleware::from_fn(web::origin_guard))
        .with_state(inner)
}

fn decode_query_component(raw: &str) -> Option<String> {
    let replaced = if raw.contains('+') {
        Cow::Owned(raw.replace('+', " "))
    } else {
        Cow::Borrowed(raw)
    };
    assets::percent_decode(&replaced).map(Cow::into_owned)
}

pub(crate) fn query_param(uri: &Uri, key: &str) -> Option<String> {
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

pub(crate) fn bearer_token(headers: &HeaderMap) -> Option<&str> {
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
    let value = body.map_err(|rejection| {
        let status = rejection.into_response().status();
        if status == StatusCode::PAYLOAD_TOO_LARGE {
            json_error(status, "payload_too_large", "Request body is too large")
        } else {
            json_error(
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "Invalid JSON request body",
            )
        }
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

    match devices::register_pending_request(
        &inner,
        device_id,
        device_name,
        ip,
        provided_token,
        created_at_ms,
    ) {
        Ok(request_id) => (
            StatusCode::OK,
            Json(json!({ "status": "pending", "requestId": request_id })),
        )
            .into_response(),
        Err(devices::RegisterPendingError::InvalidToken) => json_error(
            StatusCode::FORBIDDEN,
            "invalid_pair_token",
            "Invalid pairing token",
        ),
        Err(devices::RegisterPendingError::TooManyPending) => json_error(
            StatusCode::TOO_MANY_REQUESTS,
            "too_many_pending",
            "Too many pending connection requests; resolve them on the computer first",
        ),
    }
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

async fn ping_handler(State(inner): State<Arc<Inner>>, headers: HeaderMap) -> Response {
    if let Err(response) = authorize_api_device(&inner, &headers) {
        return response;
    }
    (
        StatusCode::OK,
        Json(json!({ "ok": true, "serverTimeMs": config::now_epoch_ms() })),
    )
        .into_response()
}

async fn session_handler(State(inner): State<Arc<Inner>>, headers: HeaderMap) -> Response {
    let Some(token) = bearer_token(&headers) else {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "unauthorized",
            "Missing device token",
        );
    };
    match devices::authenticate_session(&inner, token) {
        devices::SessionAuth::Authorized(identity) => {
            let body = json!({
                "authorized": true,
                "device": { "id": identity.device_id, "name": identity.device_name },
                "remembered": true,
                "platform": platform_name()
            });
            (StatusCode::OK, Json(body)).into_response()
        }
        devices::SessionAuth::ReapprovalRequired => json_error(
            StatusCode::UNAUTHORIZED,
            "reapproval_required",
            "Device must be approved again",
        ),
        devices::SessionAuth::SessionReapprovalRequired => json_error(
            StatusCode::UNAUTHORIZED,
            "reapproval_required",
            "Session token requires reapproval",
        ),
        devices::SessionAuth::Invalid => json_error(
            StatusCode::UNAUTHORIZED,
            "unauthorized",
            "Invalid device token",
        ),
    }
}

fn authorize_api_device(inner: &Inner, headers: &HeaderMap) -> Result<(), Response> {
    let Some(token) = bearer_token(headers) else {
        return Err(json_error(
            StatusCode::UNAUTHORIZED,
            "unauthorized",
            "Missing device token",
        ));
    };
    if devices::authenticate_device(inner, token).is_none() {
        return Err(json_error(
            StatusCode::UNAUTHORIZED,
            "unauthorized",
            "Invalid device token",
        ));
    }
    Ok(())
}

async fn list_themes(State(inner): State<Arc<Inner>>, headers: HeaderMap) -> Response {
    if let Err(response) = authorize_api_device(&inner, &headers) {
        return response;
    }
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

async fn get_quick_actions(State(inner): State<Arc<Inner>>, headers: HeaderMap) -> Response {
    if let Err(response) = authorize_api_device(&inner, &headers) {
        return response;
    }
    let state = {
        let state = lock_state(&inner);
        state.config.quick_actions.clone()
    };
    (StatusCode::OK, Json(state)).into_response()
}

async fn put_quick_actions(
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
    let next = match quick_actions::validate_state(&Value::Object(map)) {
        Ok(state) => state,
        Err(message) => {
            return json_error(StatusCode::BAD_REQUEST, "invalid_request", &message);
        }
    };
    match set_quick_actions_inner(&inner, next.clone()) {
        Ok(()) => (StatusCode::OK, Json(next)).into_response(),
        Err(message) => json_error(StatusCode::INTERNAL_SERVER_ERROR, "internal", &message),
    }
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
    let Some(token) = bearer_token(&headers) else {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "unauthorized",
            "Missing device token",
        );
    };
    let Some(auth) = devices::authenticate_device(&inner, token) else {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "unauthorized",
            "Invalid device token",
        );
    };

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
    auth: devices::DeviceIdentity,
    client_id: String,
    text: String,
    source: String,
    suffix: PasteSuffix,
}

async fn finish_message(inner: Arc<Inner>, pending: PendingMessage) -> Response {
    let lookup = {
        let history_inner = Arc::clone(&inner);
        let device_id = pending.auth.device_id.clone();
        let client_id = pending.client_id.clone();
        tokio::task::spawn_blocking(move || {
            history_inner.history.find_by_client(&device_id, &client_id)
        })
        .await
    };
    let existing = match lookup {
        Ok(Ok(record)) => record,
        Ok(Err(error)) => {
            tracing::warn!("failed to look up idempotent message: {error}");
            return json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal",
                "History storage is unavailable",
            );
        }
        Err(join_error) => {
            tracing::warn!("history lookup task did not complete: {join_error}");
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
    let actions = inner.actions.clone();
    let paste_text = pending.text.clone();
    let suffix = pending.suffix;
    let paste_result =
        tokio::task::spawn_blocking(move || actions.paste(&paste_text, suffix)).await;
    let latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);

    let (status, error, error_detail) = match paste_result {
        Ok(Ok(())) => ("delivered".to_string(), None, None),
        Ok(Err(failure)) => (
            "failed".to_string(),
            Some(failure.code().to_string()),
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

    let store_inner = Arc::clone(&inner);
    let stored_record = record.clone();
    let stored =
        tokio::task::spawn_blocking(move || store_inner.history.insert(&stored_record)).await;
    match stored {
        Ok(Ok(())) => {}
        Ok(Err(error)) => tracing::warn!("failed to store message history: {error}"),
        Err(join_error) => tracing::warn!("history store task did not complete: {join_error}"),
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
    let actions = inner.actions.clone();
    let result = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        actions.send_key(&chord)
    })
    .await;
    match result {
        Ok(Ok(())) => (StatusCode::OK, Json(json!({ "ok": true }))).into_response(),
        Ok(Err(failure)) => {
            let code = failure.code();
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

async fn agent_action(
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
    if map.len() != 3 {
        return json_error(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "Agent action request must contain provider, id and action",
        );
    }
    let provider = map.get("provider").and_then(Value::as_str);
    let agent_id = map.get("id").and_then(Value::as_str);
    let action = map.get("action").and_then(Value::as_str);
    let (Some(provider), Some(agent_id), Some(action)) = (provider, agent_id, action) else {
        return json_error(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "Agent action request must contain provider, id and action",
        );
    };
    if !super::agents::valid_provider_id(provider) || !super::agents::valid_agent_id(agent_id) {
        return json_error(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "Invalid agent action request",
        );
    }
    let toggle_zoom = match action {
        "focus" => false,
        "toggle_zoom" => true,
        _ => {
            return json_error(
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "action must be focus or toggle_zoom",
            );
        }
    };

    let permit = match inner.send_gate.clone().acquire_owned().await {
        Ok(permit) => permit,
        Err(_) => {
            return json_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "internal",
                "Action queue is unavailable",
            );
        }
    };
    let actions = inner.actions.clone();
    let agents = inner.agents.clone();
    let provider = provider.to_string();
    let agent_id = agent_id.to_string();
    let result = tokio::task::spawn_blocking(
        move || -> Result<Result<(), super::agents::AgentFocusError>, super::action::ActionFailure> {
            let _permit = permit;
            actions.preflight()?;
            let outcome = if toggle_zoom {
                agents.toggle_zoom(&provider, &agent_id)
            } else {
                agents.focus(&provider, &agent_id)
            };
            Ok(outcome)
        },
    )
    .await;
    match result {
        Ok(Ok(Ok(()))) => {
            inner.agents.refresh();
            (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
        }
        Ok(Ok(Err(action_error))) => {
            let code = action_error.code();
            if code == "agent_not_found" {
                inner.agents.refresh();
            }
            let mut body = json!({
                "ok": false,
                "code": code,
                "error": action_error.message(),
            });
            if let Some(detail) = action_error.detail() {
                body["errorDetail"] = Value::String(detail.to_string());
            }
            (StatusCode::OK, Json(body)).into_response()
        }
        Ok(Err(failure)) => {
            let code = failure.code();
            let mut body = json!({
                "ok": false,
                "code": code,
                "error": failure_message(code),
            });
            if let Some(detail) = failure.detail {
                body["errorDetail"] = Value::String(detail);
            }
            (StatusCode::OK, Json(body)).into_response()
        }
        Err(join_error) => {
            tracing::warn!("agent action task did not complete: {join_error}");
            json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal",
                "Agent action task failed",
            )
        }
    }
}

async fn window_action(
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
    if map.len() != 2 {
        return json_error(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "Window action request must contain action and id",
        );
    }
    let action = map.get("action").and_then(Value::as_str);
    let id = map.get("id").and_then(Value::as_str);
    let (Some(action), Some(id)) = (action, id) else {
        return json_error(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "Window action request must contain action and id",
        );
    };
    if !super::windows::valid_window_id(id) {
        return json_error(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "Invalid window action request",
        );
    }
    let toggle_zoom = match action {
        "focus" => false,
        "toggle_zoom" => true,
        _ => {
            return json_error(
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "action must be focus or toggle_zoom",
            );
        }
    };

    let permit = match inner.send_gate.clone().acquire_owned().await {
        Ok(permit) => permit,
        Err(_) => {
            return json_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "internal",
                "Action queue is unavailable",
            );
        }
    };
    let actions = inner.actions.clone();
    let windows = inner.windows.clone();
    let id = id.to_string();
    let result = tokio::task::spawn_blocking(
        move || -> Result<Result<(), super::windows::WindowActionError>, super::action::ActionFailure> {
            let _permit = permit;
            if windows.is_locked() {
                return Ok(Err(super::windows::WindowActionError::Locked));
            }
            actions.preflight()?;
            let outcome = if toggle_zoom {
                windows.toggle_zoom(&id)
            } else {
                windows.focus(&id)
            };
            Ok(outcome)
        },
    )
    .await;
    match result {
        Ok(Ok(Ok(()))) => {
            inner.windows.refresh();
            (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
        }
        Ok(Ok(Err(error))) => {
            inner.windows.refresh();
            let code = error.code();
            let mut body = json!({
                "ok": false,
                "code": code,
                "error": error.message(),
            });
            if let Some(detail) = error.detail() {
                body["errorDetail"] = Value::String(detail.to_string());
            }
            (StatusCode::OK, Json(body)).into_response()
        }
        Ok(Err(failure)) => {
            let code = failure.code();
            let mut body = json!({
                "ok": false,
                "code": code,
                "error": failure_message(code),
            });
            if let Some(detail) = failure.detail {
                body["errorDetail"] = Value::String(detail);
            }
            (StatusCode::OK, Json(body)).into_response()
        }
        Err(join_error) => {
            tracing::warn!("window action task did not complete: {join_error}");
            json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal",
                "Window action task failed",
            )
        }
    }
}

async fn window_pin(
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
    if map.len() != 2 {
        return json_error(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "Window pin request must contain id and pinned",
        );
    }
    let window_id = map.get("id").and_then(Value::as_str);
    let pinned = map.get("pinned").and_then(Value::as_bool);
    let (Some(window_id), Some(pinned)) = (window_id, pinned) else {
        return json_error(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "Window pin request must contain id and pinned",
        );
    };
    if !super::windows::valid_window_id(window_id) {
        return json_error(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "Invalid window pin request",
        );
    }
    match inner.windows.set_pinned(window_id, pinned) {
        Ok(()) => (StatusCode::OK, Json(json!({ "ok": true }))).into_response(),
        Err(error) => {
            let code = error.code();
            (
                StatusCode::OK,
                Json(json!({
                    "ok": false,
                    "code": code,
                    "error": error.message(),
                })),
            )
                .into_response()
        }
    }
}

async fn stats_handler(State(inner): State<Arc<Inner>>, headers: HeaderMap, uri: Uri) -> Response {
    if let Err(response) = authorize_api_device(&inner, &headers) {
        return response;
    }
    let Some(from_raw) = query_param(&uri, "from") else {
        return json_error(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "from must be a comma-separated list of 1-4 non-negative epoch millisecond timestamps",
        );
    };
    let mut range_froms = Vec::new();
    for part in from_raw.split(',') {
        if range_froms.len() == 4 {
            return json_error(
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "from must be a comma-separated list of 1-4 non-negative epoch millisecond timestamps",
            );
        }
        let Ok(value) = part.parse::<u64>() else {
            return json_error(
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "from must be a comma-separated list of 1-4 non-negative epoch millisecond timestamps",
            );
        };
        if value > 4_102_444_800_000 {
            // Keep timestamps in a sane range (year 2100) so i64 window math cannot overflow.
            return json_error(
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "from timestamp is out of range",
            );
        }
        range_froms.push(value);
    }
    if range_froms.is_empty() {
        return json_error(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "from must be a comma-separated list of 1-4 non-negative epoch millisecond timestamps",
        );
    }
    let tz_mod = match query_param(&uri, "tzMod") {
        None => 0,
        Some(raw) => match raw.parse::<u64>() {
            Ok(value) if value <= 45 && value.is_multiple_of(15) => value,
            _ => {
                return json_error(
                    StatusCode::BAD_REQUEST,
                    "invalid_request",
                    "tzMod must be 0, 15, 30 or 45",
                );
            }
        },
    };
    let tz_mod_ms = tz_mod * 60 * 1000;
    let result =
        tokio::task::spawn_blocking(move || inner.history.stats(&range_froms, tz_mod_ms)).await;
    match result {
        Ok(Ok(stats)) => (StatusCode::OK, Json(stats)).into_response(),
        Ok(Err(error)) => {
            tracing::warn!("failed to read history stats: {error}");
            json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal",
                "History storage is unavailable",
            )
        }
        Err(join_error) => {
            tracing::warn!("stats task did not complete: {join_error}");
            json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal",
                "Stats task failed",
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
    let history_inner = Arc::clone(&inner);
    let deleted = tokio::task::spawn_blocking(move || history_inner.history.delete(&id)).await;
    match deleted {
        Ok(Ok(_)) => (StatusCode::OK, Json(json!({ "ok": true }))).into_response(),
        Ok(Err(error)) => {
            tracing::warn!("failed to delete message history: {error}");
            json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal",
                "History storage is unavailable",
            )
        }
        Err(join_error) => {
            tracing::warn!("history delete task did not complete: {join_error}");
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

    let history_inner = Arc::clone(&inner);
    let listed =
        tokio::task::spawn_blocking(move || history_inner.history.list(before.as_deref(), limit))
            .await;
    let (messages, has_more) = match listed {
        Ok(Ok(result)) => result,
        Ok(Err(error)) => {
            tracing::warn!("failed to read message history: {error}");
            return json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal",
                "History storage is unavailable",
            );
        }
        Err(join_error) => {
            tracing::warn!("history list task did not complete: {join_error}");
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
    fn last_seen_persistence_is_throttled_by_last_persisted_time() {
        let hour = 60 * 60 * 1000u64;
        let mut last_seen = 0u64;
        let mut persisted = 0u64;

        let (should_persist, changed) =
            super::devices::touch_last_seen(&mut last_seen, &mut persisted, 10 * hour);
        assert!(should_persist);
        assert!(changed);
        assert_eq!(last_seen, 10 * hour);
        assert_eq!(persisted, 10 * hour);

        let (should_persist, changed) =
            super::devices::touch_last_seen(&mut last_seen, &mut persisted, 10 * hour + 1_000);
        assert!(!should_persist);
        assert!(changed);
        assert_eq!(last_seen, 10 * hour + 1_000);
        assert_eq!(persisted, 10 * hour);

        let (should_persist, changed) = super::devices::touch_last_seen(
            &mut last_seen,
            &mut persisted,
            11 * hour + 59 * 60 * 1000,
        );
        assert!(!should_persist);
        assert!(changed);
        assert_eq!(persisted, 10 * hour);

        let (should_persist, changed) =
            super::devices::touch_last_seen(&mut last_seen, &mut persisted, 12 * hour);
        assert!(should_persist);
        assert!(changed);
        assert_eq!(last_seen, 12 * hour);
        assert_eq!(persisted, 12 * hour);
    }
}
