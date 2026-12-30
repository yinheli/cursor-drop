import { useEffect, useRef, useState } from 'react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';

import type { WindowPanel as WindowItem, WindowStatus } from '../core/client';
import { isDoubleTap, type TapSample } from '../core/doubleTap';
import { describeError, ui, type Language } from '../i18n';

import { useApp } from './context';

const LONG_PRESS_DELAY_MS = 2000;
const LONG_PRESS_FILL_MS = 480;
const LONG_PRESS_SLOP_PX = 10;

interface WindowGroup {
  key: string;
  label: string;
  pinned: boolean;
  windows: WindowItem[];
}

function locationLabel(window: WindowItem): string {
  const display = window.display || window.displayId;
  return window.space ? `${display} · ${window.space}` : display;
}

function orderWindows(windows: WindowItem[], order: string[]): WindowItem[] {
  const byId = new Map(windows.map((window) => [window.id, window]));
  const out: WindowItem[] = [];
  const seen = new Set<string>();
  for (const id of order) {
    const window = byId.get(id);
    if (window && !seen.has(id)) {
      seen.add(id);
      out.push(window);
    }
  }
  for (const window of windows) {
    if (!seen.has(window.id)) {
      seen.add(window.id);
      out.push(window);
    }
  }
  return out;
}

export function buildGroups(windows: WindowItem[], pinnedLabel: string): WindowGroup[] {
  const pinned = windows.filter((window) => window.pinned);
  const groups: WindowGroup[] = [];
  if (pinned.length > 0) {
    groups.push({ key: 'pinned', label: pinnedLabel, pinned: true, windows: pinned });
  }
  const spacesByDisplay = new Map<string, Set<string>>();
  for (const window of windows) {
    if (window.pinned) continue;
    const displayKey = window.displayId || window.display;
    let spaces = spacesByDisplay.get(displayKey);
    if (!spaces) {
      spaces = new Set();
      spacesByDisplay.set(displayKey, spaces);
    }
    spaces.add(window.spaceId || '');
  }
  const byKey = new Map<string, WindowGroup>();
  for (const window of windows) {
    if (window.pinned) continue;
    const displayKey = window.displayId || window.display;
    const key = window.displayId + '\u0000' + (window.spaceId || '');
    let group = byKey.get(key);
    if (!group) {
      const display = window.display || window.displayId;
      const showSpace =
        (spacesByDisplay.get(displayKey)?.size ?? 0) > 1 && !!window.space;
      group = {
        key,
        label: showSpace ? `${display} · ${window.space}` : display,
        pinned: false,
        windows: [],
      };
      byKey.set(key, group);
      groups.push(group);
    }
    group.windows.push(window);
  }
  return groups;
}

function statusMessage(status: WindowStatus, lang: Language): string | null {
  const copy = ui[lang].windows;
  if (status === 'locked') return copy.locked;
  if (status === 'accessibility_missing') return copy.permissionMissing;
  if (status === 'unsupported') return copy.unsupported;
  return null;
}

function PinIcon() {
  return (
    <svg
      className="window-card-pin"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9.5 3.5h5l-.8 5.1 2.8 2.7H7.5l2.8-2.7zM12 11.3v9.2" />
    </svg>
  );
}

