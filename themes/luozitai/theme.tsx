import { BrandMark } from '../src/app/BrandMark';
import { ComposerTextarea } from '../src/app/ComposerTextarea';
import { Gate } from '../src/app/Gate';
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

interface Labels {
  h1: string;
  mainAria: string;
  readoutAria: string;
  inputAria: string;
  inputLabel: string;
  placeholder: string;
  sendTrayAria: string;
  sendIdle: string;
  sendBusy: string;
  sendSubBusy: string;
  sendSubAutoEnter: string;
  sendSubNoAutoEnter: string;
  sendAriaIdle: string;
  sendAriaBusy: string;
  printTitle: string;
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
  pendingAction: string;
}

const labels: Record<Language, Labels> = {
  zh: {
    h1: '落字 · 落字台：桌面硬件感手机输入板',
    mainAria: '落字 · 落字台',
    readoutAria: '落字状态',
    inputAria: '输入区',
    inputLabel: '输入',
    placeholder: '输入内容，按下落字键…',
    sendTrayAria: '落字键',
    sendIdle: '发送',
    sendBusy: '发送中',
    sendSubBusy: '正在发送…',
    sendSubAutoEnter: '自动回车 开',
    sendSubNoAutoEnter: '自动回车 关',
    sendAriaIdle: '落字到电脑当前光标',
    sendAriaBusy: '正在落字到电脑',
    printTitle: '落字条',
    statusDelivered: '已落',
    statusPending: '传送中',
    statusFailed: '未落字',
    resend: '重发',
    resendAria: '重发这条消息',
    edit: '编辑',
    editAria: '编辑这条消息',
    delete: '删除',
    deleteAria: '删除这条消息',
    retry: '重新落字',
    retryAria: '重新落字这条消息',
    pendingAction: '落字中…',
  },
  en: {
    h1: 'CursorDrop · Type Deck: tactile desktop-hardware phone input',
    mainAria: 'CursorDrop · Type Deck',
    readoutAria: 'Drop status',
    inputAria: 'Input area',
    inputLabel: 'Input',
    placeholder: 'Type something, press Drop…',
    sendTrayAria: 'Drop key',
    sendIdle: 'Send',
    sendBusy: 'Sending',
    sendSubBusy: 'Sending…',
    sendSubAutoEnter: 'Auto-enter on',
    sendSubNoAutoEnter: 'Auto-enter off',
    sendAriaIdle: 'Drop to the computer cursor',
    sendAriaBusy: 'Dropping to the computer',
    printTitle: 'Slips',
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
    pendingAction: 'Dropping…',
  },
};

const copy: Record<Language, ThemeCopy> = {
  zh: {
    idleText: '已连接 · 可发送',
    idleTone: 'idle',
    emptySend: '先写一句，再按下落字键',
    emptySendTone: 'idle',
    emptyHistoryLoading: '正在载入记录…',
    emptyHistory: '还没有落字条。写下第一句，按下落字键。',
    emptyHistoryError: '读取记录失败',
    pendingDefault: '正在送往电脑当前光标…',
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
    soundDescription: '按键、送达和未落时的轻提示。声音只在本机合成，像机械键与一枚小继电器。',
  },
  en: {
    idleText: 'Connected · Ready to send',
    idleTone: 'idle',
    emptySend: 'Write something first, then press Drop',
    emptySendTone: 'idle',
    emptyHistoryLoading: 'Loading history…',
    emptyHistory: 'No slips yet. Write your first line and press Drop.',
    emptyHistoryError: 'Failed to load history',
    pendingDefault: 'Sending to the computer cursor…',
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
      'Gentle cues for keys, delivery, and failures. Synthesized on this device like a mechanical key and a small relay.',
  },
};

