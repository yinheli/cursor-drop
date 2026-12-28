use serde_json::{Map, Value, json};

use super::action::{ActionError, ActionFailure};

pub(crate) const MAX_INPUT_FRAME_BYTES: usize = 4096;
pub(crate) const INPUT_AUTH_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5);
pub(crate) const INPUT_ERROR_REPEAT_INTERVAL: std::time::Duration =
    std::time::Duration::from_millis(400);
pub(crate) const MAX_INPUT_CONNECTIONS: usize = 16;
pub(crate) const MAX_INPUT_HANDSHAKES: usize = 32;
pub(crate) const INPUT_REVALIDATE_INTERVAL: std::time::Duration = std::time::Duration::from_secs(1);
pub(crate) const INPUT_IDLE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(120);
pub(crate) const MAX_MOVE_DELTA: i64 = 512;
pub(crate) const MAX_SCROLL_STEPS: i64 = 20;
pub(crate) const MAX_SCROLL_PIXELS: i64 = 2048;
pub(crate) const MAX_ZOOM_DELTA: i64 = 2000;
#[cfg(any(target_os = "macos", test))]
pub(crate) const ZOOM_DELTA_SCALE: f64 = 10_000.0;
pub(crate) const MAX_MOMENTUM_INPUT: i64 = 10_000;
pub(crate) const MOMENTUM_SCROLL_GAIN: f64 = 1.35;
#[cfg(target_os = "macos")]
pub(crate) const TRACKPAD_SCROLL_DEFAULT: f64 = 0.3125;
#[cfg(target_os = "macos")]
const TRACKPAD_SCROLL_SCALE_MAX: f64 = 2.1;
#[cfg(target_os = "macos")]
pub(crate) fn trackpad_scroll_scale(setting: f64) -> f64 {
    if !setting.is_finite() {
        return 1.0;
    }
    let s = setting.clamp(0.0, 1.0);
    let slope = (TRACKPAD_SCROLL_SCALE_MAX - 1.0) / (1.0 - TRACKPAD_SCROLL_DEFAULT);
    1.0 + slope * (s - TRACKPAD_SCROLL_DEFAULT)
}
pub(crate) const MOMENTUM_FRICTION_SLOW: f64 = 3.6;
pub(crate) const MOMENTUM_FRICTION_FAST: f64 = 1.6;
pub(crate) const MOMENTUM_FRICTION_SPEED: f64 = 1800.0;
pub(crate) const MOMENTUM_MIN_VELOCITY: f64 = 70.0;
pub(crate) const MOMENTUM_STOP_VELOCITY: f64 = 36.0;
pub(crate) const MOMENTUM_MAX_VELOCITY: f64 = 5000.0;
const MAX_TOKEN_BYTES: usize = 512;
pub(crate) const MAX_PING_ID: i64 = 1_000_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum MouseButton {
    Left,
    Right,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SwipeDirection {
    Up,
    Down,
    Left,
    Right,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ScrollPhase {
    DragBegin,
    DragChange,
    DragEnd,
    MomentumBegin,
    MomentumChange,
    MomentumEnd,
}

impl ScrollPhase {
    fn parse(raw: &str) -> Option<Self> {
        match raw {
            "drag_begin" => Some(Self::DragBegin),
            "drag_change" => Some(Self::DragChange),
            "drag_end" => Some(Self::DragEnd),
            "momentum_begin" => Some(Self::MomentumBegin),
            "momentum_change" => Some(Self::MomentumChange),
            "momentum_end" => Some(Self::MomentumEnd),
            _ => None,
        }
    }

    fn is_end(self) -> bool {
        matches!(self, Self::DragEnd | Self::MomentumEnd)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum DragPhase {
    Begin,
    End,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ZoomPhase {
    Begin,
    Change,
    End,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SelectionAction {
    Copy,
    Cancel,
    Paste,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct ScrollDelta {
    pub(crate) x: i32,
    pub(crate) y: i32,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct ScrollMotion {
    pub(crate) x: f64,
    pub(crate) y: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) enum ClientInput {
    Auth(String),
    Ping {
        id: i64,
    },
    Move {
        dx: f64,
        dy: f64,
        t: Option<f64>,
    },
    ScrollSteps {
        steps: i32,
    },
    ScrollPixels {
        pixels: ScrollMotion,
        phase: Option<ScrollPhase>,
        momentum: Option<ScrollDelta>,
        t: Option<f64>,
    },
    ScrollStop,
    Zoom {
        delta: i32,
        phase: ZoomPhase,
    },
    Click {
        button: MouseButton,
    },
    Drag {
        phase: DragPhase,
    },
    Selection {
        action: SelectionAction,
    },
    Gesture {
        direction: SwipeDirection,
    },
}

pub(crate) fn momentum_friction(speed: f64) -> f64 {
    let clamped = (speed.abs() / MOMENTUM_FRICTION_SPEED).min(1.0);
    MOMENTUM_FRICTION_SLOW - (MOMENTUM_FRICTION_SLOW - MOMENTUM_FRICTION_FAST) * clamped
}

pub(crate) fn clamp_momentum_vector(x: f64, y: f64) -> (f64, f64) {
    if !x.is_finite() || !y.is_finite() {
        return (0.0, 0.0);
    }
    let speed = x.hypot(y);
    if speed == 0.0 {
        return (0.0, 0.0);
    }
    let scale = if speed > MOMENTUM_MAX_VELOCITY {
        MOMENTUM_MAX_VELOCITY / speed
    } else {
        1.0
    };
    (x * scale, y * scale)
}

pub(crate) fn decay_momentum_vector(x: f64, y: f64, dt_seconds: f64) -> (f64, f64) {
    if !x.is_finite() || !y.is_finite() || !dt_seconds.is_finite() || dt_seconds <= 0.0 {
        return (x, y);
    }
    let speed = x.hypot(y);
    if speed == 0.0 {
        return (x, y);
    }
    let friction = momentum_friction(speed);
    let scale = (-friction * dt_seconds.min(0.1)).exp();
    (x * scale, y * scale)
}

// Never log the returned auth token.
pub(crate) fn parse_client_message(text: &str) -> Result<ClientInput, &'static str> {
    let value: Value = serde_json::from_str(text).map_err(|_| "message must be valid JSON")?;
    let Value::Object(map) = value else {
        return Err("message must be a JSON object");
    };
    let Some(Value::String(kind)) = map.get("type") else {
        return Err("type must be a string");
    };
    match kind.as_str() {
        "auth" => parse_auth(&map),
        "ping" => parse_ping(&map),
        "move" => parse_move(&map),
        "scroll" => parse_scroll(&map),
        "scroll_stop" => {
            reject_unknown_fields(
                &map,
                &["type"],
                "unknown field; only type is accepted for scroll_stop",
            )?;
            Ok(ClientInput::ScrollStop)
        }
        "zoom" => parse_zoom(&map),
        "click" => parse_click(&map),
        "drag" => parse_drag(&map),
        "selection" => parse_selection(&map),
        "gesture" => parse_gesture(&map),
        _ => Err(
            "type must be auth, ping, move, scroll, scroll_stop, zoom, click, drag, selection or gesture",
        ),
    }
}

fn reject_unknown_fields(
    map: &Map<String, Value>,
    allowed: &[&str],
    message: &'static str,
) -> Result<(), &'static str> {
    if map.keys().any(|key| !allowed.contains(&key.as_str())) {
        Err(message)
    } else {
        Ok(())
    }
}

fn parse_auth(map: &Map<String, Value>) -> Result<ClientInput, &'static str> {
    reject_unknown_fields(
        map,
        &["type", "token"],
        "unknown field; only type and token are accepted",
    )?;
    let Some(token) = map.get("token").and_then(Value::as_str) else {
        return Err("token must be a string");
    };
    if token.is_empty() || token.len() > MAX_TOKEN_BYTES || token.chars().any(char::is_control) {
        return Err("token must be a non-empty token without control characters");
    }
    Ok(ClientInput::Auth(token.to_string()))
}

fn parse_ping(map: &Map<String, Value>) -> Result<ClientInput, &'static str> {
    reject_unknown_fields(
        map,
        &["type", "id"],
        "unknown field; only type and id are accepted for ping",
    )?;
    let id = integer_field(map, "id", "id must be an integer")?;
    if !(0..=MAX_PING_ID).contains(&id) {
        return Err("id must be between 0 and 1000000");
    }
    Ok(ClientInput::Ping { id })
}

fn parse_move(map: &Map<String, Value>) -> Result<ClientInput, &'static str> {
    reject_unknown_fields(
        map,
        &["type", "dx", "dy", "t"],
        "unknown field; only type, dx, dy and t are accepted",
    )?;
    let dx = number_field(map, "dx", "dx must be a number")?;
    let dy = number_field(map, "dy", "dy must be a number")?;
    let max_delta = MAX_MOVE_DELTA as f64;
    if !dx.is_finite() || !dy.is_finite() || dx.abs() > max_delta || dy.abs() > max_delta {
        return Err("dx and dy must be between -512 and 512");
    }
    let t = optional_timestamp_field(map)?;
    Ok(ClientInput::Move { dx, dy, t })
}

fn parse_scroll(map: &Map<String, Value>) -> Result<ClientInput, &'static str> {
    reject_unknown_fields(
        map,
        &[
            "type",
            "steps",
            "pixels",
            "pixelsX",
            "phase",
            "momentum",
            "momentumX",
            "t",
        ],
        "unknown field; only type, steps, pixels, pixelsX, phase, momentum, momentumX and t are accepted",
    )?;
    let has_steps = map.contains_key("steps");
    let has_pixels = map.contains_key("pixels") || map.contains_key("pixelsX");
    if has_steps == has_pixels {
        return Err("scroll requires either steps or pixels/pixelsX");
    }
    if has_steps {
        if map.contains_key("phase")
            || map.contains_key("momentum")
            || map.contains_key("momentumX")
        {
            return Err("phase and momentum are only valid with pixels");
        }
        let steps = integer_field(map, "steps", "steps must be an integer")?;
        if steps == 0 || !(-MAX_SCROLL_STEPS..=MAX_SCROLL_STEPS).contains(&steps) {
            return Err("steps must be between -20 and 20 and not zero");
        }
        return Ok(ClientInput::ScrollSteps {
            steps: steps as i32,
        });
    }
    let phase = match map.get("phase") {
        None => None,
        Some(Value::String(raw)) => {
            Some(ScrollPhase::parse(raw).ok_or("phase must be a valid scroll gesture phase")?)
        }
        Some(_) => return Err("phase must be a string"),
    };
    let pixels_y = optional_number_field(map, "pixels", "pixels must be a number")?;
    let pixels_x = optional_number_field(map, "pixelsX", "pixelsX must be a number")?;
    let max_pixels = MAX_SCROLL_PIXELS as f64;
    for value in [pixels_y, pixels_x] {
        if !value.is_finite() || value.abs() > max_pixels {
            return Err("pixels and pixelsX must be between -2048 and 2048");
        }
    }
    let zero_allowed =
        phase.is_some_and(|phase| phase.is_end() || matches!(phase, ScrollPhase::DragChange));
    if pixels_y == 0.0 && pixels_x == 0.0 && !zero_allowed {
        return Err("pixels may be zero only for drag_change, drag_end or momentum_end");
    }
    let has_momentum = map.contains_key("momentum") || map.contains_key("momentumX");
    let momentum = if has_momentum {
        if phase != Some(ScrollPhase::DragEnd) {
            return Err("momentum is only valid with drag_end");
        }
        let momentum_y = optional_integer_field(map, "momentum", "momentum must be an integer")?;
        let momentum_x = optional_integer_field(map, "momentumX", "momentumX must be an integer")?;
        for value in [momentum_y, momentum_x] {
            if !(-MAX_MOMENTUM_INPUT..=MAX_MOMENTUM_INPUT).contains(&value) {
                return Err("momentum and momentumX must be between -10000 and 10000");
            }
        }
        Some(ScrollDelta {
            x: momentum_x as i32,
            y: momentum_y as i32,
        })
    } else {
        None
    };
    let t = optional_timestamp_field(map)?;
    Ok(ClientInput::ScrollPixels {
        pixels: ScrollMotion {
            x: pixels_x,
            y: pixels_y,
        },
        phase,
        momentum,
        t,
    })
}

fn parse_zoom(map: &Map<String, Value>) -> Result<ClientInput, &'static str> {
    reject_unknown_fields(
        map,
        &["type", "delta", "phase"],
        "unknown field; only type, delta and phase are accepted for zoom",
    )?;
    let delta = integer_field(map, "delta", "delta must be an integer")?;
    if !(-MAX_ZOOM_DELTA..=MAX_ZOOM_DELTA).contains(&delta) {
        return Err("delta must be between -2000 and 2000");
    }
    let phase = match map.get("phase") {
        Some(Value::String(raw)) => match raw.as_str() {
            "begin" => ZoomPhase::Begin,
            "change" => ZoomPhase::Change,
            "end" => ZoomPhase::End,
            _ => return Err("phase must be begin, change or end"),
        },
        Some(_) => return Err("phase must be begin, change or end"),
        None => return Err("phase must be begin, change or end"),
    };
    if phase == ZoomPhase::End && delta != 0 {
        return Err("delta must be zero for end");
    }
    if phase != ZoomPhase::End && delta == 0 {
        return Err("delta must not be zero unless phase is end");
    }
    Ok(ClientInput::Zoom {
        delta: delta as i32,
        phase,
    })
}

fn parse_drag(map: &Map<String, Value>) -> Result<ClientInput, &'static str> {
    reject_unknown_fields(
        map,
        &["type", "phase"],
        "unknown field; only type and phase are accepted for drag",
    )?;
    let phase = match map.get("phase") {
        Some(Value::String(raw)) => match raw.as_str() {
            "begin" => DragPhase::Begin,
            "end" => DragPhase::End,
            _ => return Err("phase must be begin or end"),
        },
        Some(_) => return Err("phase must be begin or end"),
        None => return Err("phase must be begin or end"),
    };
    Ok(ClientInput::Drag { phase })
}

