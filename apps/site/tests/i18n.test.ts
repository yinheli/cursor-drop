import { describe, expect, it } from 'bun:test';

import { messages } from '../src/i18n/messages';

function shapeOf(value: unknown): unknown {
  if (typeof value === 'string') return 'string';
  if (Array.isArray(value)) return value.map(shapeOf);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, shapeOf(item)]),
    );
  }
  return typeof value;
}

function stringLeaves(value: unknown, path = ''): Array<[string, string]> {
  if (typeof value === 'string') return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((item, index) => stringLeaves(item, `${path}[${index}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, item]) =>
      stringLeaves(item, path ? `${path}.${key}` : key),
    );
  }
  return [];
}

describe('site i18n messages', () => {
  it('keeps zh and en shapes and non-empty leaves in parity', () => {
    expect(shapeOf(messages.en)).toEqual(shapeOf(messages.zh));
    for (const lang of ['zh', 'en'] as const) {
      for (const [path, text] of stringLeaves(messages[lang])) {
        if (path === 'common.brandSecondary') continue;
        expect(text.trim().length, `${lang}:${path}`).toBeGreaterThan(0);
      }
    }
  });

  it('keeps all English copy translated except intentional Chinese language-toggle labels', () => {
    const intentional = new Set(['common.langZh', 'common.switchToChinese']);
    for (const [path, text] of stringLeaves(messages.en)) {
      if (intentional.has(path)) continue;
      expect(/[\u3400-\u9fff]/.test(text), `${path}: ${text}`).toBe(false);
    }
  });

  it('keeps localized IME examples and demo samples aligned across languages', () => {
    expect(messages.en.ime.examples.map((item) => item.id)).toEqual(
      messages.zh.ime.examples.map((item) => item.id),
    );
    expect(messages.zh.demo.samples).toHaveLength(3);
    expect(messages.en.demo.samples).toHaveLength(3);
    expect(messages.zh.honest.rows.map((row) => row.tone)).toEqual(
      messages.en.honest.rows.map((row) => row.tone),
    );
  });
});
