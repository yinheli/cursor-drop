/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import type { AgentSnapshot, ClientState, WindowSnapshot } from '../core/client';
import { ui } from '../i18n';
import { HistoryControlDock } from './HistoryControlDock';
import { WindowPanel, buildGroups } from './WindowPanel';
import { AppContext, type AppContextValue } from './context';

function snapshot(windows: WindowSnapshot['windows'], status: WindowSnapshot['status'] = 'ok'): WindowSnapshot {
  return { status, windows };
}

const sample = snapshot([
  {
    id: '1042',
    appId: 'com.google.Chrome',
    app: 'Google Chrome',
    title: '落字 · 夜航 — 窗口 Tab demo',
    displayId: '2',
    display: 'DELL U2720Q',
    spaceId: '3',
    space: '桌面 1',
    current: true,
    pinned: true,
    zoomed: true,
  },
  {
    id: '7',
    appId: 'com.winc.app',
    app: 'Winc',
    title: 'cursor-drop',
    displayId: '2',
    display: 'DELL U2720Q',
    spaceId: '3',
    space: '桌面 1',
    current: false,
    pinned: true,
    zoomed: false,
  },
  {
    id: '9',
    appId: 'dev.herdr.app',
    app: 'Herdr',
    title: 'Herdr',
    displayId: '1',
    display: '内置显示器',
    spaceId: null,
    space: null,
    current: false,
    pinned: false,
    zoomed: false,
  },
  {
    id: '11',
    appId: 'dev.herdr.app',
    app: 'Herdr',
    title: '',
    displayId: '1',
    display: '内置显示器',
    spaceId: null,
    space: null,
    current: false,
    pinned: false,
    zoomed: false,
  },
]);

function context(
  windows: WindowSnapshot,
  agents: AgentSnapshot = { providers: [], agents: [] },
): AppContextValue {
  const state = {
    phase: 'authorized',
    wheelSide: 'left',
    agents,
    windows,
  } as unknown as ClientState;
  return {
    state,
    lang: 'zh',
    t: ui.zh,
    client: {
      focusAgent: () => Promise.resolve({ ok: true }),
      toggleAgentZoom: () => Promise.resolve({ ok: true }),
      focusWindow: () => Promise.resolve({ ok: true }),
      toggleWindowZoom: () => Promise.resolve({ ok: true }),
      setWindowPinned: () => Promise.resolve({ ok: true }),
      setWindowsActive: () => {},
    },
    refreshHistory: () => {},
    openStats: () => {},
  } as unknown as AppContextValue;
}

function render(node: React.ReactNode, windows: WindowSnapshot): string {
  return renderToStaticMarkup(
    <AppContext.Provider value={context(windows)}>{node}</AppContext.Provider>,
  );
}

describe('WindowPanel', () => {
  test('renders groups, pinned section, current and zoomed indicators without an icon tile or filter', () => {
    const html = render(<WindowPanel active />, sample);
    expect(html).toContain('窗口');
    expect(html).toContain('>4<');
    expect(html).toContain('已固定');
    expect(html).toContain('已固定');
    expect(html).toContain('当前');
    expect(html).toContain('已放大');
    expect(html).toContain('class="window-card-zoomed"' );
    expect(html).not.toContain('>已放大<');
    expect(html).toContain('落字 · 夜航 — 窗口 Tab demo');
    expect(html).toContain('DELL U2720Q · 桌面 1');
    expect(html).toContain('内置显示器');
    expect(html).toContain('Google Chrome');
    expect(html).toContain('Winc');
    expect(html).toContain('Herdr');
    expect(html).toContain('aria-current="true"');
    expect(html).toContain('data-window-id="1042"');
    expect(html).not.toContain('type="search"');
    expect(html).not.toContain('window-icon');
    // Pinned windows move to the pinned group and do not repeat under their display.
    expect(html.match(/data-window-id="1042"/g)?.length).toBe(1);
    expect(html.match(/data-window-id="7"/g)?.length).toBe(1);
    // Empty title falls back to the app name; both Herdr windows live in the display group.
    expect(html).toContain('>Herdr</span>');
  });

  test('keeps snapshot order without promoting the current window or reshuffling on pin', () => {
    const windows: WindowSnapshot['windows'] = [
      {
        id: 'first',
        appId: 'app.a',
        app: 'App A',
        title: 'First',
        displayId: 'd1',
        display: 'Display 1',
        spaceId: null,
        space: null,
        current: false,
        pinned: false,
        zoomed: false,
      },
      {
        id: 'current',
        appId: 'app.b',
        app: 'App B',
        title: 'Current',
        displayId: 'd1',
        display: 'Display 1',
        spaceId: null,
        space: null,
        current: true,
        pinned: false,
        zoomed: false,
      },
      {
        id: 'pinned',
        appId: 'app.c',
        app: 'App C',
        title: 'Pinned',
        displayId: 'd2',
        display: 'Display 2',
        spaceId: null,
        space: null,
        current: false,
        pinned: true,
        zoomed: false,
      },
    ];
    const html = render(<WindowPanel active />, snapshot(windows));
    expect(html.indexOf('data-window-id="first"')).toBeGreaterThanOrEqual(0);
    expect(html.indexOf('data-window-id="first"')).toBeLessThan(
      html.indexOf('data-window-id="current"'),
    );
    expect(html).toContain('aria-current="true"');
    expect(html.indexOf('data-window-id="pinned"')).toBeLessThan(
      html.indexOf('data-window-id="first"'),
    );
  });

  test('shows honest unavailable states for permission or platform', () => {
    const missing = render(
      <WindowPanel active />,
      snapshot([], 'accessibility_missing'),
    );
    expect(missing).toContain('需要辅助功能权限才能列出窗口');
    expect(missing).not.toContain('没有打开的窗口');

    const unsupported = render(<WindowPanel active />, snapshot([], 'unsupported'));
    expect(unsupported).toContain('当前平台暂不支持窗口切换');

    const empty = render(<WindowPanel active />, snapshot([]));
    expect(empty).toContain('没有打开的窗口');
  });

  test('keeps cached cards and pinned windows visible while locked', () => {
    const html = render(<WindowPanel active />, snapshot(sample.windows, 'locked'));
    expect(html).toContain('电脑已锁屏，解锁后恢复窗口列表');
    expect(html).toContain('>4<');
    expect(html).toContain('已固定');
    expect(html).toContain('data-window-id="1042"');
    expect(html).toContain('data-window-id="7"');
    expect(html).not.toContain('没有打开的窗口');

    const lockedEmpty = render(<WindowPanel active />, snapshot([], 'locked'));
    expect(lockedEmpty).toContain('电脑已锁屏，解锁后恢复窗口列表');
    expect(lockedEmpty).not.toContain('没有打开的窗口');
  });
});

