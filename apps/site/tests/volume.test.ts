import { describe, expect, it } from 'bun:test';

import {
  VOLUME_BAR_COUNT,
  clampVolume,
  describeVolume,
  volumeBarLevel,
  volumeBarOpacity,
} from '../src/lib/volume';

describe('volume helper', () => {
  it('clamps and rounds values into 0–100', () => {
    expect(clampVolume(-5)).toBe(0);
    expect(clampVolume(120)).toBe(100);
    expect(clampVolume(Number.NaN)).toBe(0);
    expect(clampVolume(37.6)).toBe(38);
  });

  it('describes whisper/quiet/normal/loud bands', () => {
    expect(describeVolume(12)).toEqual({
      value: 12,
      word: '耳语',
      state: '房间：安静，听写照样听得清',
      loud: false,
    });
    expect(describeVolume(30).word).toBe('轻声');
    expect(describeVolume(50).loud).toBe(true);
    expect(describeVolume(90).word).toBe('放开说');
  });

  it('keeps the 42 illustrative bars inside the visual range', () => {
    expect(VOLUME_BAR_COUNT).toBe(42);
    for (let index = 0; index < VOLUME_BAR_COUNT; index++) {
      for (const value of [0, 12, 50, 100]) {
        const level = volumeBarLevel(index, value);
        expect(level).toBeGreaterThanOrEqual(4);
        expect(level).toBeLessThanOrEqual(100);
      }
    }
    expect(volumeBarOpacity(100)).toBeLessThanOrEqual(1);
    expect(volumeBarOpacity(0)).toBeGreaterThanOrEqual(0.32);
  });
});
