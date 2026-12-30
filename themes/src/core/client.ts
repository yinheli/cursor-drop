import { getLanguage, localizeDeviceName } from '../i18n';

import { gateKey } from './gate';
import { consumeThemeSwitchFlag } from './themeStorage';
import { SoundKit, clamp01, type SoundKind, type SoundSettings } from './sounds';

import { emptyAgentSnapshot, normalizeAgentSnapshot } from './agentsStream';
import { emptyWindowSnapshot, normalizeWindowSnapshot } from './windowsStream';
import { createApi, apiError, apiErrorCode } from './clientHttp';
import {
  clearDeviceToken,
  clearPairRequestId,
  isSendSuffix,
  loadDeviceId,
  loadDeviceName,
  loadDeviceToken,
  loadPairRequestId,
  loadPairToken,
  loadSendSuffix,
  loadSoundPrefs,
  loadWheelSide,
  randomHex,
  readPlatform,
  rememberPlatform,
  saveSoundPrefs,
  storeDeviceName,
  storeDeviceToken,
  storePairRequestId,
  storePairToken,
  writeSendSuffix,
  writeWheelSide,
} from './clientStorage';
import type {
  AgentAction,
  AgentActionResult,
  Client,
  ClientEventPayload,
  ClientEventReason,
  ClientListener,
  ClientOptions,
  ClientState,
  DeleteMessageResult,
  DeviceInfo,
  InputChannel,
  KeyChordPayload,
  Message,
  QuickActionsResult,
  SendKeyResult,
  SendOptions,
  SendResult,
  SendSuffix,
  SelectThemeResult,
  StatsData,
  StatsResult,
  ThemeInfo,
  ThemeListResult,
  WheelSide,
  WindowActionResult,
} from './clientTypes';
import { openInputChannel as createInputChannel } from './inputChannel';
import {
  LATENCY_SAMPLE_COUNT,
  runWebSocketLatencyProbe,
  type LatencyProbeResult,
} from './latencyTest';
import {
  mergeInitialHistory,
  mergeOlderHistory,
  normalizeMessage,
  normalizeMessages,
  removeLocalMessage,
  replaceLocalMessage,
} from './messages';
import { parseQuickProfiles, type QuickActionProfile } from './quickActions';
import { STATS_RANGES, normalizeStats, rangeStartFor } from './stats';
import { createSseParser, normalizeTargetSnapshot } from './targetStream';

export * from './clientTypes';
export type { ApiResult } from './clientHttp';

const HISTORY_LIMIT = 30;
const POLL_MS = 1200;

function newClientId(): string {
  return 'c-' + Date.now().toString(36) + '-' + randomHex(6);
}

