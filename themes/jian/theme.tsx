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
  sheetHeadLeft: string;
  sheetLabel: string;
  placeholder: string;
  sendAriaIdle: string;
  sendAriaBusy: string;
  sendSeal: string[];
  lettersTitle: string;
  pendingMeta: string;
  pendingAction: string;
  sealDelivered: string;
  sealPending: string;
  sealFailed: string;
  sealLabelDelivered: string;
  sealLabelPending: string;
  sealLabelFailed: string;
}

const labels: Record<Language, Labels> = {
  zh: {
    ...historyActionLabels('zh'),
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
    pendingAction: '落字中…',
    sealDelivered: '已落',
    sealPending: '落字',
    sealFailed: '未落',
    sealLabelDelivered: '已落字',
    sealLabelPending: '正在落字',
    sealLabelFailed: '未落字',
  },
  en: {
    ...historyActionLabels('en'),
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
    pendingAction: 'Dropping…',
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
    emptySend: '先写一句，再落字',
    emptyHistory: '还没有落过字。写下第一句，它会出现在这里。',
    pendingDefault: '正在落字到电脑…',
    pendingRetry: '正在重新落字…',
    pendingResend: '正在重发这一句…',
    failedPrefix: '未落字',
    soundDescription: '落字、送达和未落时的轻提示。声音只在本机合成，不播放外部音频。',
  },
  en: {
    emptySend: 'Write something first, then drop it',
    emptyHistory: 'Nothing dropped yet. Write your first line and it will appear here.',
    pendingDefault: 'Dropping to the computer…',
    pendingRetry: 'Dropping again…',
    pendingResend: 'Resending this message…',
    failedPrefix: 'Not dropped',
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
              <section className="sheet" aria-label={L.sheetLabel}>
                <div className="sheet-head">
                  <span>{L.sheetHeadLeft}</span>
                  <span className="sheet-date" data-today>
                    {todayLabel(lang)}
                  </span>
                </div>
                <QuickBar />
                <TargetStrip />
                <label className="sr-only" htmlFor="composer">
                  {L.sheetLabel}
                </label>
                <ComposerTextarea rows={4} placeholder={L.placeholder} />
                <div className="sheet-foot">
                  <ComposerTools />
                  <div className="send-cluster">
                    <CharCount />
                    <SendButton
                      className="seal-btn"
                      busyClassName="is-sending"
                      idleLabel={L.sendAriaIdle}
                      busyLabel={L.sendAriaBusy}
                    >
                      {L.sendSeal.map((part, index) => (
                        <span key={index}>{part}</span>
                      ))}
                    </SendButton>
                  </div>
                </div>
              </section>

              <ThemeNotice className="notice" />

              <HistoryControlDock
                className="letters"
                tabsClassName="hc-tabs jian-tabs"
                tabClassName="hc-tab"
                indicatorClassName="hc-indicator"
                panelsClassName="hc-panels"
                historyPanelClassName="hc-history-panel letters-history"
                controlPanelClassName="hc-control-panel letters-control"
                history={<HistoryList className="letter-list" />}
              />
            </AppBody>
          </AuthStage>
        </main>
      </div>
    </>
  );
}

const jianTheme: ThemeDefinition = {
  soundProfile: 'jian',
  copy,
  loadMoreAt: 'bottom',
  renderHistoryItem(message, { busy, animate, lang }) {
    const L = labels[lang];
    let meta: string = historyTimeHtml(message, lang);
    if (message.status === 'pending') {
      meta +=
        '<span class="sep" aria-hidden="true">·</span><span>' +
        escapeHtml(L.pendingMeta) +
        '</span>';
    }
    const action = historyActionsHtml(message, {
      busy,
      actionClassName: 'link-btn',
      labels: L,
      pendingAction: L.pendingAction,
    });
    const error = historyErrorHtml(message, lang, 'letter-error');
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
    const content =
      '<div class="letter-main">' +
      historyTextHtml(message, 'letter-text') +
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
      '</span>';
    return historyItemHtml(message, 'letter', animate, content);
  },
  Layout,
};

export default jianTheme;
