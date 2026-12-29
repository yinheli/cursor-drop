use std::borrow::Cow;
use std::fs;

use super::themes::{ThemeSource, embedded_bytes};

#[derive(Clone, Debug)]
pub(crate) struct Asset {
    pub(crate) bytes: Cow<'static, [u8]>,
    pub(crate) content_type: String,
    pub(crate) no_store: bool,
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

pub(crate) fn percent_decode(raw: &str) -> Option<Cow<'_, str>> {
    if !raw.as_bytes().contains(&b'%') {
        return Some(Cow::Borrowed(raw));
    }
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            if index + 2 >= bytes.len() {
                return None;
            }
            let high = hex_value(bytes[index + 1])?;
            let low = hex_value(bytes[index + 2])?;
            out.push((high << 4) | low);
            index += 3;
        } else {
            out.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(out).ok().map(Cow::Owned)
}

pub(crate) fn validate_theme_rel(rel: &str) -> bool {
    if rel.is_empty() || rel.len() > 1024 || rel.starts_with('/') {
        return false;
    }
    for segment in rel.split('/') {
        if segment.is_empty() || segment.starts_with('.') {
            return false;
        }
        if segment.contains('\\')
            || segment.contains('\0')
            || segment.contains(':')
            || segment.chars().any(char::is_control)
        {
            return false;
        }
    }
    true
}

fn content_type_for(rel: &str) -> String {
    let mime = mime_guess::from_path(rel).first_or_octet_stream();
    let essence = mime.essence_str();
    if essence.starts_with("text/")
        || essence == "application/javascript"
        || essence == "application/json"
        || essence == "image/svg+xml"
    {
        format!("{essence}; charset=utf-8")
    } else {
        essence.to_string()
    }
}

fn escape_html_text(value: &str) -> String {
    let mut escaped = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '&' => escaped.push_str("&amp;"),
            '<' => escaped.push_str("&lt;"),
            '>' => escaped.push_str("&gt;"),
            '"' => escaped.push_str("&quot;"),
            _ => escaped.push(ch),
        }
    }
    escaped
}

fn render_index(template: &[u8], theme_id: &str, title_zh: &str) -> Option<Vec<u8>> {
    const ID_TOKEN: &str = "__CURSORDROP_THEME__";
    const TITLE_TOKEN: &str = "__CURSORDROP_THEME_TITLE__";
    let template = std::str::from_utf8(template).ok()?;
    let escaped_title = escape_html_text(title_zh);
    let mut out = String::with_capacity(template.len() + theme_id.len() + escaped_title.len());
    let mut rest = template;
    loop {
        let id_pos = rest.find(ID_TOKEN);
        let title_pos = rest.find(TITLE_TOKEN);
        let (pos, token, replacement) = match (id_pos, title_pos) {
            (None, None) => {
                out.push_str(rest);
                break;
            }
            (Some(id), Some(title)) if id <= title => (id, ID_TOKEN, theme_id),
            (Some(id), None) => (id, ID_TOKEN, theme_id),
            (Some(_), Some(title)) => (title, TITLE_TOKEN, escaped_title.as_str()),
            (None, Some(title)) => (title, TITLE_TOKEN, escaped_title.as_str()),
        };
        out.push_str(&rest[..pos]);
        out.push_str(replacement);
        rest = &rest[pos + token.len()..];
    }
    Some(out.into_bytes())
}

pub(crate) fn load_asset_for(
    theme_id: &str,
    title_zh: &str,
    source: &ThemeSource,
    rel: &str,
) -> Option<Asset> {
    if !validate_theme_rel(rel) {
        return None;
    }

    let bytes: Cow<'static, [u8]> = match source {
        ThemeSource::Builtin => {
            if rel == "index.html" {
                let template = embedded_bytes("index.html")?;
                Cow::Owned(render_index(&template, theme_id, title_zh)?)
            } else if rel == "manifest.json" {
                embedded_bytes(&format!("{theme_id}/manifest.json"))?
            } else {
                embedded_bytes(rel)?
            }
        }
        ThemeSource::Custom(theme_root) => {
            let candidate = theme_root.join(rel);
            let canonical = candidate.canonicalize().ok()?;
            if !canonical.starts_with(theme_root) || !canonical.is_file() {
                return None;
            }
            match fs::read(&canonical) {
                Ok(bytes) => Cow::Owned(bytes),
                Err(error) => {
                    tracing::warn!("failed to read custom theme asset: {error}");
                    return None;
                }
            }
        }
    };

    let no_store = rel.to_ascii_lowercase().ends_with(".html");
    Some(Asset {
        bytes,
        content_type: content_type_for(rel),
        no_store,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn theme_relative_paths_and_percent_decoding_are_validated() {
        assert!(validate_theme_rel("index.html"));
        assert!(validate_theme_rel("assets/fonts/a.woff2"));
        for bad in [
            "",
            "/index.html",
            "../secret",
            "a/../../b",
            "a\\b",
            ".env",
            "assets/.hidden",
            "a//b",
            "a/\0b",
            "C:foo",
        ] {
            assert!(!validate_theme_rel(bad), "{bad:?} should be rejected");
        }
        assert_eq!(percent_decode("a%20b%2Fc").as_deref(), Some("a b/c"));
        assert_eq!(percent_decode("bad%2"), None);
        assert_eq!(percent_decode("bad%zz"), None);
    }
}
