// 27.0s promo timeline ported from the Remotion version (1920×1080 @ 60fps timing, now stage-responsive).
export const FPS = 60;
export const DURATION = 1620;
export const SLOGAN_LEAD = 90;
export const STORY_DURATION = 1380;
export const SLOGAN_CROSSFADE = 24;
export const END_SLOGAN_START = SLOGAN_LEAD + STORY_DURATION; // 1470
export const END_SLOGAN_END = END_SLOGAN_START + SLOGAN_CROSSFADE; // 1494
export const BEATS_START = 660;
export const BEAT_LEN = 120;
export const BEATS_END = 1380;
export const BEAT_STARTS = [660, 780, 900, 1020, 1140, 1260];
export const LABELS = ['滚轮', '滑动', '三指', 'Agents', '窗口', '统计'];

export const T = {
  typingStart: 108,
  typingEnd: 156,
  phaseBlocked: 150,
  pressDown: 156,
  click: 162,
  pressIdle: 192,
  streakStart: 190,
  streakEnd: 228,
  phoneOutStart: 194,
  phoneOutEnd: 214,
  macInStart: 204,
  macInEnd: 226,
  termTypeStart: 216,
  termTypeEnd: 228,
  termEnter: 230,
  termWorking: 232,
  lineStarts: [232, 244, 257, 271],
  lineDurations: [10, 11, 10, 13],
  doneFrame: 282,
  shot5FadeStart: 318,
  shot5FadeEnd: 332,
  shot5Start: 322,
  wideInStart: 360,
  wideInDuration: 28,
  wideOutStart: 646,
  wideOutDuration: 17,
  pullbackStart: 348,
  pullbackEnd: 400,
  tabWindows5: 468,
  beatsStart: BEATS_START,
  beatLen: BEAT_LEN,
  beatsEnd: BEATS_END,
};

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
const easeOutCubic = (p: number) => 1 - Math.pow(1 - clamp01(p), 3);
const easeInOutCubic = (p: number) => {
  const x = clamp01(p);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const easeOutQuad = (p: number) => {
  const x = clamp01(p);
  return 2 * x - x * x;
};
const range = (f: number, a: number, b: number) => clamp01((f - a) / Math.max(1, b - a));

// ---------- clock ----------
class FilmClock {
  frame = 0;
  playing = false;
  duration = DURATION;
  private raf = 0;
  private last = 0;
  private subs = new Set<() => void>();
  private tick = (now: number) => {
    this.raf = 0;
    if (!this.playing) return;
    const dt = Math.min(0.08, (now - this.last) / 1000);
    this.last = now;
    this.frame += dt * FPS;
    if (this.frame >= this.duration - 1) {
      this.frame = this.duration - 1;
      this.playing = false;
    }
    this.emit();
    if (this.playing) this.raf = requestAnimationFrame(this.tick);
  };
  subscribe(fn: () => void) {
    this.subs.add(fn);
    return () => {
      this.subs.delete(fn);
    };
  }
  private emit() {
    this.subs.forEach((fn) => fn());
  }
  play() {
    if (this.frame >= this.duration - 1) this.frame = 0;
    if (this.playing) return;
    this.playing = true;
    this.last = performance.now();
    if (!this.raf) this.raf = requestAnimationFrame(this.tick);
    this.emit();
  }
  pause() {
    this.playing = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.emit();
  }
  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }
  replay() {
    this.frame = 0;
    this.playing = false;
    this.play();
  }
  seek(frame: number) {
    this.frame = Math.max(0, Math.min(this.duration - 1, frame));
    this.last = performance.now();
    this.emit();
  }
}

export const clock = new FilmClock();

// ---------- helpers ----------
export const storyFrameAt = (frame: number) =>
  frame < SLOGAN_LEAD ? 0 : Math.min(frame - SLOGAN_LEAD, STORY_DURATION - 1);
export const storyFrameOrEndAt = (frame: number) =>
  Math.max(0, Math.min(frame - SLOGAN_LEAD, STORY_DURATION - 1));

const beatInfo = { idx: 0, bf: 0 };
export const beatInfoAt = (frame: number) => {
  if (frame < BEATS_START || frame >= BEATS_END) return null;
  const rel = frame - BEATS_START;
  beatInfo.idx = (rel / BEAT_LEN) | 0;
  beatInfo.bf = rel % BEAT_LEN;
  return beatInfo;
};

