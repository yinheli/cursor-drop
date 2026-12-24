import { describe, expect, test } from 'bun:test';

import { COMPOSER_MIN_MAX_HEIGHT, composerMaxHeight } from './viewport';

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
