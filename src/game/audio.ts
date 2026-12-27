import type { ShotKind } from './types';

function clampPan(pan: number): number {
  if (!Number.isFinite(pan)) return 0;
  return Math.max(-0.92, Math.min(0.92, pan));
}

export class BoxingAudioEngine {
  private audioCtx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private softNoiseBuffer: AudioBuffer | null = null;
  private muted = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.audioCtx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.92, this.audioCtx.currentTime, 0.015);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.audioCtx) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      const ctx = new AudioCtor();
      this.audioCtx = ctx;

      // Master bus: gentle glue limiter -> master gain -> destination
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -11;
      comp.knee.value = 14;
      comp.ratio.value = 5;
      comp.attack.value = 0.003;
      comp.release.value = 0.14;

      const gain = ctx.createGain();
      gain.gain.value = this.muted ? 0 : 0.92;

      comp.connect(gain);
      gain.connect(ctx.destination);
      this.compressor = comp;
      this.masterGain = gain;

      // White noise burst buffer for crisp snaps & clanks
      const len = Math.floor(ctx.sampleRate * 0.85);
      this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Warm pink-tinted noise buffer for realistic foam thump & air tails
      this.softNoiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const sData = this.softNoiseBuffer.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        sData[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 2.2));
      }
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
  }

  public dispose(): void {
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
      this.masterGain = null;
      this.compressor = null;
      this.noiseBuffer = null;
      this.softNoiseBuffer = null;
    }
  }

  private getReadyCtx(): AudioContext | null {
    if (this.muted || !this.audioCtx || !this.compressor) return null;
    return this.audioCtx;
  }

  private createPanBus(
    ctx: AudioContext,
    pan = 0
  ): { input: AudioNode; panner: StereoPannerNode | null } {
    const bus = this.compressor || ctx.destination;
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = clampPan(pan);
      panner.connect(bus);
      return { input: panner, panner };
    }
    return { input: bus, panner: null };
  }

  private triggerBellStrike(startTime: number, decaySec: number, gainScale = 1.0, pan = 0): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const { input } = this.createPanBus(ctx, pan);

    [820, 1265, 2115, 2860, 3540].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, startTime);
      g.gain.setValueAtTime((0.24 / (i + 1)) * gainScale, startTime);
      g.gain.exponentialRampToValueAtTime(0.001, startTime + decaySec * (1 - i * 0.08));
      osc.connect(g).connect(input);
      osc.start(startTime);
      osc.stop(startTime + decaySec + 0.04);
    });

    if (this.noiseBuffer) {
      const clank = ctx.createBufferSource();
      clank.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(3600, startTime);
      bp.Q.value = 3.5;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.32 * gainScale, startTime);
      cg.gain.exponentialRampToValueAtTime(0.001, startTime + 0.025);
      clank.connect(bp).connect(cg).connect(input);
      clank.start(startTime);
      clank.stop(startTime + 0.032);
    }
  }

  public playTripleRingBell(): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerBellStrike(now, 0.34, 0.92, -0.18);
    this.triggerBellStrike(now + 0.22, 0.34, 0.98, 0.18);
    this.triggerBellStrike(now + 0.44, 1.15, 1.12, 0.0);
  }

  public playSingleRingBell(): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    this.triggerBellStrike(ctx.currentTime, 0.98, 1.05, 0);
  }

  public playTenSecClapper(): void {
    const ctx = this.getReadyCtx();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const pans = [-0.2, 0.2, 0];
    [0, 0.14, 0.28].forEach((offset, idx) => {
      const t = now + offset;
      const { input } = this.createPanBus(ctx, pans[idx]);
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer!;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1480, t);
      bp.Q.value = 4.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.75, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      src.connect(bp).connect(g).connect(input);
      src.start(t);
      src.stop(t + 0.055);
    });
  }

  public playCountdownTick(sec: number): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const { input } = this.createPanBus(ctx, 0);
    if (sec <= 3) {
      [880, 1320].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = i === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(i === 0 ? 0.25 : 0.14, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
        osc.connect(g).connect(input);
        osc.start(now);
        osc.stop(now + 0.14);
      });
    } else {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(560, now);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.065);
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      osc.connect(g).connect(input);
      osc.start(now);
      osc.stop(now + 0.085);
    }
  }

  /**
   * Multi-layered leather-on-focus-mitt impact with real stereo panning:
   * 1. Sub chest thump (weighted body transfer)
   * 2. Shot-specific leather pocket slap (bandpass white noise)
   * 3. High-frequency crisp pop / snap (fast or bullseye center hit)
   * 4. Warm damped foam/air tail (pink noise lowpass decay)
   */
  public playLeatherSmash(
    speed = 1.6,
    bullseye = false,
    shotKind: ShotKind = 'cross',
    pan = 0
  ): void {
    const ctx = this.getReadyCtx();
    if (!ctx || !this.noiseBuffer || !this.softNoiseBuffer) return;
    const now = ctx.currentTime;
    const p = Math.min(Math.max(speed / 2.1, 0.58), 1.52);
    const { input } = this.createPanBus(ctx, pan);

    const baseFreq =
      shotKind === 'body' ? 102 : shotKind === 'jab' ? 162 : shotKind === 'upper' ? 126 : 138;
    const slapFreq =
      shotKind === 'hook' ? 1220 : shotKind === 'jab' ? 1420 : shotKind === 'body' ? 720 : 1080;

    // Subtle organic pitch jitter so combos never sound robotic
    const jitter = 0.94 + Math.random() * 0.12;

    // 1. Sub-bass body thump
    const bodyOsc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    bodyOsc.type = 'sine';
    bodyOsc.frequency.setValueAtTime(baseFreq * p * jitter, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(36, now + (shotKind === 'body' ? 0.17 : 0.13));
    bodyGain.gain.setValueAtTime((shotKind === 'body' ? 0.92 : 0.8) * Math.min(p, 1.18), now);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + (shotKind === 'body' ? 0.19 : 0.15));
    bodyOsc.connect(bodyGain).connect(input);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.2);

    // 2. Leather dome slap transient
    const slap = ctx.createBufferSource();
    slap.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime((bullseye ? slapFreq * 1.18 : slapFreq) * p * jitter, now);
    bp.Q.value = shotKind === 'hook' ? 1.5 : 1.2;
    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime((bullseye ? 0.86 : 0.72) * Math.min(p, 1.26), now);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    slap.connect(bp).connect(sGain).connect(input);
    slap.start(now);
    slap.stop(now + 0.09);

    // 3. Sharp leather pop crack on heavy / bullseye hits
    if (speed > 1.85 || bullseye) {
      const snap = ctx.createBufferSource();
      snap.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(bullseye ? 2950 : 2500, now);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime((bullseye ? 0.54 : 0.36) * Math.min(p, 1.2), now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
      snap.connect(hp).connect(nGain).connect(input);
      snap.start(now);
      snap.stop(now + 0.05);
    }

    // 4. Warm foam cushion / room air tail
    const tail = ctx.createBufferSource();
    tail.buffer = this.softNoiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(shotKind === 'body' ? 420 : 620, now);
    lp.frequency.exponentialRampToValueAtTime(160, now + 0.16);
    const tGain = ctx.createGain();
    tGain.gain.setValueAtTime(0.38 * Math.min(p, 1.15), now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    tail.connect(lp).connect(tGain).connect(input);
    tail.start(now);
    tail.stop(now + 0.19);
  }

  public playGloveTap(pan = 0): void {
    const ctx = this.getReadyCtx();
    if (!ctx || !this.softNoiseBuffer) return;
    const now = ctx.currentTime;
    const { input } = this.createPanBus(ctx, pan);

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(132, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.075);
    g.gain.setValueAtTime(0.42, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(g).connect(input);
    osc.start(now);
    osc.stop(now + 0.09);

    const rustle = ctx.createBufferSource();
    rustle.buffer = this.softNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(640, now);
    bp.Q.value = 1.4;
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.3, now);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    rustle.connect(bp).connect(rg).connect(input);
    rustle.start(now);
    rustle.stop(now + 0.08);
  }

  public playWhipDodge(waveCount = 1, pan = 0): void {
    const ctx = this.getReadyCtx();
    if (!ctx || !this.noiseBuffer) return;
    const hits = Math.min(Math.max(1, waveCount), 3);
    for (let h = 0; h < hits; h++) {
      const now = ctx.currentTime + h * 0.068;
      const scale = h === 0 ? 1.0 : 0.72;
      const sweepDir = h % 2 === 0 ? 1 : -1;
      const { input, panner } = this.createPanBus(ctx, pan);
      if (panner) {
        panner.pan.setValueAtTime(clampPan(pan - 0.65 * sweepDir), now);
        panner.pan.linearRampToValueAtTime(clampPan(pan + 0.65 * sweepDir), now + 0.14);
      }

      const whoosh = ctx.createBufferSource();
      whoosh.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 3.2;
      bp.frequency.setValueAtTime(280, now);
      bp.frequency.exponentialRampToValueAtTime(3000 + h * 350, now + 0.085);
      bp.frequency.exponentialRampToValueAtTime(520, now + 0.145);
      const wGain = ctx.createGain();
      wGain.gain.setValueAtTime(0.01, now);
      wGain.gain.exponentialRampToValueAtTime(0.54 * scale, now + 0.075);
      wGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      whoosh.connect(bp).connect(wGain).connect(input);
      whoosh.start(now);
      whoosh.stop(now + 0.16);

      const crackT = now + 0.082;
      const crack = ctx.createBufferSource();
      crack.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(3200, crackT);
      const cGain = ctx.createGain();
      cGain.gain.setValueAtTime(0.8 * scale, crackT);
      cGain.gain.exponentialRampToValueAtTime(0.001, crackT + 0.028);
      crack.connect(hp).connect(cGain).connect(input);
      crack.start(crackT);
      crack.stop(crackT + 0.032);

      const snapOsc = ctx.createOscillator();
      const snapGain = ctx.createGain();
      snapOsc.type = 'sawtooth';
      snapOsc.frequency.setValueAtTime(2200, crackT);
      snapOsc.frequency.exponentialRampToValueAtTime(185, crackT + 0.026);
      snapGain.gain.setValueAtTime(0.28 * scale, crackT);
      snapGain.gain.exponentialRampToValueAtTime(0.001, crackT + 0.03);
      snapOsc.connect(snapGain).connect(input);
      snapOsc.start(crackT);
      snapOsc.stop(crackT + 0.032);
    }
  }

  public playLineCue(isMulti = false, pan = 0): void {
    const ctx = this.getReadyCtx();
    if (!ctx || !this.noiseBuffer) return;
    const pulses = isMulti ? 2 : 1;
    for (let i = 0; i < pulses; i++) {
      const now = ctx.currentTime + i * 0.095;
      const { input } = this.createPanBus(ctx, isMulti ? (i === 0 ? -0.35 : 0.35) : pan);
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 4.2;
      bp.frequency.setValueAtTime(isMulti ? 520 : 420, now);
      bp.frequency.exponentialRampToValueAtTime(isMulti ? 1420 : 1080, now + 0.09);
      const g = ctx.createGain();
      g.gain.setValueAtTime(isMulti ? 0.22 : 0.17, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      src.connect(bp).connect(g).connect(input);
      src.start(now);
      src.stop(now + 0.11);
    }
  }

  public playLineClip(pan = 0): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const { input } = this.createPanBus(ctx, pan);
    [88, 95].forEach((f) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.linearRampToValueAtTime(f * 0.6, now + 0.24);
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(g).connect(input);
      osc.start(now);
      osc.stop(now + 0.27);
    });
  }

  public playMissWhiff(pan = 0): void {
    const ctx = this.getReadyCtx();
    if (!ctx || !this.softNoiseBuffer) return;
    const now = ctx.currentTime;
    const { input } = this.createPanBus(ctx, pan);
    const src = ctx.createBufferSource();
    src.buffer = this.softNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.6;
    bp.frequency.setValueAtTime(420, now);
    bp.frequency.exponentialRampToValueAtTime(140, now + 0.11);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    src.connect(bp).connect(g).connect(input);
    src.start(now);
    src.stop(now + 0.13);
  }

  public playStreakCue(): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [660, 990].forEach((freq, idx) => {
      const t = now + idx * 0.065;
      const { input } = this.createPanBus(ctx, idx === 0 ? -0.25 : 0.25);
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(g).connect(input);
      osc.start(t);
      osc.stop(t + 0.17);
    });
  }

  public playLevelUpChime(): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pans = [-0.45, -0.15, 0.15, 0.45];
    [523, 659, 784, 1046].forEach((freq, idx) => {
      const t = now + idx * 0.07;
      const { input } = this.createPanBus(ctx, pans[idx]);
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = idx === 3 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.2, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      osc.connect(g).connect(input);
      osc.start(t);
      osc.stop(t + 0.32);
    });
  }

  public playSpatialPing(): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const { input } = this.createPanBus(ctx, 0);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(740, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.09);
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g).connect(input);
    osc.start(now);
    osc.stop(now + 0.19);
  }
}
