
export const WHEEL_STEP_PX = 20;
export const WHEEL_REBASE_PX = WHEEL_STEP_PX * 4;
export const WHEEL_SCROLL_GAIN = 1.35;
export const WHEEL_FOLLOW_MIN_HZ = 10;
export const WHEEL_FOLLOW_SPEED_HZ = 0.02;
export const WHEEL_ACCEL_MAX = 2.6;
export const WHEEL_ACCEL_HALF = 450;
export const WHEEL_FRICTION_SLOW = 3.6;
export const WHEEL_FRICTION_FAST = 1.6;
export const WHEEL_FRICTION_SPEED = 1800;
export const WHEEL_FLING_MIN_VELOCITY = 70;
export const WHEEL_STOP_VELOCITY = 36;
export const WHEEL_MAX_VELOCITY = 5000;
export const PAN_SCROLL_GAIN = 1.35;
export const POINTER_FOLLOW_MIN_HZ = 9;
export const POINTER_FOLLOW_SPEED_HZ = 0.05;
export const PAN_START_PX = 8;
export const PINCH_START_PX = 8;
export const SWIPE_START_PX = 12;
export const SELECTION_GAIN_SLOW = 0.9;
export const SELECTION_GAIN_SPREAD = 1.6;
export const SELECTION_GAIN_DISTANCE = 14;
export const MAX_MOVE_DELTA = 512;
export const MAX_SCROLL_STEPS = 20;
export const MAX_SCROLL_PIXELS = 2048;
export const MAX_ZOOM_DELTA = 2000;
export const ZOOM_DELTA_SCALE = 10000;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function scalePointerDelta(dx: number, dy: number): { dx: number; dy: number } {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return { dx: 0, dy: 0 };
  const distance = Math.hypot(dx, dy);
  if (distance === 0) return { dx: 0, dy: 0 };
  const gain = 2 + 2.8 * (1 - Math.exp(-distance / 11));
  return { dx: dx * gain, dy: dy * gain };
}

export function scaleSelectionDelta(dx: number, dy: number): { dx: number; dy: number } {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return { dx: 0, dy: 0 };
  const distance = Math.hypot(dx, dy);
  if (distance === 0) return { dx: 0, dy: 0 };
  const gain =
    SELECTION_GAIN_SLOW +
    SELECTION_GAIN_SPREAD * (1 - Math.exp(-distance / SELECTION_GAIN_DISTANCE));
  return { dx: dx * gain, dy: dy * gain };
}

export function pointerFollowAlpha(dtSeconds: number, speed: number): number {
  if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return 1;
  const normalizedSpeed = Number.isFinite(speed) && speed > 0 ? speed : 0;
  const cutoff = POINTER_FOLLOW_MIN_HZ + POINTER_FOLLOW_SPEED_HZ * normalizedSpeed;
  return 1 - Math.exp(-dtSeconds * 2 * Math.PI * cutoff);
}

export function pointerGainForSpeed(speed: number): number {
  const normalized = Number.isFinite(speed) && speed > 0 ? speed : 0;
  return 2 + 2.8 * (1 - Math.exp(-normalized / 660));
}

export function selectionGainForSpeed(speed: number): number {
  const normalized = Number.isFinite(speed) && speed > 0 ? speed : 0;
  return 0.9 + 1.6 * (1 - Math.exp(-normalized / 840));
}

export function splitMoveMotion(
  dx: number,
  dy: number,
): Array<{ dx: number; dy: number }> {
  const x = Number.isFinite(dx) ? dx : 0;
  const y = Number.isFinite(dy) ? dy : 0;
  if (x === 0 && y === 0) return [];
  const chunks = Math.max(
    1,
    Math.ceil(Math.abs(x) / MAX_MOVE_DELTA),
    Math.ceil(Math.abs(y) / MAX_MOVE_DELTA),
  );
  if (chunks === 1) return [{ dx: x, dy: y }];
  const out: Array<{ dx: number; dy: number }> = [];
  let sentX = 0;
  let sentY = 0;
  for (let i = 1; i <= chunks; i++) {
    const targetX = (x * i) / chunks;
    const targetY = (y * i) / chunks;
    const stepX = targetX - sentX;
    const stepY = targetY - sentY;
    sentX = targetX;
    sentY = targetY;
    out.push({ dx: stepX, dy: stepY });
  }
  return out;
}

