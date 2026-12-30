import { describe, expect, test } from 'bun:test';

import { emptyWindowSnapshot, normalizeWindowSnapshot } from './windowsStream';

describe('normalizeWindowSnapshot', () => {
  test('normalizes valid snapshots and drops malformed rows', () => {
    const snapshot = normalizeWindowSnapshot({
      status: 'ok',
      windows: [
        {
          id: '1042',
          appId: 'com.google.Chrome',
          app: 'Google Chrome',
          title: 'Demo',
          displayId: '2',
          display: 'DELL U2720Q',
          spaceId: '3',
          space: '桌面 1',
          current: true,
          pinned: false,
          zoomed: true,
        },
        { id: '', appId: 'bad' },
        { id: '1042', appId: 'dup' },
        {
          id: '7',
          appId: 'com.example.a',
          app: 'A',
          title: '',
          displayId: '1',
          display: '内置显示器',
          spaceId: null,
          space: null,
        },
      ],
    });
    expect(snapshot).toEqual({
      status: 'ok',
      windows: [
        {
          id: '1042',
          appId: 'com.google.Chrome',
          app: 'Google Chrome',
          title: 'Demo',
          displayId: '2',
          display: 'DELL U2720Q',
          spaceId: '3',
          space: '桌面 1',
          current: true,
          pinned: false,
          zoomed: true,
        },
        {
          id: '7',
          appId: 'com.example.a',
          app: 'A',
          title: '',
          displayId: '1',
          display: '内置显示器',
          spaceId: null,
          space: null,
          current: false,
          pinned: false,
          zoomed: false,
        },
      ],
    });
  });

  test('rejects unknown status and malformed payloads', () => {
    expect(normalizeWindowSnapshot(null)).toBeNull();
    expect(normalizeWindowSnapshot({ status: 'weird', windows: [] })).toBeNull();
    expect(normalizeWindowSnapshot({ status: 'ok' })).toBeNull();
    expect(normalizeWindowSnapshot({ status: 'accessibility_missing', windows: [] })).toEqual({
      status: 'accessibility_missing',
      windows: [],
    });
    expect(
      normalizeWindowSnapshot({
        status: 'locked',
        windows: [
          {
            id: '7',
            appId: 'dev.herdr.app',
            app: 'Herdr',
            title: 'Herdr',
            displayId: '1',
            display: '内置显示器',
            pinned: true,
          },
        ],
      }),
    ).toEqual({
      status: 'locked',
      windows: [
        {
          id: '7',
          appId: 'dev.herdr.app',
          app: 'Herdr',
          title: 'Herdr',
          displayId: '1',
          display: '内置显示器',
          spaceId: null,
          space: null,
          current: false,
          pinned: true,
          zoomed: false,
        },
      ],
    });
    expect(emptyWindowSnapshot()).toEqual({ status: 'ok', windows: [] });
  });
});
