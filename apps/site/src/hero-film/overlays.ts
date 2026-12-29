import { KUNGFU_EDITOR_LINES, KUNGFU_SCROLL_LINES } from './kungfuSnippet';
import {
  BEATS_END,
  BEATS_START,
  DURATION,
  LABELS,
  T,
  beatInfoAt,
  clock,
  lerp,
  openingWaveAt,
  sceneOpacityAt,
  sloganOpacityAt,
  sloganSweepAt,
  storyFrameAt,
} from './timeline';
import { localizeElement } from './i18n';

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeOutCubic = (p: number) => 1 - Math.pow(1 - clamp01(p), 3);
const easeInOutCubic = (p: number) => {
  const x = clamp01(p);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const RUST_RE = /(\/\/.*$|"(?:\\.|[^"\\])*"|\b(?:let|mut|if|else|for|while|loop|match|return|pub|fn|async|await|struct|enum|impl|use|mod|const|static|ref|self|Some|None|Ok|Err|true|false)\b|\b(?:u8|u16|u32|u64|i32|i64|usize|String|Vec|Option|Result|IpAddr|Ipv4Addr)\b|\b\d+\b)/g;
const KW_RE = /^(let|mut|if|else|for|while|loop|match|return|pub|fn|async|await|struct|enum|impl|use|mod|const|static|ref|self|Some|None|Ok|Err|true|false)$/;
const TYPE_RE = /^(u8|u16|u32|u64|i32|i64|usize|String|Vec|Option|Result|IpAddr|Ipv4Addr)$/;

function highlightRust(text: string) {
  const parts = text.split(RUST_RE);
  let out = '';
  for (const p of parts) {
    if (!p) continue;
    let cls = '';
    if (p.startsWith('//')) cls = 'c-com';
    else if (p.startsWith('"')) cls = 'c-str';
    else if (/^\d+$/.test(p)) cls = 'c-num';
    else if (KW_RE.test(p)) cls = 'c-kw';
    else if (TYPE_RE.test(p)) cls = 'c-type';
    out += cls ? `<span class="${cls}">${escapeHtml(p)}</span>` : escapeHtml(p);
  }
  return out;
}

function codeLinesHTML(lines: { no: number; text: string }[]) {
  let out = '';
  for (const l of lines) {
    out += `<div><b>${l.no}</b><span>${highlightRust(l.text || ' ')}</span></div>`;
  }
  return out;
}

const CURSOR_SVG = `<svg width="20" height="25" viewBox="0 0 26 32" fill="none"><path d="M3 2.5L22.5 16.5L13.6 18.1L17.7 27.5L13.7 29.2L9.6 19.6L3 23.5V2.5Z" fill="#1c2c24" stroke="#fbf9f4" stroke-width="1.8" stroke-linejoin="round"/></svg>`;

