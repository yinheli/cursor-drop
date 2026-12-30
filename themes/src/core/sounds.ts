export type SoundKind = 'tap' | 'send' | 'delivered' | 'failed';
export type SoundProfile = 'jian' | 'night' | 'dispatch' | 'flow' | 'desk';

export interface SoundSettings {
  on: boolean;
  level: number;
}

export function clamp01(n: unknown): number {
  const value = Number(n);
  if (!Number.isFinite(value)) return 0.35;
  return Math.min(1, Math.max(0.05, value));
}

interface ToneOptions {
  f?: number;
  to?: number;
  d?: number;
  type?: OscillatorType;
  g?: number;
  at?: number;
}

interface NoiseOptions {
  d?: number;
  f?: number;
  to?: number;
  type?: BiquadFilterType;
  q?: number;
  g?: number;
  at?: number;
}

type SoundProfileFn = (kind: SoundKind, ctx: AudioContext, out: AudioNode) => void;

export const SoundKit = (() => {
  function tone(ctx: AudioContext, out: AudioNode, o: ToneOptions): void {
    const t = ctx.currentTime + 0.006 + (o.at || 0);
    const dur = o.d || 0.08;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(Math.max(30, o.f || 440), t);
    if (o.to && o.to !== o.f) osc.frequency.exponentialRampToValueAtTime(Math.max(30, o.to), t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.0002, o.g == null ? 0.2 : o.g),
      t + Math.min(0.012, dur * 0.3),
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(out);
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {}
    };
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  function noise(ctx: AudioContext, out: AudioNode, o: NoiseOptions): void {
    const t = ctx.currentTime + 0.006 + (o.at || 0);
    const dur = o.d || 0.04;
    const src = ctx.createBufferSource();
    const len = Math.max(1, Math.floor(ctx.sampleRate * Math.min(0.25, dur + 0.02)));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = o.type || 'bandpass';
    filter.frequency.setValueAtTime(o.f || 1800, t);
    if (o.to) filter.frequency.exponentialRampToValueAtTime(Math.max(50, o.to), t + dur);
    filter.Q.value = o.q == null ? 0.9 : o.q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.0002, o.g == null ? 0.18 : o.g),
      t + Math.min(0.008, dur * 0.3),
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(gain).connect(out);
    src.onended = () => {
      try {
        src.disconnect();
        filter.disconnect();
        gain.disconnect();
      } catch {}
    };
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  const profiles: Record<SoundProfile, SoundProfileFn> = {
    jian: (kind, ctx, out) => {
      if (kind === 'tap') {
        noise(ctx, out, { d: 0.024, f: 2400, q: 0.8, g: 0.14 });
        tone(ctx, out, { f: 230, to: 165, d: 0.055, type: 'sine', g: 0.2 });
      } else if (kind === 'send') {
        noise(ctx, out, { d: 0.038, f: 1700, g: 0.22 });
        tone(ctx, out, { f: 205, to: 120, d: 0.09, type: 'triangle', g: 0.24 });
        noise(ctx, out, { d: 0.035, f: 760, g: 0.1, at: 0.03 });
      } else if (kind === 'delivered') {
        tone(ctx, out, { f: 245, to: 170, d: 0.13, type: 'triangle', g: 0.28 });
        noise(ctx, out, { d: 0.045, f: 900, g: 0.14 });
        tone(ctx, out, { f: 660, d: 0.1, type: 'sine', g: 0.075, at: 0.065 });
      } else if (kind === 'failed') {
        tone(ctx, out, { f: 145, to: 84, d: 0.18, type: 'sine', g: 0.32 });
        noise(ctx, out, { d: 0.055, f: 320, type: 'lowpass', g: 0.14, at: 0.02 });
      }
    },
    night: (kind, ctx, out) => {
      if (kind === 'tap') {
        tone(ctx, out, { f: 900, to: 700, d: 0.022, type: 'square', g: 0.055 });
        noise(ctx, out, { d: 0.012, f: 3200, g: 0.07 });
      } else if (kind === 'send') {
        tone(ctx, out, { f: 880, to: 620, d: 0.036, type: 'square', g: 0.085 });
        noise(ctx, out, { d: 0.018, f: 2400, g: 0.12 });
      } else if (kind === 'delivered') {
        tone(ctx, out, { f: 520, d: 0.065, type: 'sine', g: 0.16 });
        tone(ctx, out, { f: 780, d: 0.1, type: 'sine', g: 0.125, at: 0.085 });
        noise(ctx, out, { d: 0.018, f: 2800, g: 0.065 });
      } else if (kind === 'failed') {
        tone(ctx, out, { f: 300, to: 214, d: 0.085, type: 'sawtooth', g: 0.072 });
        tone(ctx, out, { f: 214, to: 160, d: 0.12, type: 'sawtooth', g: 0.064, at: 0.105 });
      }
    },
    dispatch: (kind, ctx, out) => {
      if (kind === 'tap') {
        noise(ctx, out, { d: 0.032, f: 1500, q: 1, g: 0.18 });
        tone(ctx, out, { f: 190, to: 140, d: 0.05, type: 'triangle', g: 0.22 });
      } else if (kind === 'send') {
        noise(ctx, out, { d: 0.085, f: 1400, to: 720, q: 0.8, g: 0.22 });
        tone(ctx, out, { f: 280, to: 170, d: 0.05, type: 'triangle', g: 0.18 });
      } else if (kind === 'delivered') {
        tone(ctx, out, { f: 170, to: 72, d: 0.14, type: 'triangle', g: 0.44 });
        noise(ctx, out, { d: 0.045, f: 540, type: 'lowpass', g: 0.24 });
        tone(ctx, out, { f: 1318, d: 0.1, type: 'sine', g: 0.09, at: 0.085 });
      } else if (kind === 'failed') {
        tone(ctx, out, { f: 112, to: 66, d: 0.16, type: 'triangle', g: 0.38 });
        noise(ctx, out, { d: 0.07, f: 300, type: 'lowpass', g: 0.18, at: 0.02 });
      }
    },
    flow: (kind, ctx, out) => {
      if (kind === 'tap') {
        tone(ctx, out, { f: 680, to: 820, d: 0.06, type: 'sine', g: 0.18 });
      } else if (kind === 'send') {
        tone(ctx, out, { f: 520, to: 760, d: 0.12, type: 'sine', g: 0.2 });
        tone(ctx, out, { f: 1040, d: 0.1, type: 'sine', g: 0.05, at: 0.02 });
      } else if (kind === 'delivered') {
        tone(ctx, out, { f: 640, to: 880, d: 0.12, type: 'sine', g: 0.2 });
        tone(ctx, out, { f: 988, d: 0.16, type: 'sine', g: 0.09, at: 0.09 });
        noise(ctx, out, { d: 0.05, f: 2300, g: 0.045 });
      } else if (kind === 'failed') {
        tone(ctx, out, { f: 360, to: 220, d: 0.2, type: 'sine', g: 0.26 });
      }
    },
    desk: (kind, ctx, out) => {
      if (kind === 'tap') {
        noise(ctx, out, { d: 0.018, f: 3200, g: 0.14 });
        tone(ctx, out, { f: 260, to: 160, d: 0.03, type: 'triangle', g: 0.2 });
      } else if (kind === 'send') {
        noise(ctx, out, { d: 0.025, f: 2100, g: 0.26 });
        tone(ctx, out, { f: 200, to: 110, d: 0.035, type: 'triangle', g: 0.34 });
        noise(ctx, out, { d: 0.02, f: 1400, g: 0.14, at: 0.028 });
      } else if (kind === 'delivered') {
        noise(ctx, out, { d: 0.02, f: 2600, g: 0.16 });
        tone(ctx, out, { f: 740, d: 0.055, type: 'sine', g: 0.2, at: 0.035 });
        tone(ctx, out, { f: 740, d: 0.055, type: 'sine', g: 0.14, at: 0.115 });
      } else if (kind === 'failed') {
        tone(ctx, out, { f: 170, to: 120, d: 0.24, type: 'triangle', g: 0.3 });
        noise(ctx, out, { d: 0.05, f: 500, type: 'lowpass', g: 0.12 });
      }
    },
  };

  // Tick is shared across profiles, so its loudness is calibrated per profile:
  // close to that profile's tap/send cue and clearly below delivered. Control
  // feedback repeats rapidly during wheel and touchpad gestures.
  const tickGains: Record<SoundProfile, number> = {
    jian: 0.24,
    night: 0.09,
    dispatch: 0.19,
    flow: 0.21,
    desk: 0.14,
  };

  // Wheel detents arrive as a sustained stream, so they sit one step below
  // touchpad clicks and selection feedback.
  const WHEEL_TICK_SCALE = 0.7;

  interface SoundKitPlayer {
    play(kind: SoundKind, settings: SoundSettings): void;
    tick(direction: 1 | -1, settings: SoundSettings, surface?: 'control' | 'wheel'): void;
  }

  function create(profileName: SoundProfile): SoundKitPlayer {
    const profileKey: SoundProfile = profiles[profileName] ? profileName : 'night';
    const profile = profiles[profileKey];
    const tickGain = tickGains[profileKey];
    let ctx: AudioContext | null = null;
    let master: GainNode | null = null;
    let tickBuffer: AudioBuffer | null = null;
    let lastTickAt = 0;
    let playToken = 0;

    function ensure(): AudioContext | null {
      if (ctx) return ctx;
      const w = window as typeof window & { webkitAudioContext?: typeof AudioContext };
      const AC = window.AudioContext || w.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.32;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.knee.value = 4;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.12;
      master.connect(limiter);
      limiter.connect(ctx.destination);
      return ctx;
    }

    function applyLevel(level: number): void {
      if (!ctx || !master) return;
      const value = 0.06 + clamp01(level) * 0.8;
      master.gain.setTargetAtTime(value, ctx.currentTime, 0.015);
    }

    function play(kind: SoundKind, settings: SoundSettings): void {
      if (!settings || !settings.on) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const c = ensure();
        if (!c) return;
        const token = ++playToken;
        if (c.state === 'suspended') {
          const requestedAt =
            typeof performance !== 'undefined' ? performance.now() : Date.now();
          void c
            .resume()
            .then(() => {
              if (token !== playToken || c.state !== 'running' || !master) return;
              if (!settings.on) return;
              if (typeof document !== 'undefined' && document.hidden) return;
              const now =
                typeof performance !== 'undefined' ? performance.now() : Date.now();
              if (now - requestedAt > 1000) return;
              applyLevel(settings.level);
              profile(kind, c, master);
            })
            .catch(() => {});
          return;
        }
        applyLevel(settings.level);
        if (master) profile(kind, c, master);
      } catch {}
    }

    function ensureTickBuffer(c: AudioContext): AudioBuffer {
      if (tickBuffer) return tickBuffer;
      const duration = 0.036;
      const rate = c.sampleRate;
      const length = Math.max(1, Math.floor(rate * duration));
      const buffer = c.createBuffer(1, length, rate);
      const data = buffer.getChannelData(0);
      const partials = [
        { freq: 4300, drop: 700, tau: 0.0018, gain: 0.22 },
        { freq: 2850, drop: 420, tau: 0.0032, gain: 0.36 },
        { freq: 1750, drop: 240, tau: 0.006, gain: 0.34 },
        { freq: 760, drop: 90, tau: 0.011, gain: 0.13 },
      ];
      const phases = new Array<number>(partials.length).fill(0);
      let peak = 0;
      for (let i = 0; i < length; i++) {
        const t = i / rate;
        const progress = i / length;
        const attack = Math.min(1, t / 0.00035);
        const tail = Math.min(1, (length - 1 - i) / (rate * 0.003));
        let sample = 0;
        for (let p = 0; p < partials.length; p++) {
          const partial = partials[p];
          sample += Math.sin(phases[p]) * Math.exp(-t / partial.tau) * partial.gain;
          const freq = partial.freq - partial.drop * progress;
          phases[p] += (Math.PI * 2 * freq) / rate;
        }
        sample *= attack * tail;
        data[i] = sample;
        if (Math.abs(sample) > peak) peak = Math.abs(sample);
      }
      if (peak > 0) {
        const normal = 0.86 / peak;
        for (let i = 0; i < length; i++) data[i] *= normal;
      }
      tickBuffer = buffer;
      return buffer;
    }

    function tick(
      direction: 1 | -1,
      settings: SoundSettings,
      surface: 'control' | 'wheel' = 'control',
    ): void {
      if (!settings || !settings.on) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const nowMs =
          typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (nowMs - lastTickAt < 45) return;
        const c = ensure();
        if (!c) return;
        if (c.state === 'suspended') {
          void c.resume().catch(() => {});
          return;
        }
        lastTickAt = nowMs;
        applyLevel(settings.level);
        if (!master) return;
        const source = c.createBufferSource();
        source.buffer = ensureTickBuffer(c);
        source.playbackRate.value = direction > 0 ? 1 : 0.86;
        const gain = c.createGain();
        gain.gain.value = tickGain * (surface === 'wheel' ? WHEEL_TICK_SCALE : 1);
        source.onended = () => {
          try {
            source.disconnect();
            gain.disconnect();
          } catch {}
        };
        source.connect(gain).connect(master);
        source.start();
      } catch {}
    }

    return { play, tick };
  }

  return { create };
})();

