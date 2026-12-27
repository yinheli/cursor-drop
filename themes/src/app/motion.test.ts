import { describe, expect, test } from 'bun:test';

import { expandInsets, type RectOrigin } from './motion';

const origin = (overrides: Partial<RectOrigin> = {}): RectOrigin => ({
  top: 200,
  left: 20,
  width: 300,
  height: 90,
  radius: 12,
  ...overrides,
});

const surface = { top: 0, left: 0, width: 400, height: 800 };

describe('expandInsets', () => {
  test('starts the reveal at the origin rect', () => {
    expect(expandInsets(origin(), surface)).toEqual({
      top: 200,
      right: 80,
      bottom: 510,
      left: 20,
    });
  });

  test('accounts for a surface offset by --app-top', () => {
    expect(expandInsets(origin(), { top: 40, left: 0, width: 400, height: 760 })).toEqual({
      top: 160,
      right: 80,
      bottom: 510,
      left: 20,
    });
  });

  test('clamps an origin rect that hangs past the surface edge', () => {
    expect(expandInsets(origin({ left: -30, top: 750, height: 200 }), surface)).toEqual({
      top: 750,
      right: 130,
      bottom: 0,
      left: 0,
    });
  });

  test('returns null when the origin is outside the surface', () => {
    expect(expandInsets(origin({ top: 820, height: 60 }), surface)).toBeNull();
  });
});

