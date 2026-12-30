import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

import type { InputChannel, SelectionAction } from '../core/client';
import {
  acceleratedFlingVelocity, clamp, createTwoFingerGestureClassifier, flingVelocity, oneEuroAlpha,
  panPhaseForEpoch, pointerGainForSpeed, POINTER_DERIVATIVE_CUTOFF_HZ, POINTER_MIN_CUTOFF_HZ,
  POINTER_SPEED_BETA, scrollPixelsForPanDelta, selectionGainForSpeed, SMOOTH_STOP_EPSILON,
  smoothMotionPending, swipeDirectionForDelta, zoomDeltaForPinch,
} from '../core/controlInput';

import { useApp } from './context';
import {
  bindSurfaceLifecycle, cancelFrame, cancelTimer, haptic, listen, pathSpeed, pushSample,
} from './controlSupport';

const CLICK_MOVE_LIMIT = 8;
const CLICK_MAX_MS = 340;
const PAD_DRAG_THRESHOLD = 5;
const LONG_PRESS_MS = 420;

type Point = { x: number; y: number };
type Sample = { t: number; x: number; y: number };

interface PadPointer {
  startX: number; startY: number; lastX: number; lastY: number;
}

interface Pan {
  last: Point; offset: Point; samples: Sample[]; open: boolean; epoch: number;
}

interface PadGesture {
  startedAt: number; maxMove: number; pointers: number; invalid: boolean; dragging: boolean;
  armed: boolean; continuing: boolean; zooming: boolean; zoomed: boolean; pinchAttempt: boolean;
  pinchStart: number; pinchLast: number; zoomEpoch: number; pan: Pan | null; panStart: Point;
  swipeStart: Point; swipeFired: boolean; taps: Point[];
}

const newPadGesture = (locked: boolean, point: Point): PadGesture => ({
  startedAt: performance.now(), maxMove: 0, pointers: 1, invalid: false, dragging: false,
  armed: false, continuing: locked, zooming: false, zoomed: false, pinchAttempt: false,
  pinchStart: 0, pinchLast: 0, zoomEpoch: -1, pan: null, panStart: { x: 0, y: 0 },
  swipeStart: { x: 0, y: 0 }, swipeFired: false, taps: locked ? [] : [point],
});

const twoPointerDistance = (pointers: Map<number, PadPointer>) => {
  if (pointers.size !== 2) return null;
  const [a, b] = Array.from(pointers.values());
  return Math.hypot(b.lastX - a.lastX, b.lastY - a.lastY);
};

const centroid = (pointers: Map<number, PadPointer>, count: number): Point | null => {
  if (pointers.size !== count) return null;
  let x = 0;
  let y = 0;
  for (const pointer of pointers.values()) {
    x += pointer.lastX;
    y += pointer.lastY;
  }
  return { x: x / count, y: y / count };
};

function ActionIcon({ action }: { action: SelectionAction }) {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor"
      strokeWidth={action === 'cancel' ? 1.5 : 1.4} strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true">
      {action === 'copy' && (
        <>
          <rect x="5.2" y="5.2" width="7" height="7.6" rx="1.4" />
          <path d="M10.8 5.2v-.8A1.4 1.4 0 0 0 9.4 3H4.6a1.4 1.4 0 0 0-1.4 1.4v5.8a1.4 1.4 0 0 0 1.4 1.4h.6" />
        </>
      )}
      {action === 'cancel' && <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />}
      {action === 'paste' && (
        <>
          <rect x="4" y="3.5" width="8" height="9.5" rx="1.4" />
          <path d="M6 3.5V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v.5M6 7h4M6 9.5h3" />
        </>
      )}
    </svg>
  );
}

interface TouchpadControlProps {
  active: boolean;
  channelRef: RefObject<InputChannel | null>;
  channelEpochRef: RefObject<number>;
  selectionLocked: boolean;
  selectionLockedRef: RefObject<boolean>;
  setSelectionLock: (next: boolean) => void;
}

