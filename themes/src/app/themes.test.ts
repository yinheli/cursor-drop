/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import type { Message } from '../core/client';
import { historyActionsHtml, historyItemHtml } from './historyHtml';
import { historyActionLabels } from '../i18n';
import { viewerActionsFor } from '../core/messageActions';
import { resolveThemeCopy } from './themeCopy';
import {
  BUILTIN_THEMES,
  DEFAULT_THEME_ID,
  isBuiltinThemeId,
  type ThemeId,
} from './themeRegistry';
import type { ThemeDefinition } from './types';

const THEMES_DIR = path.resolve(import.meta.dir, '../..');
const themeIds = Object.keys(BUILTIN_THEMES) as ThemeId[];

function sampleMessage(status: Message['status']): Message {
  return {
    id: 'msg-<id>&"',
    clientId: 'client-1',
    text: '<script>alert("x")</script> & text',
    source: 'text',
    createdAt: 1_700_000_000_000,
    status,
    error: status === 'failed' ? 'paste_failed' : null,
    errorDetail: null,
    latencyMs: null,
    deviceId: 'device-1',
    deviceName: 'Test device',
  };
}

describe('built-in theme registry', () => {
  test('manifest directories and registry entries stay in sync', () => {
    const manifestIds = readdirSync(THEMES_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .filter((entry) => !['src', 'node_modules', '.build'].includes(entry.name))
      .filter((entry) => {
        try {
          readFileSync(path.join(THEMES_DIR, entry.name, 'manifest.json'));
          return true;
        } catch {
          return false;
        }
      })
      .map((entry) => entry.name)
      .sort();

    expect(manifestIds).toEqual([...themeIds].sort());
    expect(isBuiltinThemeId(DEFAULT_THEME_ID)).toBe(true);
    expect(isBuiltinThemeId('missing-theme')).toBe(false);
  });

  test('registry metadata matches manifests and swatches are complete', () => {
    for (const id of themeIds) {
      const entry = BUILTIN_THEMES[id];
      const manifest = JSON.parse(
        readFileSync(path.join(THEMES_DIR, id, 'manifest.json'), 'utf8'),
      ) as { id: string; name: { zh: string; en: string } };

      expect(manifest.id).toBe(id);
      expect(entry.meta.title.zh).toContain(manifest.name.zh);
      expect(entry.meta.title.en).toContain(manifest.name.en);
      expect(entry.meta.themeColor).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(['light', 'dark']).toContain(entry.meta.colorScheme);
      for (const color of Object.values(entry.swatch)) {
        expect(color).toMatch(/^#[0-9a-fA-F]{6}$/);
      }
    }
  });
});

describe('built-in theme contract', () => {
  for (const id of themeIds) {
    test(`${id} provides copy, history hooks and escaped rows`, async () => {
      const entry = BUILTIN_THEMES[id];
      const { default: definition } = await entry.load();
      const theme: ThemeDefinition = definition;

      expect(theme.soundProfile).toBeTruthy();
      expect(theme.Layout).toBeFunction();
      expect(['top', 'bottom']).toContain(theme.loadMoreAt);
      for (const lang of ['zh', 'en'] as const) {
        const copy = resolveThemeCopy(theme.copy[lang], lang);
        expect(copy.emptySend.length).toBeGreaterThan(0);
        expect(copy.emptyHistory.length).toBeGreaterThan(0);
        expect(copy.pendingDefault.length).toBeGreaterThan(0);
        expect(copy.soundDescription.length).toBeGreaterThan(0);
        expect(copy.invalidGeneric.length).toBeGreaterThan(0);
      }

      for (const status of ['pending', 'delivered', 'failed'] as const) {
        const html = theme.renderHistoryItem(sampleMessage(status), {
          busy: false,
          animate: true,
          lang: 'zh',
        });
        expect(html).toContain('data-id="msg-&lt;id&gt;&amp;&quot;"');
        expect(html).toContain('data-vitem="msg-&lt;id&gt;&amp;&quot;"');
        expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; text');
        expect(html).not.toContain('<script>');
        if (status === 'delivered') {
          expect(html).toContain('data-action="edit"');
          expect(html).toContain('data-action="resend"');
          expect(html).toContain('data-action="delete"');
        } else if (status === 'failed') {
          expect(html).toContain('data-action="edit"');
          expect(html).toContain('data-action="retry"');
          expect(html).toContain('data-action="delete"');
        }
      }

      if (theme.historyMode) {
        for (const reason of ['pending', 'delivered', 'failed', 'history', 'authorized'] as const) {
          const mode = theme.historyMode(reason, { reason: 'more' });
          expect(['keep', 'start', 'end', 'more']).toContain(mode);
        }
      }
    });
  }
});

describe('built-in theme stats tokens', () => {
  const required = [
    '--stats-page-bg',
    '--stats-panel-bg',
    '--stats-panel-border',
    '--stats-panel-radius',
    '--stats-panel-shadow',
    '--stats-ink',
    '--stats-muted',
    '--stats-dim',
    '--stats-line',
    '--stats-line-strong',
    '--stats-accent',
    '--stats-accent-strong',
    '--stats-accent-ink',
    '--stats-accent-bg',
    '--stats-surface',
    '--stats-backdrop',
    '--stats-share-body-bg',
    '--stats-scroll-bg',
    '--stats-scroll-thumb',
    '--stats-font-ui',
    '--stats-font-display',
    '--stats-font-latin',
    '--stats-font-mono',
    '--stats-heat-0',
    '--stats-heat-1',
    '--stats-heat-2',
    '--stats-heat-3',
    '--stats-heat-4',
    '--stats-heat-future-fill',
    '--stats-heat-future-stroke',
    '--stats-sheen-faint',
    '--stats-sheen',
    '--stats-chart-bar',
    '--stats-chart-zero',
    '--stats-care-rule',
    '--stats-range-bg',
    '--stats-range-thumb-bg',
    '--stats-range-thumb-line',
    '--stats-share-bg',
    '--stats-share-glow-1',
    '--stats-share-glow-2',
    '--stats-share-frame',
  ];
  for (const id of themeIds) {
    test(`${id} defines the shared stats tokens`, () => {
      const css = readFileSync(path.join(THEMES_DIR, id, 'style.css'), 'utf8');
      for (const token of required) {
        expect(css).toContain(token + ':');
      }
    });
  }
});


describe('built-in theme agents tokens', () => {
  const required = [
    '--ctrl-agents-surface',
    '--ctrl-agents-selected',
    '--ctrl-agents-blocked',
    '--ctrl-agents-working',
    '--ctrl-agents-done',
    '--ctrl-agents-idle',
  ];
  for (const id of themeIds) {
    test(`${id} defines the shared Agents tokens`, () => {
      const css = readFileSync(path.join(THEMES_DIR, id, 'style.css'), 'utf8');
      for (const token of required) {
        expect(css).toContain(token + ':');
      }
    });
  }
});

describe('built-in theme viewer tokens', () => {
  const required = [
    '--viewer-frame-padding',
    '--viewer-bg',
    '--viewer-sheet-bg',
    '--viewer-sheet-border',
    '--viewer-sheet-radius',
    '--viewer-sheet-shadow',
    '--viewer-sheet-padding',
    '--viewer-ink',
    '--viewer-line',
    '--viewer-danger',
    '--viewer-text-font',
    '--viewer-text-size',
    '--viewer-text-weight',
    '--viewer-text-line',
    '--viewer-text-tracking',
    '--viewer-body-padding',
    '--viewer-body-bg',
    '--viewer-body-border',
    '--viewer-body-radius',
    '--viewer-body-shadow',
    '--viewer-btn-radius',
    '--viewer-btn-padding',
    '--viewer-btn-height',
    '--viewer-btn-font',
    '--viewer-btn-size',
    '--viewer-btn-weight',
    '--viewer-btn-tracking',
    '--viewer-btn-bg',
    '--viewer-btn-ink',
    '--viewer-btn-border',
    '--viewer-btn-shadow',
    '--viewer-btn-hover-bg',
    '--viewer-btn-hover-ink',
    '--viewer-btn-active-transform',
    '--viewer-btn-active-shadow',
    '--viewer-btn-accent-bg',
    '--viewer-btn-accent-ink',
    '--viewer-btn-accent-border',
    '--viewer-btn-accent-shadow',
    '--viewer-btn-accent-hover-bg',
    '--viewer-btn-accent-hover-ink',
    '--viewer-btn-accent-active-shadow',
    '--viewer-bar-min-height',
    '--viewer-bar-margin-top',
    '--viewer-bar-padding',
    '--viewer-bar-border',
    '--viewer-bar-rule',
    '--viewer-bar-radius',
    '--viewer-bar-bg',
    '--viewer-bar-shadow',
  ];
  for (const id of themeIds) {
    test(`${id} defines the shared viewer tokens`, () => {
      const css = readFileSync(path.join(THEMES_DIR, id, 'style.css'), 'utf8');
      for (const token of required) {
        expect(css).toContain(token + ':');
      }
    });
  }
});

describe('shared history/theme helpers', () => {
  test('historyItemHtml adds status, animation and data hooks', () => {
    const html = historyItemHtml(sampleMessage('delivered'), 'row', true, '<p>x</p>');
    expect(html).toContain('class="row is-delivered is-new"');
    expect(html).toContain('data-vitem=');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('<p>x</p>');
  });

  test('viewer actions match rendered history row actions', () => {
    for (const status of ['delivered', 'failed', 'pending'] as const) {
      const html = historyActionsHtml(sampleMessage(status), {
        busy: false,
        actionClassName: 'action',
        labels: historyActionLabels('en'),
        pendingAction: status === 'pending' ? 'Sending…' : undefined,
      });
      const rowActions = [...html.matchAll(/data-action="([a-z]+)"/g)]
        .map((match) => match[1])
        .filter((action) => action !== 'delete');
      expect(viewerActionsFor(status) as string[]).toEqual(rowActions);
    }
  });

  test('theme copy defaults are merged with theme voice', () => {
    const resolved = resolveThemeCopy(
      {
        emptySend: 'empty',
        emptyHistory: 'history',
        pendingDefault: 'p',
        pendingRetry: 'r',
        pendingResend: 's',
        failedPrefix: 'f',
        soundDescription: 'sound',
      },
      'en',
    );
    expect(resolved.emptySend).toBe('empty');
    expect(resolved.invalidGeneric).toBe('Invalid request');
    expect(resolved.emptySendTone).toBe('fail');
    expect(resolved.idleTone).toBe('');
  });
});
