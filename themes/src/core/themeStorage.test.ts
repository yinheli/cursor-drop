/// <reference types="bun" />
import { afterAll, beforeEach, describe, expect, it } from 'bun:test';

import {
  MAX_DRAFT_LENGTH,
  consumeThemeSwitchFlag,
  loadDraft,
  markThemeSwitch,
  saveDraft,
} from './themeStorage';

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

let localStorage = new MemoryStorage();
let sessionStorage = new MemoryStorage();
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');

beforeEach(() => {
  localStorage = new MemoryStorage();
  sessionStorage = new MemoryStorage();
  (globalThis as unknown as { window: unknown }).window = { localStorage, sessionStorage };
});

afterAll(() => {
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else delete (globalThis as unknown as { window?: unknown }).window;
});

describe('draft storage', () => {
  it('round-trips a non-empty draft and clears the key for empty text', () => {
    expect(loadDraft()).toBe('');
    saveDraft('hello\nworld');
    expect(localStorage.getItem('cursordrop.draft')).toBe('hello\nworld');
    expect(loadDraft()).toBe('hello\nworld');

    saveDraft('');
    expect(localStorage.getItem('cursordrop.draft')).toBeNull();
    expect(loadDraft()).toBe('');
  });

  it('drops stale drafts when the new text is too large or cannot be written', () => {
    saveDraft('stale');
    saveDraft('x'.repeat(MAX_DRAFT_LENGTH + 1));
    expect(loadDraft()).toBe('');

    saveDraft('stale again');
    localStorage.failWrites = true;
    saveDraft('newer text');
    expect(loadDraft()).toBe('');
  });

  it('still reads safely when storage access throws', () => {
    const original = localStorage;
    const broken = {
      ...original,
      getItem(): string | null {
        throw new Error('SecurityError');
      },
    };
    (globalThis as unknown as { window: { localStorage: unknown } }).window.localStorage = broken;
    expect(loadDraft()).toBe('');
    expect(() => saveDraft('text')).not.toThrow();
  });
});

describe('theme switch flag', () => {
  it('marks the switch and consumes the flag once', () => {
    expect(consumeThemeSwitchFlag()).toBe(false);
    markThemeSwitch();
    expect(sessionStorage.getItem('cursordrop.themeSwitch')).toBe('1');
    expect(consumeThemeSwitchFlag()).toBe(true);
    expect(consumeThemeSwitchFlag()).toBe(false);
    expect(sessionStorage.getItem('cursordrop.themeSwitch')).toBeNull();
  });
});
