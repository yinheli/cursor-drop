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
  readoutAria: string;
  inputAria: string;
  inputLabel: string;
  placeholder: string;
  sendTrayAria: string;
  sendIdle: string;
  sendBusy: string;
  sendAriaIdle: string;
  sendAriaBusy: string;
  printTitle: string;
  statusDelivered: string;
  statusPending: string;
  statusFailed: string;
  pendingAction: string;
}

const labels: Record<Language, Labels> = {
  zh: {
    ...historyActionLabels('zh'),
    h1: '落字 · 落字台：桌面硬件感手机输入板',
    mainAria: '落字 · 落字台',
    readoutAria: '落字状态',
    inputAria: '输入区',
    inputLabel: '输入',
    placeholder: '输入内容，按下落字键…',
    sendTrayAria: '落字键',
    sendIdle: '发送',
    sendBusy: '发送中',
    sendAriaIdle: '落字到电脑当前光标',
    sendAriaBusy: '正在落字到电脑',
    printTitle: '落字条',
    statusDelivered: '已落',
    statusPending: '传送中',
    statusFailed: '未落字',
    pendingAction: '落字中…',
  },
  en: {
    ...historyActionLabels('en'),
    h1: 'CursorDrop · Type Deck: tactile desktop-hardware phone input',
    mainAria: 'CursorDrop · Type Deck',
    readoutAria: 'Drop status',
    inputAria: 'Input area',
    inputLabel: 'Input',
    placeholder: 'Type something, press Drop…',
    sendTrayAria: 'Drop key',
    sendIdle: 'Send',
    sendBusy: 'Sending',
    sendAriaIdle: 'Drop to the computer cursor',
    sendAriaBusy: 'Dropping to the computer',
    printTitle: 'Slips',
    statusDelivered: 'Dropped',
    statusPending: 'Sending',
    statusFailed: 'Not dropped',
    pendingAction: 'Dropping…',
  },
};

const copy: Record<Language, ThemeCopy> = {
  zh: {
    emptySend: '先写一句，再按下落字键',
    emptyHistory: '还没有落字条。写下第一句，按下落字键。',
    pendingDefault: '正在送往电脑当前光标…',
    pendingRetry: '正在重新落字…',
    pendingResend: '正在重发这一句…',
    failedPrefix: '未落字',
    soundDescription: '按键、送达和未落时的轻提示。声音只在本机合成，像机械键与一枚小继电器。',
  },
  en: {
    emptySend: 'Write something first, then press Drop',
    emptyHistory: 'No slips yet. Write your first line and press Drop.',
    pendingDefault: 'Sending to the computer cursor…',
    pendingRetry: 'Dropping again…',
    pendingResend: 'Resending this message…',
    failedPrefix: 'Not dropped',
    soundDescription:
      'Gentle cues for keys, delivery, and failures. Synthesized on this device like a mechanical key and a small relay.',
  },
};

function Layout() {
  const { lang } = useApp();
  const L = labels[lang];

  return (
    <>
      <SkipToInput />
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

          <AuthStage>
            <Gate />

            <AppBody>
              <ThemeNotice
                className="readout-status"
                as="div"
                leading={<i className="status-led" aria-hidden="true"></i>}
                textSpan
                wrapper={{ className: 'readout', ariaLabel: L.readoutAria }}
              />

              <section className="input-bay" aria-label={L.inputAria}>
                <label className="sr-only" htmlFor="composer">
                  {L.inputLabel}
                </label>
                <QuickBar />
                <TargetStrip />
                <ComposerTextarea rows={3} placeholder={L.placeholder} />
              </section>

              <section className="send-tray" aria-label={L.sendTrayAria}>
                <ComposerTools />
                <div className="send-cluster">
                  <CharCount />
                  <SendButton
                    className="send-key"
                    busyClassName="is-sending"
                    idleLabel={L.sendAriaIdle}
                    busyLabel={L.sendAriaBusy}
                  >
                    {(busy) => (
                      <span className="send-main">
                        <span data-send-label>{busy ? L.sendBusy : L.sendIdle}</span>
                        <svg
                          viewBox="0 0 24 24"
                          width="16"
                          height="16"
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
                    )}
                  </SendButton>
                </div>
              </section>

              <HistoryControlDock
                className="printout"
                tabsClassName="hc-tabs print-tabs"
                tabClassName="hc-tab"
                indicatorClassName="hc-indicator"
                panelsClassName="hc-panels"
                historyPanelClassName="hc-history-panel print-history"
                controlPanelClassName="hc-control-panel print-control"
                history={
                  <div className="paper-slot">
                    <HistoryList className="paper-strip" />
                  </div>
                }
              />
            </AppBody>
          </AuthStage>
        </main>
      </div>
    </>
  );
}

const luozitaiTheme: ThemeDefinition = {
  soundProfile: 'desk',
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
    const error = historyErrorHtml(message, lang, 'print-error');
    const action = historyActionsHtml(message, {
      busy,
      actionClassName: 'print-link',
      labels: L,
      pendingAction: L.pendingAction,
    });
    const content =
      '<div class="print-meta">' +
      historyTimeHtml(message, lang) +
      '<span class="print-state"><i aria-hidden="true"></i>' +
      escapeHtml(status) +
      '</span>' +
      '</div>' +
      historyTextHtml(message, 'print-text') +
      error +
      '<div class="print-actions">' +
      action +
      '</div>';
    return historyItemHtml(message, 'print-row', animate, content);
  },
  Layout,
};

export default luozitaiTheme;
