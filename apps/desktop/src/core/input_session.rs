use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

use axum::extract::State;
use axum::extract::ws::rejection::WebSocketUpgradeRejection;
use axum::extract::ws::{Message as WsMessage, WebSocket, WebSocketUpgrade};
use axum::http::StatusCode;
use axum::response::Response;

use super::action::{ActionFailure, failure_message};
use super::http::json_error;
use super::motion::{MOTION_STEP_EPSILON, MotionPlayer, SCROLL_TICK, ScrollEngine, Vec2};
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

const SELECTION_COMMIT_DELAY: Duration = Duration::from_millis(25);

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

fn control_error_message(code: &str) -> &'static str {
    if code == "internal" {
        "Internal input error"
    } else {
        failure_message(code)
    }
}

async fn report_input_failure(
    socket: &mut WebSocket,
    last_error: &mut Option<(&'static str, Instant)>,
    code: &'static str,
    detail: Option<&str>,
) -> bool {
    let now = Instant::now();
    let repeat = last_error.is_some_and(|(previous, at)| {
        previous == code && now.duration_since(at) < input::INPUT_ERROR_REPEAT_INTERVAL
    });
    if repeat {
        return true;
    }
    *last_error = Some((code, now));
    send_ws_text(
        socket,
        input::error_json(code, control_error_message(code), detail),
    )
    .await
}

async fn abort_scroll_engine(
    inner: &Arc<Inner>,
    engine: &mut ScrollEngine,
    gesture: &mut GestureState,
) {
    let was_momentum = engine.is_momentum();
    engine.stop();
    if was_momentum && let Some(end_phase) = gesture.take_scroll_end() {
        post_scroll_end(inner, end_phase).await;
    }
}

async fn drive_scroll_engine(
    inner: &Arc<Inner>,
    engine: &mut ScrollEngine,
    gesture: &mut GestureState,
    last_error: &mut Option<(&'static str, Instant)>,
    socket: &mut WebSocket,
) -> bool {
    loop {
        let Ok(permit) = inner.send_gate.clone().try_acquire_owned() else {
            return true;
        };
        let Some(frame) = engine.next_frame(Instant::now()) else {
            return true;
        };
        let actions = inner.actions.clone();
        let result = inner
            .action_runner
            .run(move || {
                let _permit = permit;
                actions.scroll_motion(frame.delta, Some(frame.phase))
            })
            .await;
        match result {
            Ok(Ok(posted)) => {
                if posted {
                    let was_down = gesture.left_button_down();
                    gesture.apply_success(was_down, Some(frame.phase));
                    engine.mark_phase_posted(frame.phase);
                }
                if !engine.drag_ending() {
                    return true;
                }
            }
            Ok(Err(failure)) => {
                let code = failure.code();
                abort_scroll_engine(inner, engine, gesture).await;
                return report_input_failure(socket, last_error, code, failure.detail.as_deref())
                    .await;
            }
            Err(join_error) => {
                tracing::warn!("control scroll task did not complete: {join_error}");
                abort_scroll_engine(inner, engine, gesture).await;
                return report_input_failure(socket, last_error, "internal", None).await;
            }
        }
    }
}

async fn post_pointer_with_permit(
    inner: &Arc<Inner>,
    permit: tokio::sync::OwnedSemaphorePermit,
    delta: Vec2,
    last_error: &mut Option<(&'static str, Instant)>,
    socket: &mut WebSocket,
) -> bool {
    let actions = inner.actions.clone();
    let result = inner
        .action_runner
        .run(move || {
            let _permit = permit;
            actions.move_mouse(delta.x, delta.y)
        })
        .await;
    match result {
        Ok(Ok(())) => {
            if last_error.take().is_some() {
                send_ws_text(socket, input::ok_json().to_string()).await
            } else {
                true
            }
        }
        Ok(Err(failure)) => {
            report_input_failure(
                socket,
                last_error,
                failure.code(),
                failure.detail.as_deref(),
            )
            .await
        }
        Err(join_error) => {
            tracing::warn!("control pointer task did not complete: {join_error}");
            report_input_failure(socket, last_error, "internal", None).await
        }
    }
}

async fn drive_pointer_engine(
    inner: &Arc<Inner>,
    engine: &mut MotionPlayer,
    last_error: &mut Option<(&'static str, Instant)>,
    socket: &mut WebSocket,
) -> bool {
    let Ok(permit) = inner.send_gate.clone().try_acquire_owned() else {
        return true;
    };
    let Some(delta) = engine.next(Instant::now()) else {
        return true;
    };
    post_pointer_with_permit(inner, permit, delta, last_error, socket).await
}

async fn flush_pointer_engine(
    inner: &Arc<Inner>,
    engine: &mut MotionPlayer,
    last_error: &mut Option<(&'static str, Instant)>,
    socket: &mut WebSocket,
) -> bool {
    let delta = engine.flush();
    if delta.magnitude() <= MOTION_STEP_EPSILON {
        return true;
    }
    let Ok(permit) = inner.send_gate.clone().acquire_owned().await else {
        let _ = send_ws_text(
            socket,
            input::error_json("internal", control_error_message("internal"), None),
        )
        .await;
        return false;
    };
    post_pointer_with_permit(inner, permit, delta, last_error, socket).await
}

async fn stop_scroll_motion(
    inner: &Arc<Inner>,
    engine: &mut ScrollEngine,
    gesture: &mut GestureState,
) {
    if !engine.is_active() {
        return;
    }
    engine.stop();
    if let Some(end_phase) = gesture.take_scroll_end() {
        post_scroll_end(inner, end_phase).await;
    }
}

async fn post_cleanup(
    inner: &Arc<Inner>,
    action: &'static str,
    run: impl FnOnce(&dyn super::actuator::DesktopActions) -> Result<(), ActionFailure> + Send + 'static,
) {
    if let Ok(permit) = inner.send_gate.clone().acquire_owned().await {
        let actions = inner.actions.clone();
        let result = inner
            .action_runner
            .run(move || {
                let _permit = permit;
                run(actions.as_ref())
            })
            .await;
        match result {
            Ok(Ok(())) => {}
            Ok(Err(failure)) => {
                tracing::debug!("failed to {action}: {}", failure.code());
            }
            Err(error) => tracing::warn!("{action} cleanup task did not complete: {error}"),
        }
    }
}

async fn post_scroll_end(inner: &Arc<Inner>, phase: input::ScrollPhase) {
    post_cleanup(inner, "close scroll phase", move |actions| {
        actions.scroll_end(phase)
    })
    .await;
}

async fn post_drag_end(inner: &Arc<Inner>) {
    post_cleanup(inner, "release held left button", |actions| {
        actions.drag_end()
    })
    .await;
}

async fn post_zoom_end(inner: &Arc<Inner>) {
    post_cleanup(inner, "close zoom gesture", |actions| actions.zoom_end()).await;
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
    let mut auth_epoch = None;
    let mut last_window_touch = Instant::now();
    let mut last_activity = Instant::now();
    let mut gesture = GestureState::default();
    let mut scroll_engine = ScrollEngine::default();
    let mut pointer_engine = MotionPlayer::new(Instant::now());
    let mut scroll_tick =
        tokio::time::interval_at(tokio::time::Instant::now() + SCROLL_TICK, SCROLL_TICK);
    scroll_tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    // Wait one full interval before the first recheck so an immediate reconnect
    // frame is not raced by the revocation check right after auth.
    let mut recheck = tokio::time::interval_at(
        tokio::time::Instant::now() + input::INPUT_REVALIDATE_INTERVAL,
        input::INPUT_REVALIDATE_INTERVAL,
    );
    recheck.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    loop {
        tokio::select! {
            _ = scroll_tick.tick(), if scroll_engine.is_active() || pointer_engine.is_active() => {
                if scroll_engine.is_active()
                    && !drive_scroll_engine(
                        &inner,
                        &mut scroll_engine,
                        &mut gesture,
                        &mut last_error,
                        &mut socket,
                    )
                    .await
                {
                    break;
                }
                if pointer_engine.is_active()
                    && !drive_pointer_engine(
                        &inner,
                        &mut pointer_engine,
                        &mut last_error,
                        &mut socket,
                    )
                    .await
                {
                    break;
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

                let epoch = inner.auth_epoch.load(Ordering::Acquire);
                if auth_epoch != Some(epoch) {
                    auth_epoch = Some(epoch);
                    if !super::devices::token_valid(&inner, &token) {
                        reject_input_socket(
                            &mut socket,
                            "unauthorized",
                            "Invalid device token",
                            None,
                        )
                        .await;
                        break;
                    }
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
                    Ok(action) => action,
                    Err(message) => {
                        tracing::debug!("control socket rejected a frame: {message}");
                        reject_input_socket(&mut socket, "invalid_request", message, None).await;
                        break;
                    }
                };

                if let input::ClientInput::Move { dx, dy, t } = &action {
                    let (dx, dy, t) = (*dx, *dy, *t);
                    pointer_engine.push(
                        input::ScrollMotion { x: dx, y: dy },
                        t,
                        Instant::now(),
                    );
                    if !drive_pointer_engine(
                        &inner,
                        &mut pointer_engine,
                        &mut last_error,
                        &mut socket,
                    )
                    .await
                    {
                        break;
                    }
                    continue;
                }

                if pointer_engine.is_active()
                    && !flush_pointer_engine(
                        &inner,
                        &mut pointer_engine,
                        &mut last_error,
                        &mut socket,
                    )
                    .await
                {
                    break;
                }

                if matches!(action, input::ClientInput::ScrollStop) {
                    scroll_engine.stop();
                    if let Some(end_phase) = gesture.take_scroll_end() {
                        post_scroll_end(&inner, end_phase).await;
                    }
                    continue;
                }

                if let input::ClientInput::ScrollPixels {
                    pixels,
                    phase,
                    momentum,
                    t,
                } = &action
                {
                    let (pixels, phase, momentum, t) = (*pixels, *phase, *momentum, *t);
                    match phase {
                        Some(
                            phase @ (input::ScrollPhase::DragBegin
                            | input::ScrollPhase::DragChange
                            | input::ScrollPhase::DragEnd),
                        ) => {
                            let now = Instant::now();
                            match phase {
                                input::ScrollPhase::DragBegin => {
                                    stop_scroll_motion(
                                        &inner,
                                        &mut scroll_engine,
                                        &mut gesture,
                                    )
                                    .await;
                                    scroll_engine.begin_drag(now);
                                    scroll_engine.push_drag_delta(pixels, t, now);
                                }
                                input::ScrollPhase::DragEnd => {
                                    if scroll_engine.is_momentum() {
                                        stop_scroll_motion(
                                            &inner,
                                            &mut scroll_engine,
                                            &mut gesture,
                                        )
                                        .await;
                                    }
                                    let momentum =
                                        momentum.map(|m| (f64::from(m.x), f64::from(m.y)));
                                    scroll_engine.end_drag(pixels, t, momentum, now);
                                }
                                input::ScrollPhase::DragChange => {
                                    if scroll_engine.is_momentum() {
                                        stop_scroll_motion(
                                            &inner,
                                            &mut scroll_engine,
                                            &mut gesture,
                                        )
                                        .await;
                                    }
                                    scroll_engine.push_drag_delta(pixels, t, now);
                                }
                                _ => unreachable!(),
                            }
                            if !drive_scroll_engine(
                                &inner,
                                &mut scroll_engine,
                                &mut gesture,
                                &mut last_error,
                                &mut socket,
                            )
                            .await
                            {
                                break;
                            }
                            continue;
                        }
                        Some(_) => {
                            stop_scroll_motion(&inner, &mut scroll_engine, &mut gesture).await;
                        }
                        None => {}
                    }
                }

                let action_phase = match &action {
                    input::ClientInput::ScrollPixels { phase, .. } => *phase,
                    _ => None,
                };
                let action_zoom_phase = match &action {
                    input::ClientInput::Zoom { phase, .. } => Some(*phase),
                    _ => None,
                };
                let action_is_drag_begin =
                    matches!(action, input::ClientInput::Drag { phase: input::DragPhase::Begin });
                if action_zoom_phase.is_some() {
                    stop_scroll_motion(&inner, &mut scroll_engine, &mut gesture).await;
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
                let result = inner
                    .action_runner
                    .run(move || {
                    let _permit = permit;
                    match action {
                        input::ClientInput::Move { .. }
                        | input::ClientInput::Auth(_)
                        | input::ClientInput::Ping { .. }
                        | input::ClientInput::ScrollStop => (Ok(()), was_down),
                        input::ClientInput::ScrollSteps { steps } => (actions.scroll(steps), was_down),
                        input::ClientInput::ScrollPixels { pixels, phase, .. } => {
                            (actions.scroll_motion(pixels, phase).map(|_| ()), was_down)
                        }
                        input::ClientInput::Zoom { delta, phase } => {
                            if phase == input::ZoomPhase::End {
                                (actions.zoom_end(), was_down)
                            } else {
                                (actions.zoom(delta, phase), was_down)
                            }
                        }
                        input::ClientInput::Click { button } => (actions.click(button), was_down),
                        input::ClientInput::Drag { phase } => match phase {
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
                        input::ClientInput::Selection { action } => match action {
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
                        input::ClientInput::Gesture { direction } => {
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
                        if last_error.take().is_some()
                            && !send_ws_text(&mut socket, input::ok_json().to_string()).await
                        {
                            break;
                        }
                    }
                    Ok((Err(failure), next_down)) => {
                        gesture.apply_failure(next_down);
                        if !report_input_failure(
                            &mut socket,
                            &mut last_error,
                            failure.code(),
                            failure.detail.as_deref(),
                        )
                        .await
                        {
                            break;
                        }
                    }
                    Err(join_error) => {
                        gesture.apply_task_panic(was_down, action_is_drag_begin);
                        if action_zoom_phase.is_some() {
                            gesture.apply_zoom_task_panic();
                        }
                        tracing::warn!("control input task did not complete: {join_error}");
                        if !report_input_failure(&mut socket, &mut last_error, "internal", None)
                            .await
                        {
                            break;
                        }
                    }
                }
            }
            _ = recheck.tick() => {
                let epoch = inner.auth_epoch.load(Ordering::Acquire);
                auth_epoch = Some(epoch);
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

    let delta = pointer_engine.flush();
    if delta.magnitude() > MOTION_STEP_EPSILON {
        post_cleanup(&inner, "flush pointer", move |actions| {
            actions.move_mouse(delta.x, delta.y)
        })
        .await;
    }
    if scroll_engine.has_drag() {
        scroll_engine.finish_drag_for_cleanup();
        let _ = drive_scroll_engine(
            &inner,
            &mut scroll_engine,
            &mut gesture,
            &mut last_error,
            &mut socket,
        )
        .await;
    }
    scroll_engine.stop();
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
    fn gesture_phase_mapping_and_cleanup() {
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

        let mut gesture = GestureState::default();
        gesture.apply_success(false, Some(input::ScrollPhase::DragBegin));
        gesture.apply_failure(false);
        assert_eq!(gesture.take_scroll_end(), Some(input::ScrollPhase::DragEnd));
        gesture.apply_success(false, Some(input::ScrollPhase::DragBegin));
        gesture.apply_success(false, Some(input::ScrollPhase::DragEnd));
        assert_eq!(gesture.take_scroll_end(), None);
        gesture.apply_task_panic(false, true);
        assert!(gesture.left_button_down());
        gesture.apply_failure(false);
        assert!(!gesture.left_button_down());
        gesture.apply_zoom_success(input::ZoomPhase::Begin);
        assert!(gesture.take_zoom_end());
        assert!(!gesture.take_zoom_end());
        gesture.apply_zoom_task_panic();
        assert!(gesture.take_zoom_end());
    }
}
