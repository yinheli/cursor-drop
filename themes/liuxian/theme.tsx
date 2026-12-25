import { BrandMark } from '../src/app/BrandMark';
import { ComposerTextarea } from '../src/app/ComposerTextarea';
import { Gate } from '../src/app/Gate';
import { QuickBar } from '../src/app/QuickBar';
import { ComposerTools } from '../src/app/ComposerTools';
import { HistoryControlDock } from '../src/app/HistoryControlDock';
import { TopbarControls } from '../src/app/TopbarControls';
import { useApp } from '../src/app/context';
import type { ThemeCopy, ThemeDefinition } from '../src/app/types';
import { charCount, escapeHtml } from '../src/core/client';
import {
  errorText,
  formatTime,
  type Language,
} from '../src/i18n';

import './assets/fonts.css';
import './style.css';

const CHECK =
  '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

interface Labels {
  h1: string;
  mainAria: string;
  composerLabel: string;
  placeholder: string;
  dockAria: string;
  chatAria: string;
  sendAriaIdle: string;
  sendAriaBusy: string;
  resolved: string;
  pendingStatus: string;
  failedStatus: string;
  resend: string;
  resendAria: string;
  edit: string;
  editAria: string;
  delete: string;
  deleteAria: string;
  retry: string;
  retryAria: string;
}

const labels: Record<Language, Labels> = {
  zh: {
    h1: '落字 · 流线：对话式手机输入板',
    mainAria: '落字 · 流线',
    composerLabel: '要滑到电脑光标处的一句话',
    placeholder: '写一句，滑到电脑光标…',
    dockAria: '写一句话',
    chatAria: '落字对话',
    sendAriaIdle: '落字到电脑',
    sendAriaBusy: '正在落字到电脑',
    resolved: '已落',
    pendingStatus: '正在滑向光标',
    failedStatus: '未落字',
    resend: '重发',
    resendAria: '重发这条消息',
    edit: '编辑',
    editAria: '编辑这条消息',
    delete: '删除',
    deleteAria: '删除这条消息',
    retry: '重新落字',
    retryAria: '重新落字这条消息',
  },
  en: {
    h1: 'CursorDrop · Streamline: conversational phone input',
    mainAria: 'CursorDrop · Streamline',
    composerLabel: 'A line to glide to the computer cursor',
    placeholder: 'Write a line, glide to the cursor…',
    dockAria: 'Write a message',
    chatAria: 'Drop conversation',
    sendAriaIdle: 'Drop to computer',
    sendAriaBusy: 'Dropping to computer',
    resolved: 'Dropped',
    pendingStatus: 'Gliding to cursor',
    failedStatus: 'Not dropped',
    resend: 'Resend',
    resendAria: 'Resend this message',
    edit: 'Edit',
    editAria: 'Edit this message',
    delete: 'Delete',
    deleteAria: 'Delete this message',
    retry: 'Drop again',
    retryAria: 'Drop this message again',
  },
};

const copy: Record<Language, ThemeCopy> = {
  zh: {
    idleText: '',
    idleTone: '',
    emptySend: '先写一句，再滑向电脑',
    emptySendTone: 'fail',
    emptyHistoryLoading: '正在载入记录…',
    emptyHistory: '还没有落过字。写下第一句，它会轻轻滑到电脑。',
    emptyHistoryError: '读取记录失败',
    pendingDefault: '正在滑向电脑当前光标…',
    pendingRetry: '正在重新落字…',
    pendingResend: '正在重发这一句…',
    failedPrefix: '未落字',
    invalidEmpty: '内容为空',
    invalidServer: '电脑返回了异常响应',
    invalidGeneric: '请求无效',
    authLost: '授权已失效，请重新配对',
    historyErrorMore: '加载更早失败，请重试',
    historyErrorInitial: '读取记录失败，请重试',
    soundDescription: '滑出、落入和没落时的轻提示。声音只在本机合成，像水滴落在玻璃上。',
  },
  en: {
    idleText: '',
    idleTone: '',
    emptySend: 'Write something first, then glide it over',
    emptySendTone: 'fail',
    emptyHistoryLoading: 'Loading history…',
    emptyHistory: 'Nothing dropped yet. Write your first line and watch it glide over.',
    emptyHistoryError: 'Failed to load history',
    pendingDefault: 'Gliding to the computer cursor…',
    pendingRetry: 'Dropping again…',
    pendingResend: 'Resending this message…',
    failedPrefix: 'Not dropped',
    invalidEmpty: 'Content is empty',
    invalidServer: 'The computer returned an unexpected response',
    invalidGeneric: 'Invalid request',
    authLost: 'Authorization expired. Please pair again.',
    historyErrorMore: 'Failed to load older history. Please try again.',
    historyErrorInitial: 'Failed to load history. Please try again.',
    soundDescription:
      'Gentle cues for gliding, landing, and missing. Synthesized on this device like water drops on glass.',
  },
};

