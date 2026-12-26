use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use axum::extract::State;
use axum::extract::ws::rejection::WebSocketUpgradeRejection;
use axum::extract::ws::{Message as WsMessage, WebSocket, WebSocketUpgrade};
use axum::http::StatusCode;
use axum::response::Response;
use tokio::sync::mpsc::UnboundedSender;

use super::action::{ActionFailure, failure_message};
use super::http::json_error;
use super::{Inner, input, keys};

pub(crate) async fn input_socket(
    State(inner): State<Arc<Inner>>,
    ws: Result<WebSocketUpgrade, WebSocketUpgradeRejection>,
) -> Response {
    let Ok(ws) = ws else {
        return json_error(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "WebSocket upgrade required",
        );
    };
    let Ok(handshake_slot) = inner.input_handshakes.clone().try_acquire_owned() else {
        return json_error(
            StatusCode::TOO_MANY_REQUESTS,
            "too_many_connections",
            "Too many control connections",
        );
    };
    ws.max_message_size(input::MAX_INPUT_FRAME_BYTES)
        .max_frame_size(input::MAX_INPUT_FRAME_BYTES)
        .on_upgrade(move |socket| input_session(inner, socket, handshake_slot))
}

#[derive(Clone, Copy, Debug)]
enum InputAction {
    Move {
        dx: i32,
        dy: i32,
    },
    ScrollSteps {
        steps: i32,
    },
    ScrollPixels {
        pixels: input::ScrollDelta,
        phase: Option<input::ScrollPhase>,
        momentum: Option<input::ScrollDelta>,
    },
    ScrollStop,
    Zoom {
        delta: i32,
        phase: input::ZoomPhase,
    },
    Click {
        button: input::MouseButton,
    },
    Drag {
        phase: input::DragPhase,
    },
    Selection {
        action: input::SelectionAction,
    },
    Gesture {
        direction: input::SwipeDirection,
    },
}

const SELECTION_COMMIT_DELAY: Duration = Duration::from_millis(25);

enum MomentumEvent {
    Error(ActionFailure),
}

struct MomentumHandle {
    cancel: Arc<AtomicBool>,
    join: Option<std::thread::JoinHandle<()>>,
}

fn scroll_end_phase(phase: input::ScrollPhase) -> Option<input::ScrollPhase> {
    match phase {
        input::ScrollPhase::DragBegin | input::ScrollPhase::DragChange => {
            Some(input::ScrollPhase::DragEnd)
        }
        input::ScrollPhase::MomentumBegin | input::ScrollPhase::MomentumChange => {
            Some(input::ScrollPhase::MomentumEnd)
        }
        input::ScrollPhase::DragEnd | input::ScrollPhase::MomentumEnd => None,
    }
}

#[derive(Default)]
struct GestureState {
    left_button_down: bool,
    open_scroll_phase: Option<input::ScrollPhase>,
    zoom_open: bool,
}

impl GestureState {
    fn left_button_down(&self) -> bool {
        self.left_button_down
    }

    fn apply_success(&mut self, next_left_down: bool, action_phase: Option<input::ScrollPhase>) {
        self.left_button_down = next_left_down;
        if let Some(phase) = action_phase {
            self.open_scroll_phase = match phase {
                input::ScrollPhase::DragEnd | input::ScrollPhase::MomentumEnd => None,
                other => Some(other),
            };
        }
    }

    fn apply_failure(&mut self, next_left_down: bool) {
        self.left_button_down = next_left_down;
    }

    fn apply_task_panic(&mut self, was_down: bool, may_have_pressed: bool) {
        if was_down || may_have_pressed {
            self.left_button_down = true;
        }
    }

    fn take_scroll_end(&mut self) -> Option<input::ScrollPhase> {
        let phase = self.open_scroll_phase.take()?;
        scroll_end_phase(phase)
    }

    fn apply_zoom_success(&mut self, phase: input::ZoomPhase) {
        self.zoom_open = phase != input::ZoomPhase::End;
    }

    fn apply_zoom_task_panic(&mut self) {
        self.zoom_open = true;
    }

    fn take_zoom_end(&mut self) -> bool {
        std::mem::take(&mut self.zoom_open)
    }
}

fn momentum_post_frame(
    inner: &Inner,
    pixels: input::ScrollDelta,
    phase: input::ScrollPhase,
) -> Result<bool, ActionFailure> {
    let Ok(permit) = inner.send_gate.clone().try_acquire_owned() else {
        return Ok(false);
    };
    let result = inner.actions.scroll_pixels(pixels, Some(phase));
    drop(permit);
    result.map(|()| true)
}