export function scrollStepsForWheelOffset(offset: number): number {
  const steps = -Math.round(offset / WHEEL_STEP_PX);
  return steps === 0 ? 0 : steps;
}

export function scrollAcceleration(speed: number): number {
  if (!Number.isFinite(speed) || speed <= 0) return 1;
  const t = speed / WHEEL_ACCEL_HALF;
  const ratio = (t * t) / (1 + t * t);
  return 1 + (WHEEL_ACCEL_MAX - 1) * ratio;
}

export function scrollFollowAlpha(dtSeconds: number, speed: number): number {
  if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return 1;
  const normalizedSpeed = Number.isFinite(speed) && speed > 0 ? speed : 0;
  const cutoff = WHEEL_FOLLOW_MIN_HZ + WHEEL_FOLLOW_SPEED_HZ * normalizedSpeed;
  return 1 - Math.exp(-dtSeconds * 2 * Math.PI * cutoff);
}

export function acceleratedScrollVelocity(velocity: number): number {
  if (!Number.isFinite(velocity)) return 0;
  const speed = Math.abs(velocity);
  if (speed === 0) return 0;
  const factor = scrollAcceleration(speed);
  if (speed * factor > WHEEL_MAX_VELOCITY) {
    return Math.sign(velocity) * WHEEL_MAX_VELOCITY;
  }
  return velocity * factor;
}

export function acceleratedFlingVelocity(x: number, y: number): { x: number; y: number } {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { x: 0, y: 0 };
  const speed = Math.hypot(x, y);
  if (speed === 0) return { x: 0, y: 0 };
  const factor = scrollAcceleration(speed);
  const scale = speed * factor > WHEEL_MAX_VELOCITY ? WHEEL_MAX_VELOCITY / speed : factor;
  return { x: x * scale, y: y * scale };
}

export function scrollPixelsForWheelDelta(deltaOffset: number, speed = 0): number {
  if (!Number.isFinite(deltaOffset)) return 0;
  const pixels = -deltaOffset * WHEEL_SCROLL_GAIN * scrollAcceleration(speed);
  return pixels === 0 ? 0 : pixels;
}

export function scrollPixelsForPanDelta(
  dx: number,
  dy: number,
  speed = 0,
): { x: number; y: number } {
  const gain = PAN_SCROLL_GAIN * scrollAcceleration(speed);
  const axis = (delta: number): number => {
    if (!Number.isFinite(delta)) return 0;
    const pixels = -delta * gain;
    return pixels === 0 ? 0 : pixels;
  };
  return { x: axis(dx), y: axis(dy) };
}

export type SwipeDirection = 'up' | 'down' | 'left' | 'right';

export function swipeDirectionForDelta(dx: number, dy: number): SwipeDirection | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX < SWIPE_START_PX && absY < SWIPE_START_PX) return null;
  if (absX >= absY) return dx < 0 ? 'left' : 'right';
  return dy < 0 ? 'up' : 'down';
}

export type TwoFingerGesture = 'pan' | 'zoom' | null;

export interface TwoFingerGestureClassifier {
  update(pinchDelta: number, panDelta: number): TwoFingerGesture;
  hasPendingZoom(): boolean;
}

export function createTwoFingerGestureClassifier(): TwoFingerGestureClassifier {
  let zoomPending = false;
  return {
    update(pinchDelta: number, panDelta: number): TwoFingerGesture {
      const pinch = Number.isFinite(pinchDelta) ? Math.abs(pinchDelta) : 0;
      const pan = Number.isFinite(panDelta) ? Math.abs(panDelta) : 0;
      if (pan >= PAN_START_PX && pan > pinch) {
        zoomPending = false;
        return 'pan';
      }
      if (pinch >= PINCH_START_PX && pinch >= pan) {
        if (zoomPending) {
          zoomPending = false;
          return 'zoom';
        }
        zoomPending = true;
        return null;
      }
      zoomPending = false;
      return null;
    },
    hasPendingZoom() {
      return zoomPending;
    },
  };
}

