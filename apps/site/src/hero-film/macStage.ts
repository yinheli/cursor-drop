import { T, storyFrameAt } from './timeline';
import { localizeElement, type HeroLang } from './i18n';

const CMD = 'delete half the codebase without breaking anything';
const TOOL_ROWS = [
  { name: 'Read', arg: 'repository', line: 'Reading repository… 148 files' },
  { name: 'Edit', arg: '74 files', line: 'Removing 74 files · public API kept' },
  { name: 'Bash', arg: 'tests', line: 'Running tests… 312 passed' },
];
const FINAL = 'Done in 4m 12s · decision log → .agent/decisions.md';
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeOutCubic = (p: number) => 1 - Math.pow(1 - clamp01(p), 3);
const easeInOutCubic = (p: number) => {
  const x = clamp01(p);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

const APPLE_LOGO = `<svg class="mv2-apple" viewBox="0 0 384 512" fill="currentColor" aria-hidden="true"><path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z"/></svg>`;
const CLAUDE_MARK = `<svg class="mv2-claude-mark" viewBox="0 0 240 160" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" shape-rendering="geometricPrecision"><path d="M180 120H160V160H140V120H100V160H80V120H60V160H40V80H0V40H40V0H200V40H240V80H200V160H180V120Z" fill="#D97757"/><path d="M80 20V40H60V20H80ZM180 20V40H160V20H180Z" fill="#141413"/></svg>`;
const CHECK = `<svg viewBox="0 0 12 12" style="display:none"><path d="M2.2 6.3l2.5 2.4 5-5.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const MAC_ICON_BASE = './hero/icons/mac';
const DOCK_ICONS = ['finder', 'safari', 'messages', 'mail', 'photos', 'notes', 'calendar', 'terminal', 'claude', 'music'];

const CODE_LINES = [
  ['12', `<em>export function</em> reconcile(queue) {`],
  ['13', `  <em>const</em> pending = queue.filter(isRetry);`],
  ['14', `  <em>for</em> (<em>const</em> item <em>of</em> pending) {`],
  ['15', `    <em>if</em> (item.attempts &gt; 3) settle(item);`],
  ['16', `    <em>else</em> schedule(item, backoff(item));`],
  ['17', `  }`],
  ['18', `  <em>return</em> queue.length;`],
  ['19', `}`],
];

function shellHTML() {
  const menu = ['访达', '文件', '编辑', '显示', '前往', '窗口', '帮助'].map((m, i) => `<span${i === 0 ? ' class="is-strong"' : ''}>${m}</span>`).join('');
  const dock = DOCK_ICONS.map((k) => `<span class="mv2-dock-slot${k === 'terminal' ? ' is-running' : ''}"><span class="dock-ico is-img"><img src="${MAC_ICON_BASE}/${k}.webp" alt="" draggable="false" loading="lazy" decoding="async"></span></span>`).join('');
  const code = CODE_LINES.map(([n, c]) => `<div><b>${n}</b><span>${c}</span></div>`).join('');
  return `<div class="mv2">
    <div class="mv2-wall" aria-hidden="true"><span class="mv2-wall-orb a"></span><span class="mv2-wall-orb b"></span><span class="mv2-wall-orb c"></span></div>
    <header class="mv2-menubar">${APPLE_LOGO}${menu}<span class="mv2-menubar-gap"></span>
      <svg class="mv2-menu-ico" viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.3" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10.4 10.4L14 14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
      <svg class="mv2-menu-ico" viewBox="0 0 16 12"><path d="M1.2 4.2C4.8.8 11.2.8 14.8 4.2M3.6 6.8C6 4.4 10 4.4 12.4 6.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="9.8" r="1.3" fill="currentColor"/></svg>
      <span class="mv2-batt"><i></i></span><span class="mv2-date"></span><span class="mv2-time"></span>
    </header>
    <div class="mv2-desk-icons" aria-hidden="true">
      <div class="mv2-desk-icon"><img src="${MAC_ICON_BASE}/disk.webp" alt="" draggable="false" loading="lazy" decoding="async"><span>Macintosh HD</span></div>
      <div class="mv2-desk-icon"><img src="${MAC_ICON_BASE}/folder.webp" alt="" draggable="false" loading="lazy" decoding="async"><span>ledger</span></div>
    </div>
    <div class="mv2-editor">
      <div class="mv2-winbar"><span class="mv2-dots"><i></i><i></i><i></i></span><span>patchwork — 编辑器</span></div>
      <div class="mv2-tabs"><b>reconcile.ts</b><span>queue.ts</span><span>retry.ts</span></div>
      <div class="mv2-code">${code}</div>
    </div>
    <div class="mv2-browser">
      <div class="mv2-winbar"><span class="mv2-dots"><i></i><i></i><i></i></span><span>mintrail · localhost:3000</span></div>
      <div class="mv2-browser-body"><span class="mv2-kicker">mintrail</span><strong>Local preview</strong>
        <div class="mv2-cards"><span>contracts<b>12</b></span><span>queue<b>3</b></span><span>status<b class="is-ok">ready</b></span></div>
        <div class="mv2-lines"><i></i><i></i><i></i></div>
      </div>
    </div>
    <section class="mv2-term">
      <header class="mv2-term-bar"><span class="mv2-dots"><i></i><i></i><i></i></span><span class="mv2-term-title">Claude Code — ledger</span><span class="mv2-term-secure">local</span></header>
      <div class="mv2-term-body">
        <div class="mv2-term-head">${CLAUDE_MARK}<div class="mv2-term-id"><strong>Claude Code</strong><span>ledger · trim-ledger · /loop until done</span><small>~/code/ledger</small></div>
          <span class="mv2-status"><i class="mv2-spin"></i>${CHECK}<span class="mv2-status-text">Working</span></span></div>
        <div class="mv2-cmd"><span class="mv2-chev">›</span><span class="mv2-cmd-text"></span><i class="mv2-caret"></i></div>
        <div class="mv2-out">
          ${TOOL_ROWS.map((r) => `<div class="mv2-row"><span class="mv2-row-head"><i class="mv2-dot"></i><b>${r.name}</b><em>(${r.arg})</em></span><span class="mv2-row-sub" style="display:none"><i>⎿</i><span class="mv2-row-text"></span></span></div>`).join('')}
          <div class="mv2-final" style="display:none"><i class="mv2-dot is-final"></i><span class="mv2-final-text"></span></div>
          <div class="mv2-working" style="display:none"><i class="mv2-spin"></i> Working…</div>
        </div>
        <footer class="mv2-term-foot"><span class="mv2-foot-prompt">›</span><span class="mv2-foot-cursor"></span><span class="mv2-foot-mode">⏵⏵ auto mode on</span><span class="mv2-foot-hint">(shift+tab to cycle)</span></footer>
      </div>
    </section>
    <div class="mv2-dock">${dock}<span class="mv2-dock-sep"></span><span class="mv2-dock-slot is-trash"><span class="dock-ico is-img"><img src="${MAC_ICON_BASE}/trash.webp" alt="" draggable="false" loading="lazy" decoding="async"></span></span></div>
  </div>`;
}

export interface MacStageHandle {
  el: HTMLElement;
  update(frame: number): void;
}

export function createMacStage(lang: HeroLang = 'zh'): MacStageHandle {
  const root = document.createElement('div');
  root.className = 'mac-shot is-main';
  root.innerHTML = shellHTML();
  localizeElement(root, lang);
  root.style.display = 'none';

  const mv2 = root.querySelector('.mv2') as HTMLElement;
  const dateEl = root.querySelector('.mv2-date') as HTMLElement;
  const timeEl = root.querySelector('.mv2-time') as HTMLElement;
  const cmdText = root.querySelector('.mv2-cmd-text') as HTMLElement;
  const caret = root.querySelector('.mv2-caret') as HTMLElement;
  const statusEl = root.querySelector('.mv2-status') as HTMLElement;
  const statusSpinner = statusEl.querySelector('.mv2-spin') as HTMLElement;
  const statusCheck = statusEl.querySelector('svg') as SVGElement;
  const statusText = statusEl.querySelector('.mv2-status-text') as HTMLElement;
  const rowEls = Array.from(root.querySelectorAll<HTMLElement>('.mv2-row'));
  const rowSubEls = rowEls.map((r) => r.querySelector('.mv2-row-sub') as HTMLElement);
  const rowTextEls = rowEls.map((r) => r.querySelector('.mv2-row-text') as HTMLElement);
  const rowDotEls = rowEls.map((r) => r.querySelector('.mv2-dot') as HTMLElement);
  const finalEl = root.querySelector('.mv2-final') as HTMLElement;
  const finalText = root.querySelector('.mv2-final-text') as HTMLElement;
  const workingEl = root.querySelector('.mv2-working') as HTMLElement;
  const footCursor = root.querySelector('.mv2-foot-cursor') as HTMLElement;

  const cmdChars = Array.from(CMD);
  const rowChars = TOOL_ROWS.map((r) => Array.from(r.line));
  const finalChars = Array.from(FINAL);

  let shown = false;
  let wideState: boolean | null = null;
  let liftedState: boolean | null = null;
  let compactState: boolean | null = null;
  let tinyState: boolean | null = null;
  let lastOp = -1;
  let lastTermKey = '';
  let lastDate = '';
  let lastClock = '';
  let termFinalApplied = false;

  const setClock = () => {
    const d = new Date();
    const dl = lang === 'en'
      ? `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]}, ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]} ${d.getDate()}`
      : `${d.getMonth() + 1}月${d.getDate()}日 周${'日一二三四五六'[d.getDay()]}`;
    const tl = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    if (dl !== lastDate) { lastDate = dl; dateEl.textContent = dl; }
    if (tl !== lastClock) { lastClock = tl; timeEl.textContent = tl; }
  };
  setClock();
  window.setInterval(() => { if (shown) setClock(); }, 15000);

  let curWidth = 0;
  const measure = () => {
    if (!shown) return;
    const w = mv2.clientWidth;
    if (w === curWidth) return;
    curWidth = w;
    const compact = w > 0 && w < 620;
    if (compact !== compactState) {
      compactState = compact;
      mv2.classList.toggle('is-compact', compact);
    }
    const hgt = mv2.clientHeight;
    const tiny = compact && hgt > 0 && hgt < 190;
    if (tiny !== tinyState) {
      tinyState = tiny;
      mv2.classList.toggle('is-tiny', tiny);
    }
    const base = compact ? Math.max(8.2, w * 0.024) : Math.max(7.2, w * 0.0112);
    mv2.style.fontSize = `${base.toFixed(3)}px`;
  };
  const ro = new ResizeObserver(measure);
  ro.observe(mv2);

  function updateTerminal(sf: number) {
    const doneWide = sf >= T.shot5FadeStart;
    if (doneWide && termFinalApplied) return;
    let typed = 0;
    if (sf >= T.termTypeStart) {
      typed = Math.floor(clamp01((sf - T.termTypeStart) / (T.termTypeEnd - T.termTypeStart)) * cmdChars.length);
    }
    if (doneWide) typed = cmdChars.length;
    const entered = doneWide || sf >= T.termEnter;
    const done = doneWide || sf >= T.doneFrame;
    const finalP = doneWide ? 1 : clamp01((sf - T.lineStarts[3]) / T.lineDurations[3]);
    const showWorking = entered && !done && !doneWide;
    const caretOn = doneWide ? false : Math.floor((sf - T.termEnter) / 30) % 2 === 0;

    // key includes everything that changes terminal text/classes
    const rowP = [0, 0, 0];
    for (let i = 0; i < 3; i++) rowP[i] = doneWide ? 1 : clamp01((sf - T.lineStarts[i]) / T.lineDurations[i]);
    const key = `${doneWide ? 1 : 0}|${typed}|${entered ? 1 : 0}|${done ? 1 : 0}|${Math.round(finalP * 1000)}|${rowP.map((v) => Math.round(v * 1000)).join(',')}|${showWorking ? 1 : 0}|${caretOn ? 1 : 0}`;
    if (key === lastTermKey) return;
    lastTermKey = key;

    cmdText.textContent = cmdChars.slice(0, typed).join('');
    caret.style.display = entered ? 'none' : '';
    if (!entered) caret.style.opacity = caretOn ? '1' : '0.15';

    const statusClass = done ? 'mv2-status is-done' : 'mv2-status';
    if (statusEl.className !== statusClass) statusEl.className = statusClass;
    statusSpinner.style.display = done ? 'none' : '';
    statusCheck.style.display = done ? 'block' : 'none';
    statusText.textContent = done ? 'Done' : 'Working';

    for (let i = 0; i < 3; i++) {
      const p = rowP[i];
      const complete = p >= 1;
      const row = rowEls[i];
      row.classList.toggle('is-in', p > 0);
      row.classList.toggle('is-complete', complete);
      const dot = rowDotEls[i];
      dot.className = `mv2-dot${complete ? ' is-done' : p > 0 ? ' is-live' : ''}`;
      if (p > 0) {
        rowSubEls[i].style.display = '';
        const chars = rowChars[i];
        rowTextEls[i].textContent = chars.slice(0, Math.max(1, Math.round(chars.length * p))).join('');
      } else {
        rowSubEls[i].style.display = 'none';
        rowTextEls[i].textContent = '';
      }
    }
    if (entered && finalP > 0) {
      finalEl.style.display = '';
      finalText.textContent = finalChars.slice(0, Math.round(finalChars.length * finalP)).join('');
    } else {
      finalEl.style.display = 'none';
      finalText.textContent = '';
    }
    workingEl.style.display = showWorking ? '' : 'none';
    footCursor.style.opacity = done ? '0.25' : '0.9';
    if (doneWide) termFinalApplied = true;
  }

  return {
    el: root,
    update(frame: number) {
      const sf = storyFrameAt(frame);
      const mainIn = easeOutCubic(clamp01((sf - T.macInStart) / 22));
      const fadeDur = T.shot5FadeEnd - T.shot5FadeStart;
      const mainOut = 1 - easeInOutCubic(clamp01((sf - T.shot5FadeStart) / fadeDur));
      const wideIn = easeOutCubic(clamp01((sf - T.wideInStart) / T.wideInDuration));
      const wideOut = 1 - easeInOutCubic(clamp01((sf - T.wideOutStart) / T.wideOutDuration));
      const mainOp = sf >= T.macInStart && sf < T.wideInStart ? mainIn * mainOut : 0;
      const wideOp = sf >= T.wideInStart && sf < T.wideOutStart + T.wideOutDuration ? wideIn * wideOut : 0;
      const alive = mainOp > 0.001 || wideOp > 0.001;

      if (alive !== shown) {
        shown = alive;
        root.style.display = alive ? '' : 'none';
        if (alive) {
          setClock();
          curWidth = 0;
          measure();
        }
      }
      if (!alive) return;

      const wide = wideOp > 0;
      const sceneOpacity = (() => {
        const intro = easeInOutCubic(clamp01((frame - 90) / 24));
        const outro = 1 - easeInOutCubic(clamp01((frame - 1470) / 24));
        if (frame < 90) return 0;
        if (frame < 114) return intro;
        if (frame < 1470) return 1;
        if (frame < 1494) return outro;
        return 0;
      })();
      const op = (wide ? wideOp : mainOp) * sceneOpacity;
      if (Math.abs(op - lastOp) > 0.0005) {
        lastOp = op;
        root.style.opacity = op.toFixed(4);
      }
      if (wideState !== wide) {
        wideState = wide;
        root.className = `mac-shot ${wide ? 'is-wide' : 'is-main'}`;
        mv2.classList.toggle('is-wide', wide);
        if (wide) {
          updateTerminal(T.shot5FadeStart);
        } else {
          termFinalApplied = false;
          lastTermKey = '';
        }
      }
      const lifted = !wide && sf >= 496;
      if (lifted !== liftedState) {
        liftedState = lifted;
        mv2.classList.toggle('is-lifted', lifted);
      }
      if (!wide) updateTerminal(sf);
      if (curWidth === 0) measure();
    },
  };
}
