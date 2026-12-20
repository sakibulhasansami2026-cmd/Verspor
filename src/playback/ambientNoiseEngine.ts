import type { AmbientSoundClarity, AmbientSoundMode } from '../core/types';

/**
 * Studio-grade offline procedural Ambient Soundscape Engine (inspired by Apple Background Sounds).
 * Uses multi-layer true-stereo pink/brown noise, organic micro-droplet/foam bursts, zero 58 Hz hum,
 * live slow-drifting LFO filters, frequency-carved air clarity (so ambience stays cleanly audible
 * ABOVE loud music vocals/bass instead of getting buried), and a gentle master dynamics limiter.
 */
class AmbientNoiseEngine {
  private ctx: AudioContext | null = null;
  private modeBus: GainNode | null = null;
  private clarityHpf: BiquadFilterNode | null = null;
  private clarityShelf: BiquadFilterNode | null = null;
  private presencePeak: BiquadFilterNode | null = null;
  private masterComp: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;

  private activeMode: AmbientSoundMode = 'off';
  private activeClarity: AmbientSoundClarity = 'crisp';
  private activeSourceNodes: AudioNode[] = [];
  private currentVolumePct = 42;
  private currentlyPlaying = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      const ctx = new AudioCtx({ latencyHint: 'playback' });
      const modeBus = ctx.createGain();
      modeBus.gain.value = 1;

      const clarityHpf = ctx.createBiquadFilter();
      clarityHpf.type = 'highpass';
      clarityHpf.Q.value = 0.707;

      const presencePeak = ctx.createBiquadFilter();
      presencePeak.type = 'peaking';
      presencePeak.frequency.value = 3400;
      presencePeak.Q.value = 0.75;

      const clarityShelf = ctx.createBiquadFilter();
      clarityShelf.type = 'highshelf';
      clarityShelf.frequency.value = 4800;

      // Gentle master glue compressor so organic droplets & surf feel lush and loud without clipping
      const masterComp = ctx.createDynamicsCompressor();
      masterComp.threshold.value = -14;
      masterComp.knee.value = 18;
      masterComp.ratio.value = 3.2;
      masterComp.attack.value = 0.008;
      masterComp.release.value = 0.14;

      const masterGain = ctx.createGain();
      masterGain.gain.value = 0;

      modeBus.connect(clarityHpf);
      clarityHpf.connect(presencePeak);
      presencePeak.connect(clarityShelf);
      clarityShelf.connect(masterComp);
      masterComp.connect(masterGain);
      masterGain.connect(ctx.destination);

      this.ctx = ctx;
      this.modeBus = modeBus;
      this.clarityHpf = clarityHpf;
      this.presencePeak = presencePeak;
      this.clarityShelf = clarityShelf;
      this.masterComp = masterComp;
      this.masterGain = masterGain;
      this.applyClarityCurve(ctx, this.activeClarity);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private applyClarityCurve(ctx: AudioContext, clarity: AmbientSoundClarity): void {
    if (!this.clarityHpf || !this.presencePeak || !this.clarityShelf) return;
    const t = ctx.currentTime;
    if (clarity === 'warm') {
      this.clarityHpf.frequency.setTargetAtTime(65, t, 0.08);
      this.presencePeak.gain.setTargetAtTime(-1.5, t, 0.08);
      this.clarityShelf.gain.setTargetAtTime(-2.5, t, 0.08);
    } else if (clarity === 'balanced') {
      // Natural flat-sweet response faithful to iPhone Background Sounds
      this.clarityHpf.frequency.setTargetAtTime(110, t, 0.08);
      this.presencePeak.gain.setTargetAtTime(0.8, t, 0.08);
      this.clarityShelf.gain.setTargetAtTime(0.5, t, 0.08);
    } else {
      // 'crisp' — gently lifts mid-air clarity above loud vocals/bass without harsh static hiss
      this.clarityHpf.frequency.setTargetAtTime(210, t, 0.08);
      this.presencePeak.gain.setTargetAtTime(2.4, t, 0.08);
      this.clarityShelf.gain.setTargetAtTime(2.2, t, 0.08);
    }
  }

