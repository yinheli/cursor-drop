use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub(crate) const MAX_PROFILES: usize = 20;
pub(crate) const MAX_ACTIONS: usize = 100;
pub(crate) const MAX_PROFILE_NAME_CHARS: usize = 40;
const MAX_LABEL_CHARS: usize = 24;
const MAX_CONTENT_CHARS: usize = 2000;

const NAMED_KEYS: [&str; 21] = [
    "enter",
    "esc",
    "tab",
    "space",
    "backspace",
    "up",
    "down",
    "left",
    "right",
    "home",
    "end",
    "minus",
    "equal",
    "left_bracket",
    "right_bracket",
    "backslash",
    "semicolon",
    "quote",
    "comma",
    "period",
    "slash",
];
const FUNCTION_KEYS: [&str; 12] = [
    "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", "f12",
];
const MODIFIERS: [&str; 5] = ["primary", "control", "alt", "shift", "win"];

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct QuickActionsState {
    pub(crate) profiles: Vec<QuickActionProfile>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct QuickActionProfile {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) active: bool,
    pub(crate) actions: Vec<Value>,
}

fn valid_id(value: &str) -> bool {
    (1..=64).contains(&value.len())
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-'))
}

fn blank_text(value: &str) -> bool {
    value
        .chars()
        .all(|ch| ch.is_whitespace() || ch == '\u{feff}')
}

fn valid_profile_name(value: &str) -> bool {
    let count = value.chars().count();
    (1..=MAX_PROFILE_NAME_CHARS).contains(&count)
        && !blank_text(value)
        && !value.chars().any(char::is_control)
}

fn valid_key_name(value: &str) -> bool {
    NAMED_KEYS.contains(&value)
        || FUNCTION_KEYS.contains(&value)
        || (value.len() == 1
            && (value.as_bytes()[0].is_ascii_lowercase() || value.as_bytes()[0].is_ascii_digit()))
}

fn valid_text(value: &str, max_chars: usize) -> bool {
    let count = value.chars().count();
    count > 0 && count <= max_chars && !blank_text(value)
}

fn valid_localized_text(value: &Value, max_chars: usize) -> bool {
    match value {
        Value::String(text) => valid_text(text, max_chars),
        Value::Object(map) => {
            map.len() == 2
                && map
                    .get("zh")
                    .and_then(Value::as_str)
                    .is_some_and(|text| valid_text(text, max_chars))
                && map
                    .get("en")
                    .and_then(Value::as_str)
                    .is_some_and(|text| valid_text(text, max_chars))
        }
        _ => false,
    }
}

fn valid_action(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let Some(id) = object.get("id").and_then(Value::as_str) else {
        return false;
    };
    if !valid_id(id) {
        return false;
    }
    match object.get("kind").and_then(Value::as_str) {
        Some("key") => {
            if !(4..=5).contains(&object.len())
                || !object.keys().all(|key| {
                    matches!(key.as_str(), "id" | "kind" | "key" | "modifiers" | "label")
                })
            {
                return false;
            }
            let Some(key) = object.get("key").and_then(Value::as_str) else {
                return false;
            };
            if !valid_key_name(key) {
                return false;
            }
            let Some(modifiers) = object.get("modifiers").and_then(Value::as_array) else {
                return false;
            };
            if modifiers.len() > MODIFIERS.len() {
                return false;
            }
            let mut seen = HashSet::new();
            for modifier in modifiers {
                let Some(modifier) = modifier.as_str() else {
                    return false;
                };
                if !MODIFIERS.contains(&modifier) || !seen.insert(modifier) {
                    return false;
                }
            }
            match object.get("label") {
                None => true,
                Some(label) => valid_localized_text(label, MAX_LABEL_CHARS),
            }
        }
        Some("template") => {
            if object.len() != 4
                || !object
                    .keys()
                    .all(|key| matches!(key.as_str(), "id" | "kind" | "label" | "content"))
            {
                return false;
            }
            let Some(label) = object.get("label") else {
                return false;
            };
            let Some(content) = object.get("content") else {
                return false;
            };
            valid_localized_text(label, MAX_LABEL_CHARS)
                && valid_localized_text(content, MAX_CONTENT_CHARS)
        }
        _ => false,
    }
}

