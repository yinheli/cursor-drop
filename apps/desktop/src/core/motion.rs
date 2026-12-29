use std::collections::VecDeque;
use std::time::{Duration, Instant};

use super::input;

pub(crate) const SCROLL_TICK: Duration = Duration::from_micros(4_167);
const MOTION_DELAY_MARGIN_MS: f64 = 1.5;
const MOTION_MIN_EMIT_GAP: Duration = Duration::from_millis(2);
pub(crate) const MOTION_STEP_EPSILON: f64 = 0.002;
const POINTER_SETTLE_MS: f64 = 30.0;

pub(crate) type Vec2 = input::ScrollMotion;

struct MotionTrack {
    epoch: Instant,
    samples: VecDeque<(f64, Vec2)>,
    origin_ms: Option<f64>,
    delay_ms: Option<f64>,
    last_ms: f64,
}

impl MotionTrack {
    fn new(epoch: Instant) -> Self {
        Self {
            epoch,
            samples: VecDeque::with_capacity(24),
            origin_ms: None,
            delay_ms: None,
            last_ms: f64::NEG_INFINITY,
        }
    }

    fn reset(&mut self, epoch: Instant) {
        *self = Self::new(epoch);
    }

    fn now_ms(&self, now: Instant) -> f64 {
        now.saturating_duration_since(self.epoch).as_secs_f64() * 1000.0
    }

    fn push(&mut self, now: Instant, client_t_ms: Option<f64>, position: Vec2) {
        let arrival_ms = self.now_ms(now);
        let raw_ms = match client_t_ms {
            Some(t) => *self.origin_ms.get_or_insert(arrival_ms - t) + t,
            None => arrival_ms,
        };
        if self.delay_ms.is_none()
            && let Some(&(previous_ms, _)) = self.samples.back()
            && raw_ms > previous_ms
        {
            let interval = (raw_ms - previous_ms).clamp(0.0, 500.0);
            if interval > 0.0 {
                self.delay_ms = Some((interval + MOTION_DELAY_MARGIN_MS).clamp(4.0, 30.0));
            }
        }
        let sample_ms = if self.last_ms == f64::NEG_INFINITY {
            raw_ms
        } else {
            raw_ms.max(self.last_ms + 0.001)
        };
        self.last_ms = sample_ms;
        self.samples.push_back((sample_ms, position));
        let cutoff = sample_ms - 250.0;
        while self.samples.len() > 2 && self.samples.front().is_some_and(|(t, _)| *t < cutoff) {
            self.samples.pop_front();
        }
    }

    fn delay_ms(&self) -> f64 {
        self.delay_ms.unwrap_or(0.0)
    }

    fn value_at_now(&self, now: Instant) -> Vec2 {
        self.value_at(self.now_ms(now) - self.delay_ms())
    }

    fn value_at(&self, playhead_ms: f64) -> Vec2 {
        let Some(&(first_t, first_pos)) = self.samples.front() else {
            return Vec2::default();
        };
        if playhead_ms <= first_t {
            return first_pos;
        }
        let Some(&(last_t, last_pos)) = self.samples.back() else {
            return first_pos;
        };
        if playhead_ms >= last_t {
            return last_pos;
        }
        for pair in self.samples.iter().zip(self.samples.iter().skip(1)) {
            let (&(left_t, left), &(right_t, right)) = pair;
            if playhead_ms <= right_t {
                let span = right_t - left_t;
                if span <= 0.0 {
                    return right;
                }
                return left + (right - left) * ((playhead_ms - left_t) / span);
            }
        }
        last_pos
    }

    fn settled(&self, now: Instant) -> bool {
        self.samples.back().is_none_or(|(last_t, _)| {
            self.now_ms(now) > last_t + self.delay_ms() + POINTER_SETTLE_MS
        })
    }
}

pub(crate) struct MotionPlayer {
    track: MotionTrack,
    actual: Vec2,
    delivered: Vec2,
    last_emit: Option<Instant>,
    active: bool,
}

impl MotionPlayer {
    pub(crate) fn new(now: Instant) -> Self {
        Self {
            track: MotionTrack::new(now),
            actual: Vec2::default(),
            delivered: Vec2::default(),
            last_emit: None,
            active: false,
        }
    }

    pub(crate) fn is_active(&self) -> bool {
        self.active
    }

    pub(crate) fn push(&mut self, delta: Vec2, client_t_ms: Option<f64>, now: Instant) {
        if !self.active {
            if delta.magnitude() < 0.0001 {
                return;
            }
            self.active = true;
            self.track.reset(now);
            self.actual = delta;
            self.delivered = Vec2::default();
            self.last_emit = None;
        } else {
            self.actual = self.actual + delta;
        }
        self.track.push(now, client_t_ms, self.actual);
    }

