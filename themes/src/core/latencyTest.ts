export const LATENCY_SAMPLE_COUNT = 50;
export const LATENCY_TIMEOUT_MS = 5000;

export type LatencyFailureReason = 'unauthorized' | 'network' | 'timeout' | 'server';

export type LatencyProbeResult =
  | { ok: true; samples: number[] }
  | { ok: false; reason: LatencyFailureReason };

export interface LatencySummary {
  minMs: number;
  averageMs: number;
  maxMs: number;
  stdDevMs: number;
}

export function summarizeLatency(samples: number[]): LatencySummary | null {
  const valid = samples.filter(
    (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0,
  );
  if (!valid.length) return null;
  let min = valid[0];
  let max = valid[0];
  let sum = 0;
  for (const value of valid) {
    if (value < min) min = value;
    if (value > max) max = value;
    sum += value;
  }
  const average = sum / valid.length;
  let variance = 0;
  for (const value of valid) {
    const diff = value - average;
    variance += diff * diff;
  }
  return {
    minMs: min,
    averageMs: average,
    maxMs: max,
    stdDevMs: Math.sqrt(variance / valid.length),
  };
}

export function formatLatencyMs(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '—';
  if (value < 10) return (Math.round(value * 10) / 10).toFixed(1) + ' ms';
  return Math.round(value) + ' ms';
}

export interface WebSocketLike {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: (() => void) | null;
  onclose: (() => void) | null;
  send(data: string): void;
  close(): void;
}

export interface WebSocketLatencyOptions {
  url: string;
  token: string;
  samples?: number;
  timeoutMs?: number;
  now?: () => number;
  createSocket?: (url: string) => WebSocketLike;
  setTimeout?: (handler: () => void, ms: number) => number;
  clearTimeout?: (id: number) => void;
  onProgress?: (completed: number, total: number) => void;
}

type ProbeEvent =
  | { type: 'ready' }
  | { type: 'pong'; id: number }
  | { type: 'error'; code: string }
  | { type: 'closed' };

type WaitResult = ProbeEvent | 'timeout';

export function runWebSocketLatencyProbe(
  options: WebSocketLatencyOptions,
): Promise<LatencyProbeResult> {
  const samples = Math.max(1, Math.trunc(options.samples ?? LATENCY_SAMPLE_COUNT));
  const timeoutMs = options.timeoutMs ?? LATENCY_TIMEOUT_MS;
  const now =
    options.now ??
    (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const schedule =
    options.setTimeout ??
    ((handler: () => void, ms: number): number => {
      if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
        return window.setTimeout(handler, ms);
      }
      return Number(globalThis.setTimeout(handler, ms));
    });
  const cancel =
    options.clearTimeout ??
    ((id: number): void => {
      if (typeof window !== 'undefined' && typeof window.clearTimeout === 'function') {
        window.clearTimeout(id);
      } else {
        globalThis.clearTimeout(id);
      }
    });
  const createSocket =
    options.createSocket ??
    ((url: string): WebSocketLike => {
      const Ctor = typeof window !== 'undefined' ? window.WebSocket : WebSocket;
      return new Ctor(url) as unknown as WebSocketLike;
    });

  return new Promise<LatencyProbeResult>((resolve) => {
    let socket: WebSocketLike;
    try {
      socket = createSocket(options.url);
    } catch {
      resolve({ ok: false, reason: 'network' });
      return;
    }

    const events: ProbeEvent[] = [];
    let socketClosed = false;
    let wakeWaiter: (() => void) | null = null;
    let finished = false;

    function push(event: ProbeEvent): void {
      if (finished) return;
      events.push(event);
      if (wakeWaiter) {
        const wake = wakeWaiter;
        wakeWaiter = null;
        wake();
      }
    }

    function nextEvent(): Promise<WaitResult> {
      if (events.length) return Promise.resolve(events.shift()!);
      if (socketClosed) return Promise.resolve({ type: 'closed' });
      return new Promise<WaitResult>((resolve) => {
        let settled = false;
        const timer = schedule(() => {
          if (settled) return;
          settled = true;
          wakeWaiter = null;
          resolve('timeout');
        }, timeoutMs);
        wakeWaiter = () => {
          if (settled) return;
          settled = true;
          cancel(timer);
          resolve(events.shift() ?? { type: 'closed' });
        };
      });
    }

    function failFromEvent(event: WaitResult): LatencyFailureReason | null {
      if (event === 'timeout') return 'timeout';
      if (event.type === 'closed') return 'network';
      if (event.type === 'error') {
        return event.code === 'unauthorized' ? 'unauthorized' : 'server';
      }
      return null;
    }

    async function waitForReady(): Promise<LatencyFailureReason | null> {
      for (;;) {
        const event = await nextEvent();
        if (event !== 'timeout' && event.type === 'ready') return null;
        const failure = failFromEvent(event);
        if (failure) return failure;
      }
    }

    async function expectPong(id: number): Promise<LatencyFailureReason | null> {
      for (;;) {
        const event = await nextEvent();
        if (event !== 'timeout' && event.type === 'pong' && event.id === id) return null;
        const failure = failFromEvent(event);
        if (failure) return failure;
      }
    }

    async function sendAndWaitPong(id: number): Promise<LatencyFailureReason | null> {
      try {
        socket.send(JSON.stringify({ type: 'ping', id }));
      } catch {
        return 'network';
      }
      return expectPong(id);
    }

    function finish(result: LatencyProbeResult): void {
      if (finished) return;
      finished = true;
      socketClosed = true;
      wakeWaiter = null;
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      try {
        socket.close();
      } catch {}
      resolve(result);
    }

    socket.onopen = () => {
      try {
        socket.send(JSON.stringify({ type: 'auth', token: options.token }));
      } catch {
        push({ type: 'closed' });
      }
    };
    socket.onmessage = (event) => {
      let data: unknown;
      try {
        data = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (!data || typeof data !== 'object') return;
      const message = data as Record<string, unknown>;
      if (message.type === 'ready') {
        push({ type: 'ready' });
      } else if (message.type === 'pong' && typeof message.id === 'number') {
        push({ type: 'pong', id: message.id });
      } else if (message.type === 'error') {
        push({
          type: 'error',
          code: typeof message.code === 'string' ? message.code : 'internal',
        });
      }
    };
    socket.onerror = () => {
      push({ type: 'closed' });
    };
    socket.onclose = () => {
      socketClosed = true;
      push({ type: 'closed' });
    };

    void (async () => {
      const readyFailure = await waitForReady();
      if (readyFailure) {
        finish({ ok: false, reason: readyFailure });
        return;
      }
      // Warm-up frame: establish the in-band path and discard its timing.
      const warmupFailure = await sendAndWaitPong(1);
      if (warmupFailure) {
        finish({ ok: false, reason: warmupFailure });
        return;
      }
      const measured: number[] = [];
      for (let index = 0; index < samples; index++) {
        const id = index + 2;
        const started = now();
        const failure = await sendAndWaitPong(id);
        if (failure) {
          finish({ ok: false, reason: failure });
          return;
        }
        const elapsed = now() - started;
        measured.push(Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0);
        options.onProgress?.(index + 1, samples);
      }
      finish({ ok: true, samples: measured });
    })();
  });
}
