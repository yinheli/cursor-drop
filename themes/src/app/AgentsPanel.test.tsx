/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import type { AgentSnapshot, ClientState } from '../core/client';
import { ui } from '../i18n';
import { AgentsPanel, formatAgentCopyText } from './AgentsPanel';
import { HistoryControlDock } from './HistoryControlDock';
import { AppContext, type AppContextValue } from './context';

function snapshot(
  agents: AgentSnapshot['agents'] = [],
  providers = [{ id: 'herdr', name: 'Herdr', active: true }],
): AgentSnapshot {
  return { providers, agents };
}

function context(agents: AgentSnapshot): AppContextValue {
  const state = {
    phase: 'authorized',
    wheelSide: 'left',
    agents,
    windows: { status: 'ok', windows: [] },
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

function render(node: React.ReactNode, agents: AgentSnapshot): string {
  return renderToStaticMarkup(
    <AppContext.Provider value={context(agents)}>{node}</AppContext.Provider>,
  );
}

const sample = snapshot(
  [
    {
      provider: 'herdr',
      id: 't27',
      space: 'cursor-drop',
      tab: '1',
      title: 'Agents 标签页',
      app: 'pi',
      machine: '',
      status: 'working',
      since: Date.now() - 5 * 60_000,
      focused: true,
      zoomed: true,
      ssh: '',
    },
    {
      provider: 'herdr',
      id: 't9',
      space: 'payment',
      tab: '2',
      title: '退款脚本',
      app: 'pi',
      machine: '',
      status: 'blocked',
      since: Date.now() - 19 * 60_000,
      focused: false,
      zoomed: false,
      ssh: 'vsdev',
    },
    {
      provider: 'herdr',
      id: 't3',
      space: 'media',
      tab: '1',
      title: '',
      app: 'codex',
      machine: '',
      status: 'done',
      since: Date.now() - 24 * 60 * 60_000,
      focused: false,
      zoomed: false,
      ssh: '',
    },
  ],
);

describe('AgentsPanel', () => {
  test('renders nothing without available providers', () => {
    const empty = snapshot([], []);
    expect(render(<AgentsPanel />, empty)).toBe('');
  });

  test('renders count, priority groups, status text, current marker and relative ages', () => {
    const html = render(<AgentsPanel />, sample);
    expect(html).toContain('Agents');
    expect(html).toContain('>3<');
    expect(html).toContain('等你处理');
    expect(html).toContain('已完成');
    expect(html).toContain('工作中');
    expect(html).toContain('payment');
    expect(html).toContain('cursor-drop');
    expect(html).toContain('media');
    expect(html).toContain('pi · 退款脚本 · vsdev');
    expect(html).toContain('当前');
    expect(html).toContain('19m');
    expect(html).toContain('5m');
    expect(html).toContain('1d');
    expect(html.indexOf('等你处理')).toBeLessThan(html.indexOf('已完成'));
    expect(html.indexOf('已完成')).toBeLessThan(html.indexOf('工作中'));
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('data-status="blocked"');
    expect(html).toContain('data-agent-id="t9"');
    expect(html).toContain('aria-current="true"');
    expect(html).toContain('aria-keyshortcuts="Shift+Enter Shift+C"');
    expect(html).not.toContain('aria-describedby="agents-gesture-hint"');
    expect(html).not.toContain('agents-hint');
    expect(html).not.toContain('点按聚焦');
    expect(html).toContain('aria-label="复制 payment 的 Agent 信息"');
    expect(html).toContain('aria-label="最大化或还原 payment 的 Pane"');
    expect(html).toContain('<h2 class="agents-title">Agents</h2>');
    expect(html).not.toContain('agents-card-status');
    expect(html).not.toContain('agents-card-foot');
    expect(html).toContain('agents-indicator');
    expect(html).toContain('agents-card-zoomed');
    expect(html).toContain('is-zoomed');
    expect(html).toContain('已最大化');
    expect(html).not.toContain('is-remote');
    expect(html).toContain('agents-card-remote');
    expect(html).toContain('SSH');
  });

  test('marks a focused card as background when its provider is not active', () => {
    const inactive = snapshot(sample.agents, [{ id: 'herdr', name: 'Herdr', active: false }]);
    const html = render(<AgentsPanel />, inactive);
    expect(html).toContain('agents-card is-focused');
    expect(html).toContain('agents-card-current is-background');
    expect(html).toContain('当前对焦（后台）');
    expect(html).toContain('data-provider-active="false"');
    expect(html).not.toContain('agents-card is-focused is-background');
  });

  test('renders an honest empty state when a provider has no agents', () => {
    const html = render(<AgentsPanel />, snapshot());
    expect(html).toContain('没有正在运行的 Agent。');
    expect(html).not.toContain('agents-hint');
  });

  test('formats a compact single-line collaborator reference with Herdr commands', () => {
    const [local, remote] = sample.agents;
    expect(formatAgentCopyText(local, 'zh')).toBe(
      '[Herdr Agent] id=t27, app=pi, space=cursor-drop, tab=1, title="Agents 标签页"。发消息：`hc send t27 "<消息>"`；查看输出：`hc read t27`。',
    );
    expect(formatAgentCopyText(remote, 'en')).toBe(
      '[Herdr Agent] id=t9, app=pi, space=payment, tab=2, title="退款脚本", ssh=vsdev. Send: `hc send t9 "<message>"`; inspect output: `hc read t9`.',
    );
    const withMachine = {
      ...remote,
      machine: 'vsdev',
      ssh: 'vsdev',
      title: 'say "hi"',
    };
    const text = formatAgentCopyText(withMachine, 'en');
    expect(text).toContain('machine=vsdev');
    expect(text).not.toContain('ssh=');
    expect(text).toContain('title="say \\"hi\\""');

    const spacedId = { ...local, id: 'agent a', provider: 'moka', app: '', title: '' };
    expect(formatAgentCopyText(spacedId, 'en')).toBe(
      '[moka Agent] id="agent a", space=cursor-drop, tab=1',
    );
    const spacedHerdr = { ...local, id: 'agent a', app: '', space: '', tab: '', title: '' };
    expect(formatAgentCopyText(spacedHerdr, 'zh')).toBe(
      '[Herdr Agent] id="agent a"。发消息：`hc send \'agent a\' "<消息>"`；查看输出：`hc read \'agent a\'`。',
    );
  });
});

describe('HistoryControlDock agents tab', () => {
  function dock(agents: AgentSnapshot): string {
    return render(
      <HistoryControlDock history={<div data-history />} />,
      agents,
    );
  }

  test('hides the Agents tab when no provider is available', () => {
    const html = dock(snapshot([], []));
    expect(html).toContain('id="tab-control"');
    expect(html).not.toContain('id="tab-agents"');
    expect(html).not.toContain('id="panel-agents"');
  });

  test('shows the Agents tab and dot only for blocked agents', () => {
    const blocked = dock(sample);
    expect(blocked).toContain('id="tab-agents"');
    expect(blocked).toContain('id="panel-agents"');
    expect(blocked).toContain('hc-tab-dot');

    const idle = snapshot(
      sample.agents.map((agent) => ({ ...agent, status: 'idle' as const })),
    );
    const calm = dock(idle);
    expect(calm).toContain('id="tab-agents"');
    expect(calm).not.toContain('hc-tab-dot');
  });
});