fn validate_profile(value: &Value) -> Result<QuickActionProfile, String> {
    let Some(object) = value.as_object() else {
        return Err("Each profile must be an object".to_string());
    };
    if object.len() != 4
        || !object
            .keys()
            .all(|key| matches!(key.as_str(), "id" | "name" | "active" | "actions"))
    {
        return Err("Each profile must contain only id, name, active and actions".to_string());
    }
    let Some(id) = object.get("id").and_then(Value::as_str) else {
        return Err("Profile id must be a string".to_string());
    };
    if !valid_id(id) {
        return Err("Profile id must be 1-64 characters of A-Z a-z 0-9 . _ -".to_string());
    }
    let Some(name) = object.get("name").and_then(Value::as_str) else {
        return Err("Profile name must be a string".to_string());
    };
    if !valid_profile_name(name) {
        return Err(format!(
            "Profile name must be 1-{MAX_PROFILE_NAME_CHARS} non-control characters"
        ));
    }
    let Some(active) = object.get("active").and_then(Value::as_bool) else {
        return Err("Profile active must be a boolean".to_string());
    };
    let Some(actions_value) = object.get("actions").and_then(Value::as_array) else {
        return Err("Profile actions must be an array".to_string());
    };
    if actions_value.len() > MAX_ACTIONS {
        return Err(format!("A profile can have at most {MAX_ACTIONS} actions"));
    }
    let mut action_ids = HashSet::new();
    let mut actions = Vec::with_capacity(actions_value.len());
    for action in actions_value {
        if !valid_action(action) {
            return Err("Profile contains an invalid quick action".to_string());
        }
        let action_id = action
            .get("id")
            .and_then(Value::as_str)
            .expect("validated action id");
        if !action_ids.insert(action_id.to_string()) {
            return Err("Action ids must be unique within a profile".to_string());
        }
        actions.push(action.clone());
    }
    Ok(QuickActionProfile {
        id: id.to_string(),
        name: name.to_string(),
        active,
        actions,
    })
}

pub(crate) fn validate_state(value: &Value) -> Result<QuickActionsState, String> {
    let Some(object) = value.as_object() else {
        return Err("Quick actions payload must be an object".to_string());
    };
    if object.len() != 1 || !object.contains_key("profiles") {
        return Err("Quick actions payload must contain only profiles".to_string());
    }
    let Some(profiles_value) = object.get("profiles").and_then(Value::as_array) else {
        return Err("profiles must be an array".to_string());
    };
    if profiles_value.is_empty() {
        return Err("At least one profile is required".to_string());
    }
    if profiles_value.len() > MAX_PROFILES {
        return Err(format!("At most {MAX_PROFILES} profiles are allowed"));
    }
    let mut profile_ids = HashSet::new();
    let mut profiles = Vec::with_capacity(profiles_value.len());
    for profile_value in profiles_value {
        let profile = validate_profile(profile_value)?;
        if !profile_ids.insert(profile.id.clone()) {
            return Err("Profile ids must be unique".to_string());
        }
        profiles.push(profile);
    }
    let active_count = profiles.iter().filter(|profile| profile.active).count();
    if active_count != 1 {
        return Err("Exactly one profile must be active".to_string());
    }
    Ok(QuickActionsState { profiles })
}

fn strip_legacy_default_label(action: &mut Value) -> bool {
    let Some(object) = action.as_object_mut() else {
        return false;
    };
    if object.get("id").and_then(Value::as_str) != Some("default-new-thread") {
        return false;
    }
    let is_old_default = match object.get("label") {
        Some(Value::Object(label)) => {
            label.len() == 2
                && label.get("zh").and_then(Value::as_str) == Some("新建")
                && label.get("en").and_then(Value::as_str) == Some("New")
        }
        Some(Value::String(label)) => label == "新建" || label == "New",
        _ => false,
    };
    if !is_old_default {
        return false;
    }
    object.remove("label");
    true
}