describe('HistoryControlDock window tab', () => {
  test('places the always-present Windows tab left of Agents', () => {
    const dockContext = context(sample, {
      providers: [{ id: 'herdr', name: 'Herdr', active: true }],
      agents: [],
    });
    const html = renderToStaticMarkup(
      <AppContext.Provider value={dockContext}>
        <HistoryControlDock history={<div>history</div>} />
      </AppContext.Provider>,
    );
    const history = html.indexOf('id="tab-history"');
    const control = html.indexOf('id="tab-control"');
    const windows = html.indexOf('id="tab-windows"');
    const agents = html.indexOf('id="tab-agents"');
    expect(history).toBeGreaterThanOrEqual(0);
    expect(control).toBeGreaterThan(history);
    expect(windows).toBeGreaterThan(control);
    expect(agents).toBeGreaterThan(windows);
    expect(html).toContain('id="panel-windows"');
  });

  test('keeps the Windows tab when Agents is unavailable', () => {
    const dockContext = context(sample, { providers: [], agents: [] });
    const html = renderToStaticMarkup(
      <AppContext.Provider value={dockContext}>
        <HistoryControlDock history={<div>history</div>} />
      </AppContext.Provider>,
    );
    expect(html).toContain('id="tab-windows"');
    expect(html).not.toContain('id="tab-agents"');
  });
});

describe('window group labels', () => {
  const window = (
    id: string,
    displayId: string,
    display: string,
    spaceId: string | null,
    space: string | null,
    pinned = false,
  ): WindowSnapshot['windows'][number] => ({
    id,
    appId: 'app',
    app: 'App',
    title: `Window ${id}`,
    displayId,
    display,
    spaceId,
    space,
    current: false,
    pinned,
    zoomed: false,
  });

  test('omits the desktop suffix when a display has only one occupied desktop', () => {
    const groups = buildGroups(
      [
        window('1', 'dell', 'DELL U2720Q', '676', '桌面 1'),
        window('2', 'dell', 'DELL U2720Q', '676', '桌面 1'),
        window('3', 'builtin', '内置显示器', null, null),
      ],
      '已固定',
    );
    expect(groups.map((group) => group.label)).toEqual(['DELL U2720Q', '内置显示器']);
  });

  test('keeps desktop suffixes when a display has multiple occupied desktops', () => {
    const groups = buildGroups(
      [
        window('1', 'dell', 'DELL U2720Q', '676', '桌面 1'),
        window('2', 'dell', 'DELL U2720Q', '698', '桌面 2'),
        window('3', 'builtin', '内置显示器', null, null),
      ],
      '已固定',
    );
    expect(groups.map((group) => group.label)).toEqual([
      'DELL U2720Q · 桌面 1',
      'DELL U2720Q · 桌面 2',
      '内置显示器',
    ]);
  });

  test('keeps labels distinct when a known desktop coexists with an unknown one', () => {
    const groups = buildGroups(
      [
        window('1', 'dell', 'DELL U2720Q', '676', '桌面 1'),
        window('2', 'dell', 'DELL U2720Q', null, null),
      ],
      '已固定',
    );
    expect(groups.map((group) => group.label)).toEqual(['DELL U2720Q · 桌面 1', 'DELL U2720Q']);
  });

  test('ignores pinned windows when deciding visible desktop labels', () => {
    const groups = buildGroups(
      [
        window('1', 'dell', 'DELL U2720Q', '676', '桌面 1'),
        window('2', 'dell', 'DELL U2720Q', '698', '桌面 2', true),
      ],
      '已固定',
    );
    expect(groups[0].label).toBe('已固定');
    expect(groups[1].label).toBe('DELL U2720Q');
  });
});