fn momentum_post_end(inner: &Inner, phase: input::ScrollPhase) -> Result<(), ActionFailure> {
    let Ok(permit) = inner
        .runtime
        .block_on(inner.send_gate.clone().acquire_owned())
    else {
        return Ok(());
    };
    let result = inner.actions.scroll_end(phase);
    drop(permit);
    result
}

fn control_error_message(code: &str) -> &'static str {
    if code == "internal" {
        "Internal input error"
    } else {
        failure_message(code)
    }
}

fn momentum_thread(
    inner: Arc<Inner>,
    mut velocity_x: f64,
    mut velocity_y: f64,
    cancel: Arc<AtomicBool>,
    events: UnboundedSender<MomentumEvent>,
) {
    const TICK: Duration = Duration::from_micros(8_333);
    let mut last = Instant::now();
    let mut deadline = last;
    let mut pixel_remainder_x = 0.0_f64;
    let mut pixel_remainder_y = 0.0_f64;
    let mut phase_started = false;
    let mut failure: Option<ActionFailure> = None;

    while !cancel.load(Ordering::Relaxed) {
        deadline += TICK;
        let now = Instant::now();
        if deadline > now {
            std::thread::sleep(deadline - now);
        }
        if cancel.load(Ordering::Relaxed) {
            break;
        }
        let now = Instant::now();
        let dt = now.duration_since(last).as_secs_f64().min(0.05);
        last = now;
        if dt <= 0.0 {
            continue;
        }

        // Positive wheel velocity scrolls up/left; protocol pixels are positive down/right.
        pixel_remainder_x += -velocity_x * dt * input::MOMENTUM_SCROLL_GAIN;
        pixel_remainder_y += -velocity_y * dt * input::MOMENTUM_SCROLL_GAIN;
        let dx = pixel_remainder_x.trunc() as i32;
        let dy = pixel_remainder_y.trunc() as i32;
        if dx != 0 || dy != 0 {
            pixel_remainder_x -= f64::from(dx);
            pixel_remainder_y -= f64::from(dy);
            let phase = if phase_started {
                input::ScrollPhase::MomentumChange
            } else {
                input::ScrollPhase::MomentumBegin
            };
            match momentum_post_frame(&inner, input::ScrollDelta { x: dx, y: dy }, phase) {
                Ok(true) => phase_started = true,
                Ok(false) => {}
                Err(error) => {
                    failure = Some(error);
                    break;
                }
            }
        }

        (velocity_x, velocity_y) = input::decay_momentum_vector(velocity_x, velocity_y, dt);
        if velocity_x.hypot(velocity_y) <= input::MOMENTUM_STOP_VELOCITY {
            break;
        }
    }

    if let Some(error) = failure {
        let _ = events.send(MomentumEvent::Error(error));
    }
    if phase_started && let Err(error) = momentum_post_end(&inner, input::ScrollPhase::MomentumEnd)
    {
        let _ = events.send(MomentumEvent::Error(error));
    }
}

fn start_momentum(
    inner: &Arc<Inner>,
    velocity_x: f64,
    velocity_y: f64,
    events: UnboundedSender<MomentumEvent>,
) -> Option<MomentumHandle> {
    let (clamped_x, clamped_y) = input::clamp_momentum_vector(velocity_x, velocity_y);
    if clamped_x.hypot(clamped_y) < input::MOMENTUM_MIN_VELOCITY {
        return None;
    }
    let cancel = Arc::new(AtomicBool::new(false));
    let cancel_thread = cancel.clone();
    let inner_thread = inner.clone();
    let join = std::thread::Builder::new()
        .name("cursordrop-scroll".into())
        .spawn(move || momentum_thread(inner_thread, clamped_x, clamped_y, cancel_thread, events))
        .map_err(|error| {
            tracing::warn!("failed to start host scroll momentum: {error}");
        })
        .ok()?;
    Some(MomentumHandle {
        cancel,
        join: Some(join),
    })
}

async fn stop_momentum(momentum: &mut Option<MomentumHandle>) {
    let Some(mut handle) = momentum.take() else {
        return;
    };
    handle.cancel.store(true, Ordering::SeqCst);
    if let Some(join) = handle.join.take() {
        let _ = tokio::task::spawn_blocking(move || {
            let _ = join.join();
        })
        .await;
    }
}

