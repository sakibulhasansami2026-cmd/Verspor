import { dbToLinearGain, resolveEffectiveDsp } from '../core/libraryEngine';
import { EQ_FREQUENCIES } from '../core/types';
import type { DacDeviceProfile, DspSettings, Track } from '../core/types';

/**
 * Web Audio HiBy-Level DSP & Playback Engine
 * Signal chain:
 * Source -> Pre-Amp -> 10-Band GEQ / Parametric EQ -> 5-Band MSEB -> Bass Boost ->
 * Channel Matrix (Crossfeed / L-R Swap / Mono) -> Balance Panner -> DAC/ReplayGain -> Analyser -> Out
 */
class VesperAudioEngine {
  private ctx: AudioContext | null = null;
  private inputNode: GainNode | null = null;
  private preampNode: GainNode | null = null;
  private geqFilters: BiquadFilterNode[] = [];
  private peqFilters: BiquadFilterNode[] = [];
  private msebFilters: BiquadFilterNode[] = [];
  private bassFilter: BiquadFilterNode | null = null;

  // Channel Matrix & Crossfeed nodes
  private splitter: ChannelSplitterNode | null = null;
  private merger: ChannelMergerNode | null = null;
  private llGain: GainNode | null = null;
  private rrGain: GainNode | null = null;
  private lrGain: GainNode | null = null;
  private rlGain: GainNode | null = null;
  private crossfeedDelayL: DelayNode | null = null;
  private crossfeedDelayR: DelayNode | null = null;
  private crossfeedFilterL: BiquadFilterNode | null = null;
  private crossfeedFilterR: BiquadFilterNode | null = null;

