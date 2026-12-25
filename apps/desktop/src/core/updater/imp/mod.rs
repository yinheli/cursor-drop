use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use super::{newer_version, normalize_version, same_version};
use crate::core::{APP_VERSION, Inner, UpdatePhase, lock_state, persist_config, wake};

mod download;
mod install;
mod release;

use download::*;
use install::*;
use release::*;

const FIRST_DELAY: Duration = Duration::from_secs(5);
const CHECK_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);
const POLL_INTERVAL: Duration = Duration::from_secs(5 * 60);
const UPDATE_ERROR_FILE: &str = "update-error.log";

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

                let temp_dir =
                    std::env::temp_dir().join(format!("cursordrop-update-{}", std::process::id()));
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
                    // Let the panel paint "installing" before the detached helper waits for exit.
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
        super::set_phase(&inner, UpdatePhase::Failed { version, message });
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
            Some("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef".to_string())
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
        let hash = resolve_expected_hash(&release_with_sums, &release.assets[0], false, &|url| {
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