fn parse_selection(map: &Map<String, Value>) -> Result<ClientInput, &'static str> {
    reject_unknown_fields(
        map,
        &["type", "action"],
        "unknown field; only type and action are accepted for selection",
    )?;
    let action = match map.get("action") {
        Some(Value::String(raw)) => match raw.as_str() {
            "copy" => SelectionAction::Copy,
            "cancel" => SelectionAction::Cancel,
            "paste" => SelectionAction::Paste,
            _ => return Err("action must be copy, cancel or paste"),
        },
        Some(_) => return Err("action must be copy, cancel or paste"),
        None => return Err("action must be copy, cancel or paste"),
    };
    Ok(ClientInput::Selection { action })
}

fn parse_gesture(map: &Map<String, Value>) -> Result<ClientInput, &'static str> {
    reject_unknown_fields(
        map,
        &["type", "direction"],
        "unknown field; only type and direction are accepted for gesture",
    )?;
    let direction = match map.get("direction") {
        Some(Value::String(raw)) => match raw.as_str() {
            "up" => SwipeDirection::Up,
            "down" => SwipeDirection::Down,
            "left" => SwipeDirection::Left,
            "right" => SwipeDirection::Right,
            _ => return Err("direction must be up, down, left or right"),
        },
        Some(_) => return Err("direction must be up, down, left or right"),
        None => return Err("direction must be up, down, left or right"),
    };
    Ok(ClientInput::Gesture { direction })
}

fn parse_click(map: &Map<String, Value>) -> Result<ClientInput, &'static str> {
    reject_unknown_fields(
        map,
        &["type", "button"],
        "unknown field; only type and button are accepted",
    )?;
    let Some(button) = map.get("button") else {
        return Err("button must be left or right");
    };
    let Value::String(button) = button else {
        return Err("button must be left or right");
    };
    let button = match button.as_str() {
        "left" => MouseButton::Left,
        "right" => MouseButton::Right,
        _ => return Err("button must be left or right"),
    };
    Ok(ClientInput::Click { button })
}

fn integer_field(
    map: &Map<String, Value>,
    key: &'static str,
    error: &'static str,
) -> Result<i64, &'static str> {
    let Some(value) = map.get(key) else {
        return Err(error);
    };
    let Value::Number(number) = value else {
        return Err(error);
    };
    number.as_i64().ok_or(error)
}

fn optional_integer_field(
    map: &Map<String, Value>,
    key: &'static str,
    error: &'static str,
) -> Result<i64, &'static str> {
    if map.contains_key(key) {
        integer_field(map, key, error)
    } else {
        Ok(0)
    }
}

fn number_field(
    map: &Map<String, Value>,
    key: &'static str,
    error: &'static str,
) -> Result<f64, &'static str> {
    let Some(value) = map.get(key) else {
        return Err(error);
    };
    value
        .as_f64()
        .filter(|number| number.is_finite())
        .ok_or(error)
}

fn optional_number_field(
    map: &Map<String, Value>,
    key: &'static str,
    error: &'static str,
) -> Result<f64, &'static str> {
    let Some(value) = map.get(key) else {
        return Ok(0.0);
    };
    value
        .as_f64()
        .filter(|number| number.is_finite())
        .ok_or(error)
}

fn optional_timestamp_field(map: &Map<String, Value>) -> Result<Option<f64>, &'static str> {
    let Some(value) = map.get("t") else {
        return Ok(None);
    };
    let Some(timestamp) = value.as_f64().filter(|number| number.is_finite()) else {
        return Err("t must be a finite number");
    };
    if !(0.0..=1_000_000_000.0).contains(&timestamp) {
        return Err("t must be between 0 and 1000000000");
    }
    Ok(Some(timestamp))
}

pub(crate) fn ready_json() -> String {
    json!({
        "type": "ready",
        "platform": super::platform_name(),
    })
    .to_string()
}

pub(crate) fn ok_json() -> &'static str {
    r#"{"type":"ok"}"#
}

pub(crate) fn pong_json(id: i64) -> String {
    json!({
        "type": "pong",
        "id": id,
    })
    .to_string()
}

pub(crate) fn error_json(code: &str, error: &str, detail: Option<&str>) -> String {
    let mut value = json!({
        "type": "error",
        "code": code,
        "error": error,
    });
    if let Some(detail) = detail {
        value["errorDetail"] = Value::String(detail.to_string());
    }
    value.to_string()
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
static ENIGO: std::sync::Mutex<Option<enigo::Enigo>> = std::sync::Mutex::new(None);

// One cached Enigo avoids per-frame handle setup and keeps the OS double-click state.
#[cfg(any(target_os = "macos", target_os = "windows"))]
fn with_enigo(
    action: &'static str,
    run: impl FnOnce(&mut enigo::Enigo) -> enigo::InputResult<()>,
) -> Result<(), ActionFailure> {
    use enigo::{Enigo, Settings};

    let mut guard = ENIGO.lock().unwrap_or_else(|error| error.into_inner());
    if guard.is_none() {
        // Relative motion keeps multi-monitor setups and pointer speed settings working.
        let settings = Settings {
            windows_subject_to_mouse_speed_and_acceleration_level: true,
            ..Settings::default()
        };
        let enigo = Enigo::new(&settings).map_err(|error| {
            tracing::warn!("failed to initialize input simulation for {action}: {error}");
            ActionFailure::new(ActionError::MouseFailed)
        })?;
        *guard = Some(enigo);
    }
    let result = match guard.as_mut() {
        Some(enigo) => run(enigo),
        None => Err(enigo::InputError::Simulate("missing input state")),
    };
    if let Err(error) = result {
        tracing::warn!("failed to simulate {action}: {error}");
        *guard = None;
        Err(ActionFailure::new(ActionError::MouseFailed))
    } else {
        Ok(())
    }
}

pub(crate) fn simulate_mouse_move(dx: f64, dy: f64) -> Result<(), ActionFailure> {
    #[cfg(target_os = "macos")]
    {
        if let Some(result) = mac_edge::handle_move(dx, dy) {
            return result;
        }
        mac_edge::post_move(dx, dy)
    }

    #[cfg(target_os = "windows")]
    {
        use enigo::{Coordinate, Mouse};
        use std::sync::Mutex;

        static REMAINDERS: Mutex<[f64; 2]> = Mutex::new([0.0, 0.0]);
        let (ix, iy) = {
            let mut remainders = REMAINDERS.lock().unwrap_or_else(|error| error.into_inner());
            remainders[0] += dx;
            remainders[1] += dy;
            let ix = remainders[0].trunc() as i32;
            let iy = remainders[1].trunc() as i32;
            remainders[0] -= f64::from(ix);
            remainders[1] -= f64::from(iy);
            (ix, iy)
        };
        if ix == 0 && iy == 0 {
            return Ok(());
        }
        with_enigo("mouse move", |enigo| {
            enigo.move_mouse(ix, iy, Coordinate::Rel)
        })
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (dx, dy);
        Err(ActionFailure::new(ActionError::MouseFailed))
    }
}

pub(crate) fn simulate_mouse_scroll(steps: i32) -> Result<(), ActionFailure> {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        use enigo::{Axis, Mouse};

        with_enigo("mouse scroll", |enigo| enigo.scroll(steps, Axis::Vertical))
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = steps;
        Err(ActionFailure::new(ActionError::MouseFailed))
    }
}

