use std::collections::VecDeque;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::extract::State;
use axum::extract::ws::rejection::WebSocketUpgradeRejection;
use axum::extract::ws::{Message as WsMessage, WebSocket, WebSocketUpgrade};
use axum::http::StatusCode;
use axum::response::Response;

use super::action::failure_message;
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
        dx: f64,
        dy: f64,
        t: Option<f64>,
    },
    ScrollSteps {
        steps: i32,
    },
    ScrollPixels {
        pixels: input::ScrollMotion,
        phase: Option<input::ScrollPhase>,
        momentum: Option<input::ScrollDelta>,
        t: Option<f64>,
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

const SCROLL_TICK: Duration = Duration::from_micros(4_167);
const MOTION_DELAY_MARGIN_MS: f64 = 1.5;
const MOTION_EXTRAPOLATE_MS: f64 = 0.0;
const MOTION_MIN_EMIT_GAP: Duration = Duration::from_millis(2);
const MOTION_STEP_EPSILON: f64 = 0.002;
const POINTER_SETTLE_MS: f64 = 30.0;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct ScrollVec {
    x: f64,
    y: f64,
}

impl ScrollVec {
    fn new(x: f64, y: f64) -> Self {
        Self { x, y }
    }

    fn magnitude(self) -> f64 {
        self.x.hypot(self.y)
    }

    fn motion(self) -> input::ScrollMotion {
        input::ScrollMotion {
            x: self.x,
            y: self.y,
        }
    }
}

impl std::ops::Add for ScrollVec {
    type Output = Self;

    fn add(self, other: Self) -> Self {
        Self::new(self.x + other.x, self.y + other.y)
    }
}

impl std::ops::Sub for ScrollVec {
    type Output = Self;

    fn sub(self, other: Self) -> Self {
        Self::new(self.x - other.x, self.y - other.y)
    }
}

impl std::ops::Mul<f64> for ScrollVec {
    type Output = Self;

    fn mul(self, factor: f64) -> Self {
        Self::new(self.x * factor, self.y * factor)
    }
}

struct MotionSample {
    t_ms: f64,
    position: ScrollVec,
}

struct MotionTrack {
    epoch: Instant,
    samples: VecDeque<MotionSample>,
    origin_ms: Option<f64>,
    delay_ms: Option<f64>,
    last_sample_ms: f64,
    extrapolate_ms: f64,
}

impl MotionTrack {
    fn new(epoch: Instant, extrapolate_ms: f64) -> Self {
        Self {
            epoch,
            samples: VecDeque::with_capacity(24),
            origin_ms: None,
            delay_ms: None,
            last_sample_ms: f64::NEG_INFINITY,
            extrapolate_ms,
        }
    }

    fn reset(&mut self, epoch: Instant) {
        self.epoch = epoch;
        self.samples.clear();
        self.origin_ms = None;
        self.delay_ms = None;
        self.last_sample_ms = f64::NEG_INFINITY;
    }

    fn now_ms(&self, now: Instant) -> f64 {
        now.saturating_duration_since(self.epoch).as_secs_f64() * 1000.0
    }

    fn push(&mut self, now: Instant, client_t_ms: Option<f64>, position: ScrollVec) {
        let arrival_ms = self.now_ms(now);
        let raw_sample_ms = match client_t_ms {
            Some(t) => {
                let origin = *self.origin_ms.get_or_insert(arrival_ms - t);
                origin + t
            }
            None => arrival_ms,
        };
        if self.delay_ms.is_none()
            && let Some(previous) = self.samples.back()
            && raw_sample_ms > previous.t_ms
        {
            let interval = (raw_sample_ms - previous.t_ms).clamp(0.0, 500.0);
            if interval > 0.0 {
                self.delay_ms = Some((interval + MOTION_DELAY_MARGIN_MS).clamp(4.0, 30.0));
            }
        }
        let sample_ms = if raw_sample_ms > self.last_sample_ms {
            raw_sample_ms
        } else {
            self.last_sample_ms + 0.001
        };
        self.last_sample_ms = sample_ms;
        self.samples.push_back(MotionSample {
            t_ms: sample_ms,
            position,
        });
        let cutoff = sample_ms - 250.0;
        while self.samples.len() > 2
            && self
                .samples
                .front()
                .is_some_and(|sample| sample.t_ms < cutoff)
        {
            self.samples.pop_front();
        }
    }

    fn delay_ms(&self) -> f64 {
        self.delay_ms.unwrap_or(0.0)
    }

    fn value_at_now(&self, now: Instant) -> ScrollVec {
        let playhead_ms = self.now_ms(now) - self.delay_ms();
        self.value_at(playhead_ms)
    }

    fn value_at(&self, playhead_ms: f64) -> ScrollVec {
        let Some(front) = self.samples.front() else {
            return ScrollVec::default();
        };
        if playhead_ms <= front.t_ms {
            return front.position;
        }
        let Some(back) = self.samples.back() else {
            return front.position;
        };
        if playhead_ms >= back.t_ms {
            if self.samples.len() < 2 {
                return back.position;
            }
            let previous = &self.samples[self.samples.len() - 2];
            let span = back.t_ms - previous.t_ms;
            if span <= 0.0 {
                return back.position;
            }
            let slope = (back.position - previous.position) * (1.0 / span);
            let extra = (playhead_ms - back.t_ms).clamp(0.0, self.extrapolate_ms);
            return back.position + slope * extra;
        }
        for index in (1..self.samples.len()).rev() {
            let right = &self.samples[index];
            if right.t_ms >= playhead_ms {
                let left = &self.samples[index - 1];
                let span = right.t_ms - left.t_ms;
                if span <= 0.0 {
                    return right.position;
                }
                let fraction = (playhead_ms - left.t_ms) / span;
                return left.position + (right.position - left.position) * fraction;
            }
        }
        front.position
    }

    fn last_velocity(&self) -> ScrollVec {
        if self.samples.len() < 2 {
            return ScrollVec::default();
        }
        let right = &self.samples[self.samples.len() - 1];
        let left = &self.samples[self.samples.len() - 2];
        let span = right.t_ms - left.t_ms;
        if span <= 0.0 {
            return ScrollVec::default();
        }
        (right.position - left.position) * (1.0 / span)
    }

    fn settled(&self, now: Instant) -> bool {
        let Some(back) = self.samples.back() else {
            return true;
        };
        self.now_ms(now) > back.t_ms + self.delay_ms() + self.extrapolate_ms + POINTER_SETTLE_MS
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct ScrollFrame {
    delta: input::ScrollMotion,
    phase: input::ScrollPhase,
}

struct DragState {
    track: MotionTrack,
    actual: ScrollVec,
    delivered: ScrollVec,
    phase_open: bool,
    started: bool,
    last_emit: Option<Instant>,
    ending: bool,
    end_momentum: Option<(f64, f64)>,
}

impl DragState {
    fn new(now: Instant) -> Self {
        Self {
            track: MotionTrack::new(now, MOTION_EXTRAPOLATE_MS),
            actual: ScrollVec::default(),
            delivered: ScrollVec::default(),
            phase_open: false,
            started: false,
            last_emit: None,
            ending: false,
            end_momentum: None,
        }
    }

    fn push_delta(&mut self, delta: input::ScrollMotion, client_t_ms: Option<f64>, now: Instant) {
        let delta = ScrollVec::new(delta.x, delta.y);
        if !self.started {
            if delta.magnitude() == 0.0 {
                return;
            }
            self.started = true;
            self.actual = self.actual + delta;
            self.track.push(now, client_t_ms, self.actual);
            return;
        }
        self.actual = self.actual + delta;
        self.track.push(now, client_t_ms, self.actual);
    }

    fn next_frame(&mut self, now: Instant) -> Option<(ScrollFrame, bool)> {
        if self.ending {
            let mut diff = self.actual - self.delivered;
            let velocity = self.track.last_velocity();
            if diff.x * velocity.x + diff.y * velocity.y < 0.0 {
                diff = ScrollVec::default();
            }
            self.delivered = self.actual;
            if diff.magnitude() > MOTION_STEP_EPSILON {
                let phase = if self.phase_open {
                    input::ScrollPhase::DragChange
                } else {
                    input::ScrollPhase::DragBegin
                };
                self.last_emit = Some(now);
                return Some((
                    ScrollFrame {
                        delta: diff.motion(),
                        phase,
                    },
                    false,
                ));
            }
            self.phase_open = false;
            return Some((
                ScrollFrame {
                    delta: input::ScrollMotion::default(),
                    phase: input::ScrollPhase::DragEnd,
                },
                true,
            ));
        }
        if !self.started {
            return None;
        }
        if let Some(last) = self.last_emit
            && now.saturating_duration_since(last) < MOTION_MIN_EMIT_GAP
        {
            return None;
        }
        let target = self.track.value_at_now(now);
        let diff = target - self.delivered;
        if diff.magnitude() < MOTION_STEP_EPSILON {
            return None;
        }
        self.delivered = target;
        let phase = if self.phase_open {
            input::ScrollPhase::DragChange
        } else {
            input::ScrollPhase::DragBegin
        };
        self.last_emit = Some(now);
        Some((
            ScrollFrame {
                delta: diff.motion(),
                phase,
            },
            false,
        ))
    }
}

struct MomentumState {
    velocity: (f64, f64),
    last_step: Instant,
    phase_open: bool,
}

impl MomentumState {
    fn new(velocity: (f64, f64), now: Instant) -> Self {
        Self {
            velocity,
            last_step: now,
            phase_open: false,
        }
    }

    fn speed(&self) -> f64 {
        self.velocity.0.hypot(self.velocity.1)
    }

    fn next_frame(&mut self, now: Instant) -> Option<ScrollFrame> {
        let dt = now
            .saturating_duration_since(self.last_step)
            .as_secs_f64()
            .min(0.1);
        if dt <= 0.0 {
            return None;
        }
        self.last_step = now;
        // Positive wheel velocity scrolls up/left; protocol pixels are positive down/right.
        let delta = input::ScrollMotion {
            x: -self.velocity.0 * dt * input::MOMENTUM_SCROLL_GAIN,
            y: -self.velocity.1 * dt * input::MOMENTUM_SCROLL_GAIN,
        };
        self.velocity = input::decay_momentum_vector(self.velocity.0, self.velocity.1, dt);
        let phase = if self.phase_open {
            input::ScrollPhase::MomentumChange
        } else {
            input::ScrollPhase::MomentumBegin
        };
        Some(ScrollFrame { delta, phase })
    }
}

#[derive(Default)]
enum ScrollMode {
    #[default]
    Idle,
    Drag(DragState),
    Momentum(MomentumState),
}

#[derive(Default)]
struct ScrollEngine {
    mode: ScrollMode,
}

impl ScrollEngine {
    fn is_active(&self) -> bool {
        !matches!(self.mode, ScrollMode::Idle)
    }

    fn is_momentum(&self) -> bool {
        matches!(self.mode, ScrollMode::Momentum(_))
    }

    fn has_drag(&self) -> bool {
        matches!(self.mode, ScrollMode::Drag(_))
    }

    fn drag_ending(&self) -> bool {
        matches!(&self.mode, ScrollMode::Drag(drag) if drag.ending)
    }

    fn stop(&mut self) {
        self.mode = ScrollMode::Idle;
    }

    fn begin_drag(&mut self, now: Instant) {
        self.mode = ScrollMode::Drag(DragState::new(now));
    }

    fn push_drag_delta(
        &mut self,
        delta: input::ScrollMotion,
        client_t_ms: Option<f64>,
        now: Instant,
    ) {
        if !matches!(self.mode, ScrollMode::Drag(_)) {
            self.mode = ScrollMode::Drag(DragState::new(now));
        }
        if let ScrollMode::Drag(drag) = &mut self.mode {
            drag.push_delta(delta, client_t_ms, now);
        }
    }

    fn end_drag(
        &mut self,
        delta: input::ScrollMotion,
        client_t_ms: Option<f64>,
        momentum: Option<(f64, f64)>,
        now: Instant,
    ) {
        if !matches!(self.mode, ScrollMode::Drag(_)) {
            self.mode = ScrollMode::Drag(DragState::new(now));
        }
        if let ScrollMode::Drag(drag) = &mut self.mode {
            drag.push_delta(delta, client_t_ms, now);
            drag.ending = true;
            drag.end_momentum = momentum;
        }
    }

    fn finish_drag_for_cleanup(&mut self) {
        if let ScrollMode::Drag(drag) = &mut self.mode {
            drag.ending = true;
            drag.end_momentum = None;
        }
    }

    fn mark_phase_posted(&mut self, phase: input::ScrollPhase) {
        match (&mut self.mode, phase) {
            (
                ScrollMode::Drag(drag),
                input::ScrollPhase::DragBegin | input::ScrollPhase::DragChange,
            ) => drag.phase_open = true,
            (
                ScrollMode::Momentum(momentum),
                input::ScrollPhase::MomentumBegin | input::ScrollPhase::MomentumChange,
            ) => momentum.phase_open = true,
            _ => {}
        }
    }

    fn next_frame(&mut self, now: Instant) -> Option<ScrollFrame> {
        let mode = std::mem::replace(&mut self.mode, ScrollMode::Idle);
        match mode {
            ScrollMode::Idle => None,
            ScrollMode::Drag(mut drag) => {
                let Some((frame, finished)) = drag.next_frame(now) else {
                    self.mode = ScrollMode::Drag(drag);
                    return None;
                };
                if !finished {
                    self.mode = ScrollMode::Drag(drag);
                    return Some(frame);
                }
                if let Some((velocity_x, velocity_y)) = drag.end_momentum.take() {
                    let (clamped_x, clamped_y) =
                        input::clamp_momentum_vector(velocity_x, velocity_y);
                    if clamped_x.hypot(clamped_y) >= input::MOMENTUM_MIN_VELOCITY {
                        self.mode =
                            ScrollMode::Momentum(MomentumState::new((clamped_x, clamped_y), now));
                    }
                }
                Some(frame)
            }
            ScrollMode::Momentum(mut momentum) => {
                if momentum.speed() <= input::MOMENTUM_STOP_VELOCITY {
                    if !momentum.phase_open {
                        return None;
                    }
                    return Some(ScrollFrame {
                        delta: input::ScrollMotion::default(),
                        phase: input::ScrollPhase::MomentumEnd,
                    });
                }
                let frame = momentum.next_frame(now);
                self.mode = ScrollMode::Momentum(momentum);
                frame
            }
        }
    }
}

struct PointerEngine {
    track: MotionTrack,
    actual: ScrollVec,
    delivered: ScrollVec,
    active: bool,
    last_emit: Option<Instant>,
}

impl PointerEngine {
    fn new(now: Instant) -> Self {
        Self {
            track: MotionTrack::new(now, MOTION_EXTRAPOLATE_MS),
            actual: ScrollVec::default(),
            delivered: ScrollVec::default(),
            active: false,
            last_emit: None,
        }
    }

    fn is_active(&self) -> bool {
        self.active
    }

    fn push_delta(&mut self, delta: input::ScrollMotion, client_t_ms: Option<f64>, now: Instant) {
        let delta = ScrollVec::new(delta.x, delta.y);
        if !self.active {
            if delta.magnitude() < 0.0001 {
                return;
            }
            self.active = true;
            self.track.reset(now);
            self.actual = delta;
            self.delivered = ScrollVec::default();
            self.last_emit = None;
            self.track.push(now, client_t_ms, self.actual);
            return;
        }
        self.actual = self.actual + delta;
        self.track.push(now, client_t_ms, self.actual);
    }

    fn next_frame(&mut self, now: Instant) -> Option<input::ScrollMotion> {
        if !self.active {
            return None;
        }
        if let Some(last) = self.last_emit
            && now.saturating_duration_since(last) < MOTION_MIN_EMIT_GAP
        {
            return None;
        }
        let target = self.track.value_at_now(now);
        let diff = target - self.delivered;
        if diff.magnitude() < MOTION_STEP_EPSILON {
            if self.track.settled(now) {
                self.active = false;
            }
            return None;
        }
        self.delivered = target;
        self.last_emit = Some(now);
        Some(diff.motion())
    }

    fn finish(&mut self) -> ScrollVec {
        if !self.active {
            return ScrollVec::default();
        }
        let diff = self.actual - self.delivered;
        self.active = false;
        self.delivered = self.actual;
        if diff.magnitude() < MOTION_STEP_EPSILON {
            ScrollVec::default()
        } else {
            diff
        }
    }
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
        let result = tokio::task::spawn_blocking(move || {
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
                let was_momentum = engine.is_momentum();
                engine.stop();
                if was_momentum && let Some(end_phase) = gesture.take_scroll_end() {
                    post_scroll_end(inner, end_phase).await;
                }
                return report_input_failure(socket, last_error, code, failure.detail.as_deref())
                    .await;
            }
            Err(join_error) => {
                tracing::warn!("control scroll task did not complete: {join_error}");
                let was_momentum = engine.is_momentum();
                engine.stop();
                if was_momentum && let Some(end_phase) = gesture.take_scroll_end() {
                    post_scroll_end(inner, end_phase).await;
                }
                return report_input_failure(socket, last_error, "internal", None).await;
            }
        }
    }
}

async fn drive_pointer_engine(
    inner: &Arc<Inner>,
    engine: &mut PointerEngine,
    last_error: &mut Option<(&'static str, Instant)>,
    socket: &mut WebSocket,
) -> bool {
    let Ok(permit) = inner.send_gate.clone().try_acquire_owned() else {
        return true;
    };
    let Some(delta) = engine.next_frame(Instant::now()) else {
        return true;
    };
    let actions = inner.actions.clone();
    let result = tokio::task::spawn_blocking(move || {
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
            let code = failure.code();
            report_input_failure(socket, last_error, code, failure.detail.as_deref()).await
        }
        Err(join_error) => {
            tracing::warn!("control pointer task did not complete: {join_error}");
            report_input_failure(socket, last_error, "internal", None).await
        }
    }
}

async fn flush_pointer_engine(
    inner: &Arc<Inner>,
    engine: &mut PointerEngine,
    last_error: &mut Option<(&'static str, Instant)>,
    socket: &mut WebSocket,
) -> bool {
    let delta = engine.finish();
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
    let actions = inner.actions.clone();
    let result = tokio::task::spawn_blocking(move || {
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
            tracing::warn!("control pointer flush task did not complete: {join_error}");
            report_input_failure(socket, last_error, "internal", None).await
        }
    }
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
    let mut scroll_engine = ScrollEngine::default();
    let mut pointer_engine = PointerEngine::new(Instant::now());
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
            _ = scroll_tick.tick() => {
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
                    Ok(input::ClientInput::Move { dx, dy, t }) => {
                        InputAction::Move { dx, dy, t }
                    }
                    Ok(input::ClientInput::ScrollSteps { steps }) => {
                        InputAction::ScrollSteps { steps }
                    }
                    Ok(input::ClientInput::ScrollPixels {
                        pixels,
                        phase,
                        momentum,
                        t,
                    }) => InputAction::ScrollPixels {
                        pixels,
                        phase,
                        momentum,
                        t,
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

                if let InputAction::Move { dx, dy, t } = action {
                    pointer_engine.push_delta(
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

                if matches!(action, InputAction::ScrollStop) {
                    scroll_engine.stop();
                    if let Some(end_phase) = gesture.take_scroll_end() {
                        post_scroll_end(&inner, end_phase).await;
                    }
                    continue;
                }

                if let InputAction::ScrollPixels {
                    pixels,
                    phase,
                    momentum,
                    t,
                } = action
                {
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
                    InputAction::ScrollPixels { phase, .. } => *phase,
                    _ => None,
                };
                let action_zoom_phase = match &action {
                    InputAction::Zoom { phase, .. } => Some(*phase),
                    _ => None,
                };
                let action_is_drag_begin =
                    matches!(action, InputAction::Drag { phase: input::DragPhase::Begin });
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
                let result = tokio::task::spawn_blocking(move || {
                    let _permit = permit;
                    match action {
                        InputAction::Move { .. } => (Ok(()), was_down),
                        InputAction::ScrollSteps { steps } => (actions.scroll(steps), was_down),
                        InputAction::ScrollPixels { pixels, phase, .. } => {
                            (actions.scroll_motion(pixels, phase).map(|_| ()), was_down)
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

    if pointer_engine.is_active() {
        let delta = pointer_engine.finish();
        if delta.magnitude() > MOTION_STEP_EPSILON
            && let Ok(permit) = inner.send_gate.clone().acquire_owned().await
        {
            let actions = inner.actions.clone();
            let _ = tokio::task::spawn_blocking(move || {
                let _permit = permit;
                actions.move_mouse(delta.x, delta.y)
            })
            .await;
        }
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
    fn drag_engine_interpolates_fractional_samples_without_reversing() {
        let base = Instant::now();
        let mut engine = ScrollEngine::default();
        engine.begin_drag(base);
        engine.push_drag_delta(input::ScrollMotion { x: 0.0, y: -2.0 }, Some(0.0), base);
        let first = engine.next_frame(base).expect("first drag frame");
        assert_eq!(first.phase, input::ScrollPhase::DragBegin);
        engine.mark_phase_posted(first.phase);
        let mut now = base;
        let mut emitted = first.delta.y;
        let mut fractional = 0;
        for step in 1..=8 {
            let arrival = base + Duration::from_millis(step * 16);
            engine.push_drag_delta(
                input::ScrollMotion { x: 0.0, y: -0.25 },
                Some(step as f64 * 16.0),
                arrival,
            );
            while now + Duration::from_millis(4) <= arrival + Duration::from_millis(12) {
                now += Duration::from_millis(4);
                if let Some(frame) = engine.next_frame(now) {
                    assert_eq!(frame.phase, input::ScrollPhase::DragChange);
                    assert!(
                        frame.delta.y <= 0.0,
                        "monotonic downward scroll must never reverse: {:?}",
                        frame.delta
                    );
                    if fractional > 0 || frame.delta.y > -1.0 {
                        assert!(frame.delta.y > -1.0);
                        fractional += 1;
                    }
                    emitted += frame.delta.y;
                }
            }
        }
        let total = -2.0 - 0.25 * 8.0;
        assert!(fractional > 0, "expected smooth fractional frames");
        assert!(
            (emitted - total).abs() < 1.0,
            "interpolated output should approach target: emitted={emitted} total={total}"
        );
        engine.end_drag(
            input::ScrollMotion::default(),
            None,
            None,
            now + Duration::from_millis(20),
        );
        let mut saw_end = false;
        for _ in 0..8 {
            now += Duration::from_millis(4);
            if let Some(frame) = engine.next_frame(now) {
                if frame.phase == input::ScrollPhase::DragEnd {
                    assert_eq!(frame.delta, input::ScrollMotion::default());
                    saw_end = true;
                    break;
                }
                assert!(frame.delta.y <= 0.0);
            }
        }
        assert!(saw_end);
        assert!(!engine.is_active());
    }

    #[test]
    fn drag_engine_absorbs_jitter_without_overshoot_or_extra_reverse() {
        let base = Instant::now();
        let mut engine = ScrollEngine::default();
        engine.begin_drag(base);
        engine.push_drag_delta(input::ScrollMotion { x: 0.0, y: -1.0 }, Some(0.0), base);
        let first = engine.next_frame(base).expect("first frame");
        engine.mark_phase_posted(first.phase);
        let mut now = base;
        let mut position = first.delta.y;
        let mut actual = -1.0;
        let schedule = [8_u64, 24, 6, 30, 12, 18, 26, 10];
        for (index, gap) in schedule.iter().enumerate() {
            let arrival = now + Duration::from_millis(*gap);
            actual -= 0.4;
            engine.push_drag_delta(
                input::ScrollMotion { x: 0.0, y: -0.4 },
                Some(arrival.saturating_duration_since(base).as_secs_f64() * 1000.0),
                arrival,
            );
            while now + Duration::from_millis(4) <= arrival + Duration::from_millis(8) {
                now += Duration::from_millis(4);
                if let Some(frame) = engine.next_frame(now) {
                    assert!(frame.delta.y <= 0.0);
                    position += frame.delta.y;
                    assert!(
                        position >= actual - 0.05,
                        "output must not overshoot the target: step {index} position={position} actual={actual}"
                    );
                }
            }
        }
        engine.end_drag(
            input::ScrollMotion::default(),
            None,
            None,
            now + Duration::from_millis(18),
        );
        let mut saw_end = false;
        for _ in 0..8 {
            now += Duration::from_millis(4);
            if let Some(frame) = engine.next_frame(now) {
                if frame.phase == input::ScrollPhase::DragEnd {
                    saw_end = true;
                    break;
                }
                assert!(frame.delta.y <= 0.0);
                position += frame.delta.y;
                assert!(position >= actual - 0.05);
            }
        }
        assert!(saw_end);
        assert!(
            (position - actual).abs() < 0.05,
            "position={position} actual={actual}"
        );
        assert!(!engine.is_active());
    }

    #[test]
    fn pointer_engine_interpolates_and_settles_to_final_target() {
        let base = Instant::now();
        let mut engine = PointerEngine::new(base);
        engine.push_delta(input::ScrollMotion { x: 5.0, y: 0.0 }, Some(0.0), base);
        let first = engine.next_frame(base).expect("first move");
        assert_eq!((first.x, first.y), (5.0, 0.0));
        let mut now = base;
        let mut emitted = first.x;
        for step in 1..=4 {
            let arrival = base + Duration::from_millis(step * 16);
            engine.push_delta(
                input::ScrollMotion { x: 1.25, y: 0.0 },
                Some(step as f64 * 16.0),
                arrival,
            );
            while now + Duration::from_millis(4) <= arrival + Duration::from_millis(12) {
                now += Duration::from_millis(4);
                if let Some(delta) = engine.next_frame(now) {
                    assert!(delta.x >= 0.0);
                    emitted += delta.x;
                }
            }
        }
        engine.push_delta(
            input::ScrollMotion { x: 0.0, y: 0.0 },
            Some(5.0 * 16.0),
            base + Duration::from_millis(80),
        );
        for _ in 0..20 {
            now += Duration::from_millis(4);
            if let Some(delta) = engine.next_frame(now) {
                assert!(delta.x >= 0.0);
                emitted += delta.x;
            }
        }
        assert!((emitted - 10.0).abs() < 0.05, "emitted={emitted}");
        assert!(!engine.is_active());
    }

    #[test]
    fn momentum_engine_starts_after_drag_end_and_stops_cleanly() {
        let base = Instant::now();
        let mut engine = ScrollEngine::default();
        engine.end_drag(
            input::ScrollMotion::default(),
            None,
            Some((0.0, 200.0)),
            base,
        );
        let end = engine.next_frame(base).expect("drag end frame");
        assert_eq!(end.phase, input::ScrollPhase::DragEnd);
        assert!(engine.is_momentum());

        let mut now = base;
        let mut phases = Vec::new();
        let mut total = 0.0;
        for _ in 0..500 {
            now += Duration::from_millis(4);
            if let Some(frame) = engine.next_frame(now) {
                if frame.phase != input::ScrollPhase::MomentumEnd {
                    assert!(frame.delta.y < 0.0);
                    total += frame.delta.y;
                    if !phases.contains(&frame.phase) {
                        phases.push(frame.phase);
                    }
                } else {
                    phases.push(frame.phase);
                    break;
                }
                if frame.phase != input::ScrollPhase::MomentumEnd {
                    engine.mark_phase_posted(frame.phase);
                }
            }
        }
        assert_eq!(phases.first(), Some(&input::ScrollPhase::MomentumBegin));
        assert!(phases.contains(&input::ScrollPhase::MomentumChange));
        assert_eq!(phases.last(), Some(&input::ScrollPhase::MomentumEnd));
        assert!(total < -1.0);
        assert!(!engine.is_active());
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
