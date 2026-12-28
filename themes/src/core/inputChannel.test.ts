/// <reference types="bun" />
import { afterAll, beforeEach, describe, expect, it } from 'bun:test';

import type { InputChannelState } from './clientTypes';
import { openInputChannel } from './inputChannel';

class FakeSocket {
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: FakeSocket[] = [];

  url: string;
  readyState = 0;
  sent: string[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeSocket.instances.push(this);
  }

  send(data: string): void {
    if (this.readyState !== FakeSocket.OPEN) throw new Error('socket not open');
    this.sent.push(data);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.readyState = FakeSocket.CLOSED;
    const onclose = this.onclose;
    this.onclose = null;
    onclose?.();
  }

  open(): void {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }

  message(payload: unknown): void {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  serverClose(): void {
    this.closed = true;
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.();
  }

  lastJson(): Record<string, unknown> {
    return JSON.parse(this.sent[this.sent.length - 1]) as Record<string, unknown>;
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

  reset(): void {
    this.timers = [];
  }

  runNext(): number | null {
    const next = this.timers.shift();
    if (!next) return null;
    next.fn();
    return next.delay;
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

  count(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }

  reset(): void {
    this.listeners.clear();
  }
}

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalWebSocket = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket');

const clock = new FakeClock();
const windowEvents = new FakeEvents();
const documentEvents = new FakeEvents();
const fakeWindow = {
  location: { host: '192.168.1.5:8787' },
  WebSocket: FakeSocket,
  setTimeout: clock.setTimeout,
  clearTimeout: clock.clearTimeout,
  addEventListener: windowEvents.addEventListener,
  removeEventListener: windowEvents.removeEventListener,
  console,
};
const fakeDocument = {
  hidden: false,
  addEventListener: documentEvents.addEventListener,
  removeEventListener: documentEvents.removeEventListener,
};

let token = 'dt_test';
let authorized = true;
let unauthorizedCalls = 0;

function makeChannel() {
  return openInputChannel({
    getToken: () => token,
    isAuthorized: () => authorized,
    onUnauthorized: () => {
      unauthorizedCalls++;
    },
  });
}

function readySocket(channel: ReturnType<typeof makeChannel>): FakeSocket {
  channel.start();
  const socket = FakeSocket.instances[FakeSocket.instances.length - 1];
  socket.open();
  socket.message({ type: 'ready' });
  return socket;
}

beforeEach(() => {
  FakeSocket.instances = [];
  token = 'dt_test';
  authorized = true;
  unauthorizedCalls = 0;
  fakeDocument.hidden = false;
  clock.reset();
  windowEvents.reset();
  documentEvents.reset();
  Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true });
  Object.defineProperty(globalThis, 'document', { value: fakeDocument, configurable: true });
  Object.defineProperty(globalThis, 'WebSocket', { value: FakeSocket, configurable: true });
});

afterAll(() => {
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else delete (globalThis as unknown as { window?: unknown }).window;
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
  else delete (globalThis as unknown as { document?: unknown }).document;
  if (originalWebSocket) Object.defineProperty(globalThis, 'WebSocket', originalWebSocket);
  else delete (globalThis as unknown as { WebSocket?: unknown }).WebSocket;
});

describe('input channel connection', () => {
  it('connects over wss, authenticates first, and sends frames only when ready', () => {
    const channel = makeChannel();
    const states: InputChannelState[] = [];
    channel.subscribe((state) => states.push(state));
    channel.start();

    expect(FakeSocket.instances).toHaveLength(1);
    const socket = FakeSocket.instances[0];
    expect(socket.url).toBe('wss://192.168.1.5:8787/api/input');
    expect(channel.sendDrag('begin')).toBe(false);
    expect(channel.sendGesture('up')).toBe(false);
    expect(socket.sent).toEqual([]);

    socket.open();
    expect(socket.sent).toEqual([JSON.stringify({ type: 'auth', token: 'dt_test' })]);

    socket.message({ type: 'ready' });
    expect(channel.getState()).toEqual({ status: 'ready', errorCode: null, errorDetail: null });
    expect(states.at(-1)?.status).toBe('ready');

    channel.sendMove(2, 3);
    expect(socket.lastJson()).toEqual({
      type: 'move',
      dx: 2,
      dy: 3,
      t: expect.any(Number),
    });
    channel.sendMove(-0.375, 0.625);
    expect(socket.lastJson()).toEqual({
      type: 'move',
      dx: -0.375,
      dy: 0.625,
      t: expect.any(Number),
    });
    channel.sendMove(0, 0);
    expect(socket.lastJson()).toEqual({
      type: 'move',
      dx: 0,
      dy: 0,
      t: expect.any(Number),
    });
    channel.sendScroll(-2);
    expect(socket.lastJson()).toEqual({ type: 'scroll', steps: -2 });
    channel.sendScrollPixels2D(6, -7, 'drag_end', 8, 9);
    expect(socket.lastJson()).toEqual({
      type: 'scroll',
      pixels: -7,
      pixelsX: 6,
      phase: 'drag_end',
      momentum: 9,
      momentumX: 8,
      t: expect.any(Number),
    });
    expect(channel.sendScrollPixels(-0.375, 'drag_change')).toBe(true);
    expect(socket.lastJson()).toEqual({
      type: 'scroll',
      pixels: -0.375,
      phase: 'drag_change',
      t: expect.any(Number),
    });
    expect(channel.sendScrollPixels(0, 'drag_change')).toBe(true);
    expect(socket.lastJson()).toEqual({
      type: 'scroll',
      pixels: 0,
      phase: 'drag_change',
      t: expect.any(Number),
    });
    expect(channel.sendScrollPixels2D(1.25, -0.5, 'drag_change')).toBe(true);
    expect(socket.lastJson()).toEqual({
      type: 'scroll',
      pixels: -0.5,
      pixelsX: 1.25,
      phase: 'drag_change',
      t: expect.any(Number),
    });
    expect(channel.sendDrag('begin')).toBe(true);
    expect(socket.lastJson()).toEqual({ type: 'drag', phase: 'begin' });
    expect(channel.sendZoom(12, 'begin')).toBe(true);
    expect(socket.lastJson()).toEqual({ type: 'zoom', delta: 12, phase: 'begin' });
    expect(channel.sendGesture('left')).toBe(true);
    expect(socket.lastJson()).toEqual({ type: 'gesture', direction: 'left' });
    expect(channel.sendGesture('bogus' as 'up')).toBe(false);

    channel.close();
  });

  it('reports offline without connecting when not authorized', () => {
    authorized = false;
    const channel = makeChannel();
    channel.start();
    expect(FakeSocket.instances).toHaveLength(0);
    expect(channel.getState()).toEqual({
      status: 'offline',
      errorCode: 'unauthorized',
      errorDetail: null,
    });
    channel.close();
  });

  it('tracks server errors and clears them on ok', () => {
    const channel = makeChannel();
    const socket = readySocket(channel);
    socket.message({ type: 'error', code: 'mouse_failed', error: 'x', errorDetail: 'detail' });
    expect(channel.getState()).toEqual({
      status: 'ready',
      errorCode: 'mouse_failed',
      errorDetail: 'detail',
    });
    socket.message({ type: 'ok' });
    expect(channel.getState()).toEqual({ status: 'ready', errorCode: null, errorDetail: null });
    channel.close();
  });

  it('notifies auth loss once on an unauthorized error and stops reconnecting', () => {
    const channel = makeChannel();
    const socket = readySocket(channel);
    socket.message({ type: 'error', code: 'unauthorized', error: 'revoked', errorDetail: 'gone' });
    expect(channel.getState()).toEqual({
      status: 'offline',
      errorCode: 'unauthorized',
      errorDetail: 'gone',
    });
    expect(socket.closed).toBe(true);
    expect(unauthorizedCalls).toBe(1);
    socket.serverClose();
    expect(clock.delays).toEqual([]);
    channel.close();
  });
});

describe('input channel reconnect and cleanup', () => {
  it('reconnects with capped exponential backoff and resets after ready', () => {
    const channel = makeChannel();
    const socket = readySocket(channel);
    socket.serverClose();
    expect(channel.getState().status).toBe('connecting');
    expect(clock.delays).toEqual([250]);

    expect(clock.runNext()).toBe(250);
    expect(FakeSocket.instances).toHaveLength(2);
    const second = FakeSocket.instances[1];
    expect(second.sent).toEqual([]);
    second.serverClose();
    expect(clock.delays).toEqual([500]);

    expect(clock.runNext()).toBe(500);
    const third = FakeSocket.instances[2];
    third.open();
    third.message({ type: 'ready' });
    third.serverClose();
    expect(clock.delays).toEqual([250]);
    channel.close();
  });

  it('cleans up listeners, timers, and socket handlers on close', () => {
    const channel = makeChannel();
    const socket = readySocket(channel);
    expect(documentEvents.count('visibilitychange')).toBe(1);
    expect(windowEvents.count('online')).toBe(1);

    channel.close();
    expect(channel.getState()).toEqual({ status: 'closed', errorCode: null, errorDetail: null });
    expect(clock.delays).toEqual([]);
    expect(documentEvents.count('visibilitychange')).toBe(0);
    expect(windowEvents.count('online')).toBe(0);
    expect(socket.closed).toBe(true);
    expect(socket.onopen).toBeNull();
    expect(socket.onmessage).toBeNull();
    expect(socket.onerror).toBeNull();
    expect(socket.onclose).toBeNull();
    expect(FakeSocket.instances).toHaveLength(1);
    expect(clock.delays).toEqual([]);
  });

  it('cancels a pending reconnect timer on close', () => {
    const channel = makeChannel();
    const socket = readySocket(channel);
    socket.serverClose();
    expect(clock.delays).toEqual([250]);

    channel.close();
    expect(clock.delays).toEqual([]);
    expect(documentEvents.count('visibilitychange')).toBe(0);
    expect(windowEvents.count('online')).toBe(0);
    expect(FakeSocket.instances).toHaveLength(1);
  });
});