#[cfg(target_os = "macos")]
mod mac_scroll {
    use std::ffi::c_void;
    use std::sync::OnceLock;

    use super::ScrollPhase;

    const UNITS_PIXEL: u32 = 0;
    const HID_SYSTEM_STATE: i32 = 1;
    const HID_EVENT_TAP: u32 = 0;
    const IS_CONTINUOUS_FIELD: u32 = 88;
    const SCROLL_PHASE_FIELD: u32 = 99;
    const MOMENTUM_PHASE_FIELD: u32 = 123;
    const SCROLL_PHASE_BEGAN: i64 = 1;
    const SCROLL_PHASE_CHANGED: i64 = 2;
    const SCROLL_PHASE_ENDED: i64 = 4;
    const MOMENTUM_PHASE_BEGIN: i64 = 1;
    const MOMENTUM_PHASE_CONTINUE: i64 = 2;
    const MOMENTUM_PHASE_END: i64 = 3;

    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGEventSourceCreate(state_id: i32) -> *mut c_void;
        fn CGEventCreateScrollWheelEvent2(
            source: *mut c_void,
            units: u32,
            wheel_count: u32,
            wheel1: i32,
            wheel2: i32,
            wheel3: i32,
        ) -> *mut c_void;
        #[cfg(test)]
        fn CGEventGetIntegerValueField(event: *mut c_void, field: u32) -> i64;
        fn CGEventSetIntegerValueField(event: *mut c_void, field: u32, value: i64);
        fn CGEventPost(tap: u32, event: *mut c_void);
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CFRelease(cf: *const c_void);
        fn CFStringCreateWithCString(
            alloc: *const c_void,
            c_str: *const std::ffi::c_char,
            encoding: u32,
        ) -> *const c_void;
        fn CFPreferencesCopyValue(
            key: *const c_void,
            application_id: *const c_void,
            user_name: *const c_void,
            host_name: *const c_void,
        ) -> *const c_void;
        fn CFGetTypeID(cf: *const c_void) -> usize;
        fn CFNumberGetTypeID() -> usize;
        fn CFNumberGetValue(number: *const c_void, the_type: i32, value_ptr: *mut c_void) -> u8;
        static kCFPreferencesAnyApplication: *const c_void;
        static kCFPreferencesCurrentUser: *const c_void;
        static kCFPreferencesAnyHost: *const c_void;
    }

    static SOURCE: OnceLock<usize> = OnceLock::new();

    pub(super) fn event_source() -> *mut c_void {
        let raw = *SOURCE.get_or_init(|| {
            // Long-lived HID source: native gesture phases only work across one event source.
            unsafe { CGEventSourceCreate(HID_SYSTEM_STATE) as usize }
        });
        raw as *mut c_void
    }

    fn phase_fields(phase: Option<ScrollPhase>) -> (i64, i64) {
        match phase {
            None => (0, 0),
            Some(ScrollPhase::DragBegin) => (SCROLL_PHASE_BEGAN, 0),
            Some(ScrollPhase::DragChange) => (SCROLL_PHASE_CHANGED, 0),
            Some(ScrollPhase::DragEnd) => (SCROLL_PHASE_ENDED, 0),
            Some(ScrollPhase::MomentumBegin) => (0, MOMENTUM_PHASE_BEGIN),
            Some(ScrollPhase::MomentumChange) => (0, MOMENTUM_PHASE_CONTINUE),
            Some(ScrollPhase::MomentumEnd) => (0, MOMENTUM_PHASE_END),
        }
    }

    pub(super) fn trackpad_scroll_setting() -> Option<f64> {
        const UTF8: u32 = 0x0800_0100;
        const DOUBLE_TYPE: i32 = 13;
        let key = unsafe {
            CFStringCreateWithCString(
                std::ptr::null(),
                c"com.apple.trackpad.scrolling".as_ptr(),
                UTF8,
            )
        };
        if key.is_null() {
            return None;
        }
        let value = unsafe {
            CFPreferencesCopyValue(
                key,
                kCFPreferencesAnyApplication,
                kCFPreferencesCurrentUser,
                kCFPreferencesAnyHost,
            )
        };
        unsafe { CFRelease(key) };
        if value.is_null() {
            return None;
        }
        let setting = unsafe {
            if CFGetTypeID(value) == CFNumberGetTypeID() {
                let mut number = 0.0_f64;
                let ok = CFNumberGetValue(value, DOUBLE_TYPE, (&mut number as *mut f64).cast());
                (ok != 0 && number.is_finite()).then_some(number)
            } else {
                None
            }
        };
        unsafe { CFRelease(value) };
        setting
    }

    pub(super) fn post(delta: super::ScrollDelta, phase: Option<ScrollPhase>) -> Result<(), ()> {
        // CGEvent wheel1 is inverted: protocol positive scrolls down, so wheel1 = -y.
        // wheel2 uses the same inverted convention for horizontal scrolling (positive = right).
        let event = unsafe {
            CGEventCreateScrollWheelEvent2(event_source(), UNITS_PIXEL, 2, -delta.y, -delta.x, 0)
        };
        if event.is_null() {
            return Err(());
        }
        let (scroll_phase, momentum_phase) = phase_fields(phase);
        unsafe {
            CGEventSetIntegerValueField(event, IS_CONTINUOUS_FIELD, 1);
            if scroll_phase != 0 {
                CGEventSetIntegerValueField(event, SCROLL_PHASE_FIELD, scroll_phase);
            }
            if momentum_phase != 0 {
                CGEventSetIntegerValueField(event, MOMENTUM_PHASE_FIELD, momentum_phase);
            }
            CGEventPost(HID_EVENT_TAP, event);
            CFRelease(event);
        }
        Ok(())
    }

    #[cfg(test)]
    pub(super) fn inspect(
        delta: super::ScrollDelta,
        phase: Option<ScrollPhase>,
    ) -> (i64, i64, i64, i64, i64) {
        let event = unsafe {
            CGEventCreateScrollWheelEvent2(event_source(), UNITS_PIXEL, 2, -delta.y, -delta.x, 0)
        };
        assert!(!event.is_null(), "native scroll event creation failed");
        let (scroll_phase, momentum_phase) = phase_fields(phase);
        unsafe {
            CGEventSetIntegerValueField(event, IS_CONTINUOUS_FIELD, 1);
            if scroll_phase != 0 {
                CGEventSetIntegerValueField(event, SCROLL_PHASE_FIELD, scroll_phase);
            }
            if momentum_phase != 0 {
                CGEventSetIntegerValueField(event, MOMENTUM_PHASE_FIELD, momentum_phase);
            }
            let result = (
                CGEventGetIntegerValueField(event, 96), // pointDeltaAxis1
                CGEventGetIntegerValueField(event, 97), // pointDeltaAxis2
                CGEventGetIntegerValueField(event, IS_CONTINUOUS_FIELD),
                CGEventGetIntegerValueField(event, SCROLL_PHASE_FIELD),
                CGEventGetIntegerValueField(event, MOMENTUM_PHASE_FIELD),
            );
            CFRelease(event);
            result
        }
    }
}

// Background monitor: reading the preference per frame is too slow for 120 Hz scrolling.
#[cfg(target_os = "macos")]
fn system_scroll_scale() -> f64 {
    use std::sync::Once;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::Duration;

    static SCALE_BITS: AtomicU64 = AtomicU64::new(0x3ff0_0000_0000_0000);
    static MONITOR: Once = Once::new();
    MONITOR.call_once(|| {
        let _ = std::thread::Builder::new()
            .name("cursordrop-scroll-speed".into())
            .spawn(|| {
                loop {
                    let scale = mac_scroll::trackpad_scroll_setting()
                        .map(trackpad_scroll_scale)
                        .unwrap_or_else(|| f64::from_bits(SCALE_BITS.load(Ordering::Relaxed)));
                    SCALE_BITS.store(scale.to_bits(), Ordering::Relaxed);
                    std::thread::sleep(Duration::from_secs(2));
                }
            });
    });
    f64::from_bits(SCALE_BITS.load(Ordering::Relaxed))
}

#[cfg(all(target_os = "macos", test))]
fn scale_scroll_pixels(pixels: i32, scale: f64, remainder: &mut f64, is_end: bool) -> i32 {
    scale_scroll_pixels_f64(f64::from(pixels), scale, remainder, is_end)
}

#[cfg(target_os = "macos")]
fn scale_scroll_pixels_f64(pixels: f64, scale: f64, remainder: &mut f64, is_end: bool) -> i32 {
    let scaled = pixels * scale + *remainder;
    let out = scaled.trunc() as i32;
    *remainder = scaled - f64::from(out);
    if is_end {
        *remainder = 0.0;
    }
    out
}

#[cfg(target_os = "macos")]
fn apply_system_scroll_scale_motion(
    delta: ScrollMotion,
    phase: Option<ScrollPhase>,
) -> ScrollDelta {
    use std::sync::Mutex;

    static REMAINDERS: Mutex<[f64; 2]> = Mutex::new([0.0, 0.0]);
    let scale = system_scroll_scale();
    let mut remainders = REMAINDERS.lock().unwrap_or_else(|error| error.into_inner());
    let is_end = matches!(phase, Some(ScrollPhase::DragEnd | ScrollPhase::MomentumEnd));
    ScrollDelta {
        x: scale_scroll_pixels_f64(delta.x, scale, &mut remainders[0], is_end),
        y: scale_scroll_pixels_f64(delta.y, scale, &mut remainders[1], is_end),
    }
}

#[cfg(target_os = "macos")]
fn apply_system_scroll_scale(delta: ScrollDelta, phase: Option<ScrollPhase>) -> ScrollDelta {
    apply_system_scroll_scale_motion(
        ScrollMotion {
            x: f64::from(delta.x),
            y: f64::from(delta.y),
        },
        phase,
    )
}

#[cfg(any(target_os = "windows", test))]
fn accumulate_windows_scroll(
    remainders: &mut [i32; 2],
    delta: ScrollDelta,
    phase: Option<ScrollPhase>,
) -> ScrollDelta {
    const PIXELS_PER_STEP: i32 = 48;
    let is_begin = matches!(
        phase,
        Some(ScrollPhase::DragBegin | ScrollPhase::MomentumBegin)
    );
    let is_end = matches!(phase, Some(ScrollPhase::DragEnd | ScrollPhase::MomentumEnd));
    if is_begin {
        *remainders = [0, 0];
    }
    let axis = |remainder: &mut i32, pixels: i32| -> i32 {
        *remainder = remainder.saturating_add(pixels);
        let steps = *remainder / PIXELS_PER_STEP;
        *remainder -= steps * PIXELS_PER_STEP;
        steps
    };
    let x = axis(&mut remainders[0], delta.x);
    let y = axis(&mut remainders[1], delta.y);
    if is_end {
        *remainders = [0, 0];
    }
    ScrollDelta { x, y }
}

