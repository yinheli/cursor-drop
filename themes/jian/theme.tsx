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

interface Labels {
  h1: string;
  mainAria: string;
  sheetHeadLeft: string;
  sheetLabel: string;
  placeholder: string;
  sendAriaIdle: string;
  sendAriaBusy: string;
  sendSeal: string[];
  lettersTitle: string;
  pendingMeta: string;
  resend: string;
  resendAria: string;
  edit: string;
  editAria: string;
  delete: string;
  deleteAria: string;
  pendingAction: string;
  retry: string;
  retryAria: string;
  sealDelivered: string;
  sealPending: string;
  sealFailed: string;
  sealLabelDelivered: string;
  sealLabelPending: string;
  sealLabelFailed: string;
}

const labels: Record<Language, Labels> = {
  zh: {
    h1: '落字 · 笺：纸笺式手机输入板',
    mainAria: '落字 · 笺',
    sheetHeadLeft: '致 · 电脑光标',
    sheetLabel: '要落到电脑光标处的文字',
    placeholder: '写下要落过去的话…',
    sendAriaIdle: '落字到电脑',
    sendAriaBusy: '正在落字到电脑',
    sendSeal: ['落'],
    lettersTitle: '笺录',
    pendingMeta: '正在落字…',
    resend: '重发',
    resendAria: '重发这条消息',
    edit: '编辑',
    editAria: '编辑这条消息',
    delete: '删除',
    deleteAria: '删除这条消息',
    pendingAction: '落字中…',
    retry: '重新落字',
    retryAria: '重新落字这条消息',
    sealDelivered: '已落',
    sealPending: '落字',
    sealFailed: '未落',
    sealLabelDelivered: '已落字',
    sealLabelPending: '正在落字',
    sealLabelFailed: '未落字',
  },
  en: {
    h1: 'CursorDrop · Slip: paper-note phone input',
    mainAria: 'CursorDrop · Slip',
    sheetHeadLeft: 'To · Computer cursor',
    sheetLabel: 'Text to drop at the computer cursor',
    placeholder: 'Write a note to drop…',
    sendAriaIdle: 'Drop to computer',
    sendAriaBusy: 'Dropping to computer',
    sendSeal: ['Send'],
    lettersTitle: 'Letters',
    pendingMeta: 'Dropping…',
    resend: 'Resend',
    resendAria: 'Resend this message',
    edit: 'Edit',
    editAria: 'Edit this message',
    delete: 'Delete',
    deleteAria: 'Delete this message',
    pendingAction: 'Dropping…',
    retry: 'Drop again',
    retryAria: 'Drop this message again',
    sealDelivered: 'Done',
    sealPending: 'Drop',
    sealFailed: 'Fail',
    sealLabelDelivered: 'Dropped',
    sealLabelPending: 'Dropping',
    sealLabelFailed: 'Not dropped',
  },
};

const copy: Record<Language, ThemeCopy> = {
  zh: {
    idleText: '',
    idleTone: '',
    emptySend: '先写一句，再落字',
    emptySendTone: 'fail',
    emptyHistoryLoading: '正在载入记录…',
    emptyHistory: '还没有落过字。写下第一句，它会出现在这里。',
    emptyHistoryError: '读取记录失败',
    pendingDefault: '正在落字到电脑…',
    pendingRetry: '正在重新落字…',
    pendingResend: '正在重发这一句…',
    failedPrefix: '未落字',
    invalidEmpty: '内容为空',
    invalidServer: '电脑返回了异常响应',
    invalidGeneric: '请求无效',
    authLost: '授权已失效，请重新配对',
    historyErrorMore: '加载更早失败，请重试',
    historyErrorInitial: '读取记录失败，请重试',
    soundDescription: '落字、送达和未落时的轻提示。声音只在本机合成，不播放外部音频。',
  },
  en: {
    idleText: '',
    idleTone: '',
    emptySend: 'Write something first, then drop it',
    emptySendTone: 'fail',
    emptyHistoryLoading: 'Loading history…',
    emptyHistory: 'Nothing dropped yet. Write your first line and it will appear here.',
    emptyHistoryError: 'Failed to load history',
    pendingDefault: 'Dropping to the computer…',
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
      'Gentle cues for dropping, delivery, and failure. Synthesized on this device; no external audio.',
  },
};