function buildCard(idx: number, lang: 'zh' | 'en'): HTMLElement {
  const el = document.createElement('div');
  if (idx === 0 || idx === 1) {
    const mode = idx;
    el.className = 'beat-panel-card beat-code';
    el.innerHTML = `<div class="bp-bar"><i></i><i></i><i></i><span>kungfu — src/dns/dns_handler.rs</span><em>Rust</em></div>
      <div class="bp-subbar"><b>dns_handler.rs</b><span>dns_table.rs</span><span>mod.rs</span><em>github.com/yinheli/kungfu</em></div>
      <div class="bp-code-body"><div class="bp-code-scroll">${codeLinesHTML(mode === 0 ? KUNGFU_SCROLL_LINES : KUNGFU_EDITOR_LINES)}</div>${mode === 1 ? `<span class="bp-run">${lang === 'en' ? 'Run tests' : '运行测试'}</span><span class="bp-cursor">${CURSOR_SVG}</span>` : ''}</div>`;
  } else if (idx === 2) {
    el.className = 'beat-panel-card beat-spaces';
    el.innerHTML = `<div class="spaces-track">
      <div class="space-page"><div class="space-glow a"></div><div class="mini-win one"><div class="mini-bar"><i></i><i></i><i></i><span>codex — strata</span></div><div class="mini-lines"><i></i><i></i><i></i><i></i></div></div><div class="mini-win two"><div class="mini-bar"><i></i><i></i><i></i><span>mintrail · localhost:3000</span></div><div class="mini-cards"><i></i><i></i><i></i></div></div></div>
      <div class="space-page"><div class="space-glow b"></div><div class="mini-win one"><div class="mini-bar"><i></i><i></i><i></i><span>patchwork — 编辑器</span></div><div class="mini-lines"><i></i><i></i><i></i><i></i><i></i></div></div><div class="mini-win two"><div class="mini-bar"><i></i><i></i><i></i><span>mintrail · 合约清单</span></div><div class="mini-lines"><i></i><i></i><i></i></div></div></div>
    </div><div class="space-dots"><i class="on"></i><i></i></div>`;
  } else if (idx === 3) {
    el.className = 'beat-panel-card beat-stack';
    el.innerHTML = `<div class="stack-win editor"><div class="mini-bar"><i></i><i></i><i></i><span>patchwork — 编辑器</span></div><div class="mini-lines"><i></i><i></i><i></i><i></i></div></div>
      <div class="stack-win browser"><div class="mini-bar"><i></i><i></i><i></i><span>mintrail · localhost:3000</span></div><div class="mini-cards"><i></i><i></i><i></i></div></div>
      <div class="stack-win term"><div class="mini-bar"><i></i><i></i><i></i><span>claude — tidepay</span></div><div class="mini-lines term-lines"><i></i><i></i><i></i><i></i></div></div>`;
  } else if (idx === 4) {
    el.className = 'beat-panel-card beat-winfocus';
    el.innerHTML = `<div class="wf-behind a"><div class="mini-bar"><i></i><i></i><i></i><span>patchwork — 编辑器</span></div><div class="mini-lines"><i></i><i></i><i></i></div></div>
      <div class="wf-behind b"><div class="mini-bar"><i></i><i></i><i></i><span>kvforge · 推理基准</span></div><div class="mini-lines"><i></i><i></i></div></div>
      <div class="wf-front"><div class="mini-bar"><i></i><i></i><i></i><span>mintrail · localhost:3000</span></div><div class="wf-page"><span class="wf-kicker">mintrail</span><strong>Local preview</strong><div class="wf-cards"><span>contracts<b>12</b></span><span>queue<b>3</b></span><span>status<b class="ok">ready</b></span></div><div class="mini-lines"><i></i><i></i><i></i></div></div></div>`;
  } else {
    el.className = 'beat-panel-card beat-stats';
    let cells = '';
    for (let i = 0; i < 13 * 5; i++) {
      const v = (i * 7 + (i % 5) * 3) % 11;
      cells += `<i class="v${v}"></i>`;
    }
    el.innerHTML = `<div class="stats-head"><strong>${lang === 'en' ? 'Writing rhythm' : '落字节奏'}</strong><span>${lang === 'en' ? 'Last 3 months' : '过去 3 个月'}</span></div><div class="stats-heat">${cells}</div><div class="stats-row"><div><strong>9,377</strong><span>${lang === 'en' ? 'drops' : '条落字'}</span></div><div><strong>1,459,947</strong><span>${lang === 'en' ? 'chars' : '字落下'}</span></div><div><strong>81</strong><span>${lang === 'en' ? 'active days' : '个活跃日'}</span></div></div>`;
  }
  localizeElement(el, lang);
  return el;
}

const EN_LABELS = ['Wheel', 'Swipe', 'Three-finger', 'Agents', 'Windows', 'Stats'];
function sloganHTML(lang: 'zh' | 'en') {
  if (lang === 'en') {
    return `<div class="slogan-overlay slogan-en" style="display:none">
      <div class="slogan-line">Your phone.</div>
      <div class="slogan-line">Your computer's <span class="slogan-sweep"><i class="slogan-sweep-bg"></i><span>remote</span></span>.</div>
    </div>`;
  }
  return `<div class="slogan-overlay" style="display:none">
    <div class="slogan-line">你的手机，</div>
    <div class="slogan-line">就是电脑<span class="slogan-sweep"><i class="slogan-sweep-bg"></i><span>遥控器</span></span>。</div>
  </div>`;
}

const WAVE_HTML = `<div class="voice-wave" style="display:none"><div class="voice-base"></div>${'<span></span>'.repeat(14)}</div>`;

const STREAK_HTML = `<div class="streak" style="display:none"></div>`;