async fn post_scroll_end(inner: &Arc<Inner>, phase: input::ScrollPhase) {
    if let Ok(permit) = inner.send_gate.clone().acquire_owned().await {
        let actions = inner.actions.clone();
        let result = tokio::task::spawn_blocking(move || {
            let _permit = permit;
            actions.scroll_end(phase)
        })
        .await;
        match result {
            Ok(Ok(())) => {}
            Ok(Err(failure)) => {
                tracing::debug!("failed to close scroll phase: {}", failure.code());
            }
            Err(error) => tracing::warn!("scroll cleanup task did not complete: {error}"),
        }
    }
}

async fn post_drag_end(inner: &Arc<Inner>) {
    if let Ok(permit) = inner.send_gate.clone().acquire_owned().await {
        let actions = inner.actions.clone();
        let result = tokio::task::spawn_blocking(move || {
            let _permit = permit;
            actions.drag_end()
        })
        .await;
        match result {
            Ok(Ok(())) => {}
            Ok(Err(failure)) => {
                tracing::debug!("failed to release held left button: {}", failure.code());
            }
            Err(error) => tracing::warn!("drag cleanup task did not complete: {error}"),
        }
    }
}

async fn post_zoom_end(inner: &Arc<Inner>) {
    if let Ok(permit) = inner.send_gate.clone().acquire_owned().await {
        let actions = inner.actions.clone();
        let result = tokio::task::spawn_blocking(move || {
            let _permit = permit;
            actions.zoom_end()
        })
        .await;
        match result {
            Ok(Ok(())) => {}
            Ok(Err(failure)) => {
                tracing::debug!("failed to close zoom gesture: {}", failure.code());
            }
            Err(error) => tracing::warn!("zoom cleanup task did not complete: {error}"),
        }
    }
}

async fn send_ws_text(socket: &mut WebSocket, text: String) -> bool {
    socket.send(WsMessage::Text(text.into())).await.is_ok()
}

async fn reject_input_socket(
    socket: &mut WebSocket,
    code: &str,
    error: &str,
    detail: Option<&str>,
) {
    let _ = send_ws_text(socket, input::error_json(code, error, detail)).await;
    let _ = socket.send(WsMessage::Close(None)).await;
}