#[cfg(target_os = "windows")]
fn windows_scroll_motion_remainders() -> &'static std::sync::Mutex<[f64; 2]> {
    static REMAINDERS: std::sync::Mutex<[f64; 2]> = std::sync::Mutex::new([0.0, 0.0]);
    &REMAINDERS
}

#[cfg(target_os = "windows")]
fn apply_windows_scroll_motion(delta: ScrollMotion, phase: Option<ScrollPhase>) -> ScrollDelta {
    const PIXELS_PER_STEP: f64 = 48.0;
    let is_begin = matches!(
        phase,
        Some(ScrollPhase::DragBegin | ScrollPhase::MomentumBegin)
    );
    let is_end = matches!(phase, Some(ScrollPhase::DragEnd | ScrollPhase::MomentumEnd));
    let mut remainders = windows_scroll_motion_remainders()
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    if is_begin && remainders[0] == 0.0 && remainders[1] == 0.0 {
        *remainders = [delta.x, delta.y];
    } else {
        remainders[0] += delta.x;
        remainders[1] += delta.y;
    }
    let x = (remainders[0] / PIXELS_PER_STEP).trunc() as i32;
    let y = (remainders[1] / PIXELS_PER_STEP).trunc() as i32;
    remainders[0] -= f64::from(x) * PIXELS_PER_STEP;
    remainders[1] -= f64::from(y) * PIXELS_PER_STEP;
    if is_end {
        *remainders = [0.0, 0.0];
    }
    ScrollDelta { x, y }
}

#[cfg(target_os = "windows")]
fn simulate_windows_scroll_steps(steps: ScrollDelta) -> Result<(), ActionFailure> {
    use enigo::{Axis, Mouse};

    if steps.x == 0 && steps.y == 0 {
        return Ok(());
    }
    with_enigo("mouse scroll", |enigo| {
        if steps.y != 0 {
            enigo.scroll(steps.y, Axis::Vertical)?;
        }
        if steps.x != 0 {
            enigo.scroll(steps.x, Axis::Horizontal)?;
        }
        Ok(())
    })
}

pub(crate) fn simulate_mouse_scroll_pixels(
    delta: ScrollDelta,
    phase: Option<ScrollPhase>,
) -> Result<(), ActionFailure> {
    #[cfg(target_os = "macos")]
    {
        let delta = apply_system_scroll_scale(delta, phase);
        mac_scroll::post(delta, phase).map_err(|()| {
            tracing::warn!("failed to create native scroll event");
            ActionFailure::new(ActionError::MouseFailed)
        })
    }

    #[cfg(target_os = "windows")]
    {
        static REMAINDERS: std::sync::Mutex<[i32; 2]> = std::sync::Mutex::new([0, 0]);
        let mut remainders = REMAINDERS.lock().unwrap_or_else(|error| error.into_inner());
        let steps = accumulate_windows_scroll(&mut remainders, delta, phase);
        drop(remainders);
        if matches!(phase, Some(ScrollPhase::DragEnd | ScrollPhase::MomentumEnd)) {
            *windows_scroll_motion_remainders()
                .lock()
                .unwrap_or_else(|error| error.into_inner()) = [0.0, 0.0];
        }
        simulate_windows_scroll_steps(steps)
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (delta, phase);
        Err(ActionFailure::new(ActionError::MouseFailed))
    }
}

pub(crate) fn simulate_mouse_scroll_motion(
    delta: ScrollMotion,
    phase: Option<ScrollPhase>,
) -> Result<bool, ActionFailure> {
    #[cfg(target_os = "macos")]
    {
        let scaled = apply_system_scroll_scale_motion(delta, phase);
        let is_end = matches!(phase, Some(ScrollPhase::DragEnd | ScrollPhase::MomentumEnd));
        if scaled.x == 0 && scaled.y == 0 && !is_end {
            return Ok(false);
        }
        mac_scroll::post(scaled, phase).map_err(|()| {
            tracing::warn!("failed to create native scroll event");
            ActionFailure::new(ActionError::MouseFailed)
        })?;
        Ok(true)
    }

    #[cfg(target_os = "windows")]
    {
        let steps = apply_windows_scroll_motion(delta, phase);
        if steps.x != 0 || steps.y != 0 {
            simulate_windows_scroll_steps(steps)?;
        }
        let is_end = matches!(phase, Some(ScrollPhase::DragEnd | ScrollPhase::MomentumEnd));
        Ok(steps.x != 0 || steps.y != 0 || is_end)
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (delta, phase);
        Err(ActionFailure::new(ActionError::MouseFailed))
    }
}

#[cfg(target_os = "macos")]
mod mac_zoom {
    use std::ffi::c_void;

    use super::{ZOOM_DELTA_SCALE, ZoomPhase};

    const GESTURE_EVENT_TYPE: u32 = 29;
    const HID_EVENT_TAP: u32 = 0;
    const GESTURE_HID_TYPE_FIELD: u32 = 110;
    const GESTURE_ZOOM_VALUE_FIELD: u32 = 113;
    const GESTURE_PHASE_FIELD: u32 = 132;
    const HID_TYPE_ZOOM: i64 = 8;
    const GESTURE_PHASE_BEGAN: i64 = 1;
    const GESTURE_PHASE_CHANGED: i64 = 2;
    const GESTURE_PHASE_ENDED: i64 = 4;

    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGEventCreate(source: *mut c_void) -> *mut c_void;
        fn CGEventSetType(event: *mut c_void, event_type: u32);
        fn CGEventSetIntegerValueField(event: *mut c_void, field: u32, value: i64);
        fn CGEventSetDoubleValueField(event: *mut c_void, field: u32, value: f64);
        fn CGEventPost(tap: u32, event: *mut c_void);
        #[cfg(test)]
        fn CGEventGetType(event: *mut c_void) -> u32;
        #[cfg(test)]
        fn CGEventGetIntegerValueField(event: *mut c_void, field: u32) -> i64;
        #[cfg(test)]
        fn CGEventGetDoubleValueField(event: *mut c_void, field: u32) -> f64;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CFRelease(cf: *const c_void);
    }

    fn phase_value(phase: ZoomPhase) -> i64 {
        match phase {
            ZoomPhase::Begin => GESTURE_PHASE_BEGAN,
            ZoomPhase::Change => GESTURE_PHASE_CHANGED,
            ZoomPhase::End => GESTURE_PHASE_ENDED,
        }
    }

    pub(super) fn post(delta: i32, phase: ZoomPhase) -> Result<(), ()> {
        let event = unsafe { CGEventCreate(super::mac_scroll::event_source()) };
        if event.is_null() {
            return Err(());
        }
        let magnification = f64::from(delta) / ZOOM_DELTA_SCALE;
        unsafe {
            CGEventSetType(event, GESTURE_EVENT_TYPE);
            CGEventSetIntegerValueField(event, GESTURE_HID_TYPE_FIELD, HID_TYPE_ZOOM);
            CGEventSetIntegerValueField(event, GESTURE_PHASE_FIELD, phase_value(phase));
            CGEventSetDoubleValueField(event, GESTURE_ZOOM_VALUE_FIELD, magnification);
            CGEventPost(HID_EVENT_TAP, event);
            CFRelease(event);
        }
        Ok(())
    }

    #[cfg(test)]
    pub(super) fn inspect(delta: i32, phase: ZoomPhase) -> (u32, i64, i64, f64) {
        let event = unsafe { CGEventCreate(super::mac_scroll::event_source()) };
        assert!(!event.is_null(), "native zoom event creation failed");
        let magnification = f64::from(delta) / ZOOM_DELTA_SCALE;
        unsafe {
            CGEventSetType(event, GESTURE_EVENT_TYPE);
            CGEventSetIntegerValueField(event, GESTURE_HID_TYPE_FIELD, HID_TYPE_ZOOM);
            CGEventSetIntegerValueField(event, GESTURE_PHASE_FIELD, phase_value(phase));
            CGEventSetDoubleValueField(event, GESTURE_ZOOM_VALUE_FIELD, magnification);
            let result = (
                CGEventGetType(event),
                CGEventGetIntegerValueField(event, GESTURE_HID_TYPE_FIELD),
                CGEventGetIntegerValueField(event, GESTURE_PHASE_FIELD),
                CGEventGetDoubleValueField(event, GESTURE_ZOOM_VALUE_FIELD),
            );
            CFRelease(event);
            result
        }
    }
}

