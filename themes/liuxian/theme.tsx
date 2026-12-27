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

const CHECK =
  '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

interface Labels extends HistoryActionLabels {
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
}

const labels: Record<Language, Labels> = {
  zh: {
    ...historyActionLabels('zh'),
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
  },
  en: {
    ...historyActionLabels('en'),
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
  },
};

const copy: Record<Language, ThemeCopy> = {
  zh: {
    emptySend: '先写一句，再滑向电脑',
    emptyHistory: '还没有落过字。写下第一句，它会轻轻滑到电脑。',
    pendingDefault: '正在滑向电脑当前光标…',
    pendingRetry: '正在重新落字…',
    pendingResend: '正在重发这一句…',
    failedPrefix: '未落字',
    soundDescription: '滑出、落入和没落时的轻提示。声音只在本机合成，像水滴落在玻璃上。',
  },
  en: {
    emptySend: 'Write something first, then glide it over',
    emptyHistory: 'Nothing dropped yet. Write your first line and watch it glide over.',
    pendingDefault: 'Gliding to the computer cursor…',
    pendingRetry: 'Dropping again…',
    pendingResend: 'Resending this message…',
    failedPrefix: 'Not dropped',
    soundDescription:
      'Gentle cues for gliding, landing, and missing. Synthesized on this device like water drops on glass.',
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
              <HistoryControlDock
                className="chat stream-dock"
                tabsClassName="hc-tabs stream-tabs"
                tabClassName="hc-tab"
                indicatorClassName="hc-indicator"
                panelsClassName="hc-panels"
                historyPanelClassName="hc-history-panel stream-history"
                controlPanelClassName="hc-control-panel stream-control"
                history={<HistoryList className="bubble-list" />}
              />

              <ThemeNotice className="notice" />

              <QuickBar />

              <TargetStrip />
              <section className="dock" aria-label={L.dockAria}>
                <div className="dock-row">
                  <label className="sr-only" htmlFor="composer">
                    {L.composerLabel}
                  </label>
                  <ComposerTextarea rows={1} placeholder={L.placeholder} />
                </div>
                <div className="dock-foot">
                  <ComposerTools />
                  <CharCount />
                  <SendButton
                    className="send"
                    busyClassName="is-sending"
                    idleLabel={L.sendAriaIdle}
                    busyLabel={L.sendAriaBusy}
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
                  </SendButton>
                </div>
              </section>
            </AppBody>
          </AuthStage>
        </main>
      </div>
    </>
  );
}

const liuxianTheme: ThemeDefinition = {
  soundProfile: 'flow',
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
    let meta: string = historyTimeHtml(message, lang);
    let body: string = historyTextHtml(message, 'bubble-text');
    if (message.status === 'delivered') {
      meta +=
        '<span class="sep" aria-hidden="true">·</span><span class="bubble-status">' +
        CHECK +
        escapeHtml(L.resolved) +
        '</span>' +
        historyActionsHtml(message, {
          busy,
          actionClassName: 'bubble-action',
          labels: L,
        });
    } else if (message.status === 'pending') {
      meta +=
        '<span class="sep" aria-hidden="true">·</span><span class="bubble-status">' +
        escapeHtml(L.pendingStatus) +
        '<span class="typing-dots" aria-hidden="true"><i></i><i></i><i></i></span></span>';
    } else {
      body += historyErrorHtml(message, lang, 'bubble-error');
      meta +=
        '<span class="sep" aria-hidden="true">·</span><span class="bubble-status">' +
        escapeHtml(L.failedStatus) +
        '</span>' +
        historyActionsHtml(message, {
          busy,
          actionClassName: 'bubble-action',
          labels: L,
        });
    }
    const content =
      '<div class="bubble-main">' +
      body +
      '</div>' +
      '<div class="bubble-meta">' +
      meta +
      '</div>';
    return historyItemHtml(message, 'bubble', animate, content);
  },
  Layout,
};

export default liuxianTheme;
