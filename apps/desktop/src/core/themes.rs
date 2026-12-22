//! Theme discovery, manifest validation and static asset loading.
//!
//! Built-in themes are embedded from the generated `themes/.build/` bundle (built by
//! `build.rs` with Bun + Vite) through `rust-embed`; custom themes are loaded from
//! `<data_dir>/themes/<id>/` as self-contained static folders.

use std::borrow::Cow;
use std::collections::{BTreeSet, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use rust_embed::Embed;
use serde::Deserialize;

use super::{APP_VERSION, ThemeIssueView, ThemeView};

const MAX_MANIFEST_BYTES: u64 = 256 * 1024;

#[derive(Embed)]
#[folder = "$CARGO_MANIFEST_DIR/../../themes/.build/"]
struct EmbeddedThemes;

#[derive(Clone, Debug)]
pub(crate) struct ThemeEntry {
    pub(crate) view: ThemeView,
    pub(crate) source: ThemeSource,
}

#[derive(Clone, Debug)]
pub(crate) enum ThemeSource {
    Builtin,
    Custom(PathBuf),
}

#[derive(Clone, Debug)]
pub(crate) struct Asset {
    /// Borrowed from the binary for built-in assets (served zero-copy), owned for custom files.
    pub(crate) bytes: Cow<'static, [u8]>,
    pub(crate) content_type: String,
    pub(crate) no_store: bool,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct LocalizedText {
    zh: String,
    en: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct RawManifest {
    #[serde(rename = "schemaVersion")]
    schema_version: u32,
    id: String,
    name: LocalizedText,
    description: LocalizedText,
    version: String,
    author: String,
    license: String,
    entry: String,
    preview: String,
    order: i64,
    #[serde(default)]
    featured: bool,
    #[serde(rename = "minAppVersion")]
    min_app_version: String,
    tags: Vec<String>,
}

struct ValidatedManifest {
    view: ThemeView,
}

fn valid_theme_id(id: &str) -> bool {
    if id.is_empty() || id.len() > 128 || id.starts_with('-') || id.ends_with('-') {
        return false;
    }
    if id.contains("--") {
        return false;
    }
    id.bytes()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn parse_semverish(value: &str) -> Option<(u64, u64, u64)> {
    fn part(raw: &str) -> Option<u64> {
        if raw.is_empty()
            || !raw.bytes().all(|byte| byte.is_ascii_digit())
            || (raw.len() > 1 && raw.starts_with('0'))
        {
            return None;
        }
        raw.parse::<u64>().ok()
    }
    let mut parts = value.split('.');
    let major = part(parts.next()?)?;
    let minor = part(parts.next()?)?;
    let patch = part(parts.next()?)?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

fn localized_non_empty(text: &LocalizedText) -> Option<(String, String)> {
    let zh = text.zh.trim();
    let en = text.en.trim();
    if zh.is_empty() || en.is_empty() {
        return None;
    }
    Some((zh.to_string(), en.to_string()))
}

fn validate_manifest(
    raw: &RawManifest,
    dir_id: &str,
    exists: impl Fn(&str) -> bool,
) -> Result<ValidatedManifest, String> {
    if raw.schema_version != 1 {
        return Err(format!("unsupported schemaVersion {}", raw.schema_version));
    }

    if !valid_theme_id(&raw.id) {
        return Err(format!("invalid theme id {:?}", raw.id));
    }
    if raw.id != dir_id {
        return Err(format!(
            "manifest id {:?} does not match directory {:?}",
            raw.id, dir_id
        ));
    }

    let (name_zh, name_en) = localized_non_empty(&raw.name)
        .ok_or_else(|| "name must have non-empty zh and en".to_string())?;
    let (description_zh, description_en) = localized_non_empty(&raw.description)
        .ok_or_else(|| "description must have non-empty zh and en".to_string())?;

    if raw.author.trim().is_empty() {
        return Err("author must not be empty".to_string());
    }
    if raw.license.trim().is_empty() {
        return Err("license must not be empty".to_string());
    }
    if !(2..=4).contains(&raw.tags.len()) {
        return Err("tags must contain 2 to 4 entries".to_string());
    }
    let mut seen_tags = HashSet::new();
    for tag in &raw.tags {
        if !valid_theme_id(tag) {
            return Err(format!("invalid tag {tag:?}"));
        }
        if !seen_tags.insert(tag.as_str()) {
            return Err(format!("duplicate tag {tag:?}"));
        }
    }

    parse_semverish(&raw.version).ok_or_else(|| format!("invalid version {:?}", raw.version))?;

    let min_version = parse_semverish(&raw.min_app_version)
        .ok_or_else(|| format!("invalid minAppVersion {:?}", raw.min_app_version))?;
    let current_version =
        parse_semverish(APP_VERSION).ok_or_else(|| "invalid app version".to_string())?;
    if min_version > current_version {
        return Err(format!(
            "requires app version {} but current is {APP_VERSION}",
            raw.min_app_version
        ));
    }

    let entry = raw.entry.as_str();
    let preview = raw.preview.as_str();
    if entry != "index.html" {
        return Err(format!("entry must be index.html, got {entry:?}"));
    }
    if preview != "preview.png" {
        return Err(format!("preview must be preview.png, got {preview:?}"));
    }
    if !exists(entry) {
        return Err(format!("entry {entry:?} is missing"));
    }
    if !exists(preview) {
        return Err(format!("preview {preview:?} is missing"));
    }

    let order = raw.order;
    if !(0..=9999).contains(&order) {
        return Err(format!("order {order} is out of range"));
    }

    Ok(ValidatedManifest {
        view: ThemeView {
            id: raw.id.clone(),
            name_zh,
            name_en,
            description_zh,
            description_en,
            builtin: false,
            order: order as u32,
            featured: raw.featured,
        },
    })
}

fn parse_manifest_bytes(
    bytes: &[u8],
    dir_id: &str,
    exists: impl Fn(&str) -> bool,
) -> Result<ValidatedManifest, String> {
    let raw: RawManifest =
        serde_json::from_slice(bytes).map_err(|error| format!("invalid manifest JSON: {error}"))?;
    validate_manifest(&raw, dir_id, exists)
}

fn load_builtin() -> Vec<ThemeEntry> {
    let mut dir_ids = BTreeSet::new();
    for path in EmbeddedThemes::iter() {
        if let Some((id, rest)) = path.split_once('/')
            && rest == "manifest.json"
            && valid_theme_id(id)
        {
            dir_ids.insert(id.to_string());
        }
    }

    let mut entries = Vec::new();
    for id in dir_ids {
        let manifest_path = format!("{id}/manifest.json");
        let Some(manifest_file) = EmbeddedThemes::get(&manifest_path) else {
            tracing::debug!("built-in theme {id} has no manifest; skipping");
            continue;
        };
        let exists = |rel: &str| {
            // Built-in preview images stay in the source theme directory for the official site
            // build; the shared Vite entry is embedded once at the bundle root.
            rel == "preview.png"
                || rel == "index.html"
                || EmbeddedThemes::get(&format!("{id}/{rel}")).is_some()
        };
        match parse_manifest_bytes(&manifest_file.data, &id, exists) {
            Ok(mut manifest) => {
                manifest.view.builtin = true;
                entries.push(ThemeEntry {
                    view: manifest.view,
                    source: ThemeSource::Builtin,
                });
            }
            Err(reason) => {
                tracing::warn!("skipping invalid built-in theme {id}: {reason}");
            }
        }
    }
    entries
}

fn custom_manifest_exists(theme_root: &Path) -> impl Fn(&str) -> bool + '_ {
    move |rel: &str| {
        let candidate = theme_root.join(rel);
        match candidate.canonicalize() {
            Ok(canonical) => canonical.starts_with(theme_root) && canonical.is_file(),
            Err(_) => false,
        }
    }
}

fn load_custom(custom_dir: &Path) -> (Vec<ThemeEntry>, Vec<ThemeIssueView>) {
    if !custom_dir.exists() {
        return (Vec::new(), Vec::new());
    }
    let custom_root = match custom_dir.canonicalize() {
        Ok(root) => root,
        Err(error) => {
            tracing::warn!("failed to inspect custom theme directory: {error}");
            return (Vec::new(), Vec::new());
        }
    };

    let read_dir = match fs::read_dir(&custom_root) {
        Ok(entries) => entries,
        Err(error) => {
            tracing::warn!("failed to read custom theme directory: {error}");
            return (Vec::new(), Vec::new());
        }
    };

    let mut entries = Vec::new();
    let mut issues = Vec::new();
    let mut note_issue = |id: &str, reason: String| {
        tracing::warn!("skipping invalid custom theme {id}: {reason}");
        if issues.len() < 32 {
            issues.push(ThemeIssueView {
                id: id.to_string(),
                reason,
            });
        }
    };
    for dir_entry in read_dir {
        let dir_entry = match dir_entry {
            Ok(entry) => entry,
            Err(error) => {
                tracing::warn!("failed to read custom theme entry: {error}");
                continue;
            }
        };
        let Some(dir_name) = dir_entry.file_name().to_str().map(str::to_string) else {
            continue;
        };
        if !valid_theme_id(&dir_name) {
            continue;
        }
        match dir_entry.file_type() {
            Ok(file_type) if file_type.is_dir() => {}
            _ => continue,
        }

        let theme_root = match dir_entry.path().canonicalize() {
            Ok(root) => root,
            Err(error) => {
                note_issue(&dir_name, format!("invalid theme directory: {error}"));
                continue;
            }
        };
        if !theme_root.starts_with(&custom_root) {
            note_issue(&dir_name, "theme directory escapes themes folder".into());
            continue;
        }

        let manifest_path = theme_root.join("manifest.json");
        let metadata = match fs::metadata(&manifest_path) {
            Ok(metadata) if metadata.is_file() => metadata,
            _ => {
                note_issue(&dir_name, "missing manifest.json".into());
                continue;
            }
        };
        if metadata.len() > MAX_MANIFEST_BYTES {
            note_issue(&dir_name, "manifest.json is too large".into());
            continue;
        }
        let manifest_bytes = match fs::read(&manifest_path) {
            Ok(bytes) => bytes,
            Err(error) => {
                note_issue(&dir_name, format!("cannot read manifest.json: {error}"));
                continue;
            }
        };

        match parse_manifest_bytes(
            &manifest_bytes,
            &dir_name,
            custom_manifest_exists(&theme_root),
        ) {
            Ok(manifest) => entries.push(ThemeEntry {
                view: manifest.view,
                source: ThemeSource::Custom(theme_root),
            }),
            Err(reason) => note_issue(&dir_name, reason),
        }
    }
    (entries, issues)
}

pub(crate) fn scan_themes(custom_dir: &Path) -> (Vec<ThemeEntry>, Vec<ThemeIssueView>) {
    let mut entries = load_builtin();
    let mut seen: HashSet<String> = entries.iter().map(|entry| entry.view.id.clone()).collect();

    let (custom_entries, mut issues) = load_custom(custom_dir);
    for custom in custom_entries {
        if !seen.insert(custom.view.id.clone()) {
            let reason = "conflicts with a built-in theme id".to_string();
            tracing::warn!("ignoring custom theme {}: {reason}", custom.view.id);
            if issues.len() < 32 {
                issues.push(ThemeIssueView {
                    id: custom.view.id,
                    reason,
                });
            }
            continue;
        }
        entries.push(custom);
    }

    entries.sort_by(|a, b| {
        a.view
            .order
            .cmp(&b.view.order)
            .then_with(|| a.view.id.cmp(&b.view.id))
    });
    (entries, issues)
}

pub(crate) fn fallback_theme_id(themes: &[ThemeEntry]) -> String {
    if themes
        .iter()
        .any(|entry| entry.view.id == super::DEFAULT_THEME_ID)
    {
        return super::DEFAULT_THEME_ID.to_string();
    }
    if let Some(builtin) = themes.iter().find(|entry| entry.view.builtin) {
        return builtin.view.id.clone();
    }
    themes
        .first()
        .map(|entry| entry.view.id.clone())
        .unwrap_or_default()
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

pub(crate) fn percent_decode(raw: &str) -> Option<String> {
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
    String::from_utf8(out).ok()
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
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

pub(crate) fn load_asset(entry: &ThemeEntry, rel: &str) -> Option<Asset> {
    if !validate_theme_rel(rel) {
        return None;
    }

    let bytes: Cow<'static, [u8]> = match &entry.source {
        ThemeSource::Builtin => {
            // The built-in themes share one flat runtime bundle. `index.html` is a template with
            // a theme id placeholder that the server fills for the selected theme; manifests
            // remain per-theme under `<id>/manifest.json`.
            if rel == "index.html" {
                let template = EmbeddedThemes::get("index.html")?;
                let html = String::from_utf8_lossy(&template.data)
                    .replace("__CURSORDROP_THEME__", &entry.view.id)
                    .replace(
                        "__CURSORDROP_THEME_TITLE__",
                        &escape_html_text(&entry.view.name_zh),
                    );
                Cow::Owned(html.into_bytes())
            } else if rel == "manifest.json" {
                EmbeddedThemes::get(&format!("{}/manifest.json", entry.view.id))?.data
            } else {
                EmbeddedThemes::get(rel)?.data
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
