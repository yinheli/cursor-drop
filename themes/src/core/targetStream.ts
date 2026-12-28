export type TargetState = 'target' | 'none' | 'unknown';

export interface TargetLine {
  app: string;
  context: string;
  anchor: string;
}

export interface TargetDetail {
  label: string;
  value: string;
}

export interface TargetSnapshot {
  state: TargetState;
  line: TargetLine;
  details: TargetDetail[];
}

const MAX_DETAILS = 8;

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function normalizeTargetSnapshot(value: unknown): TargetSnapshot | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const state = record.state;
  if (state !== 'target' && state !== 'none' && state !== 'unknown') return null;
  const line =
    record.line && typeof record.line === 'object'
      ? (record.line as Record<string, unknown>)
      : {};
  const details: TargetDetail[] = [];
  if (Array.isArray(record.details)) {
    for (const item of record.details) {
      if (!item || typeof item !== 'object') continue;
      if (details.length >= MAX_DETAILS) break;
      const row = item as Record<string, unknown>;
      const label = asText(row.label);
      const text = asText(row.value);
      if (!label || !text) continue;
      details.push({ label, value: text });
    }
  }
  return {
    state,
    line: {
      app: asText(line.app),
      context: asText(line.context),
      anchor: asText(line.anchor),
    },
    details: state === 'target' ? details : [],
  };
}

export interface SseParser {
  push(chunk: string): void;
  reset(): void;
}

const MAX_SSE_BUFFER = 256 * 1024;

export function createSseParser(onEvent: (event: string, data: string) => void): SseParser {
  let buffer = '';
  let event = '';
  let data = '';

  function dispatch(): void {
    if (data) {
      onEvent(event || 'message', data);
    }
    event = '';
    data = '';
  }

  function consumeLine(line: string): void {
    if (line === '') {
      dispatch();
      return;
    }
    if (line.startsWith(':')) return;
    const index = line.indexOf(':');
    const field = index === -1 ? line : line.slice(0, index);
    let value = index === -1 ? '' : line.slice(index + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') {
      event = value;
    } else if (field === 'data') {
      data = data ? data + '\n' + value : value;
    }
  }

  return {
    push(chunk: string): void {
      buffer += chunk;
      if (buffer.length > MAX_SSE_BUFFER) {
        buffer = '';
        event = '';
        data = '';
        return;
      }
      let newline = buffer.indexOf('\n');
      while (newline !== -1) {
        let line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        if (line.endsWith('\r')) line = line.slice(0, -1);
        consumeLine(line);
        newline = buffer.indexOf('\n');
      }
    },
    reset(): void {
      buffer = '';
      event = '';
      data = '';
    },
  };
}
