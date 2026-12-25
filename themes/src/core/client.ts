import { getLanguage, localizeDeviceName, type Language } from '../i18n';

import { gateKey } from './gate';
import { consumeThemeSwitchFlag } from './themeStorage';
import { SoundKit, clamp01, type SoundKind, type SoundProfile, type SoundSettings } from './sounds';

import {
  splitMoveDelta,
  splitScrollSteps,
  splitScrollVector,
  zoomFramesForDelta,
  type ZoomPhase,
} from './controlInput';

export type { ZoomPhase } from './controlInput';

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
  sendScrollPixels2D(
    x: number,
    y: number,
    phase?: ScrollPixelPhase,
    momentumX?: number,
    momentumY?: number,
  ): boolean;
  sendScrollStop(): void;
  sendZoom(delta: number, phase: ZoomPhase): boolean;
  sendClick(button: 'left' | 'right'): void;
  sendDrag(phase: 'begin' | 'end'): boolean;
  sendSelection(action: SelectionAction): boolean;
}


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

const SEND_SUFFIX_KEY = 'cursordrop.sendSuffix';
const LEGACY_AUTO_ENTER_KEY = 'cursordrop.autoEnter';
const PLATFORM_KEY = 'cursordrop.platform';
const WHEEL_SIDE_KEY = 'cursordrop.wheelSide';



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
  } catch {}
}

function storageRemove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {}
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
  } catch {}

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
      } catch {}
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
    const themeReload = consumeThemeSwitchFlag();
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

    function sendScrollVectorFrame(
      x: number,
      y: number,
      phase: ScrollPixelPhase | undefined,
      momentumX: number | undefined,
      momentumY: number | undefined,
    ): boolean {
      const payload: Record<string, unknown> = { type: 'scroll', pixels: y };
      if (x !== 0) payload.pixelsX = x;
      if (phase) {
        payload.phase = phase;
        if (phase === 'drag_end') {
          if (momentumY !== undefined) payload.momentum = Math.trunc(momentumY);
          if (momentumX !== undefined) payload.momentumX = Math.trunc(momentumX);
        }
      }
      return sendJson(payload);
    }

    function sendScrollVectorNow(
      x: number,
      y: number,
      phase: ScrollPixelPhase | undefined,
      momentumX: number | undefined,
      momentumY: number | undefined,
    ): boolean {
      if (phase) {
        const isEnd = phase === 'drag_end' || phase === 'momentum_end';
        if (x === 0 && y === 0) {
          if (!isEnd) return false;
          return sendScrollVectorFrame(0, 0, phase, momentumX, momentumY);
        }
        const chunks = splitScrollVector(x, y);
        let sent = false;
        for (let i = 0; i < chunks.length; i++) {
          let chunkPhase = phase;
          if (i > 0) {
            if (phase === 'drag_begin') chunkPhase = 'drag_change';
            else if (phase === 'momentum_begin') chunkPhase = 'momentum_change';
          }
          const isLast = i === chunks.length - 1;
          const frame = chunks[i];
          const withMomentum = isLast && phase === 'drag_end';
          const ok = sendScrollVectorFrame(
            frame.x,
            frame.y,
            chunkPhase,
            withMomentum ? momentumX : undefined,
            withMomentum ? momentumY : undefined,
          );
          if (!ok) break;
          sent = true;
        }
        return sent;
      }
      const chunks = splitScrollVector(x, y);
      let sent = false;
      for (const chunk of chunks) {
        if (!sendScrollVectorFrame(chunk.x, chunk.y, undefined, undefined, undefined)) break;
        sent = true;
      }
      return sent;
    }

    function sendScrollPixelsNow(
      pixels: number,
      phase?: ScrollPixelPhase,
      momentum?: number,
    ): boolean {
      const isEnd = phase === 'drag_end' || phase === 'momentum_end';
      if (pixels === 0) {
        if (!isEnd) return false;
        return sendScrollVectorNow(0, 0, phase, undefined, momentum);
      }
      return sendScrollVectorNow(0, pixels, phase, undefined, momentum);
    }

    function sendZoomNow(delta: number, phase: ZoomPhase): boolean {
      const frames = zoomFramesForDelta(delta, phase);
      let sent = false;
      for (const frame of frames) {
        if (!sendJson({ type: 'zoom', delta: frame.delta, phase: frame.phase })) break;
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
          } catch {}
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
            } catch {}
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
        } catch {}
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
      sendScrollPixels2D(x, y, phase, momentumX, momentumY) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
        const valueX = Math.trunc(x);
        const valueY = Math.trunc(y);
        const momentumXValue =
          typeof momentumX === 'number' && Number.isFinite(momentumX)
            ? Math.trunc(momentumX)
            : undefined;
        const momentumYValue =
          typeof momentumY === 'number' && Number.isFinite(momentumY)
            ? Math.trunc(momentumY)
            : undefined;
        const isEnd = phase === 'drag_end' || phase === 'momentum_end';
        if (valueX === 0 && valueY === 0) {
          if (!isEnd) return false;
          return socketReady()
            ? sendScrollVectorNow(0, 0, phase, momentumXValue, momentumYValue)
            : false;
        }
        if (!socketReady()) return false;
        return sendScrollVectorNow(
          valueX,
          valueY,
          phase,
          momentumXValue,
          momentumYValue,
        );
      },
      sendScrollStop() {
        if (socketReady()) sendJson({ type: 'scroll_stop' });
      },
      sendZoom(delta, phase) {
        if (phase !== 'begin' && phase !== 'change' && phase !== 'end') return false;
        if (!socketReady()) return false;
        if (phase !== 'end' && (!Number.isFinite(delta) || Math.trunc(delta) === 0)) {
          return false;
        }
        return sendZoomNow(phase === 'end' ? 0 : delta, phase);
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
