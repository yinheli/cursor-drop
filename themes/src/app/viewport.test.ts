import { describe, expect, test } from 'bun:test';

import { COMPOSER_MIN_MAX_HEIGHT, composerMaxHeight, preventPageZoom } from './viewport';

describe('composerMaxHeight', () => {
  test('uses 80% of the visible viewport height', () => {
    expect(composerMaxHeight(844)).toBe(675);
    expect(composerMaxHeight(390)).toBe(312);
  });

  test('never drops below the minimum editor height or above 80%', () => {
    expect(composerMaxHeight(100)).toBe(COMPOSER_MIN_MAX_HEIGHT);
    expect(composerMaxHeight(1)).toBe(COMPOSER_MIN_MAX_HEIGHT);
    expect(composerMaxHeight(0)).toBe(COMPOSER_MIN_MAX_HEIGHT);
  });
});

describe('preventPageZoom', () => {
  test('blocks Safari page gesture events and cleans up', () => {
    const listeners = new Map<string, EventListenerOrEventListenerObject>();
    const options: AddEventListenerOptions[] = [];
    const target = {
      addEventListener(type: string, listener: EventListenerOrEventListenerObject, opts?: AddEventListenerOptions) {
        listeners.set(type, listener);
        if (opts) options.push(opts);
      },
      removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
        if (listeners.get(type) === listener) listeners.delete(type);
      },
    } as unknown as Parameters<typeof preventPageZoom>[0];

    const cleanup = preventPageZoom(target);
    expect([...listeners.keys()].sort()).toEqual(['gesturechange', 'gestureend', 'gesturestart']);
    expect(options.every((opts) => opts.passive === false)).toBe(true);

    let prevented = false;
    for (const listener of listeners.values()) {
      (listener as EventListener)({ preventDefault: () => { prevented = true; } } as unknown as Event);
    }
    expect(prevented).toBe(true);

    cleanup();
    expect(listeners.size).toBe(0);
  });
});