export function WindowPanel({ active }: { active: boolean }) {
  const { state, lang, t, client } = useApp();
  const [order, setOrder] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [optimisticCurrent, setOptimisticCurrent] = useState<string | null>(null);
  const [optimisticZoom, setOptimisticZoom] = useState<Record<string, boolean>>({});
  const wasActiveRef = useRef(false);
  const lastTapRef = useRef<TapSample | null>(null);
  const lastPointerTypeRef = useRef<string>('mouse');
  const suppressClickRef = useRef(0);
  const pressRef = useRef<{
    windowId: string;
    pointerId: number;
    x: number;
    y: number;
    timer: number;
    fired: boolean;
    element: HTMLButtonElement;
  } | null>(null);
  const mountedRef = useRef(true);

  const snapshot = state.windows;
  const windows = snapshot.windows;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelPress();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!active) return;
    client.setWindowsActive(true);
    return () => client.setWindowsActive(false);
  }, [active, client]);

  useEffect(() => {
    const ids = windows.map((window) => window.id);
    if (active && !wasActiveRef.current) {
      setOrder(ids);
    } else if (active) {
      setOrder((previous) => {
        const present = new Set(ids);
        const next = previous.filter((id) => present.has(id));
        const known = new Set(next);
        let changed = next.length !== previous.length;
        for (const id of ids) {
          if (!known.has(id)) {
            known.add(id);
            next.push(id);
            changed = true;
          }
        }
        if (!changed) return previous;
        if (next.length === previous.length && next.every((id, index) => id === previous[index])) {
          return previous;
        }
        return next;
      });
    }
    wasActiveRef.current = active;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, snapshot]);

  useEffect(() => {
    if (!active) {
      cancelPress();
      lastTapRef.current = null;
    }
  }, [active]);

  useEffect(() => {
    if (!optimisticCurrent) return;
    const target = windows.find((window) => window.id === optimisticCurrent);
    if (!target || target.current) setOptimisticCurrent(null);
  }, [windows, optimisticCurrent]);

  useEffect(() => {
    setOptimisticZoom((previous) => {
      const next: Record<string, boolean> = {};
      let changed = false;
      for (const [id, value] of Object.entries(previous)) {
        const target = windows.find((window) => window.id === id);
        if (!target) {
          changed = true;
          continue;
        }
        if (target.zoomed === value) {
          changed = true;
          continue;
        }
        next[id] = value;
      }
      return changed ? next : previous;
    });
  }, [windows]);

  function cancelPress() {
    const press = pressRef.current;
    if (!press) return;
    if (press.timer) window.clearTimeout(press.timer);
    pressRef.current = null;
    press.element.classList.remove('is-pressing');
  }

  function actionFailed(result: { code?: string; reason?: string; detail?: string | null }) {
    const code = result.code || result.reason || 'internal';
    if (code === 'unauthorized' || code === 'stale') return;
    if (mountedRef.current) setError(describeError(code, result.detail ?? null, lang));
  }

  function focusWindow(window: WindowItem) {
    setError(null);
    setOptimisticCurrent(window.id);
    void client.focusWindow(window.id).then((result) => {
      if (result.ok) return;
      setOptimisticCurrent((previous) => (previous === window.id ? null : previous));
      actionFailed(result);
    });
  }

  function toggleZoom(window: WindowItem) {
    setError(null);
    const nextZoomed = !(optimisticZoom[window.id] ?? window.zoomed);
    setOptimisticCurrent(window.id);
    setOptimisticZoom((previous) => ({ ...previous, [window.id]: nextZoomed }));
    void client.toggleWindowZoom(window.id).then((result) => {
      if (result.ok) return;
      setOptimisticZoom((previous) => {
        if (!(window.id in previous)) return previous;
        const next = { ...previous };
        delete next[window.id];
        return next;
      });
      setOptimisticCurrent((previous) => (previous === window.id ? null : previous));
      actionFailed(result);
    });
  }

  function togglePin(window: WindowItem) {
    setError(null);
    void client.setWindowPinned(window.id, !window.pinned).then((result) => {
      if (!result.ok) actionFailed(result);
    });
  }

  function onPointerDown(window: WindowItem, event: ReactPointerEvent<HTMLButtonElement>) {
    lastPointerTypeRef.current = event.pointerType;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    cancelPress();
    const pointerId = event.pointerId;
    const element = event.currentTarget;
    const press = {
      windowId: window.id,
      pointerId,
      x: event.clientX,
      y: event.clientY,
      timer: 0,
      fired: false,
      element,
    };
    press.timer = globalThis.setTimeout(() => {
      const current = pressRef.current;
      if (!current || current.windowId !== window.id) return;
      current.timer = 0;
      if (!current.element.isConnected) {
        pressRef.current = null;
        return;
      }
      current.element.classList.add('is-pressing');
      current.timer = globalThis.setTimeout(() => {
        const armed = pressRef.current;
        if (!armed || armed.windowId !== window.id) return;
        armed.timer = 0;
        armed.fired = true;
        suppressClickRef.current = Date.now() + 900;
        pressRef.current = null;
        armed.element.classList.remove('is-pressing');
        togglePin(window);
      }, LONG_PRESS_FILL_MS) as unknown as number;
    }, LONG_PRESS_DELAY_MS) as unknown as number;
    pressRef.current = press;
  }

  function onPointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const press = pressRef.current;
    if (!press) return;
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    if (dx * dx + dy * dy > LONG_PRESS_SLOP_PX * LONG_PRESS_SLOP_PX) {
      cancelPress();
    }
  }

  function onPointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
    const press = pressRef.current;
    if (!press || press.pointerId !== event.pointerId) return;
    cancelPress();
  }

  function onPointerLeave() {
    if (pressRef.current) cancelPress();
  }

  function onCardClick(window: WindowItem, event: ReactMouseEvent<HTMLButtonElement>) {
    if (Date.now() < suppressClickRef.current) {
      event.preventDefault();
      suppressClickRef.current = 0;
      lastTapRef.current = null;
      return;
    }
    if (event.detail === 0) {
      lastTapRef.current = null;
      if (event.shiftKey) toggleZoom(window);
      else focusWindow(window);
      return;
    }
    const sample: TapSample = {
      id: window.id,
      time: event.timeStamp,
      x: event.clientX,
      y: event.clientY,
    };
    const double = isDoubleTap(lastTapRef.current, sample);
    lastTapRef.current = double ? null : sample;
    if (double) toggleZoom(window);
    else focusWindow(window);
  }

  function onCardKeyDown(window: WindowItem, event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.repeat) return;
    if ((event.key === 'p' || event.key === 'P') &&
        !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      togglePin(window);
    }
  }

  function onCardContextMenu(window: WindowItem, event: ReactMouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    if (lastPointerTypeRef.current === 'touch') return;
    if (Date.now() < suppressClickRef.current) return;
    suppressClickRef.current = 0;
    lastTapRef.current = null;
    togglePin(window);
  }

  const ordered = orderWindows(windows, order);
  const groups = buildGroups(ordered, t.windows.pinned);
  const statusNotice = statusMessage(snapshot.status, lang);
  const blocked = snapshot.status === 'accessibility_missing' || snapshot.status === 'unsupported';
  const locked = snapshot.status === 'locked';
  const showPinHintNow = !windows.some((window) => window.pinned);

  return (
    <div className="windows-panel" data-status={snapshot.status}>
      <div className="windows-head">
        <span className="windows-title-wrap">
          <h2 className="windows-title">{t.windows.title}</h2>
          <span className="windows-count">{windows.length}</span>
        </span>
        {showPinHintNow ? <span className="windows-hint">{t.windows.hint}</span> : null}
      </div>

      {error ? (
        <p className="windows-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="windows-scroll" role="group" aria-label={t.windows.title}>
        {statusNotice ? (
          <p className={locked ? 'windows-locked' : 'windows-empty'} role={locked ? 'status' : undefined}>
            {statusNotice}
          </p>
        ) : null}
        {!blocked && windows.length === 0 && !locked ? (
          <p className="windows-empty">{t.windows.empty}</p>
        ) : !blocked && windows.length > 0 ? (
          groups.map((group) => (
            <section
              className={'windows-group' + (group.pinned ? ' is-pinned' : '')}
              key={group.key}
              aria-label={group.label}
            >
              <h3 className="windows-group-head">
                <span>{group.label}</span>
                <span className="windows-group-count">{group.windows.length}</span>
              </h3>
              <div className="windows-grid">
                {group.windows.map((window) => {
                  const isCurrent = optimisticCurrent
                    ? window.id === optimisticCurrent
                    : window.current;
                  const isZoomed = optimisticZoom[window.id] ?? window.zoomed;
                  const location = locationLabel(window);
                  const aria = t.windows.cardAria(
                    window.title,
                    window.app,
                    location,
                    isCurrent,
                    window.pinned,
                    isZoomed,
                  );
                  return (
                    <button
                      key={window.id}
                      className={
                        'window-card' +
                        (isCurrent ? ' is-current' : '') +
                        (window.pinned ? ' is-pinned' : '')
                      }
                      type="button"
                      data-window-id={window.id}
                      aria-current={isCurrent ? 'true' : undefined}
                      aria-keyshortcuts="Shift+Enter P"
                      aria-label={aria}
                      onClick={(event) => onCardClick(window, event)}
                      onPointerDown={(event) => onPointerDown(window, event)}
                      onPointerMove={onPointerMove}
                      onPointerUp={onPointerUp}
                      onPointerCancel={onPointerUp}
                      onPointerLeave={onPointerLeave}
                      onContextMenu={(event) => onCardContextMenu(window, event)}
                      onKeyDown={(event) => onCardKeyDown(window, event)}
                    >
                      <span className="window-card-main">
                        <span className="window-card-title">{window.title || window.app}</span>
                        <span className="window-card-meta">
                          {isCurrent ? (
                            <span className="window-card-current">{t.windows.current}</span>
                          ) : null}
                          {isZoomed ? (
                            <span className="window-card-zoomed">{t.windows.zoomed}</span>
                          ) : null}
                          <span className="window-card-app">{window.app}</span>
                        </span>
                      </span>
                      {window.pinned ? <PinIcon /> : null}
                    </button>
                  );
                })}
              </div>
            </section>
          ))
        ) : null}
      </div>

    </div>
  );
}
