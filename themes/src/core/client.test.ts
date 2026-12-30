/// <reference types="bun" />
import { afterAll, beforeEach, describe, expect, it } from 'bun:test';

import { createClient } from './client';
import type { ClientEventPayload, ClientEventReason, ClientState, Message } from './clientTypes';
import type { QuickActionProfile } from './quickActions';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  clear(): void {
    this.map.clear();
  }
}

class FakeClock {
  private timers: Array<{ id: number; fn: () => void; delay: number }> = [];
  private nextId = 1;

  setTimeout = (fn: () => void, delay = 0): number => {
    const id = this.nextId++;
    this.timers.push({ id, fn, delay });
    return id;
  };

  clearTimeout = (id: number): void => {
    this.timers = this.timers.filter((timer) => timer.id !== id);
  };

  get delays(): number[] {
    return this.timers.map((timer) => timer.delay);
  }

  runNext(): number | null {
    const next = this.timers.shift();
    if (!next) return null;
    next.fn();
    return next.delay;
  }

  reset(): void {
    this.timers = [];
  }
}

class FakeEvents {
  private listeners = new Map<string, Set<() => void>>();
  addEventListener = (type: string, fn: () => void): void => {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  };
  removeEventListener = (type: string, fn: () => void): void => {
    this.listeners.get(type)?.delete(fn);
  };
  dispatch(type: string): void {
    for (const fn of this.listeners.get(type) ?? []) fn();
  }
  reset(): void {
    this.listeners.clear();
  }
}

interface FakeResponse {
  status: number;
  ok: boolean;
  text(): Promise<string>;
  body?: ReadableStream<Uint8Array> | null;
}

interface FetchCall {
  path: string;
  init: RequestInit;
}

function sseBody(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
    },
  });
}

class FetchMock {
  calls: FetchCall[] = [];
  eventCalls: FetchCall[] = [];
  windowCalls: FetchCall[] = [];
  private queue: Array<() => Promise<FakeResponse>> = [];
  private eventQueue: Array<() => Promise<FakeResponse>> = [];
  private windowEventQueue: Array<() => Promise<FakeResponse>> = [];

  enqueue(status: number, body: unknown): void {
    const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    this.queue.push(() =>
      Promise.resolve({
        status,
        ok: status >= 200 && status < 300,
        text: () => Promise.resolve(text),
      }),
    );
  }

  enqueueNetworkError(): void {
    this.queue.push(() => Promise.reject(new Error('offline')));
  }

  enqueueEvent(status: number, body: unknown): void {
    const text = body === undefined ? '' : JSON.stringify(body);
    this.eventQueue.push(() =>
      Promise.resolve({
        status,
        ok: status >= 200 && status < 300,
        text: () => Promise.resolve(text),
      }),
    );
  }

  enqueueEventStream(chunks: string[]): void {
    this.eventQueue.push(() =>
      Promise.resolve({
        status: 200,
        ok: true,
        text: () => Promise.resolve(''),
        body: sseBody(chunks),
      }),
    );
  }

  enqueueWindowEventStream(chunks: string[]): void {
    this.windowEventQueue.push(() =>
      Promise.resolve({
        status: 200,
        ok: true,
        text: () => Promise.resolve(''),
        body: sseBody(chunks),
      }),
    );
  }

  fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<FakeResponse> => {
    const path = String(input);
    const requestInit = init ?? {};
    if (path.startsWith('/api/events')) {
      this.eventCalls.push({ path, init: requestInit });
      const eventHandler = this.eventQueue.shift();
      if (!eventHandler) return new Promise<FakeResponse>(() => {});
      return eventHandler();
    }
    if (path === '/api/windows/events') {
      this.windowCalls.push({ path, init: requestInit });
      const windowHandler = this.windowEventQueue.shift();
      if (!windowHandler) return new Promise<FakeResponse>(() => {});
      return windowHandler();
    }
    this.calls.push({ path, init: requestInit });
    const handler = this.queue.shift();
    if (!handler) return Promise.reject(new Error('unexpected fetch ' + path));
    return handler();
  };
}

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

let storage = new MemoryStorage();
let sessionStorage = new MemoryStorage();
let clock = new FakeClock();
let fetchMock = new FetchMock();
let location = { hash: '', pathname: '/', search: '', host: '192.168.1.5:8787' };
const windowEvents = new FakeEvents();
const documentEvents = new FakeEvents();

