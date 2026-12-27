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
import type { HistoryActionLabels, ThemeDefinition } from '../src/app/types';
import { historyActionLabels, type Language } from '../src/i18n';
import { escapeHtml } from '../src/core/text';

import './assets/fonts.css';
import './style.css';

interface Labels extends HistoryActionLabels {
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
}

const labels: Record<Language, Labels> = {
  zh: {
    ...historyActionLabels('zh'),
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
  },
  en: {
    ...historyActionLabels('en'),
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
  },
};

const copy: Record<Language, ThemeDefinition['copy'][Language]> = {
  zh: {
    emptySend: '先写一句，再送至电脑',
    emptyHistory: '还没有落字记录。写下第一句，它会出现在这里。',
    pendingDefault: '正在送往电脑当前光标…',
    pendingRetry: '正在重新落字…',
    pendingResend: '正在重发这一句…',
    failedPrefix: '未落字',
    soundDescription: '发送、送达和未落的轻提示。声音只在本机合成，安静、短促，不抢注意力。',
  },
  en: {
    emptySend: 'Write something first, then send it to the computer',
    emptyHistory: 'No drop history yet. Write your first line and it will appear here.',
    pendingDefault: 'Sending to the computer cursor…',
    pendingRetry: 'Dropping again…',
    pendingResend: 'Resending this message…',
    failedPrefix: 'Not dropped',
    soundDescription:
      'Gentle cues for sending, delivery, and missed drops. Synthesized on this device, quiet and brief.',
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

          <header className="console-head">
            <div className="brand">
              <BrandMark />
              <span className="brand-name">落字</span>
            </div>
            <TopbarControls actionsClassName="head-actions" buttonClassName="sound-chip" />
          </header>

          <AuthStage>
            <Gate />

            <AppBody>
              <section className="compose" aria-label={L.composeAria}>
                <label htmlFor="composer" className="sr-only">
                  {L.composeLabel}
                </label>
                <QuickBar />
                <TargetStrip />
                <ComposerTextarea rows={3} placeholder={L.placeholder} />
                <div className="compose-foot">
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
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M5 12h13M12.5 6.5L18 12l-5.5 5.5" />
                      </svg>
                    </SendButton>
                  </div>
                </div>
              </section>

              <ThemeNotice className="result-line" />

              <HistoryControlDock
                className="dock"
                tabsClassName="dock-tabs"
                tabClassName="dock-tab"
                indicatorClassName="tab-indicator"
                panelsClassName="dock-panels"
                historyPanelClassName="tab-panel history-panel"
                controlPanelClassName="tab-panel control-panel"
                history={<HistoryList className="log-list" />}
              />
            </AppBody>
          </AuthStage>
        </main>
      </div>
    </>
  );
}

const yehangTheme: ThemeDefinition = {
  soundProfile: 'night',
  copy,
  loadMoreAt: 'bottom',
  renderHistoryItem(message, { busy, animate, lang }) {
    const L = labels[lang];
    const status =
      message.status === 'delivered'
        ? L.statusDelivered
        : message.status === 'pending'
          ? L.statusPending
          : L.statusFailed;
    const actions = historyActionsHtml(message, {
      busy,
      actionClassName: 'log-link',
      labels: L,
    });
    const error = historyErrorHtml(message, lang, 'log-error', 'span');
    const extra =
      message.status === 'delivered' || message.status === 'failed'
        ? '<div class="log-extra">' + error + actions + '</div>'
        : '';
    const content =
      '<div class="log-top">' +
      historyTimeHtml(message, lang) +
      '<span class="log-status"><i aria-hidden="true"></i>' +
      escapeHtml(status) +
      '</span></div>' +
      historyTextHtml(message, 'log-text') +
      extra;
    return historyItemHtml(message, 'log-item', animate, content);
  },
  Layout,
};

export default yehangTheme;