function Layout() {
  const { state, draft, submit, notice, historyRef, onHistoryClick, lang, t } = useApp();
  const busy = Boolean(state.sendingClientId);
  const authorized = state.phase === 'authorized';
  const L = labels[lang];
  return (
    <>
      <a className="skip-link" href="#composer">
        {t.skipToInput}
      </a>

      <div className="stage">
        <main className="app" aria-label={L.mainAria}>
          <h1 className="sr-only">{L.h1}</h1>

          <header className="topbar">
            <div className="brand">
              <BrandMark />
              <span className="brand-name">落字</span>
            </div>
            <TopbarControls actionsClassName="top-actions" buttonClassName="sound-btn" />
          </header>

          <Gate />

          <div className="app-body" data-auth hidden={!authorized}>
            <HistoryControlDock
              className="chat stream-dock"
              tabsClassName="hc-tabs stream-tabs"
              tabClassName="hc-tab"
              indicatorClassName="hc-indicator"
              panelsClassName="hc-panels"
              historyPanelClassName="hc-history-panel stream-history"
              controlPanelClassName="hc-control-panel stream-control"
              history={
                <div
                  className="bubble-list"
                  id="history"
                  data-history
                  ref={historyRef}
                  onClick={onHistoryClick}
                ></div>
              }
            />

            {notice.text && notice.tone === 'fail' ? (
              <p
                className="notice"
                role="status"
                aria-live="polite"
                data-notice
                data-tone={notice.tone}
              >
                {notice.text}
              </p>
            ) : null}

            <QuickBar />
            <section className="dock" aria-label={L.dockAria}>
              <div className="dock-row">
                <label className="sr-only" htmlFor="composer">
                  {L.composerLabel}
                </label>
                <ComposerTextarea rows={1} placeholder={L.placeholder} />
              </div>
              <div className="dock-foot">
                <ComposerTools />
                <span className="count">
                  <span data-count>{charCount(draft)}</span> {t.charUnit}
                </span>
                <button
                  className={'send' + (busy ? ' is-sending' : '')}
                  id="sendBtn"
                  type="button"
                  disabled={busy}
                  aria-label={busy ? L.sendAriaBusy : L.sendAriaIdle}
                  onClick={submit}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="18"
                    height="18"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 19V5M6.5 10.5L12 5l5.5 5.5" />
                  </svg>
                </button>
              </div>
            </section>
          </div>
        </main>
      </div>
    </>
  );
}

const liuxianTheme: ThemeDefinition = {
  id: 'liuxian',
  soundProfile: 'flow',
  meta: {
    title: { zh: '落字 · 流线', en: 'CursorDrop · Streamline' },
    themeColor: '#e7f0ed',
    colorScheme: 'light',
  },
  copy,
  loadMoreAt: 'top',
  reverseHistory: true,
  historyMode(reason, payload) {
    if (reason === 'pending' || reason === 'delivered' || reason === 'failed') return 'end';
    if (reason === 'history') return payload.reason === 'more' ? 'more' : 'end';
    if (reason === 'authorized') return 'end';
    return 'keep';
  },
  renderHistoryItem(message, { busy, animate, lang }) {
    const L = labels[lang];
    const cls = ['bubble', 'is-' + message.status];
    if (animate) cls.push('is-new');
    let meta =
      '<time datetime="' +
      new Date(message.createdAt).toISOString() +
      '">' +
      escapeHtml(formatTime(message.createdAt, undefined, lang)) +
      '</time>';
    let body = '<p class="bubble-text">' + escapeHtml(message.text) + '</p>';
    if (message.status === 'delivered') {
      meta +=
        '<span class="sep" aria-hidden="true">·</span><span class="bubble-status">' +
        CHECK +
        escapeHtml(L.resolved) +
        '</span>' +
        '<button class="bubble-action" type="button" data-action="edit" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.editAria) +
        '">' +
        escapeHtml(L.edit) +
        '</button>' +
        '<button class="bubble-action" type="button" data-action="resend" data-id="' +
        escapeHtml(message.id) +
        '"' +
        (busy ? ' disabled' : '') +
        ' aria-label="' +
        escapeHtml(L.resendAria) +
        '">' +
        escapeHtml(L.resend) +
        '</button>' +
        '<button class="bubble-action" type="button" data-action="delete" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.deleteAria) +
        '">' +
        escapeHtml(L.delete) +
        '</button>';
    } else if (message.status === 'pending') {
      meta +=
        '<span class="sep" aria-hidden="true">·</span><span class="bubble-status">' +
        escapeHtml(L.pendingStatus) +
        '<span class="typing-dots" aria-hidden="true"><i></i><i></i><i></i></span></span>';
    } else {
      body += '<p class="bubble-error">' + escapeHtml(errorText(message, lang)) + '</p>';
      meta +=
        '<span class="sep" aria-hidden="true">·</span><span class="bubble-status">' +
        escapeHtml(L.failedStatus) +
        '</span>' +
        '<button class="bubble-action" type="button" data-action="edit" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.editAria) +
        '">' +
        escapeHtml(L.edit) +
        '</button>' +
        '<button class="bubble-action" type="button" data-action="retry" data-id="' +
        escapeHtml(message.id) +
        '"' +
        (busy ? ' disabled' : '') +
        ' aria-label="' +
        escapeHtml(L.retryAria) +
        '">' +
        escapeHtml(L.retry) +
        '</button>' +
        '<button class="bubble-action" type="button" data-action="delete" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.deleteAria) +
        '">' +
        escapeHtml(L.delete) +
        '</button>';
    }
    return (
      '<article class="' +
      cls.join(' ') +
      '" data-id="' +
      escapeHtml(message.id) +
      '" data-vitem="' +
      escapeHtml(message.id) +
      '">' +
      '<div class="bubble-main">' +
      body +
      '</div>' +
      '<div class="bubble-meta">' +
      meta +
      '</div>' +
      '</article>'
    );
  },
  Layout,
};

export default liuxianTheme;