const PLAYER_HTML = `<div class="player-bar">
  <button class="player-btn" type="button" aria-label="播放"></button>
  <span class="player-time">0:00 / 0:27</span>
  <input class="player-range" type="range" min="0" max="${DURATION - 1}" step="1" value="0" aria-label="播放进度">
  <button class="player-replay" type="button">重播</button>
</div>`;

const ICON_PLAY = `<svg viewBox="0 0 16 16" width="14" height="14"><path d="M3 2v12l10-6z" fill="currentColor"/></svg>`;
const ICON_PAUSE = `<svg viewBox="0 0 16 16" width="14" height="14"><rect x="3" y="2" width="3.4" height="12" rx="1" fill="currentColor"/><rect x="9.6" y="2" width="3.4" height="12" rx="1" fill="currentColor"/></svg>`;

function formatT(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export interface OverlaysHandle {
  nodes: HTMLElement[];
  update(frame: number): void;
  /** Optional editor hook used only for local inspection. */
}

export function createOverlays(options: { lang?: 'zh' | 'en' } = {}): OverlaysHandle {
  const lang = options.lang ?? 'zh';
  const labels = lang === 'en' ? EN_LABELS : LABELS;
  const wrap = document.createElement('div');
  wrap.innerHTML = sloganHTML(lang) + WAVE_HTML + STREAK_HTML + `<div class="beat-layer" style="display:none"><div class="beat-label"></div><div class="beat-panel-wrap"></div></div>` + PLAYER_HTML;
  const slogan = wrap.querySelector('.slogan-overlay') as HTMLElement;
  const sweepBg = wrap.querySelector('.slogan-sweep-bg') as HTMLElement;
  const wave = wrap.querySelector('.voice-wave') as HTMLElement;
  const waveBars = Array.from(wrap.querySelectorAll<HTMLElement>('.voice-wave > span'));
  const streak = wrap.querySelector('.streak') as HTMLElement;
  const beatLayer = wrap.querySelector('.beat-layer') as HTMLElement;
  const beatLabel = wrap.querySelector('.beat-label') as HTMLElement;
  const beatWrap = wrap.querySelector('.beat-panel-wrap') as HTMLElement;
  const player = wrap.querySelector('.player-bar') as HTMLElement;
  const playBtn = wrap.querySelector('.player-btn') as HTMLButtonElement;
  const timeEl = wrap.querySelector('.player-time') as HTMLElement;
  const rangeEl = wrap.querySelector('.player-range') as HTMLInputElement;
  const replayBtn = wrap.querySelector('.player-replay') as HTMLButtonElement;

  const nodes = [beatLayer, wave, streak, slogan, player];

  // ---- slogan state
  let sloganShown = false;
  let lastSloganOp = -1e9;
  let lastSweep = -1e9;
  // ---- wave state
  let waveShown = false;
  let lastWaveOp = -1e9;
  const barH = new Array<number>(14).fill(-1);
  let lastBarOp = -1e9;
  // ---- streak
  let streakShown = false;
  let lastStreakLeft = -1e9;
  let lastStreakOp = -1e9;
  // ---- beat layer
  let beatShown = false;
  let curIdx = -1;
  const panelCards: HTMLElement[] = [];
  let activeCard: HTMLElement | null = null;
  let lastBeatOp = -1e9;
  let lastLabelOp = -1e9;
  let lastWrapOp = -1e9;
  let lastWrapT = '';
  const mobileMQ = window.matchMedia('(max-width: 999px)');
  let panelHidden = mobileMQ.matches;
  const onMQ = () => { panelHidden = mobileMQ.matches; panelStyleDirty = true; lastWrapOp = -1e9; };
  mobileMQ.addEventListener('change', onMQ);
  // cached sub-panel elements
  let codeScroll: HTMLElement | null = null;
  let codeCursor: HTMLElement | null = null;
  let spacesTrack: HTMLElement | null = null;
  let spaceDots: HTMLElement[] = [];
  let stackEditor: HTMLElement | null = null;
  let stackBrowser: HTMLElement | null = null;
  let stackTerm: HTMLElement | null = null;
  let wfFront: HTMLElement | null = null;
  let statsCells: HTMLElement[] = [];
  let lastCodeScroll = -1e9;
  let lastCursorX = -1e9;
  let lastCursorY = -1e9;
  let lastSpacesP = -1e9;
  let lastDotsOn = -1;
  let lastLift = -1e9;
  let lastWinP = -1e9;
  let lastPulse = '';
  let panelStyleDirty = true;

  // ---- player state
  let lastTimeTxt = '';
  let lastRangeVal = -1;
  let lastRangeP = '';
  let lastPlayState = '';

  function bindCard(idx: number, card: HTMLElement) {
    codeScroll = codeCursor = null; spacesTrack = null; spaceDots = [];
    stackEditor = stackBrowser = stackTerm = null; wfFront = null; statsCells = [];
    lastCodeScroll = lastCursorX = lastCursorY = lastSpacesP = lastLift = lastWinP = -1e9; lastDotsOn = -1; lastPulse = '';
    if (idx === 0) {
      codeScroll = card.querySelector('.bp-code-scroll') as HTMLElement;
    } else if (idx === 1) {
      codeCursor = card.querySelector('.bp-cursor') as HTMLElement;
    } else if (idx === 2) {
      spacesTrack = card.querySelector('.spaces-track') as HTMLElement;
      spaceDots = Array.from(card.querySelectorAll<HTMLElement>('.space-dots i'));
    } else if (idx === 3) {
      stackEditor = card.querySelector('.stack-win.editor') as HTMLElement;
      stackBrowser = card.querySelector('.stack-win.browser') as HTMLElement;
      stackTerm = card.querySelector('.stack-win.term') as HTMLElement;
    } else if (idx === 4) {
      wfFront = card.querySelector('.wf-front') as HTMLElement;
    } else if (idx === 5) {
      statsCells = Array.from(card.querySelectorAll<HTMLElement>('.stats-heat i'));
    }
  }

  function ensureCard(idx: number): HTMLElement {
    if (!panelCards[idx]) {
      panelCards[idx] = buildCard(idx, lang);
    }
    return panelCards[idx];
  }

  // player events
  const ended = () => !clock.playing && clock.frame >= DURATION - 1;
  playBtn.addEventListener('click', () => {
    if (ended()) clock.replay();
    else clock.toggle();
  });
  replayBtn.addEventListener('click', () => clock.replay());
  rangeEl.addEventListener('input', () => clock.seek(Number(rangeEl.value)));
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === 'Space') {
      e.preventDefault();
      clock.toggle();
    } else if (e.key.toLowerCase() === 'r') {
      clock.replay();
    }
  });

  function updateSlogan(frame: number) {
    const op = sloganOpacityAt(frame);
    if (op <= 0.001) {
      if (sloganShown) { sloganShown = false; slogan.style.display = 'none'; }
      return;
    }
    if (!sloganShown) { sloganShown = true; slogan.style.display = ''; }
    if (Math.abs(op - lastSloganOp) > 0.0005) {
      lastSloganOp = op;
      slogan.style.opacity = op.toFixed(4);
    }
    const sweep = sloganSweepAt(frame);
    if (Math.abs(sweep - lastSweep) > 0.00005) {
      lastSweep = sweep;
      sweepBg.style.transform = `scaleX(${sweep.toFixed(4)})`;
    }
  }

  function updateWave(frame: number) {
    const sf = storyFrameAt(frame);
    const env = sf >= 200 ? 0 : openingWaveAt(sf);
    if (sf >= 200 || env <= 0.01) {
      if (waveShown) { waveShown = false; wave.style.display = 'none'; }
      return;
    }
    if (!waveShown) { waveShown = true; wave.style.display = ''; }
    const op = clamp01(env * 2.4) * sceneOpacityAt(frame);
    if (Math.abs(op - lastWaveOp) > 0.0005) {
      lastWaveOp = op;
      wave.style.opacity = op.toFixed(4);
    }
    const t = sf / 60;
    const barOp = 0.58 + 0.42 * clamp01(env);
    if (Math.abs(barOp - lastBarOp) > 0.001) {
      lastBarOp = barOp;
      for (const b of waveBars) b.style.opacity = barOp.toFixed(3);
    }
    for (let i = 0; i < 14; i++) {
      const center = 6.5;
      const spread = 1 - Math.pow(Math.abs(i - center) / 7.7, 1.6) * 0.55;
      const wobble = 0.5 + 0.5 * Math.sin(t * 13.5 + i * 1.9) * Math.cos(t * 6.1 - i * 0.83);
      const pulse = 0.5 + 0.5 * Math.sin(t * 22.7 + i * 2.6 + 0.7);
      const energy = 0.24 + 0.76 * (0.62 * wobble + 0.38 * pulse);
      const h = Math.max(3, 170 * env * spread * energy);
      if (Math.abs(h - barH[i]) > 0.08) {
        barH[i] = h;
        waveBars[i].style.height = `${h.toFixed(2)}px`;
      }
    }
  }

  function updateStreak(frame: number) {
    const sf = storyFrameAt(frame);
    if (sf < T.streakStart || sf > T.streakEnd) {
      if (streakShown) { streakShown = false; streak.style.display = 'none'; }
      return;
    }
    if (!streakShown) { streakShown = true; streak.style.display = ''; }
    const p = clamp01((sf - T.streakStart) / (T.streakEnd - T.streakStart));
    const left = lerp(-35, 115, easeInOutCubic(p));
    const op = Math.pow(Math.sin(Math.PI * p), 0.7) * 0.9 * sceneOpacityAt(frame);
    if (Math.abs(left - lastStreakLeft) > 0.01) {
      lastStreakLeft = left;
      streak.style.left = `${left.toFixed(2)}vw`;
    }
    if (Math.abs(op - lastStreakOp) > 0.0005) {
      lastStreakOp = op;
      streak.style.opacity = op.toFixed(4);
    }
  }

  function updateBeat(frame: number) {
    const sf = storyFrameAt(frame);
    const info = sf >= BEATS_START && sf < BEATS_END ? beatInfoAt(sf) : null;
    if (!info) {
      if (beatShown) { beatShown = false; beatLayer.style.display = 'none'; }
      return;
    }
    if (!beatShown) { beatShown = true; beatLayer.style.display = ''; }
    const { idx, bf } = info;
    const scene = sceneOpacityAt(frame);
    if (Math.abs(scene - lastBeatOp) > 0.0005) {
      lastBeatOp = scene;
      beatLayer.style.opacity = scene.toFixed(4);
    }
    if (idx !== curIdx) {
      curIdx = idx;
      beatLabel.textContent = labels[idx];
      lastBeatOp = scene;
      if (!panelHidden) {
        const card = ensureCard(idx);
        if (activeCard !== card) {
          beatWrap.replaceChildren(card);
          activeCard = card;
        }
        bindCard(idx, card);
      } else {
        activeCard = null;
      }
      panelStyleDirty = true;
      lastLabelOp = -1e9;
      lastWrapOp = -1e9;
    }
    const labelOp = clamp01((bf - 4) / 6) * scene;
    if (Math.abs(labelOp - lastLabelOp) > 0.0005) {
      lastLabelOp = labelOp;
      beatLabel.style.opacity = labelOp.toFixed(4);
    }
    if (panelHidden) {
      if (panelStyleDirty) {
        panelStyleDirty = false;
        beatWrap.style.display = 'none';
      }
      return;
    }
    if (panelStyleDirty) {
      panelStyleDirty = false;
      beatWrap.style.display = '';
      if (activeCard !== (panelCards[idx] || null)) {
        const card = ensureCard(idx);
        beatWrap.replaceChildren(card);
        activeCard = card;
        bindCard(idx, card);
      } else if (!activeCard) {
        const card = ensureCard(idx);
        beatWrap.replaceChildren(card);
        activeCard = card;
        bindCard(idx, card);
      }
      lastWrapOp = -1e9;
    }
    const enter = easeOutCubic(clamp01(bf / 16));
    if (Math.abs(enter - lastWrapOp) > 0.0005) {
      lastWrapOp = enter;
      beatWrap.style.opacity = enter.toFixed(4);
      const t = `translate(${lerp(36, 0, enter).toFixed(2)}px, ${lerp(14, 0, enter).toFixed(2)}px) scale(${lerp(0.985, 1, enter).toFixed(4)})`;
      if (t !== lastWrapT) { lastWrapT = t; beatWrap.style.transform = t; }
    }
    if (idx === 0 && codeScroll) {
      const p = easeInOutCubic(clamp01((bf - 16) / 72));
      const scroll = lerp(0, 430, p);
      if (Math.abs(scroll - lastCodeScroll) > 0.02) {
        lastCodeScroll = scroll;
        codeScroll.style.transform = `translateY(${-scroll.toFixed(2)}px)`;
      }
    } else if (idx === 1 && codeCursor) {
      const moveP = easeInOutCubic(clamp01((bf - 14) / 58));
      const cx = lerp(300, 92, moveP);
      const cy = lerp(78, 30, moveP);
      if (Math.abs(cx - lastCursorX) > 0.01) {
        lastCursorX = cx;
        codeCursor.style.left = `${(cx / 3.2).toFixed(1)}%`;
      }
      if (Math.abs(cy - lastCursorY) > 0.01) {
        lastCursorY = cy;
        codeCursor.style.top = `${(cy / 2.2).toFixed(1)}%`;
      }
    } else if (idx === 2 && spacesTrack) {
      const p = easeInOutCubic(clamp01((bf - 16) / 56));
      if (Math.abs(p - lastSpacesP) > 0.00005) {
        lastSpacesP = p;
        spacesTrack.style.transform = `translateX(${(-p * 50).toFixed(2)}%)`;
      }
      const on = p >= 0.5 ? 1 : 0;
      if (on !== lastDotsOn) {
        lastDotsOn = on;
        spaceDots[0].className = on === 0 ? 'on' : '';
        spaceDots[1].className = on === 1 ? 'on' : '';
      }
    } else if (idx === 3 && stackEditor && stackBrowser && stackTerm) {
      const lift = easeOutCubic(clamp01((bf - 54) / 16));
      if (Math.abs(lift - lastLift) > 0.0002) {
        lastLift = lift;
        stackEditor.style.transform = `translate(${lerp(0, -18, lift)}px, ${lerp(0, 26, lift)}px) scale(${lerp(1, 0.985, lift)})`;
        stackEditor.style.opacity = lerp(0.88, 0.72, lift).toFixed(3);
        stackBrowser.style.transform = `translate(${lerp(0, 22, lift)}px, ${lerp(0, 20, lift)}px) scale(${lerp(1, 0.97, lift)})`;
        stackBrowser.style.opacity = lerp(0.8, 0.55, lift).toFixed(3);
        stackTerm.style.transform = `translateY(${lerp(0, -30, lift)}px) scale(${lerp(0.975, 1.045, lift)})`;
        stackTerm.style.zIndex = lift > 0.15 ? '6' : '3';
        stackTerm.classList.toggle('lifted', lift > 0.2);
      }
    } else if (idx === 4 && wfFront) {
      const p = easeInOutCubic(clamp01((bf - 52) / 22));
      if (Math.abs(p - lastWinP) > 0.00005) {
        lastWinP = p;
        wfFront.style.left = `${lerp(43, 5, p).toFixed(2)}%`;
        wfFront.style.top = `${lerp(46, 8, p).toFixed(2)}%`;
        wfFront.style.width = `${lerp(52, 90, p).toFixed(2)}%`;
        wfFront.style.height = `${lerp(46, 82, p).toFixed(2)}%`;
      }
    } else if (idx === 5 && statsCells.length) {
      const scale = 1 + 0.18 * Math.max(0, 1 - (bf - 14) / 20);
      const pulse = bf >= 14 ? `scale(${scale.toFixed(4)})` : '';
      if (pulse !== lastPulse) {
        lastPulse = pulse;
        for (const c of statsCells) c.style.transform = pulse;
      }
    }
  }

  function updatePlayer(frame: number) {
    const playing = clock.playing;
    const isEnded = !playing && frame >= DURATION - 1;
    const state = isEnded ? 'ended' : playing ? 'playing' : 'paused';
    if (state !== lastPlayState) {
      lastPlayState = state;
      playBtn.innerHTML = state === 'playing' ? ICON_PAUSE : ICON_PLAY;
      playBtn.setAttribute('aria-label', state === 'playing' ? '暂停' : state === 'ended' ? '重播' : '播放');
    }
    const t = `${formatT(frame / 60)} / 0:27`;
    if (t !== lastTimeTxt) {
      lastTimeTxt = t;
      timeEl.textContent = t;
    }
    const val = Math.round(frame);
    if (val !== lastRangeVal) {
      lastRangeVal = val;
      rangeEl.value = String(val);
    }
    const p = `${((Math.min(frame, DURATION - 1) / (DURATION - 1)) * 100).toFixed(2)}%`;
    if (p !== lastRangeP) {
      lastRangeP = p;
      rangeEl.style.setProperty('--p', p);
    }
  }

  return {
    nodes,
    update(frame: number) {
      updateSlogan(frame);
      updateWave(frame);
      updateStreak(frame);
      updateBeat(frame);
      updatePlayer(frame);
    },
  };
}

export { DURATION };