function installGlobals(): void {
  const fakeWindow = {
    localStorage: storage,
    sessionStorage,
    crypto: globalThis.crypto,
    fetch: fetchMock.fetch,
    location,
    history: {
      replaceState: (_state: unknown, _title: string, url: string) => {
        const parsed = new URL(url, 'https://192.168.1.5:8787/');
        location.pathname = parsed.pathname;
        location.search = parsed.search;
        location.hash = parsed.hash;
      },
    },
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    console,
    addEventListener: windowEvents.addEventListener,
    removeEventListener: windowEvents.removeEventListener,
  };
  Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true });
  Object.defineProperty(globalThis, 'document', {
    value: {
      hidden: false,
      addEventListener: documentEvents.addEventListener,
      removeEventListener: documentEvents.removeEventListener,
    },
    configurable: true,
  });
  Object.defineProperty(globalThis, 'navigator', {
    value: {
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 0,
    },
    configurable: true,
  });
}

async function flush(rounds = 25): Promise<void> {
  for (let i = 0; i < rounds; i++) await Promise.resolve();
}

function startClient(): {
  client: ReturnType<typeof createClient>;
  states: Array<{ state: ClientState; reason: ClientEventReason; payload: ClientEventPayload }>;
} {
  const client = createClient({ themeId: 'jian', soundProfile: 'night' });
  const states: Array<{
    state: ClientState;
    reason: ClientEventReason;
    payload: ClientEventPayload;
  }> = [];
  client.subscribe((state, reason, payload) => {
    states.push({ state, reason, payload });
  });
  return { client, states };
}

function enqueueSessionAuthorized(platform = 'macos'): void {
  fetchMock.enqueue(200, {
    authorized: true,
    device: { id: 'd-server', name: 'Phone' },
    platform,
  });
}

function enqueueHistory(messages: unknown[], hasMore = false): void {
  fetchMock.enqueue(200, { messages, hasMore });
}

function bodyOf(call: FetchCall): Record<string, unknown> {
  return JSON.parse(String(call.init.body)) as Record<string, unknown>;
}

function authOf(call: FetchCall): string | undefined {
  return (call.init.headers as Record<string, string>)['Authorization'];
}

async function bootAuthorized(messages: unknown[] = [], hasMore = false) {
  storage.setItem('cursordrop.deviceToken', 'dt_existing');
  enqueueSessionAuthorized();
  enqueueHistory(messages, hasMore);
  const started = startClient();
  started.client.start();
  await flush();
  return started;
}

beforeEach(() => {
  storage = new MemoryStorage();
  sessionStorage = new MemoryStorage();
  clock = new FakeClock();
  fetchMock = new FetchMock();
  location = { hash: '', pathname: '/', search: '', host: '192.168.1.5:8787' };
  windowEvents.reset();
  documentEvents.reset();
  installGlobals();
});

afterAll(() => {
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else delete (globalThis as unknown as { window?: unknown }).window;
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
  else delete (globalThis as unknown as { document?: unknown }).document;
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
  else delete (globalThis as unknown as { navigator?: unknown }).navigator;
});

describe('client boot and session', () => {
  it('shows the gate without sending any request when there is no token', async () => {
    const { client } = startClient();
    client.start();
    await flush();
    expect(client.getState().phase).toBe('gate');
    expect(client.getState().gateReason).toBeNull();
    expect(fetchMock.calls).toEqual([]);
  });

  it('validates a stored device token with session and loads initial history', async () => {
    const { client } = await bootAuthorized([
      {
        id: 'm1',
        clientId: 'c1',
        text: 'hi',
        status: 'delivered',
        source: 'text',
        createdAt: 5,
        latencyMs: 10,
      },
    ], true);
    await flush();

    expect(fetchMock.calls.map((call) => call.path)).toEqual([
      '/api/session',
      '/api/messages?limit=30',
    ]);
    expect(authOf(fetchMock.calls[0])).toBe('Bearer dt_existing');
    expect(authOf(fetchMock.calls[1])).toBe('Bearer dt_existing');
    const state = client.getState();
    expect(state.phase).toBe('authorized');
    expect(state.deviceName).toBe('Phone');
    expect(state.platform).toBe('macos');
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0]).toMatchObject({
      id: 'm1',
      clientId: 'c1',
      text: 'hi',
      status: 'delivered',
      latencyMs: 10,
    });
    expect(state.hasMore).toBe(true);
    expect(state.historyStatus).toBe('ready');
    expect(storage.getItem('cursordrop.deviceName')).toBe('Phone');
  });

  it('clears the stored token and shows the gate on session 401', async () => {
    storage.setItem('cursordrop.deviceToken', 'dt_old');
    fetchMock.enqueue(401, { error: { code: 'reapproval_required' } });
    const { client } = startClient();
    client.start();
    await flush();

    expect(client.getState().phase).toBe('gate');
    expect(client.getState().gateReason).toBe('reapproval');
    expect(storage.getItem('cursordrop.deviceToken')).toBeNull();
    expect(fetchMock.calls.map((call) => call.path)).toEqual(['/api/session']);
  });

  it('skips the session round-trip when switching themes', async () => {
    storage.setItem('cursordrop.deviceToken', 'dt_existing');
    sessionStorage.setItem('cursordrop.themeSwitch', '1');
    enqueueHistory([]);
    const { client } = startClient();
    client.start();
    await flush();

    expect(client.getState().phase).toBe('authorized');
    expect(fetchMock.calls.map((call) => call.path)).toEqual(['/api/messages?limit=30']);
    expect(authOf(fetchMock.calls[0])).toBe('Bearer dt_existing');
    expect(sessionStorage.getItem('cursordrop.themeSwitch')).toBeNull();
  });
});

