import { describe, expect, it } from 'bun:test';

import { countChars } from '../src/lib/charCount';
import { getShortThemePrompt, themePromptRawUrl } from '../src/lib/sitePrompt';

describe('text helpers', () => {
  it('counts Unicode code points rather than UTF-16 units', () => {
    expect(countChars('耳语')).toBe(2);
    expect(countChars('hi 👋')).toBe(4);
    expect(countChars('')).toBe(0);
  });
});

describe('short theme prompt', () => {
  it('points at the single raw GitHub prompt file', () => {
    expect(themePromptRawUrl()).toBe(
      'https://raw.githubusercontent.com/yinheli/cursor-drop/main/apps/site/src/content/theme-prompt.md',
    );
  });

  it('builds a compact bilingual prompt that tells the agent to read the URL first', () => {
    const zh = getShortThemePrompt('zh');
    const en = getShortThemePrompt('en');
    expect(zh).toContain(themePromptRawUrl());
    expect(en).toContain(themePromptRawUrl());
    expect(zh.length).toBeLessThan(300);
    expect(en.length).toBeLessThan(400);
    expect(zh).toContain('GitHub');
    expect(zh).toContain('主题');
    expect(en.toLowerCase()).toContain('read');
    expect(en.toLowerCase()).toContain('phone theme');
  });
});
