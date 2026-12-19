import { useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Headphones, Volume2 } from 'lucide-react';
import { getSystemAudioEffectsInfo, openSystemAudioEffectsPanel } from '../../core/androidBridge';
import {
  LYRICS_ANIMATION_OPTIONS,
  resolveLyricsAnimationStyle,
  resolveOtherAppAudioMode,
} from '../../core/libraryEngine';
import type {
  AmbientSoundClarity,
  AmbientSoundMode,
  CoverArtStyle,
  DacDeviceProfile,
  DspSettings,
  HeadphoneAutoPlayMode,
  LibrarySettings,
  LyricsPreviewLength,
  OtherAppAudioMode,
  RepeatMode,
  ReplayGainMode,
} from '../../core/types';

interface PlaybackSettingsPageProps {
  settings: LibrarySettings;
  dsp: DspSettings;
  activeDac: DacDeviceProfile;
  usbDacConnected?: boolean;
  repeatMode: RepeatMode;
  accentColor: string;
  onUpdateSettings: (patch: Partial<LibrarySettings>) => void;
  onUpdateDsp: (patch: Partial<DspSettings>) => void;
  onUpdateDac: (id: string, patch: Partial<DacDeviceProfile>) => void;
  onSelectRepeatMode: (mode: RepeatMode) => void;
  onOpenEqualizer: () => void;
  onOpenDac: () => void;
  onOpenEarBalanceTest?: () => void;
  onOpenStats: () => void;
  onBack: () => void;
}

type PlaybackSectionFilter = 'all' | 'sound' | 'queue' | 'lyrics' | 'controls';

const PLAYBACK_TABS: { id: PlaybackSectionFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'sound', label: 'Sound & EQ' },
  { id: 'queue', label: 'Queue & Mix' },
  { id: 'lyrics', label: 'Cover & Lyrics' },
  { id: 'controls', label: 'Controls & Scrobble' },
];