function Layout() {
  const { state, draft, submit, notice, historyRef, onHistoryClick, lang, t, copy } = useApp();
  const busy = Boolean(state.sendingClientId);
  const authorized = state.phase === 'authorized';
  const L = labels[lang];

  return (
    <>
      <a className="skip-link" href="#composer">
        {t.skipToInput}
      </a>

      <div className="stage">
        <main className="app unit" aria-label={L.mainAria}>
          <h1 className="sr-only">{L.h1}</h1>

          <header className="unit-head">
            <div className="unit-brand">
              <BrandMark />
              <span className="unit-name">落字</span>
            </div>
            <TopbarControls
              actionsClassName="unit-keys"
              buttonClassName="unit-key"
              iconSize={16}
            />
          </header>

          <Gate />

          <div className="app-body" data-auth hidden={!authorized}>
            <section className="readout" aria-label={L.readoutAria}>
              <div
                className="readout-status"
                role="status"
                aria-live="polite"
                data-notice
                data-tone={notice.tone || copy.idleTone || 'idle'}
              >
                <i className="status-led" aria-hidden="true"></i>
                <span data-notice-text>{notice.text || copy.idleText}</span>
              </div>
            </section>

            <section className="input-bay" aria-label={L.inputAria}>
              <div className="bay-head">
                <label htmlFor="composer">{L.inputLabel}</label>
                <span className="count">
                  <span data-count>{charCount(draft)}</span> {t.charUnit}
                </span>
              </div>
              <ComposerTextarea rows={3} placeholder={L.placeholder} />
            </section>

            <section className="send-tray" aria-label={L.sendTrayAria}>
              <button
                className="send-key"
                id="sendBtn"
                type="button"
                disabled={busy}
                aria-label={busy ? L.sendAriaBusy : L.sendAriaIdle}
                onClick={submit}
              >
                <span className="send-main">
                  <span data-send-label>{busy ? L.sendBusy : L.sendIdle}</span>
                  <svg
                    viewBox="0 0 24 24"
                    width="18"
                    height="18"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M4.5 12h14M12.5 6l6 6-6 6" />
                  </svg>
                </span>
                <span className="send-sub" data-send-sub>
                  {busy
                    ? L.sendSubBusy
                    : state.autoEnter
                      ? L.sendSubAutoEnter
                      : L.sendSubNoAutoEnter}
                </span>
              </button>
            </section>

            <section className="printout" aria-labelledby="printTitle">
              <header className="print-head">
                <h2 id="printTitle">{L.printTitle}</h2>
              </header>
              <div className="paper-slot">
                <div
                  className="paper-strip"
                  id="history"
                  data-history
                  ref={historyRef}
                  onClick={onHistoryClick}
                ></div>
              </div>
            </section>
          </div>
        </main>
      </div>
    </>
  );
}

const luozitaiTheme: ThemeDefinition = {
  id: 'luozitai',
  soundProfile: 'desk',
  meta: {
    title: { zh: '落字 · 落字台', en: 'CursorDrop · Type Deck' },
    themeColor: '#d6d0c3',
    colorScheme: 'light',
  },
  copy,
  loadMoreAt: 'bottom',
  renderHistoryItem(message, { busy, animate, lang }) {
    const L = labels[lang];
    const cls = ['print-row', 'is-' + message.status];
    if (animate) cls.push('is-new');
    const status =
      message.status === 'delivered'
        ? L.statusDelivered
        : message.status === 'pending'
          ? L.statusPending
          : L.statusFailed;
    const error =
      message.status === 'failed'
        ? '<p class="print-error">' + escapeHtml(errorText(message, lang)) + '</p>'
        : '';
    let action = '';
    if (message.status === 'delivered') {
      action =
        '<button class="print-link" type="button" data-action="edit" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.editAria) +
        '">' +
        escapeHtml(L.edit) +
        '</button>' +
        '<button class="print-link" type="button" data-action="resend" data-id="' +
        escapeHtml(message.id) +
        '"' +
        (busy ? ' disabled' : '') +
        ' aria-label="' +
        escapeHtml(L.resendAria) +
        '">' +
        escapeHtml(L.resend) +
        '</button>' +
        '<button class="print-link" type="button" data-action="delete" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.deleteAria) +
        '">' +
        escapeHtml(L.delete) +
        '</button>';
    } else if (message.status === 'failed') {
      action =
        '<button class="print-link" type="button" data-action="edit" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.editAria) +
        '">' +
        escapeHtml(L.edit) +
        '</button>' +
        '<button class="print-link" type="button" data-action="retry" data-id="' +
        escapeHtml(message.id) +
        '"' +
        (busy ? ' disabled' : '') +
        ' aria-label="' +
        escapeHtml(L.retryAria) +
        '">' +
        escapeHtml(L.retry) +
        '</button>' +
        '<button class="print-link" type="button" data-action="delete" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.deleteAria) +
        '">' +
        escapeHtml(L.delete) +
        '</button>';
    } else {
      action =
        '<button class="print-link" type="button" disabled>' +
        escapeHtml(L.pendingAction) +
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
      '<div class="print-meta">' +
      '<time datetime="' +
      new Date(message.createdAt).toISOString() +
      '">' +
      escapeHtml(formatTime(message.createdAt, undefined, lang)) +
      '</time>' +
      '<span class="print-state"><i aria-hidden="true"></i>' +
      escapeHtml(status) +
      '</span>' +
      '</div>' +
      '<p class="print-text">' +
      escapeHtml(message.text) +
      '</p>' +
      error +
      '<div class="print-actions">' +
      action +
      '</div>' +
      '</article>'
    );
  },
  Layout,
};

export default luozitaiTheme;
