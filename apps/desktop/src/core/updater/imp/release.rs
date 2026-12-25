use std::path::PathBuf;

use serde::Deserialize;

use super::download::{API_TIMEOUT_SECS, MAX_API_BYTES, MAX_CHECKSUM_BYTES, fetch_stdout};

const RELEASE_API: &str = "https://api.github.com/repos/yinheli/cursor-drop/releases/latest";
const UPDATE_API_ENV: &str = "CURSORDROP_UPDATE_API_URL";

#[derive(Clone, Debug, Deserialize)]
pub(super) struct Release {
    pub(super) tag_name: String,
    #[serde(default)]
    pub(super) draft: bool,
    #[serde(default)]
    pub(super) prerelease: bool,
    #[serde(default)]
    pub(super) assets: Vec<Asset>,
}

#[derive(Clone, Debug, Deserialize)]
pub(super) struct Asset {
    pub(super) name: String,
    pub(super) browser_download_url: String,
    #[serde(default)]
    pub(super) size: u64,
    #[serde(default)]
    pub(super) digest: Option<String>,
}

#[allow(dead_code)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Platform {
    MacOs,
    Windows,
}

pub(super) fn current_platform() -> Option<Platform> {
    #[cfg(target_os = "macos")]
    {
        Some(Platform::MacOs)
    }
    #[cfg(target_os = "windows")]
    {
        Some(Platform::Windows)
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        None
    }
}

fn arch_tokens(arch: &str) -> &'static [&'static str] {
    match arch {
        "aarch64" | "arm64" => &["aarch64", "arm64"],
        "x86_64" | "x64" | "amd64" => &["x86_64", "x86-64", "x64", "amd64"],
        _ => &[],
    }
}

fn opposing_tokens(arch: &str) -> &'static [&'static str] {
    match arch {
        "aarch64" | "arm64" => &["x86_64", "x86-64", "x64", "amd64"],
        "x86_64" | "x64" | "amd64" => &["aarch64", "arm64"],
        _ => &[],
    }
}

fn has_any_token(name: &str, tokens: &[&str]) -> bool {
    let lower = name.to_ascii_lowercase();
    tokens.iter().any(|token| lower.contains(token))
}

fn is_loopback_http(url: &str) -> bool {
    url.starts_with("http://127.0.0.1:") || url.starts_with("http://localhost:")
}

fn allowed_asset_url(url: &str, allow_loopback_http: bool) -> bool {
    url.starts_with("https://") || (allow_loopback_http && is_loopback_http(url))
}

pub(super) fn update_api() -> Result<(String, bool), String> {
    let Ok(value) = std::env::var(UPDATE_API_ENV) else {
        return Ok((RELEASE_API.to_string(), false));
    };
    let url = value.trim();
    if url.starts_with("https://") {
        return Ok((url.to_string(), false));
    }
    if is_loopback_http(url) {
        return Ok((url.to_string(), true));
    }
    Err("invalid update API override".to_string())
}

pub(super) fn choose_asset<'a>(
    assets: &'a [Asset],
    platform: Platform,
    arch: &str,
    allow_loopback_http: bool,
) -> Option<&'a Asset> {
    let extension = match platform {
        Platform::MacOs => ".dmg",
        Platform::Windows => ".msi",
    };
    let matching: Vec<&Asset> = assets
        .iter()
        .filter(|asset| {
            asset.name.to_ascii_lowercase().ends_with(extension)
                && allowed_asset_url(&asset.browser_download_url, allow_loopback_http)
        })
        .collect();
    if matching.is_empty() {
        return None;
    }
    if let Some(asset) = matching
        .iter()
        .find(|asset| has_any_token(&asset.name, arch_tokens(arch)))
    {
        return Some(*asset);
    }
    // Allow architecture-neutral assets, but never pick a known-different architecture.
    matching
        .iter()
        .copied()
        .find(|asset| !has_any_token(&asset.name, opposing_tokens(arch)))
}

pub(super) fn choose_checksum_asset(assets: &[Asset], allow_loopback_http: bool) -> Option<&Asset> {
    assets.iter().find(|asset| {
        asset.name.eq_ignore_ascii_case("SHA256SUMS.txt")
            && allowed_asset_url(&asset.browser_download_url, allow_loopback_http)
    })
}

pub(super) fn expected_hash_from_checksums(text: &str, filename: &str) -> Option<String> {
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let mut parts = line.split_whitespace();
        let Some(hash) = parts.next() else {
            continue;
        };
        let Some(file) = parts.next() else {
            continue;
        };
        let file = file.strip_prefix('*').unwrap_or(file);
        let base = file.rsplit(['/', '\\']).next().unwrap_or(file);
        if base == filename && hash.len() == 64 && hash.bytes().all(|byte| byte.is_ascii_hexdigit())
        {
            return Some(hash.to_ascii_lowercase());
        }
    }
    None
}

pub(super) fn digest_from_asset(asset: &Asset) -> Option<String> {
    let digest = asset.digest.as_deref()?.trim();
    let hash = digest.strip_prefix("sha256:")?;
    if hash.len() == 64 && hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        Some(hash.to_ascii_lowercase())
    } else {
        None
    }
}

#[cfg(target_os = "macos")]
pub(super) fn installed_bundle() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let path = exe.to_string_lossy();
    if path.contains("/AppTranslocation/") {
        return None;
    }
    let macos_dir = exe.parent()?;
    if macos_dir.file_name()? != "MacOS" {
        return None;
    }
    let contents = macos_dir.parent()?;
    if contents.file_name()? != "Contents" {
        return None;
    }
    let bundle = contents.parent()?;
    (bundle.extension()? == "app").then(|| bundle.to_path_buf())
}

#[cfg(target_os = "windows")]
pub(super) fn installed_build() -> Option<PathBuf> {
    if cfg!(debug_assertions) {
        return None;
    }
    let exe = std::env::current_exe().ok()?;
    let lower = exe
        .to_string_lossy()
        .replace('/', "\\")
        .to_ascii_lowercase();
    if lower.contains("\\target\\") {
        return None;
    }
    Some(exe)
}

pub(super) fn ensure_supported() -> Result<Platform, String> {
    let Some(platform) = current_platform() else {
        return Err("updates are not supported on this platform".to_string());
    };
    #[cfg(target_os = "macos")]
    if installed_bundle().is_none() {
        return Err("the app is not running from an installed app bundle".to_string());
    }
    #[cfg(target_os = "windows")]
    if installed_build().is_none() {
        return Err("the app is not running from an installed build".to_string());
    }
    Ok(platform)
}

pub(super) fn fetch_release(api_url: &str) -> Result<Release, String> {
    let body = fetch_stdout(api_url, MAX_API_BYTES, API_TIMEOUT_SECS)?;
    serde_json::from_slice::<Release>(&body).map_err(|error| error.to_string())
}

pub(super) fn resolve_expected_hash(
    release: &Release,
    asset: &Asset,
    allow_loopback_http: bool,
    fetch: &dyn Fn(&str) -> Result<Vec<u8>, String>,
) -> Result<String, String> {
    if let Some(checksums_asset) = choose_checksum_asset(&release.assets, allow_loopback_http) {
        let bytes = fetch(&checksums_asset.browser_download_url)?;
        if bytes.len() > MAX_CHECKSUM_BYTES {
            return Err("checksum file too large".to_string());
        }
        let text = String::from_utf8_lossy(&bytes);
        return expected_hash_from_checksums(&text, &asset.name)
            .ok_or_else(|| "checksum entry missing".to_string());
    }
    digest_from_asset(asset).ok_or_else(|| "no checksum available".to_string())
}