  private stopActiveSources(): void {
    for (const node of this.activeSourceNodes) {
      try {
        if ('stop' in node && typeof (node as AudioBufferSourceNode).stop === 'function') {
          (node as AudioBufferSourceNode).stop();
        }
        node.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeSourceNodes = [];
  }

  private nextRand(seedRef: { s: number }): number {
    seedRef.s = (seedRef.s * 1664525 + 1013904223) >>> 0;
    return seedRef.s / 0xffffffff;
  }

  private createLoopingStereoBuffer(
    ctx: AudioContext,
    durationSec: number,
    builder: (ch: number, len: number, sr: number, out: Float32Array) => void,
    targetRms = 0.22
  ): AudioBuffer {
    const sr = ctx.sampleRate;
    const len = Math.max(8192, Math.floor(sr * durationSec));
    const buf = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const out = buf.getChannelData(ch);
      builder(ch, len, sr, out);

      // Raised-cosine crossfade across loop seam for mathematically click-free endless playback
      const fadeSamples = Math.min(4096, Math.floor(len * 0.08));
      for (let i = 0; i < fadeSamples; i++) {
        const w = 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeSamples);
        const tailIdx = len - fadeSamples + i;
        out[i] = out[i] * w + out[tailIdx] * (1 - w);
      }

      // Normalize RMS so every mode plays at a consistent, rich volume level
      let sumSq = 0;
      for (let i = 0; i < len; i++) {
        sumSq += out[i] * out[i];
      }
      const rms = Math.sqrt(sumSq / len);
      if (rms > 1e-5) {
        const scale = Math.min(3.5, targetRms / rms);
        for (let i = 0; i < len; i++) {
          const s = out[i] * scale;
          out[i] = Math.max(-0.96, Math.min(0.96, s));
        }
      }
    }
    return buf;
  }

  private attachSlowFilterLfo(
    ctx: AudioContext,
    targetParam: AudioParam,
    rateHz: number,
    depthHz: number
  ): void {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = rateHz;
    const depth = ctx.createGain();
    depth.gain.value = depthHz;
    osc.connect(depth);
    depth.connect(targetParam);
    osc.start();
    this.activeSourceNodes.push(osc, depth);
  }

