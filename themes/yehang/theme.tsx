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
import { errorText, formatTime, type Language } from '../src/i18n';

import './assets/fonts.css';
import './style.css';

interface Labels {
  h1: string;
  mainAria: string;
  composeAria: string;
  composeLabel: string;
  placeholder: string;
  sendAriaIdle: string;
  sendAriaBusy: string;
  statusDelivered: string;
  statusPending: string;
  statusFailed: string;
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
    h1: '落字 · 夜航：暗色链路台式手机输入板',
    mainAria: '落字 · 夜航',
    composeAria: '输入要落字的内容',
    composeLabel: '要落进光标的内容',
    placeholder: '输入要落下的文字…',
    sendAriaIdle: '送至电脑当前光标',
    sendAriaBusy: '正在传送至电脑',
    statusDelivered: '已落',
    statusPending: '传送中',
    statusFailed: '未落',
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
    h1: 'CursorDrop · Nightflight: dark link console phone input',
    mainAria: 'CursorDrop · Nightflight',
    composeAria: 'Compose text to drop',
    composeLabel: 'Text to drop at the cursor',
    placeholder: 'Type text to drop…',
    sendAriaIdle: 'Send to the computer cursor',
    sendAriaBusy: 'Sending to the computer',
    statusDelivered: 'Dropped',
    statusPending: 'Sending',
    statusFailed: 'Not dropped',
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
    emptySend: '先写一句，再送至电脑',
    emptySendTone: 'fail',
    emptyHistoryLoading: '正在载入记录…',
    emptyHistory: '还没有落字记录。写下第一句，它会出现在这里。',
    emptyHistoryError: '读取记录失败',
    pendingDefault: '正在送往电脑当前光标…',
    pendingRetry: '正在重新落字…',
    pendingResend: '正在重发这一句…',
    failedPrefix: '未落字',
    invalidEmpty: '内容为空',
    invalidServer: '电脑返回了异常响应',
    invalidGeneric: '请求无效',
    authLost: '授权已失效，请重新配对',
    historyErrorMore: '加载更早失败，请重试',
    historyErrorInitial: '读取记录失败，请重试',
    soundDescription: '发送、送达和未落的轻提示。声音只在本机合成，安静、短促，不抢注意力。',
  },
  en: {
    idleText: '',
    idleTone: '',
    emptySend: 'Write something first, then send it to the computer',
    emptySendTone: 'fail',
    emptyHistoryLoading: 'Loading history…',
    emptyHistory: 'No drop history yet. Write your first line and it will appear here.',
    emptyHistoryError: 'Failed to load history',
    pendingDefault: 'Sending to the computer cursor…',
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
      'Gentle cues for sending, delivery, and missed drops. Synthesized on this device, quiet and brief.',
  },
};

function Layout() {
  const {
    state,
    draft,
    submit,
    notice,
    historyRef,
    onHistoryClick,
    lang,
    t,
  } = useApp();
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

          <header className="console-head">
            <div className="brand">
              <BrandMark />
              <span className="brand-name">落字</span>
            </div>
            <TopbarControls actionsClassName="head-actions" buttonClassName="sound-chip" />
          </header>

          <Gate />

          <div className="app-body" data-auth hidden={!authorized}>
            <section className="compose" aria-label={L.composeAria}>
              <label htmlFor="composer" className="sr-only">
                {L.composeLabel}
              </label>
              <QuickBar />
              <ComposerTextarea rows={3} placeholder={L.placeholder} />
              <div className="compose-foot">
                <ComposerTools />
                <div className="send-cluster">
                  <span className="count">
                    <span data-count>{charCount(draft)}</span> {t.charUnit}
                  </span>
                  <button
                    className="send"
                    id="sendBtn"
                    type="button"
                    disabled={busy}
                    aria-label={busy ? L.sendAriaBusy : L.sendAriaIdle}
                    onClick={submit}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="14"
                      height="14"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12h13M12.5 6.5L18 12l-5.5 5.5" />
                    </svg>
                  </button>
                </div>
              </div>
            </section>

            {notice.text && notice.tone === 'fail' ? (
              <p
                className="result-line"
                role="status"
                aria-live="polite"
                data-notice
                data-tone={notice.tone}
              >
                {notice.text}
              </p>
            ) : null}

            <HistoryControlDock
              className="dock"
              tabsClassName="dock-tabs"
              tabClassName="dock-tab"
              indicatorClassName="tab-indicator"
              panelsClassName="dock-panels"
              historyPanelClassName="tab-panel history-panel"
              controlPanelClassName="tab-panel control-panel"
              history={
                <div
                  className="log-list"
                  id="history"
                  data-history
                  ref={historyRef}
                  onClick={onHistoryClick}
                ></div>
              }
            />
          </div>
        </main>
      </div>
    </>
  );
}

