/// <reference types="bun" />
import { describe, expect, it } from 'bun:test';

import {
  LATENCY_QUALITY_LIMITS,
  classifyLatencyQuality,
  formatLatencyMs,
  runWebSocketLatencyProbe,
  summarizeLatency,
  type WebSocketLike,
} from './latencyTest';

function round(value: number, digits = 6): number {
  const factor = Math.pow(10, digits);
  return Math.round(value * factor) / factor;
}

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

describe('latency summary', () => {
  it('computes best, average, median, P95, worst and population standard deviation', () => {
    const summary = summarizeLatency([10, 20, 30, 40]);
    expect(summary).not.toBeNull();
    expect(round(summary!.minMs)).toBe(10);
    expect(round(summary!.averageMs)).toBe(25);
    expect(round(summary!.medianMs)).toBe(25);
    expect(round(summary!.p95Ms)).toBe(40);
    expect(round(summary!.maxMs)).toBe(40);
    expect(round(summary!.stdDevMs)).toBeCloseTo(Math.sqrt(125), 5);
  });

  it('takes the rounded median for even counts and nearest-rank P95 for fifty samples', () => {
    const summary = summarizeLatency(Array.from({ length: 50 }, (_, index) => index + 1));
    expect(summary).not.toBeNull();
    expect(summary!.medianMs).toBe(25.5);
    expect(summary!.p95Ms).toBe(48);

    const odd = summarizeLatency([5, 1, 3]);
    expect(odd!.medianMs).toBe(3);
    expect(odd!.p95Ms).toBe(5);
  });

  it('ignores invalid samples and returns null when nothing is valid', () => {
    expect(summarizeLatency([])).toBeNull();
    expect(summarizeLatency([Number.NaN, -1, Number.POSITIVE_INFINITY])).toBeNull();
    const summary = summarizeLatency([4, Number.NaN, -3, 6]);
    expect(summary).not.toBeNull();
    expect(round(summary!.averageMs)).toBe(5);
  });

  it('formats sub-10ms values with one decimal and larger values as integers', () => {
    expect(formatLatencyMs(0.44)).toBe('0.4 ms');
    expect(formatLatencyMs(3.45)).toBe('3.5 ms');
    expect(formatLatencyMs(24.4)).toBe('24 ms');
    expect(formatLatencyMs(Number.NaN)).toBe('—');
  });
});


describe('control latency quality', () => {
  const repeated = (value: number, count = 20): number[] => Array.from({ length: count }, () => value);

  it('rates control feel from average delay plus jitter', () => {
    expect(classifyLatencyQuality(repeated(LATENCY_QUALITY_LIMITS.smoothMs))).toBe('smooth');
    expect(classifyLatencyQuality(repeated(LATENCY_QUALITY_LIMITS.smoothMs + 0.1))).toBe('good');
    expect(classifyLatencyQuality(repeated(LATENCY_QUALITY_LIMITS.goodMs))).toBe('good');
    expect(classifyLatencyQuality(repeated(LATENCY_QUALITY_LIMITS.goodMs + 0.1))).toBe('laggy');
    expect(classifyLatencyQuality(repeated(LATENCY_QUALITY_LIMITS.laggyMs))).toBe('laggy');
    expect(classifyLatencyQuality(repeated(LATENCY_QUALITY_LIMITS.laggyMs + 0.1))).toBe('poor');
  });

  it('penalizes unstable control samples even when the average looks fine', () => {
    // Average 30 ms, standard deviation 30 ms: effective 60 ms.
    expect(classifyLatencyQuality([0, 60, 0, 60])).toBe('good');
    // Average 90 ms, standard deviation 80 ms: effective 170 ms.
    expect(classifyLatencyQuality([10, 170, 10, 170])).toBe('laggy');
  });

  it('returns null when no valid control samples exist', () => {
    expect(classifyLatencyQuality([])).toBeNull();
    expect(classifyLatencyQuality([Number.NaN, -1, Number.POSITIVE_INFINITY])).toBeNull();
  });
});

class FakeSocket implements WebSocketLike {
  url: string;
  sent: string[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.closed = true;
  }

  open(): void {
    this.onopen?.();
  }

  emit(payload: unknown): void {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

function fakeClock() {
  let now = 100;
  let nextId = 1;
  const timers = new Map<number, () => void>();
  return {
    now: () => now,
    setNow: (value: number) => {
      now = value;
    },
    setTimeout: (handler: () => void) => {
      const id = nextId++;
      timers.set(id, handler);
      return id;
    },
    clearTimeout: (id: number) => {
      timers.delete(id);
    },
    fireAll: () => {
      const handlers = [...timers.values()];
      timers.clear();
      handlers.forEach((handler) => handler());
    },
  };
}

describe('WebSocket latency probe', () => {
  it('waits for ready, discards the warm-up frame, and measures only ping/pong data frames', async () => {
    const socket = new FakeSocket('wss://example.test/api/input');
    const clock = fakeClock();
    const probe = runWebSocketLatencyProbe({
      url: socket.url,
      token: 'dt_test',
      samples: 3,
      now: clock.now,
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
      createSocket: () => socket,
    });

    socket.open();
    expect(JSON.parse(socket.sent[0])).toEqual({ type: 'auth', token: 'dt_test' });
    clock.setNow(200);
    socket.emit({ type: 'ready' });

    await flush();
    expect(JSON.parse(socket.sent[1])).toEqual({ type: 'ping', id: 1 });
    clock.setNow(999);
    socket.emit({ type: 'pong', id: 1 });

    for (let index = 0; index < 3; index++) {
      await flush();
      const ping = JSON.parse(socket.sent[2 + index]) as { type: string; id: number };
      expect(ping).toEqual({ type: 'ping', id: index + 2 });
      clock.setNow(clock.now() + (index + 1) * 5);
      socket.emit({ type: 'pong', id: index + 2 });
    }

    const result = await probe;
    expect(result).toEqual({ ok: true, samples: [5, 10, 15] });
    expect(socket.closed).toBe(true);
  });

  it('reports unauthorized and server error frames honestly', async () => {
    const socket = new FakeSocket('wss://example.test/api/input');
    const clock = fakeClock();
    const unauthorizedProbe = runWebSocketLatencyProbe({
      url: socket.url,
      token: 'bad',
      samples: 3,
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
      createSocket: () => socket,
    });
    socket.open();
    socket.emit({ type: 'error', code: 'unauthorized' });
    expect(await unauthorizedProbe).toEqual({ ok: false, reason: 'unauthorized' });

    const socket2 = new FakeSocket('wss://example.test/api/input');
    const serverProbe = runWebSocketLatencyProbe({
      url: socket2.url,
      token: 'dt_test',
      samples: 1,
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
      createSocket: () => socket2,
    });
    socket2.open();
    socket2.emit({ type: 'ready' });
    await flush();
    socket2.emit({ type: 'error', code: 'too_many_connections' });
    expect(await serverProbe).toEqual({ ok: false, reason: 'server' });
  });
});
