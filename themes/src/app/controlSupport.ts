import type { InputChannel } from '../core/client';

export const MOVE_SEND_INTERVAL_MS = 4;
export const KEEPALIVE_INTERVAL_MS = 25_000;
export const MAX_MOTION_SAMPLES = 64;

const HAPTIC_INTERVAL_MS = 36;
let lastHapticAt = 0;

export function cancelFrame(id: number): number {
  if (id) window.cancelAnimationFrame(id);
  return 0;
}

export function cancelTimer(id: number): number {
  if (id) window.clearTimeout(id);
  return 0;
}

export function pushSample<T extends { t: number }>(samples: T[], sample: T, now: number): void {
  samples.push(sample);
  while (
    samples.length > 2 &&
    (samples.length > MAX_MOTION_SAMPLES || now - samples[0].t > 120)
  ) {
    samples.shift();
  }
}

export function haptic(): void {
  try {
    if (typeof document !== 'undefined' && document.hidden) return;
    const now = performance.now();
    if (now - lastHapticAt < HAPTIC_INTERVAL_MS) return;
    lastHapticAt = now;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(5);
    }
  } catch {}
}

export function listen<E = Event>(
  target: EventTarget,
  type: string,
  handler: (event: E) => void,
  options?: boolean | AddEventListenerOptions,
): () => void {
  const fn = handler as EventListener;
  target.addEventListener(type, fn, options);
  return () => target.removeEventListener(type, fn, options);
}

export function bindSurfaceLifecycle({
  getChannel,
  held,
  release,
  pointerEnd,
}: {
  getChannel: () => InputChannel | null;
  held: () => boolean;
  release: () => void;
  pointerEnd: (event: PointerEvent) => void;
}): () => void {
  let keepaliveId = 0;
  const timer = window.setInterval(() => {
    if (document.hidden || !held()) return;
    keepaliveId = (keepaliveId + 1) % 1_000_001;
    getChannel()?.sendPing(keepaliveId);
  }, KEEPALIVE_INTERVAL_MS);
  const offs = [
    listen(document, 'visibilitychange', () => {
      if (document.hidden) release();
    }),
    listen(window, 'pagehide', release),
    listen(window, 'blur', release),
    listen(window, 'pointerup', pointerEnd, true),
    listen(window, 'pointercancel', pointerEnd, true),
  ];
  return () => {
    window.clearInterval(timer);
    for (const off of offs) off();
  };
}

export function pathSpeed<T extends { t: number }>(
  samples: T[],
  now: number,
  distance: (previous: T, current: T) => number,
): number {
  if (samples.length < 2) return 0;
  const newest = samples[samples.length - 1];
  const oldest = samples[0];
  const span = newest.t - oldest.t;
  if (span <= 0 || now - newest.t > 120) return 0;
  let path = 0;
  for (let index = 1; index < samples.length; index++) {
    path += distance(samples[index - 1], samples[index]);
  }
  return path / (span / 1000);
}
