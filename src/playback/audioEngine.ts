import {
  buildNativeDspPayload,
  clampSeekSec,
  computeAnalogWarmthSample,
  computeAnalogWarmthShelfGains,
  computeCumulativeHeadroomDb,
  dbToLinearGain,
  resolveEffectiveDsp,
  resolveOtherAppAudioMode,
  shouldUseHardwareVolume,
} from '../core/libraryEngine';
import { EQ_FREQUENCIES } from '../core/types';
import type {
  AnalogWarmthMode,
  DacDeviceProfile,
  DspSettings,
  OtherAppAudioMode,
  ReverbPreset,
  Track,
} from '../core/types';
import {
  controlNativePlaybackOnAndroid,
  getAndroidBridge,
  getNativeLiveAudioMeter,
  getNativePlaybackSnapshot,
  hasNativePlaybackEngine,
  isNativeAndroidMediaUri,
  notifyNativePlaybackState,
  playNativeQueueOnAndroid,
  type NativePlaybackSnapshot,
} from '../core/androidBridge';
import { getOrCreateSeedWavUrl } from './wavGenerator';

export interface PlaybackEngineCallbacks {
  onEnded?: () => void;
  onTimeUpdate?: (timeSec: number, durationSec: number | null) => void;
  onAudioError?: (message: string) => void;
  onAutoCrossfadeAdvance?: (incomingTrack: Track) => void;
}

export interface AudioOutputDiagnostics {
  signalPath:
    | 'Pure Direct Native Audio'
    | 'Android Foreground Native Engine'
    | 'HiBy WebAudio DSP (64-bit Float)';
  contextSampleRateHz: number | null;
  baseLatencyMs: number | null;
  outputLatencyMs: number | null;
  sinkIdSupported: boolean;
  activeDigitalFilter?: DacDeviceProfile['digitalFilter'];
  effectiveGainStageDb?: number;
  activeResamplerQuality?: DspSettings['resamplerQuality'];
  bufferCapacityMs?: number | null;
  underrunCount?: number | null;
}

/**
 * Tri-Path Hi-Fi Playback & DSP Engine:
 * 1. native (Android APK Foreground MediaService): Runs MediaPlayer + AudioEffect EQ inside
 *    VesperMediaService so Back button, Lock Screen, and Recents swipe NEVER interrupt music.
 * 2. pureMediaEl (Pure Direct Web/Desktop Path): Unmodified HTMLAudioElement bypass path.
 * 3. dspMediaEl (HiBy WebAudio DSP Path): 64-bit float chain (Pre-amp -> 10-band GEQ -> 12-band PEQ ->
 *    5-band MSEB -> Bass -> Crossfeed Matrix -> Pan -> Limiter -> Analyser).
 */
class VesperAudioEngine {
  private ctx: AudioContext | null = null;
  private inputNode: GainNode | null = null;
  private preampNode: GainNode | null = null;
  private geqFilters: BiquadFilterNode[] = [];
  private peqFilters: BiquadFilterNode[] = [];
  private msebFilters: BiquadFilterNode[] = [];
  private bassFilter: BiquadFilterNode | null = null;
  private loudnessLowFilter: BiquadFilterNode | null = null;
  private loudnessHighFilter: BiquadFilterNode | null = null;
  private analogShaperNode: WaveShaperNode | null = null;
  private analogWarmLowFilter: BiquadFilterNode | null = null;
  private analogWarmHighFilter: BiquadFilterNode | null = null;
  private dacFilterPresenceNode: BiquadFilterNode | null = null;
  private dacFilterShelfNode: BiquadFilterNode | null = null;
  private activeAnalogCurveKey: AnalogWarmthMode | null = null;

  // Mid-Side Stereo Virtualizer + Karaoke vocal-cancel matrix
  private virtSplitter: ChannelSplitterNode | null = null;
  private virtMerger: ChannelMergerNode | null = null;
  private virtLL: GainNode | null = null;
  private virtRR: GainNode | null = null;
  private virtLR: GainNode | null = null;
  private virtRL: GainNode | null = null;
  private vocalCancelSplitter: ChannelSplitterNode | null = null;
  private vocalCancelMerger: ChannelMergerNode | null = null;
  private vocalDryL: GainNode | null = null;
  private vocalDryR: GainNode | null = null;
  private vocalSideL: GainNode | null = null;
  private vocalSideR: GainNode | null = null;
  private vocalSideInvL: GainNode | null = null;
  private vocalSideInvR: GainNode | null = null;
  private vocalMidHpfL: BiquadFilterNode | null = null;
  private vocalMidHpfR: BiquadFilterNode | null = null;
  private vocalBassLpf: BiquadFilterNode | null = null;
  private vocalBassGain: GainNode | null = null;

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
  private reverbDryGain: GainNode | null = null;
  private reverbWetGain: GainNode | null = null;
  private reverbConvolver: ConvolverNode | null = null;
  private activeReverbImpulseKey: string | null = null;
  private nightCompressorNode: DynamicsCompressorNode | null = null;
  private nightMakeupGain: GainNode | null = null;
  private limiterNode: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private vuSplitter: ChannelSplitterNode | null = null;
  private vuAnalyserL: AnalyserNode | null = null;
  private vuAnalyserR: AnalyserNode | null = null;

  // Non-destructive read-only side-chain analyzer for Web Pure Mode (never touches pureMediaEl bit-exact path)
  private pureTapEl: HTMLAudioElement | null = null;
  private pureTapSource: MediaElementAudioSourceNode | null = null;
  private pureTapAnalyser: AnalyserNode | null = null;
  private pureTapVuSplitter: ChannelSplitterNode | null = null;
  private pureTapVuL: AnalyserNode | null = null;
  private pureTapVuR: AnalyserNode | null = null;
  private pureTapSilentSink: GainNode | null = null;
  private pureTapSrc: string | null = null;
  private pureTapSyncError = false;

  private pureMediaEl: HTMLAudioElement | null = null;
  private dspMediaEl: HTMLAudioElement | null = null;
  private dspMediaSource: MediaElementAudioSourceNode | null = null;
  private dspDeckGainPrimary: GainNode | null = null;
  private dspStandbyEl: HTMLAudioElement | null = null;
  private dspStandbySource: MediaElementAudioSourceNode | null = null;
  private dspDeckGainStandby: GainNode | null = null;
  private activeMode: 'pure' | 'dsp' | 'native' = 'pure';

  private activeSinkId: string | null = null;
  private currentTrack: Track | null = null;
  private isPlaying = false;
  private playbackSpeed = 1;
  private effectiveWebPlaybackRate = 1;
  private isDemoLoop = false;
  private demoVirtualTimeSec = 0;
  private lastClockMs = 0;
  private pendingWebSeekSec: number | null = null;
  private nativeTrackId: string | null = null;
  private nativePosSec = 0;
  private nativeDurationSec: number | null = null;
  private nativeRmsL = 0;
  private nativeRmsR = 0;
  private nativePeakL = 0;
  private nativePeakR = 0;
  private nativeBass = 0;
  private nativeBassPeak = 0;
  private nativeVocal = 0;
  private nativeOutputLatencyMs = 32;
  private nativeBufferCapacityMs: number | null = null;
  private nativeUnderrunCount: number | null = null;
  private nativeHasLiveMeter = false;
  private meshSyncOffsetMs = 0;
  private lastPureTapSeekMs = 0;
  private vuBufL: Uint8Array<ArrayBuffer> | null = null;
  private vuBufR: Uint8Array<ArrayBuffer> | null = null;
  private freqBuf: Uint8Array<ArrayBuffer> | null = null;
  private readonly topKScratch = new Float64Array(8);
  private standbyEl: HTMLAudioElement | null = null;
  private standbyTrackId: string | null = null;
  private standbySrc: string | null = null;
  private gaplessPlaybackEnabled = true;
  private crossfadeSecConfigured = 0;
  private crossfadeNextTrack: Track | null = null;
  private crossfadeActive = false;
  private crossfadeInFlightTrackId: string | null = null;
  private crossfadeTimerId: number | null = null;
  private crossfadeOverrideSec: number | null = null;
  private skipSilenceEnabled = false;
  private smoothPlayPauseFadeEnabled = true;
  private pauseFadeTimer: number | null = null;
  private ignoreAudioFocusEnabled = false;
  private otherAppAudioModeSetting: OtherAppAudioMode = 'pause';
  private lastNativePollMs = 0;
  private sleepFadeFactor = 1.0;
  private focusDuckFactor = 1.0;
  private lastActiveDac: DacDeviceProfile | null = null;
  private lastAppliedDspSettings: DspSettings | null = null;
  private lastTargetGainLinear = 1.0;
  private lastNativeQueueSignature: string | null = null;
  private lastAppliedDspFingerprint: string | null = null;
  private callbacks: PlaybackEngineCallbacks = {};

  public setCallbacks(cb: PlaybackEngineCallbacks): void {
    this.callbacks = cb;
  }

  public isNativeMode(): boolean {
    return this.activeMode === 'native';
  }

  public getNativeTrackId(): string | null {
    return this.nativeTrackId;
  }

  public setMeshSyncOffsetMs(offsetMs: number): void {
    const num = Number(offsetMs);
    this.meshSyncOffsetMs = Number.isFinite(num)
      ? Math.max(-150, Math.min(350, Math.round(num)))
      : 0;
  }

  public getDetectedOutputLatencyMs(): number {
    return this.nativeOutputLatencyMs;
  }

  public syncNativeSnapshot(snapshot: NativePlaybackSnapshot): void {
    if (!snapshot.nativeActive) return;
    this.activeMode = 'native';
    this.isPlaying = snapshot.isPlaying;
    if (snapshot.trackId) {
      this.nativeTrackId = snapshot.trackId;
    }
    this.nativePosSec = Math.max(0, snapshot.positionSec || 0);
    if (snapshot.durationSec > 0) {
      this.nativeDurationSec = snapshot.durationSec;
    }
    if (!this.nativeHasLiveMeter) {
      if (typeof snapshot.rmsL === 'number' && Number.isFinite(snapshot.rmsL)) {
        this.nativeRmsL = Math.min(1, Math.max(0, snapshot.rmsL));
      }
      if (typeof snapshot.rmsR === 'number' && Number.isFinite(snapshot.rmsR)) {
        this.nativeRmsR = Math.min(1, Math.max(0, snapshot.rmsR));
      }
      if (typeof snapshot.peakL === 'number' && Number.isFinite(snapshot.peakL)) {
        this.nativePeakL = Math.min(1, Math.max(0, snapshot.peakL));
      } else if (typeof snapshot.rmsL === 'number' && Number.isFinite(snapshot.rmsL)) {
        this.nativePeakL = this.nativeRmsL;
      }
      if (typeof snapshot.peakR === 'number' && Number.isFinite(snapshot.peakR)) {
        this.nativePeakR = Math.min(1, Math.max(0, snapshot.peakR));
      } else if (typeof snapshot.rmsR === 'number' && Number.isFinite(snapshot.rmsR)) {
        this.nativePeakR = this.nativeRmsR;
      }
    }
    if (typeof snapshot.bufferCapacityMs === 'number' && Number.isFinite(snapshot.bufferCapacityMs)) {
      this.nativeBufferCapacityMs = snapshot.bufferCapacityMs;
    }
    if (typeof snapshot.underrunCount === 'number' && Number.isFinite(snapshot.underrunCount)) {
      this.nativeUnderrunCount = snapshot.underrunCount;
    }
    this.lastClockMs = performance.now();
  }

  public configureSmartCrossfade(options: {
    crossfadeSec: number;
    nextTrack: Track | null;
  }): void {
    const safeSec =
      this.activeMode === 'dsp' && Number.isFinite(options.crossfadeSec)
        ? Math.max(0, Math.min(12, options.crossfadeSec))
        : 0;
    this.crossfadeSecConfigured = safeSec;
    this.crossfadeOverrideSec = Number.isFinite(options.crossfadeSec)
      ? Math.max(0, Math.min(12, options.crossfadeSec))
      : 0;
    this.crossfadeNextTrack = options.nextTrack;
    if (safeSec <= 0 || !options.nextTrack) {
      this.cancelInFlightCrossfade();
      return;
    }
    this.prebufferNextTrack(options.nextTrack, true);
  }

