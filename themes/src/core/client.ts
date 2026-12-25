import { gateCopy, getLanguage, localizeDeviceName, type Language } from '../i18n';

import {
  splitMoveDelta,
  splitScrollPixels,
  splitScrollSteps,
} from './controlInput';

export type MessageStatus = 'pending' | 'delivered' | 'failed';

export interface Message {
  id: string;
  clientId: string;
  text: string;
  source: 'text' | 'dictation';
  createdAt: number;
  status: MessageStatus;
  error: string | null;
  errorDetail: string | null;
  latencyMs: number | null;
  deviceId: string | null;
  deviceName: string | null;
  local?: boolean;
  retrySameClient?: boolean;
  retryClientId?: string | null;
}

export interface SoundSettings {
  on: boolean;
  level: number;
}

export type SendSuffix = 'none' | 'enter' | 'alt_enter';
export type HostPlatform = 'macos' | 'windows' | 'other';
export type WheelSide = 'left' | 'right';

export interface KeyChordPayload {
  key: string;
  modifiers: string[];
}

export interface SendKeyResult {
  ok: boolean;
  reason?: string;
  code?: string;
}

export type InputChannelStatus = 'connecting' | 'ready' | 'offline' | 'closed';

export interface InputChannelState {
  status: InputChannelStatus;
  errorCode: string | null;
  errorDetail: string | null;
}

export type ScrollPixelPhase =
  | 'drag_begin'
  | 'drag_change'
  | 'drag_end'
  | 'momentum_begin'
  | 'momentum_change'
  | 'momentum_end';

export type SelectionAction = 'copy' | 'cancel' | 'paste';

export interface InputChannel {
  start(): void;
  close(): void;
  subscribe(listener: (state: InputChannelState) => void): () => void;
  getState(): InputChannelState;
  sendMove(dx: number, dy: number): void;
  sendScroll(steps: number): void;
  sendScrollPixels(pixels: number, phase?: ScrollPixelPhase, momentum?: number): boolean;
  sendScrollStop(): void;
  sendClick(button: 'left' | 'right'): void;
  sendDrag(phase: 'begin' | 'end'): boolean;
  sendSelection(action: SelectionAction): boolean;
}

export type SoundKind = 'tap' | 'send' | 'delivered' | 'failed';
export type SoundProfile = 'jian' | 'night' | 'dispatch' | 'flow' | 'desk';

export interface ThemeInfo {
  id: string;
  nameZh: string;
  nameEn: string;
  builtin: boolean;
}

export interface PairingState {
  status: string;
  requestId: string | null;
}

export interface DeviceInfo {
  id?: string;
  name?: string;
}

export type Phase = 'boot' | 'gate' | 'pairing' | 'authorized';
export type HistoryStatus = 'idle' | 'loading' | 'ready' | 'error';
export type ThemesStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface ClientState {
  phase: Phase;
  pairing: PairingState | null;
  sessionError: 'offline' | 'http' | null;
  gateReason: 'reapproval' | 'unauthorized' | null;
  deviceId: string;
  deviceName: string;
  device: DeviceInfo | null;
  messages: Message[];
  hasMore: boolean;
  loadingMore: boolean;
  historyStatus: HistoryStatus;
  historyError: 'offline' | 'http' | null;
  sendingClientId: string | null;
  sound: SoundSettings;
  sendSuffix: SendSuffix;
  wheelSide: WheelSide;
  platform: HostPlatform;
  themes: ThemeInfo[];
  themesStatus: ThemesStatus;
  themeError: string;
  selectedTheme: string;
  themeSwitchingId: string | null;
}

export type ClientEventReason =
  | 'boot'
  | 'gate'
  | 'pairing'
  | 'authorized'
  | 'authLost'
  | 'historyLoading'
  | 'historyError'
  | 'history'
  | 'delete'
  | 'loadingMore'
  | 'pending'
  | 'delivered'
  | 'failed'
  | 'invalid'
  | 'sound'
  | 'suffix'
  | 'layout'
  | 'themes'
  | 'theme';

export interface ClientEventPayload {
  after?: string;
  message?: Message;
  text?: string | null;
  code?: string;
  status?: number | string;
  reason?: string;
  scope?: string;
  themeId?: string;
  [key: string]: unknown;
}

export type ClientListener = (
  state: ClientState,
  reason: ClientEventReason,
  payload: ClientEventPayload,
) => void;

export interface SendOptions {
  after?: string;
  clientId?: string;
  suffix?: SendSuffix;
}

export interface SendResult {
  ok: boolean;
  reason?: string;
  message?: Message;
  code?: string;
}

export interface DeleteMessageResult {
  ok: boolean;
  reason?: string;
  code?: string;
}

export interface ThemeListResult {
  ok: boolean;
  reason?: string;
  themes?: ThemeInfo[];
  selectedTheme?: string;
}

export interface SelectThemeResult {
  ok: boolean;
  reason?: string;
  code?: string;
  selectedTheme?: string;
  unchanged?: boolean;
}

export interface Client {
  getState(): ClientState;
  subscribe(listener: ClientListener): () => void;
  start(): void;
  send(text: string, options?: SendOptions): Promise<SendResult>;
  retry(): void;
  reloadHistory(): Promise<void>;
  loadMore(): Promise<void>;
  deleteMessage(id: string): Promise<DeleteMessageResult>;
  loadThemes(): Promise<ThemeListResult>;
  selectTheme(themeId: string): Promise<SelectThemeResult>;
  setSound(patch: Partial<SoundSettings>): SoundSettings;
  setSendSuffix(suffix: SendSuffix): SendSuffix;
  setWheelSide(side: WheelSide): WheelSide;
  sendKey(chord: KeyChordPayload): Promise<SendKeyResult>;
  openInputChannel(): InputChannel;
  play(kind: SoundKind): void;
  playTick(direction: 1 | -1): void;
  gateKey(): string;
  themeId: string;
}

export interface ClientOptions {
  themeId: string;
  soundProfile: SoundProfile;
}

export interface GateAction {
  label: string;
  action: string;
  ghost?: boolean;
}

export interface GateModel {
  tone: 'wait' | 'ok' | 'fail' | 'idle';
  kicker: string;
  title: string;
  desc: string;
  device: boolean;
  actions: GateAction[];
  hint: string;
}

const HISTORY_LIMIT = 30;
const POLL_MS = 1200;
const REQUEST_TIMEOUT_MS = 15000;
let memoryPairToken = '';

const KEYS = {
  pairToken: 'cursordrop.pairToken',
  pairRequestId: 'cursordrop.pairRequestId',
  deviceId: 'cursordrop.deviceId',
  deviceToken: 'cursordrop.deviceToken',
  deviceName: 'cursordrop.deviceName',
} as const;

const THEME_DRAFT_KEY = 'cursordrop.themeDraft';
const THEME_SWITCH_KEY = 'cursordrop.themeSwitch';
const SEND_SUFFIX_KEY = 'cursordrop.sendSuffix';
const LEGACY_AUTO_ENTER_KEY = 'cursordrop.autoEnter';
const PLATFORM_KEY = 'cursordrop.platform';
const WHEEL_SIDE_KEY = 'cursordrop.wheelSide';

function clamp01(n: unknown): number {
  const value = Number(n);
  if (!Number.isFinite(value)) return 0.35;
  return Math.min(1, Math.max(0.05, value));
}

export function escapeHtml(value: unknown): string {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function randomHex(bytes: number): string {
  let out = '';
  let arr: Uint8Array<ArrayBuffer> | null = null;
  try {
    if (window.crypto && window.crypto.getRandomValues) {
      arr = new Uint8Array(new ArrayBuffer(bytes));
      window.crypto.getRandomValues(arr);
    }
  } catch {
    arr = null;
  }
  for (let i = 0; i < bytes; i++) {
    const v = arr ? arr[i] : Math.floor(Math.random() * 256);
    out += (v < 16 ? '0' : '') + v.toString(16);
  }
  return out;
}

function newClientId(): string {
  return 'c-' + Date.now().toString(36) + '-' + randomHex(6);
}

export function charCount(text: string): number {
  return Array.from(text).length;
}

function storageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* private mode / file origin */
  }
}

function storageRemove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

function isSendSuffix(value: unknown): value is SendSuffix {
  return value === 'none' || value === 'enter' || value === 'alt_enter';
}

function loadSendSuffix(): SendSuffix {
  const stored = storageGet(SEND_SUFFIX_KEY);
  if (isSendSuffix(stored)) return stored;
  const legacy = storageGet(LEGACY_AUTO_ENTER_KEY);
  if (legacy !== null) {
    const migrated: SendSuffix = legacy === '1' ? 'enter' : 'none';
    storageSet(SEND_SUFFIX_KEY, migrated);
    storageRemove(LEGACY_AUTO_ENTER_KEY);
    return migrated;
  }
  return 'none';
}

function writeSendSuffix(suffix: SendSuffix): void {
  storageSet(SEND_SUFFIX_KEY, suffix);
  storageRemove(LEGACY_AUTO_ENTER_KEY);
}

function loadWheelSide(): WheelSide {
  return storageGet(WHEEL_SIDE_KEY) === 'right' ? 'right' : 'left';
}

