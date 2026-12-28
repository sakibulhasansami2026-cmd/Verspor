import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  ExternalLink,
  Fingerprint,
  FlaskConical,
  Gauge,
  Headphones,
  Lock,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Terminal,
  Usb,
} from 'lucide-react';
import {
  getNativePlaybackSnapshot,
  getNativePocketGuardLockStatus,
  getNativeUsbHardwareStatus,
  getSystemAudioEffectsInfo,
  hasNativePlaybackEngine,
  isNativeBatteryOptimizationIgnored,
  openNativeFingerprintLockSettings,
  openSystemAudioEffectsPanel,
  requestNativeIgnoreBatteryOptimizations,
  type NativePlaybackSnapshot,
  type NativeUsbHardwareStatus,
  type PocketGuardLockStatus,
} from '../../core/androidBridge';
import { computeAutoPreampDb, computeDacGainStageDb } from '../../core/libraryEngine';
import { DEFAULT_LOCK_SCREEN_CONFIG, sanitizeLockScreenConfig } from '../../core/persistence';
import type {
  AnalogWarmthMode,
  DacDeviceProfile,
  DacDigitalFilter,
  DacGainMode,
  DiagnosticLogEntry,
  DsdOutputMode,
  DspSettings,
  LibrarySettings,
  LockScreenConfig,
  MsebSettings,
  OtherAppAudioMode,
  ReplayGainMode,
  ResamplerQuality,
  ThemeSettings,
  Track,
} from '../../core/types';
import { BeatSyncTracker } from '../../core/beatSyncEngine';
import { vesperAudio } from '../../playback/audioEngine';
import { SignalChainMeter } from '../SignalChainMeter';
import {
  IosPageHeader,
  IosSectionTitle,
  IosSwitch,
} from './IosSettingsPrimitives';

interface DeveloperOptionsPageProps {
  dsp: DspSettings;
  activeDac: DacDeviceProfile;
  librarySettings: LibrarySettings;
  currentTrack: Track | null;
  isPlaying: boolean;
  tracks: Track[];
  usbDacConnected: boolean;
  diagnosticLogs: DiagnosticLogEntry[];
  diagnosticsStatusMessage?: string | null;
  accentColor: string;
  accentInkColor: string;
  onUpdateDsp: (patch: Partial<DspSettings>) => void;
  onUpdateDac: (id: string, patch: Partial<DacDeviceProfile>) => void;
  onUpdateLibrarySettings: (patch: Partial<LibrarySettings>) => void;
  onUpdateTheme: (patch: Partial<ThemeSettings>) => void;
  onOpenEqualizer: () => void;
  onOpenDac: () => void;
  onOpenAbxTest: () => void;
  onOpenEarBalanceTest?: () => void;
  onOpenDrScanner: (tracks: Track[], scopeTitle: string) => void;
  onExportDiagnostics: () => void;
  onBack: () => void;
}

const DEFAULT_MSEB: MsebSettings = {
  enabled: false,
  overallTemp: 0,
  bass: 0,
  bassTexture: 0,
  warmth: 0,
  vocal: 0,
  femaleOvertones: 0,
  sibilanceLf: 0,
  sibilance: 0,
  air: 0,
  soundstage: 0,
};

const MSEB_SLIDERS: {
  key: Exclude<keyof MsebSettings, 'enabled'>;
  label: string;
  low: string;
  high: string;
  min: number;
  max: number;
  unit?: string;
}[] = [
  { key: 'overallTemp', label: 'Overall Temperature', low: 'Cool', high: 'Warm', min: -10, max: 10 },
  { key: 'bass', label: 'Bass Extension', low: 'Light', high: 'Deep', min: -10, max: 10 },
  { key: 'bassTexture', label: 'Bass Texture', low: 'Fast', high: 'Lush', min: -10, max: 10 },
  { key: 'warmth', label: 'Note Thickness', low: 'Thin', high: 'Thick', min: -10, max: 10 },
  { key: 'vocal', label: 'Voice Presence (1.45 kHz)', low: 'Recessed', high: 'Forward', min: -10, max: 10 },
  { key: 'femaleOvertones', label: 'Female Overtones (3.4 kHz)', low: 'Dry', high: 'Bright', min: -10, max: 10 },
  { key: 'sibilanceLf', label: 'Sibilance LF (5.2 kHz)', low: 'Soft', high: 'Crisp', min: -10, max: 10 },
  { key: 'sibilance', label: 'Sibilance HF (7.8 kHz)', low: 'Soft', high: 'Crisp', min: -10, max: 10 },
  { key: 'air', label: 'Air & HF Impulse (13 kHz)', low: 'Dark', high: 'Airy', min: -10, max: 10 },
  { key: 'soundstage', label: 'Spatial Soundstage', low: 'Intimate', high: 'Wide', min: 0, max: 100, unit: '%' },
];

const RESAMPLER_OPTIONS: { id: ResamplerQuality; label: string; detail: string }[] = [
  { id: 'standard', label: 'Standard Linear', detail: '2-tap fast linear interpolation' },
  { id: 'sox-high', label: 'SoX Hermite-4', detail: '4-tap cubic Hermite spline' },
  { id: 'ultra-64bit', label: 'Ultra 64-bit Lanczos-3', detail: '6-tap windowed sinc kernel' },
];

const WARMTH_OPTIONS: { id: AnalogWarmthMode; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'tube', label: 'Class-A Tube' },
  { id: 'tape', label: 'Reel Tape' },
];

const REPLAY_GAIN_OPTIONS: { id: ReplayGainMode; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'track', label: 'Track' },
  { id: 'album', label: 'Album' },
];

const DRIVER_PATHS: DacDeviceProfile['driverPath'][] = [
  'Path A (Android 14+ Bit-Perfect Mixer)',
  'Path B (Custom NDK libusb UAC2)',
  'Android AudioTrack',
];

const DSD_MODES: { id: DsdOutputMode; label: string }[] = [
  { id: 'native', label: 'Native DSD' },
  { id: 'dop', label: 'DoP v1.1' },
  { id: 'pcm', label: 'DSD -> PCM' },
];

const DIGITAL_FILTERS: { id: DacDigitalFilter; label: string }[] = [
  { id: 'fast-linear', label: 'Fast Linear' },
  { id: 'slow-linear', label: 'Slow Linear' },
  { id: 'minimum-phase', label: 'Min Phase' },
  { id: 'nos', label: 'NOS Bypass' },
];

const BUFFER_SIZES: (10 | 20 | 40 | 80)[] = [10, 20, 40, 80];

