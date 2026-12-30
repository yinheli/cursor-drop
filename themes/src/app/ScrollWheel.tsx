import { memo, useEffect, useRef } from 'react';
import type { RefObject } from 'react';

import type { InputChannel } from '../core/client';
import {
  acceleratedScrollVelocity, clamp, decayVelocity, scrollFollowAlpha, scrollPixelsForWheelDelta,
  SMOOTH_STOP_EPSILON, smoothMotionPending, WHEEL_FLING_MIN_VELOCITY, WHEEL_MAX_VELOCITY,
  WHEEL_REBASE_PX, WHEEL_STEP_PX, WHEEL_STOP_VELOCITY,
} from '../core/controlInput';

import { useApp } from './context';
import {
  bindSurfaceLifecycle, cancelFrame, haptic, listen, MOVE_SEND_INTERVAL_MS, pathSpeed, pushSample,
} from './controlSupport';

const WHEEL_TICKS = Array.from({ length: 161 }, (_, index) => index - 80);
const tickClass = (index: number) =>
  `wheel-tick${index % 4 === 0 ? ' is-major' : index % 2 === 0 ? ' is-medium' : ''}`;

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

function WheelArrow({ up, disabled, label }: { up: boolean; disabled: boolean; label: string }) {
  return (
    <button
      className="wheel-arrow"
      type="button"
      data-wheel-step={up ? 'up' : 'down'}
      disabled={disabled}
      aria-label={label}
      title={label}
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
        <path d={up ? 'M6 14.5L12 8.5l6 6' : 'M6 9.5L12 15.5l6-6'} />
      </svg>
    </button>
  );
}

interface ScrollWheelProps {
  active: boolean;
  channelRef: RefObject<InputChannel | null>;
  selectionLocked: boolean;
  selectionLockedRef: RefObject<boolean>;
}