const yehangTheme: ThemeDefinition = {
  id: 'yehang',
  soundProfile: 'night',
  meta: {
    title: { zh: '落字 · 夜航', en: 'CursorDrop · Nightflight' },
    themeColor: '#08100e',
    colorScheme: 'dark',
  },
  copy,
  loadMoreAt: 'bottom',
  renderHistoryItem(message, { busy, animate, lang }) {
    const L = labels[lang];
    const cls = ['log-item', 'is-' + message.status];
    if (animate) cls.push('is-new');
    const status =
      message.status === 'delivered'
        ? L.statusDelivered
        : message.status === 'pending'
          ? L.statusPending
          : L.statusFailed;
    let extra = '';
    if (message.status === 'delivered') {
      extra =
        '<div class="log-extra">' +
        '<button class="log-link" type="button" data-action="edit" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.editAria) +
        '">' +
        escapeHtml(L.edit) +
        '</button>' +
        '<button class="log-link" type="button" data-action="resend" data-id="' +
        escapeHtml(message.id) +
        '"' +
        (busy ? ' disabled' : '') +
        ' aria-label="' +
        escapeHtml(L.resendAria) +
        '">' +
        escapeHtml(L.resend) +
        '</button>' +
        '<button class="log-link" type="button" data-action="delete" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.deleteAria) +
        '">' +
        escapeHtml(L.delete) +
        '</button></div>';
    } else if (message.status === 'failed') {
      extra =
        '<div class="log-extra">' +
        '<span class="log-error">' +
        escapeHtml(errorText(message, lang)) +
        '</span>' +
        '<button class="log-link" type="button" data-action="edit" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.editAria) +
        '">' +
        escapeHtml(L.edit) +
        '</button>' +
        '<button class="log-link" type="button" data-action="retry" data-id="' +
        escapeHtml(message.id) +
        '"' +
        (busy ? ' disabled' : '') +
        ' aria-label="' +
        escapeHtml(L.retryAria) +
        '">' +
        escapeHtml(L.retry) +
        '</button>' +
        '<button class="log-link" type="button" data-action="delete" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.deleteAria) +
        '">' +
        escapeHtml(L.delete) +
        '</button></div>';
    }
    return (
      '<article class="' +
      cls.join(' ') +
      '" data-id="' +
      escapeHtml(message.id) +
      '" data-vitem="' +
      escapeHtml(message.id) +
      '">' +
      '<div class="log-top">' +
      '<time datetime="' +
      new Date(message.createdAt).toISOString() +
      '">' +
      escapeHtml(formatTime(message.createdAt, undefined, lang)) +
      '</time>' +
      '<span class="log-status"><i aria-hidden="true"></i>' +
      escapeHtml(status) +
      '</span>' +
      '</div>' +
      '<p class="log-text">' +
      escapeHtml(message.text) +
      '</p>' +
      extra +
      '</article>'
    );
  },
  Layout,
};

export default yehangTheme;
