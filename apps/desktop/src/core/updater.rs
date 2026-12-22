//! GitHub Release update checking with user-confirmed installation.
//!
//! `autoUpdate` controls background checks only. A newer release is surfaced as an in-panel
//! prompt; nothing is downloaded or installed until the user clicks update. Downloads are
//! verified against the release `SHA256SUMS.txt` (or the API `asset.digest`), then a detached
//! helper waits for this process to exit, installs, and relaunches the app.

use std::sync::Arc;

use super::{Inner, UpdatePhase, lock_state, persist_config, wake};

pub(crate) fn parse_version(raw: &str) -> Option<(u64, u64, u64)> {
    let raw = raw.trim();
    let raw = raw
        .strip_prefix('v')
        .or_else(|| raw.strip_prefix('V'))
        .unwrap_or(raw);
    let mut parts = raw.split('.');
    let mut nums = [0u64; 3];
    for slot in &mut nums {
        let part = parts.next()?;
        if part.is_empty()
            || !part.bytes().all(|byte| byte.is_ascii_digit())
            || (part.len() > 1 && part.starts_with('0'))
        {
            return None;
        }
        *slot = part.parse().ok()?;
    }
    if parts.next().is_some() {
        return None;
    }
    Some((nums[0], nums[1], nums[2]))
}

pub(crate) fn normalize_version(raw: &str) -> Option<String> {
    parse_version(raw).map(|(major, minor, patch)| format!("{major}.{minor}.{patch}"))
}

pub(crate) fn newer_version(latest: &str, current: &str) -> bool {
    match (parse_version(latest), parse_version(current)) {
        (Some(latest), Some(current)) => latest > current,
        _ => false,
    }
}

pub(crate) fn same_version(first: &str, second: &str) -> bool {
    match (parse_version(first), parse_version(second)) {
        (Some(first), Some(second)) => first == second,
        _ => false,
    }
}

pub(crate) fn set_phase(inner: &Inner, phase: UpdatePhase) {
    {
        lock_state(inner).update = phase;
    }
    wake(inner);
}

pub(crate) fn dismiss(inner: &Inner, version: &str) {
    let display = normalize_version(version).unwrap_or_else(|| version.trim().to_string());
    if display.is_empty() {
        return;
    }
    let mut changed = false;
    {
        let mut state = lock_state(inner);
        if state.config.skipped_update_version != display {
            state.config.skipped_update_version = display.clone();
            changed = true;
        }
        state.update = UpdatePhase::Skipped { version: display };
    }
    if changed {
        persist_config(inner);
    }
    wake(inner);
}

pub(crate) fn clear_update_error(inner: &Inner) {
    let changed = {
        let mut state = lock_state(inner);
        if matches!(state.update, UpdatePhase::Failed { .. }) {
            state.update = UpdatePhase::Idle;
            true
        } else {
            false
        }
    };
    if changed {
        wake(inner);
    }
}

pub(crate) fn spawn(inner: Arc<Inner>) {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    imp::start(inner);
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let _ = inner;
}

pub(crate) fn check_now(inner: &Arc<Inner>) {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    imp::check_now(inner);
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = inner;
        set_phase(
            inner,
            UpdatePhase::Failed {
                version: None,
                message: "updates are not supported on this platform".to_string(),
            },
        );
    }
}

pub(crate) fn install_now(inner: &Arc<Inner>) {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    imp::install_now(inner);
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = inner;
        set_phase(
            inner,
            UpdatePhase::Failed {
                version: None,
                message: "updates are not supported on this platform".to_string(),
            },
        );
    }
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
mod imp {
    use std::fs::{self, File};
    use std::io::Read;
    use std::path::{Path, PathBuf};
    use std::process::{Command, Stdio};
    use std::sync::Arc;
    use std::time::{Duration, SystemTime};

    use serde::Deserialize;
    use sha2::{Digest, Sha256};

    use super::{newer_version, normalize_version, same_version};
    use crate::core::{APP_VERSION, Inner, UpdatePhase, lock_state, persist_config, wake};