  private buildNodesForMode(
    ctx: AudioContext,
    dest: GainNode,
    mode: Exclude<AmbientSoundMode, 'off'>
  ): void {
    if (mode === 'rain') {
      // Authentic iPhone Background Sounds–inspired Rain:
      // 3 prime-ratio stereo layers so the texture never sounds looped, with ZERO metallic sine pings.
      // Layer 1 (11.3s): Continuous steady outdoor rain wash (warm pink + touch of brown noise, silky breeze)
      const bedBuf = this.createLoopingStereoBuffer(
        ctx,
        11.3,
        (ch, len, sr, out) => {
          const rng = { s: ch === 0 ? 0x9e3779b9 : 0x85ebca6b };
          let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
          let brown = 0;
          let smooth = 0;
          const swellA = ch === 0 ? 0.0885 : 0.112;
          const swellB = ch === 0 ? 0.177 : 0.145;
          for (let i = 0; i < len; i++) {
            const w = this.nextRand(rng) * 2 - 1;
            b0 = 0.99886 * b0 + w * 0.0555179;
            b1 = 0.99332 * b1 + w * 0.0750759;
            b2 = 0.96900 * b2 + w * 0.1538520;
            b3 = 0.86650 * b3 + w * 0.3104856;
            b4 = 0.55000 * b4 + w * 0.5329522;
            b5 = -0.7616 * b5 - w * 0.0168980;
            const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
            b6 = w * 0.115926;

            brown = (brown + 0.02 * w) / 1.02;
            // Gentle one-pole smoothing tames digital harshness into natural falling rain
            smooth = smooth * 0.58 + (pink * 0.76 + brown * 0.85) * 0.42;

            const t = i / sr;
            const breeze =
              0.91 +
              0.06 * Math.sin(2 * Math.PI * swellA * t) +
              0.03 * Math.cos(2 * Math.PI * swellB * t + 0.8);
            out[i] = smooth * breeze;
          }
        },
        0.24
      );

      // Layer 2 (9.7s): Organic soft raindrop patter (band-limited filtered noise hits on leaves/ground, NO sine pings)
      const patterBuf = this.createLoopingStereoBuffer(
        ctx,
        9.7,
        (ch, len, sr, out) => {
          const rng = { s: ch === 0 ? 0x13579bdf : 0x2468ace1 };
          const dropCount = 520;
          for (let d = 0; d < dropCount; d++) {
            const start = Math.floor(this.nextRand(rng) * (len - 4096));
            const isHeavy = this.nextRand(rng) > 0.78;
            const durSec = isHeavy
              ? 0.018 + this.nextRand(rng) * 0.028
              : 0.006 + this.nextRand(rng) * 0.015;
            const dur = Math.max(24, Math.floor(sr * durSec));
            // Smooth low-mid thump coefficient for natural water impact (no glassy beep)
            const lpAlpha = isHeavy
              ? 0.10 + this.nextRand(rng) * 0.14
              : 0.24 + this.nextRand(rng) * 0.26;
            const amp = (isHeavy ? 0.34 : 0.16) + this.nextRand(rng) * (isHeavy ? 0.32 : 0.24);
            const attack = Math.max(3, Math.floor(dur * 0.14));
            let lp = 0;
            let hpPrev = 0;
            let lpPrev = 0;
            for (let k = 0; k < dur && start + k < len; k++) {
              const env =
                k < attack
                  ? Math.sin((Math.PI * 0.5 * k) / attack)
                  : Math.exp(-((k - attack) / Math.max(1, dur * 0.27)));
              const raw = this.nextRand(rng) * 2 - 1;
              // Soft bandpass-shaped noise burst
              lp += lpAlpha * (raw - lp);
              const hp = lp - hpPrev + 0.92 * lpPrev;
              hpPrev = lp;
              lpPrev = hp;
              out[start + k] += hp * env * amp;
            }
          }
        },
        0.18
      );

      // Layer 3 (7.9s): Fine airy drizzle sheen for soft stereo immersion above music without TV-static fizz
      const drizzleBuf = this.createLoopingStereoBuffer(
        ctx,
        7.9,
        (ch, len, sr, out) => {
          const rng = { s: ch === 0 ? 0x6f1a3b27 : 0x3c9d7e51 };
          let p0 = 0, p1 = 0;
          let prev = 0;
          const microDrops = 920;
          for (let i = 0; i < len; i++) {
            const w = this.nextRand(rng) * 2 - 1;
            p0 = 0.92 * p0 + w * 0.22;
            p1 = 0.72 * p1 + w * 0.36;
            const airy = (p0 + p1) * 0.5;
            out[i] = (airy - prev * 0.25) * 0.48;
            prev = airy;
          }
          // Micro droplets sprinkled evenly for natural rain density
          for (let m = 0; m < microDrops; m++) {
            const start = Math.floor(this.nextRand(rng) * (len - 512));
            const dur = Math.max(10, Math.floor(sr * (0.002 + this.nextRand(rng) * 0.0055)));
            const amp = 0.12 + this.nextRand(rng) * 0.22;
            for (let k = 0; k < dur && start + k < len; k++) {
              const t = k / dur;
              const env = Math.sin(Math.PI * t);
              out[start + k] += (this.nextRand(rng) * 2 - 1) * env * amp;
            }
          }
        },
        0.15
      );

      const bedSrc = ctx.createBufferSource();
      bedSrc.buffer = bedBuf;
      bedSrc.loop = true;
      const bedHpf = ctx.createBiquadFilter();
      bedHpf.type = 'highpass';
      bedHpf.frequency.value = 140; // Retains Apple Rain's cozy natural warmth
      const bedBody = ctx.createBiquadFilter();
      bedBody.type = 'peaking';
      bedBody.frequency.value = 340;
      bedBody.Q.value = 0.6;
      bedBody.gain.value = 1.6;
      const bedLpf = ctx.createBiquadFilter();
      bedLpf.type = 'lowpass';
      bedLpf.frequency.value = 7200; // Silky rolloff so zero harsh white-noise hiss
      const bedGain = ctx.createGain();
      bedGain.gain.value = 0.86;

      const patterSrc = ctx.createBufferSource();
      patterSrc.buffer = patterBuf;
      patterSrc.loop = true;
      const patterBp = ctx.createBiquadFilter();
      patterBp.type = 'bandpass';
      patterBp.frequency.value = 1450;
      patterBp.Q.value = 0.55;
      const patterLpf = ctx.createBiquadFilter();
      patterLpf.type = 'lowpass';
      patterLpf.frequency.value = 6200;
      const patterGain = ctx.createGain();
      patterGain.gain.value = 0.72;

      const drizzleSrc = ctx.createBufferSource();
      drizzleSrc.buffer = drizzleBuf;
      drizzleSrc.loop = true;
      const drizzleHpf = ctx.createBiquadFilter();
      drizzleHpf.type = 'highpass';
      drizzleHpf.frequency.value = 1800;
      const drizzleLpf = ctx.createBiquadFilter();
      drizzleLpf.type = 'lowpass';
      drizzleLpf.frequency.value = 9000;
      const drizzleGain = ctx.createGain();
      drizzleGain.gain.value = 0.42;

      bedSrc.connect(bedHpf);
      bedHpf.connect(bedBody);
      bedBody.connect(bedLpf);
      bedLpf.connect(bedGain);
      bedGain.connect(dest);

      patterSrc.connect(patterBp);
      patterBp.connect(patterLpf);
      patterLpf.connect(patterGain);
      patterGain.connect(dest);

      drizzleSrc.connect(drizzleHpf);
      drizzleHpf.connect(drizzleLpf);
      drizzleLpf.connect(drizzleGain);
      drizzleGain.connect(dest);

      // Ultra-slow organic drift so rain breathes naturally like real weather
      this.attachSlowFilterLfo(ctx, bedLpf.frequency, 0.065, 580);
      this.attachSlowFilterLfo(ctx, patterBp.frequency, 0.095, 240);
      bedSrc.start();
      patterSrc.start();
      drizzleSrc.start();
      this.activeSourceNodes.push(
        bedSrc, bedHpf, bedBody, bedLpf, bedGain,
        patterSrc, patterBp, patterLpf, patterGain,
        drizzleSrc, drizzleHpf, drizzleLpf, drizzleGain
      );
      return;
    }

    if (mode === 'ocean') {
      // Rolling dual-phase stereo surf body + crisp sea-foam wash that floats smoothly above music
      const surfBuf = this.createLoopingStereoBuffer(
        ctx,
        8.5,
        (ch, len, _sr, out) => {
          const rng = { s: ch === 0 ? 0x2a7f13d1 : 0x6c4e9b17 };
          let brown = 0, pink0 = 0, pink1 = 0;
          for (let i = 0; i < len; i++) {
            const w = this.nextRand(rng) * 2 - 1;
            brown = (brown + 0.025 * w) / 1.025;
            pink0 = 0.996 * pink0 + w * 0.09;
            pink1 = 0.94 * pink1 + w * 0.25;
            out[i] = brown * 1.9 + (pink0 + pink1 + w * 0.14) * 0.35;
          }
        },
        0.24
      );

      const foamBuf = this.createLoopingStereoBuffer(
        ctx,
        8.5,
        (ch, len, sr, out) => {
          const rng = { s: ch === 0 ? 0x71b3e9a5 : 0x4d82c6f3 };
          let pink = 0;
          for (let i = 0; i < len; i++) {
            const w = this.nextRand(rng) * 2 - 1;
            pink = 0.88 * pink + w * 0.28;
            const wavePhase = ((i / sr) * (ch === 0 ? 0.118 : 0.132) + (ch === 0 ? 0 : 0.22)) * 2 * Math.PI;
            const crest = Math.pow(0.5 + 0.5 * Math.sin(wavePhase), 2.4);
            out[i] = (pink + w * 0.35) * (0.28 + crest * 0.95);
          }
        },
        0.22
      );

      const surfSrc = ctx.createBufferSource();
      surfSrc.buffer = surfBuf;
      surfSrc.loop = true;
      const surfLpf = ctx.createBiquadFilter();
      surfLpf.type = 'lowpass';
      surfLpf.frequency.value = 1850;
      const surfGain = ctx.createGain();
      surfGain.gain.value = 0.65;

      const foamSrc = ctx.createBufferSource();
      foamSrc.buffer = foamBuf;
      foamSrc.loop = true;
      const foamHpf = ctx.createBiquadFilter();
      foamHpf.type = 'highpass';
      foamHpf.frequency.value = 1200;
      const foamShelf = ctx.createBiquadFilter();
      foamShelf.type = 'highshelf';
      foamShelf.frequency.value = 4200;
      foamShelf.gain.value = 4.5;
      const foamGain = ctx.createGain();
      foamGain.gain.value = 0.72;

      surfSrc.connect(surfLpf);
      surfLpf.connect(surfGain);
      surfGain.connect(dest);

      foamSrc.connect(foamHpf);
      foamHpf.connect(foamShelf);
      foamShelf.connect(foamGain);
      foamGain.connect(dest);

      this.attachSlowFilterLfo(ctx, surfLpf.frequency, 0.115, 780);
      this.attachSlowFilterLfo(ctx, foamGain.gain, 0.115, 0.24);
      surfSrc.start();
      foamSrc.start();
      this.activeSourceNodes.push(
        surfSrc, surfLpf, surfGain,
        foamSrc, foamHpf, foamShelf, foamGain
      );
      return;
    }

    if (mode === 'stream') {
      // Sparkling mountain stream: high-presence crystal ripples that slice effortlessly above vocals/drums
      const streamBuf = this.createLoopingStereoBuffer(
        ctx,
        6.5,
        (ch, len, sr, out) => {
          const rng = { s: ch === 0 ? 0x517cc1b7 : 0x3b9a4d2f };
          let p0 = 0, p1 = 0, p2 = 0;
          for (let i = 0; i < len; i++) {
            const w = this.nextRand(rng) * 2 - 1;
            p0 = 0.985 * p0 + w * 0.12;
            p1 = 0.91 * p1 + w * 0.28;
            p2 = 0.65 * p2 + w * 0.48;
            const mod = 0.76 + 0.24 * Math.sin((2 * Math.PI * (ch === 0 ? 0.62 : 0.74) * i) / sr);
            out[i] = (p0 * 0.4 + p1 * 0.55 + p2 * 0.45) * mod;
          }

          // Organic bubbling water-drop chimes
          const bubbles = 260;
          for (let b = 0; b < bubbles; b++) {
            const start = Math.floor(this.nextRand(rng) * (len - 2400));
            const dur = Math.floor(sr * (0.015 + this.nextRand(rng) * 0.032));
            const fStart = 1100 + this.nextRand(rng) * 2400;
            const fEnd = fStart * (1.35 + this.nextRand(rng) * 0.4);
            const amp = 0.16 + this.nextRand(rng) * 0.32;
            let phase = 0;
            for (let k = 0; k < dur && start + k < len; k++) {
              const t = k / dur;
              const env = Math.sin(Math.PI * t) * Math.exp(-t * 1.4);
              const f = fStart + (fEnd - fStart) * t;
              phase += (2 * Math.PI * f) / sr;
              out[start + k] += Math.sin(phase) * env * amp;
            }
          }
        },
        0.23
      );

      const src = ctx.createBufferSource();
      src.buffer = streamBuf;
      src.loop = true;

      const hpf = ctx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.value = 520;
      const sparkle = ctx.createBiquadFilter();
      sparkle.type = 'peaking';
      sparkle.frequency.value = 2800;
      sparkle.Q.value = 0.9;
      sparkle.gain.value = 4.2;
      const air = ctx.createBiquadFilter();
      air.type = 'highshelf';
      air.frequency.value = 5200;
      air.gain.value = 4.8;

      src.connect(hpf);
      hpf.connect(sparkle);
      sparkle.connect(air);
      air.connect(dest);

      this.attachSlowFilterLfo(ctx, sparkle.frequency, 0.27, 520);
      src.start();
      this.activeSourceNodes.push(src, hpf, sparkle, air);
      return;
    }

    if (mode === 'vinyl') {
      // Authentic warm analog turntable air (zero 58 Hz hum!) + silky surface texture + crisp micro dust pops
      const vinylBuf = this.createLoopingStereoBuffer(
        ctx,
        6.8,
        (ch, len, sr, out) => {
          const rng = { s: ch === 0 ? 0xa53c91ef : 0x5c27e8a1 };
          let hiss = 0;
          for (let i = 0; i < len; i++) {
            const w = this.nextRand(rng) * 2 - 1;
            hiss = 0.92 * hiss + w * 0.24;
            out[i] = hiss * 0.48 + w * 0.14;
          }

          // Sparse warm soft pops (cosine-windowed attack so crisp, never digital glitchy)
          const popCount = 58;
          for (let p = 0; p < popCount; p++) {
            const start = Math.floor(this.nextRand(rng) * (len - 500));
            const dur = Math.floor(sr * (0.0018 + this.nextRand(rng) * 0.0045));
            const amp = (0.4 + this.nextRand(rng) * 0.7) * (this.nextRand(rng) > 0.25 ? 0.65 : 1.0);
            for (let k = 0; k < dur && start + k < len; k++) {
              const t = k / dur;
              const env = Math.sin(Math.PI * Math.min(1, t * 4)) * Math.exp(-t * 5.2);
              const s = (this.nextRand(rng) * 2 - 1) * env * amp;
              out[start + k] += s;
            }
          }
        },
        0.22
      );

      const src = ctx.createBufferSource();
      src.buffer = vinylBuf;
      src.loop = true;

      const hpf = ctx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.value = 680;
      const air = ctx.createBiquadFilter();
      air.type = 'highshelf';
      air.frequency.value = 3800;
      air.gain.value = 4.5;
      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 9800;

      src.connect(hpf);
      hpf.connect(air);
      air.connect(lpf);
      lpf.connect(dest);
      src.start();
      this.activeSourceNodes.push(src, hpf, air, lpf);
      return;
    }

    if (mode === 'cafe') {
      // Multi-band cozy night cafe air + subtle warm room texture + faint glass/porcelain sparkle
      const cafeBuf = this.createLoopingStereoBuffer(
        ctx,
        7.5,
        (ch, len, sr, out) => {
          const rng = { s: ch === 0 ? 0x336699cc : 0xcc996633 };
          let m0 = 0, m1 = 0;
          for (let i = 0; i < len; i++) {
            const w = this.nextRand(rng) * 2 - 1;
            m0 = 0.96 * m0 + w * 0.14;
            m1 = 0.85 * m1 + w * 0.25;
            const envA = 0.65 + 0.35 * Math.sin((2 * Math.PI * (ch === 0 ? 0.27 : 0.33) * i) / sr);
            const envB = 0.60 + 0.40 * Math.cos((2 * Math.PI * (ch === 0 ? 0.49 : 0.41) * i) / sr + 1.1);
            out[i] = m0 * envA * 0.9 + m1 * envB * 0.55;
          }

          // Very delicate porcelain cup / glass shimmer cues so it feels truly alive
          const clinks = 7;
          for (let c = 0; c < clinks; c++) {
            const start = Math.floor(this.nextRand(rng) * (len - sr * 0.25));
            const dur = Math.floor(sr * (0.08 + this.nextRand(rng) * 0.08));
            const f1 = 2900 + this.nextRand(rng) * 1900;
            const f2 = f1 * 1.48;
            const amp = 0.11 + this.nextRand(rng) * 0.12;
            for (let k = 0; k < dur && start + k < len; k++) {
              const t = k / sr;
              const env = Math.min(1, k / 24) * Math.exp(-t * 28);
              out[start + k] +=
                (Math.sin(2 * Math.PI * f1 * t) * 0.65 + Math.sin(2 * Math.PI * f2 * t) * 0.35) *
                env *
                amp;
            }
          }
        },
        0.22
      );

      const src = ctx.createBufferSource();
      src.buffer = cafeBuf;
      src.loop = true;

      const hpf = ctx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.value = 340;
      const formant = ctx.createBiquadFilter();
      formant.type = 'peaking';
      formant.frequency.value = 1650;
      formant.Q.value = 0.8;
      formant.gain.value = 3.0;
      const air = ctx.createBiquadFilter();
      air.type = 'highshelf';
      air.frequency.value = 4200;
      air.gain.value = 3.8;

      src.connect(hpf);
      hpf.connect(formant);
      formant.connect(air);
      air.connect(dest);
      src.start();
      this.activeSourceNodes.push(src, hpf, formant, air);
      return;
    }

    // 'brown-noise' -> Velvet Focus Noise: balanced dark warmth with upper-air sheen so phone speakers hear it clearly
    const velvetBuf = this.createLoopingStereoBuffer(
      ctx,
      6.5,
      (ch, len, _sr, out) => {
        const rng = { s: ch === 0 ? 0x12345679 : 0x7654321d };
        let brown = 0, pink = 0;
        for (let i = 0; i < len; i++) {
          const w = this.nextRand(rng) * 2 - 1;
          brown = (brown + 0.032 * w) / 1.032;
          pink = 0.94 * pink + w * 0.22;
          out[i] = brown * 2.2 + pink * 0.42;
        }
      },
      0.24
    );
    const src = ctx.createBufferSource();
    src.buffer = velvetBuf;
    src.loop = true;

    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = 85;
    const tilt = ctx.createBiquadFilter();
    tilt.type = 'peaking';
    tilt.frequency.value = 2400;
    tilt.Q.value = 0.65;
    tilt.gain.value = 3.0;
    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = 3200;

    src.connect(hpf);
    hpf.connect(tilt);
    tilt.connect(lpf);
    lpf.connect(dest);
    src.start();
    this.activeSourceNodes.push(src, hpf, tilt, lpf);
  }

