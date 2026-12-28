use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use base64::Engine as _;
use rand::Rng as _;
use serde::{Deserialize, Serialize};

use super::history::MessageRecord;
use super::quick_actions::QuickActionsState;
use super::{APP_ID, DEFAULT_PORT, Lang};

pub(crate) fn default_selected_theme() -> String {
    super::DEFAULT_THEME_ID.to_string()
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct StoredDevice {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) ip: String,
    pub(crate) last_seen_ms: u64,
    pub(crate) last_seen_persisted_ms: u64,
    pub(crate) token: String,
}

fn default_remember_devices() -> bool {
    true
}

fn default_auto_update() -> bool {
    true
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct Config {
    pub(crate) pair_token: String,
    pub(crate) port: u16,
    #[serde(default = "default_remember_devices")]
    pub(crate) remember_devices: bool,
    #[serde(default = "default_auto_update")]
    pub(crate) auto_update: bool,
    pub(crate) skipped_update_version: String,
    pub(crate) language: String,
    pub(crate) autostart: bool,
    pub(crate) selected_theme: String,
    pub(crate) selected_interface: String,
    pub(crate) devices: Vec<StoredDevice>,
    pub(crate) quick_actions: QuickActionsState,
    #[serde(rename = "messages", default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) legacy_messages: Vec<MessageRecord>,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            pair_token: String::new(),
            port: DEFAULT_PORT,
            remember_devices: true,
            auto_update: true,
            skipped_update_version: String::new(),
            language: Lang::Zh.code().to_string(),
            autostart: false,
            selected_theme: default_selected_theme(),
            selected_interface: String::new(),
            devices: Vec::new(),
            quick_actions: QuickActionsState::default(),
            legacy_messages: Vec::new(),
        }
    }
}

pub(crate) fn data_dir() -> Result<PathBuf, super::CoreError> {
    if let Some(override_dir) = std::env::var_os("CURSORDROP_DATA_DIR")
        && !override_dir.is_empty()
    {
        return Ok(PathBuf::from(override_dir));
    }
    let base = directories::BaseDirs::new().ok_or_else(|| {
        super::CoreError::Other("could not determine the user data directory".into())
    })?;
    Ok(base.data_dir().join(APP_ID))
}

pub(crate) fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| u64::try_from(duration.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

pub(crate) fn random_urlsafe(byte_len: usize) -> String {
    let mut buf = vec![0u8; byte_len];
    rand::rng().fill_bytes(&mut buf);
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(buf)
}

pub(crate) fn generate_pair_token() -> String {
    random_urlsafe(32)
}

pub(crate) fn generate_device_token() -> String {
    format!("dt_{}", random_urlsafe(24))
}

pub(crate) fn generate_request_id() -> String {
    format!("req_{}", random_urlsafe(16))
}

pub(crate) fn generate_message_id() -> String {
    format!("m_{}", random_urlsafe(12))
}

pub(crate) fn sanitize(mut config: Config) -> (Config, bool) {
    let mut changed = false;

    if !(1024..=65535).contains(&config.port) {
        config.port = DEFAULT_PORT;
        changed = true;
    }

    if config.pair_token.trim().is_empty() {
        config.pair_token = generate_pair_token();
        changed = true;
    }

    let skipped = config.skipped_update_version.trim().to_string();
    if config.skipped_update_version != skipped {
        config.skipped_update_version = skipped;
        changed = true;
    }

    match Lang::parse(&config.language) {
        Some(lang) => {
            let code = lang.code().to_string();
            if config.language != code {
                config.language = code;
                changed = true;
            }
        }
        None => {
            config.language = Lang::Zh.code().to_string();
            changed = true;
        }
    }

    if config.selected_theme.trim().is_empty() {
        config.selected_theme = default_selected_theme();
        changed = true;
    }

    let devices_before = config.devices.len();
    config
        .devices
        .retain(|device| !device.id.is_empty() && !device.token.is_empty());
    if config.devices.len() != devices_before {
        changed = true;
    }

    let quick_actions = std::mem::take(&mut config.quick_actions);
    let (quick_actions, quick_changed) = super::quick_actions::sanitize(quick_actions);
    config.quick_actions = quick_actions;
    if quick_changed {
        changed = true;
    }

    for message in &mut config.legacy_messages {
        if message.status != "delivered" && message.status != "failed" {
            message.status = "failed".to_string();
            changed = true;
        }
        if message.source != "text" && message.source != "dictation" {
            message.source = "text".to_string();
            changed = true;
        }
    }

    (config, changed)
}

fn corrupt_backup_path(path: &Path) -> PathBuf {
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("config.json");
    let stamp = now_epoch_ms();
    let suffix = random_urlsafe(4);
    path.with_file_name(format!("{file_name}.bak-{stamp}-{suffix}"))
}

fn backup_corrupt(path: &Path) {
    let backup = corrupt_backup_path(path);
    match fs::rename(path, &backup) {
        Ok(()) => tracing::warn!("invalid config file backed up for recovery"),
        Err(error) => tracing::warn!("failed to back up invalid config file: {error}"),
    }
}

pub(crate) fn write_bytes_atomic_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let parent = path.parent().ok_or_else(|| {
        std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "path has no parent directory",
        )
    })?;
    fs::create_dir_all(parent)?;

    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("config.json");
    let tmp_name = format!(
        ".{file_name}.tmp-{}-{}-{}",
        std::process::id(),
        now_epoch_ms(),
        random_urlsafe(4)
    );
    let tmp_path = parent.join(tmp_name);

    let write_result = (|| -> std::io::Result<()> {
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&tmp_path)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        Ok(())
    })();

    if let Err(error) = write_result {
        let _ = fs::remove_file(&tmp_path);
        return Err(error);
    }

    // Windows can fail rename with a sharing violation while AV/indexer holds the destination.
    let mut result = fs::rename(&tmp_path, path);
    for delay_ms in [15u64, 30, 60] {
        if result.is_ok() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(delay_ms));
        result = fs::rename(&tmp_path, path);
    }
    match result {
        Ok(()) => Ok(()),
        Err(error) => {
            let _ = fs::remove_file(&tmp_path);
            Err(error)
        }
    }
}

