import { messages } from '../i18n/messages';
import type { Lang } from '../types';

export interface VolumeReading {
  value: number;
  word: string;
  state: string;
  loud: boolean;
}

export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

export function describeVolume(input: number, lang: Lang = 'zh'): VolumeReading {
  const value = clampVolume(input);
  const copy = messages[lang].why.volume;
  const word =
    value <= 15
      ? copy.words.whisper
      : value <= 42
        ? copy.words.soft
        : value <= 72
          ? copy.words.normal
          : copy.words.outLoud;
  const state =
    value <= 25
      ? copy.states.quiet
      : value <= 42
        ? copy.states.light
        : value <= 72
          ? copy.states.looks
          : copy.states.awake;
  return { value, word, state, loud: value > 42 };
}

export const VOLUME_BAR_COUNT = 42;

export function volumeBarLevel(index: number, input: number): number {
  const value = clampVolume(input);
  const wave =
    Math.abs(Math.sin(index * 0.52 + value * 0.06)) * 0.66 +
    Math.abs(Math.sin(index * 0.17 + 1.2)) * 0.34;
  const level = 4 + Math.pow(value / 100, 0.72) * 92 * wave;
  return Math.max(4, Math.min(100, level));
}

export function volumeBarOpacity(input: number): number {
  const value = clampVolume(input);
  return 0.32 + Math.min(0.68, value / 100 + 0.15);
}
