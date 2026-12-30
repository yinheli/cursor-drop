import { memo, useEffect, useRef, useState } from 'react';

import type { InputChannel, InputChannelState, SelectionAction } from '../core/client';
import {
  acceleratedFlingVelocity,
  acceleratedScrollVelocity,
  clamp,
  createTwoFingerGestureClassifier,
  decayVelocity,
  flingVelocity,
  oneEuroAlpha,
  panPhaseForEpoch,
  pointerGainForSpeed,
  POINTER_DERIVATIVE_CUTOFF_HZ,
  POINTER_MIN_CUTOFF_HZ,
  POINTER_SPEED_BETA,
  scrollFollowAlpha,
  selectionGainForSpeed,
  SMOOTH_STOP_EPSILON,
  smoothMotionPending,
  scrollPixelsForPanDelta,
  scrollPixelsForWheelDelta,
  swipeDirectionForDelta,
  WHEEL_FLING_MIN_VELOCITY,
  WHEEL_MAX_VELOCITY,
  WHEEL_REBASE_PX,
  WHEEL_STEP_PX,
  WHEEL_STOP_VELOCITY,
  zoomDeltaForPinch,
} from '../core/controlInput';

import { useApp } from './context';

const WHEEL_TICKS = Array.from({ length: 161 }, (_, index) => index - 80);
const CLICK_MOVE_LIMIT = 8;
const CLICK_MAX_MS = 340;
const PAD_DRAG_THRESHOLD = 5;
const LONG_PRESS_MS = 420;
const MOVE_SEND_INTERVAL_MS = 4;
const HAPTIC_INTERVAL_MS = 36;
const KEEPALIVE_INTERVAL_MS = 25_000;
const MAX_MOTION_SAMPLES = 64;

function tickClass(index: number): string {
  if (index % 4 === 0) return 'wheel-tick is-major';
  if (index % 2 === 0) return 'wheel-tick is-medium';
  return 'wheel-tick';
}

const WheelTickMarks = memo(function WheelTickMarks() {
  return (
    <>
      {WHEEL_TICKS.map((index) => (
        <span
          key={index}
          className={tickClass(index)}
          style={{ top: index * WHEEL_STEP_PX + 'px' }}
        />
      ))}
    </>
  );
});

let lastHapticAt = 0;

function haptic(): void {
  try {
    const now = performance.now();
    if (now - lastHapticAt < HAPTIC_INTERVAL_MS) return;
    lastHapticAt = now;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(5);
    }
  } catch {}
}

interface PadPointer {
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
}

interface PadGesture {
  startedAt: number;
  maxMove: number;
  pointers: number;
  invalid: boolean;
  dragging: boolean;
  armed: boolean;
  continuing: boolean;
  zooming: boolean;
  zoomed: boolean;
  pinchAttempt: boolean;
  pinchStartDistance: number;
  pinchLastDistance: number;
  zoomEpoch: number;
  panning: boolean;
  panStartX: number;
  panStartY: number;
  panLastX: number;
  panLastY: number;
  panOffsetX: number;
  panOffsetY: number;
  panSamples: Array<{ t: number; x: number; y: number }>;
  panPhaseOpen: boolean;
  panEpoch: number;
  swipeStartX: number;
  swipeStartY: number;
  swipeFired: boolean;
  tapPoints: Array<{ x: number; y: number }>;
}

function twoPointerDistance(pointers: Map<number, PadPointer>): number | null {
  if (pointers.size !== 2) return null;
  let first: PadPointer | null = null;
  for (const pointer of pointers.values()) {
    if (!first) {
      first = pointer;
      continue;
    }
    return Math.hypot(pointer.lastX - first.lastX, pointer.lastY - first.lastY);
  }
  return null;
}

function twoPointerCentroid(pointers: Map<number, PadPointer>): { x: number; y: number } | null {
  if (pointers.size !== 2) return null;
  let x = 0;
  let y = 0;
  for (const pointer of pointers.values()) {
    x += pointer.lastX;
    y += pointer.lastY;
  }
  return { x: x / 2, y: y / 2 };
}

function threePointerCentroid(pointers: Map<number, PadPointer>): { x: number; y: number } | null {
  if (pointers.size !== 3) return null;
  let x = 0;
  let y = 0;
  for (const pointer of pointers.values()) {
    x += pointer.lastX;
    y += pointer.lastY;
  }
  return { x: x / 3, y: y / 3 };
}

function vectorPathSpeed(
  samples: Array<{ t: number; x: number; y: number }>,
  now: number,
): number {
  if (samples.length < 2) return 0;
  const newest = samples[samples.length - 1];
  const oldest = samples[0];
  const span = newest.t - oldest.t;
  if (span <= 0 || now - newest.t > 120) return 0;
  let path = 0;
  for (let index = 1; index < samples.length; index++) {
    const previous = samples[index - 1];
    const current = samples[index];
    path += Math.hypot(current.x - previous.x, current.y - previous.y);
  }
  return path / (span / 1000);
}

function wheelSampleSpeed(
  samples: Array<{ t: number; offset: number }>,
  now: number,
): number {
  if (samples.length < 2) return 0;
  const newest = samples[samples.length - 1];
  const oldest = samples[0];
  const span = newest.t - oldest.t;
  if (span <= 0 || now - newest.t > 120) return 0;
  let path = 0;
  for (let index = 1; index < samples.length; index++) {
    path += Math.abs(samples[index].offset - samples[index - 1].offset);
  }
  return path / (span / 1000);
}