function writeWheelSide(side: WheelSide): void {
  storageSet(WHEEL_SIDE_KEY, side === 'right' ? 'right' : 'left');
}

function parsePlatform(value: unknown): HostPlatform | null {
  return value === 'macos' || value === 'windows' || value === 'other' ? value : null;
}

function readPlatform(): HostPlatform {
  return parsePlatform(storageGet(PLATFORM_KEY)) || 'macos';
}

function rememberPlatform(value: unknown): HostPlatform | null {
  const platform = parsePlatform(value);
  if (platform) storageSet(PLATFORM_KEY, platform);
  return platform;
}

function readPairToken(): string {
  return storageGet(KEYS.pairToken) || memoryPairToken;
}

function writePairToken(token: string): void {
  memoryPairToken = token || '';
  if (token) storageSet(KEYS.pairToken, token);
  else storageRemove(KEYS.pairToken);
}

function detectDeviceName(language: Language): string {
  const ua = String(navigator.userAgent || '');
  let browser = language === 'zh' ? '浏览器' : 'Browser';
  if (/CriOS/i.test(ua)) browser = 'Chrome';
  else if (/FxiOS/i.test(ua)) browser = 'Firefox';
  else if (/EdgiOS/i.test(ua)) browser = 'Edge';
  else if (/Chrome/i.test(ua)) browser = 'Chrome';
  else if (/Firefox/i.test(ua)) browser = 'Firefox';
  else if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Safari/i.test(ua) && /Version\//i.test(ua)) browser = 'Safari';

  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) {
    return 'iPad · ' + browser;
  }
  if (/iPhone/i.test(ua)) return 'iPhone · ' + browser;
  if (/Android/i.test(ua)) return 'Android · ' + browser;
  return language === 'zh' ? '手机浏览器' : 'Mobile browser';
}

function loadDeviceId(): string {
  let id = storageGet(KEYS.deviceId);
  if (!id || !/^[A-Za-z0-9._-]{8,64}$/.test(id)) {
    id = 'd-' + randomHex(10);
    storageSet(KEYS.deviceId, id);
  }
  return id;
}

function loadDeviceName(language: Language): string {
  const stored = storageGet(KEYS.deviceName);
  if (stored && stored.length >= 1 && stored.length <= 80) {
    return localizeDeviceName(stored, language);
  }
  const name = detectDeviceName(language);
  storageSet(KEYS.deviceName, name);
  return name;
}

function normalizeMessage(value: unknown): Message | null {
  if (!value || typeof value !== 'object') return null;
  const m = value as Record<string, unknown>;
  const status: MessageStatus =
    m.status === 'delivered' ? 'delivered' : m.status === 'failed' ? 'failed' : 'pending';
  const latency =
    typeof m.latencyMs === 'number' && Number.isFinite(m.latencyMs) && m.latencyMs >= 0
      ? m.latencyMs
      : null;
  return {
    id: String(m.id || m.clientId || ''),
    clientId: String(m.clientId || m.id || ''),
    text: typeof m.text === 'string' ? m.text : '',
    source: m.source === 'dictation' ? 'dictation' : 'text',
    createdAt: Number(m.createdAt) || Date.now(),
    status,
    error: m.error == null ? null : String(m.error),
    errorDetail: m.errorDetail == null ? null : String(m.errorDetail),
    latencyMs: latency,
    deviceId: m.deviceId == null ? null : String(m.deviceId),
    deviceName: m.deviceName == null ? null : String(m.deviceName),
  };
}

interface ToneOptions {
  f?: number;
  to?: number;
  d?: number;
  type?: OscillatorType;
  g?: number;
  at?: number;
}

interface NoiseOptions {
  d?: number;
  f?: number;
  to?: number;
  type?: BiquadFilterType;
  q?: number;
  g?: number;
  at?: number;
}

type SoundProfileFn = (kind: SoundKind, ctx: AudioContext, out: AudioNode) => void;