export function TouchpadControl({
  active, channelRef, channelEpochRef, selectionLocked, selectionLockedRef, setSelectionLock,
}: TouchpadControlProps) {
  const { client, t } = useApp();
  const padRef = useRef<HTMLElement>(null);
  const padReticleRef = useRef<HTMLDivElement>(null);

  function triggerSelection(action: SelectionAction): void {
    const channel = channelRef.current;
    if (!channel || (action === 'paste' && selectionLockedRef.current)) return;
    channel.sendScrollStop();
    if (!channel.sendSelection(action)) return;
    if (selectionLockedRef.current) setSelectionLock(false);
    client.playTick(action === 'cancel' ? -1 : 1);
    haptic();
  }

  useEffect(() => {
    padRef.current?.classList.toggle('is-selecting', selectionLocked);
  }, [selectionLocked]);

  useEffect(() => {
    if (!active) return;
    const pad = padRef.current;
    const reticle = padReticleRef.current;
    if (!pad || !reticle) return;

    const prevent = (event: Event) => event.preventDefault();
    const padPointers = new Map<number, PadPointer>();
    let padGesture: PadGesture | null = null;
    let panPendingX = 0;
    let panPendingY = 0;
    let panFrame = 0;
    let twoFingerFrame = 0;
    let twoFingerClassifier = createTwoFingerGestureClassifier();
    let longPressTimer = 0;

    const newSmooth = () => ({
      rawX: 0, rawY: 0, prevX: 0, prevY: 0, x: 0, y: 0, vx: 0, vy: 0,
      tx: 0, ty: 0, sentX: 0, sentY: 0, gain: 2, raf: 0, last: 0,
    });
    let smooth = newSmooth();
    const visual = { raf: 0, x: 0, y: 0, zoom: 1 };

    const multiFinger = (gesture: PadGesture, count: number) =>
      padPointers.size === count && gesture.pointers === count && !gesture.continuing &&
      !selectionLockedRef.current && !gesture.dragging;
    const cancelTwoFingerFrame = () => { twoFingerFrame = cancelFrame(twoFingerFrame); };
    const clearLongPress = () => { longPressTimer = cancelTimer(longPressTimer); };
    const disarmLongPress = () => {
      clearLongPress();
      pad.classList.remove('is-arming');
      if (padGesture) padGesture.armed = false;
    };

    const setPadTransform = (
      rx: string, ry: string, gridX: string, gridY: string, gridScale: string, retScale: string,
    ) => {
      const style = pad.style;
      style.setProperty('--ret-x', rx);
      style.setProperty('--ret-y', ry);
      style.setProperty('--grid-x', gridX);
      style.setProperty('--grid-y', gridY);
      style.setProperty('--grid-scale', gridScale);
      style.setProperty('--ret-scale', retScale);
    };
    const setPadVisual = (dx: number, dy: number, zoomScale = 1) => {
      const rx = clamp(dx * 0.14, -18, 18);
      const ry = clamp(dy * 0.14, -18, 18);
      const gridScale = clamp(zoomScale, 0.82, 1.28);
      setPadTransform(
        rx.toFixed(2) + 'px', ry.toFixed(2) + 'px', (-rx * 0.42).toFixed(2) + 'px',
        (-ry * 0.42).toFixed(2) + 'px', gridScale.toFixed(3),
        (1 + (gridScale - 1) * 0.6).toFixed(3),
      );
    };
    const cancelPadVisual = () => { visual.raf = cancelFrame(visual.raf); };
    const queuePadVisual = (dx: number, dy: number, zoomScale = 1) => {
      visual.x = dx;
      visual.y = dy;
      visual.zoom = zoomScale;
      if (visual.raf) return;
      visual.raf = window.requestAnimationFrame(() => {
        visual.raf = 0;
        setPadVisual(visual.x, visual.y, visual.zoom);
      });
    };
    const resetPadVisual = () => {
      cancelPadVisual();
      visual.x = 0;
      visual.y = 0;
      visual.zoom = 1;
      setPadVisual(0, 0);
    };
    const setPadZoomVisual = (gesture: PadGesture, distance: number) => {
      if (gesture.pinchStart > 0 && distance > 0) {
        queuePadVisual(0, 0, Math.pow(distance / gesture.pinchStart, 0.65));
      }
    };
    const setPadPanVisual = (pan: Pan) => {
      cancelPadVisual();
      setPadTransform(
        '0px', '0px', clamp(pan.offset.x * 0.28, -26, 26).toFixed(2) + 'px',
        clamp(pan.offset.y * 0.28, -26, 26).toFixed(2) + 'px', '1', '1',
      );
    };

    const stopPadSmooth = () => { smooth.raf = cancelFrame(smooth.raf); };
    const resetPadSmooth = () => { stopPadSmooth(); smooth = newSmooth(); };
    const sendPadDelta = () => {
      const dx = smooth.tx - smooth.sentX;
      const dy = smooth.ty - smooth.sentY;
      if (dx === 0 && dy === 0) return;
      smooth.sentX = smooth.tx;
      smooth.sentY = smooth.ty;
      channelRef.current?.sendMove(dx, dy);
    };
    const flushPadNow = () => {
      stopPadSmooth();
      const residualX = smooth.rawX - smooth.x;
      const residualY = smooth.rawY - smooth.y;
      if (residualX !== 0 || residualY !== 0) {
        smooth.tx += residualX * smooth.gain;
        smooth.ty += residualY * smooth.gain;
        smooth.x = smooth.rawX;
        smooth.y = smooth.rawY;
      }
      sendPadDelta();
    };
    const stepPadSmooth = (now: number) => {
      const s = smooth;
      s.raf = 0;
      if (!padGesture?.dragging || padPointers.size !== 1) return;
      const dt = clamp((now - s.last) / 1000, 0.001, 0.05);
      s.last = now;
      const velocityAlpha = oneEuroAlpha(dt, POINTER_DERIVATIVE_CUTOFF_HZ);
      s.vx += ((s.rawX - s.prevX) / dt - s.vx) * velocityAlpha;
      s.vy += ((s.rawY - s.prevY) / dt - s.vy) * velocityAlpha;
      s.prevX = s.rawX;
      s.prevY = s.rawY;
      const speed = Math.hypot(s.vx, s.vy);
      const alpha = oneEuroAlpha(dt, POINTER_MIN_CUTOFF_HZ + POINTER_SPEED_BETA * speed);
      let nextX = s.x + (s.rawX - s.x) * alpha;
      let nextY = s.y + (s.rawY - s.y) * alpha;
      if (Math.abs(s.rawX - nextX) < SMOOTH_STOP_EPSILON) nextX = s.rawX;
      if (Math.abs(s.rawY - nextY) < SMOOTH_STOP_EPSILON) nextY = s.rawY;
      const deltaX = nextX - s.x;
      const deltaY = nextY - s.y;
      s.x = nextX;
      s.y = nextY;
      const selecting = Boolean(padGesture.continuing || selectionLockedRef.current);
      s.gain = selecting ? selectionGainForSpeed(speed) : pointerGainForSpeed(speed);
      s.tx += deltaX * s.gain;
      s.ty += deltaY * s.gain;
      sendPadDelta();
      if (smoothMotionPending(s.x, s.y, s.rawX, s.rawY)) {
        s.raf = window.requestAnimationFrame(stepPadSmooth);
      }
    };
    const startPadSmooth = () => {
      if (smooth.raf) return;
      smooth.prevX = smooth.rawX;
      smooth.prevY = smooth.rawY;
      smooth.vx = 0;
      smooth.vy = 0;
      smooth.last = performance.now();
      smooth.raf = window.requestAnimationFrame(stepPadSmooth);
    };
    const startPadMotion = (dx: number, dy: number, rawX: number, rawY: number) => {
      Object.assign(smooth, {
        rawX, rawY, prevX: rawX, prevY: rawY, x: rawX, y: rawY, vx: 0, vy: 0,
        tx: dx, ty: dy, sentX: dx, sentY: dy,
      });
      if (dx !== 0 || dy !== 0) channelRef.current?.sendMove(dx, dy);
      startPadSmooth();
    };
    const spawnRipple = (clientX: number, clientY: number) => {
      const rect = pad.getBoundingClientRect();
      const ripple = document.createElement('span');
      ripple.className = 'pad-ripple';
      ripple.style.left = clientX - rect.left + 'px';
      ripple.style.top = clientY - rect.top + 'px';
      pad.appendChild(ripple);
      window.setTimeout(() => ripple.remove(), 520);
    };

    const endPadZoom = (gesture: PadGesture | null): void => {
      if (!gesture) return;
      gesture.pinchAttempt = false;
      if (!gesture.zooming) return;
      gesture.zooming = false;
      gesture.zoomed = true;
      channelRef.current?.sendZoom(0, 'end');
    };
    const startPadZoom = (gesture: PadGesture, distance: number): void => {
      gesture.pinchAttempt = true;
      gesture.zoomed = true;
      setPadZoomVisual(gesture, distance);
      const channel = channelRef.current;
      if (!channel || channel.getState().status !== 'ready' || distance <= 0) return;
      const base = gesture.pinchLast > 0 ? gesture.pinchLast : gesture.pinchStart;
      const delta = zoomDeltaForPinch(base, distance);
      if (delta === 0 || !channel.sendZoom(delta, 'begin')) return;
      gesture.zooming = true;
      gesture.pinchLast = distance;
      gesture.zoomEpoch = channelEpochRef.current;
      clearLongPress();
      pad.classList.remove('is-arming');
      haptic();
    };

    const sendPanScroll = (pan: Pan, dx: number, dy: number): void => {
      if (dx === 0 && dy === 0) return;
      const channel = channelRef.current;
      if (!channel || channel.getState().status !== 'ready') {
        pan.open = false;
        return;
      }
      const epoch = channelEpochRef.current;
      const phase = panPhaseForEpoch(pan.open, pan.epoch, epoch);
      if (channel.sendScrollPixels2D(dx, dy, phase)) {
        pan.open = true;
        pan.epoch = epoch;
      }
    };
    const stopPanFlush = () => { panFrame = cancelFrame(panFrame); };
    const resetPanFlush = () => {
      stopPanFlush();
      panPendingX = 0;
      panPendingY = 0;
    };
    const flushPan = (gesture: PadGesture | null) => {
      stopPanFlush();
      const dx = panPendingX;
      const dy = panPendingY;
      panPendingX = 0;
      panPendingY = 0;
      const pan = gesture?.pan;
      if (!pan || (dx === 0 && dy === 0)) return;
      setPadPanVisual(pan);
      sendPanScroll(pan, dx, dy);
    };
    const queuePanFlush = (gesture: PadGesture) => {
      if (!gesture.pan || panFrame) return;
      panFrame = window.requestAnimationFrame(() => {
        panFrame = 0;
        if (padGesture?.pan) flushPan(padGesture);
      });
    };
    const startPadPan = (gesture: PadGesture, center: Point): void => {
      const now = performance.now();
      const offset = { x: center.x - gesture.panStart.x, y: center.y - gesture.panStart.y };
      const pan: Pan = {
        last: center, offset, samples: [{ t: now, x: 0, y: 0 }, { t: now, x: offset.x, y: offset.y }],
        open: false, epoch: -1,
      };
      gesture.pan = pan;
      gesture.zoomed = true;
      const speed = pathSpeed(pan.samples, now, (a, b) =>
        Math.hypot(b.x - a.x, b.y - a.y),
      );
      const scaled = scrollPixelsForPanDelta(offset.x, offset.y, speed);
      pad.classList.add('is-panning');
      stopPanFlush();
      panPendingX = scaled.x;
      panPendingY = scaled.y;
      flushPan(gesture);
      haptic();
    };
    const evaluateTwoFinger = () => {
      twoFingerFrame = 0;
      const gesture = padGesture;
      if (!gesture || !multiFinger(gesture, 2) || gesture.pan ||
        gesture.zooming || gesture.pinchAttempt) return;
      const distance = twoPointerDistance(padPointers);
      const center = centroid(padPointers, 2);
      if (distance === null || center === null || distance <= 0) return;
      if (gesture.pinchStart <= 0) {
        gesture.pinchStart = distance;
        gesture.pinchLast = distance;
        return;
      }
      const mode = twoFingerClassifier.update(
        Math.abs(distance - gesture.pinchStart),
        Math.hypot(center.x - gesture.panStart.x, center.y - gesture.panStart.y),
      );
      if (mode === 'pan') {
        startPadPan(gesture, center);
        return;
      }
      if (mode === 'zoom') {
        startPadZoom(gesture, distance);
        return;
      }
      if (twoFingerClassifier.hasPendingZoom()) {
        gesture.zoomed = true;
        twoFingerFrame = window.requestAnimationFrame(evaluateTwoFinger);
      }
    };
    const scheduleTwoFingerEvaluation = () => {
      if (!twoFingerFrame) {
        twoFingerFrame = window.requestAnimationFrame(evaluateTwoFinger);
      }
    };
    const endPadPan = (gesture: PadGesture | null, allowMomentum: boolean): void => {
      const pan = gesture?.pan;
      if (!gesture || !pan) return;
      flushPan(gesture);
      const fling = allowMomentum ? flingVelocity(pan.samples, performance.now()) : { x: 0, y: 0 };
      const velocity = allowMomentum
        ? acceleratedFlingVelocity(fling.x, fling.y)
        : { x: 0, y: 0 };
      const channel = channelRef.current;
      if (pan.open && pan.epoch === channelEpochRef.current &&
        channel?.getState().status === 'ready') {
        channel.sendScrollPixels2D(
          0, 0, 'drag_end', Math.round(velocity.x), Math.round(velocity.y),
        );
      }
      gesture.pan = null;
      resetPanFlush();
      pad.classList.remove('is-panning');
      resetPadVisual();
    };

    const onPadDown = (event: PointerEvent) => {
      if ((event.target as Element | null)?.closest?.('.pad-actions')) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      try {
        pad.setPointerCapture(event.pointerId);
      } catch {}
      if (padPointers.has(event.pointerId)) return;
      const firstPointer = padPointers.size === 0;
      const locked = selectionLockedRef.current;
      padPointers.set(event.pointerId, {
        startX: event.clientX, startY: event.clientY, lastX: event.clientX, lastY: event.clientY,
      });

      if (firstPointer) {
        if (!locked) channelRef.current?.sendScrollStop();
        const gesture = newPadGesture(locked, { x: event.clientX, y: event.clientY });
        padGesture = gesture;
        resetPadSmooth();
        resetPanFlush();
        cancelTwoFingerFrame();
        twoFingerClassifier = createTwoFingerGestureClassifier();
        pad.classList.add('is-active');
        if (!locked) {
          reticle.classList.remove('is-tap');
          clearLongPress();
          longPressTimer = window.setTimeout(() => {
            longPressTimer = 0;
            if (padGesture !== gesture || gesture.invalid || gesture.dragging) return;
            if (gesture.pointers !== 1 || padPointers.size !== 1) return;
            if (gesture.maxMove >= CLICK_MOVE_LIMIT) return;
            gesture.armed = true;
            pad.classList.add('is-arming');
            client.playTick(1);
            haptic();
          }, LONG_PRESS_MS);
        }
        resetPadVisual();
        return;
      }

      if (!padGesture) return;
      const gesture = padGesture;
      disarmLongPress();
      gesture.pointers = Math.max(gesture.pointers, padPointers.size);
      if (gesture.pointers > 2) {
        cancelTwoFingerFrame();
        endPadZoom(gesture);
        endPadPan(gesture, false);
      }
      if (multiFinger(gesture, 3) && !gesture.zoomed) {
        const center = centroid(padPointers, 3);
        if (center) {
          gesture.swipeStart = center;
          gesture.swipeFired = false;
        }
      }
      if (multiFinger(gesture, 2)) {
        cancelTwoFingerFrame();
        twoFingerClassifier = createTwoFingerGestureClassifier();
        const distance = twoPointerDistance(padPointers);
        const center = centroid(padPointers, 2);
        if (distance !== null) {
          gesture.pinchStart = distance;
          gesture.pinchLast = distance;
          gesture.pinchAttempt = false;
        }
        if (center) gesture.panStart = center;
      }
      if (padPointers.size <= 2 && !gesture.continuing) {
        gesture.taps.push({ x: event.clientX, y: event.clientY });
      }
      resetPadSmooth();
      resetPanFlush();
      resetPadVisual();
    };

    const onPadMove = (event: PointerEvent) => {
      const pointer = padPointers.get(event.pointerId);
      const gesture = padGesture;
      if (!pointer || !gesture) return;
      const totalX = event.clientX - pointer.startX;
      const totalY = event.clientY - pointer.startY;
      gesture.maxMove = Math.max(gesture.maxMove, Math.hypot(totalX, totalY));
      pointer.lastX = event.clientX;
      pointer.lastY = event.clientY;

      if (multiFinger(gesture, 3)) {
        const center = centroid(padPointers, 3);
        if (!center || gesture.swipeFired) return;
        const dx = center.x - gesture.swipeStart.x;
        const dy = center.y - gesture.swipeStart.y;
        queuePadVisual(dx, dy);
        const direction = swipeDirectionForDelta(dx, dy);
        if (!direction) return;
        gesture.swipeFired = true;
        gesture.zoomed = true;
        reticle.classList.remove('is-tap');
        void reticle.offsetWidth;
        reticle.classList.add('is-tap');
        client.playTick(1);
        haptic();
        channelRef.current?.sendGesture(direction);
        return;
      }

      if (multiFinger(gesture, 2)) {
        const distance = twoPointerDistance(padPointers);
        const center = centroid(padPointers, 2);
        if (distance === null || center === null) return;
        if (gesture.pan) {
          const pan = gesture.pan;
          const dx = center.x - pan.last.x;
          const dy = center.y - pan.last.y;
          pan.last = center;
          if (dx !== 0 || dy !== 0) {
            pan.offset.x += dx;
            pan.offset.y += dy;
            const now = performance.now();
            pushSample(pan.samples, { t: now, x: pan.offset.x, y: pan.offset.y }, now);
            const speed = pathSpeed(pan.samples, now, (a, b) =>
              Math.hypot(b.x - a.x, b.y - a.y),
            );
            const scaled = scrollPixelsForPanDelta(dx, dy, speed);
            panPendingX += scaled.x;
            panPendingY += scaled.y;
            queuePanFlush(gesture);
          }
          return;
        }
        if (gesture.zooming) {
          setPadZoomVisual(gesture, distance);
          const channel = channelRef.current;
          if (channel && channel.getState().status === 'ready' &&
            gesture.zoomEpoch === channelEpochRef.current) {
            if (distance <= 0) return;
            const delta = zoomDeltaForPinch(gesture.pinchLast, distance);
            if (delta === 0) return;
            if (channel.sendZoom(delta, 'change')) gesture.pinchLast = distance;
            else gesture.zooming = false;
            return;
          }
          gesture.zooming = false;
        }
        if (gesture.pinchStart <= 0) {
          gesture.pinchStart = distance;
          gesture.pinchLast = distance;
          return;
        }
        if (distance <= 0) return;
        if (!gesture.pinchAttempt) {
          scheduleTwoFingerEvaluation();
          return;
        }
        startPadZoom(gesture, distance);
        return;
      }

      if (padPointers.size !== 1 || gesture.pointers !== 1) return;
      queuePadVisual(totalX, totalY);
      smooth.rawX = totalX;
      smooth.rawY = totalY;
      if (!gesture.dragging) {
        if (gesture.maxMove < PAD_DRAG_THRESHOLD) return;
        const elapsed = Math.max((performance.now() - gesture.startedAt) / 1000, 0.016);
        const speed = Math.hypot(totalX, totalY) / elapsed;
        if (gesture.armed && !gesture.continuing) {
          const sent = channelRef.current?.sendDrag('begin') ?? false;
          if (!sent) {
            gesture.invalid = true;
            disarmLongPress();
            return;
          }
          gesture.armed = false;
          gesture.dragging = true;
          pad.classList.remove('is-arming');
          setSelectionLock(true);
          smooth.gain = selectionGainForSpeed(speed);
          startPadMotion(totalX * smooth.gain, totalY * smooth.gain, totalX, totalY);
          return;
        }
        gesture.dragging = true;
        clearLongPress();
        if (gesture.armed) {
          gesture.armed = false;
          pad.classList.remove('is-arming');
        }
        smooth.gain = gesture.continuing
          ? selectionGainForSpeed(speed)
          : pointerGainForSpeed(speed);
        startPadMotion(totalX * smooth.gain, totalY * smooth.gain, totalX, totalY);
        return;
      }
      startPadSmooth();
    };

    const endPadPointer = (event: PointerEvent | undefined, invalid: boolean) => {
      if (event) {
        if (!padPointers.has(event.pointerId)) return;
        if (invalid && padGesture) padGesture.invalid = true;
        padPointers.delete(event.pointerId);
      } else {
        if (!padPointers.size) return;
        if (padGesture) padGesture.invalid = true;
        padPointers.clear();
      }
      const gesture = padGesture;
      if (padPointers.size < 2) cancelTwoFingerFrame();
      if (gesture?.pan && padPointers.size < 2) endPadPan(gesture, true);
      if (gesture?.zooming && padPointers.size < 2) endPadZoom(gesture);
      if (gesture?.swipeFired && padPointers.size < 3) resetPadVisual();
      if (padPointers.size > 0) return;
      if (gesture) {
        endPadPan(gesture, true);
        endPadZoom(gesture);
      }
      padGesture = null;
      cancelTwoFingerFrame();
      clearLongPress();
      pad.classList.remove('is-active', 'is-arming', 'is-panning');
      resetPadVisual();
      flushPadNow();
      resetPadSmooth();

      const duration = gesture ? performance.now() - gesture.startedAt : Infinity;
      const isTap = Boolean(
        gesture && !gesture.invalid && !gesture.dragging && !gesture.continuing &&
          !gesture.armed && !gesture.zooming && !gesture.zoomed && !gesture.pan &&
          !selectionLockedRef.current && gesture.maxMove < CLICK_MOVE_LIMIT &&
          duration < CLICK_MAX_MS && gesture.pointers <= 2,
      );
      if (isTap && gesture) {
        const button: 'left' | 'right' = gesture.pointers >= 2 ? 'right' : 'left';
        for (const point of gesture.taps) spawnRipple(point.x, point.y);
        reticle.classList.remove('is-tap');
        void reticle.offsetWidth;
        reticle.classList.add('is-tap');
        client.playTick(button === 'right' ? -1 : 1);
        haptic();
        channelRef.current?.sendClick(button);
      }
    };

    const releaseActiveOnHide = () => {
      const wasZooming = Boolean(padGesture?.zooming || padGesture?.pinchAttempt);
      const wasPanning = Boolean(padGesture?.pan);
      const wasSwiping = Boolean(padGesture?.swipeFired);
      cancelTwoFingerFrame();
      clearLongPress();
      if (padGesture?.dragging) flushPadNow();
      endPadPan(padGesture, false);
      endPadZoom(padGesture);
      resetPanFlush();
      padPointers.clear();
      padGesture = null;
      resetPadSmooth();
      pad.classList.remove('is-active', 'is-arming', 'is-panning');
      if (wasZooming || wasPanning || wasSwiping || selectionLockedRef.current) {
        resetPadVisual();
      }
      if (selectionLockedRef.current) {
        channelRef.current?.sendDrag('end');
        setSelectionLock(false);
      }
    };

    const offs = [
      listen(pad, 'pointerdown', onPadDown),
      listen(pad, 'pointermove', onPadMove, { passive: true }),
      listen(pad, 'pointerup', (event: PointerEvent) => endPadPointer(event, false)),
      listen(pad, 'pointercancel', (event: PointerEvent) => endPadPointer(event, true)),
      listen(pad, 'lostpointercapture', (event: PointerEvent) => {
        if (padPointers.has(event.pointerId)) endPadPointer(event, true);
      }),
      listen(reticle, 'animationend', () => reticle.classList.remove('is-tap')),
      listen(pad, 'gesturestart', prevent),
      listen(pad, 'gesturechange', prevent),
      listen(pad, 'gestureend', prevent),
      listen(pad, 'contextmenu', prevent),
    ];
    const offLifecycle = bindSurfaceLifecycle({
      getChannel: () => channelRef.current,
      held: () =>
        Boolean(selectionLockedRef.current || padGesture?.dragging || padGesture?.pan ||
          padGesture?.zooming || padGesture?.pinchAttempt),
      release: releaseActiveOnHide,
      pointerEnd: (event) => {
        if (padPointers.has(event.pointerId)) {
          endPadPointer(event, event.type === 'pointercancel');
        }
      },
    });

    return () => {
      clearLongPress();
      cancelTwoFingerFrame();
      endPadPan(padGesture, false);
      endPadZoom(padGesture);
      if (selectionLockedRef.current) releaseActiveOnHide();
      if (padPointers.size > 0 || padGesture) {
        padPointers.clear();
        padGesture = null;
        pad.classList.remove('is-active', 'is-arming', 'is-panning');
        resetPadVisual();
      }
      reticle.classList.remove('is-tap');
      offLifecycle();
      stopPadSmooth();
      resetPanFlush();
      for (const off of offs) off();
      cancelPadVisual();
    };
  }, [active, client, channelEpochRef, channelRef, selectionLockedRef, setSelectionLock]);

  const selectionActions: Array<[SelectionAction, string, boolean]> = [
    ['copy', t.control.copyAria, false],
    ['cancel', t.control.cancelSelectionAria, !selectionLocked],
    ['paste', t.control.pasteAria, selectionLocked],
  ];

  return (
    <div className="pad-column">
      <section className="pad" id="pad" ref={padRef} role="group" aria-label={t.control.padAria}>
        <div className="pad-grid" id="padGrid" aria-hidden="true" />
        <div className="pad-reticle" id="padReticle" ref={padReticleRef} aria-hidden="true">
          <span className="pad-ring" />
          <span className="pad-dot" />
        </div>
        <div className="pad-actions" role="group" aria-label={t.control.selectionGroupAria}
          onPointerDown={(event) => event.stopPropagation()}>
          {selectionActions.map(([action, label, disabled]) => (
            <button key={action} className="pad-action" type="button" data-selection={action}
              disabled={disabled} aria-label={label} title={label}
              onClick={() => triggerSelection(action)}>
              <ActionIcon action={action} />
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