async fn input_session(
    inner: Arc<Inner>,
    mut socket: WebSocket,
    handshake_slot: tokio::sync::OwnedSemaphorePermit,
) {
    let first = tokio::time::timeout(input::INPUT_AUTH_TIMEOUT, socket.recv()).await;
    let token = match first {
        Ok(Some(Ok(WsMessage::Text(text)))) => match input::parse_client_message(text.as_str()) {
            Ok(input::ClientInput::Auth(token)) => token,
            Ok(_) => {
                reject_input_socket(
                    &mut socket,
                    "invalid_request",
                    "The first message must authenticate the control channel",
                    None,
                )
                .await;
                return;
            }
            Err(message) => {
                reject_input_socket(&mut socket, "invalid_request", message, None).await;
                return;
            }
        },
        Ok(Some(Ok(WsMessage::Close(_)))) | Ok(Some(Err(_))) | Ok(None) => return,
        Ok(Some(Ok(WsMessage::Ping(_) | WsMessage::Pong(_)))) => {
            reject_input_socket(
                &mut socket,
                "invalid_request",
                "The first message must be an auth text frame",
                None,
            )
            .await;
            return;
        }
        Ok(Some(Ok(WsMessage::Binary(_)))) => {
            reject_input_socket(
                &mut socket,
                "invalid_request",
                "Binary messages are not accepted",
                None,
            )
            .await;
            return;
        }
        Err(_) => {
            reject_input_socket(
                &mut socket,
                "unauthorized",
                "Control channel authentication timed out",
                None,
            )
            .await;
            return;
        }
    };

    if super::devices::authenticate_device(&inner, &token).is_none() {
        reject_input_socket(&mut socket, "unauthorized", "Invalid device token", None).await;
        return;
    }
    let session_slot = match inner.input_slots.clone().try_acquire_owned() {
        Ok(slot) => slot,
        Err(_) => {
            reject_input_socket(
                &mut socket,
                "too_many_connections",
                "Too many control connections",
                None,
            )
            .await;
            return;
        }
    };
    drop(handshake_slot);
    let _session_slot = session_slot;
    if !send_ws_text(&mut socket, input::ready_json()).await {
        return;
    }

    let mut last_error: Option<(&'static str, Instant)> = None;
    let mut last_window_touch = Instant::now();
    let mut last_activity = Instant::now();
    let mut gesture = GestureState::default();
    let mut momentum: Option<MomentumHandle> = None;
    let (momentum_tx, mut momentum_rx) = tokio::sync::mpsc::unbounded_channel::<MomentumEvent>();
    // Wait one full interval before the first recheck so an immediate reconnect
    // frame is not raced by the revocation check right after auth.
    let mut recheck = tokio::time::interval_at(
        tokio::time::Instant::now() + input::INPUT_REVALIDATE_INTERVAL,
        input::INPUT_REVALIDATE_INTERVAL,
    );
    recheck.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    loop {
        tokio::select! {
            momentum_event = momentum_rx.recv() => {
                if let Some(MomentumEvent::Error(failure)) = momentum_event {
                    let code = failure.code();
                    last_error = Some((code, Instant::now()));
                    if !send_ws_text(
                        &mut socket,
                        input::error_json(code, control_error_message(code), failure.detail.as_deref()),
                    )
                    .await
                    {
                        break;
                    }
                }
            }
            maybe_frame = socket.recv() => {
                let frame = match maybe_frame {
                    Some(Ok(frame)) => frame,
                    Some(Err(error)) => {
                        tracing::debug!("control socket receive ended: {error}");
                        break;
                    }
                    None => break,
                };
                let text = match frame {
                    WsMessage::Text(text) => text,
                    WsMessage::Close(_) => break,
                    WsMessage::Ping(_) | WsMessage::Pong(_) => continue,
                    WsMessage::Binary(_) => {
                        tracing::debug!("control socket rejected a binary frame");
                        reject_input_socket(
                            &mut socket,
                            "invalid_request",
                            "Binary messages are not accepted",
                            None,
                        )
                        .await;
                        break;
                    }
                };
                last_activity = Instant::now();

                if !super::devices::token_valid(&inner, &token) {
                    reject_input_socket(&mut socket, "unauthorized", "Invalid device token", None)
                        .await;
                    break;
                }
                if last_window_touch.elapsed() >= Duration::from_secs(60) {
                    if super::devices::authenticate_device(&inner, &token).is_none() {
                        reject_input_socket(
                            &mut socket,
                            "unauthorized",
                            "Invalid device token",
                            None,
                        )
                        .await;
                        break;
                    }
                    last_window_touch = Instant::now();
                }

                let action = match input::parse_client_message(text.as_str()) {
                    Ok(input::ClientInput::Ping { id }) => {
                        if !send_ws_text(&mut socket, input::pong_json(id)).await {
                            break;
                        }
                        continue;
                    }
                    Ok(input::ClientInput::Move { dx, dy }) => InputAction::Move { dx, dy },
                    Ok(input::ClientInput::ScrollSteps { steps }) => {
                        InputAction::ScrollSteps { steps }
                    }
                    Ok(input::ClientInput::ScrollPixels {
                        pixels,
                        phase,
                        momentum,
                    }) => InputAction::ScrollPixels {
                        pixels,
                        phase,
                        momentum,
                    },
                    Ok(input::ClientInput::ScrollStop) => InputAction::ScrollStop,
                    Ok(input::ClientInput::Zoom { delta, phase }) => {
                        InputAction::Zoom { delta, phase }
                    }
                    Ok(input::ClientInput::Click { button }) => InputAction::Click { button },
                    Ok(input::ClientInput::Drag { phase }) => InputAction::Drag { phase },
                    Ok(input::ClientInput::Selection { action }) => {
                        InputAction::Selection { action }
                    }
                    Ok(input::ClientInput::Gesture { direction }) => {
                        InputAction::Gesture { direction }
                    }
                    Ok(input::ClientInput::Auth(_)) => {
                        reject_input_socket(
                            &mut socket,
                            "invalid_request",
                            "Control channel is already authenticated",
                            None,
                        )
                        .await;
                        break;
                    }
                    Err(message) => {
                        tracing::debug!("control socket rejected a frame: {message}");
                        reject_input_socket(&mut socket, "invalid_request", message, None).await;
                        break;
                    }
                };

                if matches!(action, InputAction::ScrollStop) {
                    stop_momentum(&mut momentum).await;
                    if let Some(end_phase) = gesture.take_scroll_end() {
                        post_scroll_end(&inner, end_phase).await;
                    }
                    continue;
                }

                let (action_phase, action_momentum) = match &action {
                    InputAction::ScrollPixels {
                        phase, momentum, ..
                    } => (*phase, *momentum),
                    _ => (None, None),
                };
                let action_zoom_phase = match &action {
                    InputAction::Zoom { phase, .. } => Some(*phase),
                    _ => None,
                };
                let action_is_drag_begin =
                    matches!(action, InputAction::Drag { phase: input::DragPhase::Begin });
                if action_phase.is_some() || action_zoom_phase.is_some() {
                    stop_momentum(&mut momentum).await;
                }
                let Ok(permit) = inner.send_gate.clone().acquire_owned().await else {
                    let _ = send_ws_text(
                        &mut socket,
                        input::error_json("internal", control_error_message("internal"), None),
                    )
                    .await;
                    break;
                };
                let was_down = gesture.left_button_down();
                let actions = inner.actions.clone();
                let result = tokio::task::spawn_blocking(move || {
                    let _permit = permit;
                    match action {
                        InputAction::Move { dx, dy } => (actions.move_mouse(dx, dy), was_down),
                        InputAction::ScrollSteps { steps } => (actions.scroll(steps), was_down),
                        InputAction::ScrollPixels { pixels, phase, .. } => {
                            (actions.scroll_pixels(pixels, phase), was_down)
                        }
                        InputAction::ScrollStop => (Ok(()), was_down),
                        InputAction::Zoom { delta, phase } => {
                            if phase == input::ZoomPhase::End {
                                (actions.zoom_end(), was_down)
                            } else {
                                (actions.zoom(delta, phase), was_down)
                            }
                        }
                        InputAction::Click { button } => (actions.click(button), was_down),
                        InputAction::Drag { phase } => match phase {
                            input::DragPhase::Begin => {
                                if was_down {
                                    (Ok(()), true)
                                } else {
                                    let result = actions.drag_begin();
                                    let down = result.is_ok();
                                    (result, down)
                                }
                            }
                            input::DragPhase::End => {
                                if !was_down {
                                    (Ok(()), false)
                                } else {
                                    let result = actions.drag_end();
                                    let still_down = result.is_err();
                                    (result, still_down)
                                }
                            }
                        },
                        InputAction::Selection { action } => match action {
                            input::SelectionAction::Cancel => {
                                if !was_down {
                                    (Ok(()), false)
                                } else {
                                    let result = actions.drag_end();
                                    let still_down = result.is_err();
                                    (result, still_down)
                                }
                            }
                            input::SelectionAction::Copy | input::SelectionAction::Paste => {
                                if was_down {
                                    if let Err(failure) = actions.drag_end() {
                                        return (Err(failure), true);
                                    }
                                    std::thread::sleep(SELECTION_COMMIT_DELAY);
                                }
                                let chord = match action {
                                    input::SelectionAction::Copy => keys::copy_chord(),
                                    input::SelectionAction::Paste => keys::paste_chord(),
                                    input::SelectionAction::Cancel => unreachable!(),
                                };
                                (actions.send_key(&chord), false)
                            }
                        },
                        InputAction::Gesture { direction } => {
                            (actions.send_key(&keys::gesture_chord(direction)), was_down)
                        }
                    }
                })
                .await;

                match result {
                    Ok((Ok(()), next_down)) => {
                        gesture.apply_success(next_down, action_phase);
                        if let Some(phase) = action_zoom_phase {
                            gesture.apply_zoom_success(phase);
                        }
                        if let Some(velocity) = action_momentum
                            && let Some(handle) = start_momentum(
                                &inner,
                                f64::from(velocity.x),
                                f64::from(velocity.y),
                                momentum_tx.clone(),
                            )
                        {
                            momentum = Some(handle);
                        }
                        if last_error.take().is_some()
                            && !send_ws_text(&mut socket, input::ok_json().to_string()).await
                        {
                            break;
                        }
                    }
                    Ok((Err(failure), next_down)) => {
                        gesture.apply_failure(next_down);
                        let code = failure.code();
                        let now = Instant::now();
                        let repeat = last_error.is_some_and(|(previous, at)| {
                            previous == code
                                && now.duration_since(at) < input::INPUT_ERROR_REPEAT_INTERVAL
                        });
                        if !repeat {
                            last_error = Some((code, now));
                            let detail = failure.detail.as_deref();
                            if !send_ws_text(
                                &mut socket,
                                input::error_json(code, control_error_message(code), detail),
                            )
                            .await
                            {
                                break;
                            }
                        }
                    }
                    Err(join_error) => {
                        gesture.apply_task_panic(was_down, action_is_drag_begin);
                        if action_zoom_phase.is_some() {
                            gesture.apply_zoom_task_panic();
                        }
                        tracing::warn!("control input task did not complete: {join_error}");
                        let code = "internal";
                        let now = Instant::now();
                        let repeat = last_error.is_some_and(|(previous, at)| {
                            previous == code
                                && now.duration_since(at) < input::INPUT_ERROR_REPEAT_INTERVAL
                        });
                        if !repeat {
                            last_error = Some((code, now));
                            if !send_ws_text(
                                &mut socket,
                                input::error_json(code, control_error_message(code), None),
                            )
                            .await
                            {
                                break;
                            }
                        }
                    }
                }
            }
            _ = recheck.tick() => {
                if !super::devices::token_valid(&inner, &token) {
                    reject_input_socket(&mut socket, "unauthorized", "Invalid device token", None)
                        .await;
                    break;
                }
                if last_activity.elapsed() >= input::INPUT_IDLE_TIMEOUT {
                    tracing::debug!("closing idle control socket");
                    let _ = socket.send(WsMessage::Close(None)).await;
                    break;
                }
            }
        }
    }

    stop_momentum(&mut momentum).await;
    if let Some(end_phase) = gesture.take_scroll_end() {
        post_scroll_end(&inner, end_phase).await;
    }
    if gesture.take_zoom_end() {
        post_zoom_end(&inner).await;
    }
    if gesture.left_button_down() {
        post_drag_end(&inner).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn success_updates_open_scroll_phase_until_terminal_phase() {
        let mut gesture = GestureState::default();
        gesture.apply_success(false, Some(input::ScrollPhase::DragBegin));
        assert_eq!(gesture.take_scroll_end(), Some(input::ScrollPhase::DragEnd));

        gesture.apply_success(false, Some(input::ScrollPhase::DragBegin));
        gesture.apply_success(false, Some(input::ScrollPhase::DragEnd));
        assert_eq!(gesture.take_scroll_end(), None);
    }

    #[test]
    fn failure_does_not_close_or_open_scroll_phase_but_updates_button_state() {
        let mut gesture = GestureState::default();
        gesture.apply_success(false, Some(input::ScrollPhase::DragBegin));
        gesture.apply_failure(false);
        assert_eq!(gesture.take_scroll_end(), Some(input::ScrollPhase::DragEnd));

        gesture.apply_failure(false);
        assert!(!gesture.left_button_down());
    }

    #[test]
    fn panic_conservatively_keeps_button_down_for_possible_press_or_held_state() {
        let mut gesture = GestureState::default();
        gesture.apply_task_panic(false, true);
        assert!(gesture.left_button_down());

        let mut gesture = GestureState::default();
        gesture.apply_task_panic(false, false);
        assert!(!gesture.left_button_down());

        let mut gesture = GestureState::default();
        gesture.apply_task_panic(true, false);
        assert!(gesture.left_button_down());
    }

    #[test]
    fn scroll_end_phase_maps_every_open_phase() {
        assert_eq!(
            scroll_end_phase(input::ScrollPhase::DragBegin),
            Some(input::ScrollPhase::DragEnd)
        );
        assert_eq!(
            scroll_end_phase(input::ScrollPhase::DragChange),
            Some(input::ScrollPhase::DragEnd)
        );
        assert_eq!(
            scroll_end_phase(input::ScrollPhase::MomentumBegin),
            Some(input::ScrollPhase::MomentumEnd)
        );
        assert_eq!(
            scroll_end_phase(input::ScrollPhase::MomentumChange),
            Some(input::ScrollPhase::MomentumEnd)
        );
        assert_eq!(scroll_end_phase(input::ScrollPhase::DragEnd), None);
        assert_eq!(scroll_end_phase(input::ScrollPhase::MomentumEnd), None);
    }

    #[test]
    fn zoom_phase_stays_open_until_end_and_cleans_up_once() {
        let mut gesture = GestureState::default();
        gesture.apply_zoom_success(input::ZoomPhase::Begin);
        assert!(gesture.take_zoom_end());
        assert!(!gesture.take_zoom_end());

        gesture.apply_zoom_success(input::ZoomPhase::Begin);
        gesture.apply_zoom_success(input::ZoomPhase::Change);
        assert!(gesture.take_zoom_end());

        gesture.apply_zoom_success(input::ZoomPhase::Begin);
        gesture.apply_zoom_success(input::ZoomPhase::End);
        assert!(!gesture.take_zoom_end());

        gesture.apply_zoom_task_panic();
        assert!(gesture.take_zoom_end());
    }
}