describe('client stats', () => {
  it('requests the three local ranges with tzMod and normalizes the compact response', async () => {
    const { client } = await bootAuthorized();
    fetchMock.enqueue(200, {
      firstAt: 1000,
      total: { messages: 9, chars: 62 },
      ranges: [
        { messages: 2, chars: 12, longestChars: 8, topDevice: 'Phone' },
        { messages: 3, chars: 20, longestChars: 9, topDevice: 'Phone' },
        { messages: 4, chars: 30, longestChars: 10, topDevice: 'Tablet' },
      ],
      hours: [
        [900, 1, 4],
        [0, 1, 8],
      ],
    });
    const result = await client.getStats();
    const call = fetchMock.calls[fetchMock.calls.length - 1];
    expect(call.path.startsWith('/api/stats?from=')).toBe(true);
    expect(call.path).toContain('&tzMod=');
    expect(call.path.split('from=')[1].split('&')[0].split(',')).toHaveLength(3);
    expect(authOf(call)).toBe('Bearer dt_existing');
    expect(call.init.method).toBe('GET');
    expect(result).toMatchObject({
      ok: true,
      stats: {
        firstAt: 1000,
        total: { messages: 9, chars: 62 },
        ranges: [
          { weeks: 13, messages: 2, chars: 12, longestChars: 8, topDevice: 'Phone' },
          { weeks: 26, messages: 3, chars: 20, longestChars: 9, topDevice: 'Phone' },
          { weeks: 52, messages: 4, chars: 30, longestChars: 10, topDevice: 'Tablet' },
        ],
        hours: [
          [0, 1, 8],
          [900, 1, 4],
        ],
      },
    });
    if (!result.ok) throw new Error('expected stats result');
    expect(Number.isFinite(result.fetchedAt)).toBe(true);
    expect(result.fetchedAt).toBeGreaterThan(0);
  });

  it('reports malformed stats as an http failure', async () => {
    const { client } = await bootAuthorized();
    fetchMock.enqueue(200, { ranges: 'nope', hours: [] });
    expect(await client.getStats()).toEqual({ ok: false, reason: 'http' });
    fetchMock.enqueue(200, {
      firstAt: null,
      total: { messages: 0, chars: 0 },
      ranges: [{ messages: 'bad' }, {}, {}],
      hours: [],
    });
    expect(await client.getStats()).toEqual({ ok: false, reason: 'http' });
  });
});

describe('client pairing', () => {
  it('posts a pair request, polls status, and stores the approved device token', async () => {
    storage.setItem('cursordrop.pairToken', 'pt');
    fetchMock.enqueue(200, { status: 'pending', requestId: 'req1' });
    fetchMock.enqueue(200, {
      status: 'approved',
      deviceToken: 'dt_new',
      device: { id: 'd1', name: 'Phone' },
      platform: 'windows',
    });
    enqueueHistory([]);
    const { client } = startClient();
    client.start();
    await flush();

    expect(client.getState().phase).toBe('pairing');
    expect(client.getState().pairing).toEqual({ status: 'pending', requestId: 'req1' });
    expect(storage.getItem('cursordrop.pairRequestId')).toBe('req1');
    expect(clock.delays).toEqual([1200]);
    expect(fetchMock.calls).toHaveLength(1);
    expect(fetchMock.calls[0].path).toBe('/api/pair/request');
    expect(bodyOf(fetchMock.calls[0])).toMatchObject({
      token: 'pt',
      client: 'web',
    });
    expect(authOf(fetchMock.calls[0])).toBeUndefined();

    expect(clock.runNext()).toBe(1200);
    await flush();
    expect(client.getState().phase).toBe('authorized');
    expect(client.getState().platform).toBe('windows');
    expect(storage.getItem('cursordrop.deviceToken')).toBe('dt_new');
    expect(storage.getItem('cursordrop.pairRequestId')).toBeNull();
    expect(storage.getItem('cursordrop.pairToken')).toBeNull();
    expect(fetchMock.calls.map((call) => call.path)).toEqual([
      '/api/pair/request',
      '/api/pair/status?requestId=req1',
      '/api/messages?limit=30',
    ]);
    expect(authOf(fetchMock.calls[2])).toBe('Bearer dt_new');
  });

  it('clears an invalid pair token and asks to scan instead of retrying it', async () => {
    storage.setItem('cursordrop.pairToken', 'pt_old');
    fetchMock.enqueue(403, { error: { code: 'invalid_pair_token' } });
    const { client } = startClient();
    client.start();
    await flush();

    expect(client.getState().pairing?.status).toBe('invalid');
    expect(storage.getItem('cursordrop.pairToken')).toBeNull();
    client.retry();
    expect(client.getState().phase).toBe('gate');
    expect(client.getState().gateReason).toBeNull();
    expect(fetchMock.calls).toHaveLength(1);
  });

  it('resets auth and restarts pairing when the URL receives a new pair token', async () => {
    const { client } = await bootAuthorized();
    fetchMock.enqueue(200, { status: 'pending', requestId: 'req2' });
    location.hash = '#pair=pt_new';
    windowEvents.dispatch('hashchange');
    await flush();

    expect(client.getState().phase).toBe('pairing');
    expect(client.getState().pairing).toEqual({ status: 'pending', requestId: 'req2' });
    expect(storage.getItem('cursordrop.deviceToken')).toBeNull();
    expect(location.hash).toBe('');
    const pairCall = fetchMock.calls[fetchMock.calls.length - 1];
    expect(pairCall.path).toBe('/api/pair/request');
    expect(bodyOf(pairCall).token).toBe('pt_new');
  });
});

