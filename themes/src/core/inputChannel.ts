import { splitMoveMotion, splitScrollMotion, splitScrollSteps, zoomFramesForDelta } from './controlInput';
import type {
  InputChannel,
  InputChannelState,
  ScrollPixelPhase,
  SwipeDirection,
  ZoomPhase,
} from './clientTypes';

export interface InputChannelDeps {
  getToken(): string;
  isAuthorized(): boolean;
  onUnauthorized(): void;
}

export function openInputChannel(deps: InputChannelDeps): InputChannel {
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

  function authorized(): boolean {
    return deps.isAuthorized() && Boolean(deps.getToken());
  }

  function onVisibilityChange(): void {
    if (document.hidden || closed || fatal || !started) return;
    if (!authorized()) return;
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
    if (!socketReady() || !socket || socket.bufferedAmount > 64 * 1024) return false;
    try {
      socket.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  function sendMoveNow(dx: number, dy: number): void {
    const t = performance.now();
    if (dx === 0 && dy === 0) {
      sendJson({ type: 'move', dx: 0, dy: 0, t });
      return;
    }
    const chunks = splitMoveMotion(dx, dy);
    for (const chunk of chunks) {
      if (!sendJson({ type: 'move', dx: chunk.dx, dy: chunk.dy, t })) break;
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
      payload.t = performance.now();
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
        if (!isEnd && phase !== 'drag_change') return false;
        return sendScrollVectorFrame(0, 0, phase, momentumX, momentumY);
      }
      const chunks = splitScrollMotion(x, y);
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
    const chunks = splitScrollMotion(x, y);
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
      if (!isEnd && phase !== 'drag_change') return false;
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
    if (!authorized()) {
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
    const scheme = 'wss://';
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
        ws.send(JSON.stringify({ type: 'auth', token: deps.getToken() }));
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
          deps.onUnauthorized();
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
    ws.onerror = () => {};
    ws.onclose = () => {
      if (gen !== connectionGen || socket !== ws) return;
      socket = null;
      ready = false;
      if (closed || fatal || !started) return;
      if (!authorized()) {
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
    sendPing(id) {
      const value = Math.trunc(id);
      if (!Number.isFinite(value) || value < 0 || value > 1_000_000) return false;
      if (!socketReady()) return false;
      return sendJson({ type: 'ping', id: value });
    },
    sendMove(dx, dy) {
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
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
      const value = pixels;
      const momentumValue =
        typeof momentum === 'number' && Number.isFinite(momentum)
          ? Math.trunc(momentum)
          : undefined;
      if (value === 0) {
        if (phase === 'drag_end' || phase === 'momentum_end' || phase === 'drag_change') {
          return socketReady() ? sendScrollPixelsNow(0, phase, momentumValue) : false;
        }
        return false;
      }
      if (!socketReady()) return false;
      return sendScrollPixelsNow(value, phase, momentumValue);
    },
    sendScrollPixels2D(x, y, phase, momentumX, momentumY) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
      const valueX = x;
      const valueY = y;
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
        if (!isEnd && phase !== 'drag_change') return false;
        return socketReady()
          ? sendScrollVectorNow(0, 0, phase, momentumXValue, momentumYValue)
          : false;
      }
      if (!socketReady()) return false;
      return sendScrollVectorNow(valueX, valueY, phase, momentumXValue, momentumYValue);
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
    sendGesture(direction: SwipeDirection) {
      if (direction !== 'up' && direction !== 'down' && direction !== 'left' && direction !== 'right') {
        return false;
      }
      if (!socketReady()) return false;
      return sendJson({ type: 'gesture', direction });
    },
  };
}
