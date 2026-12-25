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
  composerLabel: string;
  placeholder: string;
  ticketAria: string;
  ticketLabel: string;
  sendAriaIdle: string;
  sendAriaBusy: string;
  recordsTitle: string;
  pendingInfo: string;
  stampDelivered: string;
  stampPending: string;
  stampFailed: string;
  stampLabelDelivered: string;
  stampLabelPending: string;
  stampLabelFailed: string;
  resend: string;
  resendAria: string;
  edit: string;
  editAria: string;
  delete: string;
  deleteAria: string;
  retry: string;
  retryAria: string;
  pendingAction: string;
}

const labels: Record<Language, Labels> = {
  zh: {
    h1: '落字 · 速递：快递单式手机输入板',
    mainAria: '落字 · 速递',
    composerLabel: '要送到电脑光标处的一句话',
    placeholder: '要送过去的一句话…',
    ticketAria: '填写投递单',
    ticketLabel: '投递单',
    sendAriaIdle: '发出这一句到电脑光标',
    sendAriaBusy: '正在投递到电脑',
    recordsTitle: '投递记录',
    pendingInfo: '正在送',
    stampDelivered: '已落',
    stampPending: '投递中',
    stampFailed: '退回',
    stampLabelDelivered: '已落字',
    stampLabelPending: '正在投递',
    stampLabelFailed: '已退回，未落字',
    resend: '再寄一次',
    resendAria: '再寄一次这条消息',
    edit: '编辑',
    editAria: '编辑这条消息',
    delete: '删除',
    deleteAria: '删除这条消息',
    retry: '重新投递',
    retryAria: '重新投递这条消息',
    pendingAction: '投递中…',
  },
  en: {
    h1: 'CursorDrop · Courier: dispatch-slip phone input',
    mainAria: 'CursorDrop · Courier',
    composerLabel: 'A line to send to the computer cursor',
    placeholder: 'A line to send over…',
    ticketAria: 'Fill out the dispatch slip',
    ticketLabel: 'Dispatch slip',
    sendAriaIdle: 'Send this line to the computer cursor',
    sendAriaBusy: 'Sending to the computer',
    recordsTitle: 'Delivery log',
    pendingInfo: 'Sending',
    stampDelivered: 'Done',
    stampPending: 'Send',
    stampFailed: 'Back',
    stampLabelDelivered: 'Dropped',
    stampLabelPending: 'Sending',
    stampLabelFailed: 'Returned, not dropped',
    resend: 'Send again',
    resendAria: 'Send this message again',
    edit: 'Edit',
    editAria: 'Edit this message',
    delete: 'Delete',
    deleteAria: 'Delete this message',
    retry: 'Retry delivery',
    retryAria: 'Retry this delivery',
    pendingAction: 'Sending…',
  },
};