describe('client sending and history', () => {
  it('adds an optimistic pending message and reconciles a delivered response', async () => {
    const { client, states } = await bootAuthorized();
    fetchMock.enqueue(200, {
      ok: true,
      message: { id: 'm_srv', text: 'hello', status: 'delivered', createdAt: 7 },
    });
    const promise = client.send('hello', { suffix: 'enter' });
    const pending = client.getState().messages[0];
    expect(client.getState().sendingClientId).toBe(pending.clientId);
    expect(pending).toMatchObject({ id: 'local:' + pending.clientId, status: 'pending', local: true });
    await promise;

    const call = fetchMock.calls[fetchMock.calls.length - 1];
    expect(call.path).toBe('/api/messages');
    expect(call.init.method).toBe('POST');
    expect(bodyOf(call)).toEqual({
      clientId: pending.clientId,
      text: 'hello',
      source: 'text',
      suffix: 'enter',
    });
    const state = client.getState();
    expect(state.sendingClientId).toBeNull();
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0]).toMatchObject({
      id: 'm_srv',
      text: 'hello',
      status: 'delivered',
      local: true,
      retrySameClient: false,
      retryClientId: null,
    });
    expect(states.some((entry) => entry.reason === 'pending')).toBe(true);
    expect(states.some((entry) => entry.reason === 'delivered')).toBe(true);
  });

  it('keeps an ambiguous failure retryable with the same clientId', async () => {
    const { client, states } = await bootAuthorized();
    fetchMock.enqueueNetworkError();
    const firstPromise = client.send('hello', { after: 'send' });
    const clientId = client.getState().messages[0].clientId;
    const first = await firstPromise;
    expect(first).toEqual({ ok: false, reason: 'network' });
    const failed = client.getState().messages[0];
    expect(failed).toMatchObject({
      clientId,
      status: 'failed',
      error: 'network',
      local: true,
      retrySameClient: true,
      retryClientId: clientId,
    });
    const failedEvent = states.find((entry) => entry.reason === 'failed');
    expect(failedEvent?.payload).toMatchObject({ after: 'send', code: 'network' });
    expect((failedEvent?.payload.message as Message).text).toBe('hello');

    fetchMock.enqueue(200, {
      ok: true,
      message: { id: 'm_ok', clientId, text: 'hello', status: 'delivered', createdAt: 1 },
    });
    const retry = await client.send('hello', { after: 'retry', clientId });
    expect(retry.ok).toBe(true);
    const retryCall = fetchMock.calls[fetchMock.calls.length - 1];
    expect(bodyOf(retryCall).clientId).toBe(clientId);
    expect(client.getState().messages[0]).toMatchObject({
      id: 'm_ok',
      status: 'delivered',
      retrySameClient: false,
      retryClientId: null,
    });
  });

  it('drops the optimistic message and uses a new clientId after a definite 400', async () => {
    const { client, states } = await bootAuthorized();
    fetchMock.enqueue(400, { error: { code: 'invalid_request' } });
    const first = await client.send('hello');
    expect(first).toEqual({ ok: false, reason: 'invalid_request' });
    expect(client.getState().messages).toEqual([]);
    expect(client.getState().sendingClientId).toBeNull();
    expect(states.some((entry) => entry.reason === 'invalid')).toBe(true);
    const firstId = bodyOf(
      fetchMock.calls[fetchMock.calls.length - 1],
    ).clientId;

    fetchMock.enqueue(400, { error: { code: 'invalid_request' } });
    await client.send('again');
    const secondId = bodyOf(
      fetchMock.calls[fetchMock.calls.length - 1],
    ).clientId;
    expect(secondId).not.toBe(firstId);
  });

  it('hands the draft back and clears auth state when a send gets 401', async () => {
    const { client, states } = await bootAuthorized();
    fetchMock.enqueue(401, { error: { code: 'unauthorized' } });
    const result = await client.send('keep me', { after: 'send' });
    expect(result).toEqual({ ok: false, reason: 'unauthorized' });
    const state = client.getState();
    expect(state.phase).toBe('gate');
    expect(state.gateReason).toBe('reapproval');
    expect(state.messages).toEqual([]);
    expect(state.sendingClientId).toBeNull();
    expect(storage.getItem('cursordrop.deviceToken')).toBeNull();
    const authLost = states.find((entry) => entry.reason === 'authLost');
    expect(authLost?.payload).toMatchObject({ text: 'keep me', after: 'send' });
  });

  it('deduplicates older history pages and enforces delete rules', async () => {
    const { client } = await bootAuthorized(
      [{ id: 'm2', clientId: 'c2', text: 'two', status: 'delivered', createdAt: 2 }],
      true,
    );
    await flush();
    fetchMock.enqueue(200, {
      messages: [
        { id: 'm2', clientId: 'c2', text: 'two', status: 'delivered', createdAt: 2 },
        { id: 'm0', clientId: 'c0', text: 'zero', status: 'delivered', createdAt: 1 },
      ],
      hasMore: false,
    });
    await client.loadMore();
    expect(fetchMock.calls[fetchMock.calls.length - 1].path).toBe(
      '/api/messages?limit=30&before=m2',
    );
    expect(client.getState().messages.map((m) => m.id)).toEqual(['m2', 'm0']);
    expect(client.getState().hasMore).toBe(false);

    expect(await client.deleteMessage('local:c0')).toEqual({
      ok: false,
      reason: 'invalid_request',
      code: 'invalid_request',
    });
    expect(await client.deleteMessage('missing')).toEqual({ ok: false, reason: 'not_found' });
    fetchMock.enqueue(200, { ok: true });
    expect(await client.deleteMessage('m0')).toEqual({ ok: true });
    expect(client.getState().messages.map((m) => m.id)).toEqual(['m2']);
    const deleteCall = fetchMock.calls[fetchMock.calls.length - 1];
    expect(deleteCall.path).toBe('/api/messages/m0');
    expect(deleteCall.init.method).toBe('DELETE');
  });
});

