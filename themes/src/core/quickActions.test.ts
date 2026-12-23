/// <reference types="bun" />
import { beforeEach, describe, expect, it } from 'bun:test';

import {
  QUICK_ACTIONS_KEY,
  QUICK_ACTIONS_MAX,
  QUICK_CONTENT_MAX,
  appendTemplateText,
  clearQuickActions,
  comboGlyph,
  defaultQuickActions,
  loadQuickActions,
  modifierOptions,
  normalizeModifiersForPlatform,
  normalizeQuickActionOrder,
  persistQuickActions,
  resolveQuickText,
  type QuickAction,
} from './quickActions';

class MemoryStorage {
  private map = new Map<string, string>();
  failWrites = false;
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  clear(): void {
    this.map.clear();
  }
}

let storage = new MemoryStorage();
(globalThis as unknown as { window: { localStorage: MemoryStorage } }).window = {
  localStorage: storage,
};

beforeEach(() => {
  storage = new MemoryStorage();
  (globalThis as unknown as { window: { localStorage: MemoryStorage } }).window.localStorage =
    storage;
});

function stored(payload: unknown): void {
  storage.setItem(QUICK_ACTIONS_KEY, JSON.stringify(payload));
}

describe('quick action defaults', () => {
  it('starts with five key combos then two bilingual templates', () => {
    const actions = defaultQuickActions();
    expect(actions.filter((a) => a.kind === 'key').map((a) => a.id)).toEqual([
      'default-enter',
      'default-option-enter',
      'default-esc',
      'default-tab',
      'default-new-thread',
    ]);
    expect(actions.filter((a) => a.kind === 'template').map((a) => a.id)).toEqual([
      'default-continue',
      'default-explain',
    ]);
    const explain = actions[6];
    expect(explain.kind).toBe('template');
    if (explain.kind === 'template') {
      expect(resolveQuickText(explain.label, 'zh')).toBe('解释这段代码');
      expect(resolveQuickText(explain.label, 'en')).toBe('Explain this code');
    }
    expect(defaultQuickActions()).not.toBe(actions);
  });
});

describe('quick action text and glyphs', () => {
  it('appends templates with a single separator only when needed', () => {
    expect(appendTemplateText('', '继续')).toBe('继续');
    expect(appendTemplateText('  继续', '解释')).toBe('  继续 解释');
    expect(appendTemplateText('先写这段', '继续')).toBe('先写这段 继续');
    expect(appendTemplateText('结尾空格 ', '继续')).toBe('结尾空格 继续');
    expect(appendTemplateText('前文', '，然后')).toBe('前文，然后');
    expect(appendTemplateText('前文\n', '/review')).toBe('前文\n/review');
  });

  it('renders platform-specific chords with canonical modifier order', () => {
    expect(comboGlyph([], 'enter', 'macos')).toBe('⏎');
    expect(comboGlyph(['alt'], 'enter', 'macos')).toBe('⌥⏎');
    expect(comboGlyph(['primary', 'shift', 'control'], 'p', 'macos')).toBe('⌃⇧⌘P');
    expect(comboGlyph(['primary', 'alt', 'shift'], 'p', 'windows')).toBe('Ctrl+Alt+Shift+P');
    expect(comboGlyph(['control'], 'enter', 'windows')).toBe('Ctrl+⏎');
    expect(comboGlyph([], 'f5', 'windows')).toBe('F5');
  });

  it('folds Control into Ctrl on Windows only', () => {
    expect(modifierOptions('windows').map((o) => o.id)).toEqual(['primary', 'alt', 'shift']);
    expect(modifierOptions('macos').map((o) => o.id)).toEqual([
      'primary',
      'control',
      'alt',
      'shift',
    ]);
    expect(normalizeModifiersForPlatform('windows', ['control', 'alt'])).toEqual([
      'primary',
      'alt',
    ]);
    expect(normalizeModifiersForPlatform('macos', ['control', 'alt'])).toEqual([
      'control',
      'alt',
    ]);
  });
});

