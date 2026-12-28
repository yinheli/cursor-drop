/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';

import { createSseParser, normalizeTargetSnapshot } from './targetStream';

describe('target SSE parser', () => {
  test('parses chunked events, comments and CRLF', () => {
    const events: Array<[string, string]> = [];
    const parser = createSseParser((event, data) => events.push([event, data]));
    parser.push(': ping\r\n\r\nevent: tar');
    parser.push('get\r\ndata: {"state":"none"}\r\n\r\n');
    parser.push('event: target\ndata: line1\ndata: line2\n\n');
    expect(events).toEqual([
      ['target', '{"state":"none"}'],
      ['target', 'line1\nline2'],
    ]);
  });

  test('accepts large event frames within the buffer limit', () => {
    const events: string[] = [];
    const parser = createSseParser((_event, data) => events.push(data));
    const large = 'x'.repeat(100 * 1024);
    parser.push('event: agents\ndata: ' + large + '\n\n');
    expect(events).toEqual([large]);
    parser.push('event: agents\ndata: ' + 'y'.repeat(300 * 1024) + '\n\n');
    expect(events).toHaveLength(1);
  });

  test('ignores incomplete or partial data and resets', () => {
    const events: string[] = [];
    const parser = createSseParser((_event, data) => events.push(data));
    parser.push('event: target\ndata: {"state":"target"');
    expect(events).toEqual([]);
    parser.push('}');
    expect(events).toEqual([]);
    parser.push('\n\n');
    expect(events).toEqual(['{"state":"target"}']);
    parser.reset();
    parser.push('event: target\ndata: {"state":"none"}\n\n');
    expect(events).toEqual(['{"state":"target"}', '{"state":"none"}']);
  });
});

describe('target snapshot normalization', () => {
  test('accepts the wire shape and drops invalid rows', () => {
    const snapshot = normalizeTargetSnapshot({
      state: 'target',
      line: { app: 'Herdr', context: 'resume › 1', anchor: 'omp' },
      details: [
        { label: '窗口', value: 'Herdr — resume' },
        { label: '', value: 'ignored' },
        { label: 'pane', value: 'omp · working' },
        null,
      ],
    });
    expect(snapshot).toEqual({
      state: 'target',
      line: { app: 'Herdr', context: 'resume › 1', anchor: 'omp' },
      details: [
        { label: '窗口', value: 'Herdr — resume' },
        { label: 'pane', value: 'omp · working' },
      ],
    });
  });

  test('none/unknown never expose details and invalid payloads return null', () => {
    const none = normalizeTargetSnapshot({
      state: 'none',
      line: { app: '未指向窗口', context: '', anchor: '' },
      details: [{ label: 'x', value: 'y' }],
    });
    expect(none && none.details).toEqual([]);
    expect(normalizeTargetSnapshot({ state: 'bogus', line: {}, details: [] })).toBeNull();
    expect(normalizeTargetSnapshot('nope')).toBeNull();
  });

  test('caps detail rows at eight', () => {
    const details = Array.from({ length: 12 }, (_, index) => ({
      label: `l${index}`,
      value: `v${index}`,
    }));
    const snapshot = normalizeTargetSnapshot({
      state: 'target',
      line: { app: 'A', context: '', anchor: '' },
      details,
    });
    expect(snapshot?.details.length).toBe(8);
  });
});