export function sceneOpacityAt(frame: number): number {
  const intro = easeInOutCubic(range(frame, SLOGAN_LEAD, SLOGAN_LEAD + SLOGAN_CROSSFADE));
  const outro = 1 - easeInOutCubic(range(frame, END_SLOGAN_START, END_SLOGAN_END));
  if (frame < SLOGAN_LEAD) return 0;
  if (frame < SLOGAN_LEAD + SLOGAN_CROSSFADE) return intro;
  if (frame < END_SLOGAN_START) return 1;
  if (frame < END_SLOGAN_END) return outro;
  return 0;
}

export function sloganOpacityAt(frame: number): number {
  if (frame < SLOGAN_LEAD) return 1;
  if (frame < SLOGAN_LEAD + SLOGAN_CROSSFADE) return 1 - easeInOutCubic(range(frame, SLOGAN_LEAD, SLOGAN_LEAD + SLOGAN_CROSSFADE));
  if (frame < END_SLOGAN_START) return 0;
  if (frame < END_SLOGAN_END) return easeInOutCubic(range(frame, END_SLOGAN_START, END_SLOGAN_END));
  return 1;
}

// Highlighter marker sweep behind "遥控器": opens left → right, finishes
// before the slogan fades out and the story scene begins. The end bookend
// shows the finished highlight state.
export const SLOGAN_SWEEP_START = 8;
export const SLOGAN_SWEEP_END = 68;
export function sloganSweepAt(frame: number): number {
  if (frame >= SLOGAN_LEAD) return 1;
  return easeInOutCubic(range(frame, SLOGAN_SWEEP_START, SLOGAN_SWEEP_END));
}

// ---------- phone camera / layout ----------
const YAW_START = -26;
const YAW_FRONT = -8;
const YAW_HOLD_END = -9.5;
const YAW_PREROLL_START = -30.2857;
const FRONT_FRAME = 168;
const HOLD_END = 260;
const PREROLL_START = 304;
const YAW_OPEN = YAW_FRONT - YAW_START;

export function yawAtDeg(frame: number): number {
  if (frame < FRONT_FRAME) return YAW_START + YAW_OPEN * easeOutQuad(frame / FRONT_FRAME);
  if (frame < HOLD_END) return lerp(YAW_FRONT, YAW_HOLD_END, clamp01((frame - FRONT_FRAME) / (HOLD_END - FRONT_FRAME)));
  if (frame < PREROLL_START) return lerp(YAW_HOLD_END, YAW_PREROLL_START, easeOutCubic((frame - HOLD_END) / (PREROLL_START - HOLD_END)));
  const p = clamp01((frame - PREROLL_START) / (324 - PREROLL_START));
  return lerp(YAW_PREROLL_START, YAW_START, 2 * p * p - p * p * p);
}
export function pitchAt(frame: number): number {
  if (frame < FRONT_FRAME) return lerp(0.05, 0.03, easeOutQuad(frame / FRONT_FRAME));
  if (frame < HOLD_END) return lerp(0.03, 0.036, clamp01((frame - FRONT_FRAME) / (HOLD_END - FRONT_FRAME)));
  return lerp(0.036, 0.055, easeOutCubic((frame - HOLD_END) / (PREROLL_START - HOLD_END)));
}

export interface PhoneState {
  x: number;
  y: number;
  scale: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  visible: boolean;
}

const phoneState: PhoneState = { x: 0, y: 0, scale: 1, rotX: 0, rotY: 0, rotZ: 0, visible: false };

