import { dbToLinearGain, resolveEffectiveDsp } from '../core/libraryEngine';
import { EQ_FREQUENCIES } from '../core/types';
import type { DacDeviceProfile, DspSettings, Track } from '../core/types';
import { notifyNativePlaybackState } from '../core/androidBridge';
import { getOrCreateSeedWavUrl } from './wavGenerator';

export interface PlaybackEngineCallbacks {
  onEnded?: () => void;
  onTimeUpdate?: (timeSec: number, durationSec: number | null) => void;
  onAudioError?: (message: string) => void;
}

export interface AudioOutputDiagnostics {
  signalPath: 'Pure Direct Native Audio' | 'HiBy WebAudio DSP (64-bit Float)';
  contextSampleRateHz: number | null;
  baseLatencyMs: number | null;
  outputLatencyMs: number | null;
  sinkIdSupported: boolean;
}

/**
 * Dual-Path Hi-Fi Playback & DSP Engine:
 * 1. pureMediaEl (Pure Direct Path): NEVER wired through AudioContext.createMediaElementSource().
 *    Plays native lossless streams straight to OS AudioTrack / USB-C sinkId without 48kHz WebAudio
 *    resampling, mixer gain crushing, or JS-thread buffer stutters.
 * 2. dspMediaEl (DSP Path): Connected through WebAudio 64-bit float chain (Pre-amp -> 10-band GEQ ->
 *    12-band PEQ -> 5-band MSEB -> Bass -> Crossfeed Matrix -> Pan -> Limiter -> Analyser) ONLY when
 *    DSP Mode is turned on (!dsp.pureMode).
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
  private limiterNode: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private vuSplitter: ChannelSplitterNode | null = null;
  private vuAnalyserL: AnalyserNode | null = null;
  private vuAnalyserR: AnalyserNode | null = null;

  // Dual media elements: pure bypass element vs WebAudio DSP element
  private pureMediaEl: HTMLAudioElement | null = null;
  private dspMediaEl: HTMLAudioElement | null = null;
  private dspMediaSource: MediaElementAudioSourceNode | null = null;
  private activeMode: 'pure' | 'dsp' = 'pure';

  private activeSinkId: string | null = null;
  private currentTrack: Track | null = null;
  private isPlaying = false;
  private playbackSpeed = 1;
  private isDemoLoop = false;
  private demoVirtualTimeSec = 0;
  private lastClockMs = 0;
  private callbacks: PlaybackEngineCallbacks = {};

  public setCallbacks(cb: PlaybackEngineCallbacks): void {
    this.callbacks = cb;
  }

  private ensurePureAudioElement(): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null;
    if (!this.pureMediaEl) {
      const el = new Audio();
      el.preload = 'auto';
      el.setAttribute('playsinline', 'true');
      this.attachElementListeners(el, 'pure');
      this.pureMediaEl = el;
      if (this.activeSinkId) {
        void this.applySinkToElement(el, this.activeSinkId);
      }
    }
    return this.pureMediaEl;
  }

  private ensureDspAudioElement(): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null;
    const ctx = this.ensureContext();
    if (!this.dspMediaEl) {
      const el = new Audio();
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      el.setAttribute('playsinline', 'true');
      this.attachElementListeners(el, 'dsp');
      this.dspMediaEl = el;
      if (ctx && this.inputNode && !this.dspMediaSource) {
        try {
          this.dspMediaSource = ctx.createMediaElementSource(el);
          this.dspMediaSource.connect(this.inputNode);
        } catch {
          // Ignore if already attached
        }
      }
      if (this.activeSinkId) {
        void this.applySinkToElement(el, this.activeSinkId);
      }
    }
    return this.dspMediaEl;
  }

  private attachElementListeners(el: HTMLAudioElement, kind: 'pure' | 'dsp'): void {
    el.addEventListener('timeupdate', () => {
      if (this.activeMode !== kind) return;
      if (this.isDemoLoop) return;
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null;
      this.callbacks.onTimeUpdate?.(el.currentTime, dur);
    });
    el.addEventListener('ended', () => {
      if (this.activeMode !== kind) return;
      if (this.isDemoLoop) return;
      this.callbacks.onEnded?.();
    });
    el.addEventListener('error', () => {
      if (this.activeMode !== kind) return;
      const errCode = el.error?.code;
      if (errCode === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED || errCode === MediaError.MEDIA_ERR_DECODE) {
        this.callbacks.onAudioError?.(
          'Browser codec cannot decode this container natively (e.g. DSD/ALAC requires native Android APK decoder).'
        );
      }
    });
  }

  private getActiveElement(): HTMLAudioElement | null {
    return this.activeMode === 'pure' ? this.pureMediaEl : this.dspMediaEl;
  }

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
      this.crossfeedDelayL.delayTime.value = 0.0003;
      this.crossfeedDelayR.delayTime.value = 0.0003;
      this.crossfeedFilterL = this.ctx.createBiquadFilter();
      this.crossfeedFilterL.type = 'lowpass';
      this.crossfeedFilterL.frequency.value = 1800;
      this.crossfeedFilterR = this.ctx.createBiquadFilter();
      this.crossfeedFilterR.type = 'lowpass';
      this.crossfeedFilterR.frequency.value = 1800;

      this.panner = this.ctx.createStereoPanner();
      this.limiterNode = this.ctx.createDynamicsCompressor();
      this.limiterNode.threshold.value = -0.8;
      this.limiterNode.knee.value = 2;
      this.limiterNode.ratio.value = 12;
      this.limiterNode.attack.value = 0.002;
      this.limiterNode.release.value = 0.08;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.92;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.82;

      this.vuSplitter = this.ctx.createChannelSplitter(2);
      this.vuAnalyserL = this.ctx.createAnalyser();
      this.vuAnalyserL.fftSize = 128;
      this.vuAnalyserR = this.ctx.createAnalyser();
      this.vuAnalyserR.fftSize = 128;

      const chainNodes: AudioNode[] = [
        this.inputNode,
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

      this.splitter.connect(this.llGain, 0);
      this.llGain.connect(this.merger, 0, 0);
      this.splitter.connect(this.rrGain, 1);
      this.rrGain.connect(this.merger, 0, 1);

      this.splitter.connect(this.crossfeedFilterL, 0);
      this.crossfeedFilterL.connect(this.crossfeedDelayL);
      this.crossfeedDelayL.connect(this.lrGain);
      this.lrGain.connect(this.merger, 0, 1);

      this.splitter.connect(this.crossfeedFilterR, 1);
      this.crossfeedFilterR.connect(this.crossfeedDelayR);
      this.crossfeedDelayR.connect(this.rlGain);
      this.rlGain.connect(this.merger, 0, 0);

      this.merger.connect(this.panner);
      this.panner.connect(this.limiterNode);
      this.limiterNode.connect(this.masterGain);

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

  private resolveAudioSrc(track: Track): { src: string; isDemoLoop: boolean } | null {
    if (track.isLocalFile && track.objectUrl) {
      return { src: track.objectUrl, isDemoLoop: false };
    }
    if (track.synthProfile) {
      return { src: getOrCreateSeedWavUrl(track.id, track.synthProfile), isDemoLoop: true };
    }
    return null;
  }

  private computePureVolume(dac: DacDeviceProfile): number {
    // Pure direct path: preserve full dynamic headroom (0dB = 1.0, smoothly mapped from DAC step)
    if (dac.bitPerfectEnabled && dac.usbExclusiveMode) {
      // Hardware volume handles attenuation on external UAC2 DAC; keep browser stream full 1.0
      return dac.hasHardwareVolume ? 1.0 : Math.min(1, Math.max(0.02, dac.volumeStep / 100));
    }
    const linear = dbToLinearGain(dac.currentDb);
    return Math.min(1.0, Math.max(0.02, linear));
  }

  public applyDspAndVolume(track: Track | null, dsp: DspSettings, dac: DacDeviceProfile): void {
    this.playbackSpeed = dsp.playbackSpeed;
    const effective = resolveEffectiveDsp(track, dsp, dac);
    const desiredMode: 'pure' | 'dsp' = effective.isBitPerfectPath ? 'pure' : 'dsp';

    // Live-switch cleanly between Pure Direct <audio> and DSP WebAudio <audio> without resetting song
    if (desiredMode !== this.activeMode && this.currentTrack) {
      const currentEl = this.getActiveElement();
      const resumeTime = this.getLiveTimeSec() ?? 0;
      const shouldResume = this.isPlaying;
      if (currentEl) currentEl.pause();
      this.activeMode = desiredMode;
      const targetEl =
        desiredMode === 'pure' ? this.ensurePureAudioElement() : this.ensureDspAudioElement();
      const resolved = this.resolveAudioSrc(this.currentTrack);
      if (targetEl && resolved) {
        if (targetEl.src !== resolved.src) {
          targetEl.src = resolved.src;
        }
        targetEl.loop = resolved.isDemoLoop;
        targetEl.playbackRate = dsp.playbackSpeed;
        targetEl.volume = desiredMode === 'pure' ? this.computePureVolume(dac) : 1.0;
        const clampedSeek = resolved.isDemoLoop
          ? resumeTime % Math.max(1, targetEl.duration || 12)
          : resumeTime;
        try {
          targetEl.currentTime = clampedSeek;
        } catch {
          // Ignore seek before metadata
        }
        if (shouldResume) {
          void targetEl.play().catch(() => {});
        }
      }
    } else {
      this.activeMode = desiredMode;
    }

    if (this.pureMediaEl) {
      this.pureMediaEl.playbackRate = dsp.playbackSpeed;
      this.pureMediaEl.volume = this.computePureVolume(dac);
    }
    if (this.dspMediaEl) {
      this.dspMediaEl.playbackRate = dsp.playbackSpeed;
      this.dspMediaEl.volume = 1.0;
    }

    if (dac.sinkDeviceId && dac.sinkDeviceId !== this.activeSinkId) {
      void this.setOutputSinkId(dac.sinkDeviceId);
    }

    if (desiredMode === 'pure') {
      return;
    }

    const ctx = this.ensureContext();
    if (
      !ctx ||
      !this.preampNode ||
      !this.masterGain ||
      !this.panner ||
      !this.bassFilter ||
      !this.llGain ||
      !this.rrGain ||
      !this.lrGain ||
      !this.rlGain ||
      !this.crossfeedFilterL ||
      !this.crossfeedFilterR ||
      !this.limiterNode
    ) {
      return;
    }

    const now = ctx.currentTime;
    this.preampNode.gain.setTargetAtTime(dbToLinearGain(effective.effectivePreampDb), now, 0.03);

    this.geqFilters.forEach((filter, i) => {
      filter.gain.setTargetAtTime(effective.effectiveBandGains[i] ?? 0, now, 0.03);
    });

    this.peqFilters.forEach((filter, i) => {
      const band = dsp.parametricBands[i];
      if (effective.eqActive && effective.eqMode === 'parametric' && band && band.enabled) {
        filter.type = band.type;
        filter.frequency.setTargetAtTime(Math.max(20, Math.min(20000, band.freqHz)), now, 0.03);
        filter.Q.setTargetAtTime(Math.max(0.3, Math.min(12, band.q)), now, 0.03);
        filter.gain.setTargetAtTime(band.gainDb, now, 0.03);
      } else {
        filter.type = 'peaking';
        filter.gain.setTargetAtTime(0, now, 0.03);
      }
    });

    this.msebFilters.forEach((filter, i) => {
      const m = effective.msebFilters[i];
      if (m) {
        filter.type = m.type;
        filter.frequency.setTargetAtTime(m.freqHz, now, 0.03);
        filter.Q.setTargetAtTime(m.q, now, 0.03);
        filter.gain.setTargetAtTime(m.gainDb, now, 0.03);
      } else {
        filter.gain.setTargetAtTime(0, now, 0.03);
      }
    });

    this.bassFilter.gain.setTargetAtTime(effective.effectiveBassBoostDb, now, 0.03);
    this.panner.pan.setTargetAtTime(effective.effectiveBalance, now, 0.03);

    // Enable gentle safety limiter only when requested, otherwise transparent ratio=1
    this.limiterNode.ratio.setTargetAtTime(dsp.limiterEnabled ? 12 : 1, now, 0.04);

    if (effective.monoMode) {
      this.crossfeedFilterL.frequency.setTargetAtTime(20000, now, 0.03);
      this.crossfeedFilterR.frequency.setTargetAtTime(20000, now, 0.03);
      this.llGain.gain.setTargetAtTime(0.5, now, 0.03);
      this.rrGain.gain.setTargetAtTime(0.5, now, 0.03);
      this.lrGain.gain.setTargetAtTime(0.5, now, 0.03);
      this.rlGain.gain.setTargetAtTime(0.5, now, 0.03);
    } else if (effective.channelSwap) {
      this.crossfeedFilterL.frequency.setTargetAtTime(20000, now, 0.03);
      this.crossfeedFilterR.frequency.setTargetAtTime(20000, now, 0.03);
      this.llGain.gain.setTargetAtTime(0, now, 0.03);
      this.rrGain.gain.setTargetAtTime(0, now, 0.03);
      this.lrGain.gain.setTargetAtTime(1, now, 0.03);
      this.rlGain.gain.setTargetAtTime(1, now, 0.03);
    } else {
      const cf = (effective.effectiveCrossfeedPct / 100) * 0.35;
      this.crossfeedFilterL.frequency.setTargetAtTime(1800, now, 0.03);
      this.crossfeedFilterR.frequency.setTargetAtTime(1800, now, 0.03);
      this.llGain.gain.setTargetAtTime(1 - cf * 0.3, now, 0.03);
      this.rrGain.gain.setTargetAtTime(1 - cf * 0.3, now, 0.03);
      this.lrGain.gain.setTargetAtTime(cf, now, 0.03);
      this.rlGain.gain.setTargetAtTime(cf, now, 0.03);
    }

    const dacLinear = dbToLinearGain(dac.currentDb);
    const rgLinear = dbToLinearGain(effective.effectiveReplayGainDb);
    const targetGain = Math.min(1.0, Math.max(0, dacLinear * rgLinear));
    this.masterGain.gain.setTargetAtTime(targetGain, now, 0.03);
  }

  public startTrack(track: Track, dsp: DspSettings, dac: DacDeviceProfile, startAtSec = 0): void {
    this.stopBothElements();
    this.currentTrack = track;
    this.isPlaying = true;
    this.demoVirtualTimeSec = startAtSec;
    this.lastClockMs = performance.now();

    const effective = resolveEffectiveDsp(track, dsp, dac);
    this.activeMode = effective.isBitPerfectPath ? 'pure' : 'dsp';

    const el =
      this.activeMode === 'pure' ? this.ensurePureAudioElement() : this.ensureDspAudioElement();
    this.applyDspAndVolume(track, dsp, dac);

    const resolved = this.resolveAudioSrc(track);
    if (el && resolved) {
      this.isDemoLoop = resolved.isDemoLoop;
      el.src = resolved.src;
      el.loop = resolved.isDemoLoop;
      el.playbackRate = dsp.playbackSpeed;
      el.volume = this.activeMode === 'pure' ? this.computePureVolume(dac) : 1.0;
      try {
        el.currentTime = resolved.isDemoLoop ? 0 : startAtSec;
      } catch {
        // Ignore seek before metadata
      }
      void el.play().catch(() => {});
    }

    notifyNativePlaybackState({ track, isPlaying: true, positionSec: startAtSec });
  }

  public setPlayingState(playing: boolean, track: Track | null, dsp: DspSettings, dac: DacDeviceProfile): void {
    this.isPlaying = playing;
    this.lastClockMs = performance.now();

    if (!playing) {
      if (this.pureMediaEl) this.pureMediaEl.pause();
      if (this.dspMediaEl) this.dspMediaEl.pause();
      notifyNativePlaybackState({
        track,
        isPlaying: false,
        positionSec: this.getLiveTimeSec() ?? 0,
      });
      return;
    }

    if (track) {
      const el = this.getActiveElement();
      if (el && el.src && this.currentTrack?.id === track.id) {
        this.applyDspAndVolume(track, dsp, dac);
        void el.play().catch(() => {});
        notifyNativePlaybackState({
          track,
          isPlaying: true,
          positionSec: this.getLiveTimeSec() ?? 0,
        });
      } else {
        this.startTrack(track, dsp, dac, this.demoVirtualTimeSec);
      }
    }
  }

  private async applySinkToElement(el: HTMLAudioElement, sinkDeviceId: string): Promise<void> {
    const elWithSink = el as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
    if (typeof elWithSink.setSinkId === 'function') {
      try {
        await elWithSink.setSinkId(sinkDeviceId);
      } catch {
        // Sink routing unavailable in browser sandbox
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
          // Ignore sink errors
        }
      }
    }
    if (this.pureMediaEl) await this.applySinkToElement(this.pureMediaEl, sinkDeviceId);
    if (this.dspMediaEl) await this.applySinkToElement(this.dspMediaEl, sinkDeviceId);
  }

  public seekLocalMedia(seconds: number): void {
    const clamped = Math.max(0, seconds);
    this.demoVirtualTimeSec = clamped;
    this.lastClockMs = performance.now();
    const el = this.getActiveElement();
    if (!el) return;
    if (this.isDemoLoop) {
      const loopDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 12;
      el.currentTime = clamped % loopDur;
      return;
    }
    if (this.currentTrack?.isLocalFile) {
      el.currentTime = clamped;
    }
  }

  public getCurrentMediaTimeSec(): number | null {
    const el = this.getActiveElement();
    if (el && this.currentTrack?.isLocalFile && !this.isDemoLoop) {
      return Number.isFinite(el.currentTime) ? el.currentTime : null;
    }
    return null;
  }

  /**
   * Returns smooth real-time playback position for high-frequency lyric highlighting / scrubbers
   * without triggering root App re-renders 20x/second.
   */
  public getLiveTimeSec(): number | null {
    const direct = this.getCurrentMediaTimeSec();
    if (direct !== null) return direct;
    if (!this.currentTrack) return null;
    if (!this.isPlaying) return this.demoVirtualTimeSec;
    const elapsed = Math.max(0, (performance.now() - this.lastClockMs) / 1000) * this.playbackSpeed;
    return this.demoVirtualTimeSec + elapsed;
  }

  public advanceDemoClock(elapsedSec: number): number {
    this.demoVirtualTimeSec += elapsedSec;
    this.lastClockMs = performance.now();
    return this.demoVirtualTimeSec;
  }

  public resetDemoClock(sec = 0): void {
    this.demoVirtualTimeSec = sec;
    this.lastClockMs = performance.now();
  }

  public getMediaDurationSec(): number | null {
    const el = this.getActiveElement();
    if (
      el &&
      this.currentTrack?.isLocalFile &&
      !this.isDemoLoop &&
      Number.isFinite(el.duration) &&
      el.duration > 0
    ) {
      return el.duration;
    }
    return null;
  }

  public getDiagnostics(): AudioOutputDiagnostics {
    const pureEl = this.pureMediaEl as (HTMLAudioElement & { setSinkId?: unknown }) | null;
    return {
      signalPath:
        this.activeMode === 'pure'
          ? 'Pure Direct Native Audio'
          : 'HiBy WebAudio DSP (64-bit Float)',
      contextSampleRateHz: this.ctx?.sampleRate ?? null,
      baseLatencyMs: this.ctx ? Math.round((this.ctx.baseLatency ?? 0) * 1000) : null,
      outputLatencyMs:
        this.ctx && typeof (this.ctx as AudioContext & { outputLatency?: number }).outputLatency === 'number'
          ? Math.round(((this.ctx as AudioContext & { outputLatency?: number }).outputLatency ?? 0) * 1000)
          : null,
      sinkIdSupported: Boolean(pureEl && typeof pureEl.setSinkId === 'function'),
    };
  }

  public getSpectrumData(outArray: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.isPlaying || this.activeMode === 'pure') return false;
    this.analyser.getByteFrequencyData(outArray);
    let sum = 0;
    for (let i = 0; i < outArray.length; i++) sum += outArray[i];
    return sum / outArray.length > 3;
  }

  public getTimeDomainData(outArray: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.isPlaying || this.activeMode === 'pure') return false;
    this.analyser.getByteTimeDomainData(outArray);
    let dev = 0;
    for (let i = 0; i < outArray.length; i++) dev += Math.abs(outArray[i] - 128);
    return dev / outArray.length > 1.5;
  }

  public getStereoLevels(): { left: number; right: number } {
    if (!this.vuAnalyserL || !this.vuAnalyserR || !this.isPlaying || this.activeMode === 'pure') {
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

  private stopBothElements(): void {
    if (this.pureMediaEl) this.pureMediaEl.pause();
    if (this.dspMediaEl) this.dspMediaEl.pause();
  }
}

export const vesperAudio = new VesperAudioEngine();