describe('client quick actions', () => {
  const sample: { profiles: QuickActionProfile[] } = {
    profiles: [
      {
        id: 'p-one',
        name: '默认',
        active: true,
        actions: [{ id: 'a-1', kind: 'key', key: 'enter', modifiers: [] }],
      },
    ],
  };

  it('loads profile state from the server and rejects malformed responses', async () => {
    const { client } = await bootAuthorized();
    fetchMock.enqueue(200, sample);
    const loaded = await client.loadQuickActions();
    expect(loaded).toEqual({ ok: true, profiles: sample.profiles });
    const getCall = fetchMock.calls[fetchMock.calls.length - 1];
    expect(getCall.path).toBe('/api/quick-actions');
    expect(getCall.init.method).toBe('GET');
    expect(authOf(getCall)).toBe('Bearer dt_existing');

    fetchMock.enqueue(200, { profiles: [{ id: 'bad' }] });
    expect(await client.loadQuickActions()).toEqual({ ok: false, reason: 'http' });
    fetchMock.enqueueNetworkError();
    expect(await client.loadQuickActions()).toEqual({ ok: false, reason: 'network' });
    fetchMock.enqueue(500, { error: { code: 'internal' } });
    expect(await client.loadQuickActions()).toEqual({ ok: false, reason: 'server' });
    fetchMock.enqueue(400, { error: { code: 'invalid_request' } });
    expect(await client.loadQuickActions()).toEqual({ ok: false, reason: 'http' });
  });

  it('saves profiles with PUT and surfaces validation or auth failures', async () => {
    const { client } = await bootAuthorized();
    fetchMock.enqueue(200, sample);
    const saved = await client.saveQuickActions(sample.profiles);
    expect(saved).toEqual({ ok: true, profiles: sample.profiles });
    const putCall = fetchMock.calls[fetchMock.calls.length - 1];
    expect(putCall.path).toBe('/api/quick-actions');
    expect(putCall.init.method).toBe('PUT');
    expect(bodyOf(putCall)).toEqual(sample);
    expect(authOf(putCall)).toBe('Bearer dt_existing');

    fetchMock.enqueue(400, { error: { code: 'invalid_request' } });
    expect(await client.saveQuickActions(sample.profiles)).toEqual({
      ok: false,
      reason: 'invalid_request',
    });
    fetchMock.enqueueNetworkError();
    expect(await client.saveQuickActions(sample.profiles)).toEqual({
      ok: false,
      reason: 'network',
    });
    fetchMock.enqueue(200, { profiles: [{ id: 'bad' }] });
    expect(await client.saveQuickActions(sample.profiles)).toEqual({
      ok: false,
      reason: 'http',
    });
    fetchMock.enqueue(500, { error: { code: 'internal' } });
    expect(await client.saveQuickActions(sample.profiles)).toEqual({
      ok: false,
      reason: 'server',
    });
    fetchMock.enqueue(401, { error: { code: 'unauthorized' } });
    expect(await client.saveQuickActions(sample.profiles)).toEqual({
      ok: false,
      reason: 'unauthorized',
    });
    expect(client.getState().phase).toBe('gate');
    expect(storage.getItem('cursordrop.deviceToken')).toBeNull();
  });
});