export function createClient(options: ClientOptions): Client {
  const themeId = options.themeId || 'theme';
  const soundProfile = options.soundProfile || 'night';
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
    sound: loadSoundPrefs(themeId),
    sendSuffix: loadSendSuffix(),
    wheelSide: loadWheelSide(),
    platform: readPlatform(),
    themes: [],
    themesStatus: 'idle',
    themeError: '',
    selectedTheme: '',
    themeSwitchingId: null,
    target: null,
    agents: emptyAgentSnapshot(),
    windows: emptyWindowSnapshot(),
  };

  let deviceToken = loadDeviceToken();
  let memoryPairToken = '';

  function readPairToken(): string {
    return loadPairToken() || memoryPairToken;
  }

  function writePairToken(token: string): void {
    memoryPairToken = token || '';
    storePairToken(token);
  }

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
  let targetGen = 0;
  let targetAbort: AbortController | null = null;
  let targetTimer = 0;
  let targetWake: (() => void) | null = null;
  let windowsGen = 0;
  let windowsAbort: AbortController | null = null;
  let windowsTimer = 0;
  let windowsWake: (() => void) | null = null;
  let windowsActive = false;

  // Local state notifications and persisted preferences.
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

  function playWheelTick(direction: 1 | -1): void {
    if (!state.sound.on) return;
    soundKit.tick(direction, state.sound, 'wheel');
  }

  function setSound(patch: Partial<SoundSettings>): SoundSettings {
    if (patch && typeof patch.on === 'boolean') state.sound.on = patch.on;
    if (patch && patch.level !== undefined) state.sound.level = clamp01(patch.level);
    saveSoundPrefs(themeId, state.sound);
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

  const api = createApi(() => deviceToken);

  function clearTargetState(notifyListeners: boolean): void {
    if (state.target === null) return;
    state.target = null;
    if (notifyListeners) notify('target', { state: 'unknown' });
  }

  function clearAgentsState(notifyListeners: boolean): void {
    if (state.agents.providers.length === 0 && state.agents.agents.length === 0) return;
    state.agents = emptyAgentSnapshot();
    if (notifyListeners) notify('agents', {});
  }

  function clearWindowsState(notifyListeners: boolean): void {
    if (state.windows.status === 'ok' && state.windows.windows.length === 0) return;
    state.windows = emptyWindowSnapshot();
    if (notifyListeners) notify('windows', {});
  }

  function stopTargetStream(): void {
    targetGen++;
    if (targetAbort) {
      const controller = targetAbort;
      targetAbort = null;
      controller.abort();
    }
    if (targetTimer) {
      window.clearTimeout(targetTimer);
      targetTimer = 0;
    }
    if (targetWake) {
      const wake = targetWake;
      targetWake = null;
      wake();
    }
  }

  function startTargetStream(): void {
    stopTargetStream();
    if (state.phase !== 'authorized' || !deviceToken) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const gen = targetGen;
    const epoch = authEpoch;
    void runTargetStream(gen, epoch);
  }

  function stopWindowsStream(clear: boolean): void {
    windowsGen++;
    if (windowsAbort) {
      const controller = windowsAbort;
      windowsAbort = null;
      controller.abort();
    }
    if (windowsTimer) {
      window.clearTimeout(windowsTimer);
      windowsTimer = 0;
    }
    if (windowsWake) {
      const wake = windowsWake;
      windowsWake = null;
      wake();
    }
    if (clear) clearWindowsState(true);
  }

  function startWindowsStream(): void {
    stopWindowsStream(false);
    if (!windowsActive || state.phase !== 'authorized' || !deviceToken) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const gen = windowsGen;
    const epoch = authEpoch;
    void runWindowsStream(gen, epoch);
  }

  async function runWindowsStream(gen: number, epoch: number): Promise<void> {
    let attempt = 0;
    while (
      gen === windowsGen &&
      epoch === authEpoch &&
      state.phase === 'authorized' &&
      windowsActive
    ) {
      if (typeof document !== 'undefined' && document.hidden) return;
      const controller = new AbortController();
      windowsAbort = controller;
      try {
        const response = await window.fetch('/api/windows/events', {
          method: 'GET',
          headers: {
            Authorization: 'Bearer ' + deviceToken,
            Accept: 'text/event-stream',
          },
          cache: 'no-store',
          signal: controller.signal,
        });
        if (gen !== windowsGen || epoch !== authEpoch) return;
        if (response.status === 401) {
          handleUnauthorized(null, 'window');
          return;
        }
        if (response.ok && response.body) {
          attempt = 0;
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          const parser = createSseParser((eventName, data) => {
            if (gen !== windowsGen || epoch !== authEpoch) return;
            if (eventName !== 'windows') return;
            let parsed: unknown;
            try {
              parsed = JSON.parse(data);
            } catch {
              return;
            }
            const snapshot = normalizeWindowSnapshot(parsed);
            if (!snapshot) return;
            state.windows = snapshot;
            notify('windows', {});
          });
          while (gen === windowsGen && epoch === authEpoch && windowsActive) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value) parser.push(decoder.decode(value, { stream: true }));
          }
        }
      } catch {}
      if (controller.signal.aborted || gen !== windowsGen || epoch !== authEpoch) return;
      if (windowsAbort === controller) windowsAbort = null;
      // Keep the last window snapshot while reconnecting so a transient network drop or
      // a locked desktop does not flash an empty Windows tab.
      const delay = Math.min(10000, 1000 * 2 ** attempt) + Math.floor(Math.random() * 200);
      attempt = Math.min(attempt + 1, 4);
      await new Promise<void>((resolve) => {
        windowsWake = resolve;
        windowsTimer = window.setTimeout(() => {
          windowsTimer = 0;
          windowsWake = null;
          resolve();
        }, delay);
      });
    }
  }

  function setWindowsActive(active: boolean): void {
    const next = !!active;
    if (windowsActive === next) {
      if (next) startWindowsStream();
      return;
    }
    windowsActive = next;
    if (windowsActive) startWindowsStream();
    else stopWindowsStream(false);
  }

  async function runTargetStream(gen: number, epoch: number): Promise<void> {
    let attempt = 0;
    while (gen === targetGen && epoch === authEpoch && state.phase === 'authorized') {
      if (typeof document !== 'undefined' && document.hidden) return;
      const controller = new AbortController();
      targetAbort = controller;
      let connected = false;
      try {
        const response = await window.fetch('/api/events?lang=' + encodeURIComponent(getLanguage()), {
          method: 'GET',
          headers: {
            Authorization: 'Bearer ' + deviceToken,
            Accept: 'text/event-stream',
          },
          cache: 'no-store',
          signal: controller.signal,
        });
        if (gen !== targetGen || epoch !== authEpoch) return;
        if (response.status === 401) {
          handleUnauthorized(null, 'target');
          return;
        }
        if (response.ok && response.body) {
          connected = true;
          attempt = 0;
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          const parser = createSseParser((eventName, data) => {
            if (gen !== targetGen || epoch !== authEpoch) return;
            if (eventName !== 'target' && eventName !== 'agents') return;
            let parsed: unknown;
            try {
              parsed = JSON.parse(data);
            } catch {
              return;
            }
            if (eventName === 'target') {
              const snapshot = normalizeTargetSnapshot(parsed);
              if (!snapshot) return;
              state.target = snapshot;
              notify('target', { state: snapshot.state });
              return;
            }
            const snapshot = normalizeAgentSnapshot(parsed);
            if (!snapshot) return;
            state.agents = snapshot;
            notify('agents', {});
          });
          while (gen === targetGen && epoch === authEpoch) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value) parser.push(decoder.decode(value, { stream: true }));
          }
        }
      } catch {}
      if (controller.signal.aborted || gen !== targetGen || epoch !== authEpoch) return;
      if (targetAbort === controller) targetAbort = null;
      if (!connected || state.target !== null) {
        clearTargetState(true);
      }
      clearAgentsState(true);
      const delay = Math.min(10000, 1000 * 2 ** attempt) + Math.floor(Math.random() * 200);
      attempt = Math.min(attempt + 1, 4);
      await new Promise<void>((resolve) => {
        targetWake = resolve;
        targetTimer = window.setTimeout(() => {
          targetTimer = 0;
          targetWake = null;
          resolve();
        }, delay);
      });
    }
  }

  // Pairing, session validation, and the single auth-loss path.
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
      if (token !== previous) clearPairRequestId();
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
    if (token === previous) clearPairRequestId();
    stopTargetStream();
    clearTargetState(true);
    clearAgentsState(true);
    clearDeviceToken();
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
    stopTargetStream();
    stopWindowsStream(true);
    state.target = null;
    state.agents = emptyAgentSnapshot();
    state.windows = emptyWindowSnapshot();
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
        storePairRequestId(id);
        pollFailures = 0;
        updatePairing('pending', id);
        schedulePoll(gen, id, POLL_MS);
        return;
      }
      if (res.status === 403) {
        clearPairRequestId();
        stopPoll();
        // The host rejects tokens it rotated after a previous approval; do not keep a
        // token that can never succeed and ask for a fresh scan instead.
        writePairToken('');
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
        clearPairRequestId();
        stopPoll();
        // The host rotates the QR token on approval, so the stored pairing token is stale.
        writePairToken('');
        deviceToken = String(data.deviceToken);
        storeDeviceToken(deviceToken);
        const dataDevice =
          data.device && typeof data.device === 'object'
            ? (data.device as Record<string, unknown>)
            : null;
        if (dataDevice && typeof dataDevice.name === 'string' && dataDevice.name) {
          state.deviceName = dataDevice.name;
          storeDeviceName(state.deviceName);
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
        clearPairRequestId();
        stopPoll();
        updatePairing('denied', null);
        return;
      }
      if (status === 'expired' || res.status === 200) {
        clearPairRequestId();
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
    const storedReq = loadPairRequestId();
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
          storeDeviceName(state.deviceName);
        }
        state.device = device ? (device as DeviceInfo) : { id: state.deviceId, name: state.deviceName };
        const reportedPlatform = rememberPlatform(json.platform);
        if (reportedPlatform) state.platform = reportedPlatform;
        enterAuthorized('session');
        return;
      }
      if (res.status === 401) {
        const error = apiError(res);
        const code = error && error.code;
        clearDeviceToken();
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
    deviceToken = loadDeviceToken();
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
    state.target = null;
    state.agents = emptyAgentSnapshot();
    state.windows = emptyWindowSnapshot();
    notify('authorized', { via });
    void loadHistory('initial');
    startTargetStream();
  }

  function handleUnauthorized(draftText: string | null, after: string): void {
    stopTargetStream();
    stopWindowsStream(true);
    authEpoch++;
    clearDeviceToken();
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
    state.target = null;
    state.agents = emptyAgentSnapshot();
    state.windows = emptyWindowSnapshot();
    state.gateReason = 'reapproval';
    notify('authLost', { text: draftText == null ? null : draftText, after: after || 'send' });
    stopPoll();
    if (readPairToken()) {
      beginPairing();
    } else {
      showGate(null);
    }
  }

  // History loading, optimistic sends, and deletion.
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
      const fetched = normalizeMessages(res.json.messages as unknown[]);
      state.messages = mergeInitialHistory(state.messages, fetched);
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
      const older = normalizeMessages(res.json.messages as unknown[]);
      state.messages = mergeOlderHistory(state.messages, older);
      state.hasMore = res.json.hasMore === true;
      notify('history', { reason: 'more' });
    });
  }

  function getStats(): Promise<StatsResult> {
    if (state.phase !== 'authorized') {
      return Promise.resolve({ ok: false, reason: 'unauthorized' });
    }
    const epoch = authEpoch;
    const now = new Date();
    const froms = STATS_RANGES.map((weeks) => rangeStartFor(now, weeks).getTime());
    const tzMod = (((now.getTimezoneOffset() % 60) + 60) % 60) | 0;
    const path = `/api/stats?from=${froms.join(',')}&tzMod=${tzMod}`;
    return api(path, { auth: true }).then((res) => {
      if (epoch !== authEpoch) return { ok: false, reason: 'stale' };
      if (res.networkError) return { ok: false, reason: 'network' };
      if (res.status === 401) {
        handleUnauthorized(null, 'stats');
        return { ok: false, reason: 'unauthorized' };
      }
      if (res.status !== 200) return { ok: false, reason: 'http' };
      const stats: StatsData | null = normalizeStats(res.json);
      if (!stats) return { ok: false, reason: 'http' };
      return { ok: true, stats, fetchedAt: now.getTime() };
    });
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
    state.messages = replaceLocalMessage(state.messages, clientId, message);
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
        state.messages = removeLocalMessage(state.messages, clientId);
        state.sendingClientId = null;
        handleUnauthorized(text, after);
        return { ok: false, reason: 'unauthorized' };
      }
      if (res.status === 400) {
        const badCode = apiErrorCode(res, 'invalid_request');
        state.messages = removeLocalMessage(state.messages, clientId);
        state.sendingClientId = null;
        notify('invalid', { code: badCode, text, after, status: res.status });
        return { ok: false, reason: badCode };
      }
      if (res.status >= 500) {
        finishFailed(clientId, optimistic, 'server', null, after, true);
        return { ok: false, reason: 'server' };
      }
      if (res.status !== 200) {
        const rejectCode = apiErrorCode(res, 'invalid_request');
        state.messages = removeLocalMessage(state.messages, clientId);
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
      state.messages = replaceLocalMessage(state.messages, clientId, message);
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

  // Remote key chords and the input-channel handle.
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
      const error = apiError(res);
      if (res.status === 400) {
        const code = apiErrorCode(res, 'invalid_request');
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

  function agentAction(
    provider: string,
    id: string,
    action: AgentAction,
  ): Promise<AgentActionResult> {
    const providerId = String(provider == null ? '' : provider);
    const agentId = String(id == null ? '' : id);
    if (state.phase !== 'authorized' || !deviceToken) {
      return Promise.resolve({ ok: false, reason: 'unauthorized', code: 'unauthorized' });
    }
    if (!providerId || !agentId) {
      return Promise.resolve({ ok: false, reason: 'invalid_request', code: 'invalid_request' });
    }
    const epoch = authEpoch;
    return api('/api/agents/action', {
      method: 'POST',
      body: JSON.stringify({ provider: providerId, id: agentId, action }),
      auth: true,
    }).then((res) => {
      if (epoch !== authEpoch) return { ok: false, reason: 'stale' };
      if (res.networkError) return { ok: false, reason: 'network', code: 'network' };
      if (res.status === 401) {
        handleUnauthorized(null, 'agent');
        return { ok: false, reason: 'unauthorized', code: 'unauthorized' };
      }
      if (res.status === 400) {
        const code = apiErrorCode(res, 'invalid_request');
        return { ok: false, reason: code, code };
      }
      if (res.status !== 200 || !res.json || typeof res.json.ok !== 'boolean') {
        return { ok: false, reason: 'server', code: 'server' };
      }
      if (res.json.ok === true) return { ok: true };
      const code =
        typeof res.json.code === 'string' && res.json.code ? res.json.code : 'internal';
      const detail = typeof res.json.errorDetail === 'string' ? res.json.errorDetail : null;
      return { ok: false, reason: code, code, detail };
    });
  }

  function focusAgent(provider: string, id: string): Promise<AgentActionResult> {
    return agentAction(provider, id, 'focus');
  }

  function toggleAgentZoom(provider: string, id: string): Promise<AgentActionResult> {
    return agentAction(provider, id, 'toggle_zoom');
  }

  function windowAction(id: string, action: 'focus' | 'toggle_zoom'): Promise<WindowActionResult> {
    const windowId = String(id == null ? '' : id);
    if (state.phase !== 'authorized' || !deviceToken) {
      return Promise.resolve({ ok: false, reason: 'unauthorized', code: 'unauthorized' });
    }
    if (!windowId) {
      return Promise.resolve({ ok: false, reason: 'invalid_request', code: 'invalid_request' });
    }
    const epoch = authEpoch;
    return api('/api/windows/action', {
      method: 'POST',
      body: JSON.stringify({ action, id: windowId }),
      auth: true,
    }).then((res) => {
      if (epoch !== authEpoch) return { ok: false, reason: 'stale' };
      if (res.networkError) return { ok: false, reason: 'network', code: 'network' };
      if (res.status === 401) {
        handleUnauthorized(null, 'window');
        return { ok: false, reason: 'unauthorized', code: 'unauthorized' };
      }
      if (res.status === 400) {
        const code = apiErrorCode(res, 'invalid_request');
        return { ok: false, reason: code, code };
      }
      if (res.status !== 200 || !res.json || typeof res.json.ok !== 'boolean') {
        return { ok: false, reason: 'server', code: 'server' };
      }
      if (res.json.ok === true) return { ok: true };
      const code =
        typeof res.json.code === 'string' && res.json.code ? res.json.code : 'internal';
      const detail = typeof res.json.errorDetail === 'string' ? res.json.errorDetail : null;
      return { ok: false, reason: code, code, detail };
    });
  }

  function focusWindow(id: string): Promise<WindowActionResult> {
    return windowAction(id, 'focus');
  }

  function toggleWindowZoom(id: string): Promise<WindowActionResult> {
    return windowAction(id, 'toggle_zoom');
  }

  function setWindowPinned(windowId: string, pinned: boolean): Promise<WindowActionResult> {
    const id = String(windowId == null ? '' : windowId);
    if (state.phase !== 'authorized' || !deviceToken) {
      return Promise.resolve({ ok: false, reason: 'unauthorized', code: 'unauthorized' });
    }
    if (!id) {
      return Promise.resolve({ ok: false, reason: 'invalid_request', code: 'invalid_request' });
    }
    const epoch = authEpoch;
    return api('/api/windows/pin', {
      method: 'POST',
      body: JSON.stringify({ id, pinned: !!pinned }),
      auth: true,
    }).then((res) => {
      if (epoch !== authEpoch) return { ok: false, reason: 'stale' };
      if (res.networkError) return { ok: false, reason: 'network', code: 'network' };
      if (res.status === 401) {
        handleUnauthorized(null, 'window');
        return { ok: false, reason: 'unauthorized', code: 'unauthorized' };
      }
      if (res.status === 400) {
        const code = apiErrorCode(res, 'invalid_request');
        return { ok: false, reason: code, code };
      }
      if (res.status !== 200 || !res.json || typeof res.json.ok !== 'boolean') {
        return { ok: false, reason: 'server', code: 'server' };
      }
      if (res.json.ok === true) return { ok: true };
      const code =
        typeof res.json.code === 'string' && res.json.code ? res.json.code : 'internal';
      const detail = typeof res.json.errorDetail === 'string' ? res.json.errorDetail : null;
      return { ok: false, reason: code, code, detail };
    });
  }

  function openInputChannel(): InputChannel {
    return createInputChannel({
      getToken: () => deviceToken,
      isAuthorized: () => state.phase === 'authorized',
      onUnauthorized: () => handleUnauthorized(null, 'input'),
    });
  }

  function retry(): void {
    if (state.phase === 'boot') return;
    if (state.phase === 'gate') {
      runBoot();
      return;
    }
    if (state.phase === 'pairing') {
      if (readPairToken()) {
        clearPairRequestId();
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
        const code = apiErrorCode(res, 'server');
        notify('delete', { id, status: 'failed', code });
        return { ok: false, reason: code, code };
      }
      state.messages = state.messages.filter((item) => item.id !== id);
      notify('delete', { id, status: 'deleted' });
      if (!state.messages.length && state.hasMore) void loadHistory('reload');
      return { ok: true };
    });
  }

  // Latency probes for the settings dialog: only established data round-trips are timed.
  function pingNow(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  async function testHttpLatency(
    onProgress?: (completed: number, total: number) => void,
  ): Promise<LatencyProbeResult> {
    if (state.phase !== 'authorized' || !deviceToken) {
      return { ok: false, reason: 'unauthorized' };
    }
    const epoch = authEpoch;
    const request = () => api('/api/ping', { auth: true, timeout: 5000 });
    const classify = (res: Awaited<ReturnType<typeof request>>): LatencyProbeResult | null => {
      if (epoch !== authEpoch) return { ok: false, reason: 'unauthorized' };
      if (res.networkError) return { ok: false, reason: 'network' };
      if (res.status === 401) {
        handleUnauthorized(null, 'latency');
        return { ok: false, reason: 'unauthorized' };
      }
      if (res.status !== 200 || !res.json || res.json.ok !== true) {
        return { ok: false, reason: 'server' };
      }
      return null;
    };
    const warmupFailure = classify(await request());
    if (warmupFailure) return warmupFailure;
    const samples: number[] = [];
    for (let index = 0; index < LATENCY_SAMPLE_COUNT; index++) {
      const started = pingNow();
      const res = await request();
      const elapsed = pingNow() - started;
      const failure = classify(res);
      if (failure) return failure;
      samples.push(Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0);
      onProgress?.(index + 1, LATENCY_SAMPLE_COUNT);
    }
    return { ok: true, samples };
  }

  async function testWebSocketLatency(
    onProgress?: (completed: number, total: number) => void,
  ): Promise<LatencyProbeResult> {
    if (state.phase !== 'authorized' || !deviceToken) {
      return { ok: false, reason: 'unauthorized' };
    }
    const epoch = authEpoch;
    const result = await runWebSocketLatencyProbe({
      url: 'wss://' + window.location.host + '/api/input',
      token: deviceToken,
      samples: LATENCY_SAMPLE_COUNT,
      onProgress,
    });
    if (epoch !== authEpoch) return { ok: false, reason: 'unauthorized' };
    if (!result.ok && result.reason === 'unauthorized') {
      handleUnauthorized(null, 'latency');
    }
    return result;
  }

  // Theme list and switching.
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
      const code = apiErrorCode(res, 'server');
      state.themeError = code;
      notify('theme', { status: 'failed', themeId: id, code });
      return { ok: false, reason: code, code };
    });
  }

  // Quick action profiles are stored on the desktop; the client only fetches and saves them.
  function loadQuickActions(): Promise<QuickActionsResult> {
    if (state.phase !== 'authorized' || !deviceToken) {
      return Promise.resolve({ ok: false, reason: 'unauthorized' });
    }
    const epoch = authEpoch;
    return api('/api/quick-actions', { auth: true }).then((res) => {
      if (epoch !== authEpoch) return { ok: false, reason: 'stale' };
      if (res.networkError) return { ok: false, reason: 'network' };
      if (res.status === 401) {
        handleUnauthorized(null, 'quickActions');
        return { ok: false, reason: 'unauthorized' };
      }
      if (res.status !== 200) {
        return { ok: false, reason: res.status >= 500 ? 'server' : 'http' };
      }
      const profiles = parseQuickProfiles(res.json);
      if (!profiles) return { ok: false, reason: 'http' };
      return { ok: true, profiles };
    });
  }

  function saveQuickActions(profiles: QuickActionProfile[]): Promise<QuickActionsResult> {
    if (state.phase !== 'authorized' || !deviceToken) {
      return Promise.resolve({ ok: false, reason: 'unauthorized' });
    }
    const epoch = authEpoch;
    return api('/api/quick-actions', {
      method: 'PUT',
      body: JSON.stringify({ profiles }),
      auth: true,
    }).then((res) => {
      if (epoch !== authEpoch) return { ok: false, reason: 'stale' };
      if (res.networkError) return { ok: false, reason: 'network' };
      if (res.status === 401) {
        handleUnauthorized(null, 'quickActions');
        return { ok: false, reason: 'unauthorized' };
      }
      if (res.status === 200) {
        const saved = parseQuickProfiles(res.json);
        if (!saved) return { ok: false, reason: 'http' };
        return { ok: true, profiles: saved };
      }
      if (res.status === 400) return { ok: false, reason: 'invalid_request' };
      return { ok: false, reason: res.status >= 500 ? 'server' : 'http' };
    });
  }

  // Client lifecycle.
  function start(): void {
    if (started) return;
    started = true;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        clearTimer();
        stopTargetStream();
        clearTargetState(true);
        clearAgentsState(true);
        stopWindowsStream(false);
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
      if (state.phase === 'authorized') startTargetStream();
      if (windowsActive) startWindowsStream();
    });
    window.addEventListener('pagehide', () => {
      stopTargetStream();
      clearTargetState(true);
      clearAgentsState(true);
      stopWindowsStream(false);
    });
    window.addEventListener('pageshow', () => {
      if (state.phase === 'authorized' && !(typeof document !== 'undefined' && document.hidden)) {
        startTargetStream();
        if (windowsActive) startWindowsStream();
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
    getStats,
    testHttpLatency,
    testWebSocketLatency,
    loadThemes,
    selectTheme,
    loadQuickActions,
    saveQuickActions,
    setSound,
    setSendSuffix,
    setWheelSide,
    sendKey,
    focusAgent,
    toggleAgentZoom,
    focusWindow,
    toggleWindowZoom,
    setWindowPinned,
    setWindowsActive,
    openInputChannel,
    reconnectTarget: () => {
      if (state.phase !== 'authorized') return;
      clearTargetState(true);
      clearAgentsState(true);
      startTargetStream();
      if (windowsActive) startWindowsStream();
    },
    play,
    playTick,
    playWheelTick,
    gateKey: () => gateKey(state),
    themeId,
  };
}
