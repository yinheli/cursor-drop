import { describe, expect, it } from 'bun:test';

import { loadSiteContent } from '../scripts/lib/site-content';
import { SITE } from '../src/data/site';

describe('site content contract', () => {
  const content = loadSiteContent();

  it('loads the five built-in themes with a default', () => {
    expect(content.themes).toHaveLength(5);
    expect(content.defaultThemeId).toBe('yehang');
    expect(content.themes.find((theme) => theme.isDefault)?.name.zh).toBe('夜航');
    expect(content.themes.filter((theme) => theme.featured).map((theme) => theme.id)).toEqual([
      'yehang',
    ]);
    for (const theme of content.themes) {
      expect(theme.previewUrl).toBe(`./themes/${theme.id}/preview.png`);
      expect(theme.previewWidth).toBeGreaterThan(0);
      expect(theme.previewHeight).toBeGreaterThan(0);
    }
  });

  it('keeps the English prompt self-contained and in sync with the schema', () => {
    const prompt = content.prompt;
    expect(prompt.charCount).toBeGreaterThan(10000);
    expect(prompt.text).toContain('manifest.json');
    expect(prompt.text).not.toContain('local/');
    expect(prompt.text).not.toContain('apps/site');
    expect(content.schemaRows.length).toBeGreaterThanOrEqual(12);
    for (const row of content.schemaRows) {
      expect(row.constraint.zh.length).toBeGreaterThan(0);
      expect(row.constraint.en.length).toBeGreaterThan(0);
      expect(row.note.zh.length).toBeGreaterThan(0);
      expect(row.note.en.length).toBeGreaterThan(0);
    }
  });

  it('keeps the English prompt free of banned phrasing and repo-only paths', () => {
    const prompt = content.prompt.text;
    expect(prompt).not.toContain('input board');
    expect(prompt).not.toContain('whisper');
    expect(prompt).not.toContain('only text');
    expect(prompt).not.toContain('not yet released');
    expect(prompt.toLowerCase()).toContain('phone');
    expect(prompt.toLowerCase()).toContain('voice');
  });

  it('serializes public metadata without local file paths', () => {
    const parsed = JSON.parse(content.themesJson) as {
      defaultTheme: string;
      themes: Array<{ id: string }>;
    };
    expect(parsed.defaultTheme).toBe('yehang');
    expect(parsed.themes.map((theme) => theme.id)).toContain('jian');
    expect(content.themesJson).not.toContain('previewFile');
    expect(content.themesJson).not.toContain('/themes/');
  });

  it('infers release download URLs and Homebrew tap from repo layout and CI', () => {
    expect(SITE.downloads.macos).toBe(
      'https://github.com/yinheli/cursor-drop/releases/download/v0.1.2/CursorDrop_0.1.2_universal.dmg',
    );
    expect(SITE.downloads.windows).toBe(
      'https://github.com/yinheli/cursor-drop/releases/download/v0.1.2/cursordrop_0.1.2_x64_en-US.msi',
    );
    expect(SITE.downloads.brew).toBe(
      'brew tap yinheli/cursor-drop && brew install --cask cursordrop',
    );
    expect(SITE.features.homebrew).toBe(false);
  });
});
