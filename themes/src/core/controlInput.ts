
export const WHEEL_STEP_PX = 20;
export const WHEEL_REBASE_PX = WHEEL_STEP_PX * 4;
export const WHEEL_SCROLL_GAIN = 1.35;
export const WHEEL_FRICTION_SLOW = 4.2;
export const WHEEL_FRICTION_FAST = 1.8;
export const WHEEL_FRICTION_SPEED = 1800;
export const WHEEL_FLING_MIN_VELOCITY = 70;
export const WHEEL_STOP_VELOCITY = 44;
export const WHEEL_MAX_VELOCITY = 5000;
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

export function scrollStepsForWheelOffset(offset: number): number {
  const steps = -Math.round(offset / WHEEL_STEP_PX);
  return steps === 0 ? 0 : steps;
}

export function scrollPixelsForWheelDelta(deltaOffset: number): number {
  if (!Number.isFinite(deltaOffset)) return 0;
  const pixels = -deltaOffset * WHEEL_SCROLL_GAIN;
  return pixels === 0 ? 0 : pixels;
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
