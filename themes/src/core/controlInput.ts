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
export const POINTER_MIN_CUTOFF_HZ = 2;
export const POINTER_SPEED_BETA = 0.2;
export const POINTER_DERIVATIVE_CUTOFF_HZ = 2;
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
export const SMOOTH_STOP_EPSILON = 0.002;

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const positive = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0);

export function smoothMotionPending(
  currentX: number,
  currentY: number,
  targetX: number,
  targetY: number,
): boolean {
  if (![currentX, currentY, targetX, targetY].every(Number.isFinite)) return false;
  return (
    Math.abs(targetX - currentX) >= SMOOTH_STOP_EPSILON ||
    Math.abs(targetY - currentY) >= SMOOTH_STOP_EPSILON
  );
}

function exponentialGain(distance: number, base: number, spread: number, scale: number): number {
  return base + spread * (1 - Math.exp(-distance / scale));
}

function cutoffAlpha(dtSeconds: number, cutoffHz: number): number {
  if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return 1;
  return 1 - Math.exp(-dtSeconds * 2 * Math.PI * cutoffHz);
}

export const oneEuroAlpha = cutoffAlpha;

function followAlpha(
  dtSeconds: number,
  speed: number,
  minHz: number,
  speedHz: number,
): number {
  return cutoffAlpha(dtSeconds, minHz + speedHz * positive(speed));
}

export const pointerGainForSpeed = (speed: number): number =>
  exponentialGain(positive(speed), 2, 2.8, 660);

export const selectionGainForSpeed = (speed: number): number =>
  exponentialGain(
    positive(speed),
    SELECTION_GAIN_SLOW,
    SELECTION_GAIN_SPREAD,
    SELECTION_GAIN_DISTANCE * 60,
  );

function splitPair<T>(
  dx: number,
  dy: number,
  max: number,
  truncate: boolean,
  make: (x: number, y: number) => T,
): T[] {
  let x = Number.isFinite(dx) ? dx : 0;
  let y = Number.isFinite(dy) ? dy : 0;
  if (truncate) {
    x = Math.trunc(x);
    y = Math.trunc(y);
  }
  if (x === 0 && y === 0) return [];
  const chunks = Math.max(1, Math.ceil(Math.abs(x) / max), Math.ceil(Math.abs(y) / max));
  const out: T[] = [];
  let sentX = 0;
  let sentY = 0;
  for (let i = 1; i <= chunks; i++) {
    const targetX = truncate ? Math.trunc((x * i) / chunks) : (x * i) / chunks;
    const targetY = truncate ? Math.trunc((y * i) / chunks) : (y * i) / chunks;
    const stepX = targetX - sentX;
    const stepY = targetY - sentY;
    sentX = targetX;
    sentY = targetY;
    if (!truncate || stepX !== 0 || stepY !== 0) out.push(make(stepX, stepY));
  }
  return out;
}

export const splitMoveMotion = (dx: number, dy: number): Array<{ dx: number; dy: number }> =>
  splitPair(dx, dy, MAX_MOVE_DELTA, false, (x, y) => ({ dx: x, dy: y }));

export function scrollAcceleration(speed: number): number {
  if (!Number.isFinite(speed) || speed <= 0) return 1;
  const t = speed / WHEEL_ACCEL_HALF;
  const ratio = (t * t) / (1 + t * t);
  return 1 + (WHEEL_ACCEL_MAX - 1) * ratio;
}

export const scrollFollowAlpha = (dtSeconds: number, speed: number): number =>
  followAlpha(dtSeconds, speed, WHEEL_FOLLOW_MIN_HZ, WHEEL_FOLLOW_SPEED_HZ);

export const acceleratedScrollVelocity = (velocity: number): number =>
  acceleratedFlingVelocity(0, velocity).y;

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
  const axis = (delta: number): number => (Number.isFinite(delta) ? -delta * gain || 0 : 0);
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
    update(pinchDelta, panDelta) {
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

export const panPhaseForEpoch = (
  phaseOpen: boolean,
  phaseEpoch: number,
  currentEpoch: number,
): 'drag_begin' | 'drag_change' =>
  phaseOpen && phaseEpoch === currentEpoch ? 'drag_change' : 'drag_begin';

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
  if (!Number.isFinite(speed) || speed < WHEEL_FLING_MIN_VELOCITY) return { x: 0, y: 0 };
  if (speed > WHEEL_MAX_VELOCITY) {
    const scale = WHEEL_MAX_VELOCITY / speed;
    x *= scale;
    y *= scale;
  }
  return { x, y };
}

export const momentumFriction = (speed: number): number => {
  const clamped = Math.min(1, Math.abs(speed) / WHEEL_FRICTION_SPEED);
  return WHEEL_FRICTION_SLOW - (WHEEL_FRICTION_SLOW - WHEEL_FRICTION_FAST) * clamped;
};

export function decayVelocity(velocity: number, dtSeconds: number): number {
  if (!Number.isFinite(velocity) || !Number.isFinite(dtSeconds) || dtSeconds <= 0) {
    return velocity;
  }
  const friction = momentumFriction(velocity);
  return velocity * Math.exp(-friction * Math.min(dtSeconds, 0.1));
}

function splitMagnitude(value: number, max: number): number[] {
  if (!Number.isFinite(value)) return [];
  const total = Math.trunc(value);
  if (total === 0) return [];
  const sign = total < 0 ? -1 : 1;
  const magnitude = Math.abs(total);
  const chunks = Math.max(1, Math.ceil(magnitude / max));
  const base = Math.floor(magnitude / chunks);
  const remainder = magnitude % chunks;
  return Array.from(
    { length: chunks },
    (_, index) => sign * (base + (index < remainder ? 1 : 0)),
  );
}

export const splitScrollSteps = (steps: number): number[] => splitMagnitude(steps, MAX_SCROLL_STEPS);

export const splitScrollMotion = (dx: number, dy: number): Array<{ x: number; y: number }> =>
  splitPair(dx, dy, MAX_SCROLL_PIXELS, false, (x, y) => ({ x, y }));

export type ZoomPhase = 'begin' | 'change' | 'end';

export function zoomDeltaForPinch(previousDistance: number, nextDistance: number): number {
  if (!Number.isFinite(previousDistance) || !Number.isFinite(nextDistance)) return 0;
  if (previousDistance <= 0 || nextDistance <= 0) return 0;
  const delta = Math.round(Math.log(nextDistance / previousDistance) * ZOOM_DELTA_SCALE);
  return Number.isFinite(delta) ? delta : 0;
}

export function zoomFramesForDelta(
  delta: number,
  phase: ZoomPhase,
): Array<{ delta: number; phase: ZoomPhase }> {
  if (phase === 'end') return [{ delta: 0, phase: 'end' }];
  return splitMagnitude(delta, MAX_ZOOM_DELTA).map((chunk, index) => ({
    delta: chunk,
    phase: index === 0 ? phase : 'change',
  }));
}
