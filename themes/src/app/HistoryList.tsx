import { useEffect, useRef } from 'react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';

import { isDoubleTap, type TapSample } from '../core/doubleTap';

import { useApp } from './context';
import { originFromElement, playRowOpenFeedback } from './motion';

const POINTER_SLOP_PX = 12;

function tappedItemId(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  if (target.closest('[data-action]')) return null;
  const item = target.closest<HTMLElement>('[data-vitem]');
  if (!item) return null;
  return item.dataset.vitem || item.dataset.id || null;
}

export function HistoryList({ className }: { className: string }) {
  const { historyRef, onHistoryClick, openMessageViewer } = useApp();
  const downRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const lastTapRef = useRef<TapSample | null>(null);
  const tapRef = useRef<{ el: HTMLElement; timer: number } | null>(null);

  function clearTapPulse(): void {
    const tap = tapRef.current;
    if (!tap) return;
    tapRef.current = null;
    window.clearTimeout(tap.timer);
    tap.el.classList.remove('is-viewer-tapped');
  }

  function pulseItem(item: HTMLElement | null): void {
    if (!item) return;
    clearTapPulse();
    item.classList.remove('is-viewer-tapped');
    void item.offsetWidth;
    item.classList.add('is-viewer-tapped');
    const timer = window.setTimeout(() => {
      if (tapRef.current?.el === item) clearTapPulse();
    }, 180);
    tapRef.current = { el: item, timer };
  }

  function openFromItem(id: string, item: HTMLElement | null): void {
    clearTapPulse();
    const origin = originFromElement(item);
    playRowOpenFeedback(item);
    openMessageViewer(id, origin);
  }

  function itemFromTarget(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof Element)) return null;
    return target.closest<HTMLElement>('[data-vitem]');
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const id = tappedItemId(event.target);
    if (
      id &&
      isDoubleTap(lastTapRef.current, {
        id,
        time: event.timeStamp,
        x: event.clientX,
        y: event.clientY,
      })
    ) {
      // Second tap of a double tap: cancel native word selection and the copy tooltip.
      event.preventDefault();
    }
    downRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>): void {
    const down = downRef.current;
    downRef.current = null;
    if (!down || down.pointerId !== event.pointerId) return;
    if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > POINTER_SLOP_PX) {
      lastTapRef.current = null;
      return;
    }
    const id = tappedItemId(event.target);
    if (!id) {
      lastTapRef.current = null;
      return;
    }
    const item = itemFromTarget(event.target);
    const sample: TapSample = { id, time: event.timeStamp, x: event.clientX, y: event.clientY };
    if (isDoubleTap(lastTapRef.current, sample)) {
      lastTapRef.current = null;
      openFromItem(id, item);
      return;
    }
    pulseItem(item);
    lastTapRef.current = sample;
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'Enter') return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest('[data-action]')) return;
    const id = tappedItemId(target);
    if (!id) return;
    event.preventDefault();
    openFromItem(id, itemFromTarget(target));
  }

  useEffect(() => {
    const el = historyRef.current;
    if (!el) return;
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      const id = tappedItemId(event.target);
      if (!id) return;
      const touch = event.touches[0];
      if (
        isDoubleTap(lastTapRef.current, {
          id,
          time: event.timeStamp,
          x: touch.clientX,
          y: touch.clientY,
        })
      ) {
        // Non-passive touchstart is the reliable way to stop Firefox Android's
        // double-tap word selection (single-touch long press keeps working).
        event.preventDefault();
      }
    };
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      clearTapPulse();
    };
  }, [historyRef]);

  return (
    <div
      className={className}
      id="history"
      data-history
      ref={historyRef}
      onClick={onHistoryClick}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        downRef.current = null;
      }}
      onKeyDown={onKeyDown}
    ></div>
  );
}