#[cfg(target_os = "macos")]
mod mac_edge {
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex, OnceLock};
    use std::time::{Duration, Instant};

    use super::super::action::{ActionError, ActionFailure};

    const HID_EVENT_TAP: u32 = 0;
    const MOUSE_MOVED_EVENT: u32 = 5;
    const LEFT_MOUSE_DRAGGED_EVENT: u32 = 6;
    const RIGHT_MOUSE_DRAGGED_EVENT: u32 = 7;
    const LEFT_MOUSE_BUTTON: u32 = 0;
    const RIGHT_MOUSE_BUTTON: u32 = 1;
    const MOUSE_EVENT_DELTA_X_FIELD: u32 = 4;
    const MOUSE_EVENT_DELTA_Y_FIELD: u32 = 5;
    const EVENT_FLAG_NON_COALESCED: u64 = 0x100;
    const EDGE_INSET: f64 = 1.0;
    const EDGE_TOLERANCE: f64 = 1.0;
    const DISPLAY_REFRESH_INTERVAL: Duration = Duration::from_secs(1);

    #[repr(C)]
    #[derive(Clone, Copy, Debug, PartialEq)]
    struct CGPoint {
        x: f64,
        y: f64,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Debug, PartialEq)]
    struct CGSize {
        width: f64,
        height: f64,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Debug, PartialEq)]
    struct CGRect {
        origin: CGPoint,
        size: CGSize,
    }

    type DisplayReconfigCallback = Option<unsafe extern "C" fn(u32, u32, *mut c_void)>;

    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGEventCreate(source: *mut c_void) -> *mut c_void;
        fn CGEventCreateMouseEvent(
            source: *mut c_void,
            mouse_type: u32,
            cursor_position: CGPoint,
            mouse_button: u32,
        ) -> *mut c_void;
        fn CGEventGetLocation(event: *mut c_void) -> CGPoint;
        fn CGEventSetIntegerValueField(event: *mut c_void, field: u32, value: i64);
        fn CGEventSetFlags(event: *mut c_void, flags: u64);
        fn CGEventPost(tap: u32, event: *mut c_void);
        fn CGGetActiveDisplayList(
            max_displays: u32,
            active_displays: *mut u32,
            display_count: *mut u32,
        ) -> i32;
        fn CGDisplayBounds(display: u32) -> CGRect;
        fn CGDisplayRegisterReconfigurationCallback(
            callback: DisplayReconfigCallback,
            user_info: *mut c_void,
        ) -> i32;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CFRelease(cf: *const c_void);
    }

    #[derive(Clone, Copy, Debug, PartialEq)]
    pub(super) struct Point {
        pub(super) x: f64,
        pub(super) y: f64,
    }

    #[derive(Clone, Copy, Debug, PartialEq)]
    pub(super) struct ScreenRect {
        pub(super) min_x: f64,
        pub(super) min_y: f64,
        pub(super) max_x: f64,
        pub(super) max_y: f64,
    }

    impl ScreenRect {
        fn contains(self, point: Point, tolerance: f64) -> bool {
            point.x >= self.min_x - tolerance
                && point.x <= self.max_x + tolerance
                && point.y >= self.min_y - tolerance
                && point.y <= self.max_y + tolerance
        }

        fn bottom_row(self) -> f64 {
            (self.max_y - EDGE_INSET).max(self.min_y)
        }
    }

    #[derive(Clone, Copy, Debug, PartialEq)]
    pub(super) struct EdgePush {
        pub(super) x: f64,
        pub(super) y: f64,
        pub(super) dx: i32,
        pub(super) dy: i32,
    }

    #[derive(Clone, Copy, Debug, PartialEq)]
    pub(super) enum MovePlan {
        PassThrough,
        BottomPush(EdgePush),
    }

    struct DisplayCache {
        rects: Arc<[ScreenRect]>,
        refreshed_at: Instant,
    }

    static DISPLAY_CACHE: Mutex<Option<DisplayCache>> = Mutex::new(None);
    static DISPLAY_LAYOUT_DIRTY: AtomicBool = AtomicBool::new(true);
    static DISPLAY_CALLBACK: OnceLock<()> = OnceLock::new();

    unsafe extern "C" fn display_reconfigured(_display: u32, _flags: u32, _user_info: *mut c_void) {
        DISPLAY_LAYOUT_DIRTY.store(true, Ordering::Release);
    }

    fn ensure_display_callback() {
        DISPLAY_CALLBACK.get_or_init(|| {
            let _ = unsafe {
                CGDisplayRegisterReconfigurationCallback(
                    Some(display_reconfigured),
                    std::ptr::null_mut(),
                )
            };
        });
    }

    fn query_screens() -> Option<Vec<ScreenRect>> {
        let mut count = 0u32;
        let error = unsafe { CGGetActiveDisplayList(0, std::ptr::null_mut(), &mut count) };
        if error != 0 || count == 0 {
            return None;
        }
        let mut ids = vec![0u32; usize::try_from(count).ok()?];
        let mut actual = 0u32;
        let error = unsafe { CGGetActiveDisplayList(count, ids.as_mut_ptr(), &mut actual) };
        if error != 0 || actual == 0 {
            return None;
        }
        ids.truncate(usize::try_from(actual).ok()?);
        let mut screens = Vec::with_capacity(ids.len());
        for id in ids {
            let bounds = unsafe { CGDisplayBounds(id) };
            if bounds.size.width <= 0.0 || bounds.size.height <= 0.0 {
                continue;
            }
            screens.push(ScreenRect {
                min_x: bounds.origin.x,
                min_y: bounds.origin.y,
                max_x: bounds.origin.x + bounds.size.width,
                max_y: bounds.origin.y + bounds.size.height,
            });
        }
        if screens.is_empty() {
            None
        } else {
            Some(screens)
        }
    }

    fn cached_screens() -> Arc<[ScreenRect]> {
        ensure_display_callback();
        {
            let guard = DISPLAY_CACHE
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            if let Some(cache) = guard.as_ref()
                && !DISPLAY_LAYOUT_DIRTY.load(Ordering::Acquire)
                && cache.refreshed_at.elapsed() < DISPLAY_REFRESH_INTERVAL
            {
                return cache.rects.clone();
            }
        }

        DISPLAY_LAYOUT_DIRTY.store(false, Ordering::Release);
        if let Some(screens) = query_screens() {
            let rects: Arc<[ScreenRect]> = Arc::from(screens);
            let mut guard = DISPLAY_CACHE
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            *guard = Some(DisplayCache {
                rects: rects.clone(),
                refreshed_at: Instant::now(),
            });
            rects
        } else {
            DISPLAY_LAYOUT_DIRTY.store(true, Ordering::Release);
            let guard = DISPLAY_CACHE
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            guard
                .as_ref()
                .map(|cache| cache.rects.clone())
                .unwrap_or_else(|| Arc::from(Vec::<ScreenRect>::new()))
        }
    }

    fn current_cursor() -> Option<Point> {
        let event = unsafe { CGEventCreate(std::ptr::null_mut()) };
        if event.is_null() {
            return None;
        }
        let location = unsafe { CGEventGetLocation(event) };
        unsafe { CFRelease(event) };
        Some(Point {
            x: location.x,
            y: location.y,
        })
    }

    fn mouse_button_bits() -> usize {
        use objc2_app_kit::NSEvent;

        NSEvent::pressedMouseButtons()
    }

    fn mouse_button_down() -> bool {
        mouse_button_bits() != 0
    }

    pub(super) fn plan_move(current: Point, dx: f64, dy: f64, screens: &[ScreenRect]) -> MovePlan {
        if dy <= 0.0 || screens.is_empty() {
            return MovePlan::PassThrough;
        }
        let Some((index, screen)) = screens
            .iter()
            .enumerate()
            .filter(|(_, screen)| screen.contains(current, EDGE_TOLERANCE))
            .max_by(|(_, left), (_, right)| left.max_y.total_cmp(&right.max_y))
        else {
            return MovePlan::PassThrough;
        };

        let target_x = current.x + dx;
        let target_y = current.y + dy;
        let edge_y = screen.bottom_row();
        if target_y <= edge_y {
            return MovePlan::PassThrough;
        }
        if target_x < screen.min_x || target_x > screen.max_x {
            return MovePlan::PassThrough;
        }

        let target = Point {
            x: target_x,
            y: target_y,
        };
        if screens
            .iter()
            .enumerate()
            .any(|(other_index, other)| other_index != index && other.contains(target, 0.0))
        {
            return MovePlan::PassThrough;
        }
        if screens.iter().enumerate().any(|(other_index, other)| {
            other_index != index
                && (other.min_y - screen.max_y).abs() <= EDGE_TOLERANCE
                && target_x >= other.min_x
                && target_x <= other.max_x
        }) {
            return MovePlan::PassThrough;
        }

        MovePlan::BottomPush(EdgePush {
            x: target_x,
            y: edge_y,
            dx: dx.round() as i32,
            dy: dy.round() as i32,
        })
    }

    fn post_edge_push(plan: EdgePush) -> Result<(), ActionFailure> {
        let event = unsafe {
            CGEventCreateMouseEvent(
                super::mac_scroll::event_source(),
                MOUSE_MOVED_EVENT,
                CGPoint {
                    x: plan.x,
                    y: plan.y,
                },
                LEFT_MOUSE_BUTTON,
            )
        };
        if event.is_null() {
            return Err(ActionFailure::new(ActionError::MouseFailed));
        }
        unsafe {
            CGEventSetIntegerValueField(event, MOUSE_EVENT_DELTA_X_FIELD, i64::from(plan.dx));
            CGEventSetIntegerValueField(event, MOUSE_EVENT_DELTA_Y_FIELD, i64::from(plan.dy));
            CGEventSetFlags(event, EVENT_FLAG_NON_COALESCED);
            CGEventPost(HID_EVENT_TAP, event);
            CFRelease(event);
        }
        Ok(())
    }

    pub(super) fn handle_move(dx: f64, dy: f64) -> Option<Result<(), ActionFailure>> {
        if dy <= 0.0 || mouse_button_down() {
            return None;
        }
        let current = current_cursor()?;
        let screens = cached_screens();
        if screens.is_empty() {
            return None;
        }
        match plan_move(current, dx, dy, &screens) {
            MovePlan::PassThrough => None,
            MovePlan::BottomPush(plan) => Some(post_edge_push(plan)),
        }
    }

    pub(super) fn post_move(dx: f64, dy: f64) -> Result<(), ActionFailure> {
        let current =
            current_cursor().ok_or_else(|| ActionFailure::new(ActionError::MouseFailed))?;
        let pressed = mouse_button_bits();
        let (event_type, button) = if pressed & 1 != 0 {
            (LEFT_MOUSE_DRAGGED_EVENT, LEFT_MOUSE_BUTTON)
        } else if pressed & 2 != 0 {
            (RIGHT_MOUSE_DRAGGED_EVENT, RIGHT_MOUSE_BUTTON)
        } else {
            (MOUSE_MOVED_EVENT, LEFT_MOUSE_BUTTON)
        };
        static DELTA_REMAINDERS: Mutex<[f64; 2]> = Mutex::new([0.0, 0.0]);
        let (delta_x, delta_y) = {
            let mut remainders = DELTA_REMAINDERS
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            remainders[0] += dx;
            remainders[1] += dy;
            let delta_x = remainders[0].trunc() as i64;
            let delta_y = remainders[1].trunc() as i64;
            remainders[0] -= delta_x as f64;
            remainders[1] -= delta_y as f64;
            (delta_x, delta_y)
        };
        let dest = CGPoint {
            x: current.x + dx,
            y: current.y + dy,
        };
        let event = unsafe {
            CGEventCreateMouseEvent(super::mac_scroll::event_source(), event_type, dest, button)
        };
        if event.is_null() {
            return Err(ActionFailure::new(ActionError::MouseFailed));
        }
        unsafe {
            CGEventSetIntegerValueField(event, MOUSE_EVENT_DELTA_X_FIELD, delta_x);
            CGEventSetIntegerValueField(event, MOUSE_EVENT_DELTA_Y_FIELD, delta_y);
            CGEventSetFlags(event, EVENT_FLAG_NON_COALESCED);
            CGEventPost(HID_EVENT_TAP, event);
            CFRelease(event);
        }
        Ok(())
    }
}

#[cfg(any(target_os = "windows", test))]
fn accumulate_windows_zoom(remainder: &mut i32, delta: i32, phase: ZoomPhase) -> i32 {
    const ZOOM_UNITS_PER_WHEEL_STEP: i32 = 1200;
    if phase == ZoomPhase::Begin {
        *remainder = 0;
    }
    *remainder = (*remainder).saturating_add(delta);
    let steps = *remainder / ZOOM_UNITS_PER_WHEEL_STEP;
    *remainder -= steps * ZOOM_UNITS_PER_WHEEL_STEP;
    if phase == ZoomPhase::End {
        *remainder = 0;
    }
    steps
}