export function ScrollWheel({
  active,
  channelRef,
  selectionLocked,
  selectionLockedRef,
}: ScrollWheelProps) {
  const { client, state, t } = useApp();
  const wheelRef = useRef<HTMLElement>(null);
  const wheelLaneRef = useRef<HTMLDivElement>(null);
  const wheelTicksRef = useRef<HTMLDivElement>(null);
  const wheelAnchorRef = useRef<HTMLSpanElement>(null);
  const platformRef = useRef(state.platform);
  platformRef.current = state.platform;

  useEffect(() => {
    if (!active) return;
    const wheel = wheelRef.current;
    const lane = wheelLaneRef.current;
    const ticks = wheelTicksRef.current;
    const anchor = wheelAnchorRef.current;
    if (!wheel || !lane || !ticks || !anchor) return;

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
    let lastFeedbackAt = 0;
    let pulseRaf = 0;
    let wheelDrag: WheelDrag | null = null;

    const renderWheel = () => {
      ticks.style.transform = `translate3d(0, ${wheelOffset}px, 0)`;
    };
    const cancelFlush = () => { wheelFlushRaf = cancelFrame(wheelFlushRaf); };
    const stopWheelSmooth = () => { wheelSmoothRaf = cancelFrame(wheelSmoothRaf); };
    const stopMomentum = () => {
      momentumRaf = cancelFrame(momentumRaf);
      wheelVelocity = 0;
    };

    const pulseAnchor = () => {
      anchor.classList.remove('is-pulse');
      pulseRaf = cancelFrame(pulseRaf);
      pulseRaf = window.requestAnimationFrame(() => {
        pulseRaf = 0;
        anchor.classList.add('is-pulse');
      });
    };
    const wheelFeedback = (direction: number) => {
      const now = performance.now();
      if (now - lastFeedbackAt >= 45) {
        lastFeedbackAt = now;
        pulseAnchor();
      }
      client.playWheelTick(direction >= 0 ? 1 : -1);
      haptic();
    };

    const finishDragPhase = (momentumVelocity = 0): boolean => {
      if (!isMac()) {
        dragPhaseOpen = false;
        return true;
      }
      const momentum = Math.round(momentumVelocity);
      if (!dragPhaseOpen && momentum === 0) return true;
      const sent = channelRef.current?.sendScrollPixels(0, 'drag_end', momentum) ?? false;
      dragPhaseOpen = false;
      return sent;
    };
    const rebaseWheel = () => {
      if (wheelDrag || Math.abs(wheelOffset) < WHEEL_REBASE_PX * 15) return;
      const shift = Math.trunc(wheelOffset / WHEEL_REBASE_PX) * WHEEL_REBASE_PX;
      wheelOffset -= shift;
      lastScrollOffset -= shift;
      const detentShift = shift / WHEEL_STEP_PX;
      lastScrollDetent -= detentShift;
      lastSoundDetent -= detentShift;
      renderWheel();
    };
    const updateWheelFeedback = () => {
      const soundDetent = Math.round(wheelOffset / WHEEL_STEP_PX);
      if (soundDetent !== lastSoundDetent) {
        wheelFeedback(soundDetent > lastSoundDetent ? 1 : -1);
        lastSoundDetent = soundDetent;
      }
      rebaseWheel();
    };

    const flushWheelScroll = (mode: 'idle' | 'drag' | 'momentum', offset = wheelOffset) => {
      cancelFlush();
      const delta = offset - lastScrollOffset;
      if (delta !== 0) {
        const channel = channelRef.current;
        if (isMac()) {
          if (mode !== 'momentum') {
            const speed = wheelDrag
              ? pathSpeed(wheelDrag.samples, performance.now(), (a, b) =>
                  Math.abs(b.offset - a.offset),
                )
              : 0;
            const pixels = scrollPixelsForWheelDelta(delta, speed);
            if (pixels !== 0) {
              if (mode === 'drag') {
                const phase = dragPhaseOpen ? 'drag_change' : 'drag_begin';
                if (channel?.sendScrollPixels(pixels, phase)) dragPhaseOpen = true;
              } else {
                channel?.sendScrollPixels(pixels);
              }
            }
          }
        } else {
          const detent = Math.round(offset / WHEEL_STEP_PX);
          const steps = lastScrollDetent - detent;
          if (steps !== 0) {
            lastScrollDetent = detent;
            channel?.sendScroll(steps);
          }
        }
        lastScrollOffset = offset;
      }
      updateWheelFeedback();
    };
    const stepWheelSmooth = (now: number) => {
      wheelSmoothRaf = 0;
      if (!wheelDrag || !isMac()) return;
      const dt = clamp((now - wheelSmoothLastTime) / 1000, 0.001, 0.05);
      wheelSmoothLastTime = now;
      const speed = pathSpeed(wheelDrag.samples, now, (a, b) =>
        Math.abs(b.offset - a.offset),
      );
      wheelSmoothOffset += (wheelOffset - wheelSmoothOffset) * scrollFollowAlpha(dt, speed);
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

    const momentumFrame = (now: number) => {
      momentumRaf = 0;
      const dt = Math.min(0.05, Math.max(0, (now - lastMomentumTime) / 1000));
      lastMomentumTime = now;
      if (dt > 0) {
        wheelOffset += wheelVelocity * dt;
        renderWheel();
        if (isMac()) updateWheelFeedback();
        else flushWheelScroll('momentum');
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
    const stopWheelMotion = () => {
      stopMomentum();
      stopWheelSmooth();
      cancelFlush();
    };

    const onWheelDown = (event: PointerEvent) => {
      if (selectionLockedRef.current) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      channelRef.current?.sendScrollStop();
      stopMomentum();
      stopWheelSmooth();
      finishDragPhase();
      cancelFlush();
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
      pushSample(wheelDrag.samples, { t: now, offset: wheelOffset }, now);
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
        if (finishDragPhase(momentumVelocity) && momentumVelocity !== 0) {
          startMomentum(momentumVelocity);
        }
      } else {
        finishDragPhase(0);
        if (allowMomentum) startMomentum(velocity);
      }
    };
    const onArrowClick = (event: Event) => {
      if (selectionLockedRef.current) return;
      const isUp = (event.currentTarget as HTMLButtonElement).dataset.wheelStep === 'up';
      const direction = isUp ? -1 : 1;
      channelRef.current?.sendScrollStop();
      stopWheelMotion();
      finishDragPhase(0);
      wheelOffset += isUp ? WHEEL_STEP_PX : -WHEEL_STEP_PX;
      renderWheel();
      resetWheelAnchors();
      channelRef.current?.sendScroll(direction);
      wheelFeedback(direction);
      rebaseWheel();
    };
    const releaseWheelOnHide = () => {
      if (wheelDrag) endWheelDrag(undefined, false);
      stopWheelSmooth();
      if (momentumRaf || wheelVelocity !== 0) channelRef.current?.sendScrollStop();
      stopMomentum();
      cancelFlush();
    };

    const arrows = Array.from(wheel.querySelectorAll<HTMLButtonElement>('[data-wheel-step]'));
    const prevent = (event: Event) => event.preventDefault();
    const offs = [
      listen(lane, 'pointerdown', onWheelDown),
      listen(lane, 'pointermove', onWheelMove, { passive: true }),
      listen(lane, 'pointerup', (event: PointerEvent) => endWheelDrag(event, true)),
      listen(lane, 'pointercancel', (event: PointerEvent) => endWheelDrag(event, false)),
      listen(lane, 'lostpointercapture', () => endWheelDrag(undefined, false)),
      listen(lane, 'contextmenu', prevent),
      ...arrows.map((arrow) => listen(arrow, 'click', onArrowClick)),
    ];
    const offLifecycle = bindSurfaceLifecycle({
      getChannel: () => channelRef.current,
      held: () => Boolean(wheelDrag || dragPhaseOpen),
      release: releaseWheelOnHide,
      pointerEnd: (event) => {
        if (wheelDrag && wheelDrag.id === event.pointerId) {
          endWheelDrag(event, event.type === 'pointerup');
        }
      },
    });

    return () => {
      if (wheelDrag) endWheelDrag(undefined, false);
      offLifecycle();
      stopWheelMotion();
      pulseRaf = cancelFrame(pulseRaf);
      anchor.classList.remove('is-pulse');
      for (const off of offs) off();
    };
  }, [active, client, channelRef, selectionLockedRef]);

  return (
    <section className="wheel" id="wheel" ref={wheelRef} aria-label={t.control.wheelAria}>
      <WheelArrow up disabled={selectionLocked} label={t.control.wheelUpAria} />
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
      <WheelArrow up={false} disabled={selectionLocked} label={t.control.wheelDownAria} />
    </section>
  );
}

interface WheelDrag {
  id: number;
  startY: number;
  startOffset: number;
  samples: Array<{ t: number; offset: number }>;
}