pub(crate) fn write_json_atomic<T: Serialize>(path: &Path, value: &T) -> std::io::Result<()> {
    let bytes = serde_json::to_vec_pretty(value)
        .map_err(|error| std::io::Error::new(std::io::ErrorKind::InvalidData, error))?;
    write_bytes_atomic_private(path, &bytes)
}

pub(crate) fn load_or_init(path: &Path) -> Config {
    let mut needs_save = false;

    let mut config = match fs::read(path) {
        Ok(bytes) => match serde_json::from_slice::<Config>(&bytes) {
            Ok(config) => config,
            Err(error) => {
                tracing::warn!("config file is corrupt; recovering with defaults: {error}");
                backup_corrupt(path);
                needs_save = true;
                Config::default()
            }
        },
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            needs_save = true;
            Config::default()
        }
        Err(error) => {
            tracing::warn!("failed to read config file; using defaults: {error}");
            needs_save = true;
            Config::default()
        }
    };

    let (sanitized, changed) = sanitize(config);
    config = sanitized;
    if changed {
        needs_save = true;
    }

    if needs_save && let Err(error) = write_json_atomic(path, &config) {
        tracing::warn!("failed to persist config: {error}");
    }

    config
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::sync::Arc;
    use std::time::Duration;

    use serde_json::Value;

    use crate::core::test_support::{
        FakeActions, FakeAutostart, FakeTargetWatcher, FakeWindowSource, temp_dir,
    };
    use crate::core::{APP_VERSION, Backend, Lang, PasteStatus};

    #[test]
    fn corrupt_config_is_backed_up_and_recovered() {
        let temp = temp_dir();
        let config_path = temp.0.join("config.json");
        fs::write(&config_path, b"{not valid json").unwrap();

        let backend = Backend::create_for_test(
            temp.0.clone(),
            Arc::new(FakeActions::default()),
            Arc::new(FakeAutostart::default()),
            Arc::new(|| PasteStatus {
                accessibility_granted: true,
                secure_input: false,
            }),
            FakeTargetWatcher::new(),
            Vec::new(),
            FakeWindowSource::new(),
            Duration::from_secs(120),
        )
        .expect("backend starts with repaired config");

        let snapshot = backend.snapshot();
        assert!(snapshot.pair_token.len() >= 22);
        assert!(
            snapshot
                .pair_token
                .chars()
                .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
        );
        assert_eq!(snapshot.version, APP_VERSION);
        assert!(snapshot.remember_devices);
        assert_eq!(snapshot.language, Lang::Zh);
        assert!(!snapshot.autostart);
        assert_eq!(snapshot.custom_theme_dir, temp.0.join("themes"));

        let mut backup_found = false;
        for entry in fs::read_dir(&temp.0).unwrap() {
            let entry = entry.unwrap();
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with("config.json.bak-") {
                backup_found = true;
                assert_eq!(fs::read(entry.path()).unwrap(), b"{not valid json");
            }
        }
        assert!(backup_found, "corrupt config should be backed up by rename");

        let repaired: Value = serde_json::from_slice(&fs::read(&config_path).unwrap()).unwrap();
        assert_eq!(repaired["pairToken"], snapshot.pair_token);
        assert_eq!(repaired["rememberDevices"], true);
        drop(backend);
    }
}
