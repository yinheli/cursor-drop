/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';

import { normalizeAgentSnapshot } from './agentsStream';

describe('agent snapshot normalization', () => {
  test('accepts the wire shape and coerces missing fields', () => {
    const snapshot = normalizeAgentSnapshot({
      providers: [{ id: 'herdr', name: 'Herdr' }],
      agents: [
        {
          provider: 'herdr',
          id: 't27',
          space: 'cursor-drop',
          tab: '1',
          title: 'Agents',
          app: 'pi',
          machine: '',
          status: 'blocked',
          since: 1766280000000.9,
          focused: true,
          zoomed: true,
          ssh: '',
        },
        {
          provider: 'herdr',
          id: 't9',
          status: 'bogus',
          focused: 'yes',
        },
      ],
    });
    expect(snapshot).toEqual({
      providers: [{ id: 'herdr', name: 'Herdr', active: true }],
      agents: [
        {
          provider: 'herdr',
          id: 't27',
          space: 'cursor-drop',
          tab: '1',
          title: 'Agents',
          app: 'pi',
          machine: '',
          status: 'blocked',
          since: 1766280000000,
          focused: true,
          zoomed: true,
          ssh: '',
        },
        {
          provider: 'herdr',
          id: 't9',
          space: '',
          tab: '',
          title: '',
          app: '',
          machine: '',
          status: 'unknown',
          since: null,
          focused: false,
          zoomed: false,
          ssh: '',
        },
      ],
    });
  });

  test('drops malformed rows, unknown providers and caps collections', () => {
    expect(normalizeAgentSnapshot(null)).toBeNull();
    expect(normalizeAgentSnapshot({ providers: [], agents: {} })).toBeNull();
    const providers = Array.from({ length: 12 }, (_, index) => ({
      id: `p${index}`,
      name: `Provider ${index}`,
    }));
    const agents = Array.from({ length: 140 }, (_, index) => ({
      provider: 'p0',
      id: `a${index}`,
      status: 'idle',
    }));
    const snapshot = normalizeAgentSnapshot({
      providers: [null, ...providers, { id: 'p0', name: 'duplicate' }],
      agents: [
        null,
        { provider: 'missing', id: 'x' },
        { provider: 'p0', id: '' },
        ...agents,
      ],
    });
    expect(snapshot?.providers).toHaveLength(8);
    expect(snapshot?.providers[0]).toEqual({ id: 'p0', name: 'Provider 0', active: true });
    expect(snapshot?.agents).toHaveLength(128);
  });

  test('drops duplicate provider/id rows', () => {
    const snapshot = normalizeAgentSnapshot({
      providers: [{ id: 'herdr', name: 'Herdr' }],
      agents: [
        { provider: 'herdr', id: 't27', title: 'first' },
        { provider: 'herdr', id: 't27', title: 'second' },
        { provider: 'herdr', id: 't9', title: 'other' },
      ],
    });
    expect(snapshot?.agents.map((agent) => agent.id)).toEqual(['t27', 't9']);
    expect(snapshot?.agents[0].title).toBe('first');
  });

  test('preserves provider active state and defaults missing active to true', () => {
    const snapshot = normalizeAgentSnapshot({
      providers: [
        { id: 'herdr', name: 'Herdr', active: false },
        { id: 'moka', name: 'Moka' },
      ],
      agents: [],
    });
    expect(snapshot?.providers).toEqual([
      { id: 'herdr', name: 'Herdr', active: false },
      { id: 'moka', name: 'Moka', active: true },
    ]);
  });
});