const SoundKit = (() => {
  function tone(ctx: AudioContext, out: AudioNode, o: ToneOptions): void {
    const t = ctx.currentTime + 0.006 + (o.at || 0);
    const dur = o.d || 0.08;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(Math.max(30, o.f || 440), t);
    if (o.to && o.to !== o.f) osc.frequency.exponentialRampToValueAtTime(Math.max(30, o.to), t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.0002, o.g == null ? 0.2 : o.g),
      t + Math.min(0.012, dur * 0.3),
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(out);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  function noise(ctx: AudioContext, out: AudioNode, o: NoiseOptions): void {
    const t = ctx.currentTime + 0.006 + (o.at || 0);
    const dur = o.d || 0.04;
    const src = ctx.createBufferSource();
    const len = Math.max(1, Math.floor(ctx.sampleRate * Math.min(0.25, dur + 0.02)));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = o.type || 'bandpass';
    filter.frequency.setValueAtTime(o.f || 1800, t);
    if (o.to) filter.frequency.exponentialRampToValueAtTime(Math.max(50, o.to), t + dur);
    filter.Q.value = o.q == null ? 0.9 : o.q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.0002, o.g == null ? 0.18 : o.g),
      t + Math.min(0.008, dur * 0.3),
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(gain).connect(out);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  const profiles: Record<SoundProfile, SoundProfileFn> = {
    jian: (kind, ctx, out) => {
      if (kind === 'tap') {
        noise(ctx, out, { d: 0.024, f: 2400, q: 0.8, g: 0.14 });
        tone(ctx, out, { f: 230, to: 165, d: 0.055, type: 'sine', g: 0.2 });
      } else if (kind === 'send') {
        noise(ctx, out, { d: 0.038, f: 1700, g: 0.22 });
        tone(ctx, out, { f: 205, to: 120, d: 0.09, type: 'triangle', g: 0.24 });
        noise(ctx, out, { d: 0.035, f: 760, g: 0.1, at: 0.03 });
      } else if (kind === 'delivered') {
        tone(ctx, out, { f: 245, to: 170, d: 0.13, type: 'triangle', g: 0.28 });
        noise(ctx, out, { d: 0.045, f: 900, g: 0.14 });
        tone(ctx, out, { f: 660, d: 0.1, type: 'sine', g: 0.075, at: 0.065 });
      } else if (kind === 'failed') {
        tone(ctx, out, { f: 145, to: 84, d: 0.18, type: 'sine', g: 0.32 });
        noise(ctx, out, { d: 0.055, f: 320, type: 'lowpass', g: 0.14, at: 0.02 });
      }
    },
    night: (kind, ctx, out) => {
      if (kind === 'tap') {
        tone(ctx, out, { f: 900, to: 700, d: 0.022, type: 'square', g: 0.055 });
        noise(ctx, out, { d: 0.012, f: 3200, g: 0.07 });
      } else if (kind === 'send') {
        tone(ctx, out, { f: 880, to: 620, d: 0.036, type: 'square', g: 0.085 });
        noise(ctx, out, { d: 0.018, f: 2400, g: 0.12 });
      } else if (kind === 'delivered') {
        tone(ctx, out, { f: 520, d: 0.065, type: 'sine', g: 0.16 });
        tone(ctx, out, { f: 780, d: 0.1, type: 'sine', g: 0.125, at: 0.085 });
        noise(ctx, out, { d: 0.018, f: 2800, g: 0.065 });
      } else if (kind === 'failed') {
        tone(ctx, out, { f: 300, to: 214, d: 0.085, type: 'sawtooth', g: 0.072 });
        tone(ctx, out, { f: 214, to: 160, d: 0.12, type: 'sawtooth', g: 0.064, at: 0.105 });
      }
    },
    dispatch: (kind, ctx, out) => {
      if (kind === 'tap') {
        noise(ctx, out, { d: 0.032, f: 1500, q: 1, g: 0.18 });
        tone(ctx, out, { f: 190, to: 140, d: 0.05, type: 'triangle', g: 0.22 });
      } else if (kind === 'send') {
        noise(ctx, out, { d: 0.085, f: 1400, to: 720, q: 0.8, g: 0.22 });
        tone(ctx, out, { f: 280, to: 170, d: 0.05, type: 'triangle', g: 0.18 });
      } else if (kind === 'delivered') {
        tone(ctx, out, { f: 170, to: 72, d: 0.14, type: 'triangle', g: 0.44 });
        noise(ctx, out, { d: 0.045, f: 540, type: 'lowpass', g: 0.24 });
        tone(ctx, out, { f: 1318, d: 0.1, type: 'sine', g: 0.09, at: 0.085 });
      } else if (kind === 'failed') {
        tone(ctx, out, { f: 112, to: 66, d: 0.16, type: 'triangle', g: 0.38 });
        noise(ctx, out, { d: 0.07, f: 300, type: 'lowpass', g: 0.18, at: 0.02 });
      }
    },
    flow: (kind, ctx, out) => {
      if (kind === 'tap') {
        tone(ctx, out, { f: 680, to: 820, d: 0.06, type: 'sine', g: 0.18 });
      } else if (kind === 'send') {
        tone(ctx, out, { f: 520, to: 760, d: 0.12, type: 'sine', g: 0.2 });
        tone(ctx, out, { f: 1040, d: 0.1, type: 'sine', g: 0.05, at: 0.02 });
      } else if (kind === 'delivered') {
        tone(ctx, out, { f: 640, to: 880, d: 0.12, type: 'sine', g: 0.2 });
        tone(ctx, out, { f: 988, d: 0.16, type: 'sine', g: 0.09, at: 0.09 });
        noise(ctx, out, { d: 0.05, f: 2300, g: 0.045 });
      } else if (kind === 'failed') {
        tone(ctx, out, { f: 360, to: 220, d: 0.2, type: 'sine', g: 0.26 });
      }
    },
    desk: (kind, ctx, out) => {
      if (kind === 'tap') {
        noise(ctx, out, { d: 0.018, f: 3200, g: 0.14 });
        tone(ctx, out, { f: 260, to: 160, d: 0.03, type: 'triangle', g: 0.2 });
      } else if (kind === 'send') {
        noise(ctx, out, { d: 0.025, f: 2100, g: 0.26 });
        tone(ctx, out, { f: 200, to: 110, d: 0.035, type: 'triangle', g: 0.34 });
        noise(ctx, out, { d: 0.02, f: 1400, g: 0.14, at: 0.028 });
      } else if (kind === 'delivered') {
        noise(ctx, out, { d: 0.02, f: 2600, g: 0.16 });
        tone(ctx, out, { f: 740, d: 0.055, type: 'sine', g: 0.2, at: 0.035 });
        tone(ctx, out, { f: 740, d: 0.055, type: 'sine', g: 0.14, at: 0.115 });
      } else if (kind === 'failed') {
        tone(ctx, out, { f: 170, to: 120, d: 0.24, type: 'triangle', g: 0.3 });
        noise(ctx, out, { d: 0.05, f: 500, type: 'lowpass', g: 0.12 });
      }
    },
  };

  interface SoundKitPlayer {
    play(kind: SoundKind, settings: SoundSettings): void;
    tick(direction: 1 | -1, settings: SoundSettings): void;
  }

  function create(profileName: SoundProfile): SoundKitPlayer {
    const profile = profiles[profileName] || profiles.night;
    let ctx: AudioContext | null = null;
    let master: GainNode | null = null;
    let tickBuffer: AudioBuffer | null = null;
    let lastTickAt = 0;

    function ensure(): AudioContext | null {
      if (ctx) return ctx;
      const w = window as typeof window & { webkitAudioContext?: typeof AudioContext };
      const AC = window.AudioContext || w.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.32;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.knee.value = 4;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.12;
      master.connect(limiter);
      limiter.connect(ctx.destination);
      return ctx;
    }

    function applyLevel(level: number): void {
      if (!ctx || !master) return;
      const value = 0.06 + clamp01(level) * 0.8;
      master.gain.setTargetAtTime(value, ctx.currentTime, 0.015);
    }

    function play(kind: SoundKind, settings: SoundSettings): void {
      if (!settings || !settings.on) return;
      try {
        const c = ensure();
        if (!c) return;
        if (c.state === 'suspended') void c.resume();
        applyLevel(settings.level);
        if (master) profile(kind, c, master);
      } catch {
        /* sound is optional */
      }
    }

    function ensureTickBuffer(c: AudioContext): AudioBuffer {
      if (tickBuffer) return tickBuffer;
      const duration = 0.036;
      const rate = c.sampleRate;
      const length = Math.max(1, Math.floor(rate * duration));
      const buffer = c.createBuffer(1, length, rate);
      const data = buffer.getChannelData(0);
      const partials = [
        { freq: 4300, drop: 700, tau: 0.0018, gain: 0.22 },
        { freq: 2850, drop: 420, tau: 0.0032, gain: 0.36 },
        { freq: 1750, drop: 240, tau: 0.006, gain: 0.34 },
        { freq: 760, drop: 90, tau: 0.011, gain: 0.13 },
      ];
      const phases = new Array<number>(partials.length).fill(0);
      let peak = 0;
      for (let i = 0; i < length; i++) {
        const t = i / rate;
        const progress = i / length;
        const attack = Math.min(1, t / 0.00035);
        const tail = Math.min(1, (length - 1 - i) / (rate * 0.003));
        let sample = 0;
        for (let p = 0; p < partials.length; p++) {
          const partial = partials[p];
          sample += Math.sin(phases[p]) * Math.exp(-t / partial.tau) * partial.gain;
          const freq = partial.freq - partial.drop * progress;
          phases[p] += (Math.PI * 2 * freq) / rate;
        }
        sample *= attack * tail;
        data[i] = sample;
        if (Math.abs(sample) > peak) peak = Math.abs(sample);
      }
      if (peak > 0) {
        const normal = 0.86 / peak;
        for (let i = 0; i < length; i++) data[i] *= normal;
      }
      tickBuffer = buffer;
      return buffer;
    }

    function tick(direction: 1 | -1, settings: SoundSettings): void {
      if (!settings || !settings.on) return;
      try {
        const nowMs =
          typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (nowMs - lastTickAt < 45) return;
        const c = ensure();
        if (!c) return;
        lastTickAt = nowMs;
        if (c.state === 'suspended') void c.resume();
        applyLevel(settings.level);
        if (!master) return;
        const source = c.createBufferSource();
        source.buffer = ensureTickBuffer(c);
        source.playbackRate.value = direction > 0 ? 1 : 0.86;
        const gain = c.createGain();
        gain.gain.value = 0.55;
        source.connect(gain).connect(master);
        source.start();
      } catch {
        /* sound is optional */
      }
    }

    return { play, tick };
  }

  return { create };
})();

export function gateModel(state: ClientState, language?: Language): GateModel | null {
  const g = gateCopy[language ?? getLanguage()];
  const actions = g.actions;
  if (state.phase === 'boot') {
    return {
      tone: 'wait',
      kicker: g.boot.kicker,
      title: g.boot.title,
      desc: g.boot.desc,
      device: false,
      actions: [],
      hint: '',
    };
  }
  if (state.phase === 'gate') {
    if (state.sessionError === 'offline') {
      return {
        tone: 'fail',
        kicker: g.gateOffline.kicker,
        title: g.gateOffline.title,
        desc: g.gateOffline.desc,
        device: true,
        actions: [{ label: actions.retry, action: 'retry' }],
        hint: '',
      };
    }
    if (state.sessionError === 'http') {
      return {
        tone: 'fail',
        kicker: g.gateHttp.kicker,
        title: g.gateHttp.title,
        desc: g.gateHttp.desc,
        device: true,
        actions: [{ label: actions.retry, action: 'retry' }],
        hint: '',
      };
    }
    if (state.gateReason === 'reapproval' || state.gateReason === 'unauthorized') {
      return {
        tone: 'fail',
        kicker: g.gateReauth.kicker,
        title: g.gateReauth.title,
        desc: g.gateReauth.desc,
        device: true,
        actions: [{ label: actions.reload, action: 'reload' }],
        hint: g.gateReauth.hint,
      };
    }
    return {
      tone: 'idle',
      kicker: g.gateIdle.kicker,
      title: g.gateIdle.title,
      desc: g.gateIdle.desc,
      device: true,
      actions: [{ label: actions.reload, action: 'reload' }],
      hint: g.gateIdle.hint,
    };
  }
  if (state.phase === 'pairing') {
    const p = state.pairing || { status: 'starting' };
    if (p.status === 'starting') {
      return {
        tone: 'wait',
        kicker: g.pairingStarting.kicker,
        title: g.pairingStarting.title,
        desc: g.pairingStarting.desc,
        device: true,
        actions: [],
        hint: '',
      };
    }
    if (p.status === 'pending') {
      return {
        tone: 'wait',
        kicker: g.pairingPending.kicker,
        title: g.pairingPending.title,
        desc: g.pairingPending.desc,
        device: true,
        actions: [{ label: actions.retryPair, action: 'retry', ghost: true }],
        hint: g.pairingPending.hint,
      };
    }
    if (p.status === 'approved') {
      return {
        tone: 'ok',
        kicker: g.pairingApproved.kicker,
        title: g.pairingApproved.title,
        desc: g.pairingApproved.desc,
        device: true,
        actions: [],
        hint: '',
      };
    }
    if (p.status === 'denied') {
      return {
        tone: 'fail',
        kicker: g.pairingDenied.kicker,
        title: g.pairingDenied.title,
        desc: g.pairingDenied.desc,
        device: true,
        actions: [{ label: actions.retryPair, action: 'retry' }],
        hint: '',
      };
    }
    if (p.status === 'expired') {
      return {
        tone: 'fail',
        kicker: g.pairingExpired.kicker,
        title: g.pairingExpired.title,
        desc: g.pairingExpired.desc,
        device: true,
        actions: [{ label: actions.retryPair, action: 'retry' }],
        hint: '',
      };
    }
    if (p.status === 'invalid') {
      return {
        tone: 'fail',
        kicker: g.pairingInvalid.kicker,
        title: g.pairingInvalid.title,
        desc: g.pairingInvalid.desc,
        device: true,
        actions: [
          { label: actions.tryAgain, action: 'retry' },
          { label: actions.reload, action: 'reload', ghost: true },
        ],
        hint: '',
      };
    }
    if (p.status === 'offline') {
      return {
        tone: 'fail',
        kicker: g.pairingOffline.kicker,
        title: g.pairingOffline.title,
        desc: g.pairingOffline.desc,
        device: true,
        actions: [{ label: actions.retry, action: 'retry' }],
        hint: '',
      };
    }
    return {
      tone: 'fail',
      kicker: g.pairingError.kicker,
      title: g.pairingError.title,
      desc: g.pairingError.desc,
      device: true,
      actions: [{ label: actions.retry, action: 'retry' }],
      hint: '',
    };
  }
  return null;
}

export function gateKey(state: ClientState): string {
  if (state.phase === 'authorized') return '';
  return [
    state.phase,
    state.pairing ? state.pairing.status : '',
    state.sessionError || '',
    state.gateReason || '',
    state.deviceName || '',
  ].join('|');
}

export interface ApiResult {
  status: number;
  ok: boolean;
  json: Record<string, unknown> | null;
  networkError?: boolean;
}

export function createClient(options: ClientOptions): Client {
  const themeId = options.themeId || 'theme';
  const soundProfile = options.soundProfile || 'night';
  const soundPrefsKey = 'cursordrop.sound.' + themeId;
  const soundKit = SoundKit.create(soundProfile);

  const state: ClientState = {
    phase: 'boot',
    pairing: null,
    sessionError: null,
    gateReason: null,
    deviceId: loadDeviceId(),
    deviceName: loadDeviceName(getLanguage()),
    device: null,
    messages: [],
    hasMore: false,
    loadingMore: false,
    historyStatus: 'idle',
    historyError: null,
    sendingClientId: null,
    sound: { on: true, level: 0.35 },
    sendSuffix: 'none',
    wheelSide: 'left',
    platform: 'macos',
    themes: [],
    themesStatus: 'idle',
    themeError: '',
    selectedTheme: '',
    themeSwitchingId: null,
  };

  try {
    const savedSound = storageGet(soundPrefsKey);
    if (savedSound) {
      const parsedSound: unknown = JSON.parse(savedSound);
      if (parsedSound && typeof parsedSound === 'object') {
        const sound = parsedSound as Record<string, unknown>;
        if (sound.on === false) state.sound.on = false;
        if (sound.level !== undefined) state.sound.level = clamp01(sound.level);
      }
    }
  } catch {
    /* keep defaults */
  }

  state.sendSuffix = loadSendSuffix();
  state.wheelSide = loadWheelSide();
  state.platform = readPlatform();

  let deviceToken = storageGet(KEYS.deviceToken) || '';
  let authorizedToken = '';
  let listeners: ClientListener[] = [];
  let started = false;
  let authEpoch = 0;
  let flowGen = 0;
  let pollTimer = 0;
  let pollRequestId = '';
  let pollFailures = 0;
  let deletingMessageId = '';
  let themesInFlight: Promise<ThemeListResult> | null = null;

  function notify(reason: ClientEventReason, extra?: ClientEventPayload): void {
    const payload: ClientEventPayload = extra || {};
    listeners.slice().forEach((fn) => {
      try {
        fn(state, reason, payload);
      } catch (err) {
        if (window.console && console.error) console.error(err);
      }
    });
  }

  function subscribe(fn: ClientListener): () => void {
    listeners.push(fn);
    return () => {
      listeners = listeners.filter((item) => item !== fn);
    };
  }

  function getState(): ClientState {
    return state;
  }

  function play(kind: SoundKind): void {
    if (!state.sound.on) return;
    soundKit.play(kind, state.sound);
  }

  function playTick(direction: 1 | -1): void {
    if (!state.sound.on) return;
    soundKit.tick(direction, state.sound);
  }

  function setSound(patch: Partial<SoundSettings>): SoundSettings {
    if (patch && typeof patch.on === 'boolean') state.sound.on = patch.on;
    if (patch && patch.level !== undefined) state.sound.level = clamp01(patch.level);
    storageSet(soundPrefsKey, JSON.stringify({ on: state.sound.on, level: state.sound.level }));
    notify('sound', {});
    return state.sound;
  }

  function setSendSuffix(suffix: SendSuffix): SendSuffix {
    state.sendSuffix = isSendSuffix(suffix) ? suffix : 'none';
    writeSendSuffix(state.sendSuffix);
    notify('suffix', { suffix: state.sendSuffix });
    return state.sendSuffix;
  }

  function setWheelSide(side: WheelSide): WheelSide {
    state.wheelSide = side === 'right' ? 'right' : 'left';
    writeWheelSide(state.wheelSide);
    notify('layout', { side: state.wheelSide });
    return state.wheelSide;
  }

  function api(
    path: string,
    opts: { method?: string; body?: string; auth?: boolean; timeout?: number } = {},
  ): Promise<ApiResult> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (opts.body != null) headers['Content-Type'] = 'application/json';
    if (opts.auth && deviceToken) headers['Authorization'] = 'Bearer ' + deviceToken;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer = 0;
    if (controller) {
      timer = window.setTimeout(() => controller.abort(), opts.timeout || REQUEST_TIMEOUT_MS);
    }
    const init: RequestInit = {
      method: opts.method || 'GET',
      headers,
      cache: 'no-store',
      credentials: 'same-origin',
    };
    if (opts.body != null) init.body = opts.body;
    if (controller) init.signal = controller.signal;
    return window
      .fetch(path, init)
      .then((res) => {
        if (timer) window.clearTimeout(timer);
        return res.text().then(
          (text) => {
            let json: Record<string, unknown> | null = null;
            if (text) {
              try {
                const parsed: unknown = JSON.parse(text);
                json =
                  parsed && typeof parsed === 'object'
                    ? (parsed as Record<string, unknown>)
                    : null;
              } catch {
                json = null;
              }
            }
            return { status: res.status, ok: res.ok, json };
          },
          () => ({ status: res.status, ok: res.ok, json: null }),
        );
      })
      .catch(() => {
        if (timer) window.clearTimeout(timer);
        return { networkError: true, status: 0, ok: false, json: null };
      });
  }

  function consumePairHash(): string {
    let hash = window.location.hash || '';
    if (hash.charAt(0) === '#') hash = hash.slice(1);
    if (!hash) return '';
    let token = '';
    const pairs = hash.split('&');
    for (let i = 0; i < pairs.length; i++) {
      const kv = pairs[i].split('=');
      if (kv[0] === 'pair' && kv.length > 1) {
        try {
          token = decodeURIComponent(kv.slice(1).join('='));
        } catch {
          token = '';
        }
        break;
      }
    }
    if (token) {
      const previous = readPairToken();
      if (token !== previous) storageRemove(KEYS.pairRequestId);
      writePairToken(token);
      state.gateReason = null;
      try {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch {
        /* keep token in storage only */
      }
    }
    return token;
  }

  function handleHashChange(): void {
    const previous = readPairToken();
    const token = consumePairHash();
    if (!token) return;
    if (token === previous) storageRemove(KEYS.pairRequestId);
    storageRemove(KEYS.deviceToken);
    deviceToken = '';
    authorizedToken = '';
    state.device = null;
    state.gateReason = null;
    state.sessionError = null;
    beginPairing();
  }

  function clearTimer(): void {
    if (pollTimer) {
      window.clearTimeout(pollTimer);
      pollTimer = 0;
    }
  }

  function stopPoll(): void {
    clearTimer();
    pollRequestId = '';
    pollFailures = 0;
  }

  function invalidateFlow(): void {
    flowGen++;
    stopPoll();
  }

  function showGate(sessionError: 'offline' | 'http' | null): void {
    invalidateFlow();
    state.phase = 'gate';
    state.pairing = null;
    state.sessionError = sessionError || null;
    notify('gate', {});
  }

  function updatePairing(status: string, requestId: string | null): boolean {
    const prev = state.pairing;
    if (
      prev &&
      prev.status === status &&
      (prev.requestId || null) === (requestId || null)
    ) {
      return false;
    }
    state.phase = 'pairing';
    state.pairing = { status, requestId: requestId || null };
    state.sessionError = null;
    notify('pairing', { status });
    return true;
  }

  function schedulePoll(gen: number, requestId: string, delay?: number): void {
    clearTimer();
    pollRequestId = requestId;
    pollTimer = window.setTimeout(
      () => {
        pollTimer = 0;
        if (gen !== flowGen) return;
        if (document.hidden) return;
        fetchStatus(gen, requestId, false);
      },
      typeof delay === 'number' ? delay : POLL_MS,
    );
  }

  function postPairRequest(gen: number): void {
    const pairToken = readPairToken();
    if (!pairToken) {
      showGate(null);
      return;
    }
    const body = JSON.stringify({
      token: pairToken,
      deviceId: state.deviceId,
      name: localizeDeviceName(state.deviceName, getLanguage()),
      client: 'web',
    });
    void api('/api/pair/request', { method: 'POST', body }).then((res) => {
      if (gen !== flowGen) return;
      if (res.networkError) {
        stopPoll();
        updatePairing('offline', null);
        return;
      }
      const requestId = res.json && res.json.requestId;
      if (res.status === 200 && requestId) {
        const id = String(requestId);
        storageSet(KEYS.pairRequestId, id);
        pollFailures = 0;
        updatePairing('pending', id);
        schedulePoll(gen, id, POLL_MS);
        return;
      }
      if (res.status === 403) {
        storageRemove(KEYS.pairRequestId);
        stopPoll();
        updatePairing('invalid', null);
        return;
      }
      stopPoll();
      updatePairing('error', null);
    });
  }

  function fetchStatus(gen: number, requestId: string, resuming: boolean): void {
    if (gen !== flowGen) return;
    pollRequestId = requestId;
    void api('/api/pair/status?requestId=' + encodeURIComponent(requestId), {}).then((res) => {
      if (gen !== flowGen) return;
      if (res.networkError || res.status >= 500 || res.status === 0) {
        pollFailures++;
        if (resuming || pollFailures >= 3) {
          stopPoll();
          updatePairing(res.networkError ? 'offline' : 'error', null);
          return;
        }
        schedulePoll(gen, requestId, POLL_MS);
        return;
      }
      pollFailures = 0;
      const data = res.json || {};
      const status = data.status;
      if (status === 'pending') {
        updatePairing('pending', requestId);
        schedulePoll(gen, requestId, POLL_MS);
        return;
      }
      if (status === 'approved' && data.deviceToken) {
        storageRemove(KEYS.pairRequestId);
        stopPoll();
        deviceToken = String(data.deviceToken);
        storageSet(KEYS.deviceToken, deviceToken);
        const dataDevice =
          data.device && typeof data.device === 'object'
            ? (data.device as Record<string, unknown>)
            : null;
        if (dataDevice && typeof dataDevice.name === 'string' && dataDevice.name) {
          state.deviceName = dataDevice.name;
          storageSet(KEYS.deviceName, state.deviceName);
        }
        state.device = dataDevice
          ? (dataDevice as DeviceInfo)
          : { id: state.deviceId, name: state.deviceName };
        const reportedPlatform = rememberPlatform(data.platform);
        if (reportedPlatform) state.platform = reportedPlatform;
        updatePairing('approved', null);
        enterAuthorized('pair');
        return;
      }
      if (status === 'denied') {
        storageRemove(KEYS.pairRequestId);
        stopPoll();
        updatePairing('denied', null);
        return;
      }
      if (status === 'expired' || res.status === 200) {
        storageRemove(KEYS.pairRequestId);
        stopPoll();
        if (resuming) {
          const freshGen = ++flowGen;
          updatePairing('starting', null);
          postPairRequest(freshGen);
          return;
        }
        updatePairing('expired', null);
        return;
      }
      stopPoll();
      updatePairing('error', null);
    });
  }

  function beginPairing(): void {
    const pairToken = readPairToken();
    if (!pairToken) {
      showGate(null);
      return;
    }
    invalidateFlow();
    const gen = flowGen;
    state.sessionError = null;
    state.pairing = null;
    updatePairing('starting', null);
    const storedReq = storageGet(KEYS.pairRequestId);
    if (storedReq) {
      fetchStatus(gen, storedReq, true);
    } else {
      postPairRequest(gen);
    }
  }

  function checkSession(): void {
    invalidateFlow();
    const gen = flowGen;
    const epoch = authEpoch;
    state.phase = 'boot';
    state.pairing = null;
    state.sessionError = null;
    notify('boot', {});
    void api('/api/session', { auth: true }).then((res) => {
      if (gen !== flowGen || epoch !== authEpoch) return;
      if (res.networkError) {
        showGate('offline');
        return;
      }
      const json = res.json;
      if (res.status === 200 && json && json.authorized === true) {
        const device =
          json.device && typeof json.device === 'object'
            ? (json.device as Record<string, unknown>)
            : null;
        if (device && typeof device.name === 'string' && device.name) {
          state.deviceName = device.name;
          storageSet(KEYS.deviceName, state.deviceName);
        }
        state.device = device ? (device as DeviceInfo) : { id: state.deviceId, name: state.deviceName };
        const reportedPlatform = rememberPlatform(json.platform);
        if (reportedPlatform) state.platform = reportedPlatform;
        enterAuthorized('session');
        return;
      }
      if (res.status === 401) {
        const error =
          json && json.error && typeof json.error === 'object'
            ? (json.error as Record<string, unknown>)
            : null;
        const code = error && error.code;
        storageRemove(KEYS.deviceToken);
        deviceToken = '';
        state.gateReason = code === 'reapproval_required' ? 'reapproval' : 'unauthorized';
        if (readPairToken()) {
          beginPairing();
        } else {
          showGate(null);
        }
        return;
      }
      showGate('http');
    });
  }

  function runBoot(): void {
    consumePairHash();
    deviceToken = storageGet(KEYS.deviceToken) || '';
    let themeReload = false;
    try {
      themeReload = window.sessionStorage.getItem(THEME_SWITCH_KEY) === '1';
      window.sessionStorage.removeItem(THEME_SWITCH_KEY);
    } catch {
      themeReload = false;
    }
    if (deviceToken && themeReload) {
      // Just switched themes from an authorized page: keep the same device token and load
      // the new theme without an extra session round-trip. Any 401 from the API below still
      // resets to the pairing gate, so revoked tokens can never be used.
      enterAuthorized('theme');
      return;
    }
    if (deviceToken) {
      checkSession();
    } else if (readPairToken()) {
      beginPairing();
    } else {
      showGate(null);
    }
  }

  function enterAuthorized(via: string): void {
    if (state.phase === 'authorized' && deviceToken && deviceToken === authorizedToken) {
      return;
    }
    authorizedToken = deviceToken || '';
    authEpoch++;
    stopPoll();
    state.phase = 'authorized';
    state.pairing = null;
    state.sessionError = null;
    state.gateReason = null;
    state.historyStatus = 'loading';
    state.historyError = null;
    state.messages = [];
    state.hasMore = false;
    state.loadingMore = false;
    state.sendingClientId = null;
    deletingMessageId = '';
    state.themes = [];
    state.themesStatus = 'idle';
    state.themeError = '';
    state.selectedTheme = '';
    state.themeSwitchingId = null;
    themesInFlight = null;
    notify('authorized', { via });
    void loadHistory('initial');
  }

  function handleUnauthorized(draftText: string | null, after: string): void {
    authEpoch++;
    storageRemove(KEYS.deviceToken);
    deviceToken = '';
    authorizedToken = '';
    state.device = null;
    state.messages = [];
    state.hasMore = false;
    state.loadingMore = false;
    state.historyStatus = 'idle';
    state.historyError = null;
    state.sendingClientId = null;
    deletingMessageId = '';
    state.themes = [];
    state.themesStatus = 'idle';
    state.themeError = '';
    state.selectedTheme = '';
    state.themeSwitchingId = null;
    themesInFlight = null;
    state.gateReason = 'reapproval';
    notify('authLost', { text: draftText == null ? null : draftText, after: after || 'send' });
    stopPoll();
    if (readPairToken()) {
      beginPairing();
    } else {
      showGate(null);
    }
  }

  function loadHistory(mode: 'initial' | 'reload'): Promise<void> {
    if (state.phase !== 'authorized') return Promise.resolve();
    void mode;
    const epoch = authEpoch;
    if (state.historyStatus !== 'loading') {
      state.historyStatus = 'loading';
      state.historyError = null;
      notify('historyLoading', {});
    }
    return api('/api/messages?limit=' + HISTORY_LIMIT, { auth: true }).then((res) => {
      if (epoch !== authEpoch) return;
      if (res.networkError) {
        state.historyStatus = 'error';
        state.historyError = 'offline';
        notify('historyError', { scope: 'initial', reason: 'offline' });
        return;
      }
      if (res.status === 401) {
        handleUnauthorized(null, 'history');
        return;
      }
      if (res.status !== 200 || !res.json || !Array.isArray(res.json.messages)) {
        state.historyStatus = 'error';
        state.historyError = 'http';
        notify('historyError', { scope: 'initial', reason: 'http' });
        return;
      }
      const fetched = (res.json.messages as unknown[])
        .map(normalizeMessage)
        .filter((m): m is Message => Boolean(m));
      const seenId: Record<string, boolean> = {};
      const seenClient: Record<string, boolean> = {};
      fetched.forEach((m) => {
        if (m.id) seenId['i:' + m.id] = true;
        if (m.clientId) seenClient['c:' + m.clientId] = true;
      });
      // Preserve in-flight optimistic or newer local send results that the fetched snapshot may not include.
      const localOnly = state.messages.filter((m) => {
        if (!m || !m.local) return false;
        if (m.id && seenId['i:' + m.id]) return false;
        if (m.clientId && seenClient['c:' + m.clientId]) return false;
        return true;
      });
      state.messages = localOnly.concat(fetched);
      state.hasMore = res.json.hasMore === true;
      state.historyStatus = 'ready';
      state.historyError = null;
      notify('history', { reason: 'initial' });
    });
  }

  function loadMore(): Promise<void> {
    if (state.phase !== 'authorized' || state.loadingMore || !state.hasMore) return Promise.resolve();
    const last = state.messages[state.messages.length - 1];
    if (!last || !last.id || last.id.indexOf('local:') === 0) return Promise.resolve();
    const epoch = authEpoch;
    state.loadingMore = true;
    notify('loadingMore', {});
    return api(
      '/api/messages?limit=' + HISTORY_LIMIT + '&before=' + encodeURIComponent(last.id),
      { auth: true },
    ).then((res) => {
      if (epoch !== authEpoch) return;
      state.loadingMore = false;
      if (res.networkError) {
        notify('historyError', { scope: 'more', reason: 'offline' });
        return;
      }
      if (res.status === 401) {
        handleUnauthorized(null, 'history');
        return;
      }
      if (res.status !== 200 || !res.json || !Array.isArray(res.json.messages)) {
        notify('historyError', { scope: 'more', reason: 'http' });
        return;
      }
      const seen: Record<string, boolean> = {};
      state.messages.forEach((m) => {
        if (m.id) seen['i:' + m.id] = true;
        if (m.clientId) seen['c:' + m.clientId] = true;
      });
      const older = (res.json.messages as unknown[]).map(normalizeMessage).filter((m): m is Message => {
        if (!m) return false;
        const byId = 'i:' + m.id;
        const byClient = 'c:' + m.clientId;
        if (seen[byId] || seen[byClient]) return false;
        seen[byId] = true;
        seen[byClient] = true;
        return true;
      });
      state.messages = state.messages.concat(older);
      state.hasMore = res.json.hasMore === true;
      notify('history', { reason: 'more' });
    });
  }

  function replaceLocal(clientId: string, message: Message): void {
    if (!message.id) message.id = message.clientId || clientId;
    const next = state.messages.map((m) => {
      if (m.clientId === clientId || m.id === 'local:' + clientId) return message;
      return m;
    });
    const found = next.some((m) => m === message);
    state.messages = found ? next : [message].concat(state.messages);
  }

  function removeLocal(clientId: string): void {
    state.messages = state.messages.filter(
      (m) => !(m.clientId === clientId || m.id === 'local:' + clientId),
    );
  }

  function finishFailed(
    clientId: string,
    optimistic: Message,
    code: string,
    detail: string | null,
    after: string,
    ambiguous: boolean,
  ): void {
    const message: Message = {
      id: optimistic.id,
      clientId,
      text: optimistic.text,
      source: 'text',
      createdAt: optimistic.createdAt,
      status: 'failed',
      error: code,
      errorDetail: detail || null,
      latencyMs: null,
      deviceId: state.deviceId,
      deviceName: state.deviceName,
      local: true,
      retrySameClient: Boolean(ambiguous),
      retryClientId: ambiguous ? clientId : null,
    };
    replaceLocal(clientId, message);
    state.sendingClientId = null;
    notify('failed', { message, after, code });
    play('failed');
  }

  function send(rawText: string, sendOptions: SendOptions = {}): Promise<SendResult> {
    const after = sendOptions.after || 'send';
    if (state.sendingClientId) {
      return Promise.resolve({ ok: false, reason: 'busy' });
    }
    const text = String(rawText == null ? '' : rawText).replace(/\r\n/g, '\n').trim();
    if (!text) {
      notify('invalid', { code: 'empty_text', text: '', after });
      return Promise.resolve({ ok: false, reason: 'empty_text' });
    }
    if (state.phase !== 'authorized' || !deviceToken) {
      notify('authLost', { text, after });
      return Promise.resolve({ ok: false, reason: 'unauthorized' });
    }

    const clientId =
      typeof sendOptions.clientId === 'string' && sendOptions.clientId
        ? sendOptions.clientId
        : newClientId();
    const optimistic: Message = {
      id: 'local:' + clientId,
      clientId,
      text,
      source: 'text',
      createdAt: Date.now(),
      status: 'pending',
      error: null,
      errorDetail: null,
      latencyMs: null,
      deviceId: state.deviceId,
      deviceName: state.deviceName,
      local: true,
    };
    state.sendingClientId = clientId;
    state.messages = [optimistic].concat(
      state.messages.filter((m) => !(m.clientId === clientId || m.id === 'local:' + clientId)),
    );
    notify('pending', { message: optimistic, after });
    play('send');

    const epoch = authEpoch;
    return api('/api/messages', {
      method: 'POST',
      body: JSON.stringify({
        clientId,
        text,
        source: 'text',
        suffix: sendOptions.suffix || state.sendSuffix,
      }),
      auth: true,
    }).then((res) => {
      if (epoch !== authEpoch) return { ok: false, reason: 'stale' };
      if (res.networkError) {
        finishFailed(clientId, optimistic, 'network', null, after, true);
        return { ok: false, reason: 'network' };
      }
      if (res.status === 401) {
        removeLocal(clientId);
        state.sendingClientId = null;
        handleUnauthorized(text, after);
        return { ok: false, reason: 'unauthorized' };
      }
      if (res.status === 400) {
        const error =
          res.json && res.json.error && typeof res.json.error === 'object'
            ? (res.json.error as Record<string, unknown>)
            : null;
        const badCode = (error && typeof error.code === 'string' && error.code) || 'invalid_request';
        removeLocal(clientId);
        state.sendingClientId = null;
        notify('invalid', { code: badCode, text, after, status: res.status });
        return { ok: false, reason: badCode };
      }
      if (res.status >= 500) {
        finishFailed(clientId, optimistic, 'server', null, after, true);
        return { ok: false, reason: 'server' };
      }
      if (res.status !== 200) {
        const error =
          res.json && res.json.error && typeof res.json.error === 'object'
            ? (res.json.error as Record<string, unknown>)
            : null;
        const rejectCode =
          (error && typeof error.code === 'string' && error.code) || 'invalid_request';
        removeLocal(clientId);
        state.sendingClientId = null;
        notify('invalid', { code: rejectCode, text, after, status: res.status });
        play('failed');
        return { ok: false, reason: rejectCode };
      }
      const data = res.json;
      if (!data || typeof data.ok !== 'boolean') {
        finishFailed(clientId, optimistic, 'server', null, after, true);
        return { ok: false, reason: 'server' };
      }
      let message = data.message ? normalizeMessage(data.message) : null;
      if (!message) {
        const code = typeof data.code === 'string' ? data.code : 'internal';
        message = {
          id: 'm-' + clientId,
          clientId,
          text,
          source: 'text',
          createdAt: optimistic.createdAt,
          status: data.ok ? 'delivered' : 'failed',
          error: data.ok ? null : code,
          errorDetail: null,
          latencyMs: null,
          deviceId: state.deviceId,
          deviceName: state.deviceName,
          local: true,
        };
      } else {
        if (!message.clientId) message.clientId = clientId;
        if (!message.text) message.text = text;
        message.local = true;
      }
      if (data.ok === true) {
        message.status = 'delivered';
      } else {
        message.status = 'failed';
        if (!message.error) {
          message.error = typeof data.code === 'string' ? data.code : 'internal';
        }
      }
      message.retrySameClient = false;
      message.retryClientId = null;
      replaceLocal(clientId, message);
      state.sendingClientId = null;
      if (message.status === 'delivered') {
        notify('delivered', { message, after });
        play('delivered');
        return { ok: true, message };
      }
      const code = message.error || (typeof data.code === 'string' ? data.code : undefined);
      notify('failed', { message, after, code });
      play('failed');
      return { ok: false, message, code };
    });
  }

  function sendKey(chord: KeyChordPayload): Promise<SendKeyResult> {
    if (state.phase !== 'authorized' || !deviceToken) {
      return Promise.resolve({ ok: false, reason: 'unauthorized', code: 'unauthorized' });
    }
    const epoch = authEpoch;
    return api('/api/keys', {
      method: 'POST',
      body: JSON.stringify({ key: chord.key, modifiers: chord.modifiers }),
      auth: true,
    }).then((res) => {
      if (epoch !== authEpoch) return { ok: false, reason: 'stale' };
      if (res.networkError) return { ok: false, reason: 'network', code: 'network' };
      if (res.status === 401) {
        handleUnauthorized(null, 'key');
        return { ok: false, reason: 'unauthorized', code: 'unauthorized' };
      }
      const error =
        res.json && res.json.error && typeof res.json.error === 'object'
          ? (res.json.error as Record<string, unknown>)
          : null;
      if (res.status === 400) {
        const code = (error && typeof error.code === 'string' && error.code) || 'invalid_request';
        return { ok: false, reason: code, code };
      }
      if (res.status !== 200 || !res.json || typeof res.json.ok !== 'boolean') {
        return { ok: false, reason: 'server', code: 'server' };
      }
      if (res.json.ok === true) return { ok: true };
      const code =
        (typeof res.json.code === 'string' && res.json.code) ||
        (error && typeof error.code === 'string' && error.code) ||
        'internal';
      return { ok: false, reason: code, code };
    });
  }

  function openInputChannel(): InputChannel {
    let listeners: Array<(state: InputChannelState) => void> = [];
    let channelState: InputChannelState = {
      status: 'connecting',
      errorCode: null,
      errorDetail: null,
    };
    let socket: WebSocket | null = null;
    let started = false;
    let closed = false;
    let fatal = false;
    let ready = false;
    let connectionGen = 0;
    let reconnectTimer = 0;
    let reconnectAttempt = 0;
    let reconnectFailures = 0;
    let lastServerError: { code: string; detail: string | null } | null = null;

    function onVisibilityChange(): void {
      if (document.hidden || closed || fatal || !started) return;
      if (state.phase !== 'authorized' || !deviceToken) return;
      const ws = socket;
      if (ws && (ws.readyState === WebSocket.CLOSING || ws.readyState === WebSocket.CLOSED)) {
        socket = null;
        ready = false;
      }
      if (!socket) {
        if (reconnectTimer) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = 0;
        }
        connectChannel();
      }
    }

    function notifyChannel(patch: Partial<InputChannelState>): void {
      const next: InputChannelState = { ...channelState, ...patch };
      if (
        next.status === channelState.status &&
        next.errorCode === channelState.errorCode &&
        next.errorDetail === channelState.errorDetail
      ) {
        return;
      }
      channelState = next;
      const current = listeners.slice();
      for (let i = 0; i < current.length; i++) {
        try {
          current[i](channelState);
        } catch (error) {
          if (window.console && console.error) console.error(error);
        }
      }
    }

    function socketReady(): boolean {
      return Boolean(socket && socket.readyState === WebSocket.OPEN && ready);
    }

    function sendJson(payload: unknown): boolean {
      if (!socketReady()) return false;
      try {
        socket?.send(JSON.stringify(payload));
        return true;
      } catch {
        return false;
      }
    }

    function sendMoveNow(dx: number, dy: number): void {
      const chunks = splitMoveDelta(dx, dy);
      for (const chunk of chunks) {
        if (!sendJson({ type: 'move', dx: chunk.dx, dy: chunk.dy })) break;
      }
    }

    function sendScrollNow(steps: number): void {
      const chunks = splitScrollSteps(steps);
      for (const chunk of chunks) {
        if (!sendJson({ type: 'scroll', steps: chunk })) break;
      }
    }

    function sendScrollPixelsNow(
      pixels: number,
      phase?: ScrollPixelPhase,
      momentum?: number,
    ): boolean {
      if (phase) {
        if (pixels === 0) {
          if (phase === 'drag_end' || phase === 'momentum_end') {
            const payload: Record<string, unknown> = { type: 'scroll', pixels: 0, phase };
            if (phase === 'drag_end' && momentum !== undefined) {
              payload.momentum = Math.trunc(momentum);
            }
            return sendJson(payload);
          }
          return false;
        }
        const chunks = splitScrollPixels(pixels);
        let sent = false;
        for (let i = 0; i < chunks.length; i++) {
          let chunkPhase = phase;
          if (i > 0) {
            if (phase === 'drag_begin') chunkPhase = 'drag_change';
            else if (phase === 'momentum_begin') chunkPhase = 'momentum_change';
          }
          let payload: Record<string, unknown>;
          if (chunks.length === 1 && phase === 'drag_end' && momentum !== undefined) {
            payload = {
              type: 'scroll',
              pixels: chunks[i],
              phase: chunkPhase,
              momentum: Math.trunc(momentum),
            };
          } else {
            payload = { type: 'scroll', pixels: chunks[i], phase: chunkPhase };
          }
          if (!sendJson(payload)) break;
          sent = true;
        }
        return sent;
      }
      const chunks = splitScrollPixels(pixels);
      let sent = false;
      for (const chunk of chunks) {
        if (!sendJson({ type: 'scroll', pixels: chunk })) break;
        sent = true;
      }
      return sent;
    }

    function scheduleReconnect(): void {
      if (closed || fatal || reconnectTimer) return;
      const exponent = Math.min(reconnectAttempt, 4);
      reconnectAttempt += 1;
      const delay = Math.min(4000, 250 * Math.pow(2, exponent));
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = 0;
        connectChannel();
      }, delay);
    }

    function connectChannel(): void {
      if (closed || fatal || !started) return;
      if (state.phase !== 'authorized' || !deviceToken) {
        notifyChannel({ status: 'offline', errorCode: 'unauthorized', errorDetail: null });
        return;
      }
      if (socket) return;
      const WS = window.WebSocket;
      if (typeof WS !== 'function') {
        reconnectFailures += 1;
        notifyChannel({
          status: 'connecting',
          errorCode:
            reconnectFailures >= 2
              ? (lastServerError?.code ?? 'network')
              : (channelState.errorCode ?? null),
          errorDetail:
            reconnectFailures >= 2
              ? (lastServerError?.detail ?? null)
              : channelState.errorDetail,
        });
        scheduleReconnect();
        return;
      }
      const gen = ++connectionGen;
      const scheme = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
      let ws: WebSocket;
      try {
        ws = new WS(scheme + window.location.host + '/api/input');
      } catch {
        reconnectFailures += 1;
        if (reconnectFailures >= 2) {
          notifyChannel({
            status: 'connecting',
            errorCode: lastServerError?.code ?? 'network',
            errorDetail: lastServerError?.detail ?? null,
          });
        } else {
          notifyChannel({ status: 'connecting' });
        }
        scheduleReconnect();
        return;
      }
      socket = ws;
      ready = false;
      notifyChannel({ status: 'connecting' });
      ws.onopen = () => {
        if (gen !== connectionGen || socket !== ws) return;
        try {
          ws.send(JSON.stringify({ type: 'auth', token: deviceToken }));
        } catch {
          try {
            ws.close();
          } catch {
            /* ignore */
          }
        }
      };
      ws.onmessage = (event) => {
        if (gen !== connectionGen || socket !== ws) return;
        let data: Record<string, unknown> | null = null;
        try {
          const parsed: unknown = JSON.parse(String(event.data));
          if (parsed && typeof parsed === 'object') {
            data = parsed as Record<string, unknown>;
          }
        } catch {
          data = null;
        }
        if (!data) return;
        const type = data.type;
        if (type === 'ready') {
          ready = true;
          reconnectAttempt = 0;
          reconnectFailures = 0;
          lastServerError = null;
          notifyChannel({ status: 'ready', errorCode: null, errorDetail: null });
          return;
        }
        if (type === 'ok') {
          lastServerError = null;
          if (channelState.errorCode || channelState.errorDetail) {
            notifyChannel({ status: 'ready', errorCode: null, errorDetail: null });
          }
          return;
        }
        if (type === 'error') {
          const code = typeof data.code === 'string' && data.code ? data.code : 'internal';
          const detail = typeof data.errorDetail === 'string' ? data.errorDetail : null;
          if (code === 'unauthorized') {
            fatal = true;
            notifyChannel({ status: 'offline', errorCode: 'unauthorized', errorDetail: detail });
            try {
              ws.close();
            } catch {
              /* ignore */
            }
            handleUnauthorized(null, 'input');
            return;
          }
          lastServerError = { code, detail };
          notifyChannel({
            status: ready ? 'ready' : 'connecting',
            errorCode: code,
            errorDetail: detail,
          });
        }
      };
      ws.onerror = () => {
      };
      ws.onclose = () => {
        if (gen !== connectionGen || socket !== ws) return;
        socket = null;
        ready = false;
        if (closed || fatal || !started) return;
        if (state.phase !== 'authorized' || !deviceToken) {
          notifyChannel({ status: 'closed', errorCode: null, errorDetail: null });
          return;
        }
        reconnectFailures += 1;
        if (reconnectFailures >= 2) {
          notifyChannel({
            status: 'connecting',
            errorCode: lastServerError?.code ?? 'network',
            errorDetail: lastServerError?.detail ?? null,
          });
        } else {
          notifyChannel({ status: 'connecting' });
        }
        scheduleReconnect();
      };
    }

    function start(): void {
      if (started || closed) return;
      started = true;
      document.addEventListener('visibilitychange', onVisibilityChange);
      window.addEventListener('online', onVisibilityChange);
      connectChannel();
    }

    function close(): void {
      if (closed) return;
      closed = true;
      started = false;
      connectionGen += 1;
      if (reconnectTimer) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = 0;
      }
      ready = false;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onVisibilityChange);
      if (socket) {
        const ws = socket;
        socket = null;
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        try {
          ws.close();
        } catch {
          /* ignore */
        }
      }
      channelState = { status: 'closed', errorCode: null, errorDetail: null };
    }

    return {
      start,
      close,
      subscribe(listener) {
        listeners.push(listener);
        return () => {
          listeners = listeners.filter((item) => item !== listener);
        };
      },
      getState: () => channelState,
      sendMove(dx, dy) {
        if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
        if (dx === 0 && dy === 0) return;
        if (socketReady()) sendMoveNow(dx, dy);
      },
      sendScroll(steps) {
        if (!Number.isFinite(steps)) return;
        const value = Math.trunc(steps);
        if (value === 0) return;
        if (socketReady()) sendScrollNow(value);
      },
      sendScrollPixels(pixels, phase, momentum) {
        if (!Number.isFinite(pixels)) return false;
        const value = Math.trunc(pixels);
        const momentumValue =
          typeof momentum === 'number' && Number.isFinite(momentum)
            ? Math.trunc(momentum)
            : undefined;
        if (value === 0) {
          if (phase === 'drag_end' || phase === 'momentum_end') {
            return socketReady()
              ? sendScrollPixelsNow(0, phase, momentumValue)
              : false;
          }
          return false;
        }
        if (!socketReady()) return false;
        return sendScrollPixelsNow(value, phase, momentumValue);
      },
      sendScrollStop() {
        if (socketReady()) sendJson({ type: 'scroll_stop' });
      },
      sendClick(button) {
        if (button !== 'left' && button !== 'right') return;
        if (socketReady()) sendJson({ type: 'click', button });
      },
      sendDrag(phase) {
        if (phase !== 'begin' && phase !== 'end') return false;
        if (!socketReady()) return false;
        return sendJson({ type: 'drag', phase });
      },
      sendSelection(action) {
        if (action !== 'copy' && action !== 'cancel' && action !== 'paste') return false;
        if (!socketReady()) return false;
        return sendJson({ type: 'selection', action });
      },
    };
  }

  function retry(): void {
    if (state.phase === 'boot') return;
    if (state.phase === 'gate') {
      runBoot();
      return;
    }
    if (state.phase === 'pairing') {
      if (readPairToken()) {
        storageRemove(KEYS.pairRequestId);
        beginPairing();
      } else {
        showGate(null);
      }
    }
  }

  function reloadHistory(): Promise<void> {
    if (state.phase !== 'authorized') return Promise.resolve();
    return loadHistory('reload');
  }

  function deleteMessage(rawId: string): Promise<DeleteMessageResult> {
    const id = String(rawId == null ? '' : rawId);
    if (state.phase !== 'authorized' || !deviceToken) {
      return Promise.resolve({ ok: false, reason: 'unauthorized', code: 'unauthorized' });
    }
    if (!id || id.indexOf('local:') === 0) {
      return Promise.resolve({ ok: false, reason: 'invalid_request', code: 'invalid_request' });
    }
    if (deletingMessageId) return Promise.resolve({ ok: false, reason: 'busy' });
    const message = state.messages.find((item) => item.id === id);
    if (!message || message.status === 'pending' || message.id.indexOf('local:') === 0) {
      return Promise.resolve({ ok: false, reason: 'not_found' });
    }

    deletingMessageId = id;
    const epoch = authEpoch;
    return api('/api/messages/' + encodeURIComponent(id), {
      method: 'DELETE',
      auth: true,
    }).then((res) => {
      if (epoch !== authEpoch) return { ok: false, reason: 'stale' };
      deletingMessageId = '';
      if (res.networkError) {
        notify('delete', { id, status: 'failed', code: 'network' });
        return { ok: false, reason: 'network', code: 'network' };
      }
      if (res.status === 401) {
        handleUnauthorized(null, 'delete');
        return { ok: false, reason: 'unauthorized', code: 'unauthorized' };
      }
      if (res.status !== 200 || !res.json || res.json.ok !== true) {
        const error =
          res.json && res.json.error && typeof res.json.error === 'object'
            ? (res.json.error as Record<string, unknown>)
            : null;
        const code = (error && typeof error.code === 'string' && error.code) || 'server';
        notify('delete', { id, status: 'failed', code });
        return { ok: false, reason: code, code };
      }
      state.messages = state.messages.filter((item) => item.id !== id);
      notify('delete', { id, status: 'deleted' });
      if (!state.messages.length && state.hasMore) void loadHistory('reload');
      return { ok: true };
    });
  }

  function loadThemes(): Promise<ThemeListResult> {
    if (state.phase !== 'authorized' || !deviceToken) {
      state.themesStatus = 'idle';
      return Promise.resolve({ ok: false, reason: 'unauthorized' });
    }
    if (themesInFlight) return themesInFlight;
    state.themesStatus = 'loading';
    state.themeError = '';
    notify('themes', { reason: 'loading' });
    const epoch = authEpoch;
    themesInFlight = api('/api/themes', { auth: true }).then((res) => {
      themesInFlight = null;
      if (epoch !== authEpoch) return { ok: false, reason: 'stale' };
      if (res.networkError) {
        state.themesStatus = 'error';
        state.themeError = 'network';
        notify('themes', { reason: 'error' });
        return { ok: false, reason: 'network' };
      }
      if (res.status === 401) {
        handleUnauthorized(null, 'themes');
        return { ok: false, reason: 'unauthorized' };
      }
      if (res.status !== 200 || !res.json || !Array.isArray(res.json.themes)) {
        state.themesStatus = 'error';
        state.themeError = 'server';
        notify('themes', { reason: 'error' });
        return { ok: false, reason: 'server' };
      }
      const themes: ThemeInfo[] = [];
      (res.json.themes as unknown[]).forEach((value) => {
        if (!value || typeof value !== 'object') return;
        const theme = value as Record<string, unknown>;
        if (typeof theme.id !== 'string' || !theme.id) return;
        themes.push({
          id: theme.id,
          nameZh: typeof theme.nameZh === 'string' ? theme.nameZh : '',
          nameEn: typeof theme.nameEn === 'string' ? theme.nameEn : '',
          builtin: theme.builtin === true,
        });
      });
      state.themes = themes;
      state.selectedTheme =
        typeof res.json.selectedTheme === 'string' ? res.json.selectedTheme : '';
      state.themesStatus = 'ready';
      state.themeError = '';
      notify('themes', { reason: 'ready' });
      return { ok: true, themes, selectedTheme: state.selectedTheme };
    });
    return themesInFlight;
  }

  function selectTheme(themeId: string): Promise<SelectThemeResult> {
    const id = String(themeId == null ? '' : themeId);
    if (state.phase !== 'authorized' || !deviceToken) {
      return Promise.resolve({ ok: false, reason: 'unauthorized', code: 'unauthorized' });
    }
    if (!id) {
      return Promise.resolve({ ok: false, reason: 'invalid_theme', code: 'invalid_theme' });
    }
    if (state.themeSwitchingId) {
      return Promise.resolve({ ok: false, reason: 'busy' });
    }
    if (state.selectedTheme === id) {
      return Promise.resolve({ ok: true, selectedTheme: id, unchanged: true });
    }
    state.themeSwitchingId = id;
    state.themeError = '';
    notify('theme', { status: 'switching', themeId: id });
    const epoch = authEpoch;
    return api('/api/theme', {
      method: 'POST',
      body: JSON.stringify({ themeId: id }),
      auth: true,
    }).then((res) => {
      if (epoch !== authEpoch) return { ok: false, reason: 'stale' };
      state.themeSwitchingId = null;
      if (res.networkError) {
        state.themeError = 'network';
        notify('theme', { status: 'failed', themeId: id, code: 'network' });
        return { ok: false, reason: 'network', code: 'network' };
      }
      if (res.status === 401) {
        state.themeError = 'unauthorized';
        notify('theme', { status: 'failed', themeId: id, code: 'unauthorized' });
        handleUnauthorized(null, 'theme');
        return { ok: false, reason: 'unauthorized', code: 'unauthorized' };
      }
      if (res.status === 200 && res.json && res.json.ok === true) {
        state.selectedTheme =
          res.json && typeof res.json.selectedTheme === 'string' ? res.json.selectedTheme : id;
        state.themeError = '';
        notify('theme', { status: 'applied', themeId: state.selectedTheme });
        return { ok: true, selectedTheme: state.selectedTheme };
      }
      const error =
        res.json && res.json.error && typeof res.json.error === 'object'
          ? (res.json.error as Record<string, unknown>)
          : null;
      const code = (error && typeof error.code === 'string' && error.code) || 'server';
      state.themeError = code;
      notify('theme', { status: 'failed', themeId: id, code });
      return { ok: false, reason: code, code };
    });
  }

  function start(): void {
    if (started) return;
    started = true;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        clearTimer();
        return;
      }
      if (
        state.phase === 'pairing' &&
        state.pairing &&
        state.pairing.status === 'pending' &&
        pollRequestId &&
        flowGen
      ) {
        schedulePoll(flowGen, pollRequestId, 0);
      }
    });
    window.addEventListener('hashchange', handleHashChange);
    runBoot();
  }

  return {
    getState,
    subscribe,
    start,
    send,
    retry,
    reloadHistory,
    loadMore,
    deleteMessage,
    loadThemes,
    selectTheme,
    setSound,
    setSendSuffix,
    setWheelSide,
    sendKey,
    openInputChannel,
    play,
    playTick,
    gateKey: () => gateKey(state),
    themeId,
  };
}

export function readThemeDraft(): string | null {
  try {
    const draft = window.sessionStorage.getItem(THEME_DRAFT_KEY);
    window.sessionStorage.removeItem(THEME_DRAFT_KEY);
    return draft;
  } catch {
    return null;
  }
}

export function saveThemeDraft(value: string): void {
  try {
    if (value) window.sessionStorage.setItem(THEME_DRAFT_KEY, value);
    else window.sessionStorage.removeItem(THEME_DRAFT_KEY);
  } catch {
    /* private mode / storage unavailable */
  }
}

export function markThemeSwitch(): void {
  try {
    window.sessionStorage.setItem(THEME_SWITCH_KEY, '1');
  } catch {
    /* ignore */
  }
}
