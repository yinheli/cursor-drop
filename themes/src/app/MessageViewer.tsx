import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

import { copyText } from '../core/clipboard';
import { isDoubleTap, type TapSample } from '../core/doubleTap';
import { viewerActionsFor } from '../core/messageActions';
import { errorText, historyActionLabels } from '../i18n';

import { useApp } from './context';

const POINTER_SLOP_PX = 12;
const COPY_FEEDBACK_MS = 1600;

function isViewerGestureTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return true;
  return !target.closest('button, a, input, textarea, select');
}

export function MessageViewer() {
  const { viewerMessage, closeMessageViewer, messageAction, state, lang, t } = useApp();
  const rootRef = useRef<HTMLDivElement>(null);
  const downRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const lastTapRef = useRef<TapSample | null>(null);
  const copyTimerRef = useRef(0);
  const [copyState, setCopyState] = useState<'idle' | 'ok' | 'fail'>('idle');
  const open = Boolean(viewerMessage);
  const messageId = viewerMessage ? viewerMessage.id : '';

  useEffect(() => {
    if (!open) return;
    rootRef.current?.focus({ preventScroll: true });
  }, [open, messageId]);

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

  if (!viewerMessage) return null;
  const message = viewerMessage;
  const labels = historyActionLabels(lang);
  const actions = viewerActionsFor(message.status);
  const busy = Boolean(state.sendingClientId);

  function onCopy(): void {
    void copyText(message.text).then((ok) => {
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

  const copyLabel =
    copyState === 'ok'
      ? t.history.viewerCopied
      : copyState === 'fail'
        ? t.history.viewerCopyFailed
        : t.history.viewerCopy;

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
      <div className="msg-viewer-sheet">
        <div className="msg-viewer-body">
          <p className="msg-viewer-text">{message.text}</p>
          {message.status === 'failed' ? (
            <p className="msg-viewer-error">{errorText(message, lang)}</p>
          ) : null}
        </div>
        <footer className="msg-viewer-bar">
          <button className="msg-viewer-btn" type="button" onClick={closeMessageViewer}>
            {t.history.viewerClose}
          </button>
          {actions.includes('edit') ? (
            <button
              className="msg-viewer-btn"
              type="button"
              data-viewer-action="edit"
              onClick={() => messageAction('edit', message)}
            >
              {labels.edit}
            </button>
          ) : null}
          {actions.includes('resend') ? (
            <button
              className="msg-viewer-btn"
              type="button"
              data-viewer-action="resend"
              disabled={busy}
              onClick={() => messageAction('resend', message)}
            >
              {labels.resend}
            </button>
          ) : null}
          {actions.includes('retry') ? (
            <button
              className="msg-viewer-btn"
              type="button"
              data-viewer-action="retry"
              disabled={busy}
              onClick={() => messageAction('retry', message)}
            >
              {labels.retry}
            </button>
          ) : null}
          <button
            className="msg-viewer-btn"
            type="button"
            data-viewer-copy
            onClick={onCopy}
          >
            {copyLabel}
          </button>
          <span className="sr-only" role="status" aria-live="polite">
            {copyState === 'ok'
              ? t.history.viewerCopied
              : copyState === 'fail'
                ? t.history.viewerCopyFailed
                : ''}
          </span>
        </footer>
      </div>
    </div>
  );
}
