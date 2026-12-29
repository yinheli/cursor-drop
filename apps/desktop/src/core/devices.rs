use super::config::{self, Config, StoredDevice};
use super::{
    EphemeralSession, Inner, Notice, PendingRequest, ResolvedOutcome, ResolvedPair, State,
    bump_auth_epoch, ct_eq, device_idle_expired, lock_notices, lock_state, persist_config,
    prune_expired_pending, wake,
};

const LAST_SEEN_PERSIST_INTERVAL_MS: u64 = 2 * 60 * 60 * 1000;
const MAX_PENDING_REQUESTS: usize = 32;

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct DeviceIdentity {
    pub(crate) device_id: String,
    pub(crate) device_name: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum SessionAuth {
    Authorized(DeviceIdentity),
    ReapprovalRequired,
    SessionReapprovalRequired,
    Invalid,
}

pub(crate) enum RegisterPendingError {
    InvalidToken,
    TooManyPending,
}

pub(crate) fn touch_last_seen(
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

fn apply_side_effects(inner: &Inner, should_persist: bool, _changed: bool) {
    if should_persist {
        persist_config(inner);
    }
}

pub(crate) fn authenticate_device(inner: &Inner, token: &str) -> Option<DeviceIdentity> {
    let now_ms = config::now_epoch_ms();
    let mut side_effects = None;
    let mut expired_remembered = false;
    let mut expired_ephemeral = false;
    let mut identity = None;
    {
        let mut state = lock_state(inner);
        let timeout_ms = state.device_idle_timeout_ms;

        if state.config.remember_devices
            && let Some(index) = state
                .config
                .devices
                .iter()
                .position(|device| ct_eq(&device.token, token))
        {
            if device_idle_expired(state.config.devices[index].last_seen_ms, now_ms, timeout_ms) {
                state.config.devices.remove(index);
                expired_remembered = true;
            } else {
                let device = &mut state.config.devices[index];
                let (should_persist, changed) = touch_last_seen(
                    &mut device.last_seen_ms,
                    &mut device.last_seen_persisted_ms,
                    now_ms,
                );
                side_effects = Some((should_persist, changed));
                identity = Some(DeviceIdentity {
                    device_id: device.id.clone(),
                    device_name: device.name.clone(),
                });
            }
        }

        if identity.is_none()
            && !expired_remembered
            && let Some(found_key) = state
                .ephemeral
                .keys()
                .find(|key| ct_eq(key.as_str(), token))
                .cloned()
        {
            let expired = state.ephemeral.get(&found_key).is_some_and(|session| {
                device_idle_expired(session.last_seen_ms, now_ms, timeout_ms)
            });
            if expired {
                state.ephemeral.remove(&found_key);
                expired_ephemeral = true;
            } else if let Some(session) = state.ephemeral.get_mut(&found_key) {
                let changed = touch_ephemeral_last_seen(&mut session.last_seen_ms, now_ms);
                side_effects = Some((false, changed));
                identity = Some(DeviceIdentity {
                    device_id: session.device_id.clone(),
                    device_name: session.name.clone(),
                });
            }
        }
    }

    if expired_remembered {
        bump_auth_epoch(inner);
        persist_config(inner);
        wake(inner);
        return None;
    }
    if expired_ephemeral {
        bump_auth_epoch(inner);
    }
    if let Some((should_persist, changed)) = side_effects {
        apply_side_effects(inner, should_persist, changed);
    }
    identity
}

pub(crate) fn token_valid(inner: &Inner, token: &str) -> bool {
    let now_ms = config::now_epoch_ms();
    let state = lock_state(inner);
    let timeout_ms = state.device_idle_timeout_ms;
    if state.config.remember_devices
        && let Some(device) = state
            .config
            .devices
            .iter()
            .find(|device| ct_eq(&device.token, token))
    {
        return !device_idle_expired(device.last_seen_ms, now_ms, timeout_ms);
    }
    state
        .ephemeral
        .iter()
        .find(|(key, _)| ct_eq(key.as_str(), token))
        .is_some_and(|(_, session)| !device_idle_expired(session.last_seen_ms, now_ms, timeout_ms))
}

pub(crate) fn authenticate_session(inner: &Inner, token: &str) -> SessionAuth {
    let now_ms = config::now_epoch_ms();
    let mut expired_remembered = false;
    let mut expired_ephemeral = false;
    let mut side_effects: Option<(bool, bool)> = None;
    let outcome = {
        let mut state = lock_state(inner);
        let timeout_ms = state.device_idle_timeout_ms;
        let remembered_index = state
            .config
            .devices
            .iter()
            .position(|device| ct_eq(&device.token, token));

        if let Some(index) = remembered_index {
            if device_idle_expired(state.config.devices[index].last_seen_ms, now_ms, timeout_ms) {
                state.config.devices.remove(index);
                expired_remembered = true;
                SessionAuth::Invalid
            } else if state.config.remember_devices {
                let device = &mut state.config.devices[index];
                let (should_persist, changed) = touch_last_seen(
                    &mut device.last_seen_ms,
                    &mut device.last_seen_persisted_ms,
                    now_ms,
                );
                side_effects = Some((should_persist, changed));
                SessionAuth::Authorized(DeviceIdentity {
                    device_id: device.id.clone(),
                    device_name: device.name.clone(),
                })
            } else {
                SessionAuth::ReapprovalRequired
            }
        } else {
            let ephemeral_key = state
                .ephemeral
                .keys()
                .find(|key| ct_eq(key.as_str(), token))
                .cloned();
            match ephemeral_key {
                Some(key) => {
                    if state.ephemeral.get(&key).is_some_and(|session| {
                        device_idle_expired(session.last_seen_ms, now_ms, timeout_ms)
                    }) {
                        state.ephemeral.remove(&key);
                        expired_ephemeral = true;
                        SessionAuth::Invalid
                    } else {
                        SessionAuth::SessionReapprovalRequired
                    }
                }
                None => SessionAuth::Invalid,
            }
        }
    };

    if expired_remembered {
        bump_auth_epoch(inner);
        persist_config(inner);
        wake(inner);
        return outcome;
    }
    if expired_ephemeral {
        bump_auth_epoch(inner);
    }
    if let Some((should_persist, changed)) = side_effects {
        apply_side_effects(inner, should_persist, changed);
    }
    outcome
}

pub(crate) fn register_pending_request(
    inner: &Inner,
    device_id: String,
    device_name: String,
    ip: String,
    provided_token: &str,
    created_at_ms: u64,
) -> Result<String, RegisterPendingError> {
    prune_expired_pending(inner);
    let mut generated_notice = None;
    let result = {
        let mut state = lock_state(inner);
        if provided_token.is_empty() || !ct_eq(provided_token, &state.config.pair_token) {
            Err(RegisterPendingError::InvalidToken)
        } else if let Some(existing) = state
            .pending
            .iter_mut()
            .find(|request| request.device_id == device_id)
        {
            existing.device_name = device_name;
            existing.ip = ip;
            existing.created_at_ms = created_at_ms;
            Ok(existing.id.clone())
        } else if state.pending.len() >= MAX_PENDING_REQUESTS {
            Err(RegisterPendingError::TooManyPending)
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
            Ok(id)
        }
    };

    let request_id = result?;
    if let Some(notice) = generated_notice {
        lock_notices(inner).push(notice);
        wake(inner);
    }
    Ok(request_id)
}

fn unique_request_id(state: &State) -> String {
    loop {
        let id = config::generate_request_id();
        let pending_collision = state.pending.iter().any(|request| request.id == id);
        if !pending_collision && !state.resolved.contains_key(&id) {
            return id;
        }
    }
}

pub(crate) fn resolve_pending(inner: &Inner, request_id: &str, allow: bool) {
    let now_ms = config::now_epoch_ms();
    let now = std::time::Instant::now();
    let resolved_ttl = inner.resolved_ttl;
    let mut should_persist = false;
    let mut auth_changed = false;
    let ttl_ms = u64::try_from(inner.pending_ttl.as_millis()).unwrap_or(u64::MAX);

    let expired_request = {
        let mut state = lock_state(inner);
        let Some(index) = state
            .pending
            .iter()
            .position(|request| request.id == request_id)
        else {
            return;
        };
        let pending = state.pending.remove(index);
        state.resolved.retain(|_, pair| pair.expires_at > now);
        let expired = now_ms.saturating_sub(pending.created_at_ms) >= ttl_ms;
        if !expired {
            let resolved = if allow {
                let token = config::generate_device_token();
                state.config.pair_token = config::generate_pair_token();
                auth_changed = true;

                let pending_name = pending.device_name.clone();
                let pending_ip = pending.ip.clone();
                state.config.devices.retain(|device| {
                    device.id != pending.device_id
                        && !(device.name == pending_name && device.ip == pending_ip)
                });
                state
                    .ephemeral
                    .retain(|_, session| session.device_id != pending.device_id);

                if state.config.remember_devices {
                    state.config.devices.push(StoredDevice {
                        id: pending.device_id.clone(),
                        name: pending.device_name.clone(),
                        ip: pending.ip.clone(),
                        last_seen_ms: now_ms,
                        last_seen_persisted_ms: now_ms,
                        token: token.clone(),
                    });
                    should_persist = true;
                } else {
                    state.ephemeral.insert(
                        token.clone(),
                        EphemeralSession {
                            device_id: pending.device_id.clone(),
                            name: pending.device_name.clone(),
                            ip: pending.ip.clone(),
                            last_seen_ms: now_ms,
                        },
                    );
                    should_persist = true;
                }

                ResolvedPair {
                    outcome: ResolvedOutcome::Approved {
                        token,
                        device_id: pending.device_id,
                        device_name: pending.device_name,
                    },
                    expires_at: now + resolved_ttl,
                }
            } else {
                ResolvedPair {
                    outcome: ResolvedOutcome::Denied,
                    expires_at: now + resolved_ttl,
                }
            };

            state.resolved.insert(request_id.to_string(), resolved);
        }
        expired
    };

    if expired_request {
        wake(inner);
        return;
    }
    if auth_changed {
        bump_auth_epoch(inner);
    }
    if should_persist {
        persist_config(inner);
    }
    wake(inner);
}

pub(crate) fn remove_device(inner: &Inner, device_id: &str) {
    {
        let mut state = lock_state(inner);
        state.config.devices.retain(|device| device.id != device_id);
        state
            .ephemeral
            .retain(|_, session| session.device_id != device_id);
    }
    bump_auth_epoch(inner);
    persist_config(inner);
    wake(inner);
}

pub(crate) fn remove_all_devices(inner: &Inner) {
    {
        let mut state = lock_state(inner);
        state.config.devices.clear();
        state.ephemeral.clear();
    }
    bump_auth_epoch(inner);
    persist_config(inner);
    wake(inner);
}

pub(crate) fn set_remember_devices(inner: &Inner, remember: bool) {
    {
        let mut state = lock_state(inner);
        state.config.remember_devices = remember;
        if !remember {
            state.config.devices.clear();
        }
    }
    bump_auth_epoch(inner);
    persist_config(inner);
    wake(inner);
}

pub(crate) fn retain_active_devices(config: &mut Config, now_ms: u64, timeout_ms: u64) -> bool {
    let before = config.devices.len();
    config
        .devices
        .retain(|device| !device_idle_expired(device.last_seen_ms, now_ms, timeout_ms));
    config.devices.len() != before
}

pub(crate) fn flush_last_seen(config: &mut Config) {
    for device in &mut config.devices {
        if device.last_seen_ms != 0 {
            device.last_seen_persisted_ms = device.last_seen_ms;
        }
    }
}