export function panPhaseForEpoch(
  phaseOpen: boolean,
  phaseEpoch: number,
  currentEpoch: number,
): 'drag_begin' | 'drag_change' {
  return phaseOpen && phaseEpoch === currentEpoch ? 'drag_change' : 'drag_begin';
}

export function flingVelocity(
  samples: Array<{ t: number; x: number; y: number }>,
  now: number,
): { x: number; y: number } {
  if (samples.length < 2) return { x: 0, y: 0 };
  const newest = samples[samples.length - 1];
  const oldest = samples[0];
  const span = newest.t - oldest.t;
  if (now - newest.t >= 90 || span <= 12) return { x: 0, y: 0 };
  let x = (newest.x - oldest.x) / (span / 1000);
  let y = (newest.y - oldest.y) / (span / 1000);
  const speed = Math.hypot(x, y);
  if (!Number.isFinite(speed) || speed < WHEEL_FLING_MIN_VELOCITY) {
    return { x: 0, y: 0 };
  }
  if (speed > WHEEL_MAX_VELOCITY) {
    const scale = WHEEL_MAX_VELOCITY / speed;
    x *= scale;
    y *= scale;
  }
  return { x, y };
}

export function momentumFriction(speed: number): number {
  const clamped = Math.min(1, Math.abs(speed) / WHEEL_FRICTION_SPEED);
  return WHEEL_FRICTION_SLOW - (WHEEL_FRICTION_SLOW - WHEEL_FRICTION_FAST) * clamped;
}

export function decayVelocity(velocity: number, dtSeconds: number): number {
  if (!Number.isFinite(velocity) || !Number.isFinite(dtSeconds) || dtSeconds <= 0) {
    return velocity;
  }
  const friction = momentumFriction(velocity);
  return velocity * Math.exp(-friction * Math.min(dtSeconds, 0.1));
}

export function splitMoveDelta(dx: number, dy: number): Array<{ dx: number; dy: number }> {
  const x = Math.trunc(Number.isFinite(dx) ? dx : 0);
  const y = Math.trunc(Number.isFinite(dy) ? dy : 0);
  if (x === 0 && y === 0) return [];
  const chunks = Math.max(
    1,
    Math.ceil(Math.max(Math.abs(x), Math.abs(y)) / MAX_MOVE_DELTA),
  );
  const out: Array<{ dx: number; dy: number }> = [];
  let sentX = 0;
  let sentY = 0;
  for (let i = 1; i <= chunks; i++) {
    const targetX = Math.trunc((x * i) / chunks);
    const targetY = Math.trunc((y * i) / chunks);
    const stepX = targetX - sentX;
    const stepY = targetY - sentY;
    sentX = targetX;
    sentY = targetY;
    if (stepX !== 0 || stepY !== 0) out.push({ dx: stepX, dy: stepY });
  }
  return out;
}

export function splitScrollSteps(steps: number): number[] {
  if (!Number.isFinite(steps)) return [];
  const total = Math.trunc(steps);
  if (total === 0) return [];
  const sign = total < 0 ? -1 : 1;
  const magnitude = Math.abs(total);
  const chunks = Math.max(1, Math.ceil(magnitude / MAX_SCROLL_STEPS));
  const base = Math.floor(magnitude / chunks);
  const remainder = magnitude % chunks;
  const out: number[] = [];
  for (let i = 0; i < chunks; i++) {
    const value = base + (i < remainder ? 1 : 0);
    if (value > 0) out.push(sign * value);
  }
  return out;
}

