import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';

import {
  createClient,
  type Client,
  type ClientEventReason,
  type ClientState,
  type KeyChordPayload,
  type Message,
  type SendKeyResult,
  type SendOptions,
} from '../core/client';
import {
  QUICK_ACTIONS_MAX,
  QUICK_PROFILES_MAX,
  activeQuickProfile,
  addQuickProfile,
  createDefaultQuickProfile,
  defaultQuickActions,
  deleteQuickProfileById,
  insertTemplateText,
  newQuickProfileId,
  normalizeQuickActionOrder,
  renameQuickProfileById,
  resolveQuickText,
  selectQuickProfile,
  type QuickAction,
  type QuickActionProfile,
  type TemplateQuickAction,
} from '../core/quickActions';
import {
  captureFocus,
  createVirtualList,
  restoreFocus,
  type FocusToken,
  type VirtualList,
} from '../core/virtualList';
import { escapeHtml } from '../core/text';
import { loadComposerZoom, loadDraft, saveComposerZoom, saveDraft } from '../core/themeStorage';
import { getLanguage, setLanguage, ui, type Language } from '../i18n';

import { MessageViewer } from './MessageViewer';
import { Modal } from './Modal';
import { noticeResponds, resolveNotice, type NoticeSource } from './notices';
import { QuickBarEditor } from './QuickBarEditor';
import { RemoteKeyboard } from './RemoteKeyboard';
import { SettingsDialog } from './SettingsDialog';
import { StatsPage } from './StatsPage';
import {
  AppContext,
  type AppContextValue,
  type MessageAction,
  type ThemeEvent,
} from './context';
import { applyThemeDocument } from './themeDocument';
import { COMPOSER_MIN_MAX_HEIGHT, composerMaxHeight, getViewportHeight } from './viewport';
import {
  originFromElement,
  playRowOpenFeedback,
  prefersReducedMotion,
  type RectOrigin,
} from './motion';
import { resolveThemeCopy } from './themeCopy';
import { defaultHistoryMode, type ThemeRuntime } from './types';

const STATS_HASH = '#stats';
const DRAFT_SAVE_DELAY_MS = 200;

const SKIPPED_HISTORY_REASONS: ReadonlySet<ClientEventReason> = new Set([
  'sound',
  'themes',
  'theme',
  'suffix',
  'layout',
  'target',
  'agents',
  'windows',
]);

