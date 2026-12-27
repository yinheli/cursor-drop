import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';

import { copyText } from '../core/clipboard';
import type { Message } from '../core/client';
import { isDoubleTap, type TapSample } from '../core/doubleTap';
import { viewerActionsFor } from '../core/messageActions';
import { errorText, historyActionLabels } from '../i18n';

import { useApp } from './context';
import {
  expandInsets,
  prefersReducedMotion,
  setExpandVars,
  type RectOrigin,
} from './motion';

const POINTER_SLOP_PX = 12;
const COPY_FEEDBACK_MS = 1600;
const VIEWER_CLOSE_ANIM_MS = 240;

interface ClosingSnapshot {
  message: Message;
  origin: RectOrigin | null;
  key: number;
}

function isViewerGestureTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return true;
  return !target.closest('button, a, input, textarea, select');
}

export function MessageViewer() {
  const { viewerMessage, viewerOrigin, closeMessageViewer, messageAction, state, lang, t } =
    useApp();
  const rootRef = useRef<HTMLDivElement>(null);
  const closingRef = useRef<HTMLDivElement>(null);
  const downRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const lastTapRef = useRef<TapSample | null>(null);
  const copyTimerRef = useRef(0);
  const lastOpenRef = useRef<{ message: Message; origin: RectOrigin | null } | null>(null);
  const skipCloseAnimRef = useRef(false);
  const closingSeqRef = useRef(0);
  const [copyState, setCopyState] = useState<'idle' | 'ok' | 'fail'>('idle');
  const [closing, setClosing] = useState<ClosingSnapshot | null>(null);
  const open = Boolean(viewerMessage);
  const messageId = viewerMessage ? viewerMessage.id : '';

  useEffect(() => {
    if (!open) return;
    rootRef.current?.focus({ preventScroll: true });
  }, [open, messageId]);

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!open || !el || !viewerOrigin || prefersReducedMotion()) return;
    const box = el.getBoundingClientRect();
    const insets = expandInsets(viewerOrigin, box);
    if (!insets) return;
    setExpandVars(el, insets, viewerOrigin.radius);
    el.classList.add('is-viewer-expanding');
  }, [open, messageId, viewerOrigin]);

  useLayoutEffect(() => {
    if (viewerMessage) {
      lastOpenRef.current = { message: viewerMessage, origin: viewerOrigin };
      skipCloseAnimRef.current = false;
      setClosing(null);
      return;
    }
    const last = lastOpenRef.current;
    if (!last) return;
    lastOpenRef.current = null;
    if (skipCloseAnimRef.current || prefersReducedMotion()) {
      skipCloseAnimRef.current = false;
      setClosing(null);
      return;
    }
    closingSeqRef.current += 1;
    setClosing({ ...last, key: closingSeqRef.current });
  }, [viewerMessage, viewerOrigin]);

  useLayoutEffect(() => {
    const el = closingRef.current;
    if (!closing || !el || prefersReducedMotion()) return;
    const origin = closing.origin;
    if (!origin) {
      el.classList.add('is-viewer-closing-fallback');
      return;
    }
    const box = el.getBoundingClientRect();
    const insets = expandInsets(origin, box);
    if (!insets) {
      el.classList.add('is-viewer-closing-fallback');
      return;
    }
    setExpandVars(el, insets, origin.radius);
    el.classList.add('is-viewer-collapsing');
  }, [closing]);

  useEffect(() => {
    if (!closing) return;
    const key = closing.key;
    const timer = window.setTimeout(() => {
      setClosing((current) => (current && current.key === key ? null : current));
    }, VIEWER_CLOSE_ANIM_MS);
    return () => window.clearTimeout(timer);
  }, [closing]);

  useEffect(() => {
    setCopyState('idle');
    lastTapRef.current = null;
    if (copyTimerRef.current) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = 0;
    }
  }, [messageId]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const el = rootRef.current;
    if (!el) return;
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      if (!isViewerGestureTarget(event.target)) return;
      const touch = event.touches[0];
      if (
        isDoubleTap(lastTapRef.current, {
          id: 'viewer',
          time: event.timeStamp,
          x: touch.clientX,
          y: touch.clientY,
        })
      ) {
        event.preventDefault();
      }
    };
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    return () => el.removeEventListener('touchstart', onTouchStart);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault();
      closeMessageViewer();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, closeMessageViewer]);

  if (!viewerMessage && !closing) return null;

  const actionsBusy = Boolean(state.sendingClientId);

  function onCopy(text: string): void {
    void copyText(text).then((ok) => {
      setCopyState(ok ? 'ok' : 'fail');
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = 0;
        setCopyState('idle');
      }, COPY_FEEDBACK_MS);
    });
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (
      isViewerGestureTarget(event.target) &&
      isDoubleTap(lastTapRef.current, {
        id: 'viewer',
        time: event.timeStamp,
        x: event.clientX,
        y: event.clientY,
      })
    ) {
      // Cancel native word selection on the second tap; long press still selects.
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
    if (!isViewerGestureTarget(event.target)) {
      lastTapRef.current = null;
      return;
    }
    const sample: TapSample = {
      id: 'viewer',
      time: event.timeStamp,
      x: event.clientX,
      y: event.clientY,
    };
    if (isDoubleTap(lastTapRef.current, sample)) {
      lastTapRef.current = null;
      try {
        window.getSelection()?.removeAllRanges();
      } catch {}
      // Keep the viewer mounted through this tap's click so it cannot activate the row
      // (or the composer) that sits underneath.
      window.setTimeout(() => closeMessageViewer(), 0);
      return;
    }
    lastTapRef.current = sample;
  }

  function renderPanel(message: Message, interactive: boolean): ReactNode {
    const labels = historyActionLabels(lang);
    const actions = viewerActionsFor(message.status);
    const copyLabel =
      interactive && copyState === 'ok'
        ? t.history.viewerCopied
        : interactive && copyState === 'fail'
          ? t.history.viewerCopyFailed
          : t.history.viewerCopy;
    const onAction = (action: 'edit' | 'resend' | 'retry') => {
      skipCloseAnimRef.current = true;
      messageAction(action, message);
    };
    return (
      <div className="msg-viewer-sheet">
        <div className="msg-viewer-body">
          <p className="msg-viewer-text">{message.text}</p>
          {message.status === 'failed' ? (
            <p className="msg-viewer-error">{errorText(message, lang)}</p>
          ) : null}
        </div>
        <footer className="msg-viewer-bar">
          <button
            className="msg-viewer-btn"
            type="button"
            onClick={interactive ? closeMessageViewer : undefined}
          >
            {t.history.viewerClose}
          </button>
          {actions.includes('edit') ? (
            <button
              className="msg-viewer-btn"
              type="button"
              data-viewer-action="edit"
              onClick={interactive ? () => onAction('edit') : undefined}
            >
              {labels.edit}
            </button>
          ) : null}
          {actions.includes('resend') ? (
            <button
              className="msg-viewer-btn"
              type="button"
              data-viewer-action="resend"
              disabled={actionsBusy}
              onClick={interactive ? () => onAction('resend') : undefined}
            >
              {labels.resend}
            </button>
          ) : null}
          {actions.includes('retry') ? (
            <button
              className="msg-viewer-btn"
              type="button"
              data-viewer-action="retry"
              disabled={actionsBusy}
              onClick={interactive ? () => onAction('retry') : undefined}
            >
              {labels.retry}
            </button>
          ) : null}
          <button
            className="msg-viewer-btn"
            type="button"
            data-viewer-copy
            onClick={interactive ? () => onCopy(message.text) : undefined}
          >
            {copyLabel}
          </button>
          <span className="sr-only" role="status" aria-live="polite">
            {interactive && copyState === 'ok'
              ? t.history.viewerCopied
              : interactive && copyState === 'fail'
                ? t.history.viewerCopyFailed
                : ''}
          </span>
        </footer>
      </div>
    );
  }

  if (viewerMessage) {
    return (
      <div
        className="msg-viewer"
        ref={rootRef}
        role="dialog"
        aria-modal="true"
        aria-label={t.history.viewerAria}
        tabIndex={-1}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          downRef.current = null;
        }}
      >
        {renderPanel(viewerMessage, true)}
      </div>
    );
  }

  const snapshot = closing as ClosingSnapshot;
  return (
    <div className="msg-viewer" ref={closingRef} aria-hidden="true" inert>
      {renderPanel(snapshot.message, false)}
    </div>
  );
}