    const RELEASE_API: &str = "https://api.github.com/repos/yinheli/cursor-drop/releases/latest";
    /// Local-only override for exercising update checks without a real GitHub release.
    const UPDATE_API_ENV: &str = "CURSORDROP_UPDATE_API_URL";
    const FIRST_DELAY: Duration = Duration::from_secs(5);
    const CHECK_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);
    const POLL_INTERVAL: Duration = Duration::from_secs(5 * 60);
    const API_TIMEOUT_SECS: u32 = 15;
    const DOWNLOAD_TIMEOUT_SECS: u32 = 600;
    const MAX_API_BYTES: usize = 2 * 1024 * 1024;
    const MAX_CHECKSUM_BYTES: usize = 1024 * 1024;
    const MAX_DOWNLOAD_BYTES: u64 = 512 * 1024 * 1024;
    const PROGRESS_POLL: Duration = Duration::from_millis(200);
    /// Written by the detached installer only when installation fails after this process
    /// exited; read and surfaced on the next launch.
    const UPDATE_ERROR_FILE: &str = "update-error.log";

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

    pub(super) fn choose_checksum_asset(
        assets: &[Asset],
        allow_loopback_http: bool,
    ) -> Option<&Asset> {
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
            if base == filename
                && hash.len() == 64
                && hash.bytes().all(|byte| byte.is_ascii_hexdigit())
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

    pub(super) fn sha256_file(path: &Path) -> Result<String, String> {
        let mut file = File::open(path).map_err(|error| error.to_string())?;
        let mut hasher = Sha256::new();
        let mut buffer = [0u8; 64 * 1024];
        loop {
            let read = file.read(&mut buffer).map_err(|error| error.to_string())?;
            if read == 0 {
                break;
            }
            hasher.update(&buffer[..read]);
        }
        let digest = hasher.finalize();
        let mut output = String::with_capacity(64);
        for byte in digest {
            use std::fmt::Write as _;
            let _ = write!(&mut output, "{byte:02x}");
        }
        Ok(output)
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

    fn ensure_supported() -> Result<Platform, String> {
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

    pub(super) fn curl_program() -> PathBuf {
        #[cfg(target_os = "macos")]
        {
            PathBuf::from("/usr/bin/curl")
        }
        #[cfg(target_os = "windows")]
        {
            if let Some(root) = std::env::var_os("SystemRoot") {
                let candidate = PathBuf::from(root).join("System32").join("curl.exe");
                if candidate.is_file() {
                    candidate
                } else {
                    PathBuf::from("curl.exe")
                }
            } else {
                PathBuf::from("curl.exe")
            }
        }
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            PathBuf::from("curl")
        }
    }

    fn curl_base() -> Command {
        let mut command = Command::new(curl_program());
        command.args([
            "--fail",
            "--silent",
            "--show-error",
            "--location",
            "--header",
            "User-Agent: CursorDrop",
            "--header",
            "Accept: application/vnd.github+json",
            "--header",
            "X-GitHub-Api-Version: 2022-11-28",
        ]);
        command.stdin(Stdio::null());
        command
    }

    fn fetch_stdout(url: &str, max_bytes: usize, timeout_secs: u32) -> Result<Vec<u8>, String> {
        let timeout = timeout_secs.to_string();
        let max_filesize = max_bytes.to_string();
        let output = curl_base()
            .args(["--max-time", &timeout, "--max-filesize", &max_filesize])
            .arg(url)
            .stderr(Stdio::piped())
            .output()
            .map_err(|error| error.to_string())?;
        if !output.status.success() || output.stdout.len() > max_bytes {
            let stderr = String::from_utf8_lossy(&output.stderr);
            let detail = stderr.trim();
            return Err(if detail.is_empty() {
                format!("request failed with status {}", output.status)
            } else {
                format!("request failed: {detail}")
            });
        }
        Ok(output.stdout)
    }

    fn percent(done: u64, total: Option<u64>) -> Option<u8> {
        let total = total?;
        if total == 0 {
            return None;
        }
        Some(u8::try_from(done.min(total) * 100 / total).unwrap_or(100))
    }

    fn download_file(
        url: &str,
        path: &Path,
        max_bytes: u64,
        expected_size: Option<u64>,
        progress: &dyn Fn(Option<u8>),
    ) -> Result<(), String> {
        let timeout = DOWNLOAD_TIMEOUT_SECS.to_string();
        let max_filesize = max_bytes.to_string();
        let mut child = curl_base()
            .args([
                "--max-time",
                &timeout,
                "--max-filesize",
                &max_filesize,
                "--output",
            ])
            .arg(path)
            .arg(url)
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|error| error.to_string())?;
        let mut last = None;
        loop {
            match child.try_wait().map_err(|error| error.to_string())? {
                Some(_) => break,
                None => {
                    let done = fs::metadata(path).map(|meta| meta.len()).unwrap_or(0);
                    let current = percent(done, expected_size);
                    if current != last {
                        last = current;
                        progress(current);
                    }
                    std::thread::sleep(PROGRESS_POLL);
                }
            }
        }
        let output = child
            .wait_with_output()
            .map_err(|error| error.to_string())?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            let detail = stderr.trim();
            return Err(if detail.is_empty() {
                format!("download failed with status {}", output.status)
            } else {
                format!("download failed: {detail}")
            });
        }
        if expected_size.is_some() && last != Some(100) {
            progress(Some(100));
        }
        Ok(())
    }

    fn fetch_release(api_url: &str) -> Result<Release, String> {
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

    fn error_log_path(inner: &Inner) -> PathBuf {
        inner
            .config_path
            .parent()
            .map(|dir| dir.join(UPDATE_ERROR_FILE))
            .unwrap_or_else(|| PathBuf::from(UPDATE_ERROR_FILE))
    }

    pub(super) fn parse_error_log(text: &str) -> Option<(Option<String>, String)> {
        let text = text.trim_start_matches('\u{feff}').trim();
        if text.is_empty() {
            return None;
        }
        let mut lines = text.lines();
        let first = lines.next().unwrap_or_default().trim();
        let version = normalize_version(first);
        let message = if version.is_some() {
            lines.collect::<Vec<_>>().join("\n").trim().to_string()
        } else {
            text.to_string()
        };
        if message.is_empty() {
            None
        } else {
            Some((version, message))
        }
    }

    fn take_last_error(inner: &Inner) -> Option<(Option<String>, String)> {
        let path = error_log_path(inner);
        let text = fs::read_to_string(&path).ok()?;
        let _ = fs::remove_file(&path);
        parse_error_log(&text)
    }

    #[cfg(target_os = "macos")]
    fn install_staged(
        temp_dir: &Path,
        archive: &Path,
        version: &str,
        log_path: &Path,
    ) -> Result<(), String> {
        let bundle =
            super::imp::installed_bundle().ok_or_else(|| "not an app bundle".to_string())?;
        let mount = temp_dir.join("mount");
        fs::create_dir_all(&mount).map_err(|error| error.to_string())?;
        let attach = Command::new("/usr/bin/hdiutil")
            .args([
                "attach",
                "-nobrowse",
                "-readonly",
                "-noautoopen",
                "-mountpoint",
            ])
            .arg(&mount)
            .arg(archive)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(|error| error.to_string())?;
        if !attach.success() {
            let _ = fs::remove_dir_all(&mount);
            return Err("hdiutil attach failed".to_string());
        }

        let staged_result = (|| -> Result<PathBuf, String> {
            let mut app_path: Option<PathBuf> = None;
            for entry in fs::read_dir(&mount).map_err(|error| error.to_string())? {
                let entry = entry.map_err(|error| error.to_string())?;
                let path = entry.path();
                if path.extension().is_some_and(|ext| ext == "app")
                    && path.is_dir()
                    && (app_path.is_none() || entry.file_name() == "CursorDrop.app")
                {
                    app_path = Some(path);
                }
            }
            let app_path = app_path.ok_or_else(|| "no .app in disk image".to_string())?;
            let parent = bundle
                .parent()
                .ok_or_else(|| "app bundle has no parent".to_string())?;
            let bundle_name = bundle
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("CursorDrop.app");
            let staged = parent.join(format!(".{bundle_name}.update-{}", std::process::id()));
            let _ = fs::remove_dir_all(&staged);
            let status = Command::new("/usr/bin/ditto")
                .arg(&app_path)
                .arg(&staged)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .map_err(|error| error.to_string())?;
            if !status.success() || !staged.join("Contents/MacOS/cursordrop").is_file() {
                let _ = fs::remove_dir_all(&staged);
                return Err("could not stage app".to_string());
            }
            Ok(staged)
        })();

        let _ = Command::new("/usr/bin/hdiutil")
            .args(["detach", "-quiet"])
            .arg(&mount)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();

        let staged = staged_result?;
        let script = r#"cd / || exit 0
while kill -0 "$1" 2>/dev/null; do sleep 0.2; done
fail() {
  printf '%s\n%s\n' "$6" "$1" > "$5" 2>/dev/null || true
  if [ -e "$2.old.$$" ]; then /bin/mv "$2.old.$$" "$2" 2>/dev/null || true; fi
  /bin/rm -rf "$3" "$4"
  /usr/bin/open "$2" 2>/dev/null || true
  exit 0
}
if [ -e "$2" ]; then
  /bin/mv "$2" "$2.old.$$" 2>/dev/null || fail "could not move the current app aside"
fi
if /bin/mv "$3" "$2" 2>/dev/null; then
  /bin/rm -rf "$2.old.$$" "$4"
  /usr/bin/open "$2"
else
  fail "could not install the new app"
fi"#;
        let spawned = Command::new("/bin/sh")
            .arg("-c")
            .arg(script)
            .arg("cursordrop-updater")
            .arg(std::process::id().to_string())
            .arg(&bundle)
            .arg(&staged)
            .arg(temp_dir)
            .arg(log_path)
            .arg(version)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
        if spawned.is_err() {
            let _ = fs::remove_dir_all(&staged);
            return Err("could not launch update helper".to_string());
        }
        Ok(())
    }

    #[cfg(target_os = "windows")]
    fn system_powershell() -> PathBuf {
        if let Some(root) = std::env::var_os("SystemRoot") {
            let candidate = PathBuf::from(root)
                .join("System32")
                .join("WindowsPowerShell")
                .join("v1.0")
                .join("powershell.exe");
            if candidate.is_file() {
                return candidate;
            }
        }
        PathBuf::from("powershell.exe")
    }

    #[cfg(target_os = "windows")]
    fn install_staged(
        temp_dir: &Path,
        archive: &Path,
        version: &str,
        log_path: &Path,
        expected_hash: &str,
    ) -> Result<(), String> {
        use std::os::windows::process::CommandExt;

        use base64::Engine as _;

        let exe = super::imp::installed_build().ok_or_else(|| "not installed".to_string())?;
        let script = r#"$ErrorActionPreference = 'Stop'
$parentId = [int]$env:CURSORDROP_UPDATE_PARENT
$msi = $env:CURSORDROP_UPDATE_MSI
$exe = $env:CURSORDROP_UPDATE_EXE
$dir = $env:CURSORDROP_UPDATE_DIR
$log = $env:CURSORDROP_UPDATE_LOG
$version = $env:CURSORDROP_UPDATE_VERSION
$expected = $env:CURSORDROP_UPDATE_SHA256
function Write-Failure([string]$message) {
  try {
    if ($log) {
      Set-Content -LiteralPath $log -Value (@($version, $message) -join "`n") -Encoding UTF8
    }
  } catch {}
}
function Find-CursorDropExe {
  $candidates = @($exe)
  $installed = Get-ItemProperty -LiteralPath 'HKCU:\Software\yinheli\CursorDrop' -ErrorAction SilentlyContinue
  if ($installed -and $installed.InstallDir) {
    $candidates += (Join-Path $installed.InstallDir 'cursordrop.exe')
  }
  if ($env:ProgramFiles) {
    $candidates += (Join-Path $env:ProgramFiles 'CursorDrop\cursordrop.exe')
  }
  foreach ($candidate in $candidates) {
    if ($candidate -and (Test-Path -LiteralPath $candidate -PathType Leaf)) {
      return $candidate
    }
  }
  return $null
}
try { Set-Location -LiteralPath $env:SystemRoot } catch {}
$exitCode = 0
try {
  Remove-Item -Path Env:CURSORDROP_UPDATE_* -ErrorAction SilentlyContinue
  while (Get-Process -Id $parentId -ErrorAction SilentlyContinue) { Start-Sleep -Milliseconds 200 }
  if (-not (Test-Path -LiteralPath $msi -PathType Leaf)) { throw 'the update package is missing' }
  if ($expected) {
    $actual = (Get-FileHash -LiteralPath $msi -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actual -ne $expected.ToLowerInvariant()) { throw 'the update package changed after verification' }
  }
  $before = $null
  if ($exe -and (Test-Path -LiteralPath $exe -PathType Leaf)) {
    $before = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash
  }
  $msiArgs = '/i "' + $msi + '" /qn /norestart'
  $msiexec = Join-Path $env:SystemRoot 'System32\msiexec.exe'
  $admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  if ($admin) {
    $p = Start-Process -FilePath $msiexec -ArgumentList $msiArgs -Wait -PassThru -WindowStyle Hidden
  } else {
    $p = Start-Process -FilePath $msiexec -ArgumentList $msiArgs -Verb RunAs -Wait -PassThru
  }
  if (-not $p) { throw 'the installer did not start' }
  if ($p.ExitCode -ne 0) { throw ('the installer failed with exit code ' + $p.ExitCode) }
  $target = Find-CursorDropExe
  if (-not $target) { throw 'the installed application was not found' }
  if ($before -and $target -eq $exe -and (Test-Path -LiteralPath $exe -PathType Leaf)) {
    $after = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash
    if ($after -eq $before) { throw 'the installer did not replace the application' }
  }
  if ($log -and (Test-Path -LiteralPath $log)) {
    Remove-Item -LiteralPath $log -Force -ErrorAction SilentlyContinue
  }
  Start-Process -FilePath $target
} catch {
  $exitCode = 1
  Write-Failure ($_.Exception.Message)
  $target = Find-CursorDropExe
  if ($target) {
    try { Start-Process -FilePath $target } catch {}
  }
} finally {
  if ($dir -and (Test-Path -LiteralPath $dir)) {
    Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
exit $exitCode"#;
        // Pass the script as UTF-16LE Base64 (`-EncodedCommand`) so Windows command-line
        // quoting never has to carry double quotes or newlines through the PowerShell parser.
        let script_bytes: Vec<u8> = script.encode_utf16().flat_map(u16::to_le_bytes).collect();
        let encoded = base64::engine::general_purpose::STANDARD.encode(script_bytes);
        Command::new(system_powershell())
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-EncodedCommand",
                &encoded,
            ])
            .env("CURSORDROP_UPDATE_PARENT", std::process::id().to_string())
            .env("CURSORDROP_UPDATE_MSI", archive)
            .env("CURSORDROP_UPDATE_EXE", exe)
            .env("CURSORDROP_UPDATE_DIR", temp_dir)
            .env("CURSORDROP_UPDATE_LOG", log_path)
            .env("CURSORDROP_UPDATE_VERSION", version)
            .env("CURSORDROP_UPDATE_SHA256", expected_hash)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(0x0800_0000)
            .spawn()
            .map_err(|error| error.to_string())?;
        Ok(())
    }

    fn install(
        temp_dir: &Path,
        archive: &Path,
        version: &str,
        log_path: &Path,
        expected_hash: &str,
    ) -> Result<(), String> {
        #[cfg(target_os = "macos")]
        {
            let _ = expected_hash;
            install_staged(temp_dir, archive, version, log_path)
        }
        #[cfg(target_os = "windows")]
        {
            install_staged(temp_dir, archive, version, log_path, expected_hash)
        }
    }

    struct BusyGuard {
        inner: Arc<Inner>,
    }

    impl BusyGuard {
        fn new(inner: &Arc<Inner>) -> Self {
            Self {
                inner: Arc::clone(inner),
            }
        }
    }

    impl Drop for BusyGuard {
        fn drop(&mut self) {
            lock_state(&self.inner).update_busy = false;
        }
    }

    enum CheckOutcome {
        Available(String),
        Skipped(String),
        UpToDate,
    }

    fn check_release(inner: &Inner) -> Result<CheckOutcome, String> {
        let platform = ensure_supported()?;
        let (api_url, allow_loopback_http) = update_api()?;
        let release = fetch_release(&api_url)?;
        if release.draft || release.prerelease {
            return Ok(CheckOutcome::UpToDate);
        }
        if !newer_version(&release.tag_name, APP_VERSION) {
            return Ok(CheckOutcome::UpToDate);
        }
        let Some(version) = normalize_version(&release.tag_name) else {
            return Err("the release has an invalid version".to_string());
        };
        if choose_asset(
            &release.assets,
            platform,
            std::env::consts::ARCH,
            allow_loopback_http,
        )
        .is_none()
        {
            return Err("the release has no matching installer for this platform".to_string());
        }
        let skipped = {
            let state = lock_state(inner);
            state.config.skipped_update_version.clone()
        };
        if !skipped.is_empty() && same_version(&skipped, &version) {
            return Ok(CheckOutcome::Skipped(version));
        }
        Ok(CheckOutcome::Available(version))
    }

    fn start_check(inner: &Arc<Inner>, manual: bool) -> bool {
        let mut cleared_skip = false;
        {
            let mut state = lock_state(inner);
            if state.update_busy
                || matches!(
                    state.update,
                    UpdatePhase::Downloading { .. }
                        | UpdatePhase::Verifying { .. }
                        | UpdatePhase::Installing { .. }
                )
            {
                return false;
            }
            state.update_busy = true;
            state.update = UpdatePhase::Checking;
            if manual && !state.config.skipped_update_version.is_empty() {
                state.config.skipped_update_version.clear();
                cleared_skip = true;
            }
        }
        if cleared_skip {
            persist_config(inner);
        }
        wake(inner);

        let worker = Arc::clone(inner);
        let spawned = std::thread::Builder::new()
            .name("cursordrop-update-check".to_string())
            .stack_size(256 * 1024)
            .spawn(move || {
                let guard = BusyGuard::new(&worker);
                let phase = match check_release(&worker) {
                    Ok(CheckOutcome::Available(version)) => UpdatePhase::Available { version },
                    Ok(CheckOutcome::Skipped(version)) => UpdatePhase::Skipped { version },
                    Ok(CheckOutcome::UpToDate) => UpdatePhase::UpToDate,
                    Err(message) => UpdatePhase::Failed {
                        version: None,
                        message,
                    },
                };
                super::set_phase(&worker, phase);
                drop(guard);
            });
        if spawned.is_err() {
            lock_state(inner).update_busy = false;
            super::set_phase(
                inner,
                UpdatePhase::Failed {
                    version: None,
                    message: "could not start the update check".to_string(),
                },
            );
            return false;
        }
        true
    }

    pub(super) fn check_now(inner: &Arc<Inner>) {
        start_check(inner, true);
    }

    pub(super) fn install_now(inner: &Arc<Inner>) {
        let mut cleared_skip = false;
        let clicked_version = {
            let mut state = lock_state(inner);
            if state.update_busy {
                return;
            }
            let version = match &state.update {
                UpdatePhase::Available { version } => version.clone(),
                UpdatePhase::Failed {
                    version: Some(version),
                    ..
                } => version.clone(),
                _ => return,
            };
            state.update_busy = true;
            if !state.config.skipped_update_version.is_empty() {
                state.config.skipped_update_version.clear();
                cleared_skip = true;
            }
            state.update = UpdatePhase::Downloading {
                version: version.clone(),
                percent: None,
            };
            version
        };
        if cleared_skip {
            persist_config(inner);
        }
        wake(inner);

        let worker = Arc::clone(inner);
        let fallback_version = clicked_version.clone();
        let spawned = std::thread::Builder::new()
            .name("cursordrop-update-install".to_string())
            .stack_size(256 * 1024)
            .spawn(move || {
                let guard = BusyGuard::new(&worker);
                let mut shown_version = clicked_version;
                let result = (|| -> Result<String, String> {
                    let platform = ensure_supported()?;
                    let (api_url, allow_loopback_http) = update_api()?;
                    let release = fetch_release(&api_url)?;
                    if release.draft || release.prerelease {
                        return Err("the release is no longer available".to_string());
                    }
                    if !newer_version(&release.tag_name, APP_VERSION) {
                        return Err("the app is already up to date".to_string());
                    }
                    let version = normalize_version(&release.tag_name)
                        .ok_or_else(|| "the release has an invalid version".to_string())?;
                    shown_version = version.clone();
                    super::set_phase(
                        &worker,
                        UpdatePhase::Downloading {
                            version: version.clone(),
                            percent: None,
                        },
                    );
                    let asset = choose_asset(
                        &release.assets,
                        platform,
                        std::env::consts::ARCH,
                        allow_loopback_http,
                    )
                    .ok_or_else(|| "the release has no matching installer".to_string())?;
                    let expected_hash =
                        resolve_expected_hash(&release, asset, allow_loopback_http, &|url| {
                            fetch_stdout(url, MAX_CHECKSUM_BYTES, API_TIMEOUT_SECS)
                        })?;

                    let temp_dir = std::env::temp_dir()
                        .join(format!("cursordrop-update-{}", std::process::id()));
                    let _ = fs::remove_dir_all(&temp_dir);
                    fs::create_dir_all(&temp_dir).map_err(|error| error.to_string())?;
                    let result = (|| -> Result<(), String> {
                        let extension = match platform {
                            Platform::MacOs => "dmg",
                            Platform::Windows => "msi",
                        };
                        let archive = temp_dir.join(format!("CursorDrop-update.{extension}"));
                        let max_bytes = if asset.size > 0 && asset.size <= MAX_DOWNLOAD_BYTES {
                            asset.size
                        } else {
                            MAX_DOWNLOAD_BYTES
                        };
                        let expected_size = (asset.size > 0).then_some(asset.size);
                        let progress = |percent: Option<u8>| {
                            super::set_phase(
                                &worker,
                                UpdatePhase::Downloading {
                                    version: version.clone(),
                                    percent,
                                },
                            );
                        };
                        download_file(
                            &asset.browser_download_url,
                            &archive,
                            max_bytes,
                            expected_size,
                            &progress,
                        )?;
                        if asset.size > 0 {
                            let len = fs::metadata(&archive)
                                .map_err(|error| error.to_string())?
                                .len();
                            if len != asset.size {
                                return Err("downloaded size mismatch".to_string());
                            }
                        }
                        let actual_hash = sha256_file(&archive)?;
                        if actual_hash != expected_hash {
                            return Err("checksum mismatch".to_string());
                        }
                        super::set_phase(
                            &worker,
                            UpdatePhase::Verifying {
                                version: version.clone(),
                            },
                        );
                        let log_path = error_log_path(&worker);
                        let _ = fs::remove_file(&log_path);
                        install(&temp_dir, &archive, &version, &log_path, &expected_hash)
                    })();
                    if let Err(error) = result {
                        let _ = fs::remove_dir_all(&temp_dir);
                        return Err(error);
                    }
                    Ok(version)
                })();

                match result {
                    Ok(version) => {
                        super::set_phase(&worker, UpdatePhase::Installing { version });
                        // Give the panel a moment to paint the installing state before the
                        // detached helper waits for this process to exit.
                        std::thread::sleep(Duration::from_millis(450));
                        std::process::exit(0);
                    }
                    Err(message) => {
                        super::set_phase(
                            &worker,
                            UpdatePhase::Failed {
                                version: Some(shown_version),
                                message,
                            },
                        );
                        drop(guard);
                    }
                }
            });
        if spawned.is_err() {
            lock_state(inner).update_busy = false;
            super::set_phase(
                inner,
                UpdatePhase::Failed {
                    version: Some(fallback_version),
                    message: "could not start the update download".to_string(),
                },
            );
        }
    }

    pub(super) fn start(inner: Arc<Inner>) {
        if let Some((version, message)) = take_last_error(&inner) {
            let mut state = lock_state(&inner);
            state.update = UpdatePhase::Failed { version, message };
        }
        let _ = std::thread::Builder::new()
            .name("cursordrop-updater".to_string())
            .stack_size(256 * 1024)
            .spawn(move || {
                std::thread::sleep(FIRST_DELAY);
                let mut last_check: Option<SystemTime> = None;
                loop {
                    let enabled = lock_state(&inner).config.auto_update;
                    let due = last_check.is_none_or(|last| {
                        SystemTime::now()
                            .duration_since(last)
                            .map_or(true, |elapsed| elapsed >= CHECK_INTERVAL)
                    });
                    if enabled && due && start_check(&inner, false) {
                        last_check = Some(SystemTime::now());
                    }
                    std::thread::sleep(POLL_INTERVAL);
                }
            });
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn asset(name: &str, url: &str, size: u64) -> Asset {
            Asset {
                name: name.to_string(),
                browser_download_url: url.to_string(),
                size,
                digest: None,
            }
        }

        #[test]
        fn release_assets_are_selected_for_os_and_architecture() {
            let assets = vec![
                asset("notes.txt", "https://github.com/a/notes", 1),
                asset(
                    "CursorDrop_0.2.0_aarch64.dmg",
                    "https://github.com/a/mac-arm",
                    10,
                ),
                asset(
                    "CursorDrop_0.2.0_x86_64.dmg",
                    "https://github.com/a/mac-x64",
                    11,
                ),
                asset(
                    "CursorDrop_0.2.0_x64_en-US.msi",
                    "https://github.com/a/win-x64",
                    12,
                ),
                asset(
                    "CursorDrop_0.2.0_arm64_en-US.msi",
                    "https://github.com/a/win-arm",
                    13,
                ),
                asset("insecure.dmg", "http://example.com/a.dmg", 14),
            ];
            assert_eq!(
                choose_asset(&assets, Platform::MacOs, "aarch64", false)
                    .unwrap()
                    .name,
                "CursorDrop_0.2.0_aarch64.dmg"
            );
            assert_eq!(
                choose_asset(&assets, Platform::MacOs, "x86_64", false)
                    .unwrap()
                    .name,
                "CursorDrop_0.2.0_x86_64.dmg"
            );
            assert_eq!(
                choose_asset(&assets, Platform::Windows, "x86_64", false)
                    .unwrap()
                    .name,
                "CursorDrop_0.2.0_x64_en-US.msi"
            );
            assert_eq!(
                choose_asset(&assets, Platform::Windows, "aarch64", false)
                    .unwrap()
                    .name,
                "CursorDrop_0.2.0_arm64_en-US.msi"
            );
            let wrong_arch = vec![asset(
                "CursorDrop_0.2.0_x86_64.dmg",
                "https://github.com/a/mac-x64",
                1,
            )];
            assert!(choose_asset(&wrong_arch, Platform::MacOs, "aarch64", false).is_none());
            let neutral = vec![asset("CursorDrop_0.2.0.dmg", "https://github.com/a/mac", 1)];
            assert!(choose_asset(&neutral, Platform::MacOs, "aarch64", false).is_some());
            let universal = vec![asset(
                "CursorDrop_0.2.0_universal.dmg",
                "https://github.com/a/mac-universal",
                1,
            )];
            for arch in ["aarch64", "x86_64"] {
                assert_eq!(
                    choose_asset(&universal, Platform::MacOs, arch, false)
                        .unwrap()
                        .name,
                    "CursorDrop_0.2.0_universal.dmg"
                );
            }
        }

        #[test]
        fn release_json_and_checksums_are_verified() {
            let release: Release = serde_json::from_str(
                r#"{
                    "tag_name": "v0.2.0",
                    "assets": [
                        {"name":"CursorDrop_0.2.0_aarch64.dmg","browser_download_url":"https://github.com/a/x.dmg","size":42}
                    ]
                }"#,
            )
            .unwrap();
            assert_eq!(release.tag_name, "v0.2.0");
            assert!(!release.draft);
            assert!(!release.prerelease);
            assert_eq!(release.assets[0].size, 42);

            let sums = "\
abc  other.dmg
0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef  CursorDrop_0.2.0_aarch64.dmg
ABCDEF0123456789abcdef0123456789abcdef0123456789abcdef0123456789 *folder/CursorDrop_0.2.0_aarch64.dmg
";
            assert_eq!(
                expected_hash_from_checksums(sums, "CursorDrop_0.2.0_aarch64.dmg"),
                Some(
                    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef".to_string()
                )
            );
            assert_eq!(expected_hash_from_checksums(sums, "other.dmg"), None);

            let checksums = Asset {
                name: "SHA256SUMS.txt".to_string(),
                browser_download_url: "https://github.com/a/SHA256SUMS.txt".to_string(),
                size: 10,
                digest: None,
            };
            let mut release_with_sums = release.clone();
            release_with_sums.assets.push(checksums);
            let expected = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
            let hash =
                resolve_expected_hash(&release_with_sums, &release.assets[0], false, &|url| {
                    assert_eq!(url, "https://github.com/a/SHA256SUMS.txt");
                    Ok(format!("{expected}  CursorDrop_0.2.0_aarch64.dmg\n").into_bytes())
                })
                .unwrap();
            assert_eq!(hash, expected);

            let mut digest_asset = release.assets[0].clone();
            digest_asset.digest = Some(format!("sha256:{expected}"));
            let release_without_sums = Release {
                tag_name: release.tag_name.clone(),
                draft: false,
                prerelease: false,
                assets: vec![digest_asset.clone()],
            };
            assert_eq!(
                resolve_expected_hash(&release_without_sums, &digest_asset, false, &|_| {
                    Err("must not fetch".to_string())
                })
                .unwrap(),
                expected
            );
            assert!(
                resolve_expected_hash(&release, &release.assets[0], false, &|_| Err(
                    "network".to_string()
                ))
                .is_err()
            );
        }

        #[test]
        fn sha256_matches_known_vector() {
            let path = std::env::temp_dir().join(format!(
                "cursordrop-update-test-{}-{}.bin",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_nanos())
                    .unwrap_or(0)
            ));
            std::fs::write(&path, b"abc").unwrap();
            assert_eq!(
                sha256_file(&path).unwrap(),
                "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
            );
            let _ = std::fs::remove_file(&path);
        }

        #[test]
        fn installer_error_logs_keep_version_and_message() {
            assert_eq!(
                parse_error_log("0.2.0\nchecksum mismatch\n"),
                Some((Some("0.2.0".to_string()), "checksum mismatch".to_string()))
            );
            assert_eq!(
                parse_error_log("\u{feff}0.2.0\r\ninstaller failed with exit code 1603\r\n"),
                Some((
                    Some("0.2.0".to_string()),
                    "installer failed with exit code 1603".to_string()
                ))
            );
            assert_eq!(
                parse_error_log("generic failure"),
                Some((None, "generic failure".to_string()))
            );
            assert_eq!(parse_error_log(" \n "), None);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_are_compared_strictly() {
        assert!(newer_version("v0.1.1", "0.1.0"));
        assert!(newer_version("0.2.0", "0.1.9"));
        assert!(newer_version("v1.0.0", "0.99.99"));
        assert!(!newer_version("v0.1.0", "0.1.0"));
        assert!(!newer_version("0.0.9", "0.1.0"));
        assert!(!newer_version("v0.1.1-beta.1", "0.1.0"));
        assert!(!newer_version("v01.2.3", "0.1.0"));
        assert!(!newer_version("v0.1", "0.1.0"));
        assert!(!newer_version("garbage", "0.1.0"));
        assert_eq!(parse_version(" v12.34.56 "), Some((12, 34, 56)));
        assert_eq!(normalize_version("v0.2.0").as_deref(), Some("0.2.0"));
        assert!(same_version("v0.2.0", "0.2.0"));
        assert!(!same_version("v0.2.1", "0.2.0"));
    }
}