const AUDIO_FOCUS_OPTIONS: { id: OtherAppAudioMode; label: string }[] = [
  { id: 'pause', label: 'Pause' },
  { id: 'duck', label: 'Duck Volume' },
  { id: 'ignore', label: 'Mix / Ignore' },
];



function LiveBeatTelemetryPanel({
  isPlaying,
  pureMode,
  sensitivityPct,
  accentColor,
}: {
  isPlaying: boolean;
  pureMode: boolean;
  sensitivityPct: number;
  accentColor: string;
}) {
  const trackerRef = useRef<BeatSyncTracker>(new BeatSyncTracker());
  const [telemetry, setTelemetry] = useState({
    kick: 0,
    bassSustain: 0,
    vocal: 0,
    highs: 0,
    kickLock: false,
    latencyMs: 0,
  });

  useEffect(() => {
    if (!isPlaying) {
      trackerRef.current.reset();
      setTelemetry({
        kick: 0,
        bassSustain: 0,
        vocal: 0,
        highs: 0,
        kickLock: false,
        latencyMs: Math.round(vesperAudio.getDetectedOutputLatencyMs()),
      });
      return;
    }

    let rafId = 0;
    let lastTimeMs = performance.now();
    let lastPublishMs = 0;

    const tick = (nowMs: number) => {
      const dtSec = Math.max(0.004, Math.min(0.08, (nowMs - lastTimeMs) / 1000));
      lastTimeMs = nowMs;

      const levels = vesperAudio.getReactiveBeatLevels(nowMs);
      const isLiveTap = !levels.isPureFallback;
      const state = trackerRef.current.update({
        sample: {
          bass: levels.bass,
          bassPeak: levels.bassPeak,
          vocal: levels.vocal,
          highs: levels.highs,
          left: levels.left,
          right: levels.right,
          isLiveTap,
        },
        dtSec,
        nowMs,
        sensitivityPct,
      });

      if (nowMs - lastPublishMs >= 33) {
        lastPublishMs = nowMs;
        setTelemetry({
          kick: state.kickPulse,
          bassSustain: state.bassSustain,
          vocal: state.vocalBloom,
          highs: state.highShimmer,
          kickLock: state.kickTriggered || state.kickPulse > 0.35,
          latencyMs: Math.round(vesperAudio.getDetectedOutputLatencyMs()),
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [isPlaying, sensitivityPct]);

  const subKickLevel = Math.max(telemetry.kick, telemetry.bassSustain * 0.85);
  const meters = [
    { label: 'Sub-Bass / Kick (28-115 Hz)', value: subKickLevel, color: accentColor },
    { label: 'Vocal Formants (320-3k Hz)', value: telemetry.vocal, color: '#38bdf8' },
    { label: 'Highs / Air (4.5-12 kHz)', value: telemetry.highs, color: '#c084fc' },
  ];

  return (
    <div className="vesper-glass rounded-[26px] p-5 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
            Multi-Band Beat-Sync &amp; Tap Telemetry
          </div>
          <div className="text-[11px] text-slate-500 dark:text-zinc-400">
            {isPlaying
              ? pureMode
                ? 'Passive side-chain analyzer active (zero FLAC/PCM alteration)'
                : 'Real-time sub-bass onset & vocal formant envelope tracking'
              : 'Play any track to inspect real-time kick onset and vocal energy'}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`vesper-liquid-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[10px] font-semibold transition-all duration-100 ${
              telemetry.kickLock && isPlaying
                ? 'text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.35)]'
                : 'text-slate-500 dark:text-zinc-300'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                telemetry.kickLock && isPlaying ? 'bg-emerald-400' : 'bg-slate-400 dark:bg-zinc-500'
              }`}
            />
            KICK LOCK
          </span>
          <span className="vesper-liquid-pill rounded-full px-2.5 py-1 font-mono text-[10px] tabular-nums text-slate-600 dark:text-zinc-200">
            {telemetry.latencyMs > 0 ? `${telemetry.latencyMs} ms tap` : '0 ms direct'}
          </span>
        </div>
      </div>

      <div className="space-y-2.5">
        {meters.map((meter) => {
          const pct = Math.round(Math.max(0, Math.min(1, meter.value)) * 100);
          return (
            <div key={meter.label} className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-700 dark:text-zinc-300">{meter.label}</span>
                <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400">{pct}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/[0.08]">
                <div
                  className="h-full rounded-full transition-[width] duration-75 ease-out"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: meter.color,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function DeveloperOptionsPage({
  dsp,
  activeDac,
  librarySettings,
  currentTrack,
  isPlaying,
  tracks,
  usbDacConnected,
  diagnosticLogs,
  diagnosticsStatusMessage,
  accentColor,
  accentInkColor,
  onUpdateDsp,
  onUpdateDac,
  onUpdateLibrarySettings,
  onUpdateTheme,
  onOpenEqualizer,
  onOpenDac,
  onOpenAbxTest,
  onOpenEarBalanceTest,
  onOpenDrScanner,
  onExportDiagnostics,
  onBack,
}: DeveloperOptionsPageProps) {
  const [logsExpanded, setLogsExpanded] = useState(false);
  const [msebResetNotice, setMsebResetNotice] = useState(false);
  const [systemEffectsNotice, setSystemEffectsNotice] = useState<string | null>(null);
  const [nativeSnap, setNativeSnap] = useState<NativePlaybackSnapshot | null>(() =>
    getNativePlaybackSnapshot()
  );
  const [nativeUsb, setNativeUsb] = useState<NativeUsbHardwareStatus | null>(() =>
    getNativeUsbHardwareStatus()
  );

  useEffect(() => {
    const sync = () => {
      setNativeSnap(getNativePlaybackSnapshot());
      setNativeUsb(getNativeUsbHardwareStatus());
    };
    sync();
    const timer = window.setInterval(sync, 1000);
    return () => window.clearInterval(timer);
  }, [activeDac.id, activeDac.driverPath, activeDac.usbBufferMs, dsp.pureMode, isPlaying]);

  const isPureBypassActive = Boolean(dsp.pureMode && activeDac.bitPerfectEnabled);
  const isNativeApk = hasNativePlaybackEngine();
  const sysEffectsInfo = isNativeApk ? getSystemAudioEffectsInfo() : null;
  const effectiveGainStageDb = computeDacGainStageDb(activeDac, isPureBypassActive);
  const autoHeadroomDb = computeAutoPreampDb(dsp);
  const engineDiag = vesperAudio.getDiagnostics();

  const mseb = dsp.mseb ?? DEFAULT_MSEB;
  const theme = librarySettings.theme;
  const meshSyncOffsetMs = theme.meshSyncOffsetMs ?? 0;
  const focusMode: OtherAppAudioMode =
    librarySettings.otherAppAudioMode ?? (librarySettings.ignoreAudioFocus ? 'ignore' : 'pause');

  const updateMsebField = (
    key: Exclude<keyof MsebSettings, 'enabled'>,
    value: number
  ) => {
    onUpdateDsp({
      pureMode: false,
      ...((dsp.equalizerEngine ?? 'studio') === 'system' && !dsp.eqEnabled
        ? { equalizerEngine: 'studio' as const }
        : {}),
      mseb: {
        ...mseb,
        enabled: true,
        [key]: value,
      },
    });
  };

  const resetMseb = () => {
    onUpdateDsp({
      mseb: {
        ...DEFAULT_MSEB,
        enabled: mseb.enabled,
      },
    });
    setMsebResetNotice(true);
    window.setTimeout(() => setMsebResetNotice(false), 1800);
  };

  const handleOpenSystemAudioEffects = () => {
    const opened = openSystemAudioEffectsPanel();
    if (opened) {
      setSystemEffectsNotice(
        `Opened ${sysEffectsInfo?.panelTitle || 'Android System AudioEffects'} panel.`
      );
    } else {
      setSystemEffectsNotice(
        isNativeApk
          ? 'No system equalizer activity responded on this ROM.'
          : 'Android System AudioEffects panel only launches inside the Android APK build; Web browser uses Studio DSP.'
      );
    }
  };

  return (
    <section className="mx-auto max-w-3xl space-y-5 pb-10 min-w-0">
      <IosPageHeader
        title="Developer Options"
        onBack={onBack}
        rightSlot={
          <span
            className="vesper-liquid-pill inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-mono text-[10px] font-semibold whitespace-nowrap"
            style={{ color: accentColor }}
          >
            <Terminal className="h-3 w-3" aria-hidden="true" />
            <span>{isPureBypassActive ? 'PURE' : 'STUDIO DSP'}</span>
          </span>
        }
      />

      <p className="px-2 -mt-2 text-xs text-slate-500 dark:text-[#8e8e93]">
        Advanced DSP, Liquid Glass optics, MageSound 8-Ball (MSEB), 64-bit resampling &amp; diagnostics.
      </p>

      {/* 0. Liquid Glass Optics Engine (Developer Control) */}
      <div className="space-y-1.5">
        <IosSectionTitle>
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
            <span>Liquid Glass Optics Engine</span>
          </span>
        </IosSectionTitle>

        <div className="vesper-glass rounded-[26px] p-5 space-y-5">
          {(() => {
            const strengthPct = Math.max(
              0,
              Math.min(100, Math.round(theme.liquidGlassStrengthPct ?? 50))
            );
            const strengthLabel =
              strengthPct === 0
                ? 'Frosted Only'
                : strengthPct < 35
                ? 'Subtle'
                : strengthPct <= 60
                ? 'Balanced'
                : strengthPct < 85
                ? 'Rich Water'
                : 'Max Water';
            const presets = [
              { pct: 0, label: '0%' },
              { pct: 50, label: '50%' },
              { pct: 75, label: '75%' },
              { pct: 100, label: '100%' },
            ];
            const colorDistortionPct = Math.max(
              0,
              Math.min(100, Math.round(theme.liquidGlassColorDistortionPct ?? 50))
            );
            const colorLabel =
              colorDistortionPct === 0
                ? 'Neutral'
                : colorDistortionPct < 35
                ? 'Subtle'
                : colorDistortionPct <= 60
                ? 'Balanced'
                : colorDistortionPct < 85
                ? 'Rich'
                : 'Vivid Prism';
            const colorPresets = [
              { pct: 0, label: '0% Neutral' },
              { pct: 25, label: '25% Subtle' },
              { pct: 50, label: '50% Balanced' },
              { pct: 100, label: '100% Vivid' },
            ];
            return (
              <>
                <div className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                        Liquid Glass Effect Strength
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                        50% matches the balanced baseline; slide up to 100% for deeper water-glass lens refraction &amp; specular depth across every bar, button, and card.
                      </div>
                    </div>
                    <span
                      className="vesper-liquid-pill shrink-0 rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums"
                      style={{ color: accentColor }}
                    >
                      {strengthPct}% · {strengthLabel}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <input
                      type="range"
                      aria-label="Liquid Glass Effect Strength"
                      data-testid="liquid-glass-strength-slider"
                      min={0}
                      max={100}
                      step={2}
                      value={strengthPct}
                      onChange={(e) =>
                        onUpdateTheme({ liquidGlassStrengthPct: Number(e.target.value) })
                      }
                      className="vesper-slider w-full"
                      style={{ color: accentColor }}
                    />
                    <div className="flex items-center justify-between text-[10px] text-slate-400 dark:text-zinc-500">
                      <span>0% Frosted</span>
                      <span>50% Balanced</span>
                      <span>100% Max Water Glass</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {presets.map((p) => {
                      const active = strengthPct === p.pct;
                      return (
                        <button
                          key={p.pct}
                          type="button"
                          data-active={active}
                          onClick={() => onUpdateTheme({ liquidGlassStrengthPct: p.pct })}
                          style={
                            active
                              ? { ['--vesper-btn-tint' as string]: accentColor }
                              : undefined
                          }
                          className="vesper-liquid-btn min-h-[34px] rounded-xl px-1.5 text-[11px] font-semibold whitespace-nowrap text-slate-600 dark:text-zinc-200"
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="border-t border-slate-200/70 dark:border-white/10 pt-4 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                        Glass Color Distortion (Saturation)
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                        Controls chromatic boost &amp; cool rim tinting under the water glass. Set 0% Neutral to stop color oversaturation while keeping water refraction intact.
                      </div>
                    </div>
                    <span
                      className="vesper-liquid-pill shrink-0 rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums"
                      style={{ color: accentColor }}
                    >
                      {colorDistortionPct}% · {colorLabel}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <input
                      type="range"
                      aria-label="Glass Color Distortion"
                      data-testid="liquid-glass-color-distortion-slider"
                      min={0}
                      max={100}
                      step={2}
                      value={colorDistortionPct}
                      onChange={(e) =>
                        onUpdateTheme({ liquidGlassColorDistortionPct: Number(e.target.value) })
                      }
                      className="vesper-slider w-full"
                      style={{ color: accentColor }}
                    />
                    <div className="flex items-center justify-between text-[10px] text-slate-400 dark:text-zinc-500">
                      <span>0% Neutral</span>
                      <span>50% Balanced</span>
                      <span>100% Vivid Prism</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {colorPresets.map((p) => {
                      const active = colorDistortionPct === p.pct;
                      return (
                        <button
                          key={p.pct}
                          type="button"
                          data-active={active}
                          onClick={() =>
                            onUpdateTheme({ liquidGlassColorDistortionPct: p.pct })
                          }
                          style={
                            active
                              ? { ['--vesper-btn-tint' as string]: accentColor }
                              : undefined
                          }
                          className="vesper-liquid-btn min-h-[34px] rounded-xl px-1.5 text-[11px] font-semibold whitespace-nowrap text-slate-600 dark:text-zinc-200"
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            );
          })()}
        </div>
      </div>

      {/* Lock Screen Customization (Developer Section) */}
      {(() => {
        const lockCfg = sanitizeLockScreenConfig(librarySettings.lockScreenConfig);
        const lockToggles: Array<{
          key: keyof Omit<LockScreenConfig, 'unlockMode'>;
          label: string;
        }> = [
          { key: 'showClock', label: 'Clock' },
          { key: 'use24HourClock', label: '24-hour time' },
          { key: 'showDate', label: 'Date' },
          { key: 'showBattery', label: 'Battery charge' },
          { key: 'showTrackInfo', label: 'Song title & artist' },
          { key: 'showProgress', label: 'Progress bar' },
          { key: 'showControls', label: 'Playback controls' },
          { key: 'showLyrics', label: 'Active lyric line' },
        ];
        const unlockModes: Array<{ value: LockScreenConfig['unlockMode']; label: string }> = [
          { value: 'slide', label: 'Slide' },
          { value: 'hold', label: 'Hold' },
          { value: 'both', label: 'Both' },
        ];
        const updateLockCfg = (patch: Partial<LockScreenConfig>) => {
          onUpdateLibrarySettings({
            lockScreenConfig: {
              ...lockCfg,
              ...patch,
            },
          });
        };
        return (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 pr-1">
              <IosSectionTitle>
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                  <span>Lock Screen</span>
                </span>
              </IosSectionTitle>
              <button
                type="button"
                onClick={() =>
                  onUpdateLibrarySettings({
                    lockScreenConfig: { ...DEFAULT_LOCK_SCREEN_CONFIG },
                  })
                }
                className="vesper-liquid-pill inline-flex min-h-[30px] items-center gap-1 rounded-full px-3 text-[11px] font-medium text-slate-600 dark:text-zinc-200"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Reset</span>
              </button>
            </div>
            <div className="vesper-glass rounded-[26px] p-5 space-y-3">
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Pure black &amp; white lock screen layout. The battery bar turns green only while charging.
              </p>

              <div className="divide-y divide-slate-200/70 dark:divide-white/[0.07]">
                {lockToggles.map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <span className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                      {item.label}
                    </span>
                    <IosSwitch
                      checked={Boolean(lockCfg[item.key])}
                      label={`Lock screen ${item.label}`}
                      onToggle={() =>
                        updateLockCfg({
                          [item.key]: !lockCfg[item.key],
                        })
                      }
                    />
                  </div>
                ))}
              </div>

              <div className="pt-2 space-y-2 border-t border-slate-200/70 dark:border-white/[0.07]">
                <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  Unlock Style
                </div>
                <div className="vesper-ios-segmented grid grid-cols-3 gap-1 rounded-full p-1">
                  {unlockModes.map((opt) => {
                    const active = lockCfg.unlockMode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => updateLockCfg({ unlockMode: opt.value })}
                        className={`min-h-[36px] rounded-full px-3 text-xs font-semibold transition-all ${
                          active
                            ? 'vesper-ios-segmented-active text-slate-900 dark:text-white'
                            : 'text-slate-600 dark:text-zinc-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <NativeLockAndBackgroundControls accentColor={accentColor} />
            </div>
          </div>
        );
      })()}

      {isPureBypassActive && (
        <div
          role="status"
          className="vesper-glass-inset rounded-[22px] border border-amber-400/35 bg-amber-500/12 p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
            <div className="min-w-0 space-y-0.5">
              <div className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                Pure Bit-Perfect Bypass is Active
              </div>
              <div className="text-[11px] text-amber-800/85 dark:text-amber-200/80">
                EQ, MSEB, Warmth, Preamp, Gain Boost, and DAC oversampling filter coloration are bypassed until Pure Mode is disabled.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onUpdateDsp({ pureMode: false })}
            style={{ ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }}
            className="vesper-liquid-btn-accent min-h-[36px] shrink-0 rounded-full px-4 text-xs font-semibold"
          >
            Disable Pure Mode
          </button>
        </div>
      )}

      {/* 1. Engine Architecture & Pure Mode */}
      <div className="space-y-1.5">
        <IosSectionTitle>
          <span className="inline-flex items-center gap-1.5">
            <Cpu className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
            <span>Engine Architecture &amp; Pure Mode</span>
          </span>
        </IosSectionTitle>
        <div className="vesper-glass rounded-[26px] p-5 divide-y divide-slate-200/70 dark:divide-white/[0.07]">
          <div className="flex items-center justify-between gap-3 pb-3.5">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                Pure Bit-Perfect Bypass
              </div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                {dsp.pureMode && !activeDac.bitPerfectEnabled
                  ? 'All software DSP bypassed (zero EQ/limiter/ReplayGain). Turn on Bit-Perfect Flag below for direct USB OS mixer bypass.'
                  : 'Bypasses all EQ, MSEB, warmth, ReplayGain, limiter, and resampler coloration for raw source PCM output.'}
              </div>
            </div>
            <IosSwitch
              checked={dsp.pureMode}
              label="Pure Bit-Perfect Bypass"
              onToggle={() => onUpdateDsp({ pureMode: !dsp.pureMode })}
            />
          </div>

          <div className="pt-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                  Equalizer Engine Path
                </div>
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  Choose Verspor 64-bit Studio DSP or delegate EQ &amp; Virtualizer to Android System AudioEffects.
                </div>
              </div>
              {(dsp.equalizerEngine ?? 'studio') === 'system' && (
                <button
                  type="button"
                  onClick={handleOpenSystemAudioEffects}
                  className="vesper-liquid-pill inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-slate-800 dark:text-zinc-100"
                >
                  <ExternalLink className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                  <span>{sysEffectsInfo?.panelTitle || 'Open System EQ'}</span>
                </button>
              )}
            </div>
            <div className="vesper-ios-segmented grid grid-cols-2 gap-1 rounded-full p-1">
              {(
                [
                  { id: 'studio', label: 'Studio 64-bit DSP' },
                  { id: 'system', label: 'Android System Effects' },
                ] as const
              ).map((opt) => {
                const active = (dsp.equalizerEngine ?? 'studio') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setSystemEffectsNotice(null);
                      onUpdateDsp(
                        opt.id === 'system'
                          ? { pureMode: false, equalizerEngine: 'system' }
                          : { equalizerEngine: 'studio' }
                      );
                    }}
                    className={`min-h-[38px] rounded-full px-3 text-xs font-semibold transition-all ${
                      active
                        ? 'vesper-ios-segmented-active text-slate-900 dark:text-white'
                        : 'text-slate-600 dark:text-zinc-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {systemEffectsNotice && (
              <div className="vesper-glass-inset rounded-xl px-3 py-2 text-[11px] text-slate-600 dark:text-zinc-300">
                {systemEffectsNotice}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. MageSound 8-Ball (MSEB) Pro Tuner */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 pr-1">
          <IosSectionTitle>
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
              <span>MageSound 8-Ball (MSEB) Pro Tuner</span>
            </span>
          </IosSectionTitle>
          <button
            type="button"
            onClick={onOpenEqualizer}
            className="vesper-liquid-pill shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-semibold"
            style={{ color: accentColor }}
          >
            Full EQ &amp; PEQ
          </button>
        </div>
        <div className="vesper-glass rounded-[26px] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                Enable MSEB Mastering Stage
              </div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                {isPureBypassActive
                  ? 'Currently bypassed by Pure Mode (moving any slider enables Studio DSP).'
                  : 'HiBy-grade psychoacoustic tonal temperature, sibilance & soundstage shaping.'}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={resetMseb}
                aria-label="Reset MSEB sliders"
                className="vesper-liquid-pill inline-flex min-h-[34px] items-center gap-1 rounded-full px-3 text-xs font-medium text-slate-600 dark:text-zinc-200"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>{msebResetNotice ? 'Reset Done' : 'Reset'}</span>
              </button>
              <IosSwitch
                checked={mseb.enabled && !dsp.pureMode}
                label="Enable MSEB Mastering Stage"
                onToggle={() =>
                  onUpdateDsp({
                    pureMode: mseb.enabled ? dsp.pureMode : false,
                    ...(!mseb.enabled && (dsp.equalizerEngine ?? 'studio') === 'system' && !dsp.eqEnabled
                      ? { equalizerEngine: 'studio' as const }
                      : {}),
                    mseb: { ...mseb, enabled: !mseb.enabled },
                  })
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3.5 pt-1">
            {MSEB_SLIDERS.map((s) => {
              const val = mseb[s.key];
              const displayVal = s.unit ? `${val}${s.unit}` : val > 0 ? `+${val}` : `${val}`;
              return (
                <div key={s.key} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-800 dark:text-zinc-200 truncate">
                      {s.label}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums font-semibold" style={{ color: accentColor }}>
                      {displayVal}
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label={s.label}
                    min={s.min}
                    max={s.max}
                    step={s.key === 'soundstage' ? 5 : 1}
                    value={val}
                    onChange={(e) => updateMsebField(s.key, Number(e.target.value))}
                    className="vesper-slider w-full"
                    style={{ color: accentColor }}
                  />
                  <div className="flex items-center justify-between text-[10px] text-slate-400 dark:text-zinc-500">
                    <span>{s.low}</span>
                    <span>{s.high}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 3. DSP Pipeline & Resampling */}
      <div className="space-y-1.5">
        <IosSectionTitle>
          <span className="inline-flex items-center gap-1.5">
            <Sliders className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
            <span>DSP Pipeline &amp; 64-bit Resampling</span>
          </span>
        </IosSectionTitle>
        <div className="vesper-glass rounded-[26px] p-5 space-y-5">
          {/* Resampler Quality */}
          <div className="space-y-2">
            <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
              Native Kotlin PCM Resampler Kernel
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {RESAMPLER_OPTIONS.map((opt) => {
                const active = dsp.resamplerQuality === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-active={active}
                    onClick={() => onUpdateDsp({ resamplerQuality: opt.id })}
                    style={
                      active
                        ? { ['--vesper-btn-tint' as string]: accentColor, borderColor: accentColor }
                        : undefined
                    }
                    className={`rounded-2xl p-3 text-left transition-all ${
                      active
                        ? 'vesper-liquid-btn'
                        : 'vesper-glass-inset hover:brightness-110'
                    }`}
                  >
                    <div
                      className="text-xs font-semibold"
                      style={active ? { color: accentColor } : undefined}
                    >
                      {opt.label}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                      {opt.detail}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Analog Warmth & ReplayGain */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200/70 dark:border-white/[0.07]">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                Analog Harmonic Stage
              </div>
              <div className="vesper-ios-segmented grid grid-cols-3 gap-1 rounded-full p-1">
                {WARMTH_OPTIONS.map((opt) => {
                  const active = (dsp.analogWarmthMode ?? 'off') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateDsp({ pureMode: false, analogWarmthMode: opt.id })}
                      className={`min-h-[36px] rounded-full px-2 text-[11px] font-semibold transition-all ${
                        active
                          ? 'vesper-ios-segmented-active text-slate-900 dark:text-white'
                          : 'text-slate-600 dark:text-zinc-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                ReplayGain Target
              </div>
              <div className="vesper-ios-segmented grid grid-cols-3 gap-1 rounded-full p-1">
                {REPLAY_GAIN_OPTIONS.map((opt) => {
                  const active = dsp.replayGainMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        onUpdateDsp(
                          opt.id === 'off'
                            ? { replayGainMode: 'off' }
                            : { pureMode: false, replayGainMode: opt.id }
                        )
                      }
                      className={`min-h-[36px] rounded-full px-2 text-[11px] font-semibold transition-all ${
                        active
                          ? 'vesper-ios-segmented-active text-slate-900 dark:text-white'
                          : 'text-slate-600 dark:text-zinc-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Sliders: Preamp, Crossfeed, Virtualizer, Balance */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3.5 pt-2 border-t border-slate-200/70 dark:border-white/[0.06]">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-800 dark:text-zinc-200">Manual Preamp</span>
                <span className="font-mono text-[11px] tabular-nums" style={{ color: accentColor }}>
                  {dsp.preampDb > 0 ? `+${dsp.preampDb.toFixed(1)}` : dsp.preampDb.toFixed(1)} dB
                </span>
              </div>
              <input
                type="range"
                aria-label="Manual Preamp"
                min={-12}
                max={6}
                step={0.5}
                value={dsp.preampDb}
                onChange={(e) => onUpdateDsp({ pureMode: false, preampDb: Number(e.target.value) })}
                className="vesper-slider w-full"
                style={{ color: accentColor }}
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-800 dark:text-zinc-200">Headphone Crossfeed</span>
                <span className="font-mono text-[11px] tabular-nums" style={{ color: accentColor }}>
                  {dsp.crossfeedPct}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Headphone Crossfeed"
                min={0}
                max={100}
                step={5}
                value={dsp.crossfeedPct}
                onChange={(e) => onUpdateDsp({ pureMode: false, crossfeedPct: Number(e.target.value) })}
                className="vesper-slider w-full"
                style={{ color: accentColor }}
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-800 dark:text-zinc-200">Stereo Spatial Width</span>
                <span className="font-mono text-[11px] tabular-nums" style={{ color: accentColor }}>
                  {dsp.virtualizerPct}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Stereo Spatial Width"
                min={0}
                max={100}
                step={5}
                value={dsp.virtualizerPct}
                onChange={(e) => onUpdateDsp({ pureMode: false, virtualizerPct: Number(e.target.value) })}
                className="vesper-slider w-full"
                style={{ color: accentColor }}
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-800 dark:text-zinc-200">L / R Channel Balance</span>
                <span className="font-mono text-[11px] tabular-nums" style={{ color: accentColor }}>
                  {dsp.balance === 0 ? 'Center' : dsp.balance < 0 ? `L ${Math.round(Math.abs(dsp.balance) * 100)}%` : `R ${Math.round(dsp.balance * 100)}%`}
                </span>
              </div>
              <input
                type="range"
                aria-label="L R Channel Balance"
                min={-1}
                max={1}
                step={0.05}
                value={dsp.balance}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  onUpdateDsp(
                    Math.abs(val) > 0.02
                      ? { pureMode: false, balance: val }
                      : { balance: 0 }
                  );
                }}
                className="vesper-slider w-full"
                style={{ color: accentColor }}
              />
            </div>
          </div>

          {/* Toggles: Limiter, Auto-Preamp, Mono, Channel Swap */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200/70 dark:border-white/[0.06]">
            {[
              {
                label: 'True-Peak Limiter',
                hint: isPureBypassActive
                  ? 'Bypassed in Pure Mode'
                  : 'Prevents digital inter-sample clipping',
                checked: dsp.limiterEnabled,
                onToggle: () => onUpdateDsp({ limiterEnabled: !dsp.limiterEnabled }),
              },
              {
                label: 'Auto-Preamp Headroom',
                hint: dsp.autoPreamp
                  ? `Active auto trim: ${autoHeadroomDb.toFixed(1)} dB`
                  : 'Offsets EQ positive peaks automatically',
                checked: dsp.autoPreamp,
                onToggle: () =>
                  onUpdateDsp(
                    !dsp.autoPreamp
                      ? { pureMode: false, autoPreamp: true }
                      : { autoPreamp: false }
                  ),
              },
              {
                label: 'Stereo -> Mono Fold',
                hint: 'Sums L+R channels for single-ear monitoring',
                checked: dsp.monoMode,
                onToggle: () =>
                  onUpdateDsp(
                    !dsp.monoMode
                      ? { pureMode: false, monoMode: true }
                      : { monoMode: false }
                  ),
              },
              {
                label: 'Swap L / R Channels',
                hint: 'Invert stereo phase orientation',
                checked: dsp.channelSwap,
                onToggle: () =>
                  onUpdateDsp(
                    !dsp.channelSwap
                      ? { pureMode: false, channelSwap: true }
                      : { channelSwap: false }
                  ),
              },
              {
                label: 'Night Listening Compressor',
                hint: 'Tames loud peaks & lifts soft vocals (off in Pure Mode)',
                checked: Boolean(dsp.nightListeningEnabled),
                onToggle: () =>
                  onUpdateDsp(
                    !dsp.nightListeningEnabled
                      ? { pureMode: false, nightListeningEnabled: true }
                      : { nightListeningEnabled: false }
                  ),
              },
              {
                label: '16-bit TPDF Audiophile Dither',
                hint: 'Masks quantization noise on 16-bit DACs (off in Pure Mode)',
                checked: dsp.pcmDitherMode === 'tpdf',
                onToggle: () =>
                  onUpdateDsp(
                    dsp.pcmDitherMode !== 'tpdf'
                      ? { pureMode: false, pcmDitherMode: 'tpdf' }
                      : { pcmDitherMode: 'off' }
                  ),
              },
              {
                label: 'Clickless Play/Pause Fade',
                hint: 'Smooth 85ms DSP ramp on pause & resume (Web DSP)',
                checked: dsp.smoothPlayPauseFade !== false,
                onToggle: () =>
                  onUpdateDsp({ smoothPlayPauseFade: dsp.smoothPlayPauseFade === false }),
              },
            ].map((item) => (
              <div
                key={item.label}
                className="vesper-glass-inset flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                    {item.label}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                    {item.hint}
                  </div>
                </div>
                <IosSwitch checked={item.checked} label={item.label} onToggle={item.onToggle} />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 4. USB DAC & Hardware Output Engineering */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between pr-1">
          <IosSectionTitle>
            <span className="inline-flex items-center gap-1.5">
              <Usb className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
              <span>USB DAC &amp; Hardware Output ({activeDac.name})</span>
            </span>
          </IosSectionTitle>
          <button
            type="button"
            onClick={onOpenDac}
            className="vesper-liquid-pill rounded-full px-3 py-1 text-[11px] font-semibold"
            style={{ color: accentColor }}
          >
            Open DAC Studio
          </button>
        </div>
        <div className="vesper-glass rounded-[26px] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono text-slate-500 dark:text-zinc-400">
              {usbDacConnected ? 'USB-C OTG Active' : activeDac.connectionType} · {activeDac.chipset}
            </span>
            <span className="font-mono font-semibold" style={{ color: accentColor }}>
              Step {activeDac.volumeStep}/100 ({activeDac.currentDb} dB) · Stage {effectiveGainStageDb > 0 ? `+${effectiveGainStageDb.toFixed(1)}dB` : '0dB'}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
              Hardware Driver Route
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {DRIVER_PATHS.map((path) => {
                const active = activeDac.driverPath === path;
                return (
                  <button
                    key={path}
                    type="button"
                    data-active={active}
                    onClick={() => onUpdateDac(activeDac.id, { driverPath: path })}
                    style={
                      active
                        ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                        : undefined
                    }
                    className={`min-h-[38px] rounded-2xl px-3.5 text-left text-xs font-semibold ${
                      active
                        ? 'vesper-liquid-btn-accent'
                        : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
                    }`}
                  >
                    {path}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                USB Isochronous Buffer
              </div>
              <div className="vesper-ios-segmented grid grid-cols-4 gap-1 rounded-full p-1">
                {BUFFER_SIZES.map((ms) => {
                  const active = activeDac.usbBufferMs === ms;
                  return (
                    <button
                      key={ms}
                      type="button"
                      onClick={() => onUpdateDac(activeDac.id, { usbBufferMs: ms })}
                      className={`min-h-[34px] rounded-full font-mono text-xs font-semibold transition-all ${
                        active
                          ? 'vesper-ios-segmented-active text-slate-900 dark:text-white'
                          : 'text-slate-600 dark:text-zinc-300'
                      }`}
                    >
                      {ms}ms
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                DSD Transport Mode
              </div>
              <div className="vesper-ios-segmented grid grid-cols-3 gap-1 rounded-full p-1">
                {DSD_MODES.map((m) => {
                  const active = activeDac.dsdMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onUpdateDac(activeDac.id, { dsdMode: m.id })}
                      className={`min-h-[34px] rounded-full text-[11px] font-semibold transition-all ${
                        active
                          ? 'vesper-ios-segmented-active text-slate-900 dark:text-white'
                          : 'text-slate-600 dark:text-zinc-300'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                DAC Oversampling Filter
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {DIGITAL_FILTERS.map((f) => {
                  const active = activeDac.digitalFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      data-active={active}
                      onClick={() => onUpdateDac(activeDac.id, { digitalFilter: f.id })}
                      style={
                        active
                          ? { ['--vesper-btn-tint' as string]: accentColor }
                          : undefined
                      }
                      className="vesper-liquid-btn min-h-[34px] rounded-xl px-2 text-[11px] font-semibold text-slate-600 dark:text-zinc-200"
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  Amp Gain Stage
                </div>
                <div className="vesper-ios-segmented grid grid-cols-2 gap-1 rounded-full p-1">
                  {(['low', 'high'] as DacGainMode[]).map((g) => {
                    const active = activeDac.gainMode === g;
                    return (
                      <button
                        key={g}
                        type="button"
                        onClick={() => onUpdateDac(activeDac.id, { gainMode: g })}
                        className={`min-h-[34px] rounded-full text-xs font-semibold uppercase transition-all ${
                          active
                            ? 'vesper-ios-segmented-active text-slate-900 dark:text-white'
                            : 'text-slate-600 dark:text-zinc-300'
                        }`}
                      >
                        {g} Gain
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800 dark:text-zinc-200">Max Boost Headroom</span>
                  <span className="font-mono text-[11px] tabular-nums" style={{ color: accentColor }}>
                    +{activeDac.maxVolumeBoostDb} dB
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Max Boost Headroom"
                  min={0}
                  max={6}
                  step={1}
                  value={activeDac.maxVolumeBoostDb}
                  onChange={(e) => {
                    const nextVal = Number(e.target.value);
                    onUpdateDac(activeDac.id, { maxVolumeBoostDb: nextVal });
                    if (nextVal > 0 && isPureBypassActive) {
                      onUpdateDsp({ pureMode: false });
                    }
                  }}
                  className="vesper-slider w-full"
                  style={{ color: accentColor }}
                />
                {isPureBypassActive && (
                  <div className="text-[10px] text-amber-500">
                    Digital filter &amp; gain boost require Pure Mode off to shape audio.
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-200/70 dark:border-white/[0.07]">
            {[
              {
                label: 'USB Exclusive',
                checked: activeDac.usbExclusiveMode,
                onToggle: () =>
                  onUpdateDac(activeDac.id, { usbExclusiveMode: !activeDac.usbExclusiveMode }),
              },
              {
                label: 'Bit-Perfect Flag',
                checked: activeDac.bitPerfectEnabled,
                onToggle: () =>
                  onUpdateDac(activeDac.id, { bitPerfectEnabled: !activeDac.bitPerfectEnabled }),
              },
              {
                label: 'Auto Sample Rate',
                checked: activeDac.sampleRateAutoSwitch,
                onToggle: () =>
                  onUpdateDac(activeDac.id, {
                    sampleRateAutoSwitch: !activeDac.sampleRateAutoSwitch,
                  }),
              },
            ].map((item) => (
              <div
                key={item.label}
                className="vesper-glass-inset flex items-center justify-between gap-2 rounded-2xl px-3 py-2.5"
              >
                <span className="text-xs font-semibold text-slate-800 dark:text-zinc-200">
                  {item.label}
                </span>
                <IosSwitch checked={item.checked} label={item.label} onToggle={item.onToggle} />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 5. Audio Lab, Calibration & Telemetry Diagnostics */}
      <div className="space-y-1.5">
        <IosSectionTitle>
          <span className="inline-flex items-center gap-1.5">
            <FlaskConical className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
            <span>Audio Lab, Calibration &amp; Diagnostics</span>
          </span>
        </IosSectionTitle>

        <SignalChainMeter
          track={currentTrack}
          activeDac={activeDac}
          dsp={dsp}
          isPlaying={isPlaying}
          accentColor={accentColor}
          nativeActive={Boolean(nativeSnap?.nativeActive)}
          bitPerfectMixerActive={Boolean(nativeUsb?.bitPerfectMixerActive)}
          activeOutputRateHz={nativeUsb?.activeOutputRateHz ?? engineDiag.contextSampleRateHz ?? undefined}
          activeOutputBitDepth={nativeUsb?.activeOutputBitDepth}
          mixerModeLabel={nativeUsb?.mixerModeLabel}
          compact
        />

        <LiveBeatTelemetryPanel
          isPlaying={isPlaying}
          pureMode={dsp.pureMode}
          sensitivityPct={theme.meshSensitivityPct ?? 55}
          accentColor={accentColor}
        />

        <div className="vesper-glass rounded-[26px] p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onOpenAbxTest}
              style={{ ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }}
              className="vesper-liquid-btn-accent inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-4 text-xs font-semibold"
            >
              <Gauge className="h-4 w-4" aria-hidden="true" />
              <span>Launch ABX Lossless Blind Test</span>
            </button>
            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => onOpenDrScanner(tracks, 'Full Library DR & True-Peak')}
              className="vesper-liquid-btn inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-4 text-xs font-semibold text-slate-800 dark:text-zinc-100 disabled:opacity-45"
            >
              <Activity className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
              <span>DR &amp; True-Peak Scanner ({tracks.length})</span>
            </button>
            {onOpenEarBalanceTest && (
              <button
                type="button"
                onClick={onOpenEarBalanceTest}
                className="vesper-liquid-btn sm:col-span-2 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-4 text-xs font-semibold text-slate-800 dark:text-zinc-100"
              >
                <Headphones className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                <span>20s Ear Balance &amp; Treble Hearing Test</span>
              </button>
            )}
          </div>
          {tracks.length === 0 && (
            <div className="text-[11px] text-slate-500 dark:text-zinc-400">
              Scan or import audio tracks into your Library first to enable batch DR &amp; True-Peak analysis.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200/70 dark:border-white/[0.07]">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                Other App Audio Focus Policy
              </div>
              <div className="vesper-ios-segmented grid grid-cols-3 gap-1 rounded-full p-1">
                {AUDIO_FOCUS_OPTIONS.map((opt) => {
                  const active = focusMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        onUpdateLibrarySettings({
                          otherAppAudioMode: opt.id,
                          ignoreAudioFocus: opt.id === 'ignore',
                        })
                      }
                      className={`min-h-[34px] rounded-full px-2 text-[11px] font-semibold transition-all ${
                        active
                          ? 'vesper-ios-segmented-active text-slate-900 dark:text-white'
                          : 'text-slate-600 dark:text-zinc-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700 dark:text-zinc-300">
                  Live Mesh Sync Timing Offset
                </span>
                <span className="font-mono text-[11px] tabular-nums" style={{ color: accentColor }}>
                  {meshSyncOffsetMs > 0 ? `+${meshSyncOffsetMs}` : meshSyncOffsetMs} ms
                </span>
              </div>
              <input
                type="range"
                aria-label="Live Mesh Sync Timing Offset"
                min={-150}
                max={350}
                step={10}
                value={meshSyncOffsetMs}
                onChange={(e) => onUpdateTheme({ meshSyncOffsetMs: Number(e.target.value) })}
                className="vesper-slider w-full"
                style={{ color: accentColor }}
              />
              <div className="flex items-center justify-between text-[10px] text-slate-400 dark:text-zinc-500">
                <span>Earlier (-150 ms)</span>
                <span>Bluetooth/DAC Delay (+350 ms)</span>
              </div>
            </div>
          </div>

          {/* Diagnostic Logs */}
          <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.07] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setLogsExpanded((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-zinc-200"
              >
                {logsExpanded ? (
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                )}
                <span>Live Audio Engine Logs ({diagnosticLogs.length})</span>
              </button>
              <button
                type="button"
                onClick={onExportDiagnostics}
                className="vesper-liquid-pill inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3 text-xs font-medium text-slate-700 dark:text-zinc-200"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Export Log</span>
              </button>
            </div>

            {diagnosticsStatusMessage && (
              <div
                role="status"
                className="vesper-glass-inset rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] font-medium text-emerald-800 dark:text-emerald-300"
              >
                {diagnosticsStatusMessage}
              </div>
            )}

            {logsExpanded && (
              <div className="vesper-glass-inset max-h-60 overflow-y-auto rounded-2xl p-3 space-y-1 font-mono text-[11px] text-slate-600 dark:text-zinc-400">
                {diagnosticLogs.length === 0 ? (
                  <div className="text-slate-500 dark:text-zinc-500">
                    No audio engine diagnostic events recorded yet.
                  </div>
                ) : (
                  diagnosticLogs.slice(-30).reverse().map((log, i) => (
                    <div key={`${log.timestamp}-${i}`} className="leading-snug break-all">
                      <span style={{ color: accentColor }}>[{log.category}]</span> {log.message}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function NativeLockAndBackgroundControls({ accentColor }: { accentColor: string }) {
  const [lockStatus, setLockStatus] = useState<PocketGuardLockStatus | null>(null);
  const [batteryIgnored, setBatteryIgnored] = useState<boolean | null>(null);

  useEffect(() => {
    const refresh = () => {
      setLockStatus(getNativePocketGuardLockStatus());
      setBatteryIgnored(isNativeBatteryOptimizationIgnored());
    };
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  if (!lockStatus && batteryIgnored === null) {
    return null;
  }

  const fpLabel = lockStatus?.mode === 'fingerprint'
    ? 'Active — tapping Lock turns screen off with Fingerprint & black guard. Keep battery Unrestricted to stop OS disconnects.'
    : lockStatus?.accessibilityReconnecting
      ? 'Already enabled — waiting for Android to reconnect (keep battery Unrestricted to prevent disconnects)'
      : 'One-time setup so tapping Lock turns screen off + shows black guard with Fingerprint working';

  return (
    <div className="pt-2 space-y-2.5 border-t border-slate-200/70 dark:border-white/[0.07]">
      {batteryIgnored !== null && (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-900 dark:text-zinc-100">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
              <span>Background Playback Protection</span>
            </div>
            <div className="text-xs text-slate-500 dark:text-zinc-400">
              {batteryIgnored
                ? 'Unrestricted battery active — music keeps playing behind heavy apps'
                : 'Battery optimization may pause or kill music when leaving the app'}
            </div>
          </div>
          {!batteryIgnored && (
            <button
              type="button"
              onClick={() => {
                requestNativeIgnoreBatteryOptimizations();
                window.setTimeout(() => {
                  setBatteryIgnored(isNativeBatteryOptimizationIgnored());
                }, 600);
              }}
              className="vesper-liquid-pill shrink-0 min-h-[34px] rounded-full px-3 text-xs font-semibold text-slate-800 dark:text-zinc-100"
            >
              Allow
            </button>
          )}
        </div>
      )}

      {lockStatus?.supportsFingerprintLock && (
        <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200/60 dark:border-white/[0.06]">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-900 dark:text-zinc-100">
              <Fingerprint className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
              <span>Hardware Screen Sleep</span>
            </div>
            <div className="text-xs text-slate-500 dark:text-zinc-400">
              {fpLabel}
            </div>
          </div>
          {lockStatus.mode !== 'fingerprint' && !lockStatus.accessibilityReconnecting && (
            <button
              type="button"
              onClick={() => openNativeFingerprintLockSettings()}
              className="vesper-liquid-pill shrink-0 min-h-[34px] rounded-full px-3 text-xs font-semibold text-slate-800 dark:text-zinc-100"
            >
              Setup
            </button>
          )}
        </div>
      )}
    </div>
  );
}

