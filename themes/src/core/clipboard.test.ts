/// <reference types="bun" />
import { afterEach, describe, expect, test } from 'bun:test';

import { copyText } from './clipboard';

const globals = globalThis as unknown as Record<string, unknown>;
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');

function setGlobal(key: string, value: unknown): void {
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
}

afterEach(() => {
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
  else delete globals.navigator;
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
  else delete globals.document;
});

function installFallback(exec: () => boolean) {
  let activeElement: Record<string, unknown> | null = null;
  const stats = { appended: 0, removed: 0, focusCalls: 0, selectionRestores: 0 };
  let doc: Record<string, unknown>;
  const focused = {
    isConnected: true,
    focus() {
      stats.focusCalls += 1;
      activeElement = focused;
    },
  };
  const textarea = {
    style: {} as Record<string, string>,
    value: '',
    isConnected: true,
    setAttribute() {},
    select() {
      activeElement = textarea;
      doc.activeElement = textarea;
    },
    setSelectionRange() {},
    remove() {
      stats.removed += 1;
      textarea.isConnected = false;
      if (activeElement === textarea) activeElement = null;
    },
  };
  const selection = {
    rangeCount: 0,
    getRangeAt() {
      return {};
    },
    removeAllRanges() {},
    addRange() {
      stats.selectionRestores += 1;
    },
  };
  doc = {
    activeElement: focused,
    getSelection() {
      return selection;
    },
    createElement() {
      return textarea;
    },
    body: {
      appendChild() {
        stats.appended += 1;
      },
    },
    execCommand() {
      return exec();
    },
  };
  setGlobal('navigator', {});
  setGlobal('document', doc);
  return stats;
}

describe('copyText', () => {
  test('uses navigator.clipboard when available', async () => {
    let copied = '';
    setGlobal('navigator', {
      clipboard: {
        async writeText(text: string) {
          copied = text;
        },
      },
    });
    expect(await copyText('hello')).toBe(true);
    expect(copied).toBe('hello');
  });

  test('falls back to a hidden textarea and restores focus and selection', async () => {
    const stats = installFallback(() => true);
    expect(await copyText('hello')).toBe(true);
    expect(stats.appended).toBe(1);
    expect(stats.removed).toBe(1);
    expect(stats.focusCalls).toBe(1);
  });

  test('falls back when navigator.clipboard rejects', async () => {
    const stats = installFallback(() => true);
    setGlobal('navigator', {
      clipboard: {
        writeText: async () => {
          throw new Error('denied');
        },
      },
    });
    expect(await copyText('hello')).toBe(true);
    expect(stats.appended).toBe(1);
    expect(stats.removed).toBe(1);
    expect(stats.focusCalls).toBe(1);
  });

  test('still removes the textarea and restores focus when copy throws', async () => {
    const stats = installFallback(() => {
      throw new Error('copy blocked');
    });
    expect(await copyText('secret text')).toBe(false);
    expect(stats.appended).toBe(1);
    expect(stats.removed).toBe(1);
    expect(stats.focusCalls).toBe(1);
  });
});
