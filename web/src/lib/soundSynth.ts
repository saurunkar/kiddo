/**
 * WebAudio harmonic additive synthesizer ported from element-friends SoundSynth.kt.
 * Produces warm, calm tactile cues, celebratory bell triads, and a 9.6s pentatonic
 * soft-wrap lullaby with zero external audio dependencies and zero scary buzzers.
 */

type AudioContextCtor = typeof AudioContext;

function resolveAudioContextCtor(): AudioContextCtor | null {
  if (typeof globalThis === 'undefined') {
    return null;
  }
  const g = globalThis as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

export interface SoundSynthService {
  readonly isMuted: boolean;
  toggleMute(): boolean;
  playTap(): void;
  playSuccess(): void;
  playGentleRetry(): void;
  startSoftWrapLullaby(): void;
  stopLullaby(): void;
  playCompletionStamp(): void;
}

class SoundSynthImpl implements SoundSynthService {
  private muted = false;
  private ctx: AudioContext | null = null;
  private lullabyBuffer: AudioBuffer | null = null;
  private lullabySource: AudioBufferSourceNode | null = null;
  private lullabyGain: GainNode | null = null;

  public get isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted) {
      this.stopLullaby();
    }
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) {
      return null;
    }
    const Ctor = resolveAudioContextCtor();
    if (!Ctor) {
      return null;
    }
    try {
      if (!this.ctx || this.ctx.state === 'closed') {
        this.ctx = new Ctor();
        this.lullabyBuffer = null;
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => undefined);
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private playSynthesizedBuffer(
    durationSec: number,
    sampleFn: (t: number, progress: number) => number
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    try {
      const sampleRate = ctx.sampleRate || 22050;
      const numSamples = Math.max(1, Math.floor(sampleRate * durationSec));
      const buffer = ctx.createBuffer(1, numSamples, sampleRate);
      const channel = buffer.getChannelData(0);

      for (let i = 0; i < numSamples; i++) {
        const t = i / sampleRate;
        const progress = i / numSamples;
        const val = sampleFn(t, progress);
        channel[i] = Math.max(-1, Math.min(1, val));
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start();
    } catch {
      // Gracefully ignore autoplay or audio hardware errors.
    }
  }

  /**
   * Tactile high-pitch bubble pop sweep (180Hz -> 650Hz over 120ms).
   */
  public playTap(): void {
    if (this.muted) {
      return;
    }
    const durationSec = 0.12;
    let phase = 0;
    const ctx = this.ensureContext();
    const sr = ctx?.sampleRate ?? 22050;

    this.playSynthesizedBuffer(durationSec, (_t, progress) => {
      const freq = 180 + progress * 470;
      phase += (2 * Math.PI * freq) / sr;
      const env =
        progress < 0.15
          ? progress / 0.15
          : Math.exp(-(progress - 0.15) * 10.0);
      const harmonic = Math.sin(phase) + 0.22 * Math.sin(phase * 2);
      return harmonic * env * 0.28;
    });
  }

  /**
   * Sparkly major triad chime sweep (C5 -> E5 -> G5 -> C6) over 400ms.
   */
  public playSuccess(): void {
    if (this.muted) {
      return;
    }
    this.playSynthesizedBuffer(0.42, (t) => {
      let signal = 0;
      const addBellPartial = (startSec: number, freq: number, decay: number, gain: number) => {
        if (t < startSec) return;
        const dt = t - startSec;
        const env = Math.exp(-dt * decay);
        const wave =
          Math.sin(2 * Math.PI * freq * dt) +
          0.3 * Math.sin(2 * Math.PI * freq * 2 * dt) * Math.exp(-dt * 9.0) +
          0.14 * Math.sin(2 * Math.PI * freq * 3 * dt) * Math.exp(-dt * 13.0);
        signal += wave * env * gain;
      };

      addBellPartial(0.0, 523.25, 8.0, 0.22); // C5
      addBellPartial(0.08, 659.25, 8.0, 0.22); // E5
      addBellPartial(0.16, 783.99, 6.0, 0.22); // G5
      addBellPartial(0.24, 1046.5, 11.0, 0.14); // C6 sparkle
      return signal;
    });
  }

  /**
   * Gentle elastic spring bounce (200Hz -> 160Hz -> 200Hz over 250ms) — never harsh.
   */
  public playGentleRetry(): void {
    if (this.muted) {
      return;
    }
    const ctx = this.ensureContext();
    const sr = ctx?.sampleRate ?? 22050;
    let phase = 0;

    this.playSynthesizedBuffer(0.25, (_t, progress) => {
      const freq = 200 - Math.sin(progress * Math.PI) * 40;
      phase += (2 * Math.PI * freq) / sr;
      const fade = progress > 0.8 ? (1 - progress) / 0.2 : 1.0;
      const wave = Math.sin(phase) + 0.18 * Math.sin(phase * 2);
      return wave * fade * 0.24;
    });
  }

  private buildLullabyBuffer(ctx: AudioContext): AudioBuffer {
    const sampleRate = ctx.sampleRate || 22050;
    const durationSec = 9.6;
    const numSamples = Math.floor(sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, numSamples, sampleRate);
    const data = buffer.getChannelData(0);

    const addNote = (startTime: number, freq: number, duration: number, volume: number) => {
      const startIdx = Math.floor(startTime * sampleRate);
      const noteSamples = Math.floor(duration * sampleRate);
      const attack = 0.04;
      for (let step = 0; step < noteSamples; step++) {
        const idx = startIdx + step;
        if (idx >= numSamples) break;
        const t = step / sampleRate;
        const envelope =
          t < attack ? t / attack : Math.max(0, Math.exp(-(t - attack) * 3.5));
        const signal =
          Math.sin(2 * Math.PI * freq * t) +
          0.3 * Math.sin(2 * Math.PI * freq * 2 * t) * Math.exp(-t * 9.0) +
          0.15 * Math.sin(2 * Math.PI * freq * 3 * t) * Math.exp(-t * 14.0);
        data[idx] += signal * envelope * volume;
      }
    };

    // Bar 1
    addNote(0.0, 523.25, 1.8, 0.08);
    addNote(0.6, 659.25, 1.8, 0.06);
    addNote(1.2, 783.99, 1.8, 0.06);
    addNote(1.8, 880.0, 1.8, 0.06);
    // Bar 2
    addNote(2.4, 1046.5, 2.0, 0.08);
    addNote(3.0, 880.0, 1.8, 0.06);
    addNote(3.6, 783.99, 1.8, 0.06);
    addNote(4.2, 659.25, 1.8, 0.06);
    // Bar 3
    addNote(4.8, 698.46, 1.8, 0.08);
    addNote(5.4, 880.0, 1.8, 0.06);
    addNote(6.0, 1046.5, 1.8, 0.06);
    addNote(6.6, 1174.66, 1.8, 0.06);
    // Bar 4
    addNote(7.2, 783.99, 2.0, 0.08);
    addNote(7.8, 659.25, 1.8, 0.06);
    addNote(8.4, 587.33, 1.8, 0.06);
    addNote(9.0, 523.25, 1.8, 0.06);

    // Warm bass pad accompaniment
    addNote(0.0, 130.81, 2.4, 0.05);
    addNote(2.4, 174.61, 2.4, 0.05);
    addNote(4.8, 196.0, 2.4, 0.05);
    addNote(7.2, 130.81, 2.4, 0.05);

    for (let i = 0; i < numSamples; i++) {
      data[i] = Math.max(-1, Math.min(1, data[i]));
    }
    return buffer;
  }

  /**
   * Starts looping the gentle 9.6-second pentatonic lullaby during SOFT_WRAP.
   */
  public startSoftWrapLullaby(): void {
    if (this.muted || this.lullabySource) {
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    try {
      if (!this.lullabyBuffer) {
        this.lullabyBuffer = this.buildLullabyBuffer(ctx);
      }
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.01, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.85, ctx.currentTime + 0.6);
      gain.connect(ctx.destination);

      const source = ctx.createBufferSource();
      source.buffer = this.lullabyBuffer;
      source.loop = true;
      source.connect(gain);
      source.start();

      this.lullabyGain = gain;
      this.lullabySource = source;
    } catch {
      this.lullabySource = null;
      this.lullabyGain = null;
    }
  }

  /**
   * Stops the soft-wrap lullaby cleanly.
   */
  public stopLullaby(): void {
    try {
      if (this.lullabySource) {
        this.lullabySource.stop();
        this.lullabySource.disconnect();
      }
      if (this.lullabyGain) {
        this.lullabyGain.disconnect();
      }
    } catch {
      // Ignore already-stopped source errors.
    } finally {
      this.lullabySource = null;
      this.lullabyGain = null;
    }
  }

  /**
   * Glorious 4-note completion stamp bell arpeggio (C5 -> E5 -> G5 -> C6) over 900ms.
   */
  public playCompletionStamp(): void {
    if (this.muted) {
      return;
    }
    const notes = [523.25, 659.25, 783.99, 1046.5];
    this.playSynthesizedBuffer(0.92, (t) => {
      let total = 0;
      for (let n = 0; n < notes.length; n++) {
        const start = n * 0.14;
        if (t >= start) {
          const dt = t - start;
          const env = Math.exp(-dt * 4.5);
          const freq = notes[n];
          const bell =
            Math.sin(2 * Math.PI * freq * dt) +
            0.35 * Math.sin(2 * Math.PI * freq * 2 * dt) * Math.exp(-dt * 9.0) +
            0.12 * Math.sin(2 * Math.PI * freq * 3 * dt) * Math.exp(-dt * 13.0);
          total += bell * env * 0.21;
        }
      }
      return total;
    });
  }
}

export const soundSynth: SoundSynthService = new SoundSynthImpl();