#[cfg(target_os = "windows")]
fn simulate_windows_zoom(delta: i32, phase: ZoomPhase) -> Result<(), ActionFailure> {
    use std::sync::Mutex;

    use enigo::{Axis, Direction, Key, Keyboard, Mouse};

    static REMAINDER: Mutex<i32> = Mutex::new(0);

    let mut remainder = REMAINDER.lock().unwrap_or_else(|error| error.into_inner());
    let steps = accumulate_windows_zoom(&mut remainder, delta, phase);
    drop(remainder);
    if steps == 0 {
        return Ok(());
    }

    with_enigo("zoom", |enigo| {
        enigo.key(Key::Control, Direction::Press)?;
        // Negative wheel steps zoom in; positive protocol delta means zoom in.
        let scroll_result = enigo.scroll(-steps, Axis::Vertical);
        let release_result = enigo.key(Key::Control, Direction::Release);
        scroll_result?;
        release_result
    })
}

pub(crate) fn simulate_zoom(delta: i32, phase: ZoomPhase) -> Result<(), ActionFailure> {
    #[cfg(target_os = "macos")]
    {
        mac_zoom::post(delta, phase).map_err(|()| {
            tracing::warn!("failed to create native zoom event");
            ActionFailure::new(ActionError::MouseFailed)
        })
    }

    #[cfg(target_os = "windows")]
    {
        simulate_windows_zoom(delta, phase)
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (delta, phase);
        Err(ActionFailure::new(ActionError::MouseFailed))
    }
}

pub(crate) fn simulate_left_button(pressed: bool) -> Result<(), ActionFailure> {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        use enigo::{Button, Direction, Mouse};

        let action = if pressed { "mouse down" } else { "mouse up" };
        let direction = if pressed {
            Direction::Press
        } else {
            Direction::Release
        };
        with_enigo(action, |enigo| enigo.button(Button::Left, direction))
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = pressed;
        Err(ActionFailure::new(ActionError::MouseFailed))
    }
}

