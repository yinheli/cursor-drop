import { describe, expect, it } from 'bun:test';

import { en, zh } from '../src/i18n/messages';
import { SITE } from '../src/data/site';

type Shape = { type: string; keys?: string[]; children?: Record<string, Shape> };
function shapeOf(value: unknown): Shape {
  if (Array.isArray(value)) {
    return { type: 'array', children: value.length ? { '0': shapeOf(value[0]) } : {} };
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    return {
      type: 'object',
      keys: entries.map(([k]) => k).sort(),
      children: Object.fromEntries(entries.map(([k, v]) => [k, shapeOf(v)])),
    };
  }
  return { type: typeof value };
}
function leaves(value: unknown, prefix = ''): Array<[string, string]> {
  if (typeof value === 'string') return [[prefix, value]];
  if (Array.isArray(value)) return value.flatMap((item, i) => leaves(item, `${prefix}[${i}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
  }
  return [[prefix, String(value)]];
}

describe('site i18n messages', () => {
  it('keeps zh and en shapes and non-empty leaves in parity', () => {
    expect(shapeOf(en)).toEqual(shapeOf(zh));
    const enLeaves = Object.fromEntries(leaves(en));
    const optionalEmpty = new Set(['common.brandSecondary']);
    for (const [path, text] of leaves(zh)) {
      if (optionalEmpty.has(path)) continue;
      expect(text.trim().length, `zh:${path}`).toBeGreaterThan(0);
      expect((enLeaves[path] ?? '').trim().length, `en:${path}`).toBeGreaterThan(0);
    }
  });

  it('keeps English copy free of Chinese except intentional language labels', () => {
    const allowed = new Set(['common.langZh', 'common.switchToChinese']);
    for (const [path, text] of leaves(en)) {
      if (allowed.has(path)) continue;
      expect(/[\u3400-\u9fff]/.test(text), `${path}: ${text}`).toBe(false);
    }
  });

  it('keeps home feature detail lists aligned and FAQ at 14 items per language', () => {
    expect(zh.faq.items).toHaveLength(14);
    expect(en.faq.items).toHaveLength(14);
    for (const section of ['drop', 'pad', 'keys', 'agents', 'windows', 'stay', 'stats'] as const) {
      expect(en.home[section].details.length, section).toBe(zh.home[section].details.length);
    }
    expect(zh.promptPage.colField).not.toBe(en.promptPage.colField);
  });

  it('keeps downloads and facts centralized in data/site', () => {
    expect(SITE.downloads.macos).toMatch(
      /\/releases\/download\/v\d+\.\d+\.\d+\/CursorDrop_\d+\.\d+\.\d+_universal\.dmg$/,
    );
    expect(SITE.downloads.windows).toMatch(
      /\/releases\/download\/v\d+\.\d+\.\d+\/cursordrop_\d+\.\d+\.\d+_x64_en-US\.msi$/,
    );
    expect(zh.home.download.mac).toContain('macOS');
    expect(en.home.download.mac).toContain('macOS');
  });
});
