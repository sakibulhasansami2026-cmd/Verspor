import { useMemo, useState } from 'react';
import { ChevronRight, Headphones, Volume2 } from 'lucide-react';
import { getSystemAudioEffectsInfo, openSystemAudioEffectsPanel } from '../../core/androidBridge';
import {
  LYRICS_ANIMATION_OPTIONS,
  resolveLyricsAnimationStyle,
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
  RepeatMode,
  ReplayGainMode,
} from '../../core/types';
import {
  IosBetaBadge,
  IosCheckRow,
  IosDottedSlider,
  IosGroup,
  IosPageHeader,
  IosPickerRow,
  IosSectionTitle,
  IosSegmented,
  IosSwitch,
} from './IosSettingsPrimitives';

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

const BEAT_MATCH_LABELS: Record<NonNullable<LibrarySettings['beatMatchingMode']>, string> = {
  off: 'Off',
  standard: 'Standard',
  tight: 'Tight',
};

const TRANSITION_LABELS: Record<LibrarySettings['transitionEffect'], string> = {
  none: 'None',
  crossfade: 'Smooth crossfade',
  echo: 'Echo',
  wash: 'Ambient wash',
};

function coverFadeToSegment(pct: number): 'short' | 'medium' | 'long' {
  if (pct <= 40) return 'short';
  if (pct <= 70) return 'medium';
  return 'long';
}