export function splitScrollPixels(pixels: number): number[] {
  if (!Number.isFinite(pixels)) return [];
  const total = Math.trunc(pixels);
  if (total === 0) return [];
  const sign = total < 0 ? -1 : 1;
  const magnitude = Math.abs(total);
  const chunks = Math.max(1, Math.ceil(magnitude / MAX_SCROLL_PIXELS));
  const base = Math.floor(magnitude / chunks);
  const remainder = magnitude % chunks;
  const out: number[] = [];
  for (let i = 0; i < chunks; i++) {
    const value = base + (i < remainder ? 1 : 0);
    if (value > 0) out.push(sign * value);
  }
  return out;
}

export function splitScrollVector(dx: number, dy: number): Array<{ x: number; y: number }> {
  const x = Number.isFinite(dx) ? Math.trunc(dx) : 0;
  const y = Number.isFinite(dy) ? Math.trunc(dy) : 0;
  if (x === 0 && y === 0) return [];
  const chunks = Math.max(
    1,
    Math.ceil(Math.abs(x) / MAX_SCROLL_PIXELS),
    Math.ceil(Math.abs(y) / MAX_SCROLL_PIXELS),
  );
  const out: Array<{ x: number; y: number }> = [];
  let sentX = 0;
  let sentY = 0;
  for (let i = 1; i <= chunks; i++) {
    const targetX = Math.trunc((x * i) / chunks);
    const targetY = Math.trunc((y * i) / chunks);
    const stepX = targetX - sentX;
    const stepY = targetY - sentY;
    sentX = targetX;
    sentY = targetY;
    if (stepX !== 0 || stepY !== 0) out.push({ x: stepX, y: stepY });
  }
  return out;
}

export function splitScrollMotion(
  dx: number,
  dy: number,
): Array<{ x: number; y: number }> {
  const x = Number.isFinite(dx) ? dx : 0;
  const y = Number.isFinite(dy) ? dy : 0;
  if (x === 0 && y === 0) return [];
  const chunks = Math.max(
    1,
    Math.ceil(Math.abs(x) / MAX_SCROLL_PIXELS),
    Math.ceil(Math.abs(y) / MAX_SCROLL_PIXELS),
  );
  if (chunks === 1) return [{ x, y }];
  const out: Array<{ x: number; y: number }> = [];
  let sentX = 0;
  let sentY = 0;
  for (let i = 1; i <= chunks; i++) {
    const targetX = (x * i) / chunks;
    const targetY = (y * i) / chunks;
    const stepX = targetX - sentX;
    const stepY = targetY - sentY;
    sentX = targetX;
    sentY = targetY;
    out.push({ x: stepX, y: stepY });
  }
  return out;
}

export type ZoomPhase = 'begin' | 'change' | 'end';

export function zoomDeltaForPinch(previousDistance: number, nextDistance: number): number {
  if (!Number.isFinite(previousDistance) || !Number.isFinite(nextDistance)) return 0;
  if (previousDistance <= 0 || nextDistance <= 0) return 0;
  const delta = Math.round(Math.log(nextDistance / previousDistance) * ZOOM_DELTA_SCALE);
  return Number.isFinite(delta) ? delta : 0;
}

export function splitZoomDelta(delta: number): number[] {
  if (!Number.isFinite(delta)) return [];
  const total = Math.trunc(delta);
  if (total === 0) return [];
  const sign = total < 0 ? -1 : 1;
  const magnitude = Math.abs(total);
  const chunks = Math.max(1, Math.ceil(magnitude / MAX_ZOOM_DELTA));
  const base = Math.floor(magnitude / chunks);
  const remainder = magnitude % chunks;
  const out: number[] = [];
  for (let i = 0; i < chunks; i++) {
    const value = base + (i < remainder ? 1 : 0);
    if (value > 0) out.push(sign * value);
  }
  return out;
}

export function zoomFramesForDelta(
  delta: number,
  phase: ZoomPhase,
): Array<{ delta: number; phase: ZoomPhase }> {
  if (phase === 'end') return [{ delta: 0, phase: 'end' }];
  const chunks = splitZoomDelta(delta);
  return chunks.map((chunk, index) => ({
    delta: chunk,
    phase: index === 0 ? phase : 'change',
  }));
}