describe('client latency test', () => {
  it('warms up the HTTP connection and returns fifty measured data round trips', async () => {
    const { client } = await bootAuthorized();
    const before = fetchMock.calls.length;
    for (let i = 0; i < 51; i++) {
      fetchMock.enqueue(200, { ok: true, serverTimeMs: 1700000000000 + i });
    }
    const progress: number[] = [];
    const result = await client.testHttpLatency((completed) => progress.push(completed));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.samples).toHaveLength(50);
    expect(progress).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
    for (const sample of result.samples) {
      expect(Number.isFinite(sample)).toBe(true);
      expect(sample).toBeGreaterThanOrEqual(0);
    }
    const calls = fetchMock.calls.slice(before);
    expect(calls).toHaveLength(51);
    expect(calls.every((call) => call.path === '/api/ping')).toBe(true);
    expect(calls.every((call) => authOf(call) === 'Bearer dt_existing')).toBe(true);
  });

  it('reports HTTP latency failures honestly and clears auth on 401', async () => {
    const { client } = await bootAuthorized();
    fetchMock.enqueueNetworkError();
    expect(await client.testHttpLatency()).toEqual({ ok: false, reason: 'network' });

    fetchMock.enqueue(401, { error: { code: 'unauthorized' } });
    expect(await client.testHttpLatency()).toEqual({ ok: false, reason: 'unauthorized' });
    expect(client.getState().phase).toBe('gate');
    expect(storage.getItem('cursordrop.deviceToken')).toBeNull();
  });
});

describe('send target events stream', () => {
  it('uses the Authorization header and keeps the token out of the URL', async () => {
    storage.setItem('cursordrop.deviceToken', 'dt_existing');
    enqueueSessionAuthorized();
    enqueueHistory([]);
    const { client } = startClient();
    client.start();
    await flush();

    expect(fetchMock.eventCalls).toHaveLength(1);
    expect(fetchMock.eventCalls[0].path).toMatch(/^\/api\/events\?lang=(zh|en)$/);
    expect(fetchMock.eventCalls[0].path).not.toContain('dt_existing');
    expect(authOf(fetchMock.eventCalls[0])).toBe('Bearer dt_existing');
  });

  it('parses target snapshots from the SSE stream', async () => {
    storage.setItem('cursordrop.deviceToken', 'dt_existing');
    enqueueSessionAuthorized();
    enqueueHistory([]);
    fetchMock.enqueueEventStream([
      'event: target\ndata: {"state":"target","line":{"app":"Herdr","context":"resume › 1","anchor":"pi · Working"},"details":[{"label":"窗口","value":"Herdr"}]}\n\n',
    ]);
    const { client } = startClient();
    client.start();
    await flush(50);

    const target = client.getState().target;
    expect(target?.state).toBe('target');
    expect(target?.line.app).toBe('Herdr');
    expect(target?.line.context).toBe('resume › 1');
    expect(target?.line.anchor).toBe('pi · Working');
    expect(target?.details).toEqual([{ label: '窗口', value: 'Herdr' }]);
  });

  it('routes a 401 on /api/events through the auth-lost gate', async () => {
    storage.setItem('cursordrop.deviceToken', 'dt_existing');
    enqueueSessionAuthorized();
    enqueueHistory([]);
    fetchMock.enqueueEvent(401, { error: { code: 'unauthorized' } });
    const { client } = startClient();
    client.start();
    await flush(50);

    expect(storage.getItem('cursordrop.deviceToken')).toBeNull();
    expect(client.getState().phase).toBe('gate');
    expect(client.getState().gateReason).toBe('reapproval');
  });

  it('aborts the stream and clears the target while hidden, then reconnects', async () => {
    storage.setItem('cursordrop.deviceToken', 'dt_existing');
    enqueueSessionAuthorized();
    enqueueHistory([]);
    const { client } = startClient();
    client.start();
    await flush();
    const firstSignal = fetchMock.eventCalls[0].init.signal as AbortSignal;
    expect(firstSignal.aborted).toBe(false);

    (document as unknown as { hidden: boolean }).hidden = true;
    documentEvents.dispatch('visibilitychange');
    expect(firstSignal.aborted).toBe(true);
    expect(client.getState().target).toBeNull();

    (document as unknown as { hidden: boolean }).hidden = false;
    documentEvents.dispatch('visibilitychange');
    await flush();
    expect(fetchMock.eventCalls).toHaveLength(2);
  });
});