export function ThemeApp({ theme }: { theme: ThemeRuntime }) {
  const definition = theme.definition;
  const clientRef = useRef<Client | null>(null);
  if (!clientRef.current) {
    clientRef.current = createClient({
      themeId: theme.id,
      soundProfile: definition.soundProfile,
    });
  }
  const client = clientRef.current;

  const [lang, setLangState] = useState<Language>(() => getLanguage());
  const [version, setVersion] = useState(0);
  const [draft, setDraftState] = useState(() => loadDraft());
  const draftRef = useRef(draft);
  const draftSaveTimerRef = useRef(0);
  const draftRetryIdRef = useRef<string | null>(null);
  const [composerZoomed, setComposerZoomedState] = useState(() => loadComposerZoom());
  const composerZoomedRef = useRef(composerZoomed);
  const zoomVeilRef = useRef<HTMLDivElement | null>(null);
  const zoomVeilTimersRef = useRef<number[]>([]);
  const [noticeSource, setNoticeSource] = useState<NoticeSource>(null);
  const lastEventRef = useRef<ThemeEvent>({ seq: 0, reason: 'boot', payload: {} });
  const eventSeqRef = useRef(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsOpenRef = useRef(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const viewerIdRef = useRef<string | null>(null);
  const viewerOriginRef = useRef<RectOrigin | null>(null);
  const viewerHistoryRef = useRef<string | null>(null);
  const viewerTokenSeqRef = useRef(0);
  const viewerOpenerRef = useRef<FocusToken | null>(null);
  const pendingViewerFocusRef = useRef<FocusToken | null>(null);
  const contentsRef = useRef<HTMLDivElement>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  const statsOpenRef = useRef(false);
  const statsOpenerRef = useRef<HTMLElement | null>(null);
  const [quickProfiles, setQuickProfiles] = useState<QuickActionProfile[]>([]);
  const [quickLoading, setQuickLoading] = useState(false);
  const [quickError, setQuickError] = useState<'load' | 'save' | null>(null);
  const quickProfilesRef = useRef<QuickActionProfile[]>([]);
  const quickConfirmedRef = useRef<QuickActionProfile[]>([]);
  const quickReloadInFlightRef = useRef<Promise<void> | null>(null);
  const quickReloadSeqRef = useRef(0);
  const quickStateSeqRef = useRef(0);
  const quickMutationSeqRef = useRef(0);
  const quickWriteSeqRef = useRef(0);
  const quickSessionGenRef = useRef(0);
  const quickSyncChainRef = useRef<Promise<void>>(Promise.resolve());
  const [quickEditorOpen, setQuickEditorOpen] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const quickKeySeqRef = useRef(0);
  const animatedEventSeqRef = useRef(0);
  const animatingRef = useRef(false);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  const virtualRef = useRef<VirtualList<Message> | null>(null);
  const pendingHistoryEventRef = useRef<ThemeEvent | null>(null);

  const copy = resolveThemeCopy(definition.copy[lang], lang);
  const t = ui[lang];
  const state = client.getState();
  const activeQuickGroup = activeQuickProfile(quickProfiles);
  const activeQuickProfileId = activeQuickGroup ? activeQuickGroup.id : '';
  const quickActions = activeQuickGroup ? activeQuickGroup.actions : [];

  function changeLanguage(next: Language): void {
    setLanguage(next);
    setLangState(next);
    client.reconnectTarget();
    window.requestAnimationFrame(() => {
      if (document.querySelector('dialog[open]')) return;
      composerRef.current?.focus({ preventScroll: true });
    });
  }

  function cancelDraftSave(): void {
    if (draftSaveTimerRef.current) {
      window.clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = 0;
    }
  }

  function scheduleDraftSave(value: string): void {
    cancelDraftSave();
    if (!value) {
      saveDraft('');
      return;
    }
    draftSaveTimerRef.current = window.setTimeout(() => {
      draftSaveTimerRef.current = 0;
      saveDraft(draftRef.current);
    }, DRAFT_SAVE_DELAY_MS);
  }

  function setDraftValue(value: string): void {
    draftRef.current = value;
    setDraftState(value);
    scheduleDraftSave(value);
  }

  function restoreDraftText(text: string | null | undefined, retryClientId?: string | null): void {
    if (!text) return;
    if (!draftRef.current.trim()) {
      draftRetryIdRef.current = retryClientId ?? null;
      setDraftValue(text);
    }
  }

  // Full-screen editing is a browser-local preference. Only explicit user actions
  // (toggle or Escape) update storage; sends and auth transitions leave it untouched.
  function setComposerZoomed(next: boolean): void {
    if (composerZoomedRef.current === next) return;
    composerZoomedRef.current = next;
    setComposerZoomedState(next);
    saveComposerZoom(next);
  }

  function clearZoomVeil(): void {
    for (const timer of zoomVeilTimersRef.current) window.clearTimeout(timer);
    zoomVeilTimersRef.current = [];
    const veil = zoomVeilRef.current;
    if (veil) veil.classList.remove('is-in', 'is-out');
  }

  function ensureZoomVeil(): HTMLDivElement {
    let veil = zoomVeilRef.current;
    if (!veil) {
      veil = document.createElement('div');
      veil.className = 'zoom-veil';
      veil.setAttribute('aria-hidden', 'true');
      document.body.appendChild(veil);
      zoomVeilRef.current = veil;
    }
    return veil;
  }

  function zoomVeilColor(): string {
    try {
      const color = window.getComputedStyle(document.body).backgroundColor;
      if (color && color !== 'transparent' && !/^rgba\(0, 0, 0, 0\)$/.test(color)) return color;
    } catch {}
    return '#f7f4ec';
  }

  // Layout switching reflows the whole editor (expensive with a long draft), so the swap
  // happens while an opaque, theme-colored veil covers the viewport. Only the lightweight
  // veil animates; the editor/page content is never moved, clipped or scaled.
  function runComposerZoomTransition(next: boolean): void {
    if (composerZoomedRef.current === next) return;
    clearZoomVeil();
    if (prefersReducedMotion()) {
      setComposerZoomed(next);
      return;
    }
    const veil = ensureZoomVeil();
    veil.style.backgroundColor = zoomVeilColor();
    veil.classList.add('is-in');
    const timers = zoomVeilTimersRef.current;
    timers.push(
      window.setTimeout(() => {
        setComposerZoomed(next);
        // Let the new layout paint underneath the opaque veil before revealing it.
        timers.push(
          window.setTimeout(() => {
            veil.classList.remove('is-in');
            veil.classList.add('is-out');
            timers.push(
              window.setTimeout(() => {
                veil.classList.remove('is-out');
                zoomVeilTimersRef.current = [];
              }, 140),
            );
          }, 32),
        );
      }, 70),
    );
  }

  function toggleComposerZoom(): void {
    runComposerZoomTransition(!composerZoomedRef.current);
  }

  function growComposer(): void {
    const el = composerRef.current;
    if (!el) return;
    if (composerZoomedRef.current) {
      el.style.height = '';
      return;
    }
    el.style.height = 'auto';
    const next = Math.max(el.scrollHeight, 0);
    let height = Math.min(next, composerMaxHeight(getViewportHeight()));
    el.style.height = height + 'px';
    // The 80% cap is a ceiling, not a reason to push the send controls out of reach:
    // if the grown composer would move the send button past the app's visible box, give
    // back just enough height so the footer stays reachable while typing.
    const app = el.closest('.app') as HTMLElement | null;
    const send = el.parentElement?.querySelector<HTMLElement>('#sendBtn') ?? document.getElementById('sendBtn');
    if (app && send && el.offsetParent !== null) {
      const appRect = app.getBoundingClientRect();
      const sendRect = send.getBoundingClientRect();
      if (sendRect.width > 0 && app.clientHeight > 0) {
        const scrollTop = app.scrollHeight > app.clientHeight ? app.scrollTop : 0;
        const overflow = sendRect.bottom - appRect.top + scrollTop - app.clientHeight;
        if (overflow > 0) {
          height = Math.max(COMPOSER_MIN_MAX_HEIGHT, height - Math.ceil(overflow) - 1);
          el.style.height = height + 'px';
        }
      }
    }
  }

  function revealComposer(): void {
    const el = composerRef.current;
    if (!el || composerZoomedRef.current) return;
    let scroller = el.parentElement;
    while (scroller && scroller !== document.body && scroller !== document.documentElement) {
      const style = window.getComputedStyle(scroller);
      if (/(auto|scroll)/.test(style.overflowY)) {
        const elRect = el.getBoundingClientRect();
        const boxRect = scroller.getBoundingClientRect();
        const margin = 8;
        if (elRect.top < boxRect.top + margin) {
          scroller.scrollTop -= boxRect.top + margin - elRect.top;
        } else if (elRect.bottom > boxRect.bottom - margin) {
          scroller.scrollTop += elRect.bottom - boxRect.bottom + margin;
        }
        return;
      }
      scroller = scroller.parentElement;
    }
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function submit(): void {
    const state = client.getState();
    if (state.phase !== 'authorized' || state.sendingClientId) return;
    const text = draftRef.current.trim();
    if (!text) {
      setNoticeSource({ kind: 'emptySend' });
      composerRef.current?.focus();
      return;
    }
    setDraftValue('');
    composerRef.current?.focus({ preventScroll: true });
    const options: SendOptions = { after: 'send' };
    if (draftRetryIdRef.current) options.clientId = draftRetryIdRef.current;
    draftRetryIdRef.current = null;
    void client.send(text, options);
  }

  function onDraftChange(value: string): void {
    draftRetryIdRef.current = null;
    setDraftValue(value);
  }

  function setViewerIdValue(id: string | null): void {
    viewerIdRef.current = id;
    setViewerId(id);
  }

  function stripViewerHistoryMarker(): void {
    const current = window.history.state;
    if (!current || typeof current !== 'object' || !('cursordropViewer' in current)) return;
    const next = { ...current };
    delete (next as { cursordropViewer?: unknown }).cursordropViewer;
    try {
      window.history.replaceState(next, '');
    } catch {}
  }

  function rememberViewerOpener(): FocusToken | null {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) return null;
    if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) {
      active.blur();
    }
    const inside = active.closest<HTMLElement>('[data-history]');
    if (!inside || inside === active) return null;
    const token = captureFocus();
    return token && (token.action || token.vitem) ? token : null;
  }

  function openMessageViewer(id: string, origin?: RectOrigin | null): void {
    if (viewerIdRef.current) return;
    viewerOriginRef.current = origin ?? null;
    viewerOpenerRef.current = rememberViewerOpener();
    pendingViewerFocusRef.current = null;
    try {
      window.getSelection()?.removeAllRanges();
    } catch {}
    const base =
      window.history.state && typeof window.history.state === 'object'
        ? window.history.state
        : {};
    const token = Date.now().toString(36) + '-' + ++viewerTokenSeqRef.current;
    let pushed = false;
    try {
      window.history.pushState({ ...base, cursordropViewer: token }, '');
      pushed = true;
    } catch {}
    viewerHistoryRef.current = pushed ? token : null;
    setViewerIdValue(id);
  }

  // Restores the opener after React commits the removal of `.contents`' inert attribute,
  // re-querying by id so a virtual-list repaint while the viewer was open cannot detach it.
  function queueViewerOpenerRestore(): void {
    pendingViewerFocusRef.current = viewerOpenerRef.current;
    viewerOpenerRef.current = null;
  }

  function closeViewerFromHistory(): void {
    viewerHistoryRef.current = null;
    viewerOriginRef.current = null;
    queueViewerOpenerRestore();
    setViewerIdValue(null);
  }

  function closeMessageViewer(): void {
    if (!viewerIdRef.current) return;
    viewerOriginRef.current = null;
    setViewerIdValue(null);
    try {
      window.getSelection()?.removeAllRanges();
    } catch {}
    const shouldGoBack = viewerHistoryRef.current !== null;
    viewerHistoryRef.current = null;
    queueViewerOpenerRestore();
    if (shouldGoBack) {
      try {
        window.history.back();
      } catch {}
    }
  }

  function messageAction(action: MessageAction, message: Message): void {
    const fromViewer = viewerIdRef.current !== null;
    const viewerBody = fromViewer ? document.querySelector<HTMLElement>('.msg-viewer-body') : null;
    const viewerScrollTop = viewerBody ? viewerBody.scrollTop : null;
    if (action === 'edit') {
      draftRetryIdRef.current = null;
      setDraftValue(message.text);
      if (fromViewer) {
        viewerOpenerRef.current = null;
        pendingViewerFocusRef.current = null;
        closeMessageViewer();
        // `.contents` is inert while the viewer is open; drop it before focusing the
        // composer so the mobile keyboard can open from this same user gesture.
        contentsRef.current?.removeAttribute('inert');
        runComposerZoomTransition(true);
      }
      const composer = composerRef.current;
      if (composer) {
        composer.focus({ preventScroll: true });
        window.requestAnimationFrame(() => {
          if (document.activeElement !== composer) composer.focus({ preventScroll: true });
          const end = composer.value.length;
          try {
            composer.setSelectionRange(end, end);
          } catch {}
          if (!composerZoomedRef.current) revealComposer();
          if (viewerScrollTop !== null) {
            composer.scrollTop = viewerScrollTop;
            window.requestAnimationFrame(() => {
              if (viewerScrollTop !== null && document.activeElement === composer) {
                composer.scrollTop = viewerScrollTop;
              }
            });
          }
        });
      }
      return;
    }
    if (client.getState().sendingClientId) return;
    const sendOptions: SendOptions = { after: action };
    if (action === 'retry' && message.retrySameClient && message.retryClientId) {
      sendOptions.clientId = message.retryClientId;
    }
    if (fromViewer) closeMessageViewer();
    void client.send(message.text, sendOptions);
  }

  function renderHistory(state: ClientState, event: ThemeEvent): void {
    const virtual = virtualRef.current;
    const historyEl = historyRef.current;
    if (!virtual || !historyEl) return;
    if (SKIPPED_HISTORY_REASONS.has(event.reason)) return;
    if (!historyEl.getClientRects().length) {
      pendingHistoryEventRef.current = event;
      return;
    }
    pendingHistoryEventRef.current = null;
    const payload = event.payload || {};
    const token = captureFocus();
    const busy = Boolean(state.sendingClientId);
    const currentCopy = resolveThemeCopy(definition.copy[lang], lang);
    const labels = ui[lang].history;

    if (state.historyStatus === 'error' && !state.messages.length) {
      virtual.clear();
      historyEl.innerHTML =
        '<div class="empty-state">' +
        '<p>' +
        escapeHtml(currentCopy.emptyHistoryError) +
        '</p>' +
        '<button class="load-more" type="button" data-action="reload-history">' +
        escapeHtml(labels.reload) +
        '</button>' +
        '</div>';
      restoreFocus(token);
      return;
    }
    if (!state.messages.length) {
      virtual.clear();
      const loading = state.historyStatus === 'loading';
      const text = loading ? currentCopy.emptyHistoryLoading : currentCopy.emptyHistory;
      historyEl.innerHTML =
        '<p class="empty-state"' +
        (loading ? ' data-loading' : '') +
        '>' +
        escapeHtml(text) +
        '</p>';
      restoreFocus(token);
      return;
    }

    const animateClientId =
      payload && payload.message && typeof payload.message === 'object'
        ? (payload.message as Message).clientId
        : null;
    const eventSeq = event && typeof event.seq === 'number' ? event.seq : 0;
    // Entrance animations belong to the event paint that created the row. Virtual-list
    // scroll repaints happen later and must not re-add `is-new` (which restarts the CSS
    // animation and makes the newest bubble jitter every time it scrolls into view).
    const shouldAnimate =
      Boolean(animateClientId) && eventSeq !== 0 && animatedEventSeqRef.current !== eventSeq;
    const mode = definition.historyMode
      ? definition.historyMode(event.reason, payload)
      : defaultHistoryMode(event.reason, payload);
    const items = definition.reverseHistory ? state.messages.slice().reverse() : state.messages;

    animatingRef.current = shouldAnimate;
    try {
      virtual.render({
        items,
        hasMore: state.hasMore,
        loadingMore: state.loadingMore,
        mode,
        keyOf: (message) => message.id,
        renderItem: (message) =>
          definition.renderHistoryItem(message, {
            busy,
            animate:
              animatingRef.current &&
              Boolean(animateClientId && message.clientId === animateClientId),
            lang,
          }),
      });
    } finally {
      animatingRef.current = false;
      if (shouldAnimate) animatedEventSeqRef.current = eventSeq;
    }
    restoreFocus(token);
  }

  function onHistoryClick(event: ReactMouseEvent<HTMLElement>): void {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    const btn = target.closest('[data-action]') as HTMLButtonElement | null;
    if (btn) {
      if (btn.disabled) return;
      const action = btn.dataset.action;
      const state = client.getState();
      if (action === 'delete') {
        const message = state.messages.find((m) => m.id === btn.dataset.id);
        if (!message || message.status === 'pending' || message.id.indexOf('local:') === 0) return;
        setDeleteId(message.id);
        return;
      }
      if (action === 'edit' || action === 'resend' || action === 'retry') {
        const message = state.messages.find((m) => m.id === btn.dataset.id);
        if (!message) return;
        messageAction(action, message);
        return;
      }
      if (action === 'more') {
        void client.loadMore();
      } else if (action === 'reload-history') {
        void client.reloadHistory();
      }
      return;
    }
    // Assistive tech activates focusable rows with a synthetic click (detail 0).
    if (event.detail === 0) {
      const item = target.closest<HTMLElement>('[data-vitem]');
      const id = item && (item.dataset.vitem || item.dataset.id);
      if (id) {
        const origin = originFromElement(item);
        playRowOpenFeedback(item);
        openMessageViewer(id, origin);
      }
    }
  }

  useLayoutEffect(() => {
    const unsubscribe = client.subscribe((state, reason, payload) => {
      eventSeqRef.current += 1;
      lastEventRef.current = { seq: eventSeqRef.current, reason, payload };
      if (noticeResponds(reason, payload)) {
        setNoticeSource({ kind: 'event', reason, payload });
      }

      if (reason === 'failed') {
        if (payload.after === 'send' && payload.message) {
          const message = payload.message;
          restoreDraftText(
            message.text,
            message.retrySameClient ? message.retryClientId : null,
          );
        }
      } else if (reason === 'invalid') {
        if (payload.after === 'send') restoreDraftText(payload.text as string | null);
      } else if (reason === 'authLost') {
        restoreDraftText(payload.text as string | null);
      }

      if (state.phase !== 'authorized') {
        if (settingsOpenRef.current) {
          settingsOpenRef.current = false;
          setSettingsOpen(false);
        }
        setDeleteId(null);
        setQuickEditorOpen(false);
        quickReloadSeqRef.current += 1;
        quickSessionGenRef.current += 1;
        quickMutationSeqRef.current += 1;
        quickWriteSeqRef.current += 1;
        quickReloadInFlightRef.current = null;
        quickSyncChainRef.current = Promise.resolve();
        quickConfirmedRef.current = [];
        setQuickLoading(false);
        setQuickError(null);
        if (quickProfilesRef.current.length > 0) {
          quickProfilesRef.current = [];
          setQuickProfiles([]);
        }
        if (viewerIdRef.current) {
          viewerIdRef.current = null;
          viewerOriginRef.current = null;
          viewerHistoryRef.current = null;
          viewerOpenerRef.current = null;
          pendingViewerFocusRef.current = null;
          stripViewerHistoryMarker();
          setViewerId(null);
        }
        quickKeySeqRef.current += 1;
      } else if (reason === 'authorized') {
        void reloadQuickProfiles();
      }
      setVersion((value) => value + 1);
      syncStatsRoute();
    });
    client.start();
    syncStatsRoute();
    document.body.dataset.ready = 'true';
    return () => {
      unsubscribe();
      delete document.body.dataset.ready;
    };
  }, [client, definition]);

  useEffect(() => {
    applyThemeDocument(theme.meta, lang);
  }, [theme, lang]);

  useEffect(() => {
    const flushDraftSave = () => {
      if (!draftSaveTimerRef.current) return;
      cancelDraftSave();
      saveDraft(draftRef.current);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushDraftSave();
    };
    window.addEventListener('pagehide', flushDraftSave);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushDraftSave);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      flushDraftSave();
    };
  }, []);

  useEffect(() => {
    stripViewerHistoryMarker();
  }, []);

  useEffect(() => {
    const onRouteChange = () => {
      if (viewerIdRef.current) {
        const current = window.history.state as { cursordropViewer?: unknown } | null;
        if (!current || current.cursordropViewer !== viewerHistoryRef.current) {
          closeViewerFromHistory();
        }
      }
      syncStatsRoute();
    };
    window.addEventListener('popstate', onRouteChange);
    window.addEventListener('hashchange', onRouteChange);
    return () => {
      window.removeEventListener('popstate', onRouteChange);
      window.removeEventListener('hashchange', onRouteChange);
    };
  }, [client]);

  useEffect(() => {
    if (viewerId !== null) return;
    const token = pendingViewerFocusRef.current;
    if (!token) return;
    pendingViewerFocusRef.current = null;
    restoreFocus(token);
  }, [viewerId, version]);

  useEffect(() => {
    if (!viewerId || state.phase !== 'authorized') return;
    if (state.messages.some((m) => m.id === viewerId)) return;
    closeMessageViewer();
  }, [version, viewerId]);

  useLayoutEffect(() => {
    const el = historyRef.current;
    if (!el) return;
    const virtual = createVirtualList<Message>({
      scroller: el,
      loadMoreAt: definition.loadMoreAt,
      onLoadMore: () => {
        const state = client.getState();
        if (state.hasMore && !state.loadingMore) void client.loadMore();
      },
    });
    virtualRef.current = virtual;
    renderHistory(client.getState(), { seq: 0, reason: 'boot', payload: {} });
    return () => {
      virtual.destroy();
      virtualRef.current = null;
    };
  }, [client, definition]);

  useLayoutEffect(() => {
    if (virtualRef.current) renderHistory(client.getState(), lastEventRef.current);
  }, [version, client, definition]);

  // Re-render already-mounted history strings (dates, errors, load-more labels) on language change.
  useLayoutEffect(() => {
    if (virtualRef.current) {
      renderHistory(client.getState(), { seq: 0, reason: 'boot', payload: {} });
    }
  }, [lang, client, definition]);

  useLayoutEffect(() => {
    growComposer();
  }, [
    draft,
    lang,
    state.phase,
    state.sendSuffix,
    state.platform,
    composerZoomed,
  ]);

  useLayoutEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    if (!composerZoomed) revealComposer();
    el.focus({ preventScroll: true });
  }, [composerZoomed]);

  useEffect(() => {
    return () => {
      for (const timer of zoomVeilTimersRef.current) window.clearTimeout(timer);
      zoomVeilTimersRef.current = [];
      zoomVeilRef.current?.remove();
      zoomVeilRef.current = null;
    };
  }, []);

  // Focus the composer as soon as the input is available (including after a theme-switch reload)
  // so the mobile keyboard/IME stays ready.
  useEffect(() => {
    if (state.phase !== 'authorized') return;
    const frame = window.requestAnimationFrame(() => {
      const el = composerRef.current;
      if (!el || !el.offsetParent) return;
      if (document.querySelector('dialog[open]')) return;
      el.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [state.phase]);

  useEffect(() => {
    if (!composerZoomed || state.phase !== 'authorized') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (viewerIdRef.current) return;
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault();
      runComposerZoomTransition(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [composerZoomed, state.phase]);

  useEffect(() => {
    let frame = 0;
    let timer = 0;
    const run = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        growComposer();
        if (document.activeElement === composerRef.current) revealComposer();
      });
    };
    const onResize = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
      if (timer) window.clearTimeout(timer);
      // Wait for the keyboard animation to settle before touching textarea height or scroll.
      timer = window.setTimeout(() => {
        timer = 0;
        run();
      }, 90);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('cursordrop:viewport', onResize);
    if (document.fonts && document.fonts.ready) void document.fonts.ready.then(onResize);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      if (timer) window.clearTimeout(timer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('cursordrop:viewport', onResize);
    };
  }, []);

  function openSettings(): void {
    settingsOpenRef.current = true;
    setSettingsOpen(true);
    if (client.getState().phase === 'authorized') void client.loadThemes();
  }

  function closeSettings(): void {
    settingsOpenRef.current = false;
    setSettingsOpen(false);
  }

  function closeDelete(): void {
    setDeleteId(null);
  }

  function confirmDelete(): void {
    const id = deleteId;
    setDeleteId(null);
    if (id) void client.deleteMessage(id);
  }

  function applyQuickProfiles(next: QuickActionProfile[]): void {
    quickStateSeqRef.current += 1;
    quickProfilesRef.current = next;
    setQuickProfiles(next);
  }

  function setConfirmedQuickProfiles(next: QuickActionProfile[]): void {
    quickConfirmedRef.current = next;
    applyQuickProfiles(next);
  }

  function showQuickError(kind: 'load' | 'save'): void {
    setQuickError(kind);
    setNoticeSource({ kind: kind === 'load' ? 'quickLoadError' : 'quickStorageError' });
  }

  function clearQuickNotice(): void {
    setQuickError(null);
    setNoticeSource((current) =>
      current && (current.kind === 'quickStorageError' || current.kind === 'quickLoadError')
        ? null
        : current,
    );
  }

  function enqueueQuickSync<T>(task: () => Promise<T>): Promise<T> {
    const next = quickSyncChainRef.current.then(task, task);
    quickSyncChainRef.current = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  function reloadQuickProfiles(): Promise<void> {
    if (client.getState().phase !== 'authorized') return Promise.resolve();
    if (quickReloadInFlightRef.current) return quickReloadInFlightRef.current;
    // Existing profiles stay usable while the editor's open-refresh runs; only an empty
    // state needs the blocking loading row.
    if (quickProfilesRef.current.length === 0) setQuickLoading(true);
    const loadSeq = ++quickReloadSeqRef.current;
    const gen = quickSessionGenRef.current;
    let promise: Promise<void>;
    promise = enqueueQuickSync(async () => {
      try {
        if (gen !== quickSessionGenRef.current || loadSeq !== quickReloadSeqRef.current) return;
        const stateSeq = quickStateSeqRef.current;
        const result = await client.loadQuickActions();
        if (gen !== quickSessionGenRef.current || loadSeq !== quickReloadSeqRef.current) return;
        if (!result.ok) {
          if (result.reason === 'stale' || result.reason === 'unauthorized') return;
          if (stateSeq === quickStateSeqRef.current) showQuickError('load');
          return;
        }
        if (stateSeq !== quickStateSeqRef.current) return;
        let profiles = result.profiles;
        if (profiles.length === 0) {
          const seed = createDefaultQuickProfile(getLanguage());
          const seeded = await client.saveQuickActions([seed]);
          if (gen !== quickSessionGenRef.current || loadSeq !== quickReloadSeqRef.current) return;
          if (!seeded.ok) {
            if (seeded.reason !== 'stale' && seeded.reason !== 'unauthorized') {
              if (stateSeq === quickStateSeqRef.current) showQuickError('save');
            }
            return;
          }
          if (stateSeq !== quickStateSeqRef.current) return;
          profiles = seeded.profiles;
        }
        setConfirmedQuickProfiles(profiles);
        clearQuickNotice();
      } finally {
        if (loadSeq === quickReloadSeqRef.current) setQuickLoading(false);
      }
    }).finally(() => {
      if (quickReloadInFlightRef.current === promise) quickReloadInFlightRef.current = null;
    });
    quickReloadInFlightRef.current = promise;
    return promise;
  }

  function persistQuickProfiles(next: QuickActionProfile[]): Promise<boolean> {
    const optimistic = next.slice(0, QUICK_PROFILES_MAX).map((profile) => ({
      ...profile,
      actions: normalizeQuickActionOrder(profile.actions).slice(0, QUICK_ACTIONS_MAX),
    }));
    quickMutationSeqRef.current += 1;
    const mutationSeq = quickMutationSeqRef.current;
    applyQuickProfiles(optimistic);
    const writeSeq = ++quickWriteSeqRef.current;
    const gen = quickSessionGenRef.current;
    return enqueueQuickSync(async () => {
      if (gen !== quickSessionGenRef.current) return false;
      const result = await client.saveQuickActions(optimistic);
      if (gen !== quickSessionGenRef.current) return false;
      if (!result.ok) {
        if (result.reason === 'stale' || result.reason === 'unauthorized') return false;
        if (writeSeq === quickWriteSeqRef.current) {
          applyQuickProfiles(quickConfirmedRef.current);
          showQuickError('save');
        }
        return false;
      }
      quickConfirmedRef.current = result.profiles;
      if (writeSeq === quickWriteSeqRef.current && mutationSeq === quickMutationSeqRef.current) {
        applyQuickProfiles(result.profiles);
      }
      if (writeSeq === quickWriteSeqRef.current) clearQuickNotice();
      return true;
    });
  }

  function storeQuickActions(next: QuickAction[]): void {
    const profiles = quickProfilesRef.current;
    const active = activeQuickProfile(profiles);
    if (!active) return;
    const normalized = normalizeQuickActionOrder(next).slice(0, QUICK_ACTIONS_MAX);
    void persistQuickProfiles(
      profiles.map((profile) =>
        profile.id === active.id ? { ...profile, actions: normalized } : profile,
      ),
    );
  }

  function resetQuickActions(): void {
    if (!activeQuickProfile(quickProfilesRef.current)) return;
    storeQuickActions(defaultQuickActions());
  }

  function switchQuickProfile(id: string): void {
    const profiles = quickProfilesRef.current;
    if (activeQuickProfile(profiles)?.id === id) return;
    const next = selectQuickProfile(profiles, id);
    if (!next) return;
    client.play('tap');
    void persistQuickProfiles(next);
  }

  function createQuickProfile(): void {
    const next = addQuickProfile(
      quickProfilesRef.current,
      newQuickProfileId(),
      getLanguage(),
    );
    if (!next) return;
    void persistQuickProfiles(next);
  }

  function renameQuickProfile(id: string, name: string): void {
    const next = renameQuickProfileById(quickProfilesRef.current, id, name);
    if (!next) return;
    void persistQuickProfiles(next);
  }

  function deleteQuickProfile(id: string): void {
    const next = deleteQuickProfileById(quickProfilesRef.current, id);
    if (!next) return;
    void persistQuickProfiles(next);
  }

  function openQuickEditor(): void {
    setQuickEditorOpen(true);
    void reloadQuickProfiles();
  }

  function closeQuickEditor(): void {
    setQuickEditorOpen(false);
  }

  function sendKeyChord(
    combo: KeyChordPayload,
    glyph: string,
    options?: { quiet?: boolean },
  ): Promise<SendKeyResult> {
    if (client.getState().phase !== 'authorized') {
      return Promise.resolve({ ok: false, reason: 'unauthorized', code: 'unauthorized' });
    }
    const quiet = options?.quiet === true;
    const seq = ++quickKeySeqRef.current;
    if (!quiet) client.play('tap');
    return client.sendKey(combo).then((result) => {
      if (result.ok) {
        if (!quiet && seq === quickKeySeqRef.current) {
          setNoticeSource({ kind: 'quickKey', ok: true, glyph });
          client.play('delivered');
        }
        return result;
      }
      const code = result.code || result.reason || 'internal';
      if (code === 'unauthorized' || code === 'stale') return result;
      setNoticeSource({ kind: 'quickKey', ok: false, glyph, code });
      client.play('failed');
      return result;
    });
  }

  function sendQuickAction(combo: KeyChordPayload, glyph: string): void {
    void sendKeyChord(combo, glyph);
  }

  function openKeyboard(): void {
    if (client.getState().phase !== 'authorized') return;
    composerRef.current?.blur();
    setKeyboardOpen(true);
  }

  function closeKeyboard(): void {
    setKeyboardOpen(false);
  }

  useEffect(() => {
    if (state.phase !== 'authorized' && keyboardOpen) setKeyboardOpen(false);
  }, [state.phase, keyboardOpen]);

  function insertTemplate(action: TemplateQuickAction): void {
    const content = resolveQuickText(action.content, lang);
    if (!content) return;
    draftRetryIdRef.current = null;
    const composer = composerRef.current;
    const current = draftRef.current;
    const start = composer ? composer.selectionStart : current.length;
    const end = composer ? composer.selectionEnd : current.length;
    const { text, caret } = insertTemplateText(current, content, start, end);
    setDraftValue(text);
    setNoticeSource(null);
    client.play('tap');
    if (composer) {
      composer.focus({ preventScroll: true });
      window.requestAnimationFrame(() => {
        try {
          composer.setSelectionRange(caret, caret);
        } catch {}
        revealComposer();
      });
    }
  }

  function reportControlError(code: string | null, detail: string | null = null): void {
    if (!code) {
      setNoticeSource((current) => (current && current.kind === 'control' ? null : current));
      return;
    }
    setNoticeSource({ kind: 'control', code, detail });
  }

  function restoreStatsFocus(): void {
    const opener = statsOpenerRef.current;
    statsOpenerRef.current = null;
    window.requestAnimationFrame(() => {
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    });
  }

  // Hash route keeps #stats open across refresh when authorized.
  function syncStatsRoute(): void {
    const wantsStats = window.location.hash === STATS_HASH;
    const phase = client.getState().phase;
    if (wantsStats && phase === 'authorized') {
      if (!statsOpenRef.current) {
        statsOpenerRef.current =
          document.querySelector<HTMLElement>('[data-stats-entry]') ?? statsOpenerRef.current;
        statsOpenRef.current = true;
        setStatsOpen(true);
      }
      return;
    }
    if (statsOpenRef.current) {
      const restore = phase === 'authorized';
      statsOpenRef.current = false;
      setStatsOpen(false);
      if (restore) restoreStatsFocus();
      else statsOpenerRef.current = null;
    }
    if (wantsStats && phase !== 'boot' && phase !== 'authorized') {
      try {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch {}
    }
  }

  function openStats(): void {
    if (client.getState().phase !== 'authorized' || statsOpenRef.current) return;
    const active = document.activeElement;
    statsOpenerRef.current = active instanceof HTMLElement ? active : null;
    if (active instanceof HTMLElement) active.blur();
    const target = window.location.pathname + window.location.search + STATS_HASH;
    let pushed = false;
    try {
      const current = window.history.state;
      const base = current && typeof current === 'object' ? current : {};
      window.history.pushState({ ...base, cursordropStats: true }, '', target);
      pushed = true;
    } catch {}
    if (!pushed) {
      try {
        window.location.hash = STATS_HASH.slice(1);
      } catch {}
    }
    statsOpenRef.current = true;
    setStatsOpen(true);
  }

  function closeStats(): void {
    if (!statsOpenRef.current) return;
    const atStatsHash = window.location.hash === STATS_HASH;
    const state = window.history.state as { cursordropStats?: boolean } | null;
    const canGoBack = atStatsHash && Boolean(state && state.cursordropStats);
    statsOpenRef.current = false;
    setStatsOpen(false);
    restoreStatsFocus();
    if (canGoBack) {
      try {
        window.history.back();
        return;
      } catch {}
    }
    if (atStatsHash) {
      try {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch {}
    }
  }

  function refreshHistory(): void {
    const virtual = virtualRef.current;
    const historyEl = historyRef.current;
    if (!virtual || !historyEl || !historyEl.getClientRects().length) return;
    const event: ThemeEvent = pendingHistoryEventRef.current ?? {
      seq: 0,
      reason: 'boot',
      payload: {},
    };
    pendingHistoryEventRef.current = null;
    renderHistory(client.getState(), event);
  }

  const notice = resolveNotice(noticeSource, copy, lang);
  const viewerMessage = viewerId
    ? state.messages.find((message) => message.id === viewerId) ?? null
    : null;
  const value: AppContextValue = {
    lang,
    t,
    copy,
    setLanguage: changeLanguage,
    client,
    state,
    version,
    notice,
    draft,
    setDraft: onDraftChange,
    getDraft: () => draftRef.current,
    composerRef,
    composerZoomed,
    toggleComposerZoom,
    submit,
    historyRef,
    onHistoryClick,
    viewerMessage,
    viewerOrigin: viewerOriginRef.current,
    openMessageViewer,
    closeMessageViewer,
    messageAction,
    refreshHistory,
    reportControlError,
    openStats,
    lastEvent: lastEventRef.current,
    settingsOpen,
    openSettings,
    closeSettings,
    platform: state.platform,
    quickProfiles,
    activeQuickProfileId,
    quickActions,
    quickLoading,
    quickActionsError: quickError,
    quickEditorOpen,
    openQuickEditor,
    closeQuickEditor,
    keyboardOpen,
    openKeyboard,
    closeKeyboard,
    sendKeyChord,
    saveQuickActions: storeQuickActions,
    resetQuickActions,
    switchQuickProfile,
    createQuickProfile,
    renameQuickProfile,
    deleteQuickProfile,
    sendQuickAction,
    insertTemplate,
  };

  const Layout = definition.Layout;

  return (
    <AppContext.Provider value={value}>
      <div
        className="contents"
        ref={contentsRef}
        data-composer-zoom={composerZoomed && state.phase === 'authorized' ? 'true' : undefined}
        inert={statsOpen || viewerId !== null ? true : undefined}
      >
        <Layout />
        <SettingsDialog />
        <QuickBarEditor />
        <RemoteKeyboard />
        <Modal
          open={deleteId !== null}
          id="deleteDialog"
          className="modal delete-dialog"
          onClose={closeDelete}
        >
          <div className="modal-panel delete-panel">
            <header className="modal-head">
              <div>
                <h2 id="deleteTitle">{t.history.deleteTitle}</h2>
              </div>
              <button
                className="close-btn"
                type="button"
                aria-label={t.history.deleteCloseAria}
                onClick={closeDelete}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </header>
            <p className="modal-desc">{t.history.deleteDesc}</p>
            <div className="delete-actions">
              <button
                className="delete-cancel"
                type="button"
                data-delete-cancel
                onClick={closeDelete}
              >
                {t.history.deleteCancel}
              </button>
              <button
                className="delete-confirm"
                type="button"
                data-delete-confirm
                onClick={confirmDelete}
              >
                {t.history.deleteConfirm}
              </button>
            </div>
          </div>
        </Modal>
      </div>
      <MessageViewer />
      <StatsPage open={statsOpen} onClose={closeStats} />
    </AppContext.Provider>
  );
}
