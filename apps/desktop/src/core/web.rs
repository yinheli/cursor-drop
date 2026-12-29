use std::borrow::Cow;

use axum::body::{Body, Bytes};
use axum::extract::{Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use std::sync::Arc;

use super::assets;
use super::http::json_error;
use super::{Inner, lock_state};

pub(crate) const THEME_CSP: &str = "default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

// WebKit needs an explicit wss:// host source: connect-src 'self' does not cover WebSocket.
pub(crate) fn theme_csp(host: Option<&str>) -> String {
    let Some(host) = host.and_then(csp_ws_host) else {
        return THEME_CSP.to_string();
    };
    THEME_CSP.replace(
        "connect-src 'self'",
        &format!("connect-src 'self' wss://{host}"),
    )
}

fn csp_ws_host(host: &str) -> Option<&str> {
    if host.is_empty() || host.len() > 255 {
        return None;
    }
    let valid = host.bytes().all(|byte| {
        byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b':' | b'[' | b']' | b'_')
    });
    valid.then_some(host)
}

fn request_csp(host: Option<&str>) -> HeaderValue {
    if host.and_then(csp_ws_host).is_none() {
        return HeaderValue::from_static(THEME_CSP);
    }
    theme_csp(host)
        .parse::<HeaderValue>()
        .unwrap_or_else(|_| HeaderValue::from_static(THEME_CSP))
}

fn not_found_static() -> Response {
    (
        StatusCode::NOT_FOUND,
        [(header::CONTENT_TYPE, "text/plain; charset=utf-8")],
        "Not Found",
    )
        .into_response()
}

fn strip_default_port(authority: &str) -> &str {
    authority.strip_suffix(":443").unwrap_or(authority)
}

pub(crate) fn origin_matches_host(origin: &str, host: &str) -> bool {
    let origin = origin.trim();
    if origin.eq_ignore_ascii_case("null") {
        return false;
    }
    let Some((scheme, authority)) = origin.split_once("://") else {
        return false;
    };
    if !scheme.eq_ignore_ascii_case("https") {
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
    let origin_authority = strip_default_port(authority);
    let host_authority = strip_default_port(host);
    origin_authority.eq_ignore_ascii_case(host_authority)
}

pub(crate) async fn origin_guard(request: Request, next: Next) -> Response {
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

pub(crate) async fn root_handler(
    State(inner): State<Arc<Inner>>,
    headers: HeaderMap,
    uri: Uri,
) -> Response {
    let host = headers
        .get(header::HOST)
        .and_then(|value| value.to_str().ok());
    serve_static(&inner, host, &uri, false)
}

fn serve_static(inner: &Inner, host: Option<&str>, uri: &Uri, head_only: bool) -> Response {
    let Some(decoded) = assets::percent_decode(uri.path()) else {
        return not_found_static();
    };
    let Some(rest) = decoded.strip_prefix('/') else {
        return not_found_static();
    };
    let rel = if rest.is_empty() { "index.html" } else { rest };
    if !assets::validate_theme_rel(rel) {
        return not_found_static();
    }

    let (theme_id, theme_title, source) = {
        let state = lock_state(inner);
        let selected = state.config.selected_theme.as_str();
        let Some(theme) = state.themes.iter().find(|theme| theme.view.id == selected) else {
            return not_found_static();
        };
        (
            theme.view.id.clone(),
            theme.view.name_zh.clone(),
            theme.source.clone(),
        )
    };
    let Some(asset) = assets::load_asset_for(&theme_id, &theme_title, &source, rel) else {
        return not_found_static();
    };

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
        .header("content-security-policy", request_csp(host))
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

pub(crate) async fn fallback_handler(
    State(inner): State<Arc<Inner>>,
    headers: HeaderMap,
    method: Method,
    uri: Uri,
) -> Response {
    let path = uri.path();
    if path == "/api" || path.starts_with("/api/") {
        return json_error(StatusCode::NOT_FOUND, "not_found", "Unknown API endpoint");
    }
    if method == Method::GET || method == Method::HEAD {
        let host = headers
            .get(header::HOST)
            .and_then(|value| value.to_str().ok());
        serve_static(&inner, host, &uri, method == Method::HEAD)
    } else {
        not_found_static()
    }
}

pub(crate) async fn method_not_allowed() -> Response {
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
    fn theme_csp_matches_the_agreed_policy_literal() {
        assert_eq!(
            THEME_CSP,
            "default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
        );
    }

    #[test]
    fn theme_csp_allows_only_the_same_host_websocket() {
        let host = "192.168.1.20:8787";
        assert_eq!(
            theme_csp(Some(host)),
            THEME_CSP.replace(
                "connect-src 'self'",
                "connect-src 'self' wss://192.168.1.20:8787"
            )
        );
        assert_eq!(theme_csp(None), THEME_CSP);
        assert_eq!(theme_csp(Some("")), THEME_CSP);
        for invalid in [
            "evil.example; script-src *",
            "evil.example/path",
            "evil.example, ws://other.example",
            "user@evil.example",
            "evil.example\r\n",
        ] {
            assert_eq!(theme_csp(Some(invalid)), THEME_CSP, "{invalid}");
        }
    }

    #[test]
    fn origin_matches_host_requires_the_same_https_authority() {
        assert!(origin_matches_host(
            "https://192.168.1.5:8787",
            "192.168.1.5:8787"
        ));
        assert!(origin_matches_host(
            "https://example.com",
            "example.com:443"
        ));
        assert!(!origin_matches_host(
            "http://192.168.1.5:8787",
            "192.168.1.5:8787"
        ));
        assert!(!origin_matches_host(
            "https://evil.example",
            "192.168.1.5:8787"
        ));
        assert!(!origin_matches_host("null", "192.168.1.5:8787"));
        assert!(!origin_matches_host(
            "https://192.168.1.5:8787/path",
            "192.168.1.5:8787"
        ));
    }
}
