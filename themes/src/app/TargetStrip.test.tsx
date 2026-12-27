/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { ui } from '../i18n';
import { AppContext, type AppContextValue } from './context';
import { TargetStrip } from './TargetStrip';
import type { ClientState, TargetSnapshot } from '../core/client';

function render(target: TargetSnapshot | null): string {
  const state = { target } as unknown as ClientState;
  const value = {
    state,
    t: ui.zh,
  } as unknown as AppContextValue;
  return renderToStaticMarkup(
    <AppContext.Provider value={value}>
      <TargetStrip />
    </AppContext.Provider>,
  );
}

describe('send target strip', () => {
  test('renders a non-expandable unknown placeholder without a target', () => {
    const html = render(null);
    expect(html).toContain('data-state="unknown"');
    expect(html).toContain('—');
    expect(html).toContain('目标未知');
    expect(html).not.toContain('<button');
    expect(html).not.toContain('target-strip-chev');
  });

  test('renders none state as a same-height non-interactive placeholder', () => {
    const html = render({
      state: 'none',
      line: { app: '未指向窗口', context: '', anchor: '' },
      details: [],
    });
    expect(html).toContain('data-state="none"');
    expect(html).toContain('未指向窗口');
    expect(html).not.toContain('<button');
  });

  test('renders the target line and a dropdown toggle when details exist', () => {
    const html = render({
      state: 'target',
      line: { app: 'Herdr', context: 'resume › 1', anchor: 'pi' },
      details: [{ label: '窗口', value: 'Herdr — resume' }],
    });
    expect(html).toContain('data-state="target"');
    expect(html).toContain('M5 12h13M12.5 6.5L18 12l-5.5 5.5');
    expect(html).toContain('Herdr');
    expect(html).toContain('resume › 1');
    expect(html).toContain('pi');
    expect(html).toContain('<button');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('target-strip-chev');
  });

  test('never repeats an anchor equal to the app name', () => {
    const html = render({
      state: 'target',
      line: { app: 'Calendar', context: '', anchor: 'Calendar' },
      details: [{ label: '窗口', value: 'Calendar' }],
    });
    expect(html).toContain('target-strip-app');
    expect(html).not.toContain('target-strip-anchor');
  });

  test('falls back to the unknown label when the payload app is empty', () => {
    const html = render({
      state: 'unknown',
      line: { app: '   ', context: '', anchor: '' },
      details: [],
    });
    expect(html).toContain('目标未知');
    expect(html).toContain('aria-live="polite"');
  });

  test('renders a target without details as non-expandable', () => {
    const html = render({
      state: 'target',
      line: { app: 'Terminal', context: '', anchor: 'zsh' },
      details: [],
    });
    expect(html).toContain('Terminal');
    expect(html).not.toContain('<button');
  });
});