  public sync(
    mode: AmbientSoundMode | undefined,
    volumePct: number | undefined,
    isPlaying: boolean,
    clarity: AmbientSoundClarity | undefined = 'crisp'
  ): void {
    const targetMode: AmbientSoundMode = mode ?? 'off';
    const targetClarity: AmbientSoundClarity =
      clarity === 'warm' || clarity === 'balanced' || clarity === 'crisp' ? clarity : 'crisp';
    const clampedVol = Math.max(0, Math.min(100, Number.isFinite(volumePct) ? Number(volumePct) : 42));

    this.currentVolumePct = clampedVol;
    this.currentlyPlaying = isPlaying;

    if (targetMode === 'off' || !isPlaying || clampedVol <= 0) {
      this.activeMode = targetMode;
      if (this.ctx && this.masterGain) {
        this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.14);
      }
      if (targetMode === 'off') {
        this.stopActiveSources();
      }
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.modeBus || !this.masterGain) return;

    if (this.activeClarity !== targetClarity) {
      this.activeClarity = targetClarity;
      this.applyClarityCurve(ctx, targetClarity);
    }

    if (this.activeMode !== targetMode || this.activeSourceNodes.length === 0) {
      this.stopActiveSources();
      this.activeMode = targetMode;
      this.buildNodesForMode(ctx, this.modeBus, targetMode);
    }

    // Perceptual loudness curve tuned so ambience sits clearly over full-volume songs at 35–100%
    const gainLinear = Math.pow(this.currentVolumePct / 100, 1.12) * 0.92;
    if (this.currentlyPlaying) {
      this.masterGain.gain.setTargetAtTime(gainLinear, ctx.currentTime, 0.16);
    }
  }
}

export const ambientNoiseEngine = new AmbientNoiseEngine();