pub(crate) fn simulate_mouse_click(button: MouseButton) -> Result<(), ActionFailure> {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        use enigo::{Button, Direction, Mouse};

        let target = match button {
            MouseButton::Left => Button::Left,
            MouseButton::Right => Button::Right,
        };
        with_enigo("mouse click", |enigo| {
            enigo.button(target, Direction::Click)
        })
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = button;
        Err(ActionFailure::new(ActionError::MouseFailed))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_auth_move_and_scroll() {
        assert_eq!(
            parse_client_message(r#"{"type":"auth","token":"dt_abc"}"#),
            Ok(ClientInput::Auth("dt_abc".into()))
        );
        assert_eq!(
            parse_client_message(r#"{"type":"ping","id":7}"#),
            Ok(ClientInput::Ping { id: 7 })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"move","dx":-12,"dy":34}"#),
            Ok(ClientInput::Move {
                dx: -12.0,
                dy: 34.0,
                t: None
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"move","dx":1.5,"dy":-2.25}"#),
            Ok(ClientInput::Move {
                dx: 1.5,
                dy: -2.25,
                t: None
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"move","dx":0,"dy":0,"t":123.5}"#),
            Ok(ClientInput::Move {
                dx: 0.0,
                dy: 0.0,
                t: Some(123.5)
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"scroll","steps":-3}"#),
            Ok(ClientInput::ScrollSteps { steps: -3 })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"scroll","pixels":-120}"#),
            Ok(ClientInput::ScrollPixels {
                pixels: ScrollMotion { x: 0.0, y: -120.0 },
                phase: None,
                momentum: None,
                t: None
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"scroll","pixels":0,"phase":"drag_change","t":42.5}"#),
            Ok(ClientInput::ScrollPixels {
                pixels: ScrollMotion { x: 0.0, y: 0.0 },
                phase: Some(ScrollPhase::DragChange),
                momentum: None,
                t: Some(42.5)
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"scroll","pixels":-12.5,"pixelsX":3.25}"#),
            Ok(ClientInput::ScrollPixels {
                pixels: ScrollMotion { x: 3.25, y: -12.5 },
                phase: None,
                momentum: None,
                t: None
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"scroll","pixelsX":96,"pixels":-30}"#),
            Ok(ClientInput::ScrollPixels {
                pixels: ScrollMotion { x: 96.0, y: -30.0 },
                phase: None,
                momentum: None,
                t: None
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"scroll","pixelsX":96}"#),
            Ok(ClientInput::ScrollPixels {
                pixels: ScrollMotion { x: 96.0, y: 0.0 },
                phase: None,
                momentum: None,
                t: None
            })
        );
        assert_eq!(
            parse_client_message(
                r#"{"type":"scroll","pixels":-18,"pixelsX":24,"phase":"drag_change"}"#
            ),
            Ok(ClientInput::ScrollPixels {
                pixels: ScrollMotion { x: 24.0, y: -18.0 },
                phase: Some(ScrollPhase::DragChange),
                momentum: None,
                t: None
            })
        );
        assert_eq!(
            parse_client_message(
                r#"{"type":"scroll","pixels":0,"phase":"drag_end","momentum":-1200,"momentumX":640}"#
            ),
            Ok(ClientInput::ScrollPixels {
                pixels: ScrollMotion { x: 0.0, y: 0.0 },
                phase: Some(ScrollPhase::DragEnd),
                momentum: Some(ScrollDelta { x: 640, y: -1200 }),
                t: None
            })
        );
        assert_eq!(
            parse_client_message(
                r#"{"type":"scroll","pixels":0,"phase":"drag_end","momentumX":-640}"#
            ),
            Ok(ClientInput::ScrollPixels {
                pixels: ScrollMotion { x: 0.0, y: 0.0 },
                phase: Some(ScrollPhase::DragEnd),
                momentum: Some(ScrollDelta { x: -640, y: 0 }),
                t: None
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"scroll","pixels":-24,"phase":"drag_begin"}"#),
            Ok(ClientInput::ScrollPixels {
                pixels: ScrollMotion { x: 0.0, y: -24.0 },
                phase: Some(ScrollPhase::DragBegin),
                momentum: None,
                t: None
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"scroll","pixels":0,"phase":"drag_end"}"#),
            Ok(ClientInput::ScrollPixels {
                pixels: ScrollMotion { x: 0.0, y: 0.0 },
                phase: Some(ScrollPhase::DragEnd),
                momentum: None,
                t: None
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"scroll","pixels":12,"phase":"momentum_change"}"#),
            Ok(ClientInput::ScrollPixels {
                pixels: ScrollMotion { x: 0.0, y: 12.0 },
                phase: Some(ScrollPhase::MomentumChange),
                momentum: None,
                t: None
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"scroll","pixels":0,"phase":"momentum_end"}"#),
            Ok(ClientInput::ScrollPixels {
                pixels: ScrollMotion { x: 0.0, y: 0.0 },
                phase: Some(ScrollPhase::MomentumEnd),
                momentum: None,
                t: None
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"scroll_stop"}"#),
            Ok(ClientInput::ScrollStop)
        );
        assert_eq!(
            parse_client_message(r#"{"type":"zoom","delta":500,"phase":"begin"}"#),
            Ok(ClientInput::Zoom {
                delta: 500,
                phase: ZoomPhase::Begin
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"zoom","delta":-1200,"phase":"change"}"#),
            Ok(ClientInput::Zoom {
                delta: -1200,
                phase: ZoomPhase::Change
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"zoom","delta":0,"phase":"end"}"#),
            Ok(ClientInput::Zoom {
                delta: 0,
                phase: ZoomPhase::End
            })
        );
        assert_eq!(
            parse_client_message(
                r#"{"type":"scroll","pixels":0,"phase":"drag_end","momentum":-1200}"#
            ),
            Ok(ClientInput::ScrollPixels {
                pixels: ScrollMotion { x: 0.0, y: 0.0 },
                phase: Some(ScrollPhase::DragEnd),
                momentum: Some(ScrollDelta { x: 0, y: -1200 }),
                t: None
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"click","button":"left"}"#),
            Ok(ClientInput::Click {
                button: MouseButton::Left
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"click","button":"right"}"#),
            Ok(ClientInput::Click {
                button: MouseButton::Right
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"drag","phase":"begin"}"#),
            Ok(ClientInput::Drag {
                phase: DragPhase::Begin
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"drag","phase":"end"}"#),
            Ok(ClientInput::Drag {
                phase: DragPhase::End
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"selection","action":"copy"}"#),
            Ok(ClientInput::Selection {
                action: SelectionAction::Copy
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"selection","action":"cancel"}"#),
            Ok(ClientInput::Selection {
                action: SelectionAction::Cancel
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"selection","action":"paste"}"#),
            Ok(ClientInput::Selection {
                action: SelectionAction::Paste
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"gesture","direction":"up"}"#),
            Ok(ClientInput::Gesture {
                direction: SwipeDirection::Up
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"gesture","direction":"down"}"#),
            Ok(ClientInput::Gesture {
                direction: SwipeDirection::Down
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"gesture","direction":"left"}"#),
            Ok(ClientInput::Gesture {
                direction: SwipeDirection::Left
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"gesture","direction":"right"}"#),
            Ok(ClientInput::Gesture {
                direction: SwipeDirection::Right
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"move","dx":512,"dy":-512}"#),
            Ok(ClientInput::Move {
                dx: 512.0,
                dy: -512.0,
                t: None
            })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"scroll","steps":20}"#),
            Ok(ClientInput::ScrollSteps { steps: 20 })
        );
        assert_eq!(
            parse_client_message(r#"{"type":"scroll","pixels":2048}"#),
            Ok(ClientInput::ScrollPixels {
                pixels: ScrollMotion { x: 0.0, y: 2048.0 },
                phase: None,
                momentum: None,
                t: None
            })
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_scroll_events_carry_native_phases_and_direction() {
        assert_eq!(
            mac_scroll::inspect(ScrollDelta { x: 0, y: -27 }, Some(ScrollPhase::DragBegin)),
            (27, 0, 1, 1, 0)
        );
        assert_eq!(
            mac_scroll::inspect(
                ScrollDelta { x: 18, y: 12 },
                Some(ScrollPhase::MomentumChange)
            ),
            (-12, -18, 1, 0, 2)
        );
        assert_eq!(
            mac_scroll::inspect(ScrollDelta { x: 0, y: 0 }, Some(ScrollPhase::MomentumEnd)),
            (0, 0, 1, 0, 3)
        );
        assert_eq!(
            mac_scroll::inspect(ScrollDelta { x: 0, y: -5 }, None),
            (5, 0, 1, 0, 0)
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_zoom_events_use_native_gesture_fields_and_phases() {
        let (event_type, hid_type, phase, magnification) = mac_zoom::inspect(500, ZoomPhase::Begin);
        assert_eq!(event_type, 29);
        assert_eq!(hid_type, 8);
        assert_eq!(phase, 1);
        assert!((magnification - 0.05).abs() < 1e-9);

        let (_, _, phase, magnification) = mac_zoom::inspect(-1200, ZoomPhase::Change);
        assert_eq!(phase, 2);
        assert!(
            (magnification + 0.12).abs() < 1e-4,
            "unexpected magnification {magnification}"
        );

        let (_, _, phase, magnification) = mac_zoom::inspect(0, ZoomPhase::End);
        assert_eq!(phase, 4);
        assert_eq!(magnification, 0.0);
    }

    #[cfg(target_os = "macos")]
    fn screen(min_x: f64, min_y: f64, max_x: f64, max_y: f64) -> mac_edge::ScreenRect {
        mac_edge::ScreenRect {
            min_x,
            min_y,
            max_x,
            max_y,
        }
    }

    #[cfg(target_os = "macos")]
    fn cursor(x: f64, y: f64) -> mac_edge::Point {
        mac_edge::Point { x, y }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_edge_push_clamps_to_outer_bottom_row() {
        let screens = [screen(0.0, 0.0, 1440.0, 900.0)];
        assert_eq!(
            mac_edge::plan_move(cursor(700.0, 895.0), 12.0, 10.0, &screens),
            mac_edge::MovePlan::BottomPush(mac_edge::EdgePush {
                x: 712.0,
                y: 899.0,
                dx: 12,
                dy: 10,
            })
        );
        assert_eq!(
            mac_edge::plan_move(cursor(700.0, 899.0), 0.0, 3.0, &screens),
            mac_edge::MovePlan::BottomPush(mac_edge::EdgePush {
                x: 700.0,
                y: 899.0,
                dx: 0,
                dy: 3,
            })
        );
        assert_eq!(
            mac_edge::plan_move(cursor(700.0, 892.0), 0.0, 7.0, &screens),
            mac_edge::MovePlan::PassThrough
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_edge_push_ignores_non_edge_and_side_exits() {
        let screens = [screen(0.0, 0.0, 1440.0, 900.0)];
        assert_eq!(
            mac_edge::plan_move(cursor(700.0, 899.0), 0.0, -1.0, &screens),
            mac_edge::MovePlan::PassThrough
        );
        assert_eq!(
            mac_edge::plan_move(cursor(700.0, 500.0), 0.0, 10.0, &screens),
            mac_edge::MovePlan::PassThrough
        );
        assert_eq!(
            mac_edge::plan_move(cursor(1435.0, 895.0), 10.0, 10.0, &screens),
            mac_edge::MovePlan::PassThrough
        );
        assert_eq!(
            mac_edge::plan_move(cursor(700.0, 899.0), 0.0, 10.0, &[]),
            mac_edge::MovePlan::PassThrough
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_edge_push_allows_stacked_screen_crossings() {
        let screens = [
            screen(0.0, 0.0, 1440.0, 900.0),
            screen(0.0, 900.0, 1440.0, 1800.0),
        ];
        assert_eq!(
            mac_edge::plan_move(cursor(700.0, 895.0), 0.0, 10.0, &screens),
            mac_edge::MovePlan::PassThrough
        );
        assert_eq!(
            mac_edge::plan_move(cursor(700.0, 899.0), 0.0, 5.0, &screens),
            mac_edge::MovePlan::PassThrough
        );
        assert_eq!(
            mac_edge::plan_move(cursor(700.0, 900.0), 0.0, 1.0, &screens),
            mac_edge::MovePlan::PassThrough
        );
        assert_eq!(
            mac_edge::plan_move(cursor(700.0, 1795.0), 0.0, 10.0, &screens),
            mac_edge::MovePlan::BottomPush(mac_edge::EdgePush {
                x: 700.0,
                y: 1799.0,
                dx: 0,
                dy: 10,
            })
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_edge_push_respects_partial_bottom_overlap() {
        let screens = [
            screen(0.0, 0.0, 1440.0, 900.0),
            screen(700.0, 900.0, 1200.0, 1500.0),
        ];
        assert_eq!(
            mac_edge::plan_move(cursor(300.0, 895.0), 0.0, 10.0, &screens),
            mac_edge::MovePlan::BottomPush(mac_edge::EdgePush {
                x: 300.0,
                y: 899.0,
                dx: 0,
                dy: 10,
            })
        );
        assert_eq!(
            mac_edge::plan_move(cursor(900.0, 895.0), 0.0, 10.0, &screens),
            mac_edge::MovePlan::PassThrough
        );
        assert_eq!(
            mac_edge::plan_move(cursor(650.0, 895.0), 60.0, 10.0, &screens),
            mac_edge::MovePlan::PassThrough
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_edge_push_works_with_mirrored_duplicate_screens() {
        let screens = [
            screen(0.0, 0.0, 1440.0, 900.0),
            screen(0.0, 0.0, 1440.0, 900.0),
        ];
        assert_eq!(
            mac_edge::plan_move(cursor(700.0, 895.0), 0.0, 10.0, &screens),
            mac_edge::MovePlan::BottomPush(mac_edge::EdgePush {
                x: 700.0,
                y: 899.0,
                dx: 0,
                dy: 10,
            })
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn trackpad_scroll_scale_anchors_on_macos_defaults() {
        assert!((trackpad_scroll_scale(TRACKPAD_SCROLL_DEFAULT) - 1.0).abs() < 1e-9);
        assert!((trackpad_scroll_scale(1.0) - 2.1).abs() < 1e-9);
        assert!((trackpad_scroll_scale(0.0) - 0.5).abs() < 1e-9);
        assert!((trackpad_scroll_scale(9.0) - 2.1).abs() < 1e-9);
        assert!((trackpad_scroll_scale(f64::NAN) - 1.0).abs() < 1e-9);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn fractional_motion_scales_without_quantizing_each_packet() {
        let scale = 2.1_f64;
        let mut remainder = 0.0_f64;
        let mut total = 0_i32;
        for _ in 0..10 {
            total += scale_scroll_pixels_f64(0.25, scale, &mut remainder, false);
        }
        assert_eq!(total, 5);
        assert!(remainder.abs() < 1.0);
        let mut end_remainder = 0.6;
        assert_eq!(
            scale_scroll_pixels_f64(0.1, scale, &mut end_remainder, true),
            0
        );
        assert_eq!(end_remainder, 0.0);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn scroll_scaling_preserves_fractional_pixels_across_frames() {
        let scale = trackpad_scroll_scale(1.0);
        let mut remainder = 0.0;
        let mut total = 0;
        for _ in 0..10 {
            total += scale_scroll_pixels(1, scale, &mut remainder, false);
        }
        assert_eq!(total, 21);
        let mut negative_remainder = 0.0;
        assert_eq!(
            scale_scroll_pixels(-1, scale, &mut negative_remainder, false),
            -2
        );
        assert_eq!(
            scale_scroll_pixels(-1, scale, &mut negative_remainder, false),
            -2
        );
        assert_eq!(
            scale_scroll_pixels(0, scale, &mut negative_remainder, true),
            0
        );
        assert_eq!(negative_remainder, 0.0);
    }

    #[test]
    fn windows_zoom_accumulates_steps_and_resets_per_gesture() {
        let mut remainder = 0;
        assert_eq!(
            accumulate_windows_zoom(&mut remainder, 500, ZoomPhase::Begin),
            0
        );
        assert_eq!(remainder, 500);
        assert_eq!(
            accumulate_windows_zoom(&mut remainder, 500, ZoomPhase::Change),
            0
        );
        assert_eq!(
            accumulate_windows_zoom(&mut remainder, 400, ZoomPhase::Change),
            1
        );
        assert_eq!(remainder, 200);
        assert_eq!(
            accumulate_windows_zoom(&mut remainder, 0, ZoomPhase::End),
            0
        );
        assert_eq!(remainder, 0);

        let mut remainder = 900;
        assert_eq!(
            accumulate_windows_zoom(&mut remainder, -1300, ZoomPhase::Begin),
            -1
        );
        assert_eq!(remainder, -100);
        assert_eq!(
            accumulate_windows_zoom(&mut remainder, -1200, ZoomPhase::Change),
            -1
        );
        assert_eq!(remainder, -100);
        assert_eq!(
            accumulate_windows_zoom(&mut remainder, 0, ZoomPhase::End),
            0
        );
        assert_eq!(remainder, 0);

        let mut remainder = 0;
        let mut steps = 0;
        for (index, chunk) in [2000, 2000, 2000, 931].into_iter().enumerate() {
            let phase = if index == 0 {
                ZoomPhase::Begin
            } else {
                ZoomPhase::Change
            };
            steps += accumulate_windows_zoom(&mut remainder, chunk, phase);
        }
        assert_eq!(steps, 5);
        assert_eq!(
            accumulate_windows_zoom(&mut remainder, 0, ZoomPhase::End),
            0
        );
        assert_eq!(remainder, 0);
    }

    #[test]
    fn momentum_curve_matches_touchpad_style_deceleration() {
        assert!((momentum_friction(0.0) - MOMENTUM_FRICTION_SLOW).abs() < 1e-9);
        assert!((momentum_friction(1800.0) - MOMENTUM_FRICTION_FAST).abs() < 1e-9);
        assert!((momentum_friction(9000.0) - MOMENTUM_FRICTION_FAST).abs() < 1e-9);
        let fast = decay_momentum_vector(1800.0, 0.0, 0.01).0;
        let slow = decay_momentum_vector(100.0, 0.0, 0.01).0;
        assert!(fast / 1800.0 > slow / 100.0);
        assert!(fast < 1800.0 && slow < 100.0);
        assert_eq!(decay_momentum_vector(500.0, 0.0, 0.0), (500.0, 0.0));
    }

    #[test]
    fn vector_momentum_clamps_by_speed_and_decays_together() {
        let (x, y) = clamp_momentum_vector(6000.0, 8000.0);
        assert!((x.hypot(y) - MOMENTUM_MAX_VELOCITY).abs() < 1e-9);
        assert!((x / y - 0.75).abs() < 1e-9);
        assert!((x - 3000.0).abs() < 1e-9);
        assert!((y - 4000.0).abs() < 1e-9);
        assert_eq!(clamp_momentum_vector(f64::NAN, 10.0), (0.0, 0.0));
        assert_eq!(clamp_momentum_vector(0.0, 0.0), (0.0, 0.0));

        let (dx, dy) = decay_momentum_vector(1800.0, 0.0, 0.01);
        assert!((1800.0 - dx).abs() > 1.0);
        assert!(dx > 0.0 && dx < 1800.0);
        assert_eq!(dy, 0.0);
        let (x, y) = decay_momentum_vector(300.0, 400.0, 0.01);
        assert!(x.hypot(y) < 500.0);
        assert!((x / y - 0.75).abs() < 1e-9);
        assert_eq!(decay_momentum_vector(300.0, 400.0, 0.0), (300.0, 400.0));
    }

    #[test]
    fn windows_scroll_accumulates_each_axis_and_resets_per_gesture() {
        let mut remainders = [0, 0];
        let delta = accumulate_windows_scroll(
            &mut remainders,
            ScrollDelta { x: 30, y: -20 },
            Some(ScrollPhase::DragBegin),
        );
        assert_eq!(delta, ScrollDelta { x: 0, y: 0 });
        assert_eq!(remainders, [30, -20]);
        let delta = accumulate_windows_scroll(
            &mut remainders,
            ScrollDelta { x: 20, y: -30 },
            Some(ScrollPhase::DragChange),
        );
        assert_eq!(delta, ScrollDelta { x: 1, y: -1 });
        assert_eq!(remainders, [2, -2]);
        // An end frame discards sub-detent remainders so gestures never leak into each other.
        let delta = accumulate_windows_scroll(
            &mut remainders,
            ScrollDelta { x: 0, y: 0 },
            Some(ScrollPhase::DragEnd),
        );
        assert_eq!(delta, ScrollDelta { x: 0, y: 0 });
        assert_eq!(remainders, [0, 0]);
        // A new drag also resets stale input even without an end frame.
        remainders = [40, -40];
        let delta = accumulate_windows_scroll(
            &mut remainders,
            ScrollDelta { x: 10, y: 0 },
            Some(ScrollPhase::DragBegin),
        );
        assert_eq!(delta, ScrollDelta { x: 0, y: 0 });
        assert_eq!(remainders, [10, 0]);
    }

    #[test]
    fn rejects_malformed_unknown_and_out_of_range_messages() {
        for bad in [
            "",
            "not json",
            "[]",
            "null",
            r#"{"type":"ping"}"#,
            r#"{"type":"ping","id":-1}"#,
            r#"{"type":"ping","id":1000001}"#,
            r#"{"type":"ping","id":1.5}"#,
            r#"{"type":"ping","id":"1"}"#,
            r#"{"type":"ping","id":1,"extra":true}"#,
            r#"{"type":1}"#,
            r#"{"type":"auth"}"#,
            r#"{"type":"auth","token":""}"#,
            r#"{"type":"auth","token":7}"#,
            r#"{"type":"auth","token":"dt_abc","extra":1}"#,
            r#"{"type":"move","dx":1}"#,
            r#"{"type":"move","dx":0,"dy":0,"t":-1}"#,
            r#"{"type":"move","dx":1,"dy":0,"t":"now"}"#,
            r#"{"type":"move","dx":"1","dy":2}"#,
            r#"{"type":"move","dx":513,"dy":0}"#,
            r#"{"type":"move","dx":0,"dy":-513}"#,
            r#"{"type":"move","dx":-9223372036854775808,"dy":0}"#,
            r#"{"type":"move","dx":0,"dy":-9223372036854775808}"#,
            r#"{"type":"move","dx":9223372036854775807,"dy":0}"#,
            r#"{"type":"move","dx":1,"dy":2,"modifiers":["shift"]}"#,
            r#"{"type":"scroll","steps":0}"#,
            r#"{"type":"scroll","steps":21}"#,
            r#"{"type":"scroll","steps":-21}"#,
            r#"{"type":"scroll","steps":-9223372036854775808}"#,
            r#"{"type":"scroll","steps":9223372036854775807}"#,
            r#"{"type":"scroll","steps":1,"extra":true}"#,
            r#"{"type":"scroll","steps":1.0}"#,
            r#"{"type":"scroll"}"#,
            r#"{"type":"scroll","steps":1,"pixels":100}"#,
            r#"{"type":"scroll","pixels":0}"#,
            r#"{"type":"scroll","pixels":2049}"#,
            r#"{"type":"scroll","pixels":-2049}"#,
            r#"{"type":"scroll","pixels":-9223372036854775808}"#,
            r#"{"type":"scroll","pixels":2048.5}"#,
            r#"{"type":"scroll","pixels":"12"}"#,
            r#"{"type":"scroll","pixels":10,"extra":1}"#,
            r#"{"type":"scroll","pixels":0}"#,
            r#"{"type":"scroll","pixels":0,"phase":"drag_begin"}"#,
            r#"{"type":"scroll","pixels":0,"phase":"momentum_change"}"#,
            r#"{"type":"scroll","pixels":10,"phase":"bogus"}"#,
            r#"{"type":"scroll","pixels":10,"phase":1}"#,
            r#"{"type":"scroll","steps":1,"phase":"drag_begin"}"#,
            r#"{"type":"scroll","pixels":0,"phase":"drag_end","momentum":10001}"#,
            r#"{"type":"scroll","pixels":0,"phase":"drag_end","momentum":-10001}"#,
            r#"{"type":"scroll","pixels":0,"phase":"drag_change","momentum":100}"#,
            r#"{"type":"scroll","pixels":10,"phase":"drag_end","momentum":"fast"}"#,
            r#"{"type":"scroll","pixels":10,"phase":"drag_end","momentum":1.5}"#,
            r#"{"type":"scroll","steps":1,"momentum":100}"#,
            r#"{"type":"scroll","pixelsX":2049}"#,
            r#"{"type":"scroll","pixelsX":-2049}"#,
            r#"{"type":"scroll","pixelsX":"12"}"#,
            r#"{"type":"scroll","pixels":10,"pixelsX":-9223372036854775808}"#,
            r#"{"type":"scroll","pixelsX":10,"phase":"bogus"}"#,
            r#"{"type":"scroll","pixels":0,"pixelsX":0}"#,
            r#"{"type":"scroll","pixels":0,"pixelsX":0,"phase":"drag_begin"}"#,
            r#"{"type":"scroll","pixels":0,"phase":"drag_change","momentumX":100}"#,
            r#"{"type":"scroll","pixels":0,"phase":"drag_end","momentumX":10001}"#,
            r#"{"type":"scroll","pixels":0,"phase":"drag_end","momentumX":-10001}"#,
            r#"{"type":"scroll","pixels":0,"phase":"drag_end","momentumX":"fast"}"#,
            r#"{"type":"scroll","pixels":10,"pixelsX":10,"extra":1}"#,
            r#"{"type":"scroll","steps":1,"pixelsX":10}"#,
            r#"{"type":"scroll","steps":1,"momentumX":100}"#,
            r#"{"type":"scroll_stop","extra":1}"#,
            r#"{"type":"zoom"}"#,
            r#"{"type":"zoom","delta":100}"#,
            r#"{"type":"zoom","delta":100,"phase":"begin","extra":1}"#,
            r#"{"type":"zoom","delta":0,"phase":"begin"}"#,
            r#"{"type":"zoom","delta":0,"phase":"change"}"#,
            r#"{"type":"zoom","delta":100,"phase":"end"}"#,
            r#"{"type":"zoom","delta":2001,"phase":"begin"}"#,
            r#"{"type":"zoom","delta":-2001,"phase":"change"}"#,
            r#"{"type":"zoom","delta":100.0,"phase":"begin"}"#,
            r#"{"type":"zoom","delta":"100","phase":"begin"}"#,
            r#"{"type":"zoom","delta":100,"phase":"bogus"}"#,
            r#"{"type":"zoom","delta":100,"phase":1}"#,
            r#"{"type":"zoom","delta":-9223372036854775808,"phase":"change"}"#,
            r#"{"type":"click"}"#,
            r#"{"type":"click","button":"middle"}"#,
            r#"{"type":"click","button":1}"#,
            r#"{"type":"click","button":"left","extra":1}"#,
            r#"{"type":"drag"}"#,
            r#"{"type":"drag","phase":"hold"}"#,
            r#"{"type":"drag","phase":"begin","x":1}"#,
            r#"{"type":"drag","phase":1}"#,
            r#"{"type":"selection"}"#,
            r#"{"type":"selection","action":"cut"}"#,
            r#"{"type":"selection","action":"copy","x":1}"#,
            r#"{"type":"selection","action":1}"#,
            r#"{"type":"gesture"}"#,
            r#"{"type":"gesture","direction":"sideways"}"#,
            r#"{"type":"gesture","direction":1}"#,
            r#"{"type":"gesture","direction":"up","x":1}"#,
        ] {
            assert!(
                parse_client_message(bad).is_err(),
                "expected rejection for {bad:?}"
            );
        }
    }

    #[test]
    fn control_protocol_constants_match_theme_client() {
        let source = include_str!("../../../../themes/src/core/controlInput.ts");
        let exported = |name: &str| -> f64 {
            let prefix = format!("export const {name} = ");
            let line = source
                .lines()
                .find_map(|line| line.trim().strip_prefix(&prefix))
                .unwrap_or_else(|| panic!("missing exported constant {name}"));
            let value = line.trim().trim_end_matches(';').trim();
            value
                .parse::<f64>()
                .unwrap_or_else(|_| panic!("{name} is not numeric: {value}"))
        };
        let pairs: [(&str, f64); 12] = [
            ("MAX_MOVE_DELTA", f64::from(super::MAX_MOVE_DELTA as i32)),
            ("MAX_SCROLL_STEPS", super::MAX_SCROLL_STEPS as f64),
            ("MAX_SCROLL_PIXELS", super::MAX_SCROLL_PIXELS as f64),
            ("MAX_ZOOM_DELTA", super::MAX_ZOOM_DELTA as f64),
            ("ZOOM_DELTA_SCALE", super::ZOOM_DELTA_SCALE),
            ("WHEEL_SCROLL_GAIN", super::MOMENTUM_SCROLL_GAIN),
            ("WHEEL_FRICTION_SLOW", super::MOMENTUM_FRICTION_SLOW),
            ("WHEEL_FRICTION_FAST", super::MOMENTUM_FRICTION_FAST),
            ("WHEEL_FRICTION_SPEED", super::MOMENTUM_FRICTION_SPEED),
            ("WHEEL_FLING_MIN_VELOCITY", super::MOMENTUM_MIN_VELOCITY),
            ("WHEEL_STOP_VELOCITY", super::MOMENTUM_STOP_VELOCITY),
            ("WHEEL_MAX_VELOCITY", super::MOMENTUM_MAX_VELOCITY),
        ];
        for (name, expected) in pairs {
            let actual = exported(name);
            assert!(
                (actual - expected).abs() < 1e-9,
                "{name}: theme client has {actual}, desktop core expects {expected}"
            );
        }
    }
}
