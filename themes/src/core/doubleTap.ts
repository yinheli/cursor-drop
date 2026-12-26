export interface TapSample {
  id: string;
  time: number;
  x: number;
  y: number;
}

export const DOUBLE_TAP_MAX_DELAY_MS = 340;
export const DOUBLE_TAP_SLOP_PX = 28;

// A double tap must hit the same target, land within the system-ish double-tap
// window, and not have wandered past the touch slop between the two taps.
export function isDoubleTap(
  previous: TapSample | null,
  current: TapSample,
  maxDelayMs = DOUBLE_TAP_MAX_DELAY_MS,
  slopPx = DOUBLE_TAP_SLOP_PX,
): boolean {
  if (!previous) return false;
  if (previous.id !== current.id) return false;
  const delta = current.time - previous.time;
  if (delta < 0 || delta > maxDelayMs) return false;
  return Math.hypot(current.x - previous.x, current.y - previous.y) <= slopPx;
}