pub(crate) fn sanitize(state: QuickActionsState) -> (QuickActionsState, bool) {
    let mut changed = false;
    let mut profiles = Vec::new();
    let mut profile_ids = HashSet::new();

    if state.profiles.len() > MAX_PROFILES {
        changed = true;
    }
    for profile in state.profiles.into_iter().take(MAX_PROFILES) {
        if !valid_id(&profile.id)
            || !valid_profile_name(&profile.name)
            || !profile_ids.insert(profile.id.clone())
        {
            changed = true;
            continue;
        }
        if profile.actions.len() > MAX_ACTIONS {
            changed = true;
        }
        let mut actions = Vec::new();
        let mut action_ids = HashSet::new();
        for mut action in profile.actions {
            if strip_legacy_default_label(&mut action) {
                changed = true;
            }
            if actions.len() >= MAX_ACTIONS || !valid_action(&action) {
                changed = true;
                continue;
            }
            let action_id = action
                .get("id")
                .and_then(Value::as_str)
                .expect("validated action id")
                .to_string();
            if !action_ids.insert(action_id) {
                changed = true;
                continue;
            }
            actions.push(action);
        }
        profiles.push(QuickActionProfile {
            id: profile.id,
            name: profile.name,
            active: profile.active,
            actions,
        });
    }

    let active_count = profiles.iter().filter(|profile| profile.active).count();
    if !profiles.is_empty() && active_count != 1 {
        let winner = profiles
            .iter()
            .position(|profile| profile.active)
            .unwrap_or(0);
        for (index, profile) in profiles.iter_mut().enumerate() {
            profile.active = index == winner;
        }
        changed = true;
    }

    (QuickActionsState { profiles }, changed)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn key_names_allow_letters_digits_and_named_keys_only() {
        assert!(valid_key_name("enter"));
        assert!(valid_key_name("f12"));
        assert!(valid_key_name("a"));
        assert!(valid_key_name("z"));
        for digit in '0'..='9' {
            assert!(valid_key_name(&digit.to_string()), "digit {digit}");
        }
        assert!(!valid_key_name("00"));
        assert!(!valid_key_name("10"));
        assert!(!valid_key_name("A"));
        assert!(!valid_key_name("１"));
        assert!(!valid_key_name("-"));
        assert!(!valid_key_name(""));
        for key in [
            "home",
            "end",
            "minus",
            "equal",
            "left_bracket",
            "right_bracket",
            "backslash",
            "semicolon",
            "quote",
            "comma",
            "period",
            "slash",
        ] {
            assert!(valid_key_name(key), "punctuation key {key}");
        }
    }

    #[test]
    fn allowlists_match_the_keys_endpoint() {
        use crate::core::keys::KeyChord;

        fn keys_accept(key: &str, modifiers: &[&str]) -> bool {
            let value = json!({ "key": key, "modifiers": modifiers });
            KeyChord::parse(value.as_object().unwrap()).is_ok()
        }

        fn actions_accept(key: &str, modifiers: &[&str]) -> bool {
            let state = json!({
                "profiles": [{
                    "id": "p-one",
                    "name": "One",
                    "active": true,
                    "actions": [{
                        "id": "a-one",
                        "kind": "key",
                        "key": key,
                        "modifiers": modifiers
                    }]
                }]
            });
            validate_state(&state).is_ok()
        }

        let mut keys: Vec<String> = NAMED_KEYS.iter().map(|key| key.to_string()).collect();
        keys.extend(FUNCTION_KEYS.iter().map(|key| key.to_string()));
        keys.extend(('a'..='z').map(String::from));
        keys.extend(('0'..='9').map(String::from));
        for key in &keys {
            assert!(keys_accept(key, &[]), "keys endpoint rejects {key}");
            assert!(actions_accept(key, &[]), "quick actions rejects {key}");
        }
        for key in ["", "-", "return", "nope"] {
            assert!(!keys_accept(key, &[]), "keys endpoint accepts {key}");
            assert!(!actions_accept(key, &[]), "quick actions accepts {key}");
        }

        let modifiers = ["primary", "control", "alt", "shift", "win"];
        for modifier in modifiers {
            assert!(
                keys_accept("p", &[modifier]),
                "keys endpoint rejects {modifier}"
            );
            assert!(
                actions_accept("p", &[modifier]),
                "quick actions rejects {modifier}"
            );
        }
        for modifier in ["meta", "cmd", "super"] {
            assert!(
                !keys_accept("p", &[modifier]),
                "keys endpoint accepts {modifier}"
            );
            assert!(
                !actions_accept("p", &[modifier]),
                "quick actions accepts {modifier}"
            );
        }
        let all = ["primary", "control", "alt", "shift", "win"];
        assert!(keys_accept("p", &all));
        assert!(actions_accept("p", &all));
        let too_many = ["primary", "control", "alt", "shift", "win", "alt"];
        assert!(!keys_accept("p", &too_many));
        assert!(!actions_accept("p", &too_many));
    }

    #[test]
    fn accepts_punctuation_keys_and_win_modifier_and_rejects_six_modifiers() {
        let valid = json!({
            "profiles": [{
                "id": "p-one",
                "name": "One",
                "active": true,
                "actions": [
                    { "id": "a-1", "kind": "key", "key": "left_bracket", "modifiers": ["shift"] },
                    { "id": "a-2", "kind": "key", "key": "r", "modifiers": ["win"] },
                    { "id": "a-3", "kind": "key", "key": "p", "modifiers": ["primary", "control", "alt", "shift", "win"] }
                ]
            }]
        });
        assert!(validate_state(&valid).is_ok());
        let too_many = json!({
            "profiles": [{
                "id": "p-one",
                "name": "One",
                "active": true,
                "actions": [
                    { "id": "a-1", "kind": "key", "key": "p", "modifiers": ["primary", "control", "alt", "shift", "win", "alt"] }
                ]
            }]
        });
        assert!(validate_state(&too_many).is_err());
    }

    #[test]
    fn validate_state_accepts_valid_profiles_and_rejects_bad_shapes() {
        let valid = json!({
            "profiles": [
                {
                    "id": "p-one",
                    "name": "默认",
                    "active": false,
                    "actions": [
                        { "id": "a-1", "kind": "key", "key": "enter", "modifiers": [] },
                        { "id": "a-3", "kind": "key", "key": "1", "modifiers": ["primary"] }
                    ]
                },
                {
                    "id": "p-two",
                    "name": "Coding",
                    "active": true,
                    "actions": [{
                        "id": "a-2",
                        "kind": "template",
                        "label": {"zh": "继续", "en": "Continue"},
                        "content": "继续"
                    }]
                }
            ]
        });
        let parsed = validate_state(&valid).expect("valid state");
        assert_eq!(parsed.profiles.len(), 2);
        assert!(parsed.profiles[1].active);

        assert!(validate_state(&json!({"profiles": []})).is_err());
        assert!(
            validate_state(&json!({"profiles": [{
            "id": "p-one", "name": "One", "active": true, "actions": []
        }], "extra": true}))
            .is_err()
        );
        assert!(
            validate_state(&json!({"profiles": [{
                "id": "p-one", "name": "One", "active": false, "actions": []
            }]}))
            .is_err()
        );
        assert!(
            validate_state(&json!({"profiles": [{
                "id": "p-one", "name": "One", "active": true, "actions": [
                    {"id": "a-1", "kind": "key", "key": "enter", "modifiers": [], "extra": true}
                ]
            }]}))
            .is_err()
        );
    }

    #[test]
    fn sanitize_drops_invalid_profiles_and_actions_and_repairs_active() {
        let state = QuickActionsState {
            profiles: vec![
                QuickActionProfile {
                    id: "bad id".to_string(),
                    name: "Bad".to_string(),
                    active: true,
                    actions: vec![],
                },
                QuickActionProfile {
                    id: "p-one".to_string(),
                    name: "One".to_string(),
                    active: true,
                    actions: vec![
                        json!({"id": "a-1", "kind": "key", "key": "enter", "modifiers": []}),
                        json!({"id": "a-2", "kind": "key", "key": "nope", "modifiers": []}),
                        json!({"id": "a-3", "kind": "key", "key": "10", "modifiers": []}),
                        json!({"id": "a-1", "kind": "key", "key": "tab", "modifiers": []}),
                    ],
                },
                QuickActionProfile {
                    id: "p-two".to_string(),
                    name: "Two".to_string(),
                    active: true,
                    actions: vec![json!({
                        "id": "default-new-thread",
                        "kind": "key",
                        "key": "n",
                        "modifiers": ["primary"],
                        "label": {"zh": "新建", "en": "New"}
                    })],
                },
            ],
        };
        let (sanitized, changed) = sanitize(state);
        assert!(changed);
        assert_eq!(sanitized.profiles.len(), 2);
        assert!(sanitized.profiles[1].actions[0].get("label").is_none());
        assert_eq!(sanitized.profiles[0].id, "p-one");
        assert!(sanitized.profiles[0].active);
        assert!(!sanitized.profiles[1].active);
        assert_eq!(sanitized.profiles[0].actions.len(), 1);
        assert_eq!(sanitized.profiles[0].actions[0]["id"], "a-1");

        let (again, changed) = sanitize(sanitized.clone());
        assert!(!changed);
        assert_eq!(again, sanitized);
    }
}