const copy: Record<Language, ThemeCopy> = {
  zh: {
    idleText: '',
    idleTone: '',
    emptySend: '先写一句，再发出',
    emptySendTone: 'fail',
    emptyHistoryLoading: '正在载入记录…',
    emptyHistory: '还没有投递记录。写下第一句，它会出现在这里。',
    emptyHistoryError: '读取记录失败',
    pendingDefault: '正在送往电脑当前光标…',
    pendingRetry: '正在重新投递…',
    pendingResend: '正在再寄一次…',
    failedPrefix: '退回',
    invalidEmpty: '内容为空',
    invalidServer: '电脑返回了异常响应',
    invalidGeneric: '请求无效',
    authLost: '授权已失效，请重新配对',
    historyErrorMore: '加载更早失败，请重试',
    historyErrorInitial: '读取记录失败，请重试',
    soundDescription: '发出、盖章和退回时的轻提示。声音只在本机合成，不改系统音量。',
  },
  en: {
    idleText: '',
    idleTone: '',
    emptySend: 'Write something first, then send it',
    emptySendTone: 'fail',
    emptyHistoryLoading: 'Loading history…',
    emptyHistory: 'No deliveries yet. Write your first line and it will appear here.',
    emptyHistoryError: 'Failed to load history',
    pendingDefault: 'Sending to the computer cursor…',
    pendingRetry: 'Retrying delivery…',
    pendingResend: 'Sending this message again…',
    failedPrefix: 'Returned',
    invalidEmpty: 'Content is empty',
    invalidServer: 'The computer returned an unexpected response',
    invalidGeneric: 'Invalid request',
    authLost: 'Authorization expired. Please pair again.',
    historyErrorMore: 'Failed to load older history. Please try again.',
    historyErrorInitial: 'Failed to load history. Please try again.',
    soundDescription:
      'Gentle cues for sending, stamping, and returns. Synthesized on this device; system volume is untouched.',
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
            <section className="ticket-write" aria-label={L.ticketAria}>
              <header className="ticket-top">
                <span className="ticket-label">{L.ticketLabel}</span>
              </header>
              <QuickBar />
              <label className="sr-only" htmlFor="composer">
                {L.composerLabel}
              </label>
              <ComposerTextarea rows={3} placeholder={L.placeholder} />
              <div className="ticket-bottom">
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
                      strokeWidth="2.1"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M4.5 12h14M12.5 6l6 6-6 6" />
                    </svg>
                  </button>
                </div>
              </div>
            </section>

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

            <HistoryControlDock
              className="records"
              tabsClassName="hc-tabs sudi-tabs"
              tabClassName="hc-tab"
              indicatorClassName="hc-indicator"
              panelsClassName="hc-panels"
              historyPanelClassName="hc-history-panel records-history"
              controlPanelClassName="hc-control-panel records-control"
              history={
                <div
                  className="record-list"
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

const sudiTheme: ThemeDefinition = {
  id: 'sudi',
  soundProfile: 'dispatch',
  meta: {
    title: { zh: '落字 · 速递', en: 'CursorDrop · Courier' },
    themeColor: '#f5df48',
    colorScheme: 'light',
  },
  copy,
  loadMoreAt: 'bottom',
  renderHistoryItem(message, { busy, animate, lang }) {
    const L = labels[lang];
    const cls = ['record', 'is-' + message.status];
    if (animate) cls.push('is-new');
    const stamp =
      message.status === 'delivered'
        ? L.stampDelivered
        : message.status === 'pending'
          ? L.stampPending
          : L.stampFailed;
    const stampLabel =
      message.status === 'delivered'
        ? L.stampLabelDelivered
        : message.status === 'pending'
          ? L.stampLabelPending
          : L.stampLabelFailed;
    const error =
      message.status === 'failed'
        ? '<p class="record-error">' + escapeHtml(errorText(message, lang)) + '</p>'
        : '';
    let info =
      '<time datetime="' +
      new Date(message.createdAt).toISOString() +
      '">' +
      escapeHtml(formatTime(message.createdAt, undefined, lang)) +
      '</time>';
    if (message.status === 'pending') {
      info +=
        '<span class="sep" aria-hidden="true">·</span><span>' +
        escapeHtml(L.pendingInfo) +
        '</span>';
    }
    let action = '';
    if (message.status === 'delivered') {
      action =
        '<div class="record-actions">' +
        '<button class="record-action" type="button" data-action="edit" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.editAria) +
        '">' +
        escapeHtml(L.edit) +
        '</button>' +
        '<button class="record-action" type="button" data-action="resend" data-id="' +
        escapeHtml(message.id) +
        '"' +
        (busy ? ' disabled' : '') +
        ' aria-label="' +
        escapeHtml(L.resendAria) +
        '">' +
        escapeHtml(L.resend) +
        '</button>' +
        '<button class="record-action" type="button" data-action="delete" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.deleteAria) +
        '">' +
        escapeHtml(L.delete) +
        '</button></div>';
    } else if (message.status === 'failed') {
      action =
        '<div class="record-actions">' +
        '<button class="record-action" type="button" data-action="edit" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.editAria) +
        '">' +
        escapeHtml(L.edit) +
        '</button>' +
        '<button class="record-action" type="button" data-action="retry" data-id="' +
        escapeHtml(message.id) +
        '"' +
        (busy ? ' disabled' : '') +
        ' aria-label="' +
        escapeHtml(L.retryAria) +
        '">' +
        escapeHtml(L.retry) +
        '</button>' +
        '<button class="record-action" type="button" data-action="delete" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.deleteAria) +
        '">' +
        escapeHtml(L.delete) +
        '</button></div>';
    } else {
      action =
        '<div class="record-actions"><button class="record-action" type="button" disabled>' +
        escapeHtml(L.pendingAction) +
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
      '<div class="record-main">' +
      '<div class="record-body"><p class="record-text">' +
      escapeHtml(message.text) +
      '</p>' +
      error +
      '</div>' +
      '<span class="stamp" role="img" aria-label="' +
      escapeHtml(stampLabel) +
      '">' +
      escapeHtml(stamp) +
      '</span>' +
      '</div>' +
      '<div class="record-stub">' +
      '<div class="stub-info">' +
      info +
      '</div>' +
      action +
      '</div>' +
      '</article>'
    );
  },
  Layout,
};

export default sudiTheme;