    pub(crate) fn next(&mut self, now: Instant) -> Option<Vec2> {
        if !self.active {
            return None;
        }
        if self
            .last_emit
            .is_some_and(|last| now.saturating_duration_since(last) < MOTION_MIN_EMIT_GAP)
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
        Some(diff)
    }

    pub(crate) fn flush(&mut self) -> Vec2 {
        if !self.active {
            return Vec2::default();
        }
        let diff = self.actual - self.delivered;
        self.active = false;
        self.delivered = self.actual;
        if diff.magnitude() < MOTION_STEP_EPSILON {
            Vec2::default()
        } else {
            diff
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct ScrollFrame {
    pub(crate) delta: Vec2,
    pub(crate) phase: input::ScrollPhase,
}

struct DragState {
    player: MotionPlayer,
    phase_open: bool,
    ending: bool,
    end_momentum: Option<(f64, f64)>,
}

impl DragState {
    fn new(now: Instant) -> Self {
        Self {
            player: MotionPlayer::new(now),
            phase_open: false,
            ending: false,
            end_momentum: None,
        }
    }

    fn next_frame(&mut self, now: Instant) -> Option<(ScrollFrame, bool)> {
        if self.ending {
            let diff = self.player.actual - self.player.delivered;
            self.player.delivered = self.player.actual;
            if diff.magnitude() > MOTION_STEP_EPSILON {
                let phase = if self.phase_open {
                    input::ScrollPhase::DragChange
                } else {
                    input::ScrollPhase::DragBegin
                };
                self.player.last_emit = Some(now);
                return Some((ScrollFrame { delta: diff, phase }, false));
            }
            self.phase_open = false;
            return Some((
                ScrollFrame {
                    delta: Vec2::default(),
                    phase: input::ScrollPhase::DragEnd,
                },
                true,
            ));
        }
        let delta = self.player.next(now)?;
        Some((
            ScrollFrame {
                delta,
                phase: if self.phase_open {
                    input::ScrollPhase::DragChange
                } else {
                    input::ScrollPhase::DragBegin
                },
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

    pub(crate) fn next_frame(&mut self, now: Instant) -> Option<ScrollFrame> {
        let dt = now
            .saturating_duration_since(self.last_step)
            .as_secs_f64()
            .min(0.1);
        if dt <= 0.0 {
            return None;
        }
        self.last_step = now;
        // Positive wheel velocity scrolls up/left; protocol pixels are positive down/right.
        let delta = Vec2::new(
            -self.velocity.0 * dt * input::MOMENTUM_SCROLL_GAIN,
            -self.velocity.1 * dt * input::MOMENTUM_SCROLL_GAIN,
        );
        self.velocity = input::decay_momentum_vector(self.velocity.0, self.velocity.1, dt);
        Some(ScrollFrame {
            delta,
            phase: if self.phase_open {
                input::ScrollPhase::MomentumChange
            } else {
                input::ScrollPhase::MomentumBegin
            },
        })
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
pub(crate) struct ScrollEngine {
    mode: ScrollMode,
}

impl ScrollEngine {
    pub(crate) fn is_active(&self) -> bool {
        !matches!(self.mode, ScrollMode::Idle)
    }

    pub(crate) fn is_momentum(&self) -> bool {
        matches!(self.mode, ScrollMode::Momentum(_))
    }

    pub(crate) fn has_drag(&self) -> bool {
        matches!(self.mode, ScrollMode::Drag(_))
    }

    pub(crate) fn drag_ending(&self) -> bool {
        matches!(&self.mode, ScrollMode::Drag(drag) if drag.ending)
    }

    pub(crate) fn stop(&mut self) {
        self.mode = ScrollMode::Idle;
    }

    pub(crate) fn begin_drag(&mut self, now: Instant) {
        self.mode = ScrollMode::Drag(DragState::new(now));
    }

    fn drag_mut(&mut self, now: Instant) -> &mut DragState {
        if !matches!(self.mode, ScrollMode::Drag(_)) {
            self.mode = ScrollMode::Drag(DragState::new(now));
        }
        match &mut self.mode {
            ScrollMode::Drag(drag) => drag,
            _ => unreachable!(),
        }
    }

    pub(crate) fn push_drag_delta(&mut self, delta: Vec2, client_t_ms: Option<f64>, now: Instant) {
        self.drag_mut(now).player.push(delta, client_t_ms, now);
    }

    pub(crate) fn end_drag(
        &mut self,
        delta: Vec2,
        client_t_ms: Option<f64>,
        momentum: Option<(f64, f64)>,
        now: Instant,
    ) {
        let drag = self.drag_mut(now);
        drag.player.push(delta, client_t_ms, now);
        drag.ending = true;
        drag.end_momentum = momentum;
    }

    pub(crate) fn finish_drag_for_cleanup(&mut self) {
        if let ScrollMode::Drag(drag) = &mut self.mode {
            drag.ending = true;
            drag.end_momentum = None;
        }
    }

    pub(crate) fn mark_phase_posted(&mut self, phase: input::ScrollPhase) {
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

    pub(crate) fn next_frame(&mut self, now: Instant) -> Option<ScrollFrame> {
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
                if let Some((vx, vy)) = drag.end_momentum.take() {
                    let (cx, cy) = input::clamp_momentum_vector(vx, vy);
                    if cx.hypot(cy) >= input::MOMENTUM_MIN_VELOCITY {
                        self.mode = ScrollMode::Momentum(MomentumState::new((cx, cy), now));
                    }
                }
                Some(frame)
            }
            ScrollMode::Momentum(mut momentum) => {
                if momentum.speed() <= input::MOMENTUM_STOP_VELOCITY {
                    if momentum.phase_open {
                        return Some(ScrollFrame {
                            delta: Vec2::default(),
                            phase: input::ScrollPhase::MomentumEnd,
                        });
                    }
                    return None;
                }
                let frame = momentum.next_frame(now);
                self.mode = ScrollMode::Momentum(momentum);
                frame
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn drag(y: f64) -> Vec2 {
        Vec2::new(0.0, y)
    }

    #[test]
    fn drag_interpolation_is_monotonic_bounded_and_lands_exactly() {
        let base = Instant::now();
        let mut engine = ScrollEngine::default();
        engine.begin_drag(base);
        engine.push_drag_delta(drag(-2.0), Some(0.0), base);
        let first = engine.next_frame(base).expect("first drag frame");
        assert_eq!(first.phase, input::ScrollPhase::DragBegin);
        engine.mark_phase_posted(first.phase);
        let mut now = base;
        let mut position = first.delta.y;
        let mut actual = -2.0;
        let mut fractional = 0;
        let schedule = [8_u64, 24, 6, 16, 30, 12, 18, 26, 16];
        for (index, gap) in schedule.iter().enumerate() {
            let arrival = now + Duration::from_millis(*gap);
            let delta_y = if index % 2 == 0 { -0.4 } else { -0.25 };
            actual += delta_y;
            engine.push_drag_delta(drag(delta_y), Some(uptime_ms(base, arrival)), arrival);
            while now + Duration::from_millis(4) <= arrival + Duration::from_millis(8) {
                now += Duration::from_millis(4);
                if let Some(frame) = engine.next_frame(now) {
                    assert_eq!(frame.phase, input::ScrollPhase::DragChange);
                    assert!(frame.delta.y <= 0.0, "monotonic scroll must not reverse");
                    position += frame.delta.y;
                    assert!(
                        position >= actual - 0.05,
                        "output must not overshoot target"
                    );
                    if frame.delta.y > -1.0 {
                        fractional += 1;
                    }
                }
            }
        }
        assert!(fractional > 0, "expected fractional interpolation frames");
        engine.end_drag(drag(0.0), None, None, now + Duration::from_millis(18));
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
                position += frame.delta.y;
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
    fn pointer_interpolates_and_settles_to_final_target() {
        let base = Instant::now();
        let mut engine = MotionPlayer::new(base);
        engine.push(Vec2::new(5.0, 0.0), Some(0.0), base);
        let first = engine.next(base).expect("first move");
        assert_eq!((first.x, first.y), (5.0, 0.0));
        let mut now = base;
        let mut emitted = first.x;
        for step in 1..=4 {
            let arrival = base + Duration::from_millis(step * 16);
            engine.push(Vec2::new(1.25, 0.0), Some(step as f64 * 16.0), arrival);
            while now + Duration::from_millis(4) <= arrival + Duration::from_millis(12) {
                now += Duration::from_millis(4);
                if let Some(delta) = engine.next(now) {
                    assert!(delta.x >= 0.0);
                    emitted += delta.x;
                }
            }
        }
        engine.push(
            Vec2::default(),
            Some(80.0),
            base + Duration::from_millis(80),
        );
        for _ in 0..20 {
            now += Duration::from_millis(4);
            if let Some(delta) = engine.next(now) {
                assert!(delta.x >= 0.0);
                emitted += delta.x;
            }
        }
        assert!((emitted - 10.0).abs() < 0.05, "emitted={emitted}");
        assert!(!engine.is_active());
    }

    #[test]
    fn momentum_starts_after_drag_end_and_stops_cleanly() {
        let base = Instant::now();
        let mut engine = ScrollEngine::default();
        engine.end_drag(drag(0.0), None, Some((0.0, 200.0)), base);
        let end = engine.next_frame(base).expect("drag end frame");
        assert_eq!(end.phase, input::ScrollPhase::DragEnd);
        assert!(engine.is_momentum());
        let mut now = base;
        let mut phases = Vec::new();
        let mut total = 0.0;
        for _ in 0..500 {
            now += Duration::from_millis(4);
            let Some(frame) = engine.next_frame(now) else {
                continue;
            };
            phases.push(frame.phase);
            if frame.phase == input::ScrollPhase::MomentumEnd {
                break;
            }
            assert!(frame.delta.y < 0.0);
            total += frame.delta.y;
            engine.mark_phase_posted(frame.phase);
        }
        assert_eq!(phases.first(), Some(&input::ScrollPhase::MomentumBegin));
        assert!(phases.contains(&input::ScrollPhase::MomentumChange));
        assert_eq!(phases.last(), Some(&input::ScrollPhase::MomentumEnd));
        assert!(total < -1.0);
        assert!(!engine.is_active());
    }

    #[test]
    fn interpolation_brackets_playhead_instead_of_extrapolating_last_segment() {
        let base = Instant::now();
        let mut track = MotionTrack::new(base);
        // Paired pointer samples a fraction of a millisecond apart, then a short gap.
        track.push(base, Some(0.0), Vec2::new(0.0, 0.0));
        track.push(base, Some(8.0), Vec2::new(0.0, -8.0));
        track.push(base, Some(8.6), Vec2::new(0.0, -9.0));
        track.push(base, Some(16.0), Vec2::new(0.0, -16.0));
        // Playhead sits between the first two samples, well before the last pair.
        let value = track.value_at(4.0);
        assert!(
            (value.y - -4.0).abs() < 1e-9,
            "playhead must interpolate between bracketing samples, got {value:?}"
        );
    }

    #[test]
    fn paired_pointer_samples_do_not_extrapolate_backward() {
        let base = Instant::now();
        let mut engine = ScrollEngine::default();
        engine.begin_drag(base);
        // Two pointer events per 120 Hz frame, 0.6 ms apart, all moving the same way.
        let mut samples = Vec::new();
        let mut actual = 0.0;
        for index in 0..90_u32 {
            for pair in 0..2 {
                let t_ms = f64::from(index) * (1000.0 / 120.0) + f64::from(pair) * 0.6;
                let step = -0.55;
                actual += step;
                samples.push((base + Duration::from_secs_f64(t_ms / 1000.0), t_ms, step));
            }
        }
        let mut next_sample = 0;
        let mut delivered = 0.0;
        let mut now = base;
        let end = samples.last().map(|(at, _, _)| *at).unwrap_or(base) + Duration::from_millis(40);
        while now <= end {
            while next_sample < samples.len() && samples[next_sample].0 <= now {
                let (at, t, step) = samples[next_sample];
                engine.push_drag_delta(drag(step), Some(t), at);
                next_sample += 1;
            }
            if let Some(frame) = engine.next_frame(now) {
                let expected = if delivered == 0.0 {
                    input::ScrollPhase::DragBegin
                } else {
                    input::ScrollPhase::DragChange
                };
                assert_eq!(frame.phase, expected);
                assert!(
                    frame.delta.y <= 0.0,
                    "monotonic paired input must not be extrapolated backward: {:?}",
                    frame.delta
                );
                assert!(
                    frame.delta.y >= -2.0,
                    "paired samples must not amplify into jumps: {:?}",
                    frame.delta
                );
                delivered += frame.delta.y;
                engine.mark_phase_posted(frame.phase);
            }
            now += Duration::from_micros(4167);
        }
        engine.end_drag(drag(0.0), None, None, now);
        for _ in 0..10 {
            if let Some(frame) = engine.next_frame(now) {
                delivered += frame.delta.y;
                if frame.phase == input::ScrollPhase::DragEnd {
                    break;
                }
            }
            now += Duration::from_micros(4167);
        }
        assert!(
            (delivered - actual).abs() < 0.05,
            "delivered={delivered} actual={actual}"
        );
    }

    fn uptime_ms(base: Instant, at: Instant) -> f64 {
        at.saturating_duration_since(base).as_secs_f64() * 1000.0
    }
}