function GreenSwitch({
  checked,
  label,
  onToggle,
}: {
  checked: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onToggle}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 ${
        checked ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-zinc-700'
      }`}
    >
      <span
        className={`inline-block h-6 w-6 rounded-full bg-white shadow transition-transform duration-200 ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

export function PlaybackSettingsPage({
  settings,
  dsp,
  activeDac,
  usbDacConnected = false,
  repeatMode,
  accentColor,
  onUpdateSettings,
  onUpdateDsp,
  onUpdateDac,
  onSelectRepeatMode,
  onOpenEqualizer,
  onOpenDac,
  onOpenEarBalanceTest,
  onOpenStats,
  onBack,
}: PlaybackSettingsPageProps) {
  const [sectionTab, setSectionTab] = useState<PlaybackSectionFilter>('all');
  const [effectsNotice, setEffectsNotice] = useState<string | null>(null);
  const systemEffectsInfo = useMemo(() => getSystemAudioEffectsInfo(), []);
  const isMaterial = settings.theme.appStyle === 'material';

  const isGaplessActive = settings.gaplessPlayback && !settings.autoMixEnabled && dsp.crossfadeSec === 0;
  const isHiResBitPerfectActive = dsp.pureMode && activeDac.bitPerfectEnabled;
  const isPhoneEqOnly = !dsp.pureMode && (dsp.equalizerEngine ?? 'studio') === 'system' && !dsp.eqEnabled;
  const isSpatialActive =
    settings.spatialAudio && !dsp.pureMode && (dsp.virtualizerPct > 0 || dsp.crossfeedPct > 0);

  const showSound = sectionTab === 'all' || sectionTab === 'sound';
  const showQueue = sectionTab === 'all' || sectionTab === 'queue';
  const showLyrics = sectionTab === 'all' || sectionTab === 'lyrics';
  const showControls = sectionTab === 'all' || sectionTab === 'controls';

  return (
    <section className="mx-auto max-w-3xl space-y-5 min-w-0">
      <div className="space-y-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[44px] items-center gap-1 rounded-full pr-3 text-sm font-medium hover:opacity-80"
          style={{ color: accentColor }}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Settings</span>
        </button>
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
          Playback &amp; Audio
        </h1>
      </div>

      {/* Category Filter Bar */}
      <div
        role="tablist"
        aria-label="Playback categories"
        className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1"
      >
        {PLAYBACK_TABS.map((tab) => {
          const active = sectionTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSectionTab(tab.id)}
              style={
                active
                  ? {
                      backgroundColor: isMaterial ? 'var(--mat-container)' : accentColor,
                      color: isMaterial ? 'var(--mat-on-container)' : '#ffffff',
                    }
                  : undefined
              }
              className={`min-h-[40px] shrink-0 whitespace-nowrap rounded-full px-4 text-xs font-semibold transition-colors ${
                active
                  ? 'shadow-sm'
                  : 'vesper-glass text-slate-600 dark:text-zinc-300 hover:bg-white/80 dark:hover:bg-white/[0.08]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 1. SOUND & EQ */}
      {showSound && (
        <div className="space-y-5">
          {/* Quick Sound Links (Connected USB DAC + Equalizer) */}
          <div className="space-y-2.5">
            <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
              Output &amp; Equalizer
            </div>
            <div className="vesper-glass overflow-hidden rounded-3xl divide-y divide-slate-200/70 dark:divide-white/[0.06]">
              {usbDacConnected && (
                <button
                  type="button"
                  onClick={onOpenDac}
                  className="flex w-full min-h-[60px] items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-white/[0.03]"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                      USB DAC &amp; Hardware Output
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                      {activeDac.name} · Step {activeDac.volumeStep}/100 ({activeDac.currentDb} dB)
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
                </button>
              )}

              <button
                type="button"
                onClick={onOpenEqualizer}
                className="flex w-full min-h-[60px] items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-white/[0.03]"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Equalizer, MSEB &amp; Parametric EQ
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    10-band GEQ, 12-band parametric filters, preamp and MSEB tonal tuner
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Bit-Perfect, Phone EQ & Spatial Audio */}
          <div className="space-y-2.5">
            <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
              Audio Engine &amp; Phone Effects
            </div>
            <div className="vesper-glass rounded-3xl p-5 space-y-4 divide-y divide-slate-200/70 dark:divide-white/[0.06]">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Hi-res &amp; bit-perfect audio
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Bypass DSP and mixer resampling to preserve original FLAC/DSD precision
                  </div>
                </div>
                <GreenSwitch
                  checked={isHiResBitPerfectActive}
                  label="Hi-res and bit-perfect audio"
                  onToggle={() => {
                    const nextPure = !isHiResBitPerfectActive;
                    if (nextPure) {
                      onUpdateDac(activeDac.id, { bitPerfectEnabled: true });
                      onUpdateSettings({ spatialAudio: false });
                      onUpdateDsp({ pureMode: true, crossfeedPct: 0, virtualizerPct: 0 });
                    } else {
                      onUpdateDsp({ pureMode: false });
                    }
                  }}
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Use Phone EQ Only (Turn Off App EQ)
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Disable Verspor&apos;s in-app EQ and let your phone&apos;s Dolby / SoundAlive handle tuning
                  </div>
                </div>
                <GreenSwitch
                  checked={isPhoneEqOnly}
                  label="Use Phone EQ Only"
                  onToggle={() => {
                    if (isPhoneEqOnly) {
                      onUpdateDsp({
                        pureMode: false,
                        equalizerEngine: 'studio',
                        eqEnabled: true,
                      });
                    } else {
                      onUpdateDsp({
                        pureMode: false,
                        equalizerEngine: 'system',
                        eqEnabled: false,
                        bassBoostDb: 0,
                        loudnessEnabled: false,
                        analogWarmthMode: 'off',
                        virtualizerPct: 0,
                        crossfeedPct: 0,
                        mseb: { ...dsp.mseb, enabled: false },
                      });
                    }
                  }}
                />
              </div>

              {(systemEffectsInfo === null || systemEffectsInfo.supported) && (
                <div className="pt-4 space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      const opened = openSystemAudioEffectsPanel();
                      if (!opened) {
                        setEffectsNotice(
                          systemEffectsInfo === null
                            ? 'Phone sound effects launch automatically inside the Android APK for whatever engine your device supports.'
                            : 'This phone does not expose an external audio effects panel. Use Verspor Equalizer above.'
                        );
                      } else {
                        setEffectsNotice(null);
                      }
                    }}
                    className="flex w-full min-h-[44px] items-center justify-between gap-3 text-left hover:opacity-85"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                        {systemEffectsInfo?.panelTitle ?? 'Phone Sound Effects & OEM Equalizer'}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400">
                        {systemEffectsInfo
                          ? systemEffectsInfo.isNativeEffectPanel
                            ? `Open your phone’s built-in ${systemEffectsInfo.panelTitle} panel`
                            : `Open ${systemEffectsInfo.panelTitle} for device audio adjustments`
                          : 'Detects Dolby Atmos, DeepField, SoundAlive, Xiaomi Sound, or MusicFX in APK'}
                      </div>
                    </div>
                    <span
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 dark:bg-white/[0.08]"
                      style={{ color: accentColor }}
                    >
                      <Volume2 className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </button>
                  {effectsNotice && (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-slate-700 dark:text-amber-200">
                      {effectsNotice}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between gap-3 pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Spatial audio</div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Widen stereo stage with Mid-Side virtualizer and binaural crossfeed
                  </div>
                </div>
                <GreenSwitch
                  checked={isSpatialActive}
                  label="Spatial audio"
                  onToggle={() => {
                    const next = !isSpatialActive;
                    onUpdateSettings({ spatialAudio: next });
                    onUpdateDsp({
                      pureMode: next ? false : dsp.pureMode,
                      virtualizerPct: next ? 45 : 0,
                      crossfeedPct: next ? 30 : 0,
                    });
                  }}
                />
              </div>

              <div className="pt-4 space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-slate-900 dark:text-zinc-100">Speed &amp; pitch</span>
                  <span className="font-mono text-xs tabular-nums" style={{ color: accentColor }}>
                    {dsp.playbackSpeed.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Playback speed"
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={dsp.playbackSpeed}
                  onChange={(e) => {
                    const nextSpeed = Number(e.target.value);
                    onUpdateDsp({
                      playbackSpeed: nextSpeed,
                      pureMode: nextSpeed === 1 ? dsp.pureMode : false,
                    });
                  }}
                  className="vesper-slider w-full"
                />
              </div>
            </div>
          </div>

          {/* Volume & Loudness Safety */}
          <div className="space-y-2.5">
            <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
              Loudness Normalization &amp; Safety
            </div>
            <div className="vesper-glass rounded-3xl p-5 space-y-4 divide-y divide-slate-200/70 dark:divide-white/[0.06]">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                      Volume normalization
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      Even out loudness between tracks using ReplayGain or R128 tags
                    </div>
                  </div>
                  <GreenSwitch
                    checked={dsp.replayGainMode !== 'off'}
                    label="Volume normalization"
                    onToggle={() =>
                      onUpdateDsp({ replayGainMode: dsp.replayGainMode === 'off' ? 'track' : 'off' })
                    }
                  />
                </div>

                {dsp.replayGainMode !== 'off' && (
                  <>
                    <div className="space-y-1.5">
                      <div className="text-xs font-medium text-slate-600 dark:text-zinc-300">Gain mode</div>
                      <div className="grid grid-cols-2 gap-2">
                        {(['track', 'album'] as ReplayGainMode[]).map((gm) => {
                          const active = dsp.replayGainMode === gm;
                          return (
                            <button
                              key={gm}
                              type="button"
                              onClick={() => onUpdateDsp({ replayGainMode: gm })}
                              className={`min-h-[42px] rounded-full text-xs font-semibold capitalize transition-colors ${
                                active
                                  ? 'bg-slate-900/10 dark:bg-white/[0.14] text-slate-900 dark:text-white'
                                  : 'text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
                              }`}
                            >
                              {gm}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800 dark:text-zinc-200 tabular-nums">
                          Pre-amp: {dsp.preampDb >= 0 ? `+${dsp.preampDb}` : dsp.preampDb} dB
                        </span>
                        <span className="text-slate-500 dark:text-zinc-400">Target -18 LUFS</span>
                      </div>
                      <input
                        type="range"
                        aria-label="ReplayGain Pre-amp"
                        min={-12}
                        max={6}
                        step={0.5}
                        value={dsp.preampDb}
                        onChange={(e) => onUpdateDsp({ preampDb: Number(e.target.value), autoPreamp: false })}
                        className="vesper-slider w-full"
                      />
                    </div>
                  </>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Turn quiet songs up
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Raise softer masters toward target loudness with limiter protection
                  </div>
                </div>
                <GreenSwitch
                  checked={settings.turnQuietSongsUp}
                  label="Turn quiet songs up"
                  onToggle={() => onUpdateSettings({ turnQuietSongsUp: !settings.turnQuietSongsUp })}
                />
              </div>

              <div className="pt-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                      Confirm loud volume
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      Ask before DAC or volume bar goes above the selected level
                    </div>
                  </div>
                  <GreenSwitch
                    checked={settings.confirmLoudVolume}
                    label="Confirm loud volume"
                    onToggle={() => onUpdateSettings({ confirmLoudVolume: !settings.confirmLoudVolume })}
                  />
                </div>

                {settings.confirmLoudVolume && (
                  <div className="grid grid-cols-4 gap-1 rounded-full bg-slate-100 dark:bg-black/35 p-1">
                    {([60, 70, 80, 90] as const).map((pct) => {
                      const active = settings.loudVolumeThresholdPct === pct;
                      return (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => onUpdateSettings({ loudVolumeThresholdPct: pct })}
                          className={`min-h-[38px] rounded-full font-mono text-xs font-semibold tabular-nums ${
                            active
                              ? 'bg-slate-900/10 dark:bg-white/[0.16] text-slate-900 dark:text-white'
                              : 'text-slate-500 dark:text-zinc-400'
                          }`}
                        >
                          {pct}%
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {onOpenEarBalanceTest && (
                <button
                  type="button"
                  onClick={onOpenEarBalanceTest}
                  className="flex w-full items-center justify-between gap-3 pt-4 text-left hover:opacity-90"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl"
                      style={{ backgroundColor: `${accentColor}20`, color: accentColor }}
                    >
                      <Headphones className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                        20s Ear Balance &amp; Treble Test
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400">
                        Safe L/R tone check to calibrate stereo balance and airy treble tilt
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 dark:text-zinc-500" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {/* Ambient Focus Soundscape */}
          <div className="space-y-2.5">
            <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
              Ambient Focus Soundscape
            </div>
            <div className="vesper-glass rounded-3xl p-5 space-y-4">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                  Background Atmosphere (Offline)
                </div>
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  Wide stereo Rain, Ocean, Stream, Vinyl, Cafe, or Velvet Noise layered clearly above music
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    { id: 'off', label: 'Off' },
                    { id: 'rain', label: 'Crisp Rain' },
                    { id: 'ocean', label: 'Ocean' },
                    { id: 'stream', label: 'Stream' },
                    { id: 'vinyl', label: 'Warm Vinyl' },
                    { id: 'cafe', label: 'Cozy Cafe' },
                    { id: 'brown-noise', label: 'Velvet Noise' },
                  ] as { id: AmbientSoundMode; label: string }[]
                ).map((opt) => {
                  const active = (settings.ambientSoundMode ?? 'off') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ ambientSoundMode: opt.id })}
                      style={active ? { backgroundColor: accentColor, color: '#ffffff' } : undefined}
                      className={`min-h-[42px] rounded-2xl px-3 text-xs font-semibold transition-colors ${
                        active
                          ? 'shadow-sm'
                          : 'border border-slate-200 dark:border-white/[0.1] bg-slate-100/80 dark:bg-white/[0.06] text-slate-700 dark:text-zinc-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {settings.ambientSoundMode && settings.ambientSoundMode !== 'off' && (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-slate-500 dark:text-zinc-400 shrink-0">Ambience Mix</span>
                    <input
                      type="range"
                      aria-label="Ambient soundscape level"
                      min={5}
                      max={100}
                      value={settings.ambientSoundVolumePct ?? 42}
                      onChange={(e) => onUpdateSettings({ ambientSoundVolumePct: Number(e.target.value) })}
                      className="vesper-slider flex-1 min-w-0"
                    />
                    <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-zinc-200 w-10 text-right">
                      {settings.ambientSoundVolumePct ?? 42}%
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-slate-500 dark:text-zinc-400">
                      Frequency Presence
                    </span>
                    <div className="flex items-center gap-1.5">
                      {(
                        [
                          { id: 'warm', label: 'Warm' },
                          { id: 'balanced', label: 'Balanced' },
                          { id: 'crisp', label: 'Crisp Air' },
                        ] as { id: AmbientSoundClarity; label: string }[]
                      ).map((tone) => {
                        const active = (settings.ambientSoundClarity ?? 'crisp') === tone.id;
                        return (
                          <button
                            key={tone.id}
                            type="button"
                            onClick={() => onUpdateSettings({ ambientSoundClarity: tone.id })}
                            style={active ? { backgroundColor: accentColor, color: '#ffffff' } : undefined}
                            className={`min-h-[32px] rounded-xl px-2.5 text-[11px] font-semibold transition-colors ${
                              active
                                ? 'shadow-sm'
                                : 'border border-slate-200 dark:border-white/[0.1] bg-slate-100/70 dark:bg-white/[0.06] text-slate-700 dark:text-zinc-300'
                            }`}
                          >
                            {tone.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. QUEUE & MIX */}
      {showQueue && (
        <div className="space-y-5">
          {/* Play Mode & Transitions */}
          <div className="space-y-2.5">
            <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
              Transitions &amp; Play Mode
            </div>
            <div className="vesper-glass rounded-3xl p-5 space-y-4 divide-y divide-slate-200/70 dark:divide-white/[0.06]">
              <div className="space-y-2">
                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                  Default play mode
                </div>
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  Choose how playback advances when a track finishes
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 rounded-2xl bg-slate-100 dark:bg-black/35 p-1.5">
                  {(
                    [
                      { id: 'folder', label: 'Folder Next' },
                      { id: 'all', label: 'Play All' },
                      { id: 'one', label: 'Repeat One' },
                      { id: 'once', label: 'Play Once' },
                      { id: 'off', label: 'Stop End' },
                    ] as { id: RepeatMode; label: string }[]
                  ).map((m) => {
                    const active = repeatMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onSelectRepeatMode(m.id)}
                        aria-pressed={active}
                        className={`min-h-[44px] rounded-xl px-2 text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-slate-900/10 dark:bg-white/[0.16] text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
                        }`}
                        style={active ? { color: accentColor } : undefined}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Gapless playback</div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Start the next song seamlessly without silence between tracks
                  </div>
                </div>
                <GreenSwitch
                  checked={isGaplessActive}
                  label="Gapless playback"
                  onToggle={() => {
                    const next = !isGaplessActive;
                    if (next) {
                      onUpdateSettings({ gaplessPlayback: true, autoMixEnabled: false });
                      onUpdateDsp({ crossfadeSec: 0 });
                    } else {
                      onUpdateSettings({ gaplessPlayback: false });
                    }
                  }}
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">AutoMix</div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Blend outgoing &amp; incoming songs with smooth crossfade transitions
                  </div>
                </div>
                <GreenSwitch
                  checked={settings.autoMixEnabled}
                  label="AutoMix"
                  onToggle={() => {
                    const next = !settings.autoMixEnabled;
                    onUpdateSettings({
                      autoMixEnabled: next,
                      gaplessPlayback: next ? false : settings.gaplessPlayback,
                    });
                    onUpdateDsp({ crossfadeSec: next ? Math.max(4, dsp.crossfadeSec) : 0 });
                  }}
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Transition effect</div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Applied to the outgoing track during mix overlap
                  </div>
                </div>
                <select
                  aria-label="Transition effect"
                  value={settings.transitionEffect}
                  onChange={(e) =>
                    onUpdateSettings({
                      transitionEffect: e.target.value as LibrarySettings['transitionEffect'],
                    })
                  }
                  className="h-11 rounded-full border border-slate-200 dark:border-white/[0.12] bg-slate-50 dark:bg-zinc-900 px-3.5 text-xs font-medium text-slate-900 dark:text-zinc-100"
                >
                  <option value="none">None</option>
                  <option value="crossfade">Smooth Crossfade</option>
                  <option value="echo">Echo</option>
                  <option value="wash">Ambient Wash</option>
                </select>
              </div>

              <div className="flex items-center justify-between gap-3 pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Skip dead air (Smart Silence Trimmer)
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Auto-skip silent intro/outro gaps below -58 / -54 dBFS with zero FLAC/PCM quality loss
                  </div>
                </div>
                <GreenSwitch
                  checked={settings.skipSilence}
                  label="Skip dead air"
                  onToggle={() => onUpdateSettings({ skipSilence: !settings.skipSilence })}
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Folder-by auto EQ &amp; MSEB presets
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Load saved EQ/MSEB tuning automatically when playing tracks from a configured folder
                  </div>
                </div>
                <GreenSwitch
                  checked={settings.autoSwitchFolderPreset}
                  label="Folder-by auto EQ presets"
                  onToggle={() =>
                    onUpdateSettings({ autoSwitchFolderPreset: !settings.autoSwitchFolderPreset })
                  }
                />
              </div>
            </div>
          </div>

          {/* Queue & Autoplay */}
          <div className="space-y-2.5">
            <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
              Queue &amp; Autoplay
            </div>
            <div className="vesper-glass rounded-3xl p-5 space-y-4 divide-y divide-slate-200/70 dark:divide-white/[0.06]">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    No duplicates in queue
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Adding an already queued song moves it instead of duplicating
                  </div>
                </div>
                <GreenSwitch
                  checked={settings.noDuplicatesInQueue}
                  label="No duplicates in queue"
                  onToggle={() => onUpdateSettings({ noDuplicatesInQueue: !settings.noDuplicatesInQueue })}
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Lock queue</div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Prevent queued tracks from being reordered or removed accidentally
                  </div>
                </div>
                <GreenSwitch
                  checked={settings.lockQueue}
                  label="Lock queue"
                  onToggle={() => onUpdateSettings({ lockQueue: !settings.lockQueue })}
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Autoplay from Library
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Continue playing related songs when the queue ends
                  </div>
                </div>
                <GreenSwitch
                  checked={settings.autoplayLibrary}
                  label="Autoplay from Library"
                  onToggle={() => onUpdateSettings({ autoplayLibrary: !settings.autoplayLibrary })}
                />
              </div>

              <div className="pt-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-900 dark:text-zinc-100">Autoplay randomness</span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                    {settings.autoplayRandomnessPct}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Autoplay randomness"
                  min={0}
                  max={100}
                  step={5}
                  value={settings.autoplayRandomnessPct}
                  onChange={(e) => onUpdateSettings({ autoplayRandomnessPct: Number(e.target.value) })}
                  className="vesper-slider w-full"
                />
                <div className="flex justify-between text-[11px] text-slate-500 dark:text-zinc-400">
                  <span>Least recent</span>
                  <span>More random</span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Personalized autoplay
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Learn from tracks you finish or skip locally on this device
                  </div>
                </div>
                <GreenSwitch
                  checked={settings.personalizedAutoplay}
                  label="Personalized autoplay"
                  onToggle={() => onUpdateSettings({ personalizedAutoplay: !settings.personalizedAutoplay })}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. COVER & LYRICS */}
      {showLyrics && (
        <div className="space-y-2.5">
          <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
            Cover Art &amp; Synced Lyrics
          </div>
          <div className="vesper-glass rounded-3xl p-5 space-y-4 divide-y divide-slate-200/70 dark:divide-white/[0.06]">
            <div className="space-y-2">
              {(
                [
                  { id: 'card', title: 'Card Artwork', sub: 'Framed square cover above playback controls' },
                  { id: 'fullscreen', title: 'Full Screen Artwork', sub: 'Cover fills the top of Now Playing and fades cleanly' },
                ] as { id: CoverArtStyle; title: string; sub: string }[]
              ).map((opt) => {
                const active = settings.coverArtStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ coverArtStyle: opt.id })}
                    className="flex w-full min-h-[48px] items-center justify-between gap-3 py-2 text-left"
                  >
                    <div className="min-w-0">
                      <div
                        className="text-sm font-medium"
                        style={active ? { color: accentColor } : undefined}
                      >
                        {opt.title}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400">{opt.sub}</div>
                    </div>
                    {active && <Check className="h-4 w-4 shrink-0" style={{ color: accentColor }} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>

            <div className="pt-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-900 dark:text-zinc-100">Cover fade</span>
                <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                  {settings.coverFadePct}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Cover fade"
                min={20}
                max={90}
                step={5}
                value={settings.coverFadePct}
                onChange={(e) => onUpdateSettings({ coverFadePct: Number(e.target.value) })}
                className="vesper-slider w-full"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-4">
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                  Tap album art for lyrics
                </div>
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  Active on Edge Poster, Cinema Aura, Vinyl Deck, Split Console &amp; Cassette Tape
                </div>
              </div>
              <GreenSwitch
                checked={settings.tapCoverForLyrics ?? true}
                label="Tap album art for lyrics"
                onToggle={() =>
                  onUpdateSettings({ tapCoverForLyrics: !(settings.tapCoverForLyrics ?? true) })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-4">
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                  Automatic fullscreen lyrics
                </div>
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  Hide player controls after 5 seconds while lyrics are active
                </div>
              </div>
              <GreenSwitch
                checked={settings.autoFullscreenLyrics}
                label="Automatic fullscreen lyrics"
                onToggle={() => onUpdateSettings({ autoFullscreenLyrics: !settings.autoFullscreenLyrics })}
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-4">
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Compact player</div>
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  Shrink player controls when lyrics are focused so lines get more space
                </div>
              </div>
              <GreenSwitch
                checked={settings.compactPlayerWithLyrics}
                label="Compact player"
                onToggle={() =>
                  onUpdateSettings({ compactPlayerWithLyrics: !settings.compactPlayerWithLyrics })
                }
              />
            </div>

            <div className="pt-4 space-y-2">
              <div className="text-xs font-medium text-slate-600 dark:text-zinc-300">Lyrics preview length</div>
              <div className="grid grid-cols-3 gap-1.5 rounded-full bg-slate-100 dark:bg-black/35 p-1">
                {(['short', 'medium', 'long'] as LyricsPreviewLength[]).map((len) => {
                  const active = settings.lyricsPreviewLength === len;
                  return (
                    <button
                      key={len}
                      type="button"
                      onClick={() => onUpdateSettings({ lyricsPreviewLength: len })}
                      className={`min-h-[40px] rounded-full text-xs font-semibold capitalize ${
                        active
                          ? 'bg-slate-900/10 dark:bg-white/[0.16] text-slate-900 dark:text-white'
                          : 'text-slate-500 dark:text-zinc-400'
                      }`}
                    >
                      {len}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-4 space-y-2.5">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                  Lyrics animation style
                </div>
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  Choose how synced lyric lines enter and leave focus during playback
                </div>
              </div>
              <div className="space-y-1">
                {LYRICS_ANIMATION_OPTIONS.map((opt) => {
                  const active = resolveLyricsAnimationStyle(settings.lyricsAnimationStyle) === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ lyricsAnimationStyle: opt.id })}
                      className="flex w-full min-h-[44px] items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-slate-100/70 dark:hover:bg-white/[0.05] transition-colors"
                    >
                      <div className="min-w-0">
                        <div
                          className="text-sm font-medium"
                          style={active ? { color: accentColor } : undefined}
                        >
                          {opt.label}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-zinc-400">
                          {opt.description}
                        </div>
                      </div>
                      {active && <Check className="h-4 w-4 shrink-0" style={{ color: accentColor }} aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. CONTROLS & SCROBBLE */}
      {showControls && (
        <div className="space-y-5">
          {/* Audio Focus, Headphone Connect & Lock Screen */}
          <div className="space-y-2.5">
            <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
              Hardware, Gestures &amp; Focus
            </div>
            <div className="vesper-glass rounded-3xl p-5 space-y-4 divide-y divide-slate-200/70 dark:divide-white/[0.06]">
              {/* Other apps audio focus mode */}
              <div className="space-y-3">
                {(() => {
                  const otherAppMode = resolveOtherAppAudioMode(settings);
                  const yieldEnabled = otherAppMode !== 'ignore';
                  const activeYieldMode: 'duck' | 'pause' =
                    otherAppMode === 'pause' ? 'pause' : 'duck';
                  return (
                    <>
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                            Other apps audio response
                          </div>
                          <div className="text-xs text-slate-500 dark:text-zinc-400">
                            {yieldEnabled
                              ? activeYieldMode === 'duck'
                                ? 'Lowers music volume when videos (Facebook/YouTube) or voice notes play'
                                : 'Pauses music automatically when videos, reels, or voice notes play'
                              : 'HiBy-style focus hold — other apps will not pause or quiet your music'}
                          </div>
                        </div>
                        <GreenSwitch
                          checked={yieldEnabled}
                          label="Pause or lower volume for other apps"
                          onToggle={() => {
                            const nextMode: OtherAppAudioMode = yieldEnabled ? 'ignore' : activeYieldMode;
                            onUpdateSettings({
                              otherAppAudioMode: nextMode,
                              ignoreAudioFocus: nextMode === 'ignore',
                            });
                          }}
                        />
                      </div>
                      {yieldEnabled && (
                        <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 dark:bg-black/35 p-1.5">
                          {(
                            [
                              {
                                id: 'duck',
                                title: 'Lower Volume',
                                desc: 'Dim music to 20% over videos/voice',
                              },
                              {
                                id: 'pause',
                                title: 'Auto-Pause',
                                desc: 'Pause music until other audio ends',
                              },
                            ] as { id: 'duck' | 'pause'; title: string; desc: string }[]
                          ).map((opt) => {
                            const selected = activeYieldMode === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  onUpdateSettings({
                                    otherAppAudioMode: opt.id,
                                    ignoreAudioFocus: false,
                                  })
                                }
                                aria-pressed={selected}
                                className={`min-h-[52px] rounded-xl px-3 py-2 text-left transition-colors ${
                                  selected
                                    ? 'bg-white dark:bg-white/[0.14] text-slate-900 dark:text-white shadow-sm'
                                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                                }`}
                              >
                                <div
                                  className="text-xs font-semibold"
                                  style={selected ? { color: accentColor } : undefined}
                                >
                                  {opt.title}
                                </div>
                                <div className="text-[11px] opacity-80 leading-tight mt-0.5">
                                  {opt.desc}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              <div className="flex items-center justify-between gap-3 pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Pause when muted</div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Pause playback at zero volume and resume when raised
                  </div>
                </div>
                <GreenSwitch
                  checked={settings.pauseWhenMuted}
                  label="Pause when muted"
                  onToggle={() => onUpdateSettings({ pauseWhenMuted: !settings.pauseWhenMuted })}
                />
              </div>

              <div className="space-y-2 pt-4">
                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                  Play when headphones or USB connect
                </div>
                <div className="grid grid-cols-3 gap-1.5 rounded-full bg-slate-100 dark:bg-black/35 p-1">
                  {(
                    [
                      { id: 'off', label: 'Off' },
                      { id: 'reconnect', label: 'Reconnect' },
                      { id: 'always', label: 'Always' },
                    ] as { id: HeadphoneAutoPlayMode; label: string }[]
                  ).map((m) => {
                    const active = settings.headphoneAutoPlay === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onUpdateSettings({ headphoneAutoPlay: m.id })}
                        className={`min-h-[44px] rounded-full text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-slate-900/10 dark:bg-white/[0.16] text-slate-900 dark:text-white'
                            : 'text-slate-500 dark:text-zinc-400'
                        }`}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Lock screen &amp; notification controls
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Display artwork, seekbar and transport controls on lockscreen &amp; shade
                  </div>
                </div>
                <GreenSwitch
                  checked={settings.enableLockScreenControls}
                  label="Lock screen and notification controls"
                  onToggle={() =>
                    onUpdateSettings({ enableLockScreenControls: !settings.enableLockScreenControls })
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Volume long-press track skip
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Hold Volume Up or Down (~0.5s) to skip Next or Previous in pocket
                  </div>
                </div>
                <GreenSwitch
                  checked={settings.volumeLongPressSkip}
                  label="Volume long-press track skip"
                  onToggle={() =>
                    onUpdateSettings({ volumeLongPressSkip: !settings.volumeLongPressSkip })
                  }
                />
              </div>

              <div className="pt-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                      Shake phone to skip track
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      Requires two firm shakes within half a second to skip to the next track
                    </div>
                  </div>
                  <GreenSwitch
                    checked={Boolean(settings.shakeToSkipEnabled)}
                    label="Shake phone to skip next track"
                    onToggle={() =>
                      onUpdateSettings({ shakeToSkipEnabled: !settings.shakeToSkipEnabled })
                    }
                  />
                </div>

                {settings.shakeToSkipEnabled && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-700 dark:text-zinc-300">Shake sensitivity</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {settings.shakeSensitivityPct ?? 45}%
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="Shake sensitivity"
                      min={10}
                      max={100}
                      step={5}
                      value={settings.shakeSensitivityPct ?? 45}
                      onChange={(e) => onUpdateSettings({ shakeSensitivityPct: Number(e.target.value) })}
                      className="vesper-slider w-full"
                    />
                    <div className="flex justify-between text-[11px] text-slate-500 dark:text-zinc-400">
                      <span>Hard shake</span>
                      <span>Lighter shake</span>
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Music haptics</div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      Pulse tactile vibration on supported devices along with beats
                    </div>
                  </div>
                  <GreenSwitch
                    checked={settings.musicHapticsEnabled}
                    label="Music haptics"
                    onToggle={() => onUpdateSettings({ musicHapticsEnabled: !settings.musicHapticsEnabled })}
                  />
                </div>

                {settings.musicHapticsEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-700 dark:text-zinc-300">Beat haptic sensitivity</span>
                        <span className="font-mono tabular-nums text-slate-500">{settings.hapticsSensitivityPct}%</span>
                      </div>
                      <input
                        type="range"
                        aria-label="Beat haptic sensitivity"
                        min={10}
                        max={100}
                        step={5}
                        value={settings.hapticsSensitivityPct}
                        onChange={(e) => onUpdateSettings({ hapticsSensitivityPct: Number(e.target.value) })}
                        className="vesper-slider w-full"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-700 dark:text-zinc-300">Strength</span>
                        <span className="font-mono tabular-nums text-slate-500">{settings.hapticsStrengthPct}%</span>
                      </div>
                      <input
                        type="range"
                        aria-label="Haptics strength"
                        min={10}
                        max={100}
                        step={5}
                        value={settings.hapticsStrengthPct}
                        onChange={(e) => onUpdateSettings({ hapticsStrengthPct: Number(e.target.value) })}
                        className="vesper-slider w-full"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Scrobbling & Stats */}
          <div className="space-y-2.5">
            <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
              Scrobbling &amp; Stats
            </div>
            <div className="vesper-glass rounded-3xl p-5 space-y-4 divide-y divide-slate-200/70 dark:divide-white/[0.06]">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Last.fm</div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Track your listening history on Last.fm
                  </div>
                </div>
                <GreenSwitch
                  checked={settings.scrobbleLastFm}
                  label="Last.fm scrobbling"
                  onToggle={() => onUpdateSettings({ scrobbleLastFm: !settings.scrobbleLastFm })}
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Libre.fm</div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Submit plays to federated Libre.fm servers
                  </div>
                </div>
                <GreenSwitch
                  checked={settings.scrobbleLibreFm}
                  label="Libre.fm scrobbling"
                  onToggle={() => onUpdateSettings({ scrobbleLibreFm: !settings.scrobbleLibreFm })}
                />
              </div>

              <div className="pt-4 space-y-2">
                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">ListenBrainz</div>
                <input
                  type="password"
                  value={settings.scrobbleListenBrainzToken ?? ''}
                  onChange={(e) =>
                    onUpdateSettings({
                      scrobbleListenBrainzToken: e.target.value,
                      scrobbleListenBrainz: e.target.value.trim().length > 0,
                    })
                  }
                  placeholder="Paste ListenBrainz User Token..."
                  aria-label="ListenBrainz User Token"
                  className="h-11 w-full rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-black/35 px-3.5 font-mono text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400"
                />
              </div>

              <button
                type="button"
                onClick={onOpenStats}
                className="flex w-full min-h-[52px] items-center justify-between gap-3 pt-4 text-left hover:opacity-85"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Listening statistics
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    View lossless play ratio, top artists &amp; rewind summary
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
