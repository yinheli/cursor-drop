/// <reference types="bun" />
import { afterAll, beforeEach, describe, expect, it } from 'bun:test';

import { SoundKit, type SoundProfile } from './sounds';

interface FakeGainParam {
  value: number;
  setTargetAtTime(value: number, startTime: number, timeConstant: number): void;
}

interface FakeGainNode {
  gain: FakeGainParam;
  connect(destination: unknown): unknown;
}

class FakeAudioContext {
  state = 'running';
  currentTime = 0;
  sampleRate = 44100;
  destination = {};
  gains: FakeGainNode[] = [];

  createGain(): FakeGainNode {
    const node: FakeGainNode = {
      gain: {
        value: 0,
        setTargetAtTime(value: number) {
          this.value = value;
        },
      },
      connect: (destination) => destination,
    };
    this.gains.push(node);
    return node;
  }

  createDynamicsCompressor(): Record<string, unknown> {
    return {
      threshold: { value: 0 },
      knee: { value: 0 },
      ratio: { value: 0 },
      attack: { value: 0 },
      release: { value: 0 },
      connect: (destination: unknown) => destination,
    };
  }

  createBuffer(_channels: number, length: number, sampleRate: number) {
    const data = new Float32Array(length);
    return {
      sampleRate,
      getChannelData: () => data,
    };
  }

  createBufferSource(): Record<string, unknown> {
    return {
      buffer: null,
      playbackRate: { value: 1 },
      connect: (destination: unknown) => destination,
      start: () => {},
    };
  }
}

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalPerformance = Object.getOwnPropertyDescriptor(globalThis, 'performance');
let currentAudio: FakeAudioContext | null = null;

beforeEach(() => {
  currentAudio = null;
  class TestAudioContext extends FakeAudioContext {
    constructor() {
      super();
      currentAudio = this;
    }
  }
  (globalThis as unknown as { window: unknown }).window = { AudioContext: TestAudioContext };
  Object.defineProperty(globalThis, 'performance', {
    value: { now: () => 1000 },
    configurable: true,
  });
});

afterAll(() => {
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else delete (globalThis as unknown as { window?: unknown }).window;
  if (originalPerformance) {
    Object.defineProperty(globalThis, 'performance', originalPerformance);
  }
});

describe('control feedback calibration', () => {
  it('keeps tick gain per profile near tap/send and below the delivered cue', () => {
    const expected: Record<SoundProfile, number> = {
      jian: 0.24,
      night: 0.09,
      dispatch: 0.19,
      flow: 0.21,
      desk: 0.14,
    };
    for (const profile of Object.keys(expected) as SoundProfile[]) {
      const kit = SoundKit.create(profile);
      kit.tick(1, { on: true, level: 0.35 });
      const tickGain = currentAudio?.gains[1]?.gain.value;
      expect(tickGain).toBe(expected[profile]);
      expect(tickGain).toBeLessThan(0.25);
    }
  });

  it('makes wheel ticks quieter than touchpad and selection ticks', () => {
    for (const profile of ['jian', 'night', 'dispatch', 'flow', 'desk'] as SoundProfile[]) {
      const controlKit = SoundKit.create(profile);
      controlKit.tick(1, { on: true, level: 0.35 });
      const controlGain = currentAudio?.gains[1]?.gain.value ?? 0;

      const wheelKit = SoundKit.create(profile);
      wheelKit.tick(1, { on: true, level: 0.35 }, 'wheel');
      const wheelGain = currentAudio?.gains[1]?.gain.value ?? 0;

      expect(wheelGain).toBeCloseTo(controlGain * 0.7, 6);
      expect(wheelGain).toBeLessThan(controlGain);
    }
  });
});