export function phoneStateAt(frame: number, aspect: number, narrow = false, viewportHeight = 0): PhoneState {
  const portrait = narrow;
  const visibleW = 7.85 * aspect;
  const sf = storyFrameAt(frame);
  const poseFrame = sf < 190 ? sf : 190;
  const rotY = (yawAtDeg(poseFrame) * Math.PI) / 180;
  const rotX = pitchAt(poseFrame);

  const screenX = (frac: number) => (frac - 0.5) * visibleW;
  const W = aspect * viewportHeight;
  const pxToWorldX = (px: number) => (px - W / 2) * 7.85 / viewportHeight;
  const groupGap = (min: number, max: number) => Math.max(min, Math.min(max, viewportHeight * 0.045));
  let fullX: number, fullY: number, fullS: number;
  if (portrait) { fullX = -0.28; fullY = 0.02; fullS = 0.8; }
  else {
    // Keep phone + waveform as one compact group, slightly left of center.
    const gap = viewportHeight > 0 ? groupGap(32, 56) : 40;
    fullX = viewportHeight > 0
      ? pxToWorldX(W * 0.48 - (gap + 228) / 2)
      : screenX(0.4);
    fullY = 0.02;
    // On short desktop windows keep the opening phone clear of the player bar.
    fullS = viewportHeight > 0
      ? Math.min(0.98, Math.max(0.8, (0.4975 - 78 / viewportHeight) / 0.4164))
      : 0.98;
  }
  let wideX: number, wideY: number, wideS: number;
  if (portrait) { wideX = 0; wideY = 1.15; wideS = 0.6; }
  else {
    const gap = viewportHeight > 0 ? groupGap(32, 56) : 40;
    const macW = viewportHeight > 0 ? Math.min(W * 0.5, 960) : 0;
    wideX = viewportHeight > 0
      ? pxToWorldX(W * 0.47 - (gap + macW) / 2)
      : screenX(0.2425);
    wideY = 0.15;
    wideS = 0.82;
  }
  let beatX: number, beatY: number, beatS: number;
  if (portrait) { beatX = 0; beatY = -0.16; beatS = 0.85; }
  else {
    const gap = viewportHeight > 0 ? Math.max(26, Math.min(44, viewportHeight * 0.035)) : 32;
    const panelW = viewportHeight > 0 ? Math.min(W * 0.46, viewportHeight * 0.819) : 0;
    beatX = viewportHeight > 0
      ? pxToWorldX(W * 0.485 - (panelW + gap) / 2)
      : screenX(0.2425);
    beatY = -0.55;
    beatS = 0.74;
  }

  let x = fullX, y = fullY, scale = fullS;
  let visible = true;

  if (sf < T.phoneOutStart) {
    // keep the full body in frame during the opening
  } else if (sf < T.shot5FadeStart) {
    visible = false;
  } else if (sf < T.pullbackStart) {
    // full body
  } else if (sf < T.pullbackEnd) {
    const p = easeInOutCubic((sf - T.pullbackStart) / (T.pullbackEnd - T.pullbackStart));
    x = fullX + (wideX - fullX) * p;
    y = fullY + (wideY - fullY) * p;
    scale = fullS + (wideS - fullS) * p;
  } else if (sf < 624) {
    // hold the wide two-screen composition perfectly still (no GPU work while idle)
    x = wideX;
    y = wideY;
    scale = wideS;
  } else if (sf < T.beatsStart) {
    const p = easeInOutCubic((sf - 624) / (T.beatsStart - 624));
    x = wideX + (beatX - wideX) * p;
    y = wideY + (beatY - wideY) * p;
    scale = wideS + (beatS - wideS) * p;
  } else if (sf < BEATS_END) {
    x = beatX; y = beatY; scale = beatS;
  } else {
    visible = false;
    x = beatX; y = beatY; scale = beatS;
  }

  if (frame < SLOGAN_LEAD) visible = false;

  phoneState.x = x;
  phoneState.y = y;
  phoneState.scale = scale;
  phoneState.rotX = rotX;
  phoneState.rotY = rotY;
  phoneState.rotZ = -0.005;
  phoneState.visible = visible;
  return phoneState;
}

export function screenKeyAt(frame: number): 'agents' | 'control' | 'windows' | 'stats' {
  const sf = storyFrameAt(frame);
  if (sf < 468) return 'agents';
  if (sf < 660) return 'windows';
  if (sf < 1020) return 'control';
  if (sf < 1140) return 'agents';
  if (sf < 1260) return 'windows';
  return 'stats';
}

const WAVE_STOPS = [
  [40, 0],
  [78, 0.14],
  [102, 0.28],
  [126, 1],
  [144, 0.95],
  [156, 0.6],
  [172, 0.22],
  [190, 0],
] as const;
export function openingWaveAt(frame: number): number {
  const stops = WAVE_STOPS;
  if (frame <= stops[0][0] || frame >= stops[stops.length - 1][0]) return 0;
  for (let i = 0; i < stops.length - 1; i++) {
    const [f0, v0] = stops[i];
    const [f1, v1] = stops[i + 1];
    if (frame >= f0 && frame <= f1) return lerp(v0, v1, (frame - f0) / (f1 - f0));
  }
  return 0;
}

export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