describe('quick action storage', () => {
  it('returns defaults when nothing is stored', () => {
    const loaded = loadQuickActions();
    expect(loaded.stored).toBe(false);
    expect(loaded.actions).toEqual(defaultQuickActions());
  });

  it('persists, round-trips, and keeps key combos before templates', () => {
    const actions: QuickAction[] = [
      { id: 't-1', kind: 'template', label: '继续', content: '继续' },
      {
        id: 'k-1',
        kind: 'key',
        key: 'p',
        modifiers: ['primary', 'shift'],
        label: '命令面板',
      },
    ];
    expect(persistQuickActions(actions)).toBe(true);
    const loaded = loadQuickActions();
    expect(loaded.stored).toBe(true);
    expect(loaded.actions.map((a) => a.id)).toEqual(['k-1', 't-1']);
    clearQuickActions();
    expect(loadQuickActions().stored).toBe(false);
  });

  it('treats an explicitly stored empty list as empty instead of re-seeding defaults', () => {
    stored({ version: 1, actions: [] });
    expect(loadQuickActions()).toEqual({ actions: [], stored: true });
  });

  it('drops corrupt or duplicate entries without discarding valid ones', () => {
    stored({
      version: 1,
      actions: [
        { id: 'good', kind: 'key', key: 'f5', modifiers: ['control', 'alt'] },
        { id: 'bad-key', kind: 'key', key: 'nope', modifiers: [] },
        { id: 'bad-mods', kind: 'key', key: 'enter', modifiers: ['shift', 'shift'] },
        { id: 'bad-template', kind: 'template', label: 'x', content: '' },
        { id: 'good', kind: 'key', key: 'enter', modifiers: [] },
        {
          id: 'long-label',
          kind: 'template',
          label: 'x'.repeat(25),
          content: 'payload',
        },
        {
          id: 'good-template',
          kind: 'template',
          label: '继续',
          content: '这是一段内容',
        },
      ],
    });
    const loaded = loadQuickActions();
    expect(loaded.stored).toBe(true);
    expect(loaded.actions.map((a) => a.id)).toEqual(['good', 'good-template']);
    if (loaded.actions[0].kind === 'key') {
      expect(loaded.actions[0].key).toBe('f5');
      expect(loaded.actions[0].modifiers).toEqual(['control', 'alt']);
    }
  });

  it('recovers defaults when every stored entry is invalid or the shape is wrong', () => {
    stored({ version: 1, actions: [{ id: 'bad', kind: 'key', key: 42 }] });
    expect(loadQuickActions().stored).toBe(false);
    stored({ version: 2, actions: [] });
    expect(loadQuickActions().stored).toBe(false);
    storage.setItem(QUICK_ACTIONS_KEY, '{not json');
    expect(loadQuickActions().stored).toBe(false);
  });

  it('clamps persisted lists to the action cap and reports storage failures', () => {
    const many: QuickAction[] = [];
    for (let i = 0; i < QUICK_ACTIONS_MAX + 5; i++) {
      many.push({ id: 'k-' + i, kind: 'key', key: 'enter', modifiers: [] });
    }
    persistQuickActions(many);
    expect(loadQuickActions().actions.length).toBe(QUICK_ACTIONS_MAX);

    storage.failWrites = true;
    expect(persistQuickActions(normalizeQuickActionOrder(many.slice(0, 2)))).toBe(false);
  });

  it('accepts template content up to the documented limit', () => {
    const content = 'a'.repeat(QUICK_CONTENT_MAX);
    stored({
      version: 1,
      actions: [{ id: 'max', kind: 'template', label: '最大', content }],
    });
    const loaded = loadQuickActions();
    expect(loaded.actions.length).toBe(1);
    if (loaded.actions[0].kind === 'template') {
      expect(resolveQuickText(loaded.actions[0].content, 'zh')).toBe(content);
    }
  });
});
