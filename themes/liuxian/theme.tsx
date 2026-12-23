import { BrandMark } from '../src/app/BrandMark';
import { ComposerTextarea } from '../src/app/ComposerTextarea';
import { Gate } from '../src/app/Gate';
import { QuickBar } from '../src/app/QuickBar';
import { SendSuffixControl } from '../src/app/SendSuffixControl';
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
    emptySendTone: '',
    emptyHistoryLoading: '正在载入记录…',
    emptyHistory: '还没有落过字。写下第一句，它会轻轻滑到电脑。',
    emptyHistoryError: '读取记录失败',
    pendingDefault: '正在滑向电脑当前光标…',
    pendingRetry: '正在重新落字…',
    pendingResend: '正在重发这一句…',
    deliveredPrefix: '已落字',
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
    emptySendTone: '',
    emptyHistoryLoading: 'Loading history…',
    emptyHistory: 'Nothing dropped yet. Write your first line and watch it glide over.',
    emptyHistoryError: 'Failed to load history',
    pendingDefault: 'Gliding to the computer cursor…',
    pendingRetry: 'Dropping again…',
    pendingResend: 'Resending this message…',
    deliveredPrefix: 'Dropped',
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
      <svg
        className="ambient"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id="flow-light" cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="#ffffff" stopOpacity=".82" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="flow-coral" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor="#e96b48" stopOpacity=".16" />
            <stop offset="1" stopColor="#e96b48" stopOpacity="0" />
          </linearGradient>
        </defs>
        <circle cx="1120" cy="90" r="360" fill="url(#flow-light)" />
        <circle cx="120" cy="810" r="310" fill="url(#flow-coral)" />
        <g fill="none" strokeLinecap="round">
          <path
            d="M-140 690 C 160 470, 420 850, 770 610 S 1220 280, 1600 430"
            stroke="#4d958c"
            strokeOpacity=".2"
            strokeWidth="1.4"
          />
          <path
            d="M-140 726 C 180 506, 440 886, 790 646 S 1240 316, 1600 466"
            stroke="#4d958c"
            strokeOpacity=".12"
            strokeWidth="1.2"
          />
          <path
            d="M-120 -60 C 250 160, 480 -30, 860 140 S 1320 270, 1580 70"
            stroke="#ffffff"
            strokeOpacity=".52"
            strokeWidth="46"
          />
          <path
            d="M-120 120 C 260 290, 560 60, 920 230 S 1330 380, 1580 200"
            stroke="#ffffff"
            strokeOpacity=".28"
            strokeWidth="16"
          />
          <path
            d="M760 960 C 900 780, 1100 800, 1210 640 S 1410 440, 1560 460"
            stroke="#e96b48"
            strokeOpacity=".2"
            strokeWidth="1.4"
          />
        </g>
      </svg>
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
            <section className="chat" aria-label={L.chatAria}>
              <div
                className="bubble-list"
                id="history"
                data-history
                ref={historyRef}
                onClick={onHistoryClick}
              ></div>
            </section>

            <p className="notice" role="status" aria-live="polite" data-notice data-tone={notice.tone}>
              {notice.text}
            </p>

            <QuickBar />
            <section className="dock" aria-label={L.dockAria}>
              <div className="dock-top">
                <SendSuffixControl />
                <span className="count">
                  <span data-count>{charCount(draft)}</span> {t.charUnit}
                </span>
              </div>
              <div className="dock-row">
                <label className="sr-only" htmlFor="composer">
                  {L.composerLabel}
                </label>
                <ComposerTextarea rows={1} placeholder={L.placeholder} />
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
