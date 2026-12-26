/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';

import { isDoubleTap, type TapSample } from './doubleTap';

function tap(overrides: Partial<TapSample> = {}): TapSample {
  return { id: 'm1', time: 1000, x: 100, y: 200, ...overrides };
}

describe('isDoubleTap', () => {
  test('accepts a second tap on the same item within the window and slop', () => {
    expect(isDoubleTap(tap(), tap({ time: 1250, x: 112, y: 204 }))).toBe(true);
    expect(isDoubleTap(tap(), tap({ time: 1340 }))).toBe(true);
  });

  test('rejects slow, distant, reversed or cross-item taps', () => {
    expect(isDoubleTap(null, tap())).toBe(false);
    expect(isDoubleTap(tap(), tap({ time: 1400 }))).toBe(false);
    expect(isDoubleTap(tap(), tap({ time: 1000 }))).toBe(true);
    expect(isDoubleTap(tap(), tap({ time: 900 }))).toBe(false);
    expect(isDoubleTap(tap(), tap({ time: 1100, x: 140 }))).toBe(false);
    expect(isDoubleTap(tap(), tap({ time: 1100, id: 'm2' }))).toBe(false);
  });

  test('honours overridden thresholds', () => {
    expect(isDoubleTap(tap(), tap({ time: 1500 }), 600)).toBe(true);
    expect(isDoubleTap(tap(), tap({ time: 1100, x: 130 }), 340, 40)).toBe(true);
  });
});