function segmentToCoverFade(seg: 'short' | 'medium' | 'long'): number {
  if (seg === 'short') return 30;
  if (seg === 'medium') return 55;
  return 85;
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
  const [speedExpanded, setSpeedExpanded] = useState(false);
  const [listenBrainzOpen, setListenBrainzOpen] = useState(false);
  const [effectsNotice, setEffectsNotice] = useState<string | null>(null);
  const [learningResetDone, setLearningResetDone] = useState(false);
  const [hiResConfirmOpen, setHiResConfirmOpen] = useState(false);
  const systemEffectsInfo = useMemo(() => getSystemAudioEffectsInfo(), []);

  const isMornye = settings.theme.appStyle === 'mornye';
  const isGaplessActive = settings.gaplessPlayback && !settings.autoMixEnabled && dsp.crossfadeSec === 0;
  const isHiResBitPerfectActive = dsp.pureMode && activeDac.bitPerfectEnabled;
  const isPhoneEqOnly = !dsp.pureMode && (dsp.equalizerEngine ?? 'studio') === 'system' && !dsp.eqEnabled;
  const isSpatialActive =
    settings.spatialAudio && !dsp.pureMode && (dsp.virtualizerPct > 0 || dsp.crossfeedPct > 0);
  const coverFadeSeg = coverFadeToSegment(settings.coverFadePct);
  const isMovingBgActive =
    settings.movingBackground ?? settings.theme.backgroundStyle === 'mesh-wave';

  return (
    <section className="mx-auto max-w-2xl pb-10 min-w-0">
      <IosPageHeader title="Playback" onBack={onBack} />

      <div className="space-y-6 pt-2">
        {/* 1. Player */}
        <div>
          <IosSectionTitle>Player</IosSectionTitle>
          <IosGroup>
            <IosCheckRow
              title="External player"
              subtitle="Open tracks in another music app on your device"
              selected={settings.playerMode === 'external'}
              onSelect={() => onUpdateSettings({ playerMode: 'external' })}
            />
            <IosCheckRow
              title="Built-in player"
              subtitle="Play your music right inside Verspor"
              selected={(settings.playerMode ?? 'builtin') === 'builtin'}
              onSelect={() => onUpdateSettings({ playerMode: 'builtin' })}
            />
          </IosGroup>
        </div>

        {/* 2. Volume and transitions */}
        <div>
          <IosSectionTitle>Volume and transitions</IosSectionTitle>
          <IosGroup>
            {usbDacConnected && (
              <button
                type="button"
                onClick={onOpenDac}
                className="flex w-full min-h-[60px] items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
              >
                <div className="min-w-0">
                  <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                    USB DAC &amp; Hardware Output
                  </div>
                  <div className="mt-0.5 truncate text-[13px] text-slate-500 dark:text-[#8e8e93]">
                    {activeDac.name} · Step {activeDac.volumeStep}/100 ({activeDac.currentDb} dB)
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 dark:text-[#636366]" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={onOpenEqualizer}
              className="flex w-full min-h-[60px] items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
            >
              <div className="min-w-0">
                <div className="flex items-center text-[16px] font-medium text-slate-900 dark:text-white">
                  <span>Equalizer</span>
                  <IosBetaBadge />
                </div>
                <div className="mt-0.5 text-[13px] text-slate-500 dark:text-[#8e8e93]">
                  5–31 bands or parametric filters, preamp and dynamics
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 dark:text-[#636366]" aria-hidden="true" />
            </button>

            {/* Speed and pitch */}
            <div>
              <button
                type="button"
                onClick={() => setSpeedExpanded((v) => !v)}
                aria-expanded={speedExpanded}
                className="flex w-full min-h-[60px] items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
              >
                <div className="min-w-0">
                  <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                    Speed and pitch
                  </div>
                  <div className="mt-0.5 text-[13px] text-slate-500 dark:text-[#8e8e93]">
                    {dsp.playbackSpeed === 1
                      ? 'Play songs faster or slower, or in another key'
                      : `Current speed: ${dsp.playbackSpeed.toFixed(2)}×`}
                  </div>
                </div>
                <ChevronRight
                  className={`h-4 w-4 shrink-0 text-slate-400 dark:text-[#636366] transition-transform duration-200 ${
                    speedExpanded ? 'rotate-90' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
              {speedExpanded && (
                <div className="border-t border-black/[0.05] dark:border-white/[0.06] px-4 py-3.5 space-y-2">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="text-slate-700 dark:text-[#e5e5ea]">Playback speed</span>
                    <span className="font-mono tabular-nums text-[#0a84ff]">
                      {dsp.playbackSpeed.toFixed(2)}×
                    </span>
                  </div>
                  <IosDottedSlider
                    ariaLabel="Playback speed"
                    min={0.5}
                    max={2.0}
                    step={0.05}
                    value={dsp.playbackSpeed}
                    dots={13}
                    leftLabel="0.5×"
                    rightLabel="2.0×"
                    onChange={(nextSpeed) =>
                      onUpdateDsp({
                        playbackSpeed: nextSpeed,
                        pureMode: nextSpeed === 1 ? dsp.pureMode : false,
                      })
                    }
                  />
                  {dsp.playbackSpeed !== 1 && (
                    <button
                      type="button"
                      onClick={() => onUpdateDsp({ playbackSpeed: 1 })}
                      className="text-[12px] font-medium text-[#0a84ff] hover:underline"
                    >
                      Reset to 1.00×
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Volume normalization + Gain mode + Pre-amp */}
            <div className="px-4 py-3.5 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                    Volume normalization
                  </div>
                  <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                    Even out loudness between tracks using their ReplayGain or R128 tags, when present
                  </div>
                </div>
                <IosSwitch
                  checked={dsp.replayGainMode !== 'off'}
                  label="Volume normalization"
                  onToggle={() =>
                    onUpdateDsp({ replayGainMode: dsp.replayGainMode === 'off' ? 'track' : 'off' })
                  }
                />
              </div>

              {dsp.replayGainMode !== 'off' && (
                <>
                  <div className="space-y-2">
                    <div className="text-[14px] font-medium text-slate-800 dark:text-[#e5e5ea]">
                      Gain mode
                    </div>
                    <IosSegmented<ReplayGainMode>
                      ariaLabel="Gain mode"
                      value={dsp.replayGainMode}
                      options={[
                        { id: 'track', label: 'Track' },
                        { id: 'album', label: 'Album' },
                      ]}
                      onChange={(gm) => onUpdateDsp({ replayGainMode: gm })}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[14px] font-medium text-slate-800 dark:text-[#e5e5ea] tabular-nums">
                      Pre-amp: {dsp.preampDb >= 0 ? `+${dsp.preampDb}` : dsp.preampDb} dB (target -18 LUFS)
                    </div>
                    <IosDottedSlider
                      ariaLabel="ReplayGain Pre-amp"
                      min={-12}
                      max={6}
                      step={0.5}
                      value={dsp.preampDb}
                      dots={19}
                      onChange={(v) => onUpdateDsp({ preampDb: v, autoPreamp: false })}
                    />
                    <p className="text-[12.5px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                      Lower values play quieter. Normalization only turns tracks down, so it never clips.
                    </p>
                  </div>
                </>
              )}
            </div>

            {/* Turn quiet songs up */}
            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Turn quiet songs up
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Songs mastered quieter than the target are raised too. Their loudest moments may sound squeezed or clip.
                </div>
              </div>
              <IosSwitch
                checked={settings.turnQuietSongsUp}
                label="Turn quiet songs up"
                onToggle={() => onUpdateSettings({ turnQuietSongsUp: !settings.turnQuietSongsUp })}
              />
            </div>

            {/* Fine player volume */}
            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Fine player volume
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Adjust app volume in 1% steps. Your phone buttons still control system volume. Direct USB uses the DAC&apos;s volume control.
                </div>
              </div>
              <IosSwitch
                checked={Boolean(settings.finePlayerVolume)}
                label="Fine player volume"
                onToggle={() =>
                  onUpdateSettings({ finePlayerVolume: !settings.finePlayerVolume })
                }
              />
            </div>

            {/* Confirm loud volume + Ask above */}
            <div className="px-4 py-3.5 space-y-3.5">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                    Confirm loud volume
                  </div>
                  <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                    Ask before the volume bar goes above the level you choose. Volume buttons are not affected.
                  </div>
                </div>
                <IosSwitch
                  checked={settings.confirmLoudVolume}
                  label="Confirm loud volume"
                  onToggle={() =>
                    onUpdateSettings({ confirmLoudVolume: !settings.confirmLoudVolume })
                  }
                />
              </div>

              {settings.confirmLoudVolume && (
                <div className="space-y-2">
                  <div className="text-[14px] font-medium text-slate-800 dark:text-[#e5e5ea]">
                    Ask above
                  </div>
                  <IosSegmented<60 | 70 | 80 | 90>
                    ariaLabel="Confirm loud volume threshold"
                    value={settings.loudVolumeThresholdPct}
                    options={[
                      { id: 60, label: '60%' },
                      { id: 70, label: '70%' },
                      { id: 80, label: '80%' },
                      { id: 90, label: '90%' },
                    ]}
                    onChange={(pct) => onUpdateSettings({ loudVolumeThresholdPct: pct })}
                  />
                </div>
              )}
            </div>

            {/* Gapless playback */}
            <div className="px-4 py-3.5 space-y-2">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                    Gapless playback
                  </div>
                  <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                    Start the next song the moment one ends, without silence between them. AutoMix replaces it while on.
                  </div>
                </div>
                <IosSwitch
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
              <p className="text-[12.5px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                While AutoMix is on, used between the songs of an album that plays straight through.
              </p>
            </div>

            {/* AutoMix */}
            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  AutoMix
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Blend songs with beat matching and pitch-preserving tempo adjustment. Uses crossfade when beats cannot be matched.
                </div>
              </div>
              <IosSwitch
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

            {/* Smart Auto-Crossfade (BPM & energy aware) */}
            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Smart Auto-Crossfade (BPM &amp; energy)
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Adapts crossfade overlap automatically from song tempo &amp; duration (paused while Pure Mode is active).
                </div>
              </div>
              <IosSwitch
                checked={Boolean(dsp.smartCrossfadeEnabled)}
                label="Smart Auto-Crossfade"
                onToggle={() => {
                  const next = !dsp.smartCrossfadeEnabled;
                  onUpdateDsp({
                    smartCrossfadeEnabled: next,
                    ...(next && dsp.pureMode ? { pureMode: false } : {}),
                  });
                }}
              />
            </div>
          </IosGroup>
        </div>

        {/* 3. Mix transitions */}
        <div>
          <IosSectionTitle>Mix transitions</IosSectionTitle>
          <IosGroup>
            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Play albums straight through
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  The next song of the same album follows without a mix, as on the album.
                </div>
              </div>
              <IosSwitch
                checked={settings.playAlbumsStraightThrough !== false}
                label="Play albums straight through"
                onToggle={() =>
                  onUpdateSettings({
                    playAlbumsStraightThrough: !(settings.playAlbumsStraightThrough !== false),
                  })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Automatic duration
                </div>
              </div>
              <IosSwitch
                checked={settings.autoMixAutoDuration !== false}
                label="Automatic duration"
                onToggle={() =>
                  onUpdateSettings({
                    autoMixAutoDuration: !(settings.autoMixAutoDuration !== false),
                  })
                }
              />
            </div>

            <IosPickerRow<NonNullable<LibrarySettings['beatMatchingMode']>>
              title="Beat matching"
              currentLabel={BEAT_MATCH_LABELS[settings.beatMatchingMode ?? 'standard']}
              value={settings.beatMatchingMode ?? 'standard'}
              options={[
                { id: 'off', label: 'Off', desc: 'Blend purely with volume crossfade' },
                { id: 'standard', label: 'Standard', desc: 'Balanced tempo alignment when BPM is close' },
                { id: 'tight', label: 'Tight', desc: 'Phase-locked bar matching for rhythmic mixes' },
              ]}
              onChange={(mode) => onUpdateSettings({ beatMatchingMode: mode })}
            />

            <IosPickerRow<LibrarySettings['transitionEffect']>
              title="Transition effect"
              currentLabel={TRANSITION_LABELS[settings.transitionEffect]}
              subtitle="Effects apply to the end of the outgoing song during the mix. Short songs use a shorter overlap."
              value={settings.transitionEffect}
              options={[
                { id: 'none', label: 'None', desc: 'Clean overlap with no tail effect' },
                { id: 'crossfade', label: 'Smooth crossfade', desc: 'Equal-power gain ramp between tracks' },
                { id: 'echo', label: 'Echo', desc: 'Rhythmic delay fade-out on outgoing track' },
                { id: 'wash', label: 'Ambient wash', desc: 'Reverb swell trailing into the next track' },
              ]}
              onChange={(eff) => onUpdateSettings({ transitionEffect: eff })}
            />
          </IosGroup>
        </div>

        {/* 4. Autoplay from your Library */}
        <div>
          <IosSectionTitle>Autoplay from your Library</IosSectionTitle>
          <IosGroup>
            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Autoplay from your Library
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Continue with related songs from your Library when the queue ends.
                </div>
              </div>
              <IosSwitch
                checked={settings.autoplayLibrary}
                label="Autoplay from your Library"
                onToggle={() => onUpdateSettings({ autoplayLibrary: !settings.autoplayLibrary })}
              />
            </div>

            <div className="px-4 py-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Autoplay randomness
                </span>
                <span className="text-[14px] tabular-nums text-slate-500 dark:text-[#8e8e93]">
                  {settings.autoplayRandomnessPct}%
                </span>
              </div>
              <IosDottedSlider
                ariaLabel="Autoplay randomness"
                min={0}
                max={100}
                step={5}
                value={settings.autoplayRandomnessPct}
                dots={21}
                leftLabel="Least recent"
                rightLabel="More random"
                onChange={(v) => onUpdateSettings({ autoplayRandomnessPct: v })}
              />
              <p className="text-[12.5px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                Lower values favor related songs that have not played or been suggested recently. Higher values broaden the mix. Works with or without personalized autoplay.
              </p>
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Personalized autoplay
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Learn from songs you listen to and skip, privately on this device. Turning this off stops preference learning. Song analysis and repeat prevention still work.
                </div>
              </div>
              <IosSwitch
                checked={settings.personalizedAutoplay}
                label="Personalized autoplay"
                onToggle={() =>
                  onUpdateSettings({ personalizedAutoplay: !settings.personalizedAutoplay })
                }
              />
            </div>

            <button
              type="button"
              onClick={() => {
                onUpdateSettings({ autoplayRandomnessPct: 0, personalizedAutoplay: true });
                setLearningResetDone(true);
                window.setTimeout(() => setLearningResetDone(false), 2600);
              }}
              className="flex w-full min-h-[60px] items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
            >
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Reset recommendation learning
                </div>
                <div className="mt-0.5 text-[13px] text-slate-500 dark:text-[#8e8e93]">
                  {learningResetDone
                    ? 'Recommendation taste profile reset.'
                    : 'Ranking tunes to you after 40 Autoplay songs (0 so far)'}
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 dark:text-[#636366]" aria-hidden="true" />
            </button>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Song analysis
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Learn how each Library song sounds, privately on this device, so Autoplay picks songs that sound like what you play and flow into each other.
                </div>
              </div>
              <IosSwitch
                checked={settings.songAnalysis}
                label="Song analysis"
                onToggle={() => onUpdateSettings({ songAnalysis: !settings.songAnalysis })}
              />
            </div>
          </IosGroup>
        </div>

        {/* 5. Queue */}
        <div>
          <IosSectionTitle>Queue</IosSectionTitle>
          <IosGroup>
            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  No duplicates in queue
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Adding a song that is already coming up moves it instead of queueing it twice. The playing song and songs already played stay where they are.
                </div>
              </div>
              <IosSwitch
                checked={settings.noDuplicatesInQueue}
                label="No duplicates in queue"
                onToggle={() =>
                  onUpdateSettings({ noDuplicatesInQueue: !settings.noDuplicatesInQueue })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Lock queue
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Stops songs in the queue from being dragged or swiped away. Adding songs still works. The queue has the same switch.
                </div>
              </div>
              <IosSwitch
                checked={settings.lockQueue}
                label="Lock queue"
                onToggle={() => onUpdateSettings({ lockQueue: !settings.lockQueue })}
              />
            </div>
          </IosGroup>
        </div>

        {/* 6. Podcasts and audiobooks */}
        <div>
          <IosSectionTitle>Podcasts and audiobooks</IosSectionTitle>
          <IosGroup>
            <IosPickerRow<NonNullable<LibrarySettings['podcastSkipBackSec']>>
              title="Skip back"
              currentLabel={`${settings.podcastSkipBackSec ?? 15} seconds`}
              subtitle="How far back the rewind button jumps"
              value={settings.podcastSkipBackSec ?? 15}
              options={[5, 10, 15, 30, 60].map((s) => ({
                id: s as NonNullable<LibrarySettings['podcastSkipBackSec']>,
                label: `${s} seconds`,
              }))}
              onChange={(s) => onUpdateSettings({ podcastSkipBackSec: s })}
            />

            <IosPickerRow<NonNullable<LibrarySettings['podcastSkipForwardSec']>>
              title="Skip forward"
              currentLabel={`${settings.podcastSkipForwardSec ?? 30} seconds`}
              subtitle="How far ahead the forward button jumps"
              value={settings.podcastSkipForwardSec ?? 30}
              options={[10, 15, 30, 45, 60].map((s) => ({
                id: s as NonNullable<LibrarySettings['podcastSkipForwardSec']>,
                label: `${s} seconds`,
              }))}
              onChange={(s) => onUpdateSettings({ podcastSkipForwardSec: s })}
            />

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Rewind a little when resuming
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  After a break, start a few seconds before where you stopped
                </div>
              </div>
              <IosSwitch
                checked={settings.rewindOnResume !== false}
                label="Rewind a little when resuming"
                onToggle={() =>
                  onUpdateSettings({ rewindOnResume: !(settings.rewindOnResume !== false) })
                }
              />
            </div>
          </IosGroup>
        </div>

        {/* 7. Automatic playback */}
        <div>
          <IosSectionTitle>Automatic playback</IosSectionTitle>
          <IosGroup>
            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Pause when muted
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Pause at zero media volume and resume when raised. Manual pauses stay paused. Standard audio output only.
                </div>
              </div>
              <IosSwitch
                checked={settings.pauseWhenMuted}
                label="Pause when muted"
                onToggle={() => onUpdateSettings({ pauseWhenMuted: !settings.pauseWhenMuted })}
              />
            </div>

            <div className="px-4 py-3.5 space-y-3">
              <div>
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Play when headphones or a car connect
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  {settings.headphoneAutoPlay === 'off'
                    ? 'Connecting headphones or a car does not start playback.'
                    : settings.headphoneAutoPlay === 'reconnect'
                    ? 'Resume only when paused during disconnect.'
                    : 'Always start playback when an output connects.'}
                </div>
              </div>
              <IosSegmented<HeadphoneAutoPlayMode>
                ariaLabel="Play when headphones or a car connect"
                value={settings.headphoneAutoPlay}
                options={[
                  { id: 'off', label: 'Off' },
                  { id: 'reconnect', label: 'Reconnect' },
                  { id: 'always', label: 'Always' },
                ]}
                onChange={(m) => onUpdateSettings({ headphoneAutoPlay: m })}
              />
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Shuffle Library when nothing is queued
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  When a car, headphones or the system asks to play and there is no queue to resume, play your Library shuffled. When off, nothing plays. Voice requests still play. Built-in player only.
                </div>
              </div>
              <IosSwitch
                checked={settings.shuffleLibraryWhenEmpty !== false}
                label="Shuffle Library when nothing is queued"
                onToggle={() =>
                  onUpdateSettings({
                    shuffleLibraryWhenEmpty: !(settings.shuffleLibraryWhenEmpty !== false),
                  })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Stop when cleared from recent apps
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Clearing Verspor from recent apps stops playback and removes the player notification, whether a song is playing or paused. When off, music keeps playing. Built-in player only.
                </div>
              </div>
              <IosSwitch
                checked={Boolean(settings.stopWhenClearedFromRecents)}
                label="Stop when cleared from recent apps"
                onToggle={() =>
                  onUpdateSettings({
                    stopWhenClearedFromRecents: !settings.stopWhenClearedFromRecents,
                  })
                }
              />
            </div>
          </IosGroup>
        </div>

        {/* 8. Cover art */}
        <div>
          <IosSectionTitle>Cover art</IosSectionTitle>
          <IosGroup>
            {(
              [
                {
                  id: 'card',
                  title: 'Card',
                  subtitle: 'Artwork as a card above the controls',
                },
                {
                  id: 'fullscreen',
                  title: 'Full screen',
                  subtitle: 'Artwork fills the top of the player and fades into a blur. Motion artwork is always full screen in Verspor',
                },
              ] as { id: CoverArtStyle; title: string; subtitle: string }[]
            ).map((opt) => (
              <IosCheckRow
                key={opt.id}
                title={opt.title}
                subtitle={opt.subtitle}
                selected={settings.coverArtStyle === opt.id}
                onSelect={() => onUpdateSettings({ coverArtStyle: opt.id })}
              />
            ))}

            <div className="px-4 py-3.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Cover size
                </span>
                <span className="text-[14px] tabular-nums text-slate-500 dark:text-[#8e8e93]">
                  {settings.coverSizePct ?? 100}%
                </span>
              </div>
              <IosDottedSlider
                ariaLabel="Cover size"
                min={60}
                max={100}
                step={5}
                value={settings.coverSizePct ?? 100}
                dots={9}
                leftLabel="Smaller"
                rightLabel="Larger"
                onChange={(v) => onUpdateSettings({ coverSizePct: v })}
              />
              <p className="text-[12.5px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                How large the card cover is in the player. Interface size does not change it.
              </p>
            </div>

            <div className="px-4 py-3.5 space-y-2.5">
              <div>
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Cover fade
                </div>
                <div className="mt-0.5 text-[13px] text-slate-500 dark:text-[#8e8e93]">
                  How far up the full screen cover the blur reaches
                </div>
              </div>
              <IosSegmented<'short' | 'medium' | 'long'>
                ariaLabel="Cover fade"
                value={coverFadeSeg}
                options={[
                  { id: 'short', label: 'Short' },
                  { id: 'medium', label: 'Medium' },
                  { id: 'long', label: 'Long' },
                ]}
                onChange={(seg) =>
                  onUpdateSettings({ coverFadePct: segmentToCoverFade(seg) })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div
                  className={`text-[16px] font-medium ${
                    settings.coverArtStyle === 'card'
                      ? 'text-slate-400 dark:text-[#636366]'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  Whole cover
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Keep the sides of a full screen cover. It then ends above the title
                </div>
              </div>
              <IosSwitch
                disabled={settings.coverArtStyle === 'card'}
                checked={settings.wholeCoverInFullscreen}
                label="Whole cover"
                onToggle={() =>
                  onUpdateSettings({ wholeCoverInFullscreen: !settings.wholeCoverInFullscreen })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Moving background
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Colours from the cover drift slowly behind the player, lyrics and queue. They stand still while music is paused.
                </div>
              </div>
              <IosSwitch
                checked={isMovingBgActive}
                label="Moving background"
                onToggle={() =>
                  onUpdateSettings({
                    movingBackground: !isMovingBgActive,
                    theme: {
                      ...settings.theme,
                      backgroundStyle: !isMovingBgActive ? 'mesh-wave' : 'ambient',
                    },
                  })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div
                  className={`text-[16px] font-medium ${
                    isMornye
                      ? 'text-slate-400 dark:text-[#636366]'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  Album art beside lyrics
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Show album art instead of track details in the Material landscape player
                </div>
                {isMornye && (
                  <div className="mt-1 text-[12px] text-slate-400 dark:text-[#636366]">
                    Not used by the Verspor Glass style.
                  </div>
                )}
              </div>
              <IosSwitch
                disabled={isMornye}
                checked={settings.albumArtBesideLyrics}
                label="Album art beside lyrics"
                onToggle={() =>
                  onUpdateSettings({ albumArtBesideLyrics: !settings.albumArtBesideLyrics })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Automatic fullscreen lyrics
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Hide player controls after 5 seconds while lyrics are open. Turn off to keep controls visible while idle
                </div>
              </div>
              <IosSwitch
                checked={settings.autoFullscreenLyrics}
                label="Automatic fullscreen lyrics"
                onToggle={() =>
                  onUpdateSettings({ autoFullscreenLyrics: !settings.autoFullscreenLyrics })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div
                  className={`text-[16px] font-medium ${
                    isMornye
                      ? 'text-slate-400 dark:text-[#636366]'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  Compact player
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  When lyrics are left alone, shrink the player to a slim bar so the lyrics get more room. A tap brings the full player back
                </div>
                {isMornye && (
                  <div className="mt-1 text-[12px] text-slate-400 dark:text-[#636366]">
                    Not used by the Verspor Glass style.
                  </div>
                )}
              </div>
              <IosSwitch
                disabled={isMornye}
                checked={settings.compactPlayerWithLyrics}
                label="Compact player"
                onToggle={() =>
                  onUpdateSettings({ compactPlayerWithLyrics: !settings.compactPlayerWithLyrics })
                }
              />
            </div>
          </IosGroup>
        </div>

        {/* 9. Animated artwork */}
        <div>
          <IosSectionTitle>Animated artwork</IosSectionTitle>
          <IosGroup>
            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Animated artwork
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Play animated covers in the player. Turn off to show still artwork.
                </div>
              </div>
              <IosSwitch
                checked={settings.animatedArtwork}
                label="Animated artwork"
                onToggle={() => onUpdateSettings({ animatedArtwork: !settings.animatedArtwork })}
              />
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Full screen animated artwork
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Animated artwork fills the screen and the controls hide after 5 seconds. Tap the artwork to bring them back.
                </div>
              </div>
              <IosSwitch
                checked={Boolean(settings.fullscreenAnimatedArtwork)}
                label="Full screen animated artwork"
                onToggle={() =>
                  onUpdateSettings({
                    fullscreenAnimatedArtwork: !settings.fullscreenAnimatedArtwork,
                  })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div
                  className={`text-[16px] font-medium ${
                    !settings.fullscreenAnimatedArtwork
                      ? 'text-slate-400 dark:text-[#636366]'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  Hide status bar
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  While animated artwork fills the screen
                </div>
              </div>
              <IosSwitch
                disabled={!settings.fullscreenAnimatedArtwork}
                checked={Boolean(settings.hideStatusBarAnimatedArt)}
                label="Hide status bar"
                onToggle={() =>
                  onUpdateSettings({
                    hideStatusBarAnimatedArt: !settings.hideStatusBarAnimatedArt,
                  })
                }
              />
            </div>
          </IosGroup>
        </div>

        {/* 10. Scrobbling (Last.fm / Libre.fm / ListenBrainz) */}
        <div>
          <IosSectionTitle>Last.fm</IosSectionTitle>
          <IosGroup>
            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Connect Last.fm
                </div>
                <div className="mt-0.5 text-[13px] text-slate-500 dark:text-[#8e8e93]">
                  Track your listening and show what is playing on Last.fm.
                </div>
              </div>
              <IosSwitch
                checked={settings.scrobbleLastFm}
                label="Last.fm scrobbling"
                onToggle={() => onUpdateSettings({ scrobbleLastFm: !settings.scrobbleLastFm })}
              />
            </div>
          </IosGroup>
        </div>

        <div>
          <IosSectionTitle>Libre.fm</IosSectionTitle>
          <IosGroup>
            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Connect Libre.fm
                </div>
                <div className="mt-0.5 text-[13px] text-slate-500 dark:text-[#8e8e93]">
                  Track your listening and show what is playing on Libre.fm.
                </div>
              </div>
              <IosSwitch
                checked={settings.scrobbleLibreFm}
                label="Libre.fm scrobbling"
                onToggle={() => onUpdateSettings({ scrobbleLibreFm: !settings.scrobbleLibreFm })}
              />
            </div>
          </IosGroup>
        </div>

        <div>
          <IosSectionTitle>ListenBrainz</IosSectionTitle>
          <IosGroup>
            <button
              type="button"
              onClick={() => setListenBrainzOpen((v) => !v)}
              className="flex w-full min-h-[60px] items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
            >
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Connect ListenBrainz
                </div>
                <div className="mt-0.5 text-[13px] text-slate-500 dark:text-[#8e8e93]">
                  {settings.scrobbleListenBrainzToken?.trim()
                    ? 'Token saved — tracking plays on ListenBrainz.'
                    : 'Track your listening and show what is playing on ListenBrainz.'}
                </div>
              </div>
              <ChevronRight
                className={`h-4 w-4 shrink-0 text-slate-400 dark:text-[#636366] transition-transform duration-200 ${
                  listenBrainzOpen ? 'rotate-90' : ''
                }`}
                aria-hidden="true"
              />
            </button>
            {listenBrainzOpen && (
              <div className="px-4 py-3">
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
                  className="vesper-glass-input h-11 w-full rounded-xl px-3.5 font-mono text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#636366] focus:outline-none"
                />
              </div>
            )}
          </IosGroup>
        </div>

        {/* 11. Audio output */}
        <div>
          <IosSectionTitle>Audio output</IosSectionTitle>
          <IosGroup>
            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="flex items-center text-[16px] font-medium text-slate-900 dark:text-white">
                  <span>New playback engine</span>
                  <IosBetaBadge />
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Plays through the app&apos;s own engine instead of the phone&apos;s media player. Turn it off if songs fail to play or sound wrong. Applies from the next song.
                </div>
              </div>
              <IosSwitch
                checked={settings.newPlaybackEngine !== false}
                label="New playback engine"
                onToggle={() =>
                  onUpdateSettings({
                    newPlaybackEngine: !(settings.newPlaybackEngine !== false),
                  })
                }
              />
            </div>

            <div className="px-4 py-3.5 space-y-2">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                    Skip silence
                  </div>
                  <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                    Jumps over silent parts of songs. While on, songs are decoded at 16-bit.
                  </div>
                </div>
                <IosSwitch
                  disabled={settings.autoMixEnabled}
                  checked={settings.skipSilence}
                  label="Skip silence"
                  onToggle={() => onUpdateSettings({ skipSilence: !settings.skipSilence })}
                />
              </div>
              {settings.autoMixEnabled && (
                <p className="text-[12px] text-slate-500 dark:text-[#8e8e93]">
                  Off while AutoMix is on.
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Spatial audio
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Lets the system spatialize songs on headphones and speakers that support it. Off plays every song without it.
                </div>
              </div>
              <IosSwitch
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

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium leading-snug text-slate-900 dark:text-white">
                  <span>Hi-res and bit-perfect audio</span>
                  <IosBetaBadge />
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Preserve source precision on compatible outputs. Choose direct USB or AAudio exclusive below; otherwise Android USB output requires Android 14 or later. Applies from the next track, without AutoMix or normalization. System volume may not control direct USB.
                </div>
              </div>
              <IosSwitch
                checked={isHiResBitPerfectActive}
                label="Hi-res and bit-perfect audio"
                onToggle={() => {
                  if (!isHiResBitPerfectActive) {
                    setHiResConfirmOpen(true);
                  } else {
                    onUpdateDsp({ pureMode: false });
                  }
                }}
              />
            </div>
          </IosGroup>
        </div>

        {/* 12. Listening statistics */}
        <div>
          <IosSectionTitle>Listening statistics</IosSectionTitle>
          <IosGroup>
            <button
              type="button"
              onClick={onOpenStats}
              className="flex w-full min-h-[64px] items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
            >
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Listening statistics
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Stored only on this device. Records the built-in player only; pauses, buffering and seeking add no listening time. A play counts after 30 seconds.
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 dark:text-[#636366]" aria-hidden="true" />
            </button>
          </IosGroup>
        </div>

        {/* 13. Extra Verspor Hi-Fi Audio & Controls (preserved cleanly in iOS groups) */}
        <div>
          <IosSectionTitle>Phone Effects &amp; Extras</IosSectionTitle>
          <IosGroup>
            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Use Phone EQ only
                </div>
                <div className="mt-0.5 text-[13px] text-slate-500 dark:text-[#8e8e93]">
                  Disable in-app EQ and let Dolby / SoundAlive handle tuning
                </div>
              </div>
              <IosSwitch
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
              <div className="px-4 py-3.5 space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    const opened = openSystemAudioEffectsPanel();
                    if (!opened) {
                      setEffectsNotice(
                        systemEffectsInfo === null
                          ? 'Phone sound effects launch automatically inside the Android APK.'
                          : 'This phone does not expose an external audio effects panel.'
                      );
                    } else {
                      setEffectsNotice(null);
                    }
                  }}
                  className="flex w-full items-center justify-between gap-3 text-left"
                >
                  <div className="min-w-0">
                    <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                      {systemEffectsInfo?.panelTitle ?? 'Phone Sound Effects'}
                    </div>
                    <div className="mt-0.5 text-[13px] text-slate-500 dark:text-[#8e8e93]">
                      {systemEffectsInfo
                        ? `Open your phone's ${systemEffectsInfo.panelTitle}`
                        : 'Dolby Atmos, DeepField, SoundAlive, or MusicFX'}
                    </div>
                  </div>
                  <Volume2 className="h-5 w-5 shrink-0 text-[#0a84ff]" aria-hidden="true" />
                </button>
                {effectsNotice && (
                  <div className="rounded-xl bg-amber-500/10 px-3 py-2 text-[12px] text-amber-700 dark:text-amber-200">
                    {effectsNotice}
                  </div>
                )}
              </div>
            )}

            {onOpenEarBalanceTest && (
              <button
                type="button"
                onClick={onOpenEarBalanceTest}
                className="flex w-full min-h-[58px] items-center justify-between gap-3 px-4 py-3 text-left hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Headphones className="h-5 w-5 shrink-0 text-[#0a84ff]" aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                      20s Ear Balance &amp; Treble Test
                    </div>
                    <div className="text-[13px] text-slate-500 dark:text-[#8e8e93]">
                      Calibrate stereo balance and airy treble tilt
                    </div>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 dark:text-[#636366]" aria-hidden="true" />
              </button>
            )}

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Lock screen &amp; notification controls
                </div>
              </div>
              <IosSwitch
                checked={settings.enableLockScreenControls}
                label="Lock screen and notification controls"
                onToggle={() =>
                  onUpdateSettings({
                    enableLockScreenControls: !settings.enableLockScreenControls,
                  })
                }
              />
            </div>

            {settings.enableLockScreenControls && (
              <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                <div className="min-w-0">
                  <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                    Live lyric preview on lock screen
                  </div>
                  <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                    Show active synced lyric line in notification shade &amp; Quick Settings tile
                  </div>
                </div>
                <IosSwitch
                  checked={settings.lockScreenLyricNotification ?? true}
                  label="Live lyric preview on lock screen"
                  onToggle={() =>
                    onUpdateSettings({
                      lockScreenLyricNotification: !(settings.lockScreenLyricNotification ?? true),
                    })
                  }
                />
              </div>
            )}

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Live lyric line in Mini Bar
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
                  Replace artist subtitle with active synced lyric while playing
                </div>
              </div>
              <IosSwitch
                checked={settings.liveLyricMiniBarEnabled ?? true}
                label="Live lyric line in Mini Bar"
                onToggle={() =>
                  onUpdateSettings({
                    liveLyricMiniBarEnabled: !(settings.liveLyricMiniBarEnabled ?? true),
                  })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Volume long-press track skip
                </div>
              </div>
              <IosSwitch
                checked={settings.volumeLongPressSkip}
                label="Volume long-press track skip"
                onToggle={() =>
                  onUpdateSettings({ volumeLongPressSkip: !settings.volumeLongPressSkip })
                }
              />
            </div>

            <div className="px-4 py-3.5 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                    Shake phone to skip track
                  </div>
                </div>
                <IosSwitch
                  checked={Boolean(settings.shakeToSkipEnabled)}
                  label="Shake phone to skip next track"
                  onToggle={() =>
                    onUpdateSettings({ shakeToSkipEnabled: !settings.shakeToSkipEnabled })
                  }
                />
              </div>
              {settings.shakeToSkipEnabled && (
                <IosDottedSlider
                  ariaLabel="Shake sensitivity"
                  min={10}
                  max={100}
                  step={5}
                  value={settings.shakeSensitivityPct ?? 45}
                  dots={11}
                  leftLabel="Hard shake"
                  rightLabel="Lighter shake"
                  onChange={(v) => onUpdateSettings({ shakeSensitivityPct: v })}
                />
              )}
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Tap album art for lyrics
                </div>
              </div>
              <IosSwitch
                checked={settings.tapCoverForLyrics ?? true}
                label="Tap album art for lyrics"
                onToggle={() =>
                  onUpdateSettings({ tapCoverForLyrics: !(settings.tapCoverForLyrics ?? true) })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Folder-by auto EQ presets
                </div>
              </div>
              <IosSwitch
                checked={settings.autoSwitchFolderPreset}
                label="Folder-by auto EQ presets"
                onToggle={() =>
                  onUpdateSettings({ autoSwitchFolderPreset: !settings.autoSwitchFolderPreset })
                }
              />
            </div>

            <div className="px-4 py-3.5 space-y-2.5">
              <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                Default play mode
              </div>
              <IosSegmented<RepeatMode>
                ariaLabel="Default play mode"
                value={repeatMode}
                options={[
                  { id: 'folder', label: 'Folder' },
                  { id: 'all', label: 'All' },
                  { id: 'one', label: 'One' },
                  { id: 'once', label: 'Once' },
                  { id: 'off', label: 'Off' },
                ]}
                onChange={onSelectRepeatMode}
              />
            </div>

            <div className="px-4 py-3.5 space-y-2.5">
              <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                Lyrics preview length
              </div>
              <IosSegmented<LyricsPreviewLength>
                ariaLabel="Lyrics preview length"
                value={settings.lyricsPreviewLength}
                options={[
                  { id: 'short', label: 'Short' },
                  { id: 'medium', label: 'Medium' },
                  { id: 'long', label: 'Long' },
                ]}
                onChange={(len) => onUpdateSettings({ lyricsPreviewLength: len })}
              />
            </div>

            <IosPickerRow
              title="Lyrics animation style"
              currentLabel={
                LYRICS_ANIMATION_OPTIONS.find(
                  (o) => o.id === resolveLyricsAnimationStyle(settings.lyricsAnimationStyle)
                )?.label ?? 'Apple Flow'
              }
              value={resolveLyricsAnimationStyle(settings.lyricsAnimationStyle)}
              options={LYRICS_ANIMATION_OPTIONS.map((o) => ({
                id: o.id,
                label: o.label,
                desc: o.description,
              }))}
              onChange={(style) => onUpdateSettings({ lyricsAnimationStyle: style })}
            />

            {/* Ambient Focus Soundscape */}
            <div className="px-4 py-3.5 space-y-3">
              <div>
                <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                  Ambient focus soundscape
                </div>
                <div className="mt-0.5 text-[13px] text-slate-500 dark:text-[#8e8e93]">
                  Layer offline Rain, Ocean, Stream, Vinyl, Cafe or Velvet Noise
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'off', label: 'Off' },
                    { id: 'rain', label: 'Rain' },
                    { id: 'ocean', label: 'Ocean' },
                    { id: 'stream', label: 'Stream' },
                    { id: 'vinyl', label: 'Vinyl' },
                    { id: 'cafe', label: 'Cafe' },
                    { id: 'brown-noise', label: 'Noise' },
                  ] as { id: AmbientSoundMode; label: string }[]
                ).map((opt) => {
                  const active = (settings.ambientSoundMode ?? 'off') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ ambientSoundMode: opt.id })}
                      style={
                        active
                          ? ({ ['--vesper-btn-tint' as string]: accentColor, color: '#ffffff' } as React.CSSProperties)
                          : undefined
                      }
                      className={`min-h-[34px] rounded-full px-3.5 text-[12.5px] font-medium transition-all ${
                        active
                          ? 'vesper-liquid-btn-accent'
                          : 'vesper-liquid-pill text-slate-700 dark:text-[#e5e5ea]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {settings.ambientSoundMode && settings.ambientSoundMode !== 'off' && (
                <div className="space-y-3 pt-1">
                  <IosDottedSlider
                    ariaLabel="Ambient soundscape level"
                    min={5}
                    max={100}
                    step={5}
                    value={settings.ambientSoundVolumePct ?? 42}
                    dots={13}
                    leftLabel="Mix level"
                    rightLabel={`${settings.ambientSoundVolumePct ?? 42}%`}
                    onChange={(v) => onUpdateSettings({ ambientSoundVolumePct: v })}
                  />
                  <IosSegmented<AmbientSoundClarity>
                    ariaLabel="Ambient frequency presence"
                    value={settings.ambientSoundClarity ?? 'crisp'}
                    options={[
                      { id: 'warm', label: 'Warm' },
                      { id: 'balanced', label: 'Balanced' },
                      { id: 'crisp', label: 'Crisp Air' },
                    ]}
                    onChange={(tone) => onUpdateSettings({ ambientSoundClarity: tone })}
                  />
                </div>
              )}
            </div>
          </IosGroup>
        </div>
      </div>
      {hiResConfirmOpen && (
        <div
          className="vesper-glass-backdrop fixed inset-0 z-[90] flex items-center justify-center px-6"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="hires-safety-title"
          aria-describedby="hires-safety-desc"
          onClick={() => setHiResConfirmOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="vesper-glass-dark w-full max-w-[330px] rounded-[32px] border p-6 text-left"
          >
            <h2
              id="hires-safety-title"
              className="text-[20px] font-semibold tracking-tight text-white"
            >
              Check your listening volume
            </h2>
            <p
              id="hires-safety-desc"
              className="mt-3 text-[14.5px] leading-[1.45] text-white/82"
            >
              Direct USB audio can be much louder than normal playback, and phone volume buttons may not control it. Lower your DAC or amplifier volume before starting. When supported, Verspor sets the DAC to at most -40 dB on connection; this does not guarantee a safe listening level on every amplifier or headphone.
            </p>
            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                onClick={() => setHiResConfirmOpen(false)}
                className="vesper-liquid-btn flex h-[50px] w-full items-center justify-center rounded-full text-[16px] font-semibold text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onUpdateDac(activeDac.id, { bitPerfectEnabled: true });
                  onUpdateSettings({ spatialAudio: false });
                  onUpdateDsp({ pureMode: true, crossfeedPct: 0, virtualizerPct: 0 });
                  setHiResConfirmOpen(false);
                }}
                className="vesper-liquid-btn flex h-[50px] w-full items-center justify-center rounded-full text-[16px] font-semibold text-white/90"
              >
                I understand
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