function todayLabel(lang: Language): string {
  const d = new Date();
  if (lang === 'en') {
    const week = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
    const month = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ][d.getMonth()];
    return month + ' ' + d.getDate() + ' · ' + week;
  }
  const week = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
  return d.getMonth() + 1 + ' 月 ' + d.getDate() + ' 日 · 周' + week;
}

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
            <section className="sheet" aria-label={L.sheetLabel}>
              <div className="sheet-head">
                <span>{L.sheetHeadLeft}</span>
                <span className="sheet-date" data-today>
                  {todayLabel(lang)}
                </span>
              </div>
              <QuickBar />
              <label className="sr-only" htmlFor="composer">
                {L.sheetLabel}
              </label>
              <ComposerTextarea rows={4} placeholder={L.placeholder} />
              <div className="sheet-foot">
                <ComposerTools />
                <div className="send-cluster">
                  <span className="count">
                    <span data-count>{charCount(draft)}</span> {t.charUnit}
                  </span>
                  <button
                    className={'seal-btn' + (busy ? ' is-sending' : '')}
                    id="sendBtn"
                    type="button"
                    disabled={busy}
                    aria-label={busy ? L.sendAriaBusy : L.sendAriaIdle}
                    onClick={submit}
                  >
                    {L.sendSeal.map((part, index) => (
                      <span key={index}>{part}</span>
                    ))}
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
              className="letters"
              tabsClassName="hc-tabs jian-tabs"
              tabClassName="hc-tab"
              indicatorClassName="hc-indicator"
              panelsClassName="hc-panels"
              historyPanelClassName="hc-history-panel letters-history"
              controlPanelClassName="hc-control-panel letters-control"
              history={
                <div
                  className="letter-list"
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

const jianTheme: ThemeDefinition = {
  id: 'jian',
  soundProfile: 'jian',
  meta: {
    title: { zh: '落字 · 笺', en: 'CursorDrop · Slip' },
    themeColor: '#f2ebde',
    colorScheme: 'light',
  },
  copy,
  loadMoreAt: 'bottom',
  renderHistoryItem(message, { busy, animate, lang }) {
    const L = labels[lang];
    const cls = ['letter', 'is-' + message.status];
    if (animate) cls.push('is-new');
    let meta =
      '<time datetime="' +
      new Date(message.createdAt).toISOString() +
      '">' +
      escapeHtml(formatTime(message.createdAt, undefined, lang)) +
      '</time>';
    let action = '';
    let error = '';
    if (message.status === 'delivered') {
      action =
        '<button class="link-btn" type="button" data-action="edit" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.editAria) +
        '">' +
        escapeHtml(L.edit) +
        '</button>' +
        '<button class="link-btn" type="button" data-action="resend" data-id="' +
        escapeHtml(message.id) +
        '"' +
        (busy ? ' disabled' : '') +
        ' aria-label="' +
        escapeHtml(L.resendAria) +
        '">' +
        escapeHtml(L.resend) +
        '</button>' +
        '<button class="link-btn" type="button" data-action="delete" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.deleteAria) +
        '">' +
        escapeHtml(L.delete) +
        '</button>';
    } else if (message.status === 'pending') {
      meta +=
        '<span class="sep" aria-hidden="true">·</span><span>' +
        escapeHtml(L.pendingMeta) +
        '</span>';
      action =
        '<button class="link-btn" type="button" disabled>' +
        escapeHtml(L.pendingAction) +
        '</button>';
    } else {
      error = '<p class="letter-error">' + escapeHtml(errorText(message, lang)) + '</p>';
      action =
        '<button class="link-btn" type="button" data-action="edit" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.editAria) +
        '">' +
        escapeHtml(L.edit) +
        '</button>' +
        '<button class="link-btn" type="button" data-action="retry" data-id="' +
        escapeHtml(message.id) +
        '"' +
        (busy ? ' disabled' : '') +
        ' aria-label="' +
        escapeHtml(L.retryAria) +
        '">' +
        escapeHtml(L.retry) +
        '</button>' +
        '<button class="link-btn" type="button" data-action="delete" data-id="' +
        escapeHtml(message.id) +
        '" aria-label="' +
        escapeHtml(L.deleteAria) +
        '">' +
        escapeHtml(L.delete) +
        '</button>';
    }
    const seal =
      message.status === 'delivered'
        ? L.sealDelivered
        : message.status === 'pending'
          ? L.sealPending
          : L.sealFailed;
    const sealLabel =
      message.status === 'delivered'
        ? L.sealLabelDelivered
        : message.status === 'pending'
          ? L.sealLabelPending
          : L.sealLabelFailed;
    return (
      '<article class="' +
      cls.join(' ') +
      '" data-id="' +
      escapeHtml(message.id) +
      '" data-vitem="' +
      escapeHtml(message.id) +
      '">' +
      '<div class="letter-main">' +
      '<p class="letter-text">' +
      escapeHtml(message.text) +
      '</p>' +
      error +
      '<div class="letter-meta">' +
      meta +
      action +
      '</div>' +
      '</div>' +
      '<span class="seal-mark" role="img" aria-label="' +
      escapeHtml(sealLabel) +
      '">' +
      escapeHtml(seal) +
      '</span>' +
      '</article>'
    );
  },
  Layout,
};

export default jianTheme;
