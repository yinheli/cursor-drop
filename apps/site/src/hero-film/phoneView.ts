import { T, beatInfoAt, lerp, storyFrameAt } from './timeline';
import { localizeElement, type HeroLang } from './i18n';

const PROMPT = '在不破坏任何功能的前提下，删掉一半代码';
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeInOutCubic = (p: number) => {
  const x = clamp01(p);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

type Tab = 'agents' | 'control' | 'windows' | 'stats';

function tabAt(sf: number): Tab {
  if (sf < T.tabWindows5) return 'agents';
  if (sf < T.beatsStart) return 'windows';
  if (sf < 1020) return 'control';
  if (sf < 1140) return 'agents';
  if (sf < 1260) return 'windows';
  return 'stats';
}

const CAPS = ['Esc', 'Tab', '⏎', '⌥⏎', '⇧Tab', '⌥↑', '⌘N', '⌘R', '/new'];
const AGENTS = {
  waiting: [
    { id: 'tidepay', meta: 'Claude Code', note: 'refund', age: '32m' },
    { id: 'mintrail', meta: 'Codex', note: 'contract audit', age: '55m' },
  ],
  done: [
    { id: 'recollect', meta: 'Claude Code', note: 'recall eval', age: '2h' },
    { id: 'tidepay', meta: 'Codex', note: 'webhook retries', age: '1d' },
  ],
  working: [
    { id: 'strata', meta: 'Claude Code', note: 'migrate', age: '17m' },
    { id: 'patchwork', meta: 'Claude Code', note: 'tool loop', age: '25m' },
    { id: 'kvforge', meta: 'Codex', note: 'bench · gpu-01', age: '19m', ssh: true },
  ],
  idle: [
    { id: 'strata', meta: 'pi', note: 'index tuning', age: '1d' },
    { id: 'patchwork', meta: 'Claude Code', note: 'eval · de…', age: '5h', ssh: true },
    { id: 'recollect', meta: 'Codex', note: 'embedding index', age: '3d' },
  ],
} as const;

const WINDOW_GROUPS = [
  {
    title: '已固定 2',
    pinned: true,
    items: [
      { id: 'w-term-tidepay', title: 'claude — tidepay', kind: '终端', pinned: true },
      { id: 'w-editor-patchwork', title: 'patchwork — 编辑器', kind: '编辑器', pinned: true },
    ],
  },
  {
    title: 'Dell UltraSharp U4025QW 3',
    items: [
      { id: 'w-codex-strata', title: 'codex — strata', kind: '终端' },
      { id: 'w-browser-mintrail', title: 'mintrail · localhost:3000', kind: '浏览器' },
      { id: 'w-herdr', title: 'Herdr', kind: 'Herdr' },
    ],
  },
  {
    title: 'Dell UltraSharp U3225QE 4',
    items: [
      { id: 'w-pr-recollect', title: 'PR #482 · recollect memory', kind: '浏览器' },
      { id: 'w-kvforge', title: 'kvforge · 推理基准', kind: '文档' },
      { id: 'w-recall', title: 'recall-eval.png', kind: '预览' },
      { id: 'w-notes', title: 'mintrail · 合约清单', kind: '备忘录' },
    ],
  },
  {
    title: 'MacBook Pro 内建显示器 5',
    items: [
      { id: 'w-wechat', title: '微信', kind: '微信' },
      { id: 'w-calendar', title: 'Calendar', kind: '日历' },
      { id: 'w-activity', title: 'Activity Monitor', kind: '活动监视器' },
      { id: 'w-meeting', title: '会议纪要 · 周五', kind: '备忘录' },
      { id: 'w-yuanbao', title: '元宝', kind: '元宝' },
    ],
  },
] as const;

const HOUR_BARS = [26, 9, 14, 29, 15, 4, 2, 1, 3, 4, 5, 6, 8, 9, 12, 13, 19, 21, 18, 13, 15, 10, 14, 36];

const BRANDMARK = `<svg class="pui-brandmark" viewBox="0 0 32 32" aria-hidden="true"><path d="M9.4 6.6h8.2M13.5 6.6v18.8M9.4 25.4h8.2" fill="none" stroke="currentColor" stroke-width="2.65" stroke-linecap="round"/><circle cx="23.9" cy="22.3" r="3.2" fill="#9fe3bd"/></svg>`;
const GEAR = `<svg class="pui-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.1"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21a2 2 0 1 1-4 0v-.2a1.7 1.7 0 0 0-1.1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H3a2 2 0 1 1 0-4h.2a1.7 1.7 0 0 0 1.6-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.6V3a2 2 0 1 1 4 0v.2a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.6 1H21a2 2 0 1 1 0 4h-.2a1.7 1.7 0 0 0-1.4 1z"/></svg>`;
const FILTER = `<svg class="pui-svg pui-filter" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M7 12h10M10 17h4"/></svg>`;
const ZOOM = `<svg class="pui-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/></svg>`;
const SHARE = `<svg class="pui-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="12" r="2.2"/><circle cx="17" cy="6" r="2.2"/><circle cx="17" cy="18" r="2.2"/><path d="M8 11l7-4M8 13l7 4"/></svg>`;
const PIN = `<svg class="pui-svg pui-pin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4h6l-1 6 3.5 3.2H6.5L10 10z"/><path d="M12 13.2V21"/></svg>`;
const WHEEL_UP = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 14.5L12 8.5l6 6"/></svg>`;
const WHEEL_DOWN = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9.5L12 15.5l6-6"/></svg>`;
const PAD_ACTIONS = `<span><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="10" height="11" rx="2"/><path d="M6 15V6a2 2 0 0 1 2-2h8"/></svg></span><span><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18"/></svg></span><span><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="5" width="10" height="15" rx="2"/><path d="M9.5 5V3.8h5V5M10 10h4M10 14h4"/></svg></span>`;

function setRipple(host: HTMLElement, show: boolean, state: { on: boolean }) {
  if (show === state.on) return;
  state.on = show;
  const old = host.querySelector(':scope > .tap-ripple');
  if (old) old.remove();
  if (show) {
    const s = document.createElement('span');
    s.className = 'tap-ripple';
    host.appendChild(s);
  }
}

function agentCardHTML(a: { id: string; meta: string; note: string; age: string; ssh?: boolean }, kind: string) {
  const icon =
    kind === 'waiting' ? '<span class="agent-ring is-waiting"></span>' :
    kind === 'done' ? '<span class="agent-dot is-done"></span>' :
    kind === 'working' ? '<span class="agent-spinner"></span>' :
    '<span class="agent-dot is-idle"></span>';
  return `<div class="pui-agent${kind === 'working' && a.id !== 'strata' ? ' is-loading' : ''}" data-kind="${kind}" data-id="${a.id}">
    <div class="pui-agent-top"><strong>${a.id}</strong><span class="pui-agent-status"><span class="pui-current-badge" style="display:none">当前</span>${icon}</span></div>
    <div class="pui-agent-foot"><span class="pui-agent-meta">${a.ssh ? '<i class="pui-ssh">SSH</i>' : ''}${a.meta} · ${a.note}</span><span class="pui-agent-age">${a.age}</span></div>
    <div class="pui-progress" style="display:none"><i style="width:0%"></i></div>
  </div>`;
}

function statsHTML() {
  let cells = '';
  for (let i = 0; i < 13 * 7; i++) {
    const v = (i * 7 + (i % 5) * 3 + (i % 7) * 2 + ((i * 13) % 7)) % 11;
    cells += `<i class="v${Math.min(8, v)}" style="--i:${i % 17}"></i>`;
  }
  let bars = '';
  for (let i = 0; i < HOUR_BARS.length; i++) {
    bars += `<i style="height:${HOUR_BARS[i]}%"${i === 23 ? ' class="is-peak"' : ''}></i>`;
  }
  return `<div class="pui-stats">
    <div class="pui-stats-block">
      <div class="pui-stats-head"><strong>统计范围</strong><div class="pui-seg is-small"><span class="is-active">3 个月</span><span>6 个月</span><span>1 年</span></div></div>
    </div>
    <div class="pui-stats-block">
      <div class="pui-stats-title"><strong>落字节奏</strong><span>过去 3 个月</span></div>
      <div class="pui-heat-months"><span>10 月</span><span>11 月</span><span>12 月</span></div>
      <div class="pui-heat-wrap"><div class="pui-heat-days"><span>一</span><span>三</span><span>五</span></div><div class="pui-heat">${cells}</div></div>
      <div class="pui-heat-legend"><span>最长连续 29 天 · 当前连续 24 天</span><span class="pui-heat-keys">少 <i class="v0"></i><i class="v3"></i><i class="v6"></i><i class="v9"></i> 多</span></div>
    </div>
    <div class="pui-stats-block">
      <div class="pui-stats-row"><div><strong>9,377</strong><span>条落字</span></div><div><strong>1,459,947</strong><span>字落下 <i class="pui-info">i</i></span></div><div><strong>81</strong><span>个活跃日</span></div></div>
      <div class="pui-stats-cum">累计 19,788 条 · 3,071,379 字 · 约等于 1 部《追忆似水年华》</div>
    </div>
    <div class="pui-stats-block">
      <div class="pui-stats-title"><strong>你常在几点找它</strong><span>24 小时</span></div>
      <div class="pui-hours">${bars}</div>
      <div class="pui-hours-axis"><span>0 点</span><span>6</span><span>12</span><span>18</span><span>23 点</span></div>
      <div class="pui-stats-caption">23 点是你最常找它的时间，共 1417 条 · 夜猫子</div>
    </div>
    <div class="pui-stats-block">
      <div class="pui-stats-title"><strong>一些小习惯</strong><span></span></div>
      <div class="pui-habits"><div><span>最忙的一天</span><strong>12 月 17 日 · 286 条</strong></div><div><span>最长的一条</span><strong>3,860 字</strong></div><div><span>平均每条</span><strong>156 字</strong></div></div>
    </div>
  </div>`;
}

export interface PhoneUIHandle {
  root: HTMLElement;
  update(frame: number): void;
}

export function createPhoneUI(lang: HeroLang = 'zh'): PhoneUIHandle {
  const root = document.createElement('div');
  root.className = 'phone-ui tab-agents';

  const capsHTML = CAPS.map((c) => c === '/new' ? `<span class="pui-cap-sep"></span><span class="is-new">${c}</span>` : `<span>${c}</span>`).join('');
  root.innerHTML = `
    <div class="pui-nav" style="display:none"><button class="pui-back" aria-label="返回">‹</button><strong>统计</strong><span class="pui-share">${SHARE}</span><span class="pui-brand-mini">${BRANDMARK}<b>落字</b></span></div>
    <div class="pui-head"><div class="pui-logo">${BRANDMARK}<strong>落字</strong></div><div class="pui-head-actions">${GEAR}<span>EN</span></div></div>
    <div class="pui-caps">${capsHTML}</div>
    <div class="pui-target"><span>→</span> Claude Code <em>ledger</em><i>⌄</i></div>
    <div class="pui-composer"><span class="pui-composer-text"></span><span class="pui-placeholder">输入要落下的文字…</span><i class="pui-caret" style="display:none"></i></div>
    <div class="pui-tools">
      <div class="pui-tools-left"><div class="pui-suffix" role="group" aria-label="发送后附加的按键"><span class="is-active">无</span><span>⏎</span><span>⌥⏎</span></div><span class="pui-expand">${ZOOM}</span></div>
      <span class="pui-count">0 字</span>
      <span class="pui-send"><svg width="18" height="18" viewBox="0 0 16 16"><path d="M2.5 8h10M8.5 3.8L12.7 8l-4.2 4.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
    </div>
    <div class="pui-tabs">
      <span class="pui-tab" data-tab="history">历史消息</span>
      <span class="pui-tab" data-tab="control">控制</span>
      <span class="pui-tab" data-tab="windows">窗口</span>
      <span class="pui-tab" data-tab="agents">Agents<i class="pui-dot"></i></span>
      <span class="pui-tab" data-tab="stats">统计</span>
    </div>
    <div class="pui-body"></div>`;
  localizeElement(root, lang);

  const nav = root.querySelector('.pui-nav') as HTMLElement;
  const head = root.querySelector('.pui-head') as HTMLElement;
  const caps = root.querySelector('.pui-caps') as HTMLElement;
  const target = root.querySelector('.pui-target') as HTMLElement;
  const composerEl = root.querySelector('.pui-composer') as HTMLElement;
  const composerText = root.querySelector('.pui-composer-text') as HTMLElement;
  const placeholder = root.querySelector('.pui-placeholder') as HTMLElement;
  const caret = root.querySelector('.pui-caret') as HTMLElement;
  const tools = root.querySelector('.pui-tools') as HTMLElement;
  const countEl = root.querySelector('.pui-count') as HTMLElement;
  const sendEl = root.querySelector('.pui-send') as HTMLElement;
  const tabsEl = root.querySelector('.pui-tabs') as HTMLElement;
  const tabEls = Array.from(root.querySelectorAll<HTMLElement>('.pui-tab'));
  const body = root.querySelector('.pui-body') as HTMLElement;

  // Lazily constructed tab pages, kept for the whole film.
  const pageEls: Partial<Record<Tab, HTMLElement>> = {};
  let agents: {
    page: HTMLElement;
    tidepay: HTMLElement;
    strata: HTMLElement;
    tideBadge: HTMLElement;
    tideAge: HTMLElement;
    strataBadge: HTMLElement;
    strataAge: HTMLElement;
    strataProgress: HTMLElement;
    strataBar: HTMLElement;
    strataRipple: { on: boolean };
  } | null = null;
  let control: {
    page: HTMLElement; deck: HTMLElement; wheel: HTMLElement; pad: HTMLElement;
    ticks: HTMLElement; reticle: HTMLElement; fingers: HTMLElement[];
  } | null = null;
  let windows: {
    page: HTMLElement;
    cards: Map<string, { el: HTMLElement; badge: HTMLElement; ripple: { on: boolean } }>;
  } | null = null;
  let stats: { page: HTMLElement; pulse: boolean } | null = null;

  let curTab: Tab | '' = '';
  let prevPage: HTMLElement | null = null;
  let lastComposer = '';
  let lastCount = -1;
  let lastCaret = false;
  let lastSend = '';
  const sendRipple = { on: false };
  let lastAgentsKey = '';
  let lastControlMode = '';
  let lastPadActive: boolean | null = null;
  let lastWheel = NaN;
  let lastPadX = NaN;
  let lastPadY = NaN;
  let lastWindowId = '';
  let lastWindowPressed: string | null = null;
  let lastWindowRipple: string | null = null;
  let lastStatsPulse: boolean | null = null;

  function showPageFill(tab: Tab, el: HTMLElement) {
    if (!pageEls[tab]) {
      pageEls[tab] = el;
      el.style.display = 'none';
      if (lang === 'en') localizeElement(el, lang);
      body.appendChild(el);
    }
    if (prevPage && prevPage !== el) prevPage.style.display = 'none';
    el.style.display = '';
    // Restart the entrance animation without per-frame layout work.
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    prevPage = el;
  }

  function buildAgents(): HTMLElement {
    const el = document.createElement('div');
    el.className = 'pui-agents';
    el.innerHTML = `<div class="pui-section-head"><span>Agents 10</span>${FILTER}</div>
      <div class="pui-group-title is-wait">等你处理 2</div><div class="pui-agent-grid">${AGENTS.waiting.map((a) => agentCardHTML(a, 'waiting')).join('')}</div>
      <div class="pui-group-title">已完成 2</div><div class="pui-agent-grid">${AGENTS.done.map((a) => agentCardHTML(a, 'done')).join('')}</div>
      <div class="pui-group-title is-working">工作中 3</div><div class="pui-agent-grid">${AGENTS.working.map((a) => agentCardHTML(a, 'working')).join('')}</div>
      <div class="pui-group-title">空闲 3</div><div class="pui-agent-grid">${AGENTS.idle.map((a) => agentCardHTML(a, 'idle')).join('')}</div>`;
    const findCard = (kind: string, id: string) => el.querySelector<HTMLElement>(`.pui-agent[data-kind="${kind}"][data-id="${id}"]`)!;
    const tidepay = findCard('waiting', 'tidepay');
    const strata = findCard('working', 'strata');
    agents = {
      page: el,
      tidepay,
      strata,
      tideBadge: tidepay.querySelector('.pui-current-badge') as HTMLElement,
      tideAge: tidepay.querySelector('.pui-agent-age') as HTMLElement,
      strataBadge: strata.querySelector('.pui-current-badge') as HTMLElement,
      strataAge: strata.querySelector('.pui-agent-age') as HTMLElement,
      strataProgress: strata.querySelector('.pui-progress') as HTMLElement,
      strataBar: strata.querySelector('.pui-progress i') as HTMLElement,
      strataRipple: { on: false },
    };
    localizeElement(el, lang);
    return el;
  }

  function buildControl(): HTMLElement {
    const el = document.createElement('div');
    el.className = 'pui-control';
    let ticks = '';
    for (let index = -80; index <= 80; index++) {
      const cls = index % 8 === 0 ? 'is-major' : index % 4 === 0 ? 'is-medium' : '';
      ticks += `<i${cls ? ` class="${cls}"` : ''} style="top:calc(50% + ${index * 8}px)"></i>`;
    }
    el.innerHTML = `<div class="pui-deck">
      <section class="pui-wheel is-active"><span class="pui-wheel-arrow">${WHEEL_UP}</span><div class="pui-wheel-lane"><div class="pui-wheel-ticks">${ticks}</div><span class="pui-wheel-anchor"></span></div><span class="pui-wheel-arrow">${WHEEL_DOWN}</span></section>
      <section class="pui-pad"><div class="pui-pad-grid"></div><div class="pui-pad-reticle"><span class="pui-pad-ring"></span><span class="pui-pad-dot"></span></div>
        <b class="pui-finger" style="display:none"></b><b class="pui-finger" style="display:none"></b><b class="pui-finger" style="display:none"></b>
        <div class="pui-pad-actions">${PAD_ACTIONS}</div>
      </section>
    </div>`;
    localizeElement(el, lang);
    control = {
      page: el,
      deck: el.querySelector('.pui-deck') as HTMLElement,
      wheel: el.querySelector('.pui-wheel') as HTMLElement,
      pad: el.querySelector('.pui-pad') as HTMLElement,
      ticks: el.querySelector('.pui-wheel-ticks') as HTMLElement,
      reticle: el.querySelector('.pui-pad-reticle') as HTMLElement,
      fingers: Array.from(el.querySelectorAll<HTMLElement>('.pui-finger')),
    };
    return el;
  }

  function buildWindows(): HTMLElement {
    const el = document.createElement('div');
    el.className = 'pui-windows';
    let html = `<div class="pui-section-head"><span>窗口 14</span>${FILTER}</div>`;
    for (const group of WINDOW_GROUPS) {
      html += `<div class="pui-group-title${'pinned' in group && group.pinned ? ' is-pinned' : ''}">${group.title}</div><div class="pui-window-grid">`;
      for (const w of group.items) {
        html += `<div class="pui-window" data-window-id="${w.id}"><div class="pui-window-top"><strong>${w.title}</strong>${'pinned' in w && w.pinned ? PIN : ''}</div><div class="pui-window-meta"><span class="pui-current-badge" style="display:none">当前</span><span>${w.kind}</span></div></div>`;
      }
      html += '</div>';
    }
    el.innerHTML = html;
    const cards = new Map<string, { el: HTMLElement; badge: HTMLElement; ripple: { on: boolean } }>();
    for (const card of Array.from(el.querySelectorAll<HTMLElement>('.pui-window'))) {
      cards.set(card.dataset.windowId!, {
        el: card,
        badge: card.querySelector('.pui-current-badge') as HTMLElement,
        ripple: { on: false },
      });
    }
    localizeElement(el, lang);
    windows = { page: el, cards };
    return el;
  }

  function buildStats(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.innerHTML = statsHTML();
    const el = wrap.firstElementChild as HTMLElement;
    localizeElement(el, lang);
    stats = { page: el, pulse: false };
    return el;
  }

  function setDisplay(el: HTMLElement, visible: boolean) {
    const v = visible ? '' : 'none';
    if (el.style.display !== v) el.style.display = v;
  }

  function update(frame: number) {
    const sf = storyFrameAt(frame);
    const beat = beatInfoAt(sf);
    const tab = tabAt(sf);
    const showComposer = tab !== 'stats';

    if (tab !== curTab) {
      curTab = tab;
      root.className = `phone-ui tab-${tab}`;
      setDisplay(nav, tab === 'stats');
      setDisplay(head, tab !== 'stats');
      setDisplay(caps, showComposer);
      setDisplay(target, showComposer);
      setDisplay(composerEl, showComposer);
      setDisplay(tools, showComposer);
      setDisplay(tabsEl, tab !== 'stats');
      for (const t of tabEls) t.classList.toggle('is-active', t.dataset.tab === tab);
      if (tab === 'control') {
        if (!control) buildControl();
        showPageFill('control', control!.page);
      } else if (tab === 'agents') {
        if (!agents) buildAgents();
        showPageFill('agents', agents!.page);
        lastAgentsKey = '';
      } else if (tab === 'windows') {
        if (!windows) buildWindows();
        showPageFill('windows', windows!.page);
        lastWindowId = '';
        lastWindowPressed = null;
        lastWindowRipple = null;
      } else {
        if (!stats) buildStats();
        showPageFill('stats', stats!.page);
        lastStatsPulse = null;
      }
    }

    if (showComposer) {
      let composer = '';
      if (sf < 194) {
        if (sf < T.typingStart) composer = '';
        else if (sf >= T.typingEnd) composer = PROMPT;
        else {
          const p = (sf - T.typingStart) / (T.typingEnd - T.typingStart);
          composer = Array.from(PROMPT).slice(0, Math.max(0, Math.ceil(p * Array.from(PROMPT).length))).join('');
        }
      }
      if (composer !== lastComposer) {
        lastComposer = composer;
        if (composer) {
          composerText.textContent = composer;
          setDisplay(composerText, true);
          setDisplay(placeholder, false);
        } else {
          composerText.textContent = '';
          setDisplay(composerText, false);
          setDisplay(placeholder, true);
        }
        const cnt = Array.from(composer).length;
        if (cnt !== lastCount) {
          lastCount = cnt;
          countEl.textContent = `${cnt} ${lang === 'en' ? 'chars' : '字'}`;
        }
      }
      const typing = sf >= T.typingStart - 2 && sf < T.typingEnd;
      const hold = sf >= T.typingEnd && (sf - T.typingEnd) % 50 < 30;
      const caretOn = sf < 194 && (typing || hold);
      if (caretOn !== lastCaret) {
        lastCaret = caretOn;
        setDisplay(caret, caretOn);
      }
      const sendPress = sf >= T.pressDown && sf < T.click ? 'down' : sf >= T.click && sf < T.pressIdle ? 'clicked' : 'idle';
      if (sendPress !== lastSend) {
        lastSend = sendPress;
        sendEl.className = `pui-send${sendPress !== 'idle' ? ' is-' + sendPress : ''}`;
      }
      setRipple(sendEl, sendPress === 'clicked', sendRipple);
    }

    if (tab === 'agents' && agents) {
      const agentPhase = sf < T.phaseBlocked ? 0 : sf < T.shot5FadeStart ? 1 : sf < 1020 ? 2 : 3;
      const strataClicked = sf >= 1074;
      const strataLoading = strataClicked && sf < 1116;
      const strataProgress = clamp01((sf - 1074) / 42);
      const pressedStrata = sf >= 1066 && sf < 1074;
      const activeAgentId = strataClicked ? 'strata' : 'tidepay';
      const key = `${agentPhase}|${activeAgentId}|${strataLoading}|${pressedStrata}`;
      if (key !== lastAgentsKey) {
        lastAgentsKey = key;
        const a = agents;
        a.tidepay.classList.toggle('is-focused', activeAgentId === 'tidepay');
        a.strata.classList.toggle('is-focused', activeAgentId === 'strata');
        a.strata.classList.toggle('is-pressed', pressedStrata);
        a.strata.classList.toggle('is-loading', strataLoading);
        // working cards are always loading; waiting card no spinner class
        setDisplay(a.tideBadge, activeAgentId === 'tidepay');
        setDisplay(a.strataBadge, activeAgentId === 'strata');
        const showProgress = strataClicked;
        setDisplay(a.strataProgress, showProgress);
        if (showProgress) {
          a.strataBar.style.width = `${(strataLoading ? strataProgress * 100 : 100).toFixed(1)}%`;
          a.strataAge.textContent = strataLoading ? (lang === 'en' ? 'Reading…' : '读取中…') : (lang === 'en' ? 'Done' : '已完成');
        } else {
          a.strataBar.style.width = '0%';
          a.strataAge.textContent = '17m';
        }
        setRipple(a.strata, pressedStrata, a.strataRipple);
      } else if (strataLoading) {
        const a = agents;
        a.strataBar.style.width = `${(strataProgress * 100).toFixed(1)}%`;
      }
    }

    if (tab === 'control' && control) {
      let controlMode: 'wheel' | 'pad' | 'three' = 'wheel';
      let wheel = 0;
      let padX = 0;
      let padY = 0;
      let padActive = false;
      if (beat && beat.idx === 0) {
        controlMode = 'wheel';
        const p = easeInOutCubic(clamp01((beat.bf - 16) / 72));
        wheel = -((576 * p) % 64);
      } else if (beat && beat.idx === 1) {
        controlMode = 'pad';
        const p = easeInOutCubic(clamp01((beat.bf - 14) / 58));
        padX = lerp(78, -68, p);
        padY = lerp(58, -62, p) - Math.sin(Math.PI * p) * 38;
        padActive = beat.bf >= 10 && beat.bf <= 104;
      } else if (beat && beat.idx === 2) {
        controlMode = 'three';
        const p = easeInOutCubic(clamp01((beat.bf - 14) / 56));
        padX = lerp(46, -16, p);
        padY = lerp(94, -86, p);
        padActive = beat.bf >= 10 && beat.bf <= 104;
      }
      const c = control;
      if (controlMode !== lastControlMode) {
        lastControlMode = controlMode;
        c.deck.className = `pui-deck${controlMode === 'wheel' ? ' is-wheel-active' : ''}${padActive ? ' is-pad-active' : ''}${controlMode === 'three' ? ' is-three' : ''}`;
        c.wheel.className = `pui-wheel${controlMode === 'wheel' ? ' is-active' : ''}`;
        c.pad.className = `pui-pad${padActive ? ' is-active' : ''}${controlMode === 'three' ? ' is-three' : ''}`;
        for (const f of c.fingers) setDisplay(f, controlMode === 'three');
        lastPadX = NaN;
        lastPadY = NaN;
        lastPadActive = null;
      }
      if (padActive !== lastPadActive) {
        lastPadActive = padActive;
        c.deck.classList.toggle('is-pad-active', padActive);
        c.pad.classList.toggle('is-active', padActive);
      }
      if (wheel !== lastWheel) {
        lastWheel = wheel;
        c.ticks.style.transform = `translateY(${wheel.toFixed(2)}px)`;
      }
      if (padX !== lastPadX) {
        lastPadX = padX;
        c.pad.style.setProperty('--pad-x', `${padX.toFixed(1)}px`);
        c.reticle.style.transform = `translate(calc(-50% + ${padX.toFixed(2)}px), calc(-50% + ${padY.toFixed(2)}px))`;
        if (controlMode === 'three') {
          for (let i = 0; i < 3; i++) {
            c.fingers[i].style.left = `calc(50% + ${(padX + [-40, 0, 40][i]).toFixed(1)}px)`;
          }
        }
      }
      if (padY !== lastPadY) {
        lastPadY = padY;
        c.pad.style.setProperty('--pad-y', `${padY.toFixed(1)}px`);
        c.reticle.style.transform = `translate(calc(-50% + ${padX.toFixed(2)}px), calc(-50% + ${padY.toFixed(2)}px))`;
        if (controlMode === 'three') {
          for (let i = 0; i < 3; i++) {
            c.fingers[i].style.top = `calc(50% + ${(padY + (i === 1 ? 4 : 18)).toFixed(1)}px)`;
          }
        }
      }
    }

    if (tab === 'windows' && windows) {
      let windowId = 'w-term-tidepay';
      if (sf >= T.tabWindows5 && sf < T.beatsStart) windowId = 'w-editor-patchwork';
      else if (beat?.idx === 4) windowId = 'w-browser-mintrail';
      let pressed: string | null = null;
      if (sf >= 488 && sf < 496) pressed = 'w-editor-patchwork';
      else if (beat?.idx === 4 && beat.bf >= 44 && beat.bf < 52) pressed = 'w-browser-mintrail';
      let ripple: string | null = null;
      if (sf >= 496 && sf < 540) ripple = 'w-editor-patchwork';
      else if (beat?.idx === 4 && beat.bf >= 52 && beat.bf < 96) ripple = 'w-browser-mintrail';
      if (windowId !== lastWindowId) {
        lastWindowId = windowId;
        for (const [id, c] of windows.cards) {
          const active = id === windowId;
          c.el.classList.toggle('is-current', active);
          setDisplay(c.badge, active);
        }
      }
      if (pressed !== lastWindowPressed) {
        if (lastWindowPressed) windows.cards.get(lastWindowPressed)?.el.classList.remove('is-pressed');
        if (pressed) windows.cards.get(pressed)?.el.classList.add('is-pressed');
        lastWindowPressed = pressed;
      }
      if (ripple !== lastWindowRipple) {
        if (lastWindowRipple) {
          const c = windows.cards.get(lastWindowRipple);
          if (c) setRipple(c.el, false, c.ripple);
        }
        if (ripple) {
          const c = windows.cards.get(ripple);
          if (c) setRipple(c.el, true, c.ripple);
        }
        lastWindowRipple = ripple;
      }
    }

    if (tab === 'stats' && stats) {
      const pulse = !!beat && beat.idx === 5 && beat.bf >= 14;
      if (pulse !== lastStatsPulse) {
        lastStatsPulse = pulse;
        stats.page.classList.toggle('is-pulse', pulse);
      }
    }
  }

  return { root, update };
}
