use serde_json::{Map, Value};

use super::action::{ActionError, ActionFailure};
use super::input::SwipeDirection;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct Modifiers {
    pub(crate) primary: bool,
    pub(crate) control: bool,
    pub(crate) alt: bool,
    pub(crate) shift: bool,
    pub(crate) meta: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum KeyId {
    Enter,
    Esc,
    Tab,
    Space,
    Backspace,
    Up,
    Down,
    Left,
    Right,
    Home,
    End,
    Function(u8),
    Letter(u8),
    Digit(u8),
    Minus,
    Equal,
    LeftBracket,
    RightBracket,
    Backslash,
    Semicolon,
    Quote,
    Comma,
    Period,
    Slash,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct KeyChord {
    pub(crate) key: KeyId,
    pub(crate) modifiers: Modifiers,
}

impl KeyId {
    fn parse(raw: &str) -> Option<Self> {
        match raw {
            "enter" => Some(Self::Enter),
            "esc" => Some(Self::Esc),
            "tab" => Some(Self::Tab),
            "space" => Some(Self::Space),
            "backspace" => Some(Self::Backspace),
            "up" => Some(Self::Up),
            "down" => Some(Self::Down),
            "left" => Some(Self::Left),
            "right" => Some(Self::Right),
            "home" => Some(Self::Home),
            "end" => Some(Self::End),
            "minus" => Some(Self::Minus),
            "equal" => Some(Self::Equal),
            "left_bracket" => Some(Self::LeftBracket),
            "right_bracket" => Some(Self::RightBracket),
            "backslash" => Some(Self::Backslash),
            "semicolon" => Some(Self::Semicolon),
            "quote" => Some(Self::Quote),
            "comma" => Some(Self::Comma),
            "period" => Some(Self::Period),
            "slash" => Some(Self::Slash),
            _ => {
                if let Some(number) = raw.strip_prefix('f')
                    && !number.starts_with('0')
                    && let Ok(value) = number.parse::<u8>()
                    && (1..=12).contains(&value)
                    && raw == format!("f{value}")
                {
                    return Some(Self::Function(value));
                }
                let bytes = raw.as_bytes();
                if bytes.len() == 1 && bytes[0].is_ascii_digit() {
                    return Some(Self::Digit(bytes[0]));
                }
                if bytes.len() == 1 && bytes[0].is_ascii_lowercase() {
                    return Some(Self::Letter(bytes[0]));
                }
                None
            }
        }
    }
}

pub(crate) fn copy_chord() -> KeyChord {
    KeyChord {
        key: KeyId::Letter(b'c'),
        modifiers: Modifiers {
            primary: true,
            ..Modifiers::default()
        },
    }
}

pub(crate) fn paste_chord() -> KeyChord {
    KeyChord {
        key: KeyId::Letter(b'v'),
        modifiers: Modifiers {
            primary: true,
            ..Modifiers::default()
        },
    }
}

pub(crate) fn gesture_chord(direction: SwipeDirection) -> KeyChord {
    #[cfg(target_os = "windows")]
    {
        let (key, modifiers) = match direction {
            SwipeDirection::Up => (
                KeyId::Tab,
                Modifiers {
                    meta: true,
                    ..Modifiers::default()
                },
            ),
            SwipeDirection::Down => (
                KeyId::Letter(b'd'),
                Modifiers {
                    meta: true,
                    ..Modifiers::default()
                },
            ),
            SwipeDirection::Left => (
                KeyId::Tab,
                Modifiers {
                    alt: true,
                    ..Modifiers::default()
                },
            ),
            SwipeDirection::Right => (
                KeyId::Tab,
                Modifiers {
                    alt: true,
                    shift: true,
                    ..Modifiers::default()
                },
            ),
        };
        KeyChord { key, modifiers }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let key = match direction {
            SwipeDirection::Up => KeyId::Up,
            SwipeDirection::Down => KeyId::Down,
            SwipeDirection::Left => KeyId::Right,
            SwipeDirection::Right => KeyId::Left,
        };
        KeyChord {
            key,
            modifiers: Modifiers {
                control: true,
                ..Modifiers::default()
            },
        }
    }
}

impl KeyChord {
    pub(crate) fn parse(map: &Map<String, Value>) -> Result<Self, &'static str> {
        for field in map.keys() {
            if field != "key" && field != "modifiers" {
                return Err("unknown field; only key and modifiers are accepted");
            }
        }
        let Some(raw_key) = map.get("key").and_then(Value::as_str) else {
            return Err("key must be a string");
        };
        let Some(key) = KeyId::parse(raw_key) else {
            return Err(
                "key must be enter, esc, tab, space, backspace, up, down, left, right, home, end, minus, equal, left_bracket, right_bracket, backslash, semicolon, quote, comma, period, slash, f1-f12, a-z or 0-9",
            );
        };

        let mut modifiers = Modifiers::default();
        match map.get("modifiers") {
            None | Some(Value::Null) => {}
            Some(Value::Array(items)) => {
                if items.len() > 5 {
                    return Err("modifiers must not contain more than 5 entries");
                }
                for item in items {
                    let Some(name) = item.as_str() else {
                        return Err("modifiers must be strings");
                    };
                    let slot = match name {
                        "primary" => &mut modifiers.primary,
                        "control" => &mut modifiers.control,
                        "alt" => &mut modifiers.alt,
                        "shift" => &mut modifiers.shift,
                        "win" => &mut modifiers.meta,
                        _ => {
                            return Err(
                                "modifiers may only contain primary, control, alt, shift and win",
                            );
                        }
                    };
                    if *slot {
                        return Err("modifiers must not contain duplicates");
                    }
                    *slot = true;
                }
            }
            Some(_) => return Err("modifiers must be an array of strings"),
        }

        Ok(Self { key, modifiers })
    }
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
pub(crate) fn simulate_key_chord(chord: &KeyChord) -> Result<(), ActionFailure> {
    use enigo::{Direction, Enigo, Key, Keyboard, Settings};

    let Some(code) = key_code(chord.key) else {
        return Err(ActionFailure::new(ActionError::KeyFailed));
    };
    let mut enigo = match Enigo::new(&Settings::default()) {
        Ok(enigo) => enigo,
        Err(error) => {
            tracing::warn!("failed to initialize input simulation for key combo: {error}");
            return Err(ActionFailure::new(ActionError::KeyFailed));
        }
    };

    let modifiers = modifier_keys(chord.modifiers);
    let mut pressed: Vec<Key> = Vec::new();
    for modifier in &modifiers {
        match enigo.key(*modifier, Direction::Press) {
            Ok(()) => pressed.push(*modifier),
            Err(error) => {
                tracing::warn!("failed to press modifier key: {error}");
                for held in pressed.iter().rev() {
                    let _ = enigo.key(*held, Direction::Release);
                }
                return Err(ActionFailure::new(ActionError::KeyFailed));
            }
        }
    }

    let click_result = enigo.key(Key::Other(code), Direction::Click);
    let mut release_error = None;
    for modifier in pressed.iter().rev() {
        if let Err(error) = enigo.key(*modifier, Direction::Release)
            && release_error.is_none()
        {
            release_error = Some(error);
        }
    }

    match (click_result, release_error) {
        (Ok(()), None) => Ok(()),
        (Err(error), _) => {
            tracing::warn!("failed to simulate key chord: {error}");
            Err(ActionFailure::new(ActionError::KeyFailed))
        }
        (Ok(()), Some(error)) => {
            tracing::warn!("failed to release modifier key: {error}");
            Err(ActionFailure::new(ActionError::KeyFailed))
        }
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub(crate) fn simulate_key_chord(_chord: &KeyChord) -> Result<(), ActionFailure> {
    Err(ActionFailure::new(ActionError::KeyFailed))
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn modifier_keys(modifiers: Modifiers) -> Vec<enigo::Key> {
    use enigo::Key;

    let mut keys = Vec::new();
    #[cfg(target_os = "macos")]
    {
        if modifiers.control {
            keys.push(Key::Control);
        }
        if modifiers.alt {
            keys.push(Key::Alt);
        }
        if modifiers.shift {
            keys.push(Key::Shift);
        }
        if modifiers.primary || modifiers.meta {
            keys.push(Key::Meta);
        }
    }
    #[cfg(target_os = "windows")]
    {
        if modifiers.primary || modifiers.control {
            keys.push(Key::Control);
        }
        if modifiers.meta {
            keys.push(Key::Meta);
        }
        if modifiers.alt {
            keys.push(Key::Alt);
        }
        if modifiers.shift {
            keys.push(Key::Shift);
        }
    }
    keys
}

#[cfg(target_os = "macos")]
fn key_code(key: KeyId) -> Option<u32> {
    // ANSI key codes avoid enigo's main-thread TIS lookup; letters and digits are physical positions.
    Some(match key {
        KeyId::Enter => 36,
        KeyId::Esc => 53,
        KeyId::Tab => 48,
        KeyId::Space => 49,
        KeyId::Backspace => 51,
        KeyId::Up => 126,
        KeyId::Down => 125,
        KeyId::Left => 123,
        KeyId::Right => 124,
        KeyId::Home => 115,
        KeyId::End => 119,
        KeyId::Function(1) => 122,
        KeyId::Function(2) => 120,
        // enigo 0.6.1 does not set SecondaryFn for F3 (F1/F2/F4-F12 do).
        KeyId::Function(3) => 99,
        KeyId::Function(4) => 118,
        KeyId::Function(5) => 96,
        KeyId::Function(6) => 97,
        KeyId::Function(7) => 98,
        KeyId::Function(8) => 100,
        KeyId::Function(9) => 101,
        KeyId::Function(10) => 109,
        KeyId::Function(11) => 103,
        KeyId::Function(12) => 111,
        KeyId::Minus => 27,
        KeyId::Equal => 24,
        KeyId::LeftBracket => 33,
        KeyId::RightBracket => 30,
        KeyId::Backslash => 42,
        KeyId::Semicolon => 41,
        KeyId::Quote => 39,
        KeyId::Comma => 43,
        KeyId::Period => 47,
        KeyId::Slash => 44,
        KeyId::Letter(b'a') => 0,
        KeyId::Letter(b'b') => 11,
        KeyId::Letter(b'c') => 8,
        KeyId::Letter(b'd') => 2,
        KeyId::Letter(b'e') => 14,
        KeyId::Letter(b'f') => 3,
        KeyId::Letter(b'g') => 5,
        KeyId::Letter(b'h') => 4,
        KeyId::Letter(b'i') => 34,
        KeyId::Letter(b'j') => 38,
        KeyId::Letter(b'k') => 40,
        KeyId::Letter(b'l') => 37,
        KeyId::Letter(b'm') => 46,
        KeyId::Letter(b'n') => 45,
        KeyId::Letter(b'o') => 31,
        KeyId::Letter(b'p') => 35,
        KeyId::Letter(b'q') => 12,
        KeyId::Letter(b'r') => 15,
        KeyId::Letter(b's') => 1,
        KeyId::Letter(b't') => 17,
        KeyId::Letter(b'u') => 32,
        KeyId::Letter(b'v') => 9,
        KeyId::Letter(b'w') => 13,
        KeyId::Letter(b'x') => 7,
        KeyId::Letter(b'y') => 16,
        KeyId::Letter(b'z') => 6,
        KeyId::Digit(b'0') => 29,
        KeyId::Digit(b'1') => 18,
        KeyId::Digit(b'2') => 19,
        KeyId::Digit(b'3') => 20,
        KeyId::Digit(b'4') => 21,
        KeyId::Digit(b'5') => 23,
        KeyId::Digit(b'6') => 22,
        KeyId::Digit(b'7') => 26,
        KeyId::Digit(b'8') => 28,
        KeyId::Digit(b'9') => 25,
        _ => return None,
    })
}

#[cfg(target_os = "windows")]
fn key_code(key: KeyId) -> Option<u32> {
    Some(match key {
        KeyId::Enter => 0x0D,
        KeyId::Esc => 0x1B,
        KeyId::Tab => 0x09,
        KeyId::Space => 0x20,
        KeyId::Backspace => 0x08,
        KeyId::Up => 0x26,
        KeyId::Down => 0x28,
        KeyId::Left => 0x25,
        KeyId::Right => 0x27,
        KeyId::Home => 0x24,
        KeyId::End => 0x23,
        KeyId::Function(n) if (1..=12).contains(&n) => 0x6F + u32::from(n),
        KeyId::Minus => 0xBD,
        KeyId::Equal => 0xBB,
        KeyId::LeftBracket => 0xDB,
        KeyId::RightBracket => 0xDD,
        KeyId::Backslash => 0xDC,
        KeyId::Semicolon => 0xBA,
        KeyId::Quote => 0xDE,
        KeyId::Comma => 0xBC,
        KeyId::Period => 0xBE,
        KeyId::Slash => 0xBF,
        KeyId::Letter(letter) if letter.is_ascii_lowercase() => {
            u32::from(letter.to_ascii_uppercase())
        }
        KeyId::Digit(digit) if digit.is_ascii_digit() => u32::from(digit),
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn parse(value: Value) -> Result<KeyChord, &'static str> {
        let Value::Object(map) = value else {
            unreachable!()
        };
        KeyChord::parse(&map)
    }

    #[test]
    fn parses_valid_keys_and_modifiers() {
        let chord =
            parse(json!({"key": "p", "modifiers": ["primary", "shift"]})).expect("valid chord");
        assert_eq!(chord.key, KeyId::Letter(b'p'));
        assert!(chord.modifiers.primary);
        assert!(chord.modifiers.shift);
        assert!(!chord.modifiers.control);
        assert!(!chord.modifiers.alt);

        assert_eq!(
            parse(json!({"key": "enter"})).unwrap().modifiers,
            Modifiers::default()
        );
        assert_eq!(
            parse(json!({"key": "f12", "modifiers": []})).unwrap().key,
            KeyId::Function(12)
        );
        assert_eq!(
            parse(json!({"key": "f1", "modifiers": null})).unwrap().key,
            KeyId::Function(1)
        );
        assert_eq!(parse(json!({"key": "esc"})).unwrap().key, KeyId::Esc);
        assert_eq!(
            parse(json!({"key": "backspace"})).unwrap().key,
            KeyId::Backspace
        );
        assert_eq!(parse(json!({"key": "left"})).unwrap().key, KeyId::Left);
        assert_eq!(parse(json!({"key": "home"})).unwrap().key, KeyId::Home);
        assert_eq!(parse(json!({"key": "end"})).unwrap().key, KeyId::End);
        let digit =
            parse(json!({"key": "1", "modifiers": ["primary"]})).expect("valid digit chord");
        assert_eq!(digit.key, KeyId::Digit(b'1'));
        assert!(digit.modifiers.primary);
        assert_eq!(parse(json!({"key": "0"})).unwrap().key, KeyId::Digit(b'0'));
        assert_eq!(parse(json!({"key": "9"})).unwrap().key, KeyId::Digit(b'9'));
        assert_eq!(parse(json!({"key": "minus"})).unwrap().key, KeyId::Minus);
        assert_eq!(parse(json!({"key": "equal"})).unwrap().key, KeyId::Equal);
        assert_eq!(
            parse(json!({"key": "left_bracket"})).unwrap().key,
            KeyId::LeftBracket
        );
        assert_eq!(
            parse(json!({"key": "right_bracket"})).unwrap().key,
            KeyId::RightBracket
        );
        assert_eq!(
            parse(json!({"key": "backslash"})).unwrap().key,
            KeyId::Backslash
        );
        assert_eq!(
            parse(json!({"key": "semicolon"})).unwrap().key,
            KeyId::Semicolon
        );
        assert_eq!(parse(json!({"key": "quote"})).unwrap().key, KeyId::Quote);
        assert_eq!(parse(json!({"key": "comma"})).unwrap().key, KeyId::Comma);
        assert_eq!(parse(json!({"key": "period"})).unwrap().key, KeyId::Period);
        assert_eq!(parse(json!({"key": "slash"})).unwrap().key, KeyId::Slash);
        let win = parse(json!({"key": "r", "modifiers": ["win"]})).expect("win chord");
        assert!(win.modifiers.meta);
        assert!(!win.modifiers.primary);
        let all =
            parse(json!({"key": "p", "modifiers": ["primary", "control", "alt", "shift", "win"]}))
                .expect("five modifiers");
        assert!(all.modifiers.meta && all.modifiers.primary && all.modifiers.shift);
    }

    #[test]
    fn rejects_keys_or_modifiers_outside_the_allowlist() {
        assert!(parse(json!({"modifiers": ["primary"]})).is_err());
        assert!(parse(json!({"key": 1})).is_err());
        assert!(parse(json!({"key": "P"})).is_err());
        assert!(parse(json!({"key": "ab"})).is_err());
        assert!(parse(json!({"key": "00"})).is_err());
        assert!(parse(json!({"key": "10"})).is_err());
        assert!(parse(json!({"key": "-1"})).is_err());
        assert!(parse(json!({"key": "１"})).is_err());
        assert!(parse(json!({"key": "a0"})).is_err());
        assert!(parse(json!({"key": "f0"})).is_err());
        assert!(parse(json!({"key": "f13"})).is_err());
        assert!(parse(json!({"key": "f01"})).is_err());
        assert!(parse(json!({"key": "cmd"})).is_err());
        assert!(parse(json!({"key": "p", "modifiers": "primary"})).is_err());
        assert!(parse(json!({"key": "p", "modifiers": [1]})).is_err());
        assert!(parse(json!({"key": "p", "modifiers": ["meta"]})).is_err());
        assert!(parse(json!({"key": "p", "modifiers": ["shift", "shift"]})).is_err());
        assert!(parse(json!({"key": "p", "modifiers": ["win", "win"]})).is_err());
        assert!(parse(json!({"key": "p", "modifiers": ["win", "primary", "control", "alt", "shift", "win"]})).is_err());
        assert!(
            parse(json!({"key": "p", "modifiers": ["primary", "control", "alt", "shift", "alt"]}))
                .is_err()
        );
        assert!(parse(json!({"key": "n", "mods": ["primary"]})).is_err());
        assert!(parse(json!({"key": "enter", "extra": true})).is_err());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_keycode_table_covers_the_allowlist() {
        let letters = [
            ('a', 0),
            ('b', 11),
            ('c', 8),
            ('d', 2),
            ('e', 14),
            ('f', 3),
            ('g', 5),
            ('h', 4),
            ('i', 34),
            ('j', 38),
            ('k', 40),
            ('l', 37),
            ('m', 46),
            ('n', 45),
            ('o', 31),
            ('p', 35),
            ('q', 12),
            ('r', 15),
            ('s', 1),
            ('t', 17),
            ('u', 32),
            ('v', 9),
            ('w', 13),
            ('x', 7),
            ('y', 16),
            ('z', 6),
        ];
        for (letter, code) in letters {
            assert_eq!(
                key_code(KeyId::Letter(letter as u8)),
                Some(code),
                "letter {letter}"
            );
        }
        let digits = [
            ('0', 29),
            ('1', 18),
            ('2', 19),
            ('3', 20),
            ('4', 21),
            ('5', 23),
            ('6', 22),
            ('7', 26),
            ('8', 28),
            ('9', 25),
        ];
        for (digit, code) in digits {
            assert_eq!(
                key_code(KeyId::Digit(digit as u8)),
                Some(code),
                "digit {digit}"
            );
        }
        let functions = [122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111];
        for (index, code) in functions.into_iter().enumerate() {
            assert_eq!(key_code(KeyId::Function(index as u8 + 1)), Some(code));
        }
        assert_eq!(key_code(KeyId::Enter), Some(36));
        assert_eq!(key_code(KeyId::Esc), Some(53));
        assert_eq!(key_code(KeyId::Tab), Some(48));
        assert_eq!(key_code(KeyId::Space), Some(49));
        assert_eq!(key_code(KeyId::Backspace), Some(51));
        assert_eq!(key_code(KeyId::Up), Some(126));
        assert_eq!(key_code(KeyId::Down), Some(125));
        assert_eq!(key_code(KeyId::Left), Some(123));
        assert_eq!(key_code(KeyId::Right), Some(124));
        assert_eq!(key_code(KeyId::Home), Some(115));
        assert_eq!(key_code(KeyId::End), Some(119));
        assert_eq!(key_code(KeyId::Minus), Some(27));
        assert_eq!(key_code(KeyId::Equal), Some(24));
        assert_eq!(key_code(KeyId::LeftBracket), Some(33));
        assert_eq!(key_code(KeyId::RightBracket), Some(30));
        assert_eq!(key_code(KeyId::Backslash), Some(42));
        assert_eq!(key_code(KeyId::Semicolon), Some(41));
        assert_eq!(key_code(KeyId::Quote), Some(39));
        assert_eq!(key_code(KeyId::Comma), Some(43));
        assert_eq!(key_code(KeyId::Period), Some(47));
        assert_eq!(key_code(KeyId::Slash), Some(44));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_modifier_press_order_is_control_option_shift_command() {
        use enigo::Key;

        let all = Modifiers {
            primary: true,
            control: true,
            alt: true,
            shift: true,
            meta: false,
        };
        assert_eq!(
            modifier_keys(all),
            vec![Key::Control, Key::Alt, Key::Shift, Key::Meta]
        );
        let win = Modifiers {
            meta: true,
            ..Modifiers::default()
        };
        assert_eq!(modifier_keys(win), vec![Key::Meta]);
        assert!(modifier_keys(Modifiers::default()).is_empty());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_gesture_chords_match_system_defaults() {
        let ctrl_arrow = |key| KeyChord {
            key,
            modifiers: Modifiers {
                control: true,
                ..Modifiers::default()
            },
        };
        assert_eq!(gesture_chord(SwipeDirection::Up), ctrl_arrow(KeyId::Up));
        assert_eq!(gesture_chord(SwipeDirection::Down), ctrl_arrow(KeyId::Down));
        assert_eq!(
            gesture_chord(SwipeDirection::Left),
            ctrl_arrow(KeyId::Right)
        );
        assert_eq!(
            gesture_chord(SwipeDirection::Right),
            ctrl_arrow(KeyId::Left)
        );
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn windows_vk_table_covers_the_allowlist() {
        assert_eq!(key_code(KeyId::Enter), Some(0x0D));
        assert_eq!(key_code(KeyId::Esc), Some(0x1B));
        assert_eq!(key_code(KeyId::Tab), Some(0x09));
        assert_eq!(key_code(KeyId::Space), Some(0x20));
        assert_eq!(key_code(KeyId::Backspace), Some(0x08));
        assert_eq!(key_code(KeyId::Up), Some(0x26));
        assert_eq!(key_code(KeyId::Down), Some(0x28));
        assert_eq!(key_code(KeyId::Left), Some(0x25));
        assert_eq!(key_code(KeyId::Right), Some(0x27));
        assert_eq!(key_code(KeyId::Home), Some(0x24));
        assert_eq!(key_code(KeyId::End), Some(0x23));
        for n in 1..=12u8 {
            assert_eq!(key_code(KeyId::Function(n)), Some(0x6F + u32::from(n)));
        }
        for letter in b'a'..=b'z' {
            assert_eq!(
                key_code(KeyId::Letter(letter)),
                Some(u32::from(letter.to_ascii_uppercase()))
            );
        }
        for digit in b'0'..=b'9' {
            assert_eq!(key_code(KeyId::Digit(digit)), Some(u32::from(digit)));
        }
        assert_eq!(key_code(KeyId::Minus), Some(0xBD));
        assert_eq!(key_code(KeyId::Equal), Some(0xBB));
        assert_eq!(key_code(KeyId::LeftBracket), Some(0xDB));
        assert_eq!(key_code(KeyId::RightBracket), Some(0xDD));
        assert_eq!(key_code(KeyId::Backslash), Some(0xDC));
        assert_eq!(key_code(KeyId::Semicolon), Some(0xBA));
        assert_eq!(key_code(KeyId::Quote), Some(0xDE));
        assert_eq!(key_code(KeyId::Comma), Some(0xBC));
        assert_eq!(key_code(KeyId::Period), Some(0xBE));
        assert_eq!(key_code(KeyId::Slash), Some(0xBF));
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn windows_modifiers_fold_primary_and_control() {
        use enigo::Key;

        let all = Modifiers {
            primary: true,
            control: true,
            alt: true,
            shift: true,
            meta: false,
        };
        assert_eq!(modifier_keys(all), vec![Key::Control, Key::Alt, Key::Shift]);
        assert_eq!(
            modifier_keys(Modifiers {
                meta: true,
                ..Modifiers::default()
            }),
            vec![Key::Meta]
        );
        assert!(modifier_keys(Modifiers::default()).is_empty());
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn windows_gesture_chords_match_system_defaults() {
        assert_eq!(
            gesture_chord(SwipeDirection::Up),
            KeyChord {
                key: KeyId::Tab,
                modifiers: Modifiers {
                    meta: true,
                    ..Modifiers::default()
                }
            }
        );
        assert_eq!(
            gesture_chord(SwipeDirection::Down),
            KeyChord {
                key: KeyId::Letter(b'd'),
                modifiers: Modifiers {
                    meta: true,
                    ..Modifiers::default()
                }
            }
        );
        assert_eq!(
            gesture_chord(SwipeDirection::Left),
            KeyChord {
                key: KeyId::Tab,
                modifiers: Modifiers {
                    alt: true,
                    ..Modifiers::default()
                }
            }
        );
        assert_eq!(
            gesture_chord(SwipeDirection::Right),
            KeyChord {
                key: KeyId::Tab,
                modifiers: Modifiers {
                    alt: true,
                    shift: true,
                    ..Modifiers::default()
                }
            }
        );
        assert_eq!(
            modifier_keys(Modifiers {
                meta: true,
                ..Modifiers::default()
            }),
            vec![enigo::Key::Meta]
        );
    }
}
