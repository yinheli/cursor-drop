use std::sync::Arc;

use super::{Inner, UpdatePhase, lock_state, persist_config, wake};

mod version;
pub(crate) use version::{newer_version, normalize_version, same_version};

#[cfg(any(target_os = "macos", target_os = "windows"))]
mod imp;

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
