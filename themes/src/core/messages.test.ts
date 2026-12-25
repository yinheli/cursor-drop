/// <reference types="bun" />
import { describe, expect, it } from 'bun:test';

import type { Message } from './clientTypes';
import {
  mergeInitialHistory,
  mergeOlderHistory,
  normalizeMessage,
  normalizeMessages,
  removeLocalMessage,
  replaceLocalMessage,
} from './messages';

function message(overrides: Partial<Message> & { id: string }): Message {
  return {
    clientId: overrides.clientId ?? 'c-' + overrides.id,
    text: 'text',
    source: 'text',
    createdAt: 1,
    status: 'delivered',
    error: null,
    errorDetail: null,
    latencyMs: null,
    deviceId: 'd-1',
    deviceName: 'Phone',
    ...overrides,
  };
}

describe('normalizeMessage', () => {
  it('normalizes valid messages and filters invalid entries', () => {
    expect(normalizeMessage(null)).toBeNull();
    const normalized = normalizeMessage({
      id: 'm1',
      clientId: 'c1',
      text: 'hello',
      source: 'dictation',
      createdAt: 42,
      status: 'delivered',
      latencyMs: 12,
      deviceName: 'Phone',
    });
    expect(normalized).toEqual({
      id: 'm1',
      clientId: 'c1',
      text: 'hello',
      source: 'dictation',
      createdAt: 42,
      status: 'delivered',
      error: null,
      errorDetail: null,
      latencyMs: 12,
      deviceId: null,
      deviceName: 'Phone',
    });
    expect(normalizeMessages([null, 1, { id: 'm1' }])).toHaveLength(1);
  });
});

describe('history merging', () => {
  it('keeps local in-flight messages not present in the fetched snapshot', () => {
    const local = message({
      id: 'local:c2',
      clientId: 'c2',
      status: 'pending',
      local: true,
    });
    const duplicateLocal = message({
      id: 'm1',
      clientId: 'c1',
      local: true,
    });
    const existing = [message({ id: 'm0', local: false }), duplicateLocal, local];
    const fetched = [message({ id: 'm1', clientId: 'c1' }), message({ id: 'm2', clientId: 'c3' })];
    const merged = mergeInitialHistory(existing, fetched);
    expect(merged.map((m) => m.id)).toEqual(['local:c2', 'm1', 'm2']);
  });

  it('deduplicates older pages by id and clientId', () => {
    const existing = [message({ id: 'm3', clientId: 'c3' })];
    const older = [
      message({ id: 'm3', clientId: 'c3' }),
      message({ id: 'm2', clientId: 'c2' }),
      message({ id: 'm2b', clientId: 'c2' }),
      message({ id: 'm1', clientId: 'c1' }),
    ];
    expect(mergeOlderHistory(existing, older).map((m) => m.id)).toEqual(['m3', 'm2', 'm1']);
  });
});

describe('local message reconciliation', () => {
  it('replaces by clientId or local id and prepends when missing', () => {
    const pending = message({ id: 'local:c1', clientId: 'c1', status: 'pending', local: true });
    const other = message({ id: 'm2', clientId: 'c2' });
    const delivered = message({ id: 'm1', clientId: 'c1', local: true });
    expect(replaceLocalMessage([pending, other], 'c1', delivered).map((m) => m.id)).toEqual([
      'm1',
      'm2',
    ]);
    const withoutId = { ...message({ id: '', clientId: 'c3', local: true }) };
    expect(replaceLocalMessage([other], 'c3', withoutId)[0].id).toBe('c3');
  });

  it('removes matching local optimistics only', () => {
    const messages = [
      message({ id: 'local:c1', clientId: 'c1', local: true }),
      message({ id: 'm2', clientId: 'c2' }),
    ];
    expect(removeLocalMessage(messages, 'c1').map((m) => m.id)).toEqual(['m2']);
  });
});
