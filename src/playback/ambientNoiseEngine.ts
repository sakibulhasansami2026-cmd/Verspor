import type { AmbientSoundMode } from '../core/types';

/**
 * Offline procedural WebAudio Ambient Soundscape Mixer.
 * Synthesizes Rain, Warm Vinyl Crackle, Late-Night Cafe Murmur, or Deep Brown Noise
 * completely locally with zero network requests or sample files.
 */
class AmbientNoiseEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeMode: AmbientSoundMode = 'off';
  private activeSourceNodes: AudioNode[] = [];
  private currentVolumePct = 28;
  private currentlyPlaying = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx({ latencyHint: 'playback' });
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private stopActiveSources(): void {
    for (const node of this.activeSourceNodes) {
      try {
        if ('stop' in node && typeof (node as AudioBufferSourceNode).stop === 'function') {
          (node as AudioBufferSourceNode).stop();
        }
        node.disconnect();
      } catch {
        // Ignore stopped node errors
      }
    }
    this.activeSourceNodes = [];
  }

  private createLoopingNoiseBuffer(
    ctx: AudioContext,
    durationSec: number,
    builder: (ch: number, len: number, sr: number, out: Float32Array) => void
  ): AudioBuffer {
    const sr = ctx.sampleRate;
    const len = Math.max(4096, Math.floor(sr * durationSec));
    const buf = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const out = buf.getChannelData(ch);
      builder(ch, len, sr, out);
      // Crossfade loop seam cleanly so zero click occurs at loop wrap
      const fadeSamples = Math.min(2048, Math.floor(len * 0.08));
      for (let i = 0; i < fadeSamples; i++) {
        const w = i / fadeSamples;
        const tailIdx = len - fadeSamples + i;
        out[i] = out[i] * w + out[tailIdx] * (1 - w);
      }
    }
    return buf;
  }

  private buildNodesForMode(ctx: AudioContext, dest: GainNode, mode: Exclude<AmbientSoundMode, 'off'>): void {
    if (mode === 'brown-noise') {
      const buf = this.createLoopingNoiseBuffer(ctx, 4.0, (ch, len, _sr, out) => {
        let last = 0;
        let seed = ch === 0 ? 0x1234567 : 0x7654321;
        for (let i = 0; i < len; i++) {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          const white = (seed / 0xffffffff) * 2 - 1;
          last = (last + 0.024 * white) / 1.024;
          out[i] = last * 3.1;
        }
      });
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 440;

      src.connect(lpf);
      lpf.connect(dest);
      src.start();
      this.activeSourceNodes.push(src, lpf);
      return;
    }

    if (mode === 'rain') {
      const buf = this.createLoopingNoiseBuffer(ctx, 4.5, (ch, len, sr, out) => {
        let pink0 = 0;
        let pink1 = 0;
        let pink2 = 0;
        let seed = ch === 0 ? 0x9e3779b9 : 0x85ebca6b;
        let dropEnv = 0;
        for (let i = 0; i < len; i++) {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          const white = (seed / 0xffffffff) * 2 - 1;
          pink0 = 0.99765 * pink0 + white * 0.099046;
          pink1 = 0.963 * pink1 + white * 0.2965164;
          pink2 = 0.57 * pink2 + white * 1.0526913;
          const steadyRain = (pink0 + pink1 + pink2 + white * 0.1848) * 0.11;

          // Subtle random raindrop patter transients
          seed = (seed * 1664525 + 1013904223) >>> 0;
          if ((seed & 0xfff) < 2) {
            dropEnv = 0.38;
          }
          dropEnv *= Math.exp(-1 / (sr * 0.014));
          out[i] = Math.max(-0.95, Math.min(0.95, steadyRain + white * dropEnv * 0.35));
        }
      });
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      const bpf = ctx.createBiquadFilter();
      bpf.type = 'bandpass';
      bpf.frequency.value = 1850;
      bpf.Q.value = 0.45;

      const shelf = ctx.createBiquadFilter();
      shelf.type = 'highshelf';
      shelf.frequency.value = 5200;
      shelf.gain.value = -5.5;

      src.connect(bpf);
      bpf.connect(shelf);
      shelf.connect(dest);
      src.start();
      this.activeSourceNodes.push(src, bpf, shelf);
      return;
    }

    if (mode === 'vinyl') {
      const buf = this.createLoopingNoiseBuffer(ctx, 5.0, (ch, len, sr, out) => {
        let warm = 0;
        let crackleEnv = 0;
        let seed = ch === 0 ? 0xa5a5a5a5 : 0x5a5a5a5a;
        const humFreq = 58.0;
        for (let i = 0; i < len; i++) {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          const white = (seed / 0xffffffff) * 2 - 1;
          warm = 0.985 * warm + white * 0.015;
          seed = (seed * 1664525 + 1013904223) >>> 0;
          if ((seed & 0xffff) < 4) {
            crackleEnv = 0.72 * (0.4 + ((seed >>> 16) / 0xffff) * 0.6);
          }
          crackleEnv *= Math.exp(-1 / (sr * 0.0022));
          const groove = Math.sin((2 * Math.PI * humFreq * i) / sr) * 0.018;
          out[i] = Math.max(-0.95, Math.min(0.95, warm * 1.4 + white * crackleEnv * 0.52 + groove));
        }
      });
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      const hpf = ctx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.value = 180;

      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 6400;

      src.connect(hpf);
      hpf.connect(lpf);
      lpf.connect(dest);
      src.start();
      this.activeSourceNodes.push(src, hpf, lpf);
      return;
    }

    // Cafe: muffled room warmth + soft rhythmic modulation
    const buf = this.createLoopingNoiseBuffer(ctx, 5.5, (ch, len, sr, out) => {
      let room = 0;
      let murmur = 0;
      let seed = ch === 0 ? 0x336699cc : 0xcc996633;
      for (let i = 0; i < len; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const white = (seed / 0xffffffff) * 2 - 1;
        room = 0.992 * room + white * 0.012;
        murmur = 0.92 * murmur + white * 0.08;
        const wave = 0.65 + 0.35 * Math.sin((2 * Math.PI * (ch === 0 ? 0.35 : 0.42) * i) / sr);
        out[i] = Math.max(-0.9, Math.min(0.9, room * 2.2 + murmur * wave * 0.38));
      }
    });
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const peaking = ctx.createBiquadFilter();
    peaking.type = 'peaking';
    peaking.frequency.value = 480;
    peaking.Q.value = 0.9;
    peaking.gain.value = 4.5;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = 1150;

    src.connect(peaking);
    peaking.connect(lpf);
    lpf.connect(dest);
    src.start();
    this.activeSourceNodes.push(src, peaking, lpf);
  }

  public sync(mode: AmbientSoundMode | undefined, volumePct: number | undefined, isPlaying: boolean): void {
    const targetMode: AmbientSoundMode = mode ?? 'off';
    const clampedVol = Math.max(0, Math.min(80, Number.isFinite(volumePct) ? Number(volumePct) : 28));
    this.currentVolumePct = clampedVol;
    this.currentlyPlaying = isPlaying;

    if (targetMode === 'off' || !isPlaying || clampedVol <= 0) {
      this.activeMode = targetMode;
      if (this.ctx && this.masterGain) {
        this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
      }
      if (targetMode === 'off') {
        this.stopActiveSources();
      }
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    if (this.activeMode !== targetMode || this.activeSourceNodes.length === 0) {
      this.stopActiveSources();
      this.activeMode = targetMode;
      this.buildNodesForMode(ctx, this.masterGain, targetMode);
    }

    const gainLinear = (this.currentVolumePct / 100) * 0.42;
    if (this.currentlyPlaying) {
      this.masterGain.gain.setTargetAtTime(gainLinear, ctx.currentTime, 0.15);
    }
  }
}

export const ambientNoiseEngine = new AmbientNoiseEngine();