  private cancelInFlightCrossfade(): void {
    if (this.crossfadeTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.crossfadeTimerId);
      this.crossfadeTimerId = null;
    }
    if (this.crossfadeActive && this.dspStandbyEl) {
      try {
        this.dspStandbyEl.pause();
        this.dspStandbyEl.currentTime = 0;
      } catch {
        // Ignore standby cleanup error
      }
    }
    this.crossfadeActive = false;
    this.crossfadeInFlightTrackId = null;
    if (this.ctx) {
      const now = this.ctx.currentTime;
      if (this.dspDeckGainPrimary) {
        this.dspDeckGainPrimary.gain.cancelScheduledValues(now);
        this.dspDeckGainPrimary.gain.setTargetAtTime(1.0, now, 0.02);
      }
      if (this.dspDeckGainStandby) {
        this.dspDeckGainStandby.gain.cancelScheduledValues(now);
        this.dspDeckGainStandby.gain.setTargetAtTime(1.0, now, 0.02);
      }
    }
  }

  private beginDspEqualPowerCrossfade(incomingTrack: Track, durationSec: number): void {
    if (
      this.crossfadeActive ||
      this.activeMode !== 'dsp' ||
      !this.isPlaying ||
      !this.ctx ||
      !this.dspStandbyEl ||
      !this.dspDeckGainPrimary ||
      !this.dspDeckGainStandby
    ) {
      return;
    }
    const fadeDur = Math.max(0.4, Math.min(10, durationSec));
    this.crossfadeActive = true;
    this.crossfadeInFlightTrackId = incomingTrack.id;

    const now = this.ctx.currentTime;
    const steps = 16;
    const fadeOutCurve = new Float32Array(steps);
    const fadeInCurve = new Float32Array(steps);
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      fadeOutCurve[i] = Math.cos(t * Math.PI * 0.5);
      fadeInCurve[i] = Math.sin(t * Math.PI * 0.5);
    }

    try {
      this.dspDeckGainPrimary.gain.cancelScheduledValues(now);
      this.dspDeckGainStandby.gain.cancelScheduledValues(now);
      this.dspDeckGainPrimary.gain.setValueCurveAtTime(fadeOutCurve, now, fadeDur);
      this.dspDeckGainStandby.gain.setValueCurveAtTime(fadeInCurve, now, fadeDur);
    } catch {
      this.dspDeckGainPrimary.gain.setValueAtTime(1.0, now);
      this.dspDeckGainPrimary.gain.linearRampToValueAtTime(0.0, now + fadeDur);
      this.dspDeckGainStandby.gain.setValueAtTime(0.0, now);
      this.dspDeckGainStandby.gain.linearRampToValueAtTime(1.0, now + fadeDur);
    }

    try {
      this.dspStandbyEl.currentTime = 0;
    } catch {
      // Ignore pre-seek
    }
    this.dspStandbyEl.loop = false;
    this.dspStandbyEl.volume = 1.0;
    const effPitch = this.lastAppliedDspSettings
      ? resolveEffectiveDsp(incomingTrack, this.lastAppliedDspSettings, this.lastActiveDac!).effectivePitchSemitones
      : 0;
    this.applyElementSpeedAndPitch(this.dspStandbyEl, this.playbackSpeed, effPitch, false);
    void this.dspStandbyEl.play().catch(() => {});

    if (typeof window !== 'undefined') {
      this.crossfadeTimerId = window.setTimeout(() => {
        this.completeDspCrossfade(incomingTrack);
      }, Math.round(fadeDur * 1000));
    }
  }

  private completeDspCrossfade(incomingTrack: Track): void {
    this.crossfadeTimerId = null;
    if (
      !this.crossfadeActive ||
      this.crossfadeInFlightTrackId !== incomingTrack.id ||
      this.activeMode !== 'dsp' ||
      !this.dspStandbyEl
    ) {
      return;
    }

    const outgoingEl = this.dspMediaEl;
    const incomingEl = this.dspStandbyEl;
    const outgoingSrc = this.dspMediaSource;
    const incomingSrc = this.dspStandbySource;
    const outgoingGain = this.dspDeckGainPrimary;
    const incomingGain = this.dspDeckGainStandby;

    if (outgoingEl) {
      try {
        outgoingEl.pause();
        outgoingEl.currentTime = 0;
      } catch {
        // Ignore cleanup error
      }
    }

    this.dspMediaEl = incomingEl;
    this.dspMediaSource = incomingSrc;
    this.dspDeckGainPrimary = incomingGain;
    this.dspStandbyEl = outgoingEl;
    this.dspStandbySource = outgoingSrc;
    this.dspDeckGainStandby = outgoingGain;

    this.standbyTrackId = null;
    this.standbySrc = null;
    this.crossfadeActive = false;
    this.crossfadeInFlightTrackId = null;
    this.crossfadeNextTrack = null;

    if (this.ctx) {
      const now = this.ctx.currentTime;
      if (this.dspDeckGainPrimary) {
        this.dspDeckGainPrimary.gain.cancelScheduledValues(now);
        this.dspDeckGainPrimary.gain.setTargetAtTime(1.0, now, 0.015);
      }
      if (this.dspDeckGainStandby) {
        this.dspDeckGainStandby.gain.cancelScheduledValues(now);
        this.dspDeckGainStandby.gain.setTargetAtTime(1.0, now, 0.015);
      }
    }

    this.currentTrack = incomingTrack;
    this.demoVirtualTimeSec = Number.isFinite(incomingEl.currentTime) ? incomingEl.currentTime : 0;
    this.lastClockMs = performance.now();
    this.callbacks.onAutoCrossfadeAdvance?.(incomingTrack);
  }

  public prebufferNextTrack(nextTrack: Track | null, forcePreload = false): void {
    const allowPrebuffer =
      this.gaplessPlaybackEnabled || forcePreload || this.crossfadeSecConfigured > 0;
    if (
      typeof window === 'undefined' ||
      !allowPrebuffer ||
      !nextTrack ||
      this.activeMode === 'native'
    ) {
      return;
    }
    if (nextTrack.id === this.currentTrack?.id) return;
    const resolved = this.resolveAudioSrc(nextTrack);
    if (!resolved || resolved.isDemoLoop) return;
    if (this.standbyTrackId === nextTrack.id && this.standbySrc === resolved.src) return;

    if (this.activeMode === 'dsp') {
      const ctx = this.ensureContext();
      if (!this.dspStandbyEl) {
        const el = new Audio();
        el.preload = 'auto';
        el.crossOrigin = 'anonymous';
        el.setAttribute('playsinline', 'true');
        this.attachElementListeners(el, 'dsp');
        this.dspStandbyEl = el;
        const targetNode = this.dspDeckGainStandby ?? this.inputNode;
        if (ctx && targetNode && !this.dspStandbySource) {
          try {
            this.dspStandbySource = ctx.createMediaElementSource(el);
            this.dspStandbySource.connect(targetNode);
          } catch {
            // Ignore if already attached
          }
        }
        if (this.activeSinkId) {
          void this.applySinkToElement(el, this.activeSinkId);
        }
      }
      this.standbyTrackId = nextTrack.id;
      this.standbySrc = resolved.src;
      this.dspStandbyEl.src = resolved.src;
      try {
        this.dspStandbyEl.load();
      } catch {
        // Ignore preload errors
      }
      return;
    }

    if (!this.standbyEl) {
      this.standbyEl = new Audio();
      this.standbyEl.preload = 'auto';
      this.standbyEl.crossOrigin = 'anonymous';
      this.standbyEl.setAttribute('playsinline', 'true');
    }
    this.standbyTrackId = nextTrack.id;
    this.standbySrc = resolved.src;
    this.standbyEl.src = resolved.src;
    try {
      this.standbyEl.load();
    } catch {
      // Ignore preload errors
    }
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
      const targetNode = this.dspDeckGainPrimary ?? this.inputNode;
      if (ctx && targetNode && !this.dspMediaSource) {
        try {
          this.dspMediaSource = ctx.createMediaElementSource(el);
          this.dspMediaSource.connect(targetNode);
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
    el.addEventListener('loadedmetadata', () => {
      if (this.activeMode !== kind) return;
      if (this.pendingWebSeekSec !== null) {
        const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null;
        const target = clampSeekSec(this.pendingWebSeekSec, dur);
        this.pendingWebSeekSec = null;
        try {
          el.currentTime = target;
        } catch {
          // Ignore seek error
        }
      }
      if (this.isPlaying && el.paused) {
        void el.play().catch(() => {});
      }
    });

    el.addEventListener('seeked', () => {
      if (this.activeMode !== kind) return;
      // Guarantee scrubbing back to 0:00 never leaves an active track paused/stalled
      if (this.isPlaying && el.paused) {
        void el.play().catch(() => {});
      }
    });

    el.addEventListener('timeupdate', () => {
      if (this.activeMode !== kind) return;
      if (kind === 'dsp' && el !== this.dspMediaEl) return;
      if (kind === 'pure' && el !== this.pureMediaEl) return;
      if (this.isDemoLoop) return;
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null;
      if (
        kind === 'dsp' &&
        !this.crossfadeActive &&
        this.crossfadeSecConfigured > 0 &&
        this.isPlaying &&
        this.crossfadeNextTrack &&
        this.dspStandbyEl &&
        this.standbyTrackId === this.crossfadeNextTrack.id &&
        this.dspStandbyEl.readyState >= 2 &&
        dur !== null &&
        dur > 10
      ) {
        const effSpeed = Math.max(0.5, this.getEffectivePlaybackSpeed());
        const remaining = dur - el.currentTime;
        const remainingRealSec = remaining / effSpeed;
        if (remainingRealSec > 0.35 && remainingRealSec <= this.crossfadeSecConfigured + 0.15) {
          this.beginDspEqualPowerCrossfade(
            this.crossfadeNextTrack,
            Math.min(this.crossfadeSecConfigured, remainingRealSec - 0.1)
          );
        }
      }
      if (kind === 'pure' && this.isPlaying) {
        this.syncPureTapPositionIfNeeded(el.currentTime);
      }
      this.callbacks.onTimeUpdate?.(el.currentTime, dur);
    });

    el.addEventListener('stalled', () => {
      if (this.activeMode !== kind) return;
      if (kind === 'dsp' && el !== this.dspMediaEl) return;
      if (kind === 'pure' && el !== this.pureMediaEl) return;
      if (this.isPlaying && !el.ended) {
        if (kind === 'dsp' && this.ctx?.state === 'suspended') {
          void this.ctx.resume().catch(() => {});
        }
        if (el.paused) {
          void el.play().catch(() => {});
        }
      }
    });

    el.addEventListener('canplay', () => {
      if (this.activeMode !== kind) return;
      if (kind === 'dsp' && el !== this.dspMediaEl) return;
      if (kind === 'pure' && el !== this.pureMediaEl) return;
      if (this.isPlaying && el.paused && !el.ended) {
        void el.play().catch(() => {});
      }
    });

    el.addEventListener('ended', () => {
      if (this.activeMode !== kind) return;
      if (kind === 'dsp' && el !== this.dspMediaEl) return;
      if (kind === 'pure' && el !== this.pureMediaEl) return;
      if (this.isDemoLoop) return;
      if (this.crossfadeActive && this.crossfadeInFlightTrackId) {
        const target = this.crossfadeNextTrack;
        if (target && target.id === this.crossfadeInFlightTrackId) {
          this.completeDspCrossfade(target);
          return;
        }
      }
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
    if (this.activeMode === 'pure') return this.pureMediaEl;
    if (this.activeMode === 'dsp') return this.dspMediaEl;
    return null;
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
      this.dspDeckGainPrimary = this.ctx.createGain();
      this.dspDeckGainPrimary.gain.value = 1.0;
      this.dspDeckGainPrimary.connect(this.inputNode);
      this.dspDeckGainStandby = this.ctx.createGain();
      this.dspDeckGainStandby.gain.value = 1.0;
      this.dspDeckGainStandby.connect(this.inputNode);
      this.preampNode = this.ctx.createGain();

      // 10-band Graphic EQ (smooth Q=0.71 for outer shelves, surgical Q=2.15 for octave peaks)
      this.geqFilters = EQ_FREQUENCIES.map((freq, idx) => {
        const f = this.ctx!.createBiquadFilter();
        const isShelf = idx === 0 || idx === EQ_FREQUENCIES.length - 1;
        f.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
        f.frequency.value = freq;
        f.Q.value = isShelf ? 0.71 : 2.15;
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

      // 10 MageSound 8-Band+ MSEB tonal shaping slots
      const msebDefs: Array<{ freq: number; type: BiquadFilterType; q: number }> = [
        { freq: 260, type: 'lowshelf', q: 0.65 },
        { freq: 4200, type: 'highshelf', q: 0.65 },
        { freq: 55, type: 'lowshelf', q: 0.7 },
        { freq: 110, type: 'peaking', q: 0.95 },
        { freq: 240, type: 'peaking', q: 1.0 },
        { freq: 1450, type: 'peaking', q: 1.15 },
        { freq: 3400, type: 'peaking', q: 1.25 },
        { freq: 5200, type: 'peaking', q: 2.0 },
        { freq: 7800, type: 'peaking', q: 2.3 },
        { freq: 13000, type: 'highshelf', q: 0.7 },
      ];
      this.msebFilters = msebDefs.map((def) => {
        const f = this.ctx!.createBiquadFilter();
        f.type = def.type;
        f.frequency.value = def.freq;
        f.Q.value = def.q;
        f.gain.value = 0;
        return f;
      });

      this.bassFilter = this.ctx.createBiquadFilter();
      this.bassFilter.type = 'lowshelf';
      this.bassFilter.frequency.value = 85;
      this.bassFilter.Q.value = 0.71;
      this.bassFilter.gain.value = 0;

      this.loudnessLowFilter = this.ctx.createBiquadFilter();
      this.loudnessLowFilter.type = 'lowshelf';
      this.loudnessLowFilter.frequency.value = 65;
      this.loudnessLowFilter.Q.value = 0.71;
      this.loudnessLowFilter.gain.value = 0;

      this.loudnessHighFilter = this.ctx.createBiquadFilter();
      this.loudnessHighFilter.type = 'highshelf';
      this.loudnessHighFilter.frequency.value = 12000;
      this.loudnessHighFilter.Q.value = 0.71;
      this.loudnessHighFilter.gain.value = 0;

      this.analogShaperNode = this.ctx.createWaveShaper();
      this.analogShaperNode.oversample = '2x';
      this.ensureAnalogCurve('off');

      this.analogWarmLowFilter = this.ctx.createBiquadFilter();
      this.analogWarmLowFilter.type = 'lowshelf';
      this.analogWarmLowFilter.frequency.value = 140;
      this.analogWarmLowFilter.Q.value = 0.71;
      this.analogWarmLowFilter.gain.value = 0;

      this.analogWarmHighFilter = this.ctx.createBiquadFilter();
      this.analogWarmHighFilter.type = 'highshelf';
      this.analogWarmHighFilter.frequency.value = 11500;
      this.analogWarmHighFilter.Q.value = 0.71;
      this.analogWarmHighFilter.gain.value = 0;

      this.dacFilterPresenceNode = this.ctx.createBiquadFilter();
      this.dacFilterPresenceNode.type = 'peaking';
      this.dacFilterPresenceNode.frequency.value = 8800;
      this.dacFilterPresenceNode.Q.value = 0.9;
      this.dacFilterPresenceNode.gain.value = 0;

      this.dacFilterShelfNode = this.ctx.createBiquadFilter();
      this.dacFilterShelfNode.type = 'highshelf';
      this.dacFilterShelfNode.frequency.value = 14500;
      this.dacFilterShelfNode.Q.value = 0.71;
      this.dacFilterShelfNode.gain.value = 0;

      this.virtSplitter = this.ctx.createChannelSplitter(2);
      this.virtMerger = this.ctx.createChannelMerger(2);
      this.virtLL = this.ctx.createGain();
      this.virtRR = this.ctx.createGain();
      this.virtLR = this.ctx.createGain();
      this.virtRL = this.ctx.createGain();
      this.virtLL.gain.value = 1;
      this.virtRR.gain.value = 1;
      this.virtLR.gain.value = 0;
      this.virtRL.gain.value = 0;

      // Karaoke Vocal Remover stage: preserves sub-bass (<160 Hz) while canceling panned-center vocals above 160 Hz
      this.vocalCancelSplitter = this.ctx.createChannelSplitter(2);
      this.vocalCancelMerger = this.ctx.createChannelMerger(2);
      this.vocalDryL = this.ctx.createGain();
      this.vocalDryR = this.ctx.createGain();
      this.vocalSideL = this.ctx.createGain();
      this.vocalSideR = this.ctx.createGain();
      this.vocalSideInvL = this.ctx.createGain();
      this.vocalSideInvR = this.ctx.createGain();
      this.vocalMidHpfL = this.ctx.createBiquadFilter();
      this.vocalMidHpfL.type = 'highpass';
      this.vocalMidHpfL.frequency.value = 165;
      this.vocalMidHpfR = this.ctx.createBiquadFilter();
      this.vocalMidHpfR.type = 'highpass';
      this.vocalMidHpfR.frequency.value = 165;
      this.vocalBassLpf = this.ctx.createBiquadFilter();
      this.vocalBassLpf.type = 'lowpass';
      this.vocalBassLpf.frequency.value = 165;
      this.vocalBassGain = this.ctx.createGain();
      this.vocalDryL.gain.value = 1;
      this.vocalDryR.gain.value = 1;
      this.vocalSideL.gain.value = 0;
      this.vocalSideR.gain.value = 0;
      this.vocalSideInvL.gain.value = 0;
      this.vocalSideInvR.gain.value = 0;
      this.vocalBassGain.gain.value = 0;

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
      this.reverbDryGain = this.ctx.createGain();
      this.reverbDryGain.gain.value = 1;
      this.reverbWetGain = this.ctx.createGain();
      this.reverbWetGain.gain.value = 0;
      this.reverbConvolver = this.ctx.createConvolver();
      this.reverbConvolver.normalize = true;

      this.nightCompressorNode = this.ctx.createDynamicsCompressor();
      this.nightCompressorNode.threshold.value = -24;
      this.nightCompressorNode.knee.value = 18;
      this.nightCompressorNode.ratio.value = 1;
      this.nightCompressorNode.attack.value = 0.012;
      this.nightCompressorNode.release.value = 0.22;

      this.nightMakeupGain = this.ctx.createGain();
      this.nightMakeupGain.gain.value = 1.0;

      this.limiterNode = this.ctx.createDynamicsCompressor();
      this.limiterNode.threshold.value = -1.8;
      this.limiterNode.knee.value = 3;
      this.limiterNode.ratio.value = 20;
      this.limiterNode.attack.value = 0.0015;
      this.limiterNode.release.value = 0.085;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 1.0;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.minDecibels = -84;
      this.analyser.maxDecibels = -10;
      this.analyser.smoothingTimeConstant = 0.25;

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
        this.loudnessLowFilter,
        this.loudnessHighFilter,
        this.analogShaperNode,
        this.analogWarmLowFilter,
        this.analogWarmHighFilter,
        this.dacFilterPresenceNode,
        this.dacFilterShelfNode,
      ];
      for (let i = 0; i < chainNodes.length - 1; i++) {
        chainNodes[i].connect(chainNodes[i + 1]);
      }
      this.dacFilterShelfNode.connect(this.virtSplitter);
      this.virtSplitter.connect(this.virtLL, 0);
      this.virtLL.connect(this.virtMerger, 0, 0);
      this.virtSplitter.connect(this.virtRL, 1);
      this.virtRL.connect(this.virtMerger, 0, 0);
      this.virtSplitter.connect(this.virtRR, 1);
      this.virtRR.connect(this.virtMerger, 0, 1);
      this.virtSplitter.connect(this.virtLR, 0);
      this.virtLR.connect(this.virtMerger, 0, 1);

      // Route through Karaoke Vocal Cancel Matrix -> Crossfeed Splitter
      this.virtMerger.connect(this.vocalCancelSplitter);
      this.vocalCancelSplitter.connect(this.vocalDryL, 0);
      this.vocalDryL.connect(this.vocalCancelMerger, 0, 0);
      this.vocalCancelSplitter.connect(this.vocalDryR, 1);
      this.vocalDryR.connect(this.vocalCancelMerger, 0, 1);

      this.vocalCancelSplitter.connect(this.vocalMidHpfL, 0);
      this.vocalCancelSplitter.connect(this.vocalMidHpfR, 1);
      this.vocalMidHpfL.connect(this.vocalSideL);
      this.vocalSideL.connect(this.vocalCancelMerger, 0, 0);
      this.vocalMidHpfR.connect(this.vocalSideInvL);
      this.vocalSideInvL.connect(this.vocalCancelMerger, 0, 0);

      this.vocalMidHpfR.connect(this.vocalSideR);
      this.vocalSideR.connect(this.vocalCancelMerger, 0, 1);
      this.vocalMidHpfL.connect(this.vocalSideInvR);
      this.vocalSideInvR.connect(this.vocalCancelMerger, 0, 1);

      this.virtMerger.connect(this.vocalBassLpf);
      this.vocalBassLpf.connect(this.vocalBassGain);
      this.vocalBassGain.connect(this.vocalCancelMerger, 0, 0);
      this.vocalBassGain.connect(this.vocalCancelMerger, 0, 1);

      this.vocalCancelMerger.connect(this.splitter);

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
      this.panner.connect(this.reverbDryGain);
      this.reverbDryGain.connect(this.nightCompressorNode);
      this.panner.connect(this.reverbWetGain);
      this.reverbWetGain.connect(this.reverbConvolver);
      this.reverbConvolver.connect(this.nightCompressorNode);
      this.nightCompressorNode.connect(this.nightMakeupGain);
      this.nightMakeupGain.connect(this.limiterNode);

      const silentTapSink = this.ctx.createGain();
      silentTapSink.gain.value = 0;
      silentTapSink.connect(this.ctx.destination);

      this.limiterNode.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      // Passive pre-volume tap so Live Mesh and dBFS/VU meters never shrink at low listening volume
      this.limiterNode.connect(this.analyser);
      this.limiterNode.connect(this.vuSplitter);
      this.vuSplitter.connect(this.vuAnalyserL, 0);
      this.vuSplitter.connect(this.vuAnalyserR, 1);
      this.analyser.connect(silentTapSink);
      this.vuAnalyserL.connect(silentTapSink);
      this.vuAnalyserR.connect(silentTapSink);

      return this.ctx;
    } catch {
      return null;
    }
  }

  private ensurePureTapChain(): AudioContext | null {
    const ctx = this.ensureContext();
    if (!ctx || typeof window === 'undefined') return null;
    if (!this.pureTapEl) {
      const tapEl = new Audio();
      tapEl.preload = 'auto';
      tapEl.crossOrigin = 'anonymous';
      tapEl.setAttribute('playsinline', 'true');
      tapEl.addEventListener('error', () => {
        this.pureTapSyncError = true;
      });
      this.pureTapEl = tapEl;
    }
    if (!this.pureTapSilentSink) {
      this.pureTapSilentSink = ctx.createGain();
      this.pureTapSilentSink.gain.value = 0;
      this.pureTapSilentSink.connect(ctx.destination);
    }
    if (!this.pureTapAnalyser) {
      this.pureTapAnalyser = ctx.createAnalyser();
      this.pureTapAnalyser.fftSize = 2048;
      this.pureTapAnalyser.minDecibels = -84;
      this.pureTapAnalyser.maxDecibels = -10;
      this.pureTapAnalyser.smoothingTimeConstant = 0.25;
      this.pureTapAnalyser.connect(this.pureTapSilentSink);
    }
    if (!this.pureTapVuSplitter) {
      this.pureTapVuSplitter = ctx.createChannelSplitter(2);
      this.pureTapVuL = ctx.createAnalyser();
      this.pureTapVuL.fftSize = 128;
      this.pureTapVuR = ctx.createAnalyser();
      this.pureTapVuR.fftSize = 128;
      this.pureTapVuSplitter.connect(this.pureTapVuL, 0);
      this.pureTapVuSplitter.connect(this.pureTapVuR, 1);
      this.pureTapVuL.connect(this.pureTapSilentSink);
      this.pureTapVuR.connect(this.pureTapSilentSink);
    }
    if (!this.pureTapSource && this.pureTapEl) {
      try {
        this.pureTapSource = ctx.createMediaElementSource(this.pureTapEl);
        this.pureTapSource.connect(this.pureTapAnalyser);
        this.pureTapSource.connect(this.pureTapVuSplitter);
      } catch {
        this.pureTapSyncError = true;
      }
    }
    return ctx;
  }

  private startOrSyncPureTap(src: string | null, startAtSec: number, speed: number, isLoop: boolean): void {
    if (!src || this.activeMode !== 'pure' || !this.isPlaying) return;
    const ctx = this.ensurePureTapChain();
    if (!ctx || !this.pureTapEl) return;
    const tap = this.pureTapEl;
    this.pureTapSyncError = false;
    if (this.pureTapSrc !== src) {
      this.pureTapSrc = src;
      tap.src = src;
    }
    tap.loop = isLoop;
    this.applyElementSpeedAndPitch(tap, speed, 0, true);
    tap.volume = 1.0; // Silent sink at gain=0 mutes actual speaker output while giving full 0dBFS analysis
    const seekSec = isLoop ? startAtSec % Math.max(1, tap.duration || 12) : startAtSec;
    if (tap.readyState >= 1) {
      try {
        tap.currentTime = Math.max(0, seekSec);
      } catch {
        // Ignore seek error while loading
      }
    } else {
      const onMeta = () => {
        tap.removeEventListener('loadedmetadata', onMeta);
        if (this.activeMode === 'pure' && this.isPlaying) {
          const liveNow = this.pureMediaEl && !this.pureMediaEl.paused ? this.pureMediaEl.currentTime : seekSec;
          try {
            tap.currentTime = Math.max(0, liveNow);
          } catch {
            // Ignore seek failure
          }
          void tap.play().catch(() => {});
        }
      };
      tap.addEventListener('loadedmetadata', onMeta);
    }
    void tap.play().catch(() => {});
  }

  private syncPureTapPositionIfNeeded(pureSec: number): void {
    if (this.activeMode !== 'pure' || !this.isPlaying || !this.pureTapEl || this.pureTapSyncError) return;
    if (this.pureTapEl.paused && this.pureMediaEl && !this.pureMediaEl.paused) {
      void this.pureTapEl.play().catch(() => {});
    }
    if (this.pureTapEl.readyState >= 1 && Number.isFinite(pureSec)) {
      const drift = Math.abs((this.pureTapEl.currentTime || 0) - pureSec);
      if (drift > 0.3) {
        const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (nowMs - this.lastPureTapSeekMs < 2000) return;
        this.lastPureTapSeekMs = nowMs;
        try {
          this.pureTapEl.currentTime = Math.max(0, pureSec);
        } catch {
          // Ignore seek correction error
        }
      }
    }
  }

  private stopPureTap(): void {
    if (this.pureTapEl) {
      this.pureTapEl.pause();
    }
  }

  private ensureAnalogCurve(mode: AnalogWarmthMode): void {
    if (!this.analogShaperNode) return;
    if (this.activeAnalogCurveKey === mode && this.analogShaperNode.curve) return;
    this.activeAnalogCurveKey = mode;

    const samples = 2048;
    const curve = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = computeAnalogWarmthSample(x, mode);
    }
    this.analogShaperNode.curve = curve;
  }

  private ensureReverbImpulse(ctx: AudioContext, preset: ReverbPreset): void {
    if (!this.reverbConvolver || preset === 'off') return;
    const key = `${preset}:${ctx.sampleRate}`;
    if (this.activeReverbImpulseKey === key && this.reverbConvolver.buffer) return;

    const specs: Record<
      Exclude<ReverbPreset, 'off'>,
      {
        durationSec: number;
        rt60Sec: number;
        dampHzStart: number;
        dampHzEnd: number;
        hpfHz: number;
        preDelayMs: number;
        attackMs: number;
        earlyGain: number;
      }
    > = {
      studio: {
        durationSec: 1.15,
        rt60Sec: 0.95,
        dampHzStart: 5000,
        dampHzEnd: 2400,
        hpfHz: 180,
        preDelayMs: 12,
        attackMs: 10,
        earlyGain: 0.42,
      },
      'concert-hall': {
        durationSec: 2.0,
        rt60Sec: 1.75,
        dampHzStart: 4200,
        dampHzEnd: 1850,
        hpfHz: 160,
        preDelayMs: 22,
        attackMs: 16,
        earlyGain: 0.36,
      },
      cathedral: {
        durationSec: 2.9,
        rt60Sec: 2.65,
        dampHzStart: 3500,
        dampHzEnd: 1450,
        hpfHz: 150,
        preDelayMs: 32,
        attackMs: 22,
        earlyGain: 0.30,
      },
      'slowed-reverb': {
        durationSec: 2.55,
        rt60Sec: 2.35,
        dampHzStart: 3100,
        dampHzEnd: 1250,
        hpfHz: 170,
        preDelayMs: 20,
        attackMs: 18,
        earlyGain: 0.28,
      },
    };
    const cfg = specs[preset];
    const sr = ctx.sampleRate;
    const length = Math.max(1024, Math.floor(sr * cfg.durationSec));
    const preDelaySamples = Math.floor((cfg.preDelayMs / 1000) * sr);
    const attackSamples = Math.max(32, Math.floor((cfg.attackMs / 1000) * sr));
    const buffer = ctx.createBuffer(2, length, sr);

    const decayRate = (Math.LN10 * 3) / Math.max(0.2, cfg.rt60Sec); // -60 dB at rt60Sec
    const hpfAlpha = Math.exp((-2 * Math.PI * cfg.hpfHz) / sr);
    const earlyTapsMs = [7.3, 13.7, 19.1, 27.4, 34.8, 43.2];

    let energyL = 0;
    let energyR = 0;
    const rawL = buffer.getChannelData(0);
    const rawR = buffer.getChannelData(1);

    for (let ch = 0; ch < 2; ch++) {
      const data = ch === 0 ? rawL : rawR;
      let lp1 = 0;
      let lp2 = 0;
      let hpIn = 0;
      let hpOut = 0;
      let seed = ch === 0 ? 0x9e3779b9 : 0x85ebca6b;

      for (let i = 0; i < length; i++) {
        if (i < preDelaySamples) {
          data[i] = 0;
          continue;
        }
        const tailIdx = i - preDelaySamples;
        const t = tailIdx / sr;
        const progress = tailIdx / Math.max(1, length - preDelaySamples);

        // Smooth Gaussian-like white noise (average of 2 PRNG draws) for velvety diffuse tail
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const u1 = (seed / 0xffffffff) * 2 - 1;
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const u2 = (seed / 0xffffffff) * 2 - 1;
        const white = (u1 + u2) * 0.5;

        // Progressive air absorption: tail darkens organically as it decays
        const dampHz = cfg.dampHzStart + (cfg.dampHzEnd - cfg.dampHzStart) * Math.min(1, progress * 1.15);
        const lpAlpha = 1 - Math.exp((-2 * Math.PI * dampHz) / sr);
        lp1 += lpAlpha * (white - lp1);
        lp2 += lpAlpha * (lp1 - lp2);

        // Smooth cosine onset fade-in + true exponential RT60 decay + tail end taper
        const onset =
          tailIdx < attackSamples ? 0.5 * (1 - Math.cos((Math.PI * tailIdx) / attackSamples)) : 1;
        const tailFade = progress > 0.88 ? Math.max(0, (1 - progress) / 0.12) : 1;
        const env = onset * Math.exp(-t * decayRate) * tailFade;
        const diffuse = lp2 * env;

        // High-pass cleanup removes muddy sub-bass rumble from impulse
        const hp = hpfAlpha * (hpOut + diffuse - hpIn);
        hpIn = diffuse;
        hpOut = hp;
        data[i] = hp;
      }

      // Layer subtle stereo early reflections for realistic room depth & width
      for (let k = 0; k < earlyTapsMs.length; k++) {
        const chOffsetMs = ch === 0 ? 0 : (k % 2 === 0 ? 2.1 : -1.7);
        const tapIdx = Math.floor(((cfg.preDelayMs * 0.5 + earlyTapsMs[k] + chOffsetMs) / 1000) * sr);
        if (tapIdx >= 0 && tapIdx < length - 2) {
          const sign = (k + ch) % 2 === 0 ? 1 : -1;
          const amp = sign * cfg.earlyGain * Math.pow(0.76, k);
          data[tapIdx] += amp * 0.28;
          data[tapIdx + 1] += amp * 0.52;
          data[tapIdx + 2] += amp * 0.20;
        }
      }

      let e = 0;
      for (let i = 0; i < length; i++) e += data[i] * data[i];
      if (ch === 0) energyL = e;
      else energyR = e;
    }

    // Exact RMS energy normalization so all chambers match unity steady-state level without spikes
    const rmsNorm = 1 / Math.max(1e-6, Math.sqrt(0.5 * (energyL + energyR)));
    for (let i = 0; i < length; i++) {
      rawL[i] *= rmsNorm;
      rawR[i] *= rmsNorm;
    }

    this.reverbConvolver.normalize = false;
    this.reverbConvolver.buffer = buffer;
    this.activeReverbImpulseKey = key;
  }

  private applyElementSpeedAndPitch(
    el: HTMLAudioElement,
    speed: number,
    pitchSemitones: number,
    isPure: boolean
  ): void {
    const extEl = el as HTMLAudioElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
      mozPreservesPitch?: boolean;
    };
    const safeSpeed = Number.isFinite(speed) ? Math.max(0.5, Math.min(2.0, speed)) : 1.0;
    const rawPitch = Number.isFinite(pitchSemitones) ? Math.max(-12, Math.min(12, pitchSemitones)) : 0;
    const effectivePitch = isPure ? 0 : rawPitch;

    let wantPreservesPitch = true;
    let targetRate = safeSpeed;

    if (Math.abs(effectivePitch) >= 0.05) {
      wantPreservesPitch = false;
      const pitchRatio = Math.pow(2, effectivePitch / 12);
      // In WebAudio HTMLAudioElement, preservesPitch=false couples pitch directly to playbackRate.
      // Avoid double-slowing Slowed+Reverb (0.85x + -2st) or double-speeding Nightcore (1.2x + +3st):
      // when speed & pitch shift in the same direction, honor safeSpeed directly; when speed is 1.0, use pitchRatio.
      const sameDirection =
        (safeSpeed < 0.99 && effectivePitch < 0) || (safeSpeed > 1.01 && effectivePitch > 0);
      if (sameDirection) {
        targetRate = safeSpeed;
      } else if (Math.abs(safeSpeed - 1.0) <= 0.01) {
        targetRate = Math.max(0.5, Math.min(2.0, pitchRatio));
      } else {
        targetRate = Math.max(0.45, Math.min(2.2, safeSpeed * pitchRatio));
      }
    }

    if (el !== this.pureTapEl) {
      this.effectiveWebPlaybackRate = targetRate;
    }

    // Avoid redundant property writes in Chromium/WebView (which reset WSOLA time-stretch and cause audio stutters)
    if (extEl.preservesPitch !== wantPreservesPitch) {
      extEl.preservesPitch = wantPreservesPitch;
      extEl.webkitPreservesPitch = wantPreservesPitch;
      extEl.mozPreservesPitch = wantPreservesPitch;
    }
    if (Math.abs(el.playbackRate - targetRate) > 0.002) {
      el.playbackRate = targetRate;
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

  private usesHardwareVolume(dac: DacDeviceProfile): boolean {
    const hasNativeVol = Boolean(getAndroidBridge()?.setHardwareVolume);
    return shouldUseHardwareVolume(dac, hasNativeVol);
  }

  private computePureVolume(dac: DacDeviceProfile): number {
    // Hardware volume handles attenuation on external UAC2 / Android USB-C DAC; keep PCM stream 1.0 (0dBFS)
    if (this.usesHardwareVolume(dac)) {
      return 1.0;
    }
    const linear = dbToLinearGain(dac.currentDb);
    return Math.min(1.0, Math.max(0.02, linear));
  }

  private applyCombinedWebGain(): void {
    const combined = Math.max(0, Math.min(1, this.sleepFadeFactor * this.focusDuckFactor));
    if (this.pureMediaEl && this.lastActiveDac) {
      this.pureMediaEl.volume = Math.max(
        0,
        Math.min(1, this.computePureVolume(this.lastActiveDac) * combined)
      );
    }
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(
        Math.max(0, Math.min(1, this.lastTargetGainLinear * combined)),
        now,
        0.04
      );
    }
  }

  public setSleepFadeFactor(factor: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(factor) ? factor : 1));
    this.sleepFadeFactor = clamped;

    if (this.activeMode === 'native') {
      controlNativePlaybackOnAndroid('sleepfade', clamped);
      return;
    }

    this.applyCombinedWebGain();
  }

  public setFocusDuckFactor(factor: number): void {
    const clamped = Math.max(0.05, Math.min(1, Number.isFinite(factor) ? factor : 1));
    this.focusDuckFactor = clamped;
    if (this.activeMode !== 'native') {
      this.applyCombinedWebGain();
    }
  }

  public applyDspAndVolume(
    track: Track | null,
    dsp: DspSettings,
    dac: DacDeviceProfile,
    extraNative?: {
      repeatMode?: string;
      shuffle?: boolean;
      gaplessPlayback?: boolean;
      skipSilence?: boolean;
      ignoreAudioFocus?: boolean;
      otherAppAudioMode?: OtherAppAudioMode;
    }
  ): void {
    this.lastActiveDac = dac;
    this.lastAppliedDspSettings = dsp;
    const rawSpeed = Number(dsp.playbackSpeed);
    this.playbackSpeed = Number.isFinite(rawSpeed)
      ? Math.max(0.5, Math.min(2.0, rawSpeed))
      : 1.0;
    if (extraNative?.gaplessPlayback !== undefined) {
      this.gaplessPlaybackEnabled = extraNative.gaplessPlayback;
    }
    if (extraNative?.skipSilence !== undefined) {
      this.skipSilenceEnabled = extraNative.skipSilence;
    }
    this.smoothPlayPauseFadeEnabled = dsp.smoothPlayPauseFade !== false;
    if (extraNative?.otherAppAudioMode !== undefined || extraNative?.ignoreAudioFocus !== undefined) {
      const resolved = resolveOtherAppAudioMode({
        otherAppAudioMode: extraNative?.otherAppAudioMode,
        ignoreAudioFocus: extraNative?.ignoreAudioFocus,
      });
      this.otherAppAudioModeSetting = resolved;
      this.ignoreAudioFocusEnabled = resolved === 'ignore';
    }
    const effective = resolveEffectiveDsp(track, dsp, dac);

    if (hasNativePlaybackEngine() && (this.activeMode === 'native' || !this.currentTrack)) {
      const effectiveDspForNative =
        this.crossfadeOverrideSec !== null && !dsp.pureMode
          ? { ...dsp, crossfadeSec: this.crossfadeOverrideSec }
          : dsp;
      const nativePayload = buildNativeDspPayload({
        track: track ?? this.currentTrack,
        dsp: effectiveDspForNative,
        dac,
        useHardwareVolume: this.usesHardwareVolume(dac),
        gaplessPlayback: this.gaplessPlaybackEnabled,
        skipSilence: this.skipSilenceEnabled,
        repeatMode: extraNative?.repeatMode,
        shuffle: extraNative?.shuffle,
        ignoreAudioFocus: this.ignoreAudioFocusEnabled,
        otherAppAudioMode: this.otherAppAudioModeSetting,
      });
      const fingerprint = JSON.stringify(nativePayload);
      if (fingerprint !== this.lastAppliedDspFingerprint) {
        this.lastAppliedDspFingerprint = fingerprint;
        controlNativePlaybackOnAndroid(
          'dsp',
          dsp.playbackSpeed,
          nativePayload as unknown as Record<string, unknown>
        );
      }
      if (this.activeMode === 'native') {
        return;
      }
    } else {
      this.lastAppliedDspFingerprint = null;
    }

    const desiredMode: 'pure' | 'dsp' = effective.isBitPerfectPath ? 'pure' : 'dsp';

    // Live-switch cleanly between Pure Direct <audio> and DSP WebAudio <audio> without resetting song
    if (desiredMode !== this.activeMode && this.currentTrack) {
      const currentEl = this.getActiveElement();
      const resumeTime = this.getLiveTimeSec() ?? 0;
      const shouldResume = this.isPlaying;
      if (currentEl) currentEl.pause();
      if (desiredMode !== 'pure') {
        this.stopPureTap();
      }
      this.activeMode = desiredMode;
      const targetEl =
        desiredMode === 'pure' ? this.ensurePureAudioElement() : this.ensureDspAudioElement();
      const resolved = this.resolveAudioSrc(this.currentTrack);
      if (targetEl && resolved) {
        if (targetEl.src !== resolved.src) {
          targetEl.src = resolved.src;
        }
        targetEl.loop = resolved.isDemoLoop;
        this.applyElementSpeedAndPitch(
          targetEl,
          dsp.playbackSpeed,
          effective.effectivePitchSemitones,
          desiredMode === 'pure'
        );
        targetEl.volume = desiredMode === 'pure' ? this.computePureVolume(dac) : 1.0;
        const clampedSeek = resolved.isDemoLoop
          ? resumeTime % Math.max(1, targetEl.duration || 12)
          : resumeTime;
        if (targetEl.readyState >= 1) {
          try {
            targetEl.currentTime = clampedSeek;
          } catch {
            // Ignore seek before metadata
          }
        } else {
          this.pendingWebSeekSec = clampedSeek;
        }
        if (shouldResume) {
          void targetEl.play().catch(() => {});
          if (desiredMode === 'pure') {
            this.startOrSyncPureTap(resolved.src, clampedSeek, dsp.playbackSpeed, resolved.isDemoLoop);
          }
        }
      }
    } else {
      this.activeMode = desiredMode;
    }

    if (this.pureMediaEl) {
      this.applyElementSpeedAndPitch(this.pureMediaEl, dsp.playbackSpeed, 0, true);
      this.pureMediaEl.volume = Math.max(
        0,
        Math.min(1, this.computePureVolume(dac) * this.sleepFadeFactor * this.focusDuckFactor)
      );
    }
    if (this.pureTapEl) {
      this.applyElementSpeedAndPitch(this.pureTapEl, dsp.playbackSpeed, 0, true);
    }
    if (this.dspMediaEl) {
      this.applyElementSpeedAndPitch(
        this.dspMediaEl,
        dsp.playbackSpeed,
        effective.effectivePitchSemitones,
        false
      );
      this.dspMediaEl.volume = 1.0;
    }

    if (dac.sinkDeviceId && dac.sinkDeviceId !== this.activeSinkId) {
      void this.setOutputSinkId(dac.sinkDeviceId);
    }

    if (desiredMode === 'pure') {
      this.crossfadeSecConfigured = 0;
      this.cancelInFlightCrossfade();
      if (this.isPlaying && this.currentTrack) {
        const resolvedPure = this.resolveAudioSrc(this.currentTrack);
        if (resolvedPure) {
          this.startOrSyncPureTap(
            resolvedPure.src,
            this.pureMediaEl?.currentTime ?? 0,
            dsp.playbackSpeed,
            resolvedPure.isDemoLoop
          );
        }
      }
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
    const basePreampDb = dsp.autoPreamp
      ? Math.min(0, effective.effectivePreampDb, computeCumulativeHeadroomDb(dsp))
      : effective.effectivePreampDb;
    // Keep EQ/MSEB/warmth cleanly below 0 dBFS when Auto-Preamp is active (never slam gainStage pre-EQ)
    const safePreampDb = dsp.autoPreamp
      ? basePreampDb
      : basePreampDb + Math.min(6, effective.effectiveGainStageDb);
    this.preampNode.gain.setTargetAtTime(dbToLinearGain(safePreampDb), now, 0.03);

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
        filter.Q.setTargetAtTime(m.type === 'peaking' ? m.q : Math.min(0.75, m.q), now, 0.03);
        filter.gain.setTargetAtTime(m.gainDb, now, 0.03);
      } else {
        filter.gain.setTargetAtTime(0, now, 0.03);
      }
    });

    this.bassFilter.gain.setTargetAtTime(effective.effectiveBassBoostDb, now, 0.03);
    if (this.loudnessLowFilter && this.loudnessHighFilter) {
      this.loudnessLowFilter.gain.setTargetAtTime(effective.loudnessEnabled ? 3.2 : 0, now, 0.03);
      this.loudnessHighFilter.gain.setTargetAtTime(effective.loudnessEnabled ? 2.2 : 0, now, 0.03);
    }

    // Analog Tube / Tape Saturation + Warmth shelf shaping (matched to native DSP & auto-headroom)
    this.ensureAnalogCurve(effective.effectiveAnalogWarmthMode);
    if (this.analogWarmLowFilter && this.analogWarmHighFilter) {
      const shelves = computeAnalogWarmthShelfGains(effective.effectiveAnalogWarmthMode);
      this.analogWarmLowFilter.gain.setTargetAtTime(shelves.lowDb, now, 0.03);
      this.analogWarmHighFilter.gain.setTargetAtTime(shelves.highDb, now, 0.03);
    }

    // DAC Oversampling / Reconstruction Digital Filter Shaping (bypassed in Pure Mode)
    if (this.dacFilterPresenceNode && this.dacFilterShelfNode) {
      const df = effective.isBitPerfectPath ? 'fast-linear' : effective.effectiveDigitalFilter;
      if (df === 'slow-linear') {
        this.dacFilterPresenceNode.gain.setTargetAtTime(0, now, 0.03);
        this.dacFilterShelfNode.frequency.setTargetAtTime(14500, now, 0.03);
        this.dacFilterShelfNode.gain.setTargetAtTime(-1.6, now, 0.03);
      } else if (df === 'minimum-phase') {
        this.dacFilterPresenceNode.frequency.setTargetAtTime(8800, now, 0.03);
        this.dacFilterPresenceNode.Q.setTargetAtTime(0.9, now, 0.03);
        this.dacFilterPresenceNode.gain.setTargetAtTime(0.9, now, 0.03);
        this.dacFilterShelfNode.frequency.setTargetAtTime(16000, now, 0.03);
        this.dacFilterShelfNode.gain.setTargetAtTime(-0.8, now, 0.03);
      } else if (df === 'nos') {
        this.dacFilterPresenceNode.frequency.setTargetAtTime(3200, now, 0.03);
        this.dacFilterPresenceNode.Q.setTargetAtTime(0.7, now, 0.03);
        this.dacFilterPresenceNode.gain.setTargetAtTime(0.5, now, 0.03);
        this.dacFilterShelfNode.frequency.setTargetAtTime(13500, now, 0.03);
        this.dacFilterShelfNode.gain.setTargetAtTime(-3.4, now, 0.03);
      } else {
        this.dacFilterPresenceNode.gain.setTargetAtTime(0, now, 0.03);
        this.dacFilterShelfNode.frequency.setTargetAtTime(14500, now, 0.03);
        this.dacFilterShelfNode.gain.setTargetAtTime(0, now, 0.03);
      }
    }

    if (
      this.vocalDryL &&
      this.vocalDryR &&
      this.vocalSideL &&
      this.vocalSideR &&
      this.vocalSideInvL &&
      this.vocalSideInvR &&
      this.vocalBassGain
    ) {
      if (effective.vocalRemoverEnabled && !effective.monoMode) {
        this.vocalDryL.gain.setTargetAtTime(0, now, 0.025);
        this.vocalDryR.gain.setTargetAtTime(0, now, 0.025);
        this.vocalSideL.gain.setTargetAtTime(1.05, now, 0.025);
        this.vocalSideInvL.gain.setTargetAtTime(-0.92, now, 0.025);
        this.vocalSideR.gain.setTargetAtTime(1.05, now, 0.025);
        this.vocalSideInvR.gain.setTargetAtTime(-0.92, now, 0.025);
        this.vocalBassGain.gain.setTargetAtTime(0.55, now, 0.025);
      } else {
        this.vocalDryL.gain.setTargetAtTime(1, now, 0.025);
        this.vocalDryR.gain.setTargetAtTime(1, now, 0.025);
        this.vocalSideL.gain.setTargetAtTime(0, now, 0.025);
        this.vocalSideInvL.gain.setTargetAtTime(0, now, 0.025);
        this.vocalSideR.gain.setTargetAtTime(0, now, 0.025);
        this.vocalSideInvR.gain.setTargetAtTime(0, now, 0.025);
        this.vocalBassGain.gain.setTargetAtTime(0, now, 0.025);
      }
    }
    if (this.virtLL && this.virtRR && this.virtLR && this.virtRL) {
      const width =
        !effective.monoMode && effective.effectiveVirtualizerPct > 0.5
          ? 1 + (effective.effectiveVirtualizerPct / 100) * 0.45
          : 1;
      const diag = (1 + width) / 2;
      const cross = (1 - width) / 2;
      this.virtLL.gain.setTargetAtTime(diag, now, 0.03);
      this.virtRR.gain.setTargetAtTime(diag, now, 0.03);
      this.virtLR.gain.setTargetAtTime(cross, now, 0.03);
      this.virtRL.gain.setTargetAtTime(cross, now, 0.03);
    }
    this.panner.pan.setTargetAtTime(effective.effectiveBalance, now, 0.03);
    if (this.reverbDryGain && this.reverbWetGain) {
      if (effective.effectiveReverbPreset !== 'off' && effective.effectiveReverbWetPct > 0) {
        this.ensureReverbImpulse(ctx, effective.effectiveReverbPreset);
        const wetNorm = Math.min(1, effective.effectiveReverbWetPct / 60);
        const dry = 1 - wetNorm * 0.22;
        const wet = wetNorm * 0.62;
        this.reverbDryGain.gain.setTargetAtTime(dry, now, 0.04);
        this.reverbWetGain.gain.setTargetAtTime(wet, now, 0.04);
      } else {
        this.reverbDryGain.gain.setTargetAtTime(1, now, 0.04);
        this.reverbWetGain.gain.setTargetAtTime(0, now, 0.04);
      }
    }
    if (this.nightCompressorNode && this.nightMakeupGain) {
      if (effective.nightListeningEnabled) {
        // Counter Web Audio DynamicsCompressorNode's internal automatic makeup gain with 0.65 trim
        this.nightCompressorNode.threshold.setTargetAtTime(-20, now, 0.03);
        this.nightCompressorNode.knee.setTargetAtTime(20, now, 0.03);
        this.nightCompressorNode.ratio.setTargetAtTime(2.2, now, 0.03);
        this.nightCompressorNode.attack.setTargetAtTime(0.012, now, 0.03);
        this.nightCompressorNode.release.setTargetAtTime(0.22, now, 0.03);
        this.nightMakeupGain.gain.setTargetAtTime(0.65, now, 0.03);
      } else {
        this.nightCompressorNode.ratio.setTargetAtTime(1, now, 0.03);
        this.nightMakeupGain.gain.setTargetAtTime(1.0, now, 0.03);
      }
    }
    if (effective.isBitPerfectPath || !effective.limiterEnabled) {
      this.limiterNode.threshold.setTargetAtTime(0, now, 0.04);
      this.limiterNode.ratio.setTargetAtTime(1, now, 0.04);
    } else {
      this.limiterNode.threshold.setTargetAtTime(-1.2, now, 0.03);
      this.limiterNode.knee.setTargetAtTime(0.5, now, 0.03);
      this.limiterNode.ratio.setTargetAtTime(20, now, 0.03);
      this.limiterNode.attack.setTargetAtTime(0.002, now, 0.03);
      this.limiterNode.release.setTargetAtTime(0.12, now, 0.03);
    }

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

    // Never apply digital gain attenuation when Hardware USB DAC / OS volume handles output gain
    const rgLinear = dbToLinearGain(effective.effectiveReplayGainDb);
    const dacLinear = this.usesHardwareVolume(dac) ? 1.0 : dbToLinearGain(dac.currentDb);
    const targetGain = Math.min(1.0, Math.max(0, dacLinear * rgLinear));
    this.lastTargetGainLinear = targetGain;
    this.masterGain.gain.setTargetAtTime(
      targetGain * this.sleepFadeFactor * this.focusDuckFactor,
      now,
      0.03
    );
  }

  public startTrack(
    track: Track,
    dsp: DspSettings,
    dac: DacDeviceProfile,
    startAtSec = 0,
    options?: {
      queue?: Track[];
      repeatMode?: string;
      shuffle?: boolean;
      gaplessPlayback?: boolean;
      skipSilence?: boolean;
      ignoreAudioFocus?: boolean;
      otherAppAudioMode?: OtherAppAudioMode;
      nativeQueueOverride?: Track[];
    }
  ): void {
    this.cancelInFlightCrossfade();
    this.stopBothElements();
    this.sleepFadeFactor = 1.0;
    this.focusDuckFactor = 1.0;
    this.lastActiveDac = dac;
    this.currentTrack = track;
    this.isPlaying = true;
    this.demoVirtualTimeSec = startAtSec;
    this.lastClockMs = performance.now();
    if (options?.gaplessPlayback !== undefined) {
      this.gaplessPlaybackEnabled = options.gaplessPlayback;
    }
    if (options?.skipSilence !== undefined) {
      this.skipSilenceEnabled = options.skipSilence;
    }
    if (options?.otherAppAudioMode !== undefined || options?.ignoreAudioFocus !== undefined) {
      const resolved = resolveOtherAppAudioMode({
        otherAppAudioMode: options?.otherAppAudioMode,
        ignoreAudioFocus: options?.ignoreAudioFocus,
      });
      this.otherAppAudioModeSetting = resolved;
      this.ignoreAudioFocusEnabled = resolved === 'ignore';
    }

    const effective = resolveEffectiveDsp(track, dsp, dac);

    // On Android APK with MediaStore tracks, hand full queue to Foreground VesperMediaService
    // so music keeps playing cleanly across Back button, Screen Off, and Recents swipe-away.
    if (hasNativePlaybackEngine() && isNativeAndroidMediaUri(track.objectUrl)) {
      const rawQueueList =
        options?.nativeQueueOverride && options.nativeQueueOverride.length > 0
          ? options.nativeQueueOverride
          : options?.queue && options.queue.length > 0
          ? options.queue
          : [track];
      const nativeQueueList = rawQueueList.filter((t) => isNativeAndroidMediaUri(t.objectUrl));
      const queueList = nativeQueueList.length > 0 ? nativeQueueList : [track];
      const startIndex = Math.max(
        0,
        queueList.findIndex((t) => t.id === track.id)
      );
      const queueSignature = `${queueList.length}|${queueList.map((t) => t.id).join(',')}`;
      const effectiveDspForNative =
        this.crossfadeOverrideSec !== null && !dsp.pureMode
          ? { ...dsp, crossfadeSec: this.crossfadeOverrideSec }
          : dsp;
      const nativeDspPayload = buildNativeDspPayload({
        track,
        dsp: effectiveDspForNative,
        dac,
        useHardwareVolume: this.usesHardwareVolume(dac),
        gaplessPlayback: this.gaplessPlaybackEnabled,
        skipSilence: this.skipSilenceEnabled,
        repeatMode: options?.repeatMode ?? 'folder',
        shuffle: Boolean(options?.shuffle),
        ignoreAudioFocus: this.ignoreAudioFocusEnabled,
        otherAppAudioMode: this.otherAppAudioModeSetting,
      });
      const dspFingerprint = JSON.stringify(nativeDspPayload);

      // Fast-path: jumping within the exact same active native queue skips full JSON serialization
      if (
        this.activeMode === 'native' &&
        startAtSec === 0 &&
        this.lastNativeQueueSignature === queueSignature &&
        controlNativePlaybackOnAndroid(
          'jump',
          startIndex,
          nativeDspPayload as unknown as Record<string, unknown>
        )
      ) {
        this.nativeTrackId = track.id;
        this.nativePosSec = 0;
        this.nativeDurationSec = track.durationSec;
        this.lastAppliedDspFingerprint = dspFingerprint;
        return;
      }

      const startedNative = playNativeQueueOnAndroid({
        queue: queueList,
        startIndex,
        startSec: startAtSec,
        speed: dsp.playbackSpeed,
        pureMode: effective.isBitPerfectPath,
        bandGains: effective.effectiveBandGains,
        repeatMode: options?.repeatMode ?? 'folder',
        shuffle: Boolean(options?.shuffle),
        fullDsp: nativeDspPayload as unknown as Record<string, unknown>,
      });
      if (startedNative) {
        this.activeMode = 'native';
        this.nativeTrackId = track.id;
        this.nativePosSec = startAtSec;
        this.nativeDurationSec = track.durationSec;
        this.lastNativeQueueSignature = queueSignature;
        this.lastAppliedDspFingerprint = dspFingerprint;
        return;
      }
      this.lastNativeQueueSignature = null;
      this.lastAppliedDspFingerprint = null;
    } else if (this.activeMode === 'native') {
      this.nativeTrackId = null;
      this.lastNativeQueueSignature = null;
      this.lastAppliedDspFingerprint = null;
      controlNativePlaybackOnAndroid('stop');
    }

    this.activeMode = effective.isBitPerfectPath ? 'pure' : 'dsp';
    if (this.activeMode === 'dsp') {
      // Warm/resume AudioContext immediately inside the user tap gesture
      this.ensureContext();
    }
    this.pendingWebSeekSec = startAtSec > 0 ? startAtSec : null;

    const resolved = this.resolveAudioSrc(track);
    // Zero-gap standby promotion in Pure Direct mode if next track is pre-buffered
    if (
      this.gaplessPlaybackEnabled &&
      this.activeMode === 'pure' &&
      startAtSec === 0 &&
      resolved &&
      !resolved.isDemoLoop &&
      this.standbyEl &&
      this.standbyTrackId === track.id &&
      this.standbySrc === resolved.src &&
      this.standbyEl.readyState >= 2
    ) {
      const promoted = this.standbyEl;
      this.standbyEl = this.pureMediaEl;
      this.standbyTrackId = null;
      this.standbySrc = null;
      this.attachElementListeners(promoted, 'pure');
      this.pureMediaEl = promoted;
      if (this.activeSinkId) {
        void this.applySinkToElement(promoted, this.activeSinkId);
      }
      promoted.loop = false;
      this.applyElementSpeedAndPitch(promoted, dsp.playbackSpeed, 0, true);
      promoted.volume = this.computePureVolume(dac);
      promoted.currentTime = 0;
      this.isDemoLoop = false;
      void promoted.play().catch(() => {});
      this.startOrSyncPureTap(resolved.src, 0, dsp.playbackSpeed, false);
      notifyNativePlaybackState({ track, isPlaying: true, positionSec: 0 });
      return;
    }

    // Zero-gap standby promotion in WebAudio DSP mode if next track is pre-buffered on standby source
    if (
      this.gaplessPlaybackEnabled &&
      this.activeMode === 'dsp' &&
      startAtSec === 0 &&
      resolved &&
      !resolved.isDemoLoop &&
      this.dspStandbyEl &&
      this.standbyTrackId === track.id &&
      this.standbySrc === resolved.src &&
      this.dspStandbyEl.readyState >= 2
    ) {
      const promoted = this.dspStandbyEl;
      const promotedSource = this.dspStandbySource;
      this.dspStandbyEl = this.dspMediaEl;
      this.dspStandbySource = this.dspMediaSource;
      this.dspMediaEl = promoted;
      this.dspMediaSource = promotedSource;
      this.standbyTrackId = null;
      this.standbySrc = null;
      this.applyDspAndVolume(track, dsp, dac, options);
      promoted.loop = false;
      this.applyElementSpeedAndPitch(
        promoted,
        dsp.playbackSpeed,
        effective.effectivePitchSemitones,
        false
      );
      promoted.volume = 1.0;
      promoted.currentTime = 0;
      this.isDemoLoop = false;
      void promoted.play().catch(() => {});
      notifyNativePlaybackState({ track, isPlaying: true, positionSec: 0 });
      return;
    }

    const el =
      this.activeMode === 'pure' ? this.ensurePureAudioElement() : this.ensureDspAudioElement();
    this.applyDspAndVolume(track, dsp, dac, options);

    if (el && resolved) {
      this.isDemoLoop = resolved.isDemoLoop;
      el.src = resolved.src;
      el.loop = resolved.isDemoLoop;
      this.applyElementSpeedAndPitch(
        el,
        dsp.playbackSpeed,
        effective.effectivePitchSemitones,
        this.activeMode === 'pure'
      );
      el.volume = this.activeMode === 'pure' ? this.computePureVolume(dac) : 1.0;
      if (startAtSec > 0 && el.readyState >= 1) {
        try {
          el.currentTime = resolved.isDemoLoop ? 0 : startAtSec;
          this.pendingWebSeekSec = null;
        } catch {
          // Handled in loadedmetadata
        }
      }
      void el.play().catch(() => {});
      if (this.activeMode === 'pure') {
        this.startOrSyncPureTap(resolved.src, startAtSec, dsp.playbackSpeed, resolved.isDemoLoop);
      }
    }

    notifyNativePlaybackState({ track, isPlaying: true, positionSec: startAtSec });
  }

  public setPlayingState(
    playing: boolean,
    track: Track | null,
    dsp: DspSettings,
    dac: DacDeviceProfile,
    options?: {
      queue?: Track[];
      repeatMode?: string;
      shuffle?: boolean;
      gaplessPlayback?: boolean;
      skipSilence?: boolean;
      ignoreAudioFocus?: boolean;
      otherAppAudioMode?: OtherAppAudioMode;
      resumeAtSec?: number;
    }
  ): void {
    this.isPlaying = playing;
    this.lastClockMs = performance.now();
    if (this.pauseFadeTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.pauseFadeTimer);
      this.pauseFadeTimer = null;
    }
    this.smoothPlayPauseFadeEnabled = dsp.smoothPlayPauseFade !== false;

    if (playing) {
      this.focusDuckFactor = 1.0;
      this.setSleepFadeFactor(1.0);
    }

    if (!playing) {
      this.cancelInFlightCrossfade();
      if (
        this.activeMode === 'dsp' &&
        this.smoothPlayPauseFadeEnabled &&
        this.ctx &&
        this.masterGain &&
        this.dspMediaEl &&
        !this.dspMediaEl.paused &&
        typeof window !== 'undefined'
      ) {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setTargetAtTime(0.0001, now, 0.02);
        this.pauseFadeTimer = window.setTimeout(() => {
          this.pauseFadeTimer = null;
          if (!this.isPlaying) {
            this.stopBothElements();
          }
        }, 70);
      } else {
        // Unconditionally silence BOTH WebAudio <audio> elements AND Android Foreground Service
        this.stopBothElements();
      }
      if (this.activeMode === 'native' || hasNativePlaybackEngine()) {
        controlNativePlaybackOnAndroid('pause');
      }
      if (this.activeMode !== 'native') {
        notifyNativePlaybackState({
          track,
          isPlaying: false,
          positionSec: this.getLiveTimeSec() ?? 0,
        });
      }
      return;
    }

    if (this.activeMode === 'native') {
      if (track && (this.currentTrack?.id === track.id || this.nativeTrackId === track.id)) {
        this.currentTrack = track;
        this.nativeTrackId = track.id;
        this.applyDspAndVolume(track, dsp, dac, options);
        const extra: Record<string, unknown> | undefined =
          typeof options?.resumeAtSec === 'number' && Number.isFinite(options.resumeAtSec)
            ? { startSec: Math.max(0, options.resumeAtSec) }
            : undefined;
        controlNativePlaybackOnAndroid('play', 0, extra);
      } else if (track) {
        const resumePos = Math.max(
          0,
          options?.resumeAtSec ?? (this.nativePosSec > 0 ? this.nativePosSec : this.demoVirtualTimeSec)
        );
        this.startTrack(track, dsp, dac, resumePos, options);
      }
      return;
    }

    if (track) {
      const el = this.getActiveElement();
      if (el && el.src && this.currentTrack?.id === track.id) {
        if (this.activeMode === 'dsp' && this.smoothPlayPauseFadeEnabled && this.ctx && this.masterGain) {
          const now = this.ctx.currentTime;
          this.masterGain.gain.cancelScheduledValues(now);
          this.masterGain.gain.setValueAtTime(0.001, now);
        }
        this.applyDspAndVolume(track, dsp, dac, options);
        void el.play().catch(() => {});
        if (this.activeMode === 'pure') {
          const resolvedPure = this.resolveAudioSrc(track);
          if (resolvedPure) {
            this.startOrSyncPureTap(
              resolvedPure.src,
              el.currentTime || 0,
              dsp.playbackSpeed,
              resolvedPure.isDemoLoop
            );
          }
        }
        notifyNativePlaybackState({
          track,
          isPlaying: true,
          positionSec: this.getLiveTimeSec() ?? 0,
        });
      } else {
        const resumePos = Math.max(0, options?.resumeAtSec ?? this.demoVirtualTimeSec);
        this.startTrack(track, dsp, dac, resumePos, options);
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
    this.cancelInFlightCrossfade();
    const knownDur = this.getMediaDurationSec() ?? this.currentTrack?.durationSec ?? null;
    const clamped = clampSeekSec(seconds, knownDur);
    this.demoVirtualTimeSec = clamped;
    this.nativePosSec = clamped;
    this.lastClockMs = performance.now();

    if (this.activeMode === 'native') {
      controlNativePlaybackOnAndroid('seek', clamped);
      return;
    }

    const el = this.getActiveElement();
    if (!el) return;
    if (this.isDemoLoop) {
      const loopDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 12;
      const loopedTarget = clamped % loopDur;
      el.currentTime = loopedTarget;
      if (this.activeMode === 'pure' && this.pureTapEl && this.pureTapEl.readyState >= 1) {
        try {
          this.pureTapEl.currentTime = loopedTarget;
        } catch {
          // Ignore tap seek error
        }
      }
      if (this.isPlaying && el.paused) {
        void el.play().catch(() => {});
      }
      return;
    }
    if (this.currentTrack?.isLocalFile) {
      if (el.readyState >= 1) {
        el.currentTime = clamped;
        this.pendingWebSeekSec = null;
      } else {
        this.pendingWebSeekSec = clamped;
      }
      if (this.activeMode === 'pure' && this.pureTapEl && this.pureTapEl.readyState >= 1) {
        try {
          this.pureTapEl.currentTime = clamped;
        } catch {
          // Ignore tap seek error
        }
      }
      if (this.isPlaying && el.paused) {
        void el.play().catch(() => {});
      }
    }
  }

  public getCurrentMediaTimeSec(): number | null {
    if (this.activeMode === 'native') {
      const snap = getNativePlaybackSnapshot();
      if (snap && snap.nativeActive) {
        this.nativePosSec = Math.max(0, snap.positionSec || 0);
        this.lastClockMs = performance.now();
        if (snap.durationSec > 0) this.nativeDurationSec = snap.durationSec;
        if (!this.nativeHasLiveMeter) {
          if (typeof snap.rmsL === 'number' && Number.isFinite(snap.rmsL)) {
            this.nativeRmsL = Math.min(1, Math.max(0, snap.rmsL));
          }
          if (typeof snap.rmsR === 'number' && Number.isFinite(snap.rmsR)) {
            this.nativeRmsR = Math.min(1, Math.max(0, snap.rmsR));
          }
          if (typeof snap.peakL === 'number' && Number.isFinite(snap.peakL)) {
            this.nativePeakL = Math.min(1, Math.max(0, snap.peakL));
          }
          if (typeof snap.peakR === 'number' && Number.isFinite(snap.peakR)) {
            this.nativePeakR = Math.min(1, Math.max(0, snap.peakR));
          }
        }
        return this.nativePosSec;
      }
      return this.nativePosSec;
    }
    const el = this.getActiveElement();
    if (el && this.currentTrack?.isLocalFile && !this.isDemoLoop) {
      return Number.isFinite(el.currentTime) ? el.currentTime : null;
    }
    return null;
  }

  public getEffectivePlaybackSpeed(): number {
    const raw =
      this.activeMode === 'native' || this.activeMode === 'pure'
        ? this.playbackSpeed
        : this.effectiveWebPlaybackRate;
    return Number.isFinite(raw) ? Math.max(0.45, Math.min(2.2, raw)) : 1.0;
  }

  /**
   * Returns smooth real-time playback position for high-frequency lyric highlighting / scrubbers
   * without triggering root App re-renders 20x/second.
   */
  public getLiveTimeSec(): number | null {
    const safeSpeed = this.getEffectivePlaybackSpeed();
    if (this.activeMode === 'native') {
      const now = performance.now();
      if (this.isPlaying && now - this.lastClockMs >= 65) {
        const snap = getNativePlaybackSnapshot();
        if (snap && snap.nativeActive) {
          this.nativePosSec = Math.max(0, snap.positionSec || 0);
          this.lastClockMs = now;
          if (snap.durationSec > 0) this.nativeDurationSec = snap.durationSec;
        }
      }
      if (!this.isPlaying) return this.nativePosSec;
      const elapsed = Math.min(0.3, Math.max(0, (now - this.lastClockMs) / 1000)) * safeSpeed;
      return this.nativePosSec + elapsed;
    }
    const direct = this.getCurrentMediaTimeSec();
    if (direct !== null) return direct;
    if (!this.currentTrack) return null;
    if (!this.isPlaying) return this.demoVirtualTimeSec;
    const elapsed = Math.min(0.35, Math.max(0, (performance.now() - this.lastClockMs) / 1000)) * safeSpeed;
    return this.demoVirtualTimeSec + elapsed;
  }

  public advanceDemoClock(elapsedSec: number): number {
    this.demoVirtualTimeSec += elapsedSec;
    this.lastClockMs = performance.now();
    return this.demoVirtualTimeSec;
  }

  public resetDemoClock(sec = 0): void {
    this.demoVirtualTimeSec = sec;
    this.nativePosSec = sec;
    this.lastClockMs = performance.now();
  }

  public getMediaDurationSec(): number | null {
    if (this.activeMode === 'native') {
      return this.nativeDurationSec;
    }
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
    const isBitPerfect = Boolean(
      this.lastActiveDac?.bitPerfectEnabled && this.lastAppliedDspSettings?.pureMode
    );
    const effectiveGainStageDb = this.lastActiveDac
      ? this.lastAppliedDspSettings && !isBitPerfect
        ? Math.min(
            6,
            (this.lastActiveDac.gainMode === 'high' ? 2.5 : 0) +
              Math.max(0, Math.min(6, this.lastActiveDac.maxVolumeBoostDb ?? 0))
          )
        : 0
      : 0;
    return {
      signalPath:
        this.activeMode === 'native'
          ? 'Android Foreground Native Engine'
          : this.activeMode === 'pure'
          ? 'Pure Direct Native Audio'
          : 'HiBy WebAudio DSP (64-bit Float)',
      contextSampleRateHz: this.ctx?.sampleRate ?? null,
      baseLatencyMs: this.ctx ? Math.round((this.ctx.baseLatency ?? 0) * 1000) : null,
      outputLatencyMs:
        this.ctx && typeof (this.ctx as AudioContext & { outputLatency?: number }).outputLatency === 'number'
          ? Math.round(((this.ctx as AudioContext & { outputLatency?: number }).outputLatency ?? 0) * 1000)
          : null,
      sinkIdSupported: Boolean(pureEl && typeof pureEl.setSinkId === 'function'),
      activeDigitalFilter: this.lastActiveDac?.digitalFilter ?? 'fast-linear',
      effectiveGainStageDb,
      activeResamplerQuality: this.lastAppliedDspSettings?.resamplerQuality ?? 'sox-high',
      bufferCapacityMs: this.activeMode === 'native' ? this.nativeBufferCapacityMs : null,
      underrunCount: this.activeMode === 'native' ? this.nativeUnderrunCount : null,
    };
  }

  public getSpectrumData(outArray: Uint8Array<ArrayBuffer>): boolean {
    if (!this.isPlaying) return false;
    const activeAnalyser =
      this.activeMode === 'dsp'
        ? this.analyser
        : this.activeMode === 'pure' && !this.pureTapSyncError && this.pureTapEl && !this.pureTapEl.paused
        ? this.pureTapAnalyser
        : null;
    if (!activeAnalyser) return false;
    activeAnalyser.getByteFrequencyData(outArray);
    let sum = 0;
    for (let i = 0; i < outArray.length; i++) sum += outArray[i];
    return sum / outArray.length > 3;
  }

  public getTimeDomainData(outArray: Uint8Array<ArrayBuffer>): boolean {
    if (!this.isPlaying) return false;
    const activeAnalyser =
      this.activeMode === 'dsp'
        ? this.analyser
        : this.activeMode === 'pure' && !this.pureTapSyncError && this.pureTapEl && !this.pureTapEl.paused
        ? this.pureTapAnalyser
        : null;
    if (!activeAnalyser) return false;
    activeAnalyser.getByteTimeDomainData(outArray);
    let dev = 0;
    for (let i = 0; i < outArray.length; i++) dev += Math.abs(outArray[i] - 128);
    return dev / outArray.length > 1.5;
  }

  private extractAnalyzerBands(
    analyser: AnalyserNode | null,
    vuL: AnalyserNode,
    vuR: AnalyserNode
  ): {
    left: number;
    right: number;
    peakLeft: number;
    peakRight: number;
    bass: number;
    bassPeak: number;
    vocal: number;
    highs: number;
    metered: boolean;
  } {
    if (!this.vuBufL || this.vuBufL.length !== vuL.fftSize) {
      this.vuBufL = new Uint8Array(vuL.fftSize);
    }
    if (!this.vuBufR || this.vuBufR.length !== vuR.fftSize) {
      this.vuBufR = new Uint8Array(vuR.fftSize);
    }
    const bufL = this.vuBufL;
    const bufR = this.vuBufR;
    vuL.getByteTimeDomainData(bufL);
    vuR.getByteTimeDomainData(bufR);

    const calcChannel = (buf: Uint8Array) => {
      let sq = 0;
      let peak = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = (buf[i] - 128) / 128;
        const absV = Math.abs(v);
        if (absV > peak) peak = absV;
        sq += v * v;
      }
      const rms = Math.min(1, Math.sqrt(sq / buf.length));
      return { rms, peak: Math.min(1, Math.max(rms, peak)) };
    };

    const chL = calcChannel(bufL);
    const chR = calcChannel(bufR);

    let bass = (chL.rms + chR.rms) * 0.5;
    let bassPeak = Math.max(chL.peak, chR.peak);
    let vocal = bass * 0.85;
    let highs = bass * 0.45;

    if (analyser) {
      if (!this.freqBuf || this.freqBuf.length !== analyser.frequencyBinCount) {
        this.freqBuf = new Uint8Array(analyser.frequencyBinCount);
      }
      const bins = this.freqBuf;
      analyser.getByteFrequencyData(bins);
      const sr = this.ctx?.sampleRate ?? 48000;
      const binHz = sr / Math.max(1, analyser.fftSize);

      // Sub-Bass & Kick (28–115 Hz) with heavy transient peak weighting
      const bassStart = Math.max(1, Math.min(bins.length - 1, Math.round(28 / binHz)));
      const bassEnd = Math.max(bassStart, Math.min(bins.length - 1, Math.round(115 / binHz)));
      let bSum = 0;
      let bMax = 0;
      for (let i = bassStart; i <= bassEnd; i++) {
        const v = Math.pow(bins[i] / 255, 1.45);
        bSum += v;
        if (v > bMax) bMax = v;
      }
      const bAvg = bSum / Math.max(1, bassEnd - bassStart + 1);
      bass = Math.min(1, bAvg * 0.45 + bMax * 0.55);
      bassPeak = Math.min(1, Math.max(bass, bMax * 1.12));

      // Top-8 Vocal Formants (320–3000 Hz) so voice formants shine cleanly without dilution
      const vocalStart = Math.max(1, Math.min(bins.length - 1, Math.round(320 / binHz)));
      const vocalEnd = Math.max(vocalStart, Math.min(bins.length - 1, Math.round(3000 / binHz)));
      let vSum = 0;
      const topK = this.topKScratch;
      let topKCount = 0;
      for (let i = vocalStart; i <= vocalEnd; i++) {
        const v = Math.pow(bins[i] / 255, 1.35);
        vSum += v;
        if (topKCount < 8) {
          topK[topKCount++] = v;
        } else {
          let minIdx = 0;
          for (let k = 1; k < 8; k++) {
            if (topK[k] < topK[minIdx]) minIdx = k;
          }
          if (v > topK[minIdx]) topK[minIdx] = v;
        }
      }
      const vAvg = vSum / Math.max(1, vocalEnd - vocalStart + 1);
      let topSum = 0;
      for (let k = 0; k < topKCount; k++) topSum += topK[k];
      const vTopAvg = topKCount > 0 ? topSum / topKCount : vAvg;
      vocal = Math.min(1, vTopAvg * 0.68 + vAvg * 0.32);

      // Treble & Air Shimmer (4500–12000 Hz)
      const hiStart = Math.max(1, Math.min(bins.length - 1, Math.round(4500 / binHz)));
      const hiEnd = Math.max(hiStart, Math.min(bins.length - 1, Math.round(12000 / binHz)));
      let hSum = 0;
      let hMax = 0;
      for (let i = hiStart; i <= hiEnd; i++) {
        const v = Math.pow(bins[i] / 255, 1.45);
        hSum += v;
        if (v > hMax) hMax = v;
      }
      const hAvg = hSum / Math.max(1, hiEnd - hiStart + 1);
      highs = Math.min(1, hAvg * 0.45 + hMax * 0.55);
    }

    return {
      left: chL.rms,
      right: chR.rms,
      peakLeft: chL.peak,
      peakRight: chR.peak,
      bass,
      bassPeak,
      vocal,
      highs,
      metered: true,
    };
  }

  public getStereoLevels(): {
    left: number;
    right: number;
    peakLeft: number;
    peakRight: number;
    bass: number;
    bassPeak: number;
    vocal: number;
    highs: number;
    metered: boolean;
  } {
    if (!this.isPlaying) {
      this.nativeBass = 0;
      this.nativeBassPeak = 0;
      this.nativeVocal = 0;
      return { left: 0, right: 0, peakLeft: 0, peakRight: 0, bass: 0, bassPeak: 0, vocal: 0, highs: 0, metered: false };
    }
    if (this.activeMode === 'native') {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - this.lastNativePollMs >= 8) {
        this.lastNativePollMs = now;
        const meter = getNativeLiveAudioMeter(this.meshSyncOffsetMs);
        if (meter) {
          this.nativeHasLiveMeter = true;
          this.nativeOutputLatencyMs = meter.outputLatencyMs;
          if (meter.active) {
            this.nativeRmsL = meter.rmsL;
            this.nativeRmsR = meter.rmsR;
            this.nativePeakL = Math.max(meter.rmsL, meter.peakL);
            this.nativePeakR = Math.max(meter.rmsR, meter.peakR);
            this.nativeBass = meter.bass;
            this.nativeBassPeak = Math.max(meter.bass, meter.bassPeak);
            this.nativeVocal = meter.vocal;
          } else {
            this.nativeRmsL = 0;
            this.nativeRmsR = 0;
            this.nativePeakL = 0;
            this.nativePeakR = 0;
            this.nativeBass = 0;
            this.nativeBassPeak = 0;
            this.nativeVocal = 0;
          }
        } else {
          // Graceful fallback for older APK builds without getLiveAudioMeter
          this.nativeHasLiveMeter = false;
          const snap = getNativePlaybackSnapshot();
          if (snap && snap.nativeActive) {
            if (typeof snap.rmsL === 'number' && Number.isFinite(snap.rmsL)) {
              this.nativeRmsL = Math.min(1, Math.max(0, snap.rmsL));
            }
            if (typeof snap.rmsR === 'number' && Number.isFinite(snap.rmsR)) {
              this.nativeRmsR = Math.min(1, Math.max(0, snap.rmsR));
            }
            if (typeof snap.peakL === 'number' && Number.isFinite(snap.peakL)) {
              this.nativePeakL = Math.min(1, Math.max(0, snap.peakL));
            } else {
              this.nativePeakL = this.nativeRmsL;
            }
            if (typeof snap.peakR === 'number' && Number.isFinite(snap.peakR)) {
              this.nativePeakR = Math.min(1, Math.max(0, snap.peakR));
            } else {
              this.nativePeakR = this.nativeRmsR;
            }
            const mid = (this.nativeRmsL + this.nativeRmsR) * 0.5;
            const pk = Math.max(this.nativePeakL, this.nativePeakR);
            this.nativeBass = mid;
            this.nativeBassPeak = pk;
            this.nativeVocal = mid * 0.85;
          }
        }
      }
      const hasAnyNativeSignal =
        this.nativeHasLiveMeter || this.nativeRmsL > 0 || this.nativeRmsR > 0 || this.nativePeakL > 0 || this.nativePeakR > 0;
      const estimatedHighs = Math.min(
        1,
        Math.max(0, (this.nativeRmsL + this.nativeRmsR) * 0.45 - this.nativeBass * 0.2)
      );
      return {
        left: this.nativeRmsL,
        right: this.nativeRmsR,
        peakLeft: Math.max(this.nativeRmsL, this.nativePeakL),
        peakRight: Math.max(this.nativeRmsR, this.nativePeakR),
        bass: this.nativeBass,
        bassPeak: Math.max(this.nativeBass, this.nativeBassPeak),
        vocal: this.nativeVocal,
        highs: estimatedHighs,
        metered: hasAnyNativeSignal,
      };
    }

    if (this.activeMode === 'pure') {
      if (
        !this.pureTapSyncError &&
        this.pureTapEl &&
        !this.pureTapEl.paused &&
        this.pureTapVuL &&
        this.pureTapVuR
      ) {
        if (this.pureMediaEl) {
          this.syncPureTapPositionIfNeeded(this.pureMediaEl.currentTime);
        }
        return this.extractAnalyzerBands(this.pureTapAnalyser, this.pureTapVuL, this.pureTapVuR);
      }
      return { left: 0, right: 0, peakLeft: 0, peakRight: 0, bass: 0, bassPeak: 0, vocal: 0, highs: 0, metered: false };
    }

    if (!this.vuAnalyserL || !this.vuAnalyserR || this.activeMode !== 'dsp') {
      return { left: 0, right: 0, peakLeft: 0, peakRight: 0, bass: 0, bassPeak: 0, vocal: 0, highs: 0, metered: false };
    }
    return this.extractAnalyzerBands(this.analyser, this.vuAnalyserL, this.vuAnalyserR);
  }

  /**
   * Returns stereo broadband plus sub-bass kick (28–115 Hz), top-8 vocal formants (320–3,000 Hz),
   * and highs (4.5–12 kHz) calibrated across Android native PCM, WebAudio DSP, and Web Pure side-chain.
   */
  public getReactiveBeatLevels(nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()): {
    left: number;
    right: number;
    bass: number;
    bassPeak: number;
    vocal: number;
    highs: number;
    isPureFallback: boolean;
  } {
    void nowMs;
    if (!this.isPlaying) {
      return { left: 0, right: 0, bass: 0, bassPeak: 0, vocal: 0, highs: 0, isPureFallback: false };
    }
    const stereo = this.getStereoLevels();
    if (stereo.metered) {
      const toDynamicEnergy = (rms: number, peak: number, floorDb = -52, spanDb = 50) => {
        if (rms <= 0.0014 && peak <= 0.002) return 0;
        const rmsDb = 20 * Math.log10(Math.max(0.0014, rms));
        const peakDb = 20 * Math.log10(Math.max(0.0014, peak));
        const normRms = Math.max(0, Math.min(1, (rmsDb - floorDb) / spanDb));
        const body = Math.pow(normRms, 1.38);
        const crest = Math.max(0, Math.min(0.5, (peakDb - rmsDb - 2.0) / 13));
        return Math.min(1, body * 0.76 + crest * 0.58);
      };
      return {
        left: toDynamicEnergy(stereo.left, stereo.peakLeft),
        right: toDynamicEnergy(stereo.right, stereo.peakRight),
        bass: stereo.bass,
        bassPeak: Math.max(stereo.bass, stereo.bassPeak),
        vocal: stereo.vocal,
        highs: stereo.highs,
        isPureFallback: false,
      };
    }
    return {
      left: 0,
      right: 0,
      bass: 0,
      bassPeak: 0,
      vocal: 0,
      highs: 0,
      isPureFallback: true,
    };
  }

  private stopBothElements(): void {
    if (this.pureMediaEl) this.pureMediaEl.pause();
    if (this.pureTapEl) this.pureTapEl.pause();
    if (this.standbyEl) this.standbyEl.pause();
    if (this.dspMediaEl) this.dspMediaEl.pause();
    if (this.dspStandbyEl) this.dspStandbyEl.pause();
  }
}

export const vesperAudio = new VesperAudioEngine();