  private panner: StereoPannerNode | null = null;
  private dspBranchGain: GainNode | null = null;
  private pureBypassGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private vuSplitter: ChannelSplitterNode | null = null;
  private vuAnalyserL: AnalyserNode | null = null;
  private vuAnalyserR: AnalyserNode | null = null;
  private mediaEl: HTMLAudioElement | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private activeSinkId: string | null = null;
  private synthTimer: number | null = null;
  private stepIndex = 0;
  private currentTrack: Track | null = null;
  private isPlaying = false;
  private playbackSpeed = 1;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    try {
      this.ctx = new AudioCtx({ latencyHint: 'playback' });
      this.inputNode = this.ctx.createGain();
      this.preampNode = this.ctx.createGain();

      // 10-band Graphic EQ
      this.geqFilters = EQ_FREQUENCIES.map((freq, idx) => {
        const f = this.ctx!.createBiquadFilter();
        f.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
        f.frequency.value = freq;
        f.Q.value = 1.4;
        f.gain.value = 0;
        return f;
      });

      // Up to 12 Parametric EQ slots
      this.peqFilters = Array.from({ length: 12 }, () => {
        const f = this.ctx!.createBiquadFilter();
        f.type = 'peaking';
        f.frequency.value = 1000;
        f.Q.value = 1.0;
        f.gain.value = 0;
        return f;
      });

      // 5 MSEB tonal shaping slots
      const msebFreqs = [75, 240, 1850, 6800, 13000];
      this.msebFilters = msebFreqs.map((freq, i) => {
        const f = this.ctx!.createBiquadFilter();
        f.type = i === 0 ? 'lowshelf' : i === msebFreqs.length - 1 ? 'highshelf' : 'peaking';
        f.frequency.value = freq;
        f.Q.value = 1.0;
        f.gain.value = 0;
        return f;
      });

      this.bassFilter = this.ctx.createBiquadFilter();
      this.bassFilter.type = 'lowshelf';
      this.bassFilter.frequency.value = 85;
      this.bassFilter.gain.value = 0;

      // Channel Matrix for Crossfeed / Swap / Mono
      this.splitter = this.ctx.createChannelSplitter(2);
      this.merger = this.ctx.createChannelMerger(2);
      this.llGain = this.ctx.createGain();
      this.rrGain = this.ctx.createGain();
      this.lrGain = this.ctx.createGain();
      this.rlGain = this.ctx.createGain();
      this.crossfeedDelayL = this.ctx.createDelay(0.05);
      this.crossfeedDelayR = this.ctx.createDelay(0.05);
      this.crossfeedDelayL.delayTime.value = 0.0003; // ~300us interaural delay
      this.crossfeedDelayR.delayTime.value = 0.0003;
      this.crossfeedFilterL = this.ctx.createBiquadFilter();
      this.crossfeedFilterL.type = 'lowpass';
      this.crossfeedFilterL.frequency.value = 1800;
      this.crossfeedFilterR = this.ctx.createBiquadFilter();
      this.crossfeedFilterR.type = 'lowpass';
      this.crossfeedFilterR.frequency.value = 1800;

      this.panner = this.ctx.createStereoPanner();
      this.dspBranchGain = this.ctx.createGain();
      this.dspBranchGain.gain.value = 0;
      this.pureBypassGain = this.ctx.createGain();
      this.pureBypassGain.gain.value = 1;
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.28;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.82;

      this.vuSplitter = this.ctx.createChannelSplitter(2);
      this.vuAnalyserL = this.ctx.createAnalyser();
      this.vuAnalyserL.fftSize = 128;
      this.vuAnalyserR = this.ctx.createAnalyser();
      this.vuAnalyserR.fftSize = 128;

      // Pure Direct Bypass branch (inputNode -> pureBypassGain -> masterGain, zero filters touched)
      this.inputNode.connect(this.pureBypassGain);
      this.pureBypassGain.connect(this.masterGain);

      // HiBy DSP branch (preamp -> GEQ -> PEQ -> MSEB -> bass -> crossfeed matrix -> panner -> dspBranchGain -> masterGain)
      this.inputNode.connect(this.preampNode);
      const chainNodes: AudioNode[] = [
        this.preampNode,
        ...this.geqFilters,
        ...this.peqFilters,
        ...this.msebFilters,
        this.bassFilter,
      ];
      for (let i = 0; i < chainNodes.length - 1; i++) {
        chainNodes[i].connect(chainNodes[i + 1]);
      }
      this.bassFilter.connect(this.splitter);

      // Direct L->L, R->R
      this.splitter.connect(this.llGain, 0);
      this.llGain.connect(this.merger, 0, 0);
      this.splitter.connect(this.rrGain, 1);
      this.rrGain.connect(this.merger, 0, 1);

      // Cross / Swap L->R, R->L via subtle delay & LP filter
      this.splitter.connect(this.crossfeedFilterL, 0);
      this.crossfeedFilterL.connect(this.crossfeedDelayL);
      this.crossfeedDelayL.connect(this.lrGain);
      this.lrGain.connect(this.merger, 0, 1);

      this.splitter.connect(this.crossfeedFilterR, 1);
      this.crossfeedFilterR.connect(this.crossfeedDelayR);
      this.crossfeedDelayR.connect(this.rlGain);
      this.rlGain.connect(this.merger, 0, 0);

      this.merger.connect(this.panner);
      this.panner.connect(this.dspBranchGain);
      this.dspBranchGain.connect(this.masterGain);

      this.masterGain.connect(this.analyser);
      this.masterGain.connect(this.vuSplitter);
      this.vuSplitter.connect(this.vuAnalyserL, 0);
      this.vuSplitter.connect(this.vuAnalyserR, 1);
      this.analyser.connect(this.ctx.destination);

      return this.ctx;
    } catch {
      return null;
    }
  }

  public applyDspAndVolume(track: Track | null, dsp: DspSettings, dac: DacDeviceProfile): void {
    this.playbackSpeed = dsp.playbackSpeed;
    if (this.mediaEl) {
      this.mediaEl.playbackRate = dsp.playbackSpeed;
    }
    if (dac.sinkDeviceId && dac.sinkDeviceId !== this.activeSinkId) {
      void this.setOutputSinkId(dac.sinkDeviceId);
    }

    const ctx = this.ctx;
    if (
      !ctx ||
      !this.preampNode ||
      !this.masterGain ||
      !this.dspBranchGain ||
      !this.pureBypassGain ||
      !this.panner ||
      !this.bassFilter ||
      !this.llGain ||
      !this.rrGain ||
      !this.lrGain ||
      !this.rlGain ||
      !this.crossfeedFilterL ||
      !this.crossfeedFilterR
    ) {
      return;
    }

    const effective = resolveEffectiveDsp(track, dsp, dac);
    const now = ctx.currentTime;

    // True hardware signal bypass switch: zero DSP filter processing in Pure Bit-Perfect mode
    this.pureBypassGain.gain.setTargetAtTime(effective.isBitPerfectPath ? 1 : 0, now, 0.015);
    this.dspBranchGain.gain.setTargetAtTime(effective.isBitPerfectPath ? 0 : 1, now, 0.015);

    this.preampNode.gain.setTargetAtTime(dbToLinearGain(effective.effectivePreampDb), now, 0.04);

    // Graphic EQ bands
    this.geqFilters.forEach((filter, i) => {
      filter.gain.setTargetAtTime(effective.effectiveBandGains[i] ?? 0, now, 0.04);
    });

    // Parametric EQ bands
    this.peqFilters.forEach((filter, i) => {
      const band = dsp.parametricBands[i];
      if (!effective.isBitPerfectPath && effective.eqActive && effective.eqMode === 'parametric' && band && band.enabled) {
        filter.type = band.type;
        filter.frequency.setTargetAtTime(Math.max(20, Math.min(20000, band.freqHz)), now, 0.04);
        filter.Q.setTargetAtTime(Math.max(0.3, Math.min(12, band.q)), now, 0.04);
        filter.gain.setTargetAtTime(band.gainDb, now, 0.04);
      } else {
        filter.type = 'peaking';
        filter.gain.setTargetAtTime(0, now, 0.04);
      }
    });

    // MSEB filters
    this.msebFilters.forEach((filter, i) => {
      const m = effective.msebFilters[i];
      if (m) {
        filter.type = m.type;
        filter.frequency.setTargetAtTime(m.freqHz, now, 0.04);
        filter.Q.setTargetAtTime(m.q, now, 0.04);
        filter.gain.setTargetAtTime(m.gainDb, now, 0.04);
      } else {
        filter.gain.setTargetAtTime(0, now, 0.04);
      }
    });

    this.bassFilter.gain.setTargetAtTime(effective.effectiveBassBoostDb, now, 0.04);
    this.panner.pan.setTargetAtTime(effective.effectiveBalance, now, 0.04);

    // Channel routing: Mono, L/R Swap, or Crossfeed
    if (effective.monoMode) {
      this.crossfeedFilterL.frequency.setTargetAtTime(20000, now, 0.04);
      this.crossfeedFilterR.frequency.setTargetAtTime(20000, now, 0.04);
      this.llGain.gain.setTargetAtTime(0.5, now, 0.04);
      this.rrGain.gain.setTargetAtTime(0.5, now, 0.04);
      this.lrGain.gain.setTargetAtTime(0.5, now, 0.04);
      this.rlGain.gain.setTargetAtTime(0.5, now, 0.04);
    } else if (effective.channelSwap) {
      this.crossfeedFilterL.frequency.setTargetAtTime(20000, now, 0.04);
      this.crossfeedFilterR.frequency.setTargetAtTime(20000, now, 0.04);
      this.llGain.gain.setTargetAtTime(0, now, 0.04);
      this.rrGain.gain.setTargetAtTime(0, now, 0.04);
      this.lrGain.gain.setTargetAtTime(1, now, 0.04);
      this.rlGain.gain.setTargetAtTime(1, now, 0.04);
    } else {
      const cf = (effective.effectiveCrossfeedPct / 100) * 0.35;
      this.crossfeedFilterL.frequency.setTargetAtTime(1800, now, 0.04);
      this.crossfeedFilterR.frequency.setTargetAtTime(1800, now, 0.04);
      this.llGain.gain.setTargetAtTime(1 - cf * 0.3, now, 0.04);
      this.rrGain.gain.setTargetAtTime(1 - cf * 0.3, now, 0.04);
      this.lrGain.gain.setTargetAtTime(cf, now, 0.04);
      this.rlGain.gain.setTargetAtTime(cf, now, 0.04);
    }

    const dacLinear = dbToLinearGain(dac.currentDb);
    const rgLinear = dbToLinearGain(effective.effectiveReplayGainDb);
    const targetGain = Math.min(0.9, Math.max(0, dacLinear * rgLinear * 0.45));
    this.masterGain.gain.setTargetAtTime(targetGain, now, 0.04);
  }

  public startTrack(track: Track, dsp: DspSettings, dac: DacDeviceProfile, startAtSec = 0): void {
    this.stopSourceOnly();
    this.currentTrack = track;
    this.isPlaying = true;
    const ctx = this.ensureContext();
    this.applyDspAndVolume(track, dsp, dac);

    if (track.isLocalFile && track.objectUrl) {
      if (!this.mediaEl) {
        this.mediaEl = new Audio();
        this.mediaEl.crossOrigin = 'anonymous';
        if (ctx && this.inputNode && !this.mediaSource) {
          this.mediaSource = ctx.createMediaElementSource(this.mediaEl);
          this.mediaSource.connect(this.inputNode);
        }
      }
      this.mediaEl.src = track.objectUrl;
      this.mediaEl.currentTime = startAtSec;
      this.mediaEl.playbackRate = dsp.playbackSpeed;
      void this.mediaEl.play().catch(() => {});
      return;
    }

    if (ctx && track.synthProfile) {
      this.triggerSynthNote();
      const beatMs = Math.max(240, 60000 / track.synthProfile.tempoBpm / this.playbackSpeed);
      this.synthTimer = window.setInterval(() => {
        if (this.isPlaying) {
          this.triggerSynthNote();
        }
      }, beatMs);
    }
  }

  public setPlayingState(playing: boolean, track: Track | null, dsp: DspSettings, dac: DacDeviceProfile): void {
    this.isPlaying = playing;
    if (!playing) {
      if (this.mediaEl) this.mediaEl.pause();
      if (this.synthTimer !== null) {
        window.clearInterval(this.synthTimer);
        this.synthTimer = null;
      }
      return;
    }
    if (track) {
      if (track.isLocalFile && this.mediaEl && this.currentTrack?.id === track.id) {
        void this.mediaEl.play().catch(() => {});
      } else {
        this.startTrack(track, dsp, dac);
      }
    }
  }

  public async setOutputSinkId(sinkDeviceId: string | undefined): Promise<void> {
    if (!sinkDeviceId) return;
    this.activeSinkId = sinkDeviceId;
    if (this.ctx) {
      const ctxWithSink = this.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
      if (typeof ctxWithSink.setSinkId === 'function') {
        try {
          await ctxWithSink.setSinkId(sinkDeviceId);
        } catch {
          // Sink routing permission unavailable
        }
      }
    }
    if (this.mediaEl) {
      const elWithSink = this.mediaEl as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
      if (typeof elWithSink.setSinkId === 'function') {
        try {
          await elWithSink.setSinkId(sinkDeviceId);
        } catch {
          // Sink routing unavailable
        }
      }
    }
  }

  public seekLocalMedia(seconds: number): void {
    if (this.mediaEl && this.currentTrack?.isLocalFile) {
      this.mediaEl.currentTime = seconds;
    }
  }

  public getCurrentMediaTimeSec(): number | null {
    if (this.mediaEl && this.currentTrack?.isLocalFile) {
      return Number.isFinite(this.mediaEl.currentTime) ? this.mediaEl.currentTime : null;
    }
    return null;
  }

  public getMediaDurationSec(): number | null {
    if (this.mediaEl && this.currentTrack?.isLocalFile && Number.isFinite(this.mediaEl.duration) && this.mediaEl.duration > 0) {
      return this.mediaEl.duration;
    }
    return null;
  }

  public getSpectrumData(outArray: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.isPlaying) return false;
    this.analyser.getByteFrequencyData(outArray);
    let sum = 0;
    for (let i = 0; i < outArray.length; i++) sum += outArray[i];
    return sum / outArray.length > 3;
  }

  public getTimeDomainData(outArray: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.isPlaying) return false;
    this.analyser.getByteTimeDomainData(outArray);
    let dev = 0;
    for (let i = 0; i < outArray.length; i++) dev += Math.abs(outArray[i] - 128);
    return dev / outArray.length > 1.5;
  }

  public getStereoLevels(): { left: number; right: number } {
    if (!this.vuAnalyserL || !this.vuAnalyserR || !this.isPlaying) {
      return { left: 0, right: 0 };
    }
    const bufL = new Uint8Array(this.vuAnalyserL.fftSize);
    const bufR = new Uint8Array(this.vuAnalyserR.fftSize);
    this.vuAnalyserL.getByteTimeDomainData(bufL);
    this.vuAnalyserR.getByteTimeDomainData(bufR);

    const calcRms = (buf: Uint8Array) => {
      let sq = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = (buf[i] - 128) / 128;
        sq += v * v;
      }
      return Math.min(1, Math.sqrt(sq / buf.length) * 3.2);
    };

    return { left: calcRms(bufL), right: calcRms(bufR) };
  }

  private stopSourceOnly(): void {
    if (this.synthTimer !== null) {
      window.clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
    if (this.mediaEl) {
      this.mediaEl.pause();
    }
  }

  private triggerSynthNote(): void {
    if (!this.ctx || !this.inputNode || !this.currentTrack?.synthProfile) return;
    if (this.ctx.state === 'suspended') return;

    const { rootHz, scaleIntervals, timbre } = this.currentTrack.synthProfile;
    const semitone = scaleIntervals[this.stepIndex % scaleIntervals.length];
    const octaveShift = this.stepIndex % 8 === 0 ? 0.5 : 1;
    this.stepIndex += 1;

    const freq = rootHz * Math.pow(2, semitone / 12) * octaveShift;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const harmonic = this.ctx.createOscillator();
    const env = this.ctx.createGain();

    if (timbre === 'warm-piano') {
      osc.type = 'triangle';
      harmonic.type = 'sine';
      harmonic.frequency.value = freq * 2;
    } else if (timbre === 'analog-pad') {
      osc.type = 'sawtooth';
      harmonic.type = 'sine';
      harmonic.frequency.value = freq * 0.5;
    } else if (timbre === 'cello-strings') {
      osc.type = 'sawtooth';
      harmonic.type = 'triangle';
      harmonic.frequency.value = freq * 1.5;
    } else if (timbre === 'acoustic-pluck') {
      osc.type = 'triangle';
      harmonic.type = 'triangle';
      harmonic.frequency.value = freq * 2;
    } else {
      osc.type = 'sine';
      harmonic.type = 'sine';
      harmonic.frequency.value = freq * 3;
    }

    osc.frequency.setValueAtTime(freq, now);

    const attack = timbre === 'analog-pad' || timbre === 'cello-strings' ? 0.25 : 0.02;
    const decay = timbre === 'acoustic-pluck' ? 0.65 : 1.35;

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.16, now + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, now + attack + decay);

    const harmGain = this.ctx.createGain();
    harmGain.gain.value = 0.22;

    osc.connect(env);
    harmonic.connect(harmGain);
    harmGain.connect(env);
    env.connect(this.inputNode);

    osc.start(now);
    harmonic.start(now);
    osc.stop(now + attack + decay + 0.05);
    harmonic.stop(now + attack + decay + 0.05);
  }
}

export const vesperAudio = new VesperAudioEngine();