export function ControlPanel({ active }: { active: boolean }) {
  const { client, state, t, reportControlError } = useApp();
  const wheelRef = useRef<HTMLElement>(null);
  const wheelLaneRef = useRef<HTMLDivElement>(null);
  const wheelTicksRef = useRef<HTMLDivElement>(null);
  const wheelAnchorRef = useRef<HTMLSpanElement>(null);
  const padRef = useRef<HTMLElement>(null);
  const padReticleRef = useRef<HTMLDivElement>(null);
  const channelRef = useRef<InputChannel | null>(null);
  const reportRef = useRef(reportControlError);
  reportRef.current = reportControlError;
  const platformRef = useRef(state.platform);
  platformRef.current = state.platform;
  const [selectionLocked, setSelectionLocked] = useState(false);
  const selectionLockedRef = useRef(false);
  const channelEpochRef = useRef(0);

  function setSelectionLock(next: boolean): void {
    if (selectionLockedRef.current === next) return;
    selectionLockedRef.current = next;
    setSelectionLocked(next);
    padRef.current?.classList.toggle('is-selecting', next);
  }

  function triggerSelection(action: SelectionAction): void {
    if (action === 'paste' && selectionLockedRef.current) return;
    const channel = channelRef.current;
    if (!channel) return;
    channel.sendScrollStop();
    if (!channel.sendSelection(action)) return;
    if (selectionLockedRef.current) setSelectionLock(false);
    client.playTick(action === 'cancel' ? -1 : 1);
    haptic();
  }

  useEffect(() => {
    if (!active || state.phase !== 'authorized') return;
    const channel = client.openInputChannel();
    channelRef.current = channel;
    let lastCode = '';
    let lastDetail = '';
    let hadError = false;
    let channelReady = false;
    const unsubscribe = channel.subscribe((next: InputChannelState) => {
      if (next.status === 'ready') {
        if (!channelReady) channelEpochRef.current += 1;
        channelReady = true;
      } else {
        channelReady = false;
      }
      if (selectionLockedRef.current && next.status !== 'ready') {
        setSelectionLock(false);
      }
      const code = next.errorCode;
      const detail = next.errorDetail ?? '';
      if (code) {
        hadError = true;
        if (code !== lastCode || detail !== lastDetail) {
          lastCode = code;
          lastDetail = detail;
          reportRef.current(code, detail || null);
        }
      } else if (hadError) {
        hadError = false;
        lastCode = '';
        lastDetail = '';
        reportRef.current(null);
      }
    });
    channel.start();
    return () => {
      if (selectionLockedRef.current) {
        channel.sendDrag('end');
        setSelectionLock(false);
      }
      unsubscribe();
      channel.close();
      if (channelRef.current === channel) channelRef.current = null;
      if (hadError) reportRef.current(null);
    };
  }, [active, state.phase, client]);

  useEffect(() => {
    if (!active) return;
    const wheel = wheelRef.current;
    const lane = wheelLaneRef.current;
    const ticks = wheelTicksRef.current;
    const anchor = wheelAnchorRef.current;
    const pad = padRef.current;
    const reticle = padReticleRef.current;
    if (!wheel || !lane || !ticks || !anchor || !pad || !reticle) return;

    const preventGesture = (event: Event) => event.preventDefault();
    const preventMenu = (event: Event) => event.preventDefault();
    const isMac = () => platformRef.current === 'macos';

    
    let wheelOffset = 0;
    let lastScrollOffset = 0;
    let lastScrollDetent = 0;
    let lastSoundDetent = 0;
    let wheelSmoothOffset = 0;
    let wheelSmoothRaf = 0;
    let wheelSmoothLastTime = 0;
    let wheelFlushRaf = 0;
    let lastWheelSend = 0;
    let momentumRaf = 0;
    let wheelVelocity = 0;
    let lastMomentumTime = 0;
    let dragPhaseOpen = false;
    let wheelDrag: {
      id: number;
      startY: number;
      startOffset: number;
      samples: Array<{ t: number; offset: number }>;
    } | null = null;

    const renderWheel = () => {
      ticks.style.transform = 'translate3d(0, ' + wheelOffset + 'px, 0)';
    };

    const pulseAnchor = () => {
      anchor.classList.remove('is-pulse');
      void anchor.offsetWidth;
      anchor.classList.add('is-pulse');
    };

    let lastPulseAt = 0;
    const wheelFeedback = (direction: number) => {
      const now = performance.now();
      if (now - lastPulseAt >= 45) {
        lastPulseAt = now;
        pulseAnchor();
      }
      client.playWheelTick(direction >= 0 ? 1 : -1);
      haptic();
    };

    const rebaseWheel = () => {
      if (wheelDrag) return;
      if (Math.abs(wheelOffset) < WHEEL_REBASE_PX * 15) return;
      const shift = Math.trunc(wheelOffset / WHEEL_REBASE_PX) * WHEEL_REBASE_PX;
      wheelOffset -= shift;
      lastScrollOffset -= shift;
      const detentShift = shift / WHEEL_STEP_PX;
      lastScrollDetent -= detentShift;
      lastSoundDetent -= detentShift;
      renderWheel();
    };

    const finishDragPhase = (momentumVelocity = 0): boolean => {
      if (!isMac()) {
        dragPhaseOpen = false;
        return true;
      }
      const momentum = Math.round(momentumVelocity);
      if (!dragPhaseOpen && momentum === 0) return true;
      const sent =
        channelRef.current?.sendScrollPixels(0, 'drag_end', momentum) ?? false;
      dragPhaseOpen = false;
      return sent;
    };

    const updateWheelFeedback = () => {
      const soundDetent = Math.round(wheelOffset / WHEEL_STEP_PX);
      if (soundDetent !== lastSoundDetent) {
        const direction = soundDetent > lastSoundDetent ? 1 : -1;
        lastSoundDetent = soundDetent;
        wheelFeedback(direction);
      }
      rebaseWheel();
    };

    const flushWheelScroll = (mode: 'idle' | 'drag' | 'momentum', offset = wheelOffset) => {
      if (wheelFlushRaf) {
        window.cancelAnimationFrame(wheelFlushRaf);
        wheelFlushRaf = 0;
      }
      const deltaOffset = offset - lastScrollOffset;
      if (deltaOffset !== 0) {
        if (isMac()) {
          if (mode !== 'momentum') {
            const speed = wheelDrag
              ? wheelSampleSpeed(wheelDrag.samples, performance.now())
              : 0;
            const pixels = scrollPixelsForWheelDelta(deltaOffset, speed);
            if (pixels !== 0) {
              if (mode === 'drag') {
                const sent =
                  channelRef.current?.sendScrollPixels(
                    pixels,
                    dragPhaseOpen ? 'drag_change' : 'drag_begin',
                  ) ?? false;
                if (sent) dragPhaseOpen = true;
              } else {
                channelRef.current?.sendScrollPixels(pixels);
              }
            }
          }
        } else {
          const detent = Math.round(offset / WHEEL_STEP_PX);
          const steps = lastScrollDetent - detent;
          if (steps !== 0) {
            lastScrollDetent = detent;
            channelRef.current?.sendScroll(steps);
          }
        }
        lastScrollOffset = offset;
      }
      updateWheelFeedback();
    };

    const stopWheelSmooth = () => {
      if (wheelSmoothRaf) {
        window.cancelAnimationFrame(wheelSmoothRaf);
        wheelSmoothRaf = 0;
      }
    };

    const stepWheelSmooth = (now: number) => {
      wheelSmoothRaf = 0;
      if (!wheelDrag || !isMac()) return;
      const dt = clamp((now - wheelSmoothLastTime) / 1000, 0.001, 0.05);
      wheelSmoothLastTime = now;
      const speed = wheelSampleSpeed(wheelDrag.samples, now);
      const alpha = scrollFollowAlpha(dt, speed);
      wheelSmoothOffset += (wheelOffset - wheelSmoothOffset) * alpha;
      if (Math.abs(wheelOffset - wheelSmoothOffset) < SMOOTH_STOP_EPSILON) {
        wheelSmoothOffset = wheelOffset;
      }
      flushWheelScroll('drag', wheelSmoothOffset);
      if (smoothMotionPending(wheelSmoothOffset, 0, wheelOffset, 0)) {
        wheelSmoothRaf = window.requestAnimationFrame(stepWheelSmooth);
      }
    };

    const startWheelSmooth = () => {
      if (wheelSmoothRaf || !wheelDrag || !isMac()) return;
      wheelSmoothLastTime = performance.now();
      wheelSmoothRaf = window.requestAnimationFrame(stepWheelSmooth);
    };

    const queueWheelFlush = () => {
      const now = performance.now();
      if (now - lastWheelSend >= MOVE_SEND_INTERVAL_MS) {
        flushWheelScroll('drag');
        lastWheelSend = now;
        return;
      }
      if (wheelFlushRaf) return;
      wheelFlushRaf = window.requestAnimationFrame(() => {
        wheelFlushRaf = 0;
        flushWheelScroll('drag');
        lastWheelSend = performance.now();
      });
    };

    const resetWheelAnchors = () => {
      lastScrollOffset = wheelOffset;
      lastScrollDetent = Math.round(wheelOffset / WHEEL_STEP_PX);
      lastSoundDetent = lastScrollDetent;
      wheelSmoothOffset = wheelOffset;
      wheelSmoothLastTime = performance.now();
    };

    const stopMomentum = () => {
      if (momentumRaf) {
        window.cancelAnimationFrame(momentumRaf);
        momentumRaf = 0;
      }
      wheelVelocity = 0;
    };

    const momentumFrame = (now: number) => {
      momentumRaf = 0;
      const dt = Math.min(0.05, Math.max(0, (now - lastMomentumTime) / 1000));
      lastMomentumTime = now;
      if (dt > 0) {
        wheelOffset += wheelVelocity * dt;
        renderWheel();
        if (isMac()) {
          updateWheelFeedback();
        } else {
          flushWheelScroll('momentum');
        }
        wheelVelocity = decayVelocity(wheelVelocity, dt);
      }
      if (Math.abs(wheelVelocity) > WHEEL_STOP_VELOCITY) {
        momentumRaf = window.requestAnimationFrame(momentumFrame);
      } else {
        wheelVelocity = 0;
      }
    };

    const startMomentum = (velocity: number) => {
      stopMomentum();
      if (!Number.isFinite(velocity)) return;
      const clamped = clamp(velocity, -WHEEL_MAX_VELOCITY, WHEEL_MAX_VELOCITY);
      if (Math.abs(clamped) < WHEEL_FLING_MIN_VELOCITY) return;
      wheelVelocity = clamped;
      lastMomentumTime = performance.now();
      momentumRaf = window.requestAnimationFrame(momentumFrame);
    };

    const onWheelDown = (event: PointerEvent) => {
      if (selectionLockedRef.current) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      channelRef.current?.sendScrollStop();
      stopMomentum();
      stopWheelSmooth();
      finishDragPhase();
      if (wheelFlushRaf) {
        window.cancelAnimationFrame(wheelFlushRaf);
        wheelFlushRaf = 0;
      }
      resetWheelAnchors();
      lastWheelSend = 0;
      try {
        lane.setPointerCapture(event.pointerId);
      } catch {}
      const now = performance.now();
      wheelDrag = {
        id: event.pointerId,
        startY: event.clientY,
        startOffset: wheelOffset,
        samples: [{ t: now, offset: wheelOffset }],
      };
      wheel.classList.add('is-active', 'is-dragging');
      anchor.classList.remove('is-pulse');
    };

    const onWheelMove = (event: PointerEvent) => {
      if (!wheelDrag || event.pointerId !== wheelDrag.id) return;
      wheelOffset = wheelDrag.startOffset + (event.clientY - wheelDrag.startY);
      renderWheel();
      const now = performance.now();
      const samples = wheelDrag.samples;
      samples.push({ t: now, offset: wheelOffset });
      while (
        samples.length > 2 &&
        (samples.length > MAX_MOTION_SAMPLES || now - samples[0].t > 120)
      ) {
        samples.shift();
      }
      if (isMac()) startWheelSmooth();
      else queueWheelFlush();
    };

    const endWheelDrag = (event: PointerEvent | undefined, allowMomentum: boolean) => {
      if (!wheelDrag || (event && event.pointerId !== wheelDrag.id)) return;
      const drag = wheelDrag;
      wheelDrag = null;
      wheel.classList.remove('is-active', 'is-dragging');
      if (isMac()) {
        stopWheelSmooth();
        wheelSmoothOffset = wheelOffset;
        flushWheelScroll('drag', wheelSmoothOffset);
      } else {
        flushWheelScroll('drag');
      }
      let velocity = 0;
      if (allowMomentum && drag.samples.length >= 2) {
        const now = performance.now();
        const newest = drag.samples[drag.samples.length - 1];
        const oldest = drag.samples[0];
        const span = newest.t - oldest.t;
        if (now - newest.t < 90 && span > 12) {
          velocity = (newest.offset - oldest.offset) / (span / 1000);
        }
      }
      velocity = acceleratedScrollVelocity(velocity);
      if (isMac()) {
        const clamped = clamp(velocity, -WHEEL_MAX_VELOCITY, WHEEL_MAX_VELOCITY);
        const momentumVelocity =
          allowMomentum && Math.abs(clamped) >= WHEEL_FLING_MIN_VELOCITY ? clamped : 0;
        const sentEnd = finishDragPhase(momentumVelocity);
        if (momentumVelocity !== 0 && sentEnd) {
          startMomentum(momentumVelocity);
        }
      } else {
        finishDragPhase(0);
        if (allowMomentum) startMomentum(velocity);
      }
    };

    const onWheelUp = (event: PointerEvent) => endWheelDrag(event, true);
    const onWheelCancel = (event: PointerEvent) => endWheelDrag(event, false);
    const onWheelLost = () => endWheelDrag(undefined, false);

    const arrows = Array.from(wheel.querySelectorAll<HTMLButtonElement>('[data-wheel-step]'));
    const onArrowClick = (event: Event) => {
      if (selectionLockedRef.current) return;
      const button = event.currentTarget as HTMLButtonElement;
      const isUp = button.dataset.wheelStep === 'up';
      const direction = isUp ? -1 : 1;
      channelRef.current?.sendScrollStop();
      stopMomentum();
      stopWheelSmooth();
      finishDragPhase(0);
      if (wheelFlushRaf) {
        window.cancelAnimationFrame(wheelFlushRaf);
        wheelFlushRaf = 0;
      }
      wheelOffset += isUp ? WHEEL_STEP_PX : -WHEEL_STEP_PX;
      renderWheel();
      resetWheelAnchors();
      channelRef.current?.sendScroll(direction);
      wheelFeedback(direction);
      rebaseWheel();
    };

    lane.addEventListener('pointerdown', onWheelDown);
    lane.addEventListener('pointermove', onWheelMove, { passive: true });
    lane.addEventListener('pointerup', onWheelUp);
    lane.addEventListener('pointercancel', onWheelCancel);
    lane.addEventListener('lostpointercapture', onWheelLost);
    for (const arrow of arrows) arrow.addEventListener('click', onArrowClick);

    
    const padPointers = new Map<number, PadPointer>();
    let padGesture: PadGesture | null = null;
    let padRawX = 0;
    let padRawY = 0;
    let padPrevRawX = 0;
    let padPrevRawY = 0;
    let padFilteredX = 0;
    let padFilteredY = 0;
    let padFilteredVelX = 0;
    let padFilteredVelY = 0;
    let padSmoothTargetX = 0;
    let padSmoothTargetY = 0;
    let padSentX = 0;
    let padSentY = 0;
    let padGain = 2;
    let padSmoothRaf = 0;
    let padSmoothLastTime = 0;
    let panPendingX = 0;
    let panPendingY = 0;
    let panFrame = 0;
    let twoFingerFrame = 0;
    let twoFingerClassifier = createTwoFingerGestureClassifier();
    let longPressTimer = 0;
    let keepaliveTimer = 0;
    let keepaliveId = 0;

    const cancelTwoFingerFrame = () => {
      if (twoFingerFrame) {
        window.cancelAnimationFrame(twoFingerFrame);
        twoFingerFrame = 0;
      }
    };

    const clearLongPress = () => {
      if (longPressTimer) {
        window.clearTimeout(longPressTimer);
        longPressTimer = 0;
      }
    };

    const disarmLongPress = () => {
      clearLongPress();
      pad.classList.remove('is-arming');
      if (padGesture) padGesture.armed = false;
    };

    const setPadVisual = (dx: number, dy: number, zoomScale = 1) => {
      const rx = clamp(dx * 0.14, -18, 18);
      const ry = clamp(dy * 0.14, -18, 18);
      const gridScale = clamp(zoomScale, 0.82, 1.28);
      const reticleScale = 1 + (gridScale - 1) * 0.6;
      pad.style.setProperty('--ret-x', rx.toFixed(2) + 'px');
      pad.style.setProperty('--ret-y', ry.toFixed(2) + 'px');
      pad.style.setProperty('--grid-x', (-rx * 0.42).toFixed(2) + 'px');
      pad.style.setProperty('--grid-y', (-ry * 0.42).toFixed(2) + 'px');
      pad.style.setProperty('--grid-scale', gridScale.toFixed(3));
      pad.style.setProperty('--ret-scale', reticleScale.toFixed(3));
    };

    let padVisualRaf = 0;
    let padVisualX = 0;
    let padVisualY = 0;
    let padVisualZoom = 1;

    const cancelPadVisual = () => {
      if (padVisualRaf) {
        window.cancelAnimationFrame(padVisualRaf);
        padVisualRaf = 0;
      }
    };

    const queuePadVisual = (dx: number, dy: number, zoomScale = 1) => {
      padVisualX = dx;
      padVisualY = dy;
      padVisualZoom = zoomScale;
      if (padVisualRaf) return;
      padVisualRaf = window.requestAnimationFrame(() => {
        padVisualRaf = 0;
        setPadVisual(padVisualX, padVisualY, padVisualZoom);
      });
    };

    const resetPadVisual = () => {
      cancelPadVisual();
      padVisualX = 0;
      padVisualY = 0;
      padVisualZoom = 1;
      setPadVisual(0, 0);
    };

    const setPadZoomVisual = (gesture: PadGesture, distance: number) => {
      if (gesture.pinchStartDistance <= 0 || distance <= 0) return;
      const ratio = Math.pow(distance / gesture.pinchStartDistance, 0.65);
      queuePadVisual(0, 0, ratio);
    };

    const setPadPanVisual = (gesture: PadGesture) => {
      cancelPadVisual();
      const gridX = clamp(gesture.panOffsetX * 0.28, -26, 26);
      const gridY = clamp(gesture.panOffsetY * 0.28, -26, 26);
      pad.style.setProperty('--ret-x', '0px');
      pad.style.setProperty('--ret-y', '0px');
      pad.style.setProperty('--grid-x', gridX.toFixed(2) + 'px');
      pad.style.setProperty('--grid-y', gridY.toFixed(2) + 'px');
      pad.style.setProperty('--grid-scale', '1');
      pad.style.setProperty('--ret-scale', '1');
    };

    const stopPadSmooth = () => {
      if (padSmoothRaf) {
        window.cancelAnimationFrame(padSmoothRaf);
        padSmoothRaf = 0;
      }
    };

    const resetPadSmooth = () => {
      stopPadSmooth();
      padRawX = 0;
      padRawY = 0;
      padPrevRawX = 0;
      padPrevRawY = 0;
      padFilteredX = 0;
      padFilteredY = 0;
      padFilteredVelX = 0;
      padFilteredVelY = 0;
      padSmoothTargetX = 0;
      padSmoothTargetY = 0;
      padSentX = 0;
      padSentY = 0;
      padGain = 2;
      padSmoothLastTime = 0;
    };

    const padSelectionMode = () =>
      Boolean(padGesture?.continuing || selectionLockedRef.current);

    const flushPadNow = () => {
      stopPadSmooth();
      const residualX = padRawX - padFilteredX;
      const residualY = padRawY - padFilteredY;
      if (residualX !== 0 || residualY !== 0) {
        padSmoothTargetX += residualX * padGain;
        padSmoothTargetY += residualY * padGain;
        padFilteredX = padRawX;
        padFilteredY = padRawY;
      }
      const dx = padSmoothTargetX - padSentX;
      const dy = padSmoothTargetY - padSentY;
      if (dx !== 0 || dy !== 0) {
        padSentX = padSmoothTargetX;
        padSentY = padSmoothTargetY;
        channelRef.current?.sendMove(dx, dy);
      }
    };

    const stepPadSmooth = (now: number) => {
      padSmoothRaf = 0;
      if (!padGesture || !padGesture.dragging || padPointers.size !== 1) return;
      const dt = clamp((now - padSmoothLastTime) / 1000, 0.001, 0.05);
      padSmoothLastTime = now;
      const rawVX = (padRawX - padPrevRawX) / dt;
      const rawVY = (padRawY - padPrevRawY) / dt;
      padPrevRawX = padRawX;
      padPrevRawY = padRawY;
      const velocityAlpha = oneEuroAlpha(dt, POINTER_DERIVATIVE_CUTOFF_HZ);
      padFilteredVelX += (rawVX - padFilteredVelX) * velocityAlpha;
      padFilteredVelY += (rawVY - padFilteredVelY) * velocityAlpha;
      const speed = Math.hypot(padFilteredVelX, padFilteredVelY);
      const cutoff = POINTER_MIN_CUTOFF_HZ + POINTER_SPEED_BETA * speed;
      const alpha = oneEuroAlpha(dt, cutoff);
      let nextX = padFilteredX + (padRawX - padFilteredX) * alpha;
      let nextY = padFilteredY + (padRawY - padFilteredY) * alpha;
      if (Math.abs(padRawX - nextX) < SMOOTH_STOP_EPSILON) nextX = padRawX;
      if (Math.abs(padRawY - nextY) < SMOOTH_STOP_EPSILON) nextY = padRawY;
      const deltaX = nextX - padFilteredX;
      const deltaY = nextY - padFilteredY;
      padFilteredX = nextX;
      padFilteredY = nextY;
      padGain = padSelectionMode()
        ? selectionGainForSpeed(speed)
        : pointerGainForSpeed(speed);
      padSmoothTargetX += deltaX * padGain;
      padSmoothTargetY += deltaY * padGain;
      const dx = padSmoothTargetX - padSentX;
      const dy = padSmoothTargetY - padSentY;
      padSentX = padSmoothTargetX;
      padSentY = padSmoothTargetY;
      if (dx !== 0 || dy !== 0) channelRef.current?.sendMove(dx, dy);
      if (smoothMotionPending(padFilteredX, padFilteredY, padRawX, padRawY)) {
        padSmoothRaf = window.requestAnimationFrame(stepPadSmooth);
      }
    };

    const startPadSmooth = () => {
      if (padSmoothRaf) return;
      padPrevRawX = padRawX;
      padPrevRawY = padRawY;
      padFilteredVelX = 0;
      padFilteredVelY = 0;
      padSmoothLastTime = performance.now();
      padSmoothRaf = window.requestAnimationFrame(stepPadSmooth);
    };

    const startPadMotion = (dx: number, dy: number, rawX: number, rawY: number) => {
      padRawX = rawX;
      padRawY = rawY;
      padPrevRawX = rawX;
      padPrevRawY = rawY;
      padFilteredX = rawX;
      padFilteredY = rawY;
      padFilteredVelX = 0;
      padFilteredVelY = 0;
      padSmoothTargetX = dx;
      padSmoothTargetY = dy;
      padSentX = dx;
      padSentY = dy;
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
      const base =
        gesture.pinchLastDistance > 0
          ? gesture.pinchLastDistance
          : gesture.pinchStartDistance;
      const delta = zoomDeltaForPinch(base, distance);
      if (delta === 0) return;
      if (channel.sendZoom(delta, 'begin')) {
        gesture.zooming = true;
        gesture.pinchLastDistance = distance;
        gesture.zoomEpoch = channelEpochRef.current;
        clearLongPress();
        pad.classList.remove('is-arming');
        haptic();
      }
    };

    const sendPanScroll = (gesture: PadGesture, dx: number, dy: number): void => {
      if (dx === 0 && dy === 0) return;
      const channel = channelRef.current;
      if (!channel || channel.getState().status !== 'ready') {
        gesture.panPhaseOpen = false;
        return;
      }
      const epoch = channelEpochRef.current;
      const phase = panPhaseForEpoch(gesture.panPhaseOpen, gesture.panEpoch, epoch);
      if (channel.sendScrollPixels2D(dx, dy, phase)) {
        gesture.panPhaseOpen = true;
        gesture.panEpoch = epoch;
      }
    };

    const stopPanFlush = () => {
      if (panFrame) {
        window.cancelAnimationFrame(panFrame);
        panFrame = 0;
      }
    };

    const resetPanFlush = () => {
      stopPanFlush();
      panPendingX = 0;
      panPendingY = 0;
    };

    const flushPan = (gesture: PadGesture | null) => {
      stopPanFlush();
      if (!gesture || !gesture.panning) {
        panPendingX = 0;
        panPendingY = 0;
        return;
      }
      const dx = panPendingX;
      const dy = panPendingY;
      panPendingX = 0;
      panPendingY = 0;
      if (dx === 0 && dy === 0) return;
      setPadPanVisual(gesture);
      sendPanScroll(gesture, dx, dy);
    };

    const queuePanFlush = (gesture: PadGesture) => {
      if (!gesture.panning || panFrame) return;
      panFrame = window.requestAnimationFrame(() => {
        panFrame = 0;
        if (padGesture && padGesture.panning) flushPan(padGesture);
      });
    };

    const startPadPan = (gesture: PadGesture, centroid: { x: number; y: number }): void => {
      const now = performance.now();
      gesture.panning = true;
      gesture.zoomed = true;
      gesture.panLastX = centroid.x;
      gesture.panLastY = centroid.y;
      gesture.panOffsetX = centroid.x - gesture.panStartX;
      gesture.panOffsetY = centroid.y - gesture.panStartY;
      gesture.panSamples = [
        { t: now, x: 0, y: 0 },
        { t: now, x: gesture.panOffsetX, y: gesture.panOffsetY },
      ];
      const scaled = scrollPixelsForPanDelta(
        gesture.panOffsetX,
        gesture.panOffsetY,
        vectorPathSpeed(gesture.panSamples, now),
      );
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
      if (!gesture || padPointers.size !== 2 || gesture.pointers !== 2) return;
      if (gesture.continuing || selectionLockedRef.current || gesture.dragging) return;
      if (gesture.panning || gesture.zooming || gesture.pinchAttempt) return;
      const distance = twoPointerDistance(padPointers);
      const centroid = twoPointerCentroid(padPointers);
      if (distance === null || centroid === null || distance <= 0) return;
      if (gesture.pinchStartDistance <= 0) {
        gesture.pinchStartDistance = distance;
        gesture.pinchLastDistance = distance;
        return;
      }
      const pinchDelta = Math.abs(distance - gesture.pinchStartDistance);
      const panDelta = Math.hypot(
        centroid.x - gesture.panStartX,
        centroid.y - gesture.panStartY,
      );
      const mode = twoFingerClassifier.update(pinchDelta, panDelta);
      if (mode === 'pan') {
        startPadPan(gesture, centroid);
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
      if (twoFingerFrame) return;
      twoFingerFrame = window.requestAnimationFrame(evaluateTwoFinger);
    };

    const endPadPan = (gesture: PadGesture | null, allowMomentum: boolean): void => {
      if (!gesture || !gesture.panning) return;
      flushPan(gesture);
      const fling = allowMomentum
        ? flingVelocity(gesture.panSamples, performance.now())
        : { x: 0, y: 0 };
      const velocity = allowMomentum
        ? acceleratedFlingVelocity(fling.x, fling.y)
        : { x: 0, y: 0 };
      const channel = channelRef.current;
      if (
        gesture.panPhaseOpen &&
        gesture.panEpoch === channelEpochRef.current &&
        channel &&
        channel.getState().status === 'ready'
      ) {
        channel.sendScrollPixels2D(
          0,
          0,
          'drag_end',
          Math.round(velocity.x),
          Math.round(velocity.y),
        );
      }
      gesture.panPhaseOpen = false;
      gesture.panning = false;
      resetPanFlush();
      pad.classList.remove('is-panning');
      resetPadVisual();
    };

    const onPadDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest?.('.pad-actions')) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      try {
        pad.setPointerCapture(event.pointerId);
      } catch {}
      if (padPointers.has(event.pointerId)) return;
      const firstPointer = padPointers.size === 0;
      const locked = selectionLockedRef.current;
      padPointers.set(event.pointerId, {
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
      });
      if (firstPointer) {
        if (!locked) channelRef.current?.sendScrollStop();
        const gesture: PadGesture = {
          startedAt: performance.now(),
          maxMove: 0,
          pointers: 1,
          invalid: false,
          dragging: false,
          armed: false,
          continuing: locked,
          zooming: false,
          zoomed: false,
          pinchAttempt: false,
          pinchStartDistance: 0,
          pinchLastDistance: 0,
          zoomEpoch: -1,
          panning: false,
          panStartX: 0,
          panStartY: 0,
          panLastX: 0,
          panLastY: 0,
          panOffsetX: 0,
          panOffsetY: 0,
          panSamples: [],
          panPhaseOpen: false,
          panEpoch: -1,
          swipeStartX: 0,
          swipeStartY: 0,
          swipeFired: false,
          tapPoints: locked ? [] : [{ x: event.clientX, y: event.clientY }],
        };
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
      } else if (padGesture) {
        disarmLongPress();
        padGesture.pointers = Math.max(padGesture.pointers, padPointers.size);
        if (padGesture.pointers > 2) {
          cancelTwoFingerFrame();
          endPadZoom(padGesture);
          endPadPan(padGesture, false);
        }
        if (
          padPointers.size === 3 &&
          padGesture.pointers === 3 &&
          !padGesture.zoomed &&
          !padGesture.continuing &&
          !selectionLockedRef.current &&
          !padGesture.dragging
        ) {
          const centroid = threePointerCentroid(padPointers);
          if (centroid) {
            padGesture.swipeStartX = centroid.x;
            padGesture.swipeStartY = centroid.y;
            padGesture.swipeFired = false;
          }
        }
        if (
          padPointers.size === 2 &&
          padGesture.pointers === 2 &&
          !padGesture.continuing &&
          !selectionLockedRef.current &&
          !padGesture.dragging
        ) {
          cancelTwoFingerFrame();
          twoFingerClassifier = createTwoFingerGestureClassifier();
          const distance = twoPointerDistance(padPointers);
          if (distance !== null) {
            padGesture.pinchStartDistance = distance;
            padGesture.pinchLastDistance = distance;
            padGesture.pinchAttempt = false;
          }
          const centroid = twoPointerCentroid(padPointers);
          if (centroid) {
            const now = performance.now();
            padGesture.panStartX = centroid.x;
            padGesture.panStartY = centroid.y;
            padGesture.panLastX = centroid.x;
            padGesture.panLastY = centroid.y;
            padGesture.panOffsetX = 0;
            padGesture.panOffsetY = 0;
            padGesture.panSamples = [{ t: now, x: 0, y: 0 }];
          }
        }
        if (padPointers.size <= 2 && !padGesture.continuing) {
          padGesture.tapPoints.push({ x: event.clientX, y: event.clientY });
        }
        resetPadSmooth();
        resetPanFlush();
        resetPadVisual();
      }
    };

    const onPadMove = (event: PointerEvent) => {
      const pointer = padPointers.get(event.pointerId);
      if (!pointer || !padGesture) return;
      const totalX = event.clientX - pointer.startX;
      const totalY = event.clientY - pointer.startY;
      padGesture.maxMove = Math.max(padGesture.maxMove, Math.hypot(totalX, totalY));
      pointer.lastX = event.clientX;
      pointer.lastY = event.clientY;
      if (
        padPointers.size === 3 &&
        padGesture.pointers === 3 &&
        !padGesture.continuing &&
        !selectionLockedRef.current &&
        !padGesture.dragging
      ) {
        const centroid = threePointerCentroid(padPointers);
        if (!centroid) return;
        if (padGesture.swipeFired) return;
        const dx = centroid.x - padGesture.swipeStartX;
        const dy = centroid.y - padGesture.swipeStartY;
        queuePadVisual(dx, dy);
        const direction = swipeDirectionForDelta(dx, dy);
        if (!direction) return;
        padGesture.swipeFired = true;
        padGesture.zoomed = true;
        reticle.classList.remove('is-tap');
        void reticle.offsetWidth;
        reticle.classList.add('is-tap');
        client.playTick(1);
        haptic();
        channelRef.current?.sendGesture(direction);
        return;
      }
      if (
        padPointers.size === 2 &&
        padGesture.pointers === 2 &&
        !padGesture.continuing &&
        !selectionLockedRef.current &&
        !padGesture.dragging
      ) {
        const distance = twoPointerDistance(padPointers);
        const centroid = twoPointerCentroid(padPointers);
        if (distance === null || centroid === null) return;
        if (padGesture.panning) {
          const dx = centroid.x - padGesture.panLastX;
          const dy = centroid.y - padGesture.panLastY;
          padGesture.panLastX = centroid.x;
          padGesture.panLastY = centroid.y;
          if (dx !== 0 || dy !== 0) {
            padGesture.panOffsetX += dx;
            padGesture.panOffsetY += dy;
            const now = performance.now();
            padGesture.panSamples.push({
              t: now,
              x: padGesture.panOffsetX,
              y: padGesture.panOffsetY,
            });
            while (
              padGesture.panSamples.length > 2 &&
              (padGesture.panSamples.length > MAX_MOTION_SAMPLES ||
                now - padGesture.panSamples[0].t > 120)
            ) {
              padGesture.panSamples.shift();
            }
            const scaled = scrollPixelsForPanDelta(
              dx,
              dy,
              vectorPathSpeed(padGesture.panSamples, now),
            );
            panPendingX += scaled.x;
            panPendingY += scaled.y;
            queuePanFlush(padGesture);
          }
          return;
        }
        if (padGesture.zooming) {
          setPadZoomVisual(padGesture, distance);
          const channel = channelRef.current;
          if (
            channel &&
            channel.getState().status === 'ready' &&
            padGesture.zoomEpoch === channelEpochRef.current
          ) {
            if (distance <= 0) return;
            const delta = zoomDeltaForPinch(padGesture.pinchLastDistance, distance);
            if (delta === 0) return;
            if (channel.sendZoom(delta, 'change')) {
              padGesture.pinchLastDistance = distance;
            } else {
              padGesture.zooming = false;
            }
            return;
          }
          padGesture.zooming = false;
        }
        if (padGesture.pinchStartDistance <= 0) {
          padGesture.pinchStartDistance = distance;
          padGesture.pinchLastDistance = distance;
          return;
        }
        if (distance <= 0) return;
        if (!padGesture.pinchAttempt) {
          scheduleTwoFingerEvaluation();
          return;
        }
        startPadZoom(padGesture, distance);
        return;
      }
      if (padPointers.size !== 1 || padGesture.pointers !== 1) return;
      queuePadVisual(totalX, totalY);
      padRawX = totalX;
      padRawY = totalY;
      if (!padGesture.dragging) {
        if (padGesture.maxMove < PAD_DRAG_THRESHOLD) return;
        const elapsed = Math.max((performance.now() - padGesture.startedAt) / 1000, 0.016);
        const speed = Math.hypot(totalX, totalY) / elapsed;
        if (padGesture.armed && !padGesture.continuing) {
          const sent = channelRef.current?.sendDrag('begin') ?? false;
          if (!sent) {
            padGesture.invalid = true;
            disarmLongPress();
            return;
          }
          padGesture.armed = false;
          padGesture.dragging = true;
          pad.classList.remove('is-arming');
          setSelectionLock(true);
          const gain = selectionGainForSpeed(speed);
          padGain = gain;
          startPadMotion(totalX * gain, totalY * gain, totalX, totalY);
          return;
        }
        padGesture.dragging = true;
        clearLongPress();
        if (padGesture.armed) {
          padGesture.armed = false;
          pad.classList.remove('is-arming');
        }
        const gain = padGesture.continuing
          ? selectionGainForSpeed(speed)
          : pointerGainForSpeed(speed);
        padGain = gain;
        startPadMotion(totalX * gain, totalY * gain, totalX, totalY);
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
      if (padPointers.size < 2) cancelTwoFingerFrame();
      if (padGesture?.panning && padPointers.size < 2) {
        endPadPan(padGesture, true);
      }
      if (padGesture?.zooming && padPointers.size < 2) {
        endPadZoom(padGesture);
      }
      if (padGesture?.swipeFired && padPointers.size < 3) {
        resetPadVisual();
      }
      if (padPointers.size > 0) return;
      const gesture = padGesture;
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
        gesture &&
          !gesture.invalid &&
          !gesture.dragging &&
          !gesture.continuing &&
          !gesture.armed &&
          !gesture.zooming &&
          !gesture.zoomed &&
          !gesture.panning &&
          !selectionLockedRef.current &&
          gesture.maxMove < CLICK_MOVE_LIMIT &&
          duration < CLICK_MAX_MS &&
          gesture.pointers <= 2,
      );
      if (isTap && gesture) {
        const button: 'left' | 'right' = gesture.pointers >= 2 ? 'right' : 'left';
        for (const point of gesture.tapPoints) {
          spawnRipple(point.x, point.y);
        }
        reticle.classList.remove('is-tap');
        void reticle.offsetWidth;
        reticle.classList.add('is-tap');
        client.playTick(button === 'right' ? -1 : 1);
        haptic();
        channelRef.current?.sendClick(button);
      }
    };

    const onPadUp = (event: PointerEvent) => endPadPointer(event, false);
    const onPadCancel = (event: PointerEvent) => endPadPointer(event, true);
    const onPadLost = (event: PointerEvent) => {
      if (padPointers.has(event.pointerId)) endPadPointer(event, true);
    };
    const onTapAnimationEnd = () => reticle.classList.remove('is-tap');

    pad.addEventListener('pointerdown', onPadDown);
    pad.addEventListener('pointermove', onPadMove, { passive: true });
    pad.addEventListener('pointerup', onPadUp);
    pad.addEventListener('pointercancel', onPadCancel);
    pad.addEventListener('lostpointercapture', onPadLost);
    reticle.addEventListener('animationend', onTapAnimationEnd);

    pad.addEventListener('gesturestart', preventGesture);
    pad.addEventListener('gesturechange', preventGesture);
    pad.addEventListener('gestureend', preventGesture);
    lane.addEventListener('contextmenu', preventMenu);
    pad.addEventListener('contextmenu', preventMenu);

    const releaseActiveOnHide = () => {
      const wasZooming = Boolean(padGesture?.zooming || padGesture?.pinchAttempt);
      const wasPanning = Boolean(padGesture?.panning);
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
      if (wheelDrag) endWheelDrag(undefined, false);
      stopWheelSmooth();
      if (momentumRaf || wheelVelocity !== 0) channelRef.current?.sendScrollStop();
      stopMomentum();
      if (wheelFlushRaf) {
        window.cancelAnimationFrame(wheelFlushRaf);
        wheelFlushRaf = 0;
      }
      if (selectionLockedRef.current) {
        channelRef.current?.sendDrag('end');
        setSelectionLock(false);
      }
    };
    const onWindowPointerEnd = (event: PointerEvent) => {
      if (padPointers.has(event.pointerId)) {
        endPadPointer(event, event.type === 'pointercancel');
      }
      if (wheelDrag && wheelDrag.id === event.pointerId) {
        endWheelDrag(event, event.type === 'pointerup');
      }
    };
    const hasHeldGesture = () =>
      Boolean(
        selectionLockedRef.current ||
          padGesture?.dragging ||
          padGesture?.panning ||
          padGesture?.zooming ||
          padGesture?.pinchAttempt ||
          wheelDrag ||
          dragPhaseOpen,
      );
    const sendKeepalive = () => {
      if (document.hidden || !hasHeldGesture()) return;
      keepaliveId = (keepaliveId + 1) % 1_000_001;
      channelRef.current?.sendPing(keepaliveId);
    };
    const onVisibilityChange = () => {
      if (document.hidden) releaseActiveOnHide();
    };
    const onPageHide = () => releaseActiveOnHide();
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pointerup', onWindowPointerEnd, true);
    window.addEventListener('pointercancel', onWindowPointerEnd, true);
    window.addEventListener('blur', releaseActiveOnHide);
    keepaliveTimer = window.setInterval(sendKeepalive, KEEPALIVE_INTERVAL_MS);

    return () => {
      clearLongPress();
      cancelTwoFingerFrame();
      endPadPan(padGesture, false);
      endPadZoom(padGesture);
      if (selectionLockedRef.current) {
        releaseActiveOnHide();
      }
      if (wheelDrag) endWheelDrag(undefined, false);
      if (padPointers.size > 0 || padGesture) {
        padPointers.clear();
        padGesture = null;
        pad.classList.remove('is-active', 'is-arming', 'is-panning');
        resetPadVisual();
      }
      reticle.classList.remove('is-tap');
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pointerup', onWindowPointerEnd, true);
      window.removeEventListener('pointercancel', onWindowPointerEnd, true);
      window.removeEventListener('blur', releaseActiveOnHide);
      if (keepaliveTimer) {
        window.clearInterval(keepaliveTimer);
        keepaliveTimer = 0;
      }
      stopMomentum();
      stopWheelSmooth();
      stopPadSmooth();
      resetPanFlush();
      if (wheelFlushRaf) window.cancelAnimationFrame(wheelFlushRaf);
      lane.removeEventListener('pointerdown', onWheelDown);
      lane.removeEventListener('pointermove', onWheelMove);
      lane.removeEventListener('pointerup', onWheelUp);
      lane.removeEventListener('pointercancel', onWheelCancel);
      lane.removeEventListener('lostpointercapture', onWheelLost);
      for (const arrow of arrows) arrow.removeEventListener('click', onArrowClick);
      pad.removeEventListener('pointerdown', onPadDown);
      pad.removeEventListener('pointermove', onPadMove);
      pad.removeEventListener('pointerup', onPadUp);
      pad.removeEventListener('pointercancel', onPadCancel);
      pad.removeEventListener('lostpointercapture', onPadLost);
      reticle.removeEventListener('animationend', onTapAnimationEnd);
      cancelPadVisual();
      pad.removeEventListener('gesturestart', preventGesture);
      pad.removeEventListener('gesturechange', preventGesture);
      pad.removeEventListener('gestureend', preventGesture);
      lane.removeEventListener('contextmenu', preventMenu);
      pad.removeEventListener('contextmenu', preventMenu);
    };
  }, [active, client]);

  return (
    <div
      className={selectionLocked ? 'control-deck is-selecting' : 'control-deck'}
      data-wheel-side={state.wheelSide}
    >
      <section className="wheel" id="wheel" ref={wheelRef} aria-label={t.control.wheelAria}>
        <button
          className="wheel-arrow"
          type="button"
          data-wheel-step="up"
          disabled={selectionLocked}
          aria-label={t.control.wheelUpAria}
          title={t.control.wheelUpAria}
        >
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M6 14.5L12 8.5l6 6" />
          </svg>
        </button>
        <div
          className="wheel-lane"
          id="wheelLane"
          ref={wheelLaneRef}
          role="group"
          aria-label={t.control.wheelLaneAria}
        >
          <div className="wheel-ticks" id="wheelTicks" ref={wheelTicksRef} aria-hidden="true">
            <WheelTickMarks />
          </div>
          <span className="wheel-anchor" id="wheelAnchor" ref={wheelAnchorRef} aria-hidden="true" />
        </div>
        <button
          className="wheel-arrow"
          type="button"
          data-wheel-step="down"
          disabled={selectionLocked}
          aria-label={t.control.wheelDownAria}
          title={t.control.wheelDownAria}
        >
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M6 9.5L12 15.5l6-6" />
          </svg>
        </button>
      </section>

      <div className="pad-column">
        <section className="pad" id="pad" ref={padRef} role="group" aria-label={t.control.padAria}>
          <div className="pad-grid" id="padGrid" aria-hidden="true" />
          <div className="pad-reticle" id="padReticle" ref={padReticleRef} aria-hidden="true">
            <span className="pad-ring" />
            <span className="pad-dot" />
          </div>
          <div
            className="pad-actions"
            role="group"
            aria-label={t.control.selectionGroupAria}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <button
              className="pad-action"
              type="button"
              data-selection="copy"
              aria-label={t.control.copyAria}
              title={t.control.copyAria}
              onClick={() => triggerSelection('copy')}
            >
              <svg
                viewBox="0 0 16 16"
                width="12"
                height="12"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="5.2" y="5.2" width="7" height="7.6" rx="1.4" />
                <path d="M10.8 5.2v-.8A1.4 1.4 0 0 0 9.4 3H4.6a1.4 1.4 0 0 0-1.4 1.4v5.8a1.4 1.4 0 0 0 1.4 1.4h.6" />
              </svg>
            </button>
            <button
              className="pad-action"
              type="button"
              data-selection="cancel"
              disabled={!selectionLocked}
              aria-label={t.control.cancelSelectionAria}
              title={t.control.cancelSelectionAria}
              onClick={() => triggerSelection('cancel')}
            >
              <svg
                viewBox="0 0 16 16"
                width="12"
                height="12"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
              </svg>
            </button>
            <button
              className="pad-action"
              type="button"
              data-selection="paste"
              disabled={selectionLocked}
              aria-label={t.control.pasteAria}
              title={t.control.pasteAria}
              onClick={() => triggerSelection('paste')}
            >
              <svg
                viewBox="0 0 16 16"
                width="12"
                height="12"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="4" y="3.5" width="8" height="9.5" rx="1.4" />
                <path d="M6 3.5V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v.5M6 7h4M6 9.5h3" />
              </svg>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