describe('client window events stream', () => {
  const windowRow = {
    id: '1042',
    appId: 'com.google.Chrome',
    app: 'Google Chrome',
    title: 'Demo',
    displayId: '2',
    display: 'DELL U2720Q',
    spaceId: '3',
    space: '桌面 1',
    current: true,
    pinned: true,
    zoomed: false,
  };
  const windowsEvent = (status: 'ok' | 'locked') =>
    `event: windows\ndata: ${JSON.stringify({ status, windows: [windowRow] })}\n\n`;

  it('parses locked snapshots and preserves cards and pins while hidden', async () => {
    storage.setItem('cursordrop.deviceToken', 'dt_existing');
    enqueueSessionAuthorized();
    enqueueHistory([]);
    const { client } = startClient();
    client.start();
    await flush();

    fetchMock.enqueueWindowEventStream([windowsEvent('ok')]);
    client.setWindowsActive(true);
    await flush(50);
    expect(client.getState().windows.status).toBe('ok');
    expect(client.getState().windows.windows).toHaveLength(1);
    expect(client.getState().windows.windows[0].pinned).toBe(true);

    (document as unknown as { hidden: boolean }).hidden = true;
    documentEvents.dispatch('visibilitychange');
    expect(client.getState().windows.status).toBe('ok');
    expect(client.getState().windows.windows).toHaveLength(1);

    fetchMock.enqueueWindowEventStream([windowsEvent('locked')]);
    (document as unknown as { hidden: boolean }).hidden = false;
    documentEvents.dispatch('visibilitychange');
    await flush(50);
    expect(fetchMock.windowCalls).toHaveLength(2);
    expect(client.getState().windows.status).toBe('locked');
    expect(client.getState().windows.windows).toHaveLength(1);
    expect(client.getState().windows.windows[0].pinned).toBe(true);
  });
});

describe('client window actions', () => {
  it('pins an individual window by id and returns honest failures', async () => {
    const { client } = await bootAuthorized();
    fetchMock.enqueue(200, { ok: true });
    expect(await client.setWindowPinned('1042', true)).toEqual({ ok: true });
    const success = fetchMock.calls[fetchMock.calls.length - 1];
    expect(success.path).toBe('/api/windows/pin');
    expect(success.init.method).toBe('POST');
    expect(bodyOf(success)).toEqual({ id: '1042', pinned: true });
    expect(authOf(success)).toBe('Bearer dt_existing');

    fetchMock.enqueue(200, { ok: false, code: 'window_not_found', error: 'Gone' });
    expect(await client.setWindowPinned('missing', true)).toEqual({
      ok: false,
      reason: 'window_not_found',
      code: 'window_not_found',
      detail: null,
    });

    expect(await client.setWindowPinned('', true)).toEqual({
      ok: false,
      reason: 'invalid_request',
      code: 'invalid_request',
    });
  });
});

