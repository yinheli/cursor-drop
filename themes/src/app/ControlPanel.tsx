import { memo, useEffect, useRef, useState } from 'react';

import type { InputChannel, InputChannelState, SelectionAction } from '../core/client';
import {
  clamp,
  createTwoFingerGestureClassifier,
  decayVelocity,
  flingVelocity,
  panPhaseForEpoch,
  scalePointerDelta,
  scaleSelectionDelta,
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

    const preventTouch = (event: TouchEvent) => event.preventDefault();
    const preventGesture = (event: Event) => event.preventDefault();
    const preventMenu = (event: Event) => event.preventDefault();
    const isMac = () => platformRef.current === 'macos';

    
    let wheelOffset = 0;
    let lastScrollOffset = 0;
    let lastScrollDetent = 0;
    let lastSoundDetent = 0;
    let scrollPixelRemainder = 0;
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

    const flushWheelScroll = (mode: 'idle' | 'drag' | 'momentum') => {
      if (wheelFlushRaf) {
        window.cancelAnimationFrame(wheelFlushRaf);
        wheelFlushRaf = 0;
      }
      const deltaOffset = wheelOffset - lastScrollOffset;
      if (deltaOffset !== 0) {
        if (isMac()) {
          if (mode !== 'momentum') {
            scrollPixelRemainder += scrollPixelsForWheelDelta(deltaOffset);
            const pixels = Math.trunc(scrollPixelRemainder);
            if (pixels !== 0) {
              scrollPixelRemainder -= pixels;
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
          const detent = Math.round(wheelOffset / WHEEL_STEP_PX);
          const steps = lastScrollDetent - detent;
          if (steps !== 0) {
            lastScrollDetent = detent;
            channelRef.current?.sendScroll(steps);
          }
        }
        lastScrollOffset = wheelOffset;
      }
      updateWheelFeedback();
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
      scrollPixelRemainder = 0;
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
        scrollPixelRemainder = 0;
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
      event.preventDefault();
      wheelOffset = wheelDrag.startOffset + (event.clientY - wheelDrag.startY);
      renderWheel();
      const now = performance.now();
      const samples = wheelDrag.samples;
      samples.push({ t: now, offset: wheelOffset });
      while (samples.length > 2 && now - samples[0].t > 120) {
        samples.shift();
      }
      queueWheelFlush();
    };

    const endWheelDrag = (event: PointerEvent | undefined, allowMomentum: boolean) => {
      if (!wheelDrag || (event && event.pointerId !== wheelDrag.id)) return;
      const drag = wheelDrag;
      wheelDrag = null;
      wheel.classList.remove('is-active', 'is-dragging');
      flushWheelScroll('drag');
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
    lane.addEventListener('pointermove', onWheelMove);
    lane.addEventListener('pointerup', onWheelUp);
    lane.addEventListener('pointercancel', onWheelCancel);
    lane.addEventListener('lostpointercapture', onWheelLost);
    for (const arrow of arrows) arrow.addEventListener('click', onArrowClick);

    
    const padPointers = new Map<number, PadPointer>();
    let padGesture: PadGesture | null = null;
    let pendingX = 0;
    let pendingY = 0;
    let padFrame = 0;
    let lastPadSend = 0;
    let panPendingX = 0;
    let panPendingY = 0;
    let panFrame = 0;
    let lastPanSend = 0;
    let twoFingerFrame = 0;
    let twoFingerClassifier = createTwoFingerGestureClassifier();
    let longPressTimer = 0;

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

    const setPadZoomVisual = (gesture: PadGesture, distance: number) => {
      if (gesture.pinchStartDistance <= 0 || distance <= 0) return;
      const ratio = Math.pow(distance / gesture.pinchStartDistance, 0.65);
      setPadVisual(0, 0, ratio);
    };

    const setPadPanVisual = (gesture: PadGesture) => {
      const gridX = clamp(gesture.panOffsetX * 0.28, -26, 26);
      const gridY = clamp(gesture.panOffsetY * 0.28, -26, 26);
      pad.style.setProperty('--ret-x', '0px');
      pad.style.setProperty('--ret-y', '0px');
      pad.style.setProperty('--grid-x', gridX.toFixed(2) + 'px');
      pad.style.setProperty('--grid-y', gridY.toFixed(2) + 'px');
      pad.style.setProperty('--grid-scale', '1');
      pad.style.setProperty('--ret-scale', '1');
    };

    const flushPad = () => {
      if (padFrame) {
        window.cancelAnimationFrame(padFrame);
        padFrame = 0;
      }
      const dx = Math.trunc(pendingX);
      const dy = Math.trunc(pendingY);
      if (dx !== 0 || dy !== 0) {
        pendingX -= dx;
        pendingY -= dy;
        lastPadSend = performance.now();
        channelRef.current?.sendMove(dx, dy);
      }
    };

    const queuePadFlush = () => {
      const now = performance.now();
      if (now - lastPadSend >= MOVE_SEND_INTERVAL_MS) {
        flushPad();
      } else if (!padFrame) {
        padFrame = window.requestAnimationFrame(flushPad);
      }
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

    const flushPan = (gesture: PadGesture): void => {
      if (panFrame) {
        window.cancelAnimationFrame(panFrame);
        panFrame = 0;
      }
      if (!gesture.panning) {
        panPendingX = 0;
        panPendingY = 0;
        return;
      }
      const dx = Math.trunc(panPendingX);
      const dy = Math.trunc(panPendingY);
      if (dx === 0 && dy === 0) return;
      panPendingX -= dx;
      panPendingY -= dy;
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
        lastPanSend = performance.now();
      }
    };

    const queuePanFlush = (gesture: PadGesture): void => {
      const now = performance.now();
      if (now - lastPanSend >= MOVE_SEND_INTERVAL_MS) {
        flushPan(gesture);
        return;
      }
      if (panFrame) return;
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
      panPendingX = 0;
      panPendingY = 0;
      lastPanSend = 0;
      const scaled = scrollPixelsForPanDelta(gesture.panOffsetX, gesture.panOffsetY);
      panPendingX += scaled.x;
      panPendingY += scaled.y;
      pad.classList.add('is-panning');
      setPadPanVisual(gesture);
      queuePanFlush(gesture);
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
      const velocity = allowMomentum
        ? flingVelocity(gesture.panSamples, performance.now())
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
      pad.classList.remove('is-panning');
      setPadVisual(0, 0);
      if (panFrame) {
        window.cancelAnimationFrame(panFrame);
        panFrame = 0;
      }
      panPendingX = 0;
      panPendingY = 0;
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
        pendingX = 0;
        pendingY = 0;
        panPendingX = 0;
        panPendingY = 0;
        cancelTwoFingerFrame();
        twoFingerClassifier = createTwoFingerGestureClassifier();
        if (padFrame) {
          window.cancelAnimationFrame(padFrame);
          padFrame = 0;
        }
        if (panFrame) {
          window.cancelAnimationFrame(panFrame);
          panFrame = 0;
        }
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
        setPadVisual(0, 0);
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
        if (padFrame) {
          window.cancelAnimationFrame(padFrame);
          padFrame = 0;
        }
        pendingX = 0;
        pendingY = 0;
        setPadVisual(0, 0);
      }
    };

    const onPadMove = (event: PointerEvent) => {
      const pointer = padPointers.get(event.pointerId);
      if (!pointer || !padGesture) return;
      event.preventDefault();
      const totalX = event.clientX - pointer.startX;
      const totalY = event.clientY - pointer.startY;
      padGesture.maxMove = Math.max(padGesture.maxMove, Math.hypot(totalX, totalY));
      const stepX = event.clientX - pointer.lastX;
      const stepY = event.clientY - pointer.lastY;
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
        setPadVisual(dx, dy);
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
              now - padGesture.panSamples[0].t > 120
            ) {
              padGesture.panSamples.shift();
            }
            const scaled = scrollPixelsForPanDelta(dx, dy);
            panPendingX += scaled.x;
            panPendingY += scaled.y;
            setPadPanVisual(padGesture);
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
      setPadVisual(totalX, totalY);
      if (!padGesture.dragging) {
        if (padGesture.maxMove < PAD_DRAG_THRESHOLD) return;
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
          const scaled = scaleSelectionDelta(totalX, totalY);
          pendingX += scaled.dx;
          pendingY += scaled.dy;
          queuePadFlush();
          return;
        }
        padGesture.dragging = true;
        clearLongPress();
        if (padGesture.armed) {
          padGesture.armed = false;
          pad.classList.remove('is-arming');
        }
        const scaled = padGesture.continuing
          ? scaleSelectionDelta(totalX, totalY)
          : scalePointerDelta(totalX, totalY);
        pendingX += scaled.dx;
        pendingY += scaled.dy;
        queuePadFlush();
        return;
      }
      const scaled =
        padGesture.continuing || selectionLockedRef.current
          ? scaleSelectionDelta(stepX, stepY)
          : scalePointerDelta(stepX, stepY);
      pendingX += scaled.dx;
      pendingY += scaled.dy;
      queuePadFlush();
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
        setPadVisual(0, 0);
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
      setPadVisual(0, 0);
      if (padFrame) {
        window.cancelAnimationFrame(padFrame);
        padFrame = 0;
      }
      flushPad();
      pendingX = 0;
      pendingY = 0;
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
    pad.addEventListener('pointermove', onPadMove);
    pad.addEventListener('pointerup', onPadUp);
    pad.addEventListener('pointercancel', onPadCancel);
    pad.addEventListener('lostpointercapture', onPadLost);
    reticle.addEventListener('animationend', onTapAnimationEnd);

    lane.addEventListener('touchmove', preventTouch, { passive: false });
    pad.addEventListener('touchmove', preventTouch, { passive: false });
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
      endPadPan(padGesture, false);
      endPadZoom(padGesture);
      if (wasZooming || wasPanning || wasSwiping) setPadVisual(0, 0);
      if (!selectionLockedRef.current) return;
      channelRef.current?.sendDrag('end');
      setSelectionLock(false);
    };
    const onVisibilityChange = () => {
      if (document.hidden) releaseActiveOnHide();
    };
    const onPageHide = () => releaseActiveOnHide();
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      clearLongPress();
      cancelTwoFingerFrame();
      endPadPan(padGesture, false);
      endPadZoom(padGesture);
      if (selectionLockedRef.current) {
        releaseActiveOnHide();
      }
      if (wheelDrag) {
        wheelDrag = null;
        wheel.classList.remove('is-active', 'is-dragging');
      }
      if (padPointers.size > 0 || padGesture) {
        padPointers.clear();
        padGesture = null;
        pad.classList.remove('is-active', 'is-arming', 'is-panning');
        setPadVisual(0, 0);
      }
      reticle.classList.remove('is-tap');
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      stopMomentum();
      if (wheelFlushRaf) window.cancelAnimationFrame(wheelFlushRaf);
      if (padFrame) window.cancelAnimationFrame(padFrame);
      if (panFrame) window.cancelAnimationFrame(panFrame);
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
      lane.removeEventListener('touchmove', preventTouch);
      pad.removeEventListener('touchmove', preventTouch);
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
