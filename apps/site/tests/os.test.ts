import { describe, expect, it } from 'bun:test';

import { OS_NOTE_TEXT, detectOs } from '../src/lib/os';

describe('OS detection', () => {
  it('detects desktop macOS and Windows', () => {
    expect(detectOs('macOS', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('mac');
    expect(detectOs('Windows', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows');
    expect(detectOs('', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows');
  });

  it('does not treat phones as a desktop Mac', () => {
    expect(detectOs('iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe(
      'other',
    );
    expect(detectOs('Android', 'Mozilla/5.0 (Linux; Android 14)')).toBe('other');
  });

  it('returns localized copy for each OS', () => {
    expect(detectOs('Linux x86_64', 'Mozilla/5.0 (X11; Linux x86_64)')).toBe('other');
    expect(OS_NOTE_TEXT.zh.other).toBe('请选择 macOS 或 Windows 版本');
    expect(OS_NOTE_TEXT.zh.mac).toContain('macOS');
    expect(OS_NOTE_TEXT.zh.windows).toContain('Windows');
    expect(OS_NOTE_TEXT.en.other).toBe('Choose the macOS or Windows build');
    expect(OS_NOTE_TEXT.en.mac).toContain('macOS');
    expect(OS_NOTE_TEXT.en.windows).toContain('Windows');
  });
});
