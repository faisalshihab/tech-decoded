/**
 * Lightweight procedural Web Audio synthesizer for crisp arcade physics feedback.
 * Zero external audio assets required; handles autoplay unlocking and mute cleanly.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private thrusterGain: GainNode | null = null;
  private thrusterOsc: OscillatorNode | null = null;
  private lastThrustState = false;

  constructor() {
    try {
      this.muted = localStorage.getItem('kinetika_muted') === '1';
    } catch {
      this.muted = false;
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    try {
      localStorage.setItem('kinetika_muted', this.muted ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    if (this.muted) {
      this.stopLoops();
    }
    return this.muted;
  }

  private ensureCtx(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      try {
        this.ctx = new AC();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureCtx();
  }

  public stopLoops(): void {
    if (this.thrusterGain && this.ctx) {
      try {
        this.thrusterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
      } catch {
        // ignore
      }
    }
    this.lastThrustState = false;
  }

  private jitter(base: number, pct = 0.08): number {
    return base * (1 + (Math.random() * 2 - 1) * pct);
  }

  public playTone(
    freq: number,
    duration = 0.09,
    type: OscillatorType = 'triangle',
    volume = 0.14,
    endFreq?: number,
  ): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(40, this.jitter(freq)), now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playBounce(intensity = 0.5, baseFreq = 260): void {
    const vol = Math.min(0.22, 0.06 + intensity * 0.14);
    this.playTone(baseFreq + intensity * 180, 0.085, 'triangle', vol, baseFreq * 0.65);
  }

  public playHeavyImpact(intensity = 0.8): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const vol = Math.min(0.28, 0.12 + intensity * 0.14);
    this.playTone(130, 0.19, 'sawtooth', vol * 0.65, 38);
    this.playTone(88, 0.24, 'sine', vol, 32);
    this.playNoiseBurst(0.11, vol * 0.45, 720);
  }

  public playNoiseBurst(duration = 0.08, volume = 0.1, filterFreq = 1200): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = 1.2;

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start(now);
  }

  public playFlipper(): void {
    this.playTone(210, 0.06, 'square', 0.09, 440);
  }

  public playBumper(combo = 1): void {
    const freq = Math.min(980, 340 + combo * 55);
    this.playTone(freq, 0.12, 'triangle', 0.17, freq * 1.45);
  }

  public playPickup(step = 0): void {
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
    const f = scale[step % scale.length];
    this.playTone(f, 0.13, 'sine', 0.14, f * 1.15);
    this.playTone(f * 1.5, 0.16, 'triangle', 0.07);
  }

  public playLaunch(): void {
    this.playTone(180, 0.16, 'sawtooth', 0.1, 460);
    this.playNoiseBurst(0.1, 0.08, 950);
  }

  public playSmash(): void {
    this.playTone(320, 0.15, 'sawtooth', 0.16, 120);
    this.playTone(620, 0.18, 'triangle', 0.13, 980);
    this.playNoiseBurst(0.09, 0.11, 1800);
  }

  public playTick(pitch = 680): void {
    this.playTone(pitch, 0.04, 'sine', 0.06);
  }

  public playVictory(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      setTimeout(() => {
        if (!this.muted) this.playTone(n, 0.24, 'triangle', 0.13);
      }, i * 85);
    });
  }

  public playDefeat(): void {
    const notes = [330, 277.18, 220, 164.81];
    notes.forEach((n, i) => {
      setTimeout(() => {
        if (!this.muted) this.playTone(n, 0.28, 'sawtooth', 0.08, n * 0.92);
      }, i * 100);
    });
  }

  public setThruster(active: boolean, intensity = 1): void {
    if (this.muted || !active) {
      if (this.lastThrustState && this.thrusterGain && this.ctx) {
        this.thrusterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
      }
      this.lastThrustState = false;
      return;
    }
    const ctx = this.ensureCtx();
    if (!ctx) return;
    if (!this.thrusterOsc || !this.thrusterGain) {
      this.thrusterOsc = ctx.createOscillator();
      this.thrusterOsc.type = 'sawtooth';
      this.thrusterOsc.frequency.value = 64;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 260;

      this.thrusterGain = ctx.createGain();
      this.thrusterGain.gain.value = 0;

      this.thrusterOsc.connect(filter);
      filter.connect(this.thrusterGain);
      this.thrusterGain.connect(ctx.destination);
      this.thrusterOsc.start();
    }
    const targetVol = Math.min(0.11, 0.055 * intensity);
    this.thrusterOsc.frequency.setTargetAtTime(58 + Math.random() * 24 + intensity * 16, ctx.currentTime, 0.04);
    this.thrusterGain.gain.setTargetAtTime(targetVol, ctx.currentTime, 0.03);
    this.lastThrustState = true;
  }
}

export const sound = new SoundEngine();