describe('client agents stream and focus', () => {
  it('parses agents snapshots from the SSE stream', async () => {
    storage.setItem('cursordrop.deviceToken', 'dt_existing');
    enqueueSessionAuthorized();
    enqueueHistory([]);
    fetchMock.enqueueEventStream([
      'event: agents\ndata: {"providers":[{"id":"herdr","name":"Herdr"}],"agents":[{"provider":"herdr","id":"t27","space":"cursor-drop","tab":"1","title":"Agents","app":"pi","machine":"","status":"working","since":1700000000000,"focused":true}]}\n\n',
    ]);
    const { client } = startClient();
    client.start();
    await flush(50);

    const agents = client.getState().agents;
    expect(agents.providers).toEqual([{ id: 'herdr', name: 'Herdr', active: true }]);
    expect(agents.agents).toHaveLength(1);
    expect(agents.agents[0]).toMatchObject({
      provider: 'herdr',
      id: 't27',
      space: 'cursor-drop',
      status: 'working',
      focused: true,
    });
  });

  it('clears agents when the page becomes hidden and reconnects', async () => {
    storage.setItem('cursordrop.deviceToken', 'dt_existing');
    enqueueSessionAuthorized();
    enqueueHistory([]);
    fetchMock.enqueueEventStream([
      'event: agents\ndata: {"providers":[{"id":"herdr","name":"Herdr"}],"agents":[{"provider":"herdr","id":"t27","status":"blocked","focused":false}]}\n\n',
    ]);
    const { client } = startClient();
    client.start();
    await flush(50);
    expect(client.getState().agents.agents).toHaveLength(1);

    (document as unknown as { hidden: boolean }).hidden = true;
    documentEvents.dispatch('visibilitychange');
    expect(client.getState().agents.providers).toEqual([]);
    expect(client.getState().agents.agents).toEqual([]);
  });

  it('clears agents when reconnecting the target stream', async () => {
    storage.setItem('cursordrop.deviceToken', 'dt_existing');
    enqueueSessionAuthorized();
    enqueueHistory([]);
    fetchMock.enqueueEventStream([
      'event: agents\ndata: {"providers":[{"id":"herdr","name":"Herdr"}],"agents":[{"provider":"herdr","id":"t27","status":"blocked","focused":false}]}\n\n',
    ]);
    const { client } = startClient();
    client.start();
    await flush(50);
    expect(client.getState().agents.agents).toHaveLength(1);

    client.reconnectTarget();
    expect(client.getState().agents.providers).toEqual([]);
    expect(client.getState().agents.agents).toEqual([]);
    await flush(20);
    expect(fetchMock.eventCalls).toHaveLength(2);
  });

  it('posts agent focus requests and returns honest failures', async () => {
    const { client } = await bootAuthorized();
    fetchMock.enqueue(200, { ok: true });
    expect(await client.focusAgent('herdr', 't27')).toEqual({ ok: true });
    const success = fetchMock.calls[fetchMock.calls.length - 1];
    expect(success.path).toBe('/api/agents/action');
    expect(success.init.method).toBe('POST');
    expect(bodyOf(success)).toEqual({ provider: 'herdr', id: 't27', action: 'focus' });
    expect(authOf(success)).toBe('Bearer dt_existing');

    fetchMock.enqueue(200, { ok: true });
    expect(await client.toggleAgentZoom('herdr', 't27')).toEqual({ ok: true });
    const zoomCall = fetchMock.calls[fetchMock.calls.length - 1];
    expect(zoomCall.path).toBe('/api/agents/action');
    expect(bodyOf(zoomCall)).toEqual({ provider: 'herdr', id: 't27', action: 'toggle_zoom' });

    fetchMock.enqueue(200, { ok: false, code: 'cannot_zoom', error: 'No' });
    expect(await client.toggleAgentZoom('herdr', 't27')).toEqual({
      ok: false,
      reason: 'cannot_zoom',
      code: 'cannot_zoom',
      detail: null,
    });

    fetchMock.enqueue(200, {
      ok: false,
      code: 'zoom_failed',
      error: 'Failed',
      errorDetail: 'pane boom',
    });
    expect(await client.toggleAgentZoom('herdr', 't27')).toEqual({
      ok: false,
      reason: 'zoom_failed',
      code: 'zoom_failed',
      detail: 'pane boom',
    });

    fetchMock.enqueue(200, {
      ok: false,
      code: 'focus_failed',
      error: 'Failed to focus the agent',
      errorDetail: 'Herdr rejected it',
    });
    expect(await client.focusAgent('herdr', 't27')).toEqual({
      ok: false,
      reason: 'focus_failed',
      code: 'focus_failed',
      detail: 'Herdr rejected it',
    });

    fetchMock.enqueue(200, { ok: false, code: 'agent_not_found', error: 'Gone' });
    expect(await client.focusAgent('herdr', 'gone')).toEqual({
      ok: false,
      reason: 'agent_not_found',
      code: 'agent_not_found',
      detail: null,
    });

    fetchMock.enqueue(400, { error: { code: 'invalid_request' } });
    expect(await client.focusAgent('HERDR', 't27')).toEqual({
      ok: false,
      reason: 'invalid_request',
      code: 'invalid_request',
    });

    fetchMock.enqueueNetworkError();
    expect(await client.focusAgent('herdr', 't27')).toEqual({
      ok: false,
      reason: 'network',
      code: 'network',
    });

    fetchMock.enqueue(500, { error: { code: 'internal' } });
    expect(await client.focusAgent('herdr', 't27')).toEqual({
      ok: false,
      reason: 'server',
      code: 'server',
    });
  });

  it('sends invalid focus requests only after local validation and handles 401', async () => {
    const { client } = await bootAuthorized();
    const before = fetchMock.calls.length;
    expect(await client.focusAgent('herdr', '')).toEqual({
      ok: false,
      reason: 'invalid_request',
      code: 'invalid_request',
    });
    expect(fetchMock.calls.length).toBe(before);

    fetchMock.enqueue(401, { error: { code: 'unauthorized' } });
    expect(await client.focusAgent('herdr', 't27')).toEqual({
      ok: false,
      reason: 'unauthorized',
      code: 'unauthorized',
    });
    expect(client.getState().phase).toBe('gate');
    expect(storage.getItem('cursordrop.deviceToken')).toBeNull();
  });
});
