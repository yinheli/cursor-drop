import { AppBody } from '../src/app/AppBody';
import { AuthStage } from '../src/app/AuthStage';
import { BrandMark } from '../src/app/BrandMark';
import { CharCount } from '../src/app/CharCount';
import { ComposerTextarea } from '../src/app/ComposerTextarea';
import { ComposerTools } from '../src/app/ComposerTools';
import { Gate } from '../src/app/Gate';
import { HistoryControlDock } from '../src/app/HistoryControlDock';
import { HistoryList } from '../src/app/HistoryList';
import { QuickBar } from '../src/app/QuickBar';
import { TargetStrip } from '../src/app/TargetStrip';
import { SendButton } from '../src/app/SendButton';
import { SkipToInput } from '../src/app/SkipToInput';
import { ThemeNotice } from '../src/app/ThemeNotice';
import { TopbarControls } from '../src/app/TopbarControls';
import { useApp } from '../src/app/context';
import {
  historyActionsHtml,
  historyErrorHtml,
  historyItemHtml,
  historyTextHtml,
  historyTimeHtml,
} from '../src/app/historyHtml';
import type { HistoryActionLabels, ThemeCopy, ThemeDefinition } from '../src/app/types';
import { historyActionLabels, type Language } from '../src/i18n';
import { escapeHtml } from '../src/core/text';

import './assets/fonts.css';
import './style.css';

interface Labels extends HistoryActionLabels {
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
  pendingAction: string;
}

const labels: Record<Language, Labels> = {
  zh: {
    ...historyActionLabels('zh'),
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
    retry: '重新投递',
    retryAria: '重新投递这条消息',
    pendingAction: '投递中…',
  },
  en: {
    ...historyActionLabels('en'),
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
    retry: 'Retry delivery',
    retryAria: 'Retry this delivery',
    pendingAction: 'Sending…',
  },
};

const copy: Record<Language, ThemeCopy> = {
  zh: {
    emptySend: '先写一句，再发出',
    emptyHistory: '还没有投递记录。写下第一句，它会出现在这里。',
    pendingDefault: '正在送往电脑当前光标…',
    pendingRetry: '正在重新投递…',
    pendingResend: '正在再寄一次…',
    failedPrefix: '退回',
    soundDescription: '发出、盖章和退回时的轻提示。声音只在本机合成，不改系统音量。',
  },
  en: {
    emptySend: 'Write something first, then send it',
    emptyHistory: 'No deliveries yet. Write your first line and it will appear here.',
    pendingDefault: 'Sending to the computer cursor…',
    pendingRetry: 'Retrying delivery…',
    pendingResend: 'Sending this message again…',
    failedPrefix: 'Returned',
    soundDescription:
      'Gentle cues for sending, stamping, and returns. Synthesized on this device; system volume is untouched.',
  },
};

function Layout() {
  const { lang } = useApp();
  const L = labels[lang];

  return (
    <>
      <SkipToInput />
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

          <AuthStage>
            <Gate />

            <AppBody>
              <section className="ticket-write" aria-label={L.ticketAria}>
                <header className="ticket-top">
                  <span className="ticket-label">{L.ticketLabel}</span>
                </header>
                <QuickBar />
                <TargetStrip />
                <label className="sr-only" htmlFor="composer">
                  {L.composerLabel}
                </label>
                <ComposerTextarea rows={3} placeholder={L.placeholder} />
                <div className="ticket-bottom">
                  <ComposerTools />
                  <div className="send-cluster">
                    <CharCount />
                    <SendButton
                      className="send"
                      busyClassName="is-sending"
                      idleLabel={L.sendAriaIdle}
                      busyLabel={L.sendAriaBusy}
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
                    </SendButton>
                  </div>
                </div>
              </section>

              <ThemeNotice className="notice" />

              <HistoryControlDock
                className="records"
                tabsClassName="hc-tabs sudi-tabs"
                tabClassName="hc-tab"
                indicatorClassName="hc-indicator"
                panelsClassName="hc-panels"
                historyPanelClassName="hc-history-panel records-history"
                controlPanelClassName="hc-control-panel records-control"
                history={<HistoryList className="record-list" />}
              />
            </AppBody>
          </AuthStage>
        </main>
      </div>
    </>
  );
}

const sudiTheme: ThemeDefinition = {
  soundProfile: 'dispatch',
  copy,
  loadMoreAt: 'bottom',
  renderHistoryItem(message, { busy, animate, lang }) {
    const L = labels[lang];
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
    const error = historyErrorHtml(message, lang, 'record-error');
    let info: string = historyTimeHtml(message, lang);
    if (message.status === 'pending') {
      info +=
        '<span class="sep" aria-hidden="true">·</span><span>' +
        escapeHtml(L.pendingInfo) +
        '</span>';
    }
    const actions = historyActionsHtml(message, {
      busy,
      actionClassName: 'record-action',
      labels: L,
      pendingAction: L.pendingAction,
    });
    const content =
      '<div class="record-main">' +
      '<div class="record-body">' +
      historyTextHtml(message, 'record-text') +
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
      '<div class="record-actions">' +
      actions +
      '</div>' +
      '</div>';
    return historyItemHtml(message, 'record', animate, content);
  },
  Layout,
};

export default sudiTheme;
