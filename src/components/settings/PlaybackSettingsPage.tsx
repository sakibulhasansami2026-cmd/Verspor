import { useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Volume2 } from 'lucide-react';
import { getSystemAudioEffectsInfo, openSystemAudioEffectsPanel } from '../../core/androidBridge';
import {
  LYRICS_ANIMATION_OPTIONS,
  resolveLyricsAnimationStyle,
  resolveOtherAppAudioMode,
} from '../../core/libraryEngine';
import type {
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
  repeatMode: RepeatMode;
  accentColor: string;
  onUpdateSettings: (patch: Partial<LibrarySettings>) => void;
  onUpdateDsp: (patch: Partial<DspSettings>) => void;
  onUpdateDac: (id: string, patch: Partial<DacDeviceProfile>) => void;
  onSelectRepeatMode: (mode: RepeatMode) => void;
  onOpenEqualizer: () => void;
  onOpenDac: () => void;
  onOpenStats: () => void;
  onBack: () => void;
}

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
  repeatMode,
  accentColor,
  onUpdateSettings,
  onUpdateDsp,
  onUpdateDac,
  onSelectRepeatMode,
  onOpenEqualizer,
  onOpenDac,
  onOpenStats,
  onBack,
}: PlaybackSettingsPageProps) {
  const [effectsNotice, setEffectsNotice] = useState<string | null>(null);
  const systemEffectsInfo = useMemo(() => getSystemAudioEffectsInfo(), []);
  const isGaplessActive = settings.gaplessPlayback && !settings.autoMixEnabled && dsp.crossfadeSec === 0;
  const isHiResBitPerfectActive = dsp.pureMode && activeDac.bitPerfectEnabled;
  const isSpatialActive =
    settings.spatialAudio && !dsp.pureMode && (dsp.virtualizerPct > 0 || dsp.crossfeedPct > 0);
  return (
    <section className="mx-auto max-w-3xl space-y-6 min-w-0">
      <div className="space-y-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[40px] items-center gap-1 rounded-full pr-3 text-sm font-medium hover:opacity-80"
          style={{ color: accentColor }}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Settings</span>
        </button>
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
          Playback
        </h1>
      </div>

      {/* Player & Hardware Audio */}
      <div className="space-y-2">
        <div className="px-1 text-sm font-medium text-slate-700 dark:text-zinc-300">Player</div>
        <div className="vesper-glass overflow-hidden rounded-3xl divide-y divide-slate-200/70 dark:divide-white/[0.06]">
          <button
            type="button"
            onClick={onOpenDac}
            className="flex w-full min-h-[56px] items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-white/[0.03]"
          >
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                USB DAC & Hardware Output
              </div>
              <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                {activeDac.name} · Step {activeDac.volumeStep}/100 ({activeDac.currentDb} dB)
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
          </button>

          <div className="flex items-center justify-between gap-3 px-5 py-3.5">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Built-in player</div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                Play your lossless tracks directly inside Verspor
              </div>
            </div>
            <Check className="h-4 w-4 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
          </div>
        </div>
      </div>

      {/* Volume and Transitions */}
      <div className="space-y-2">
        <div className="px-1 text-sm font-medium text-slate-700 dark:text-zinc-300">
          Volume and transitions
        </div>
        <div className="vesper-glass rounded-3xl p-5 space-y-5 divide-y divide-slate-200/70 dark:divide-white/[0.06]">
          <button
            type="button"
            onClick={onOpenEqualizer}
            className="flex w-full items-center justify-between gap-3 pb-4 text-left"
          >
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Equalizer</div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                10-band GEQ, 12-band parametric filters, preamp and MSEB tonal tuner
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
          </button>

          <div className="pt-4 space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-slate-900 dark:text-zinc-100">Speed and pitch</span>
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
              onChange={(e) => onUpdateDsp({ playbackSpeed: Number(e.target.value) })}
              className="vesper-slider w-full"
            />
          </div>

          <div className="pt-4 space-y-4">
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
                    <span className="font-medium text-slate-800 dark:text-zinc-200">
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

            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                  Turn quiet songs up
                </div>
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  Raise softer masters toward target loudness (protected by limiter)
                </div>
              </div>
              <GreenSwitch
                checked={settings.turnQuietSongsUp}
                label="Turn quiet songs up"
                onToggle={() => onUpdateSettings({ turnQuietSongsUp: !settings.turnQuietSongsUp })}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Transition Effect */}
      <div className="vesper-glass rounded-3xl p-5 flex items-center justify-between gap-3">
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
          className="h-10 rounded-full border border-slate-200 dark:border-white/[0.12] bg-slate-50 dark:bg-zinc-900 px-3.5 text-xs font-medium text-slate-900 dark:text-zinc-100"
        >
          <option value="none">None</option>
          <option value="crossfade">Smooth Crossfade</option>
          <option value="echo">Echo</option>
          <option value="wash">Ambient Wash</option>
        </select>
      </div>

      {/* Autoplay from Library */}
      <div className="space-y-2">
        <div className="px-1 text-sm font-medium text-slate-700 dark:text-zinc-300">
          Autoplay from your Library
        </div>
        <div className="vesper-glass rounded-3xl p-5 space-y-4 divide-y divide-slate-200/70 dark:divide-white/[0.06]">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                Autoplay from your Library
              </div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                Continue with related songs from your library when the queue ends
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
                Learn from tracks you finish or skip privately on this device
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

      {/* Queue Controls */}
      <div className="space-y-2">
        <div className="px-1 text-sm font-medium text-slate-700 dark:text-zinc-300">Queue</div>
        <div className="vesper-glass rounded-3xl p-5 space-y-4 divide-y divide-slate-200/70 dark:divide-white/[0.06]">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                No duplicates in queue
              </div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                Adding a song already coming up moves it instead of queueing twice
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
                Prevents queued tracks from being reordered or removed accidentally
              </div>
            </div>
            <GreenSwitch
              checked={settings.lockQueue}
              label="Lock queue"
              onToggle={() => onUpdateSettings({ lockQueue: !settings.lockQueue })}
            />
          </div>
        </div>
      </div>

      {/* Automatic Playback */}
      <div className="space-y-2">
        <div className="px-1 text-sm font-medium text-slate-700 dark:text-zinc-300">
          Automatic playback
        </div>
        <div className="vesper-glass rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Pause when muted</div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                Pause at zero volume and resume when raised
              </div>
            </div>
            <GreenSwitch
              checked={settings.pauseWhenMuted}
              label="Pause when muted"
              onToggle={() => onUpdateSettings({ pauseWhenMuted: !settings.pauseWhenMuted })}
            />
          </div>

          <div className="space-y-3 border-t border-slate-200/70 dark:border-white/[0.06] pt-4">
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
                            ? 'Automatically lowers music volume when videos (Facebook/YouTube) or voice notes play'
                            : 'Automatically pauses music when videos, reels, or voice notes play'
                          : 'Uninterrupted HiBy-style focus hold — other apps will not pause or quiet your music'}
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

          <div className="space-y-2 border-t border-slate-200/70 dark:border-white/[0.06] pt-4">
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

          <div className="space-y-2 border-t border-slate-200/70 dark:border-white/[0.06] pt-4">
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
        </div>
      </div>

      {/* Cover Art & Lyrics Experience */}
      <div className="space-y-2">
        <div className="px-1 text-sm font-medium text-slate-700 dark:text-zinc-300">Cover art & Lyrics</div>
        <div className="vesper-glass rounded-3xl p-5 space-y-4 divide-y divide-slate-200/70 dark:divide-white/[0.06]">
          <div className="space-y-2">
            {(
              [
                { id: 'card', title: 'Card', sub: 'Artwork as a framed square card above the controls' },
                { id: 'fullscreen', title: 'Full screen', sub: 'Artwork fills the top of Now Playing and fades into blur' },
              ] as { id: CoverArtStyle; title: string; sub: string }[]
            ).map((opt) => {
              const active = settings.coverArtStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSettings({ coverArtStyle: opt.id })}
                  className="flex w-full items-center justify-between gap-3 py-2 text-left"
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
                    className={`min-h-[36px] rounded-full text-xs font-semibold capitalize ${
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
                Shrink player controls when lyrics are focused so lyrics get more room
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
        </div>
      </div>

      {/* Confirm Loud Volume, Music Haptics, Gapless & AutoMix */}
      <div className="vesper-glass rounded-3xl p-5 space-y-5 divide-y divide-slate-200/70 dark:divide-white/[0.06]">
        <div className="space-y-3">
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

          <div className="grid grid-cols-4 gap-1 rounded-full bg-slate-100 dark:bg-black/35 p-1">
            {([60, 70, 80, 90] as const).map((pct) => {
              const active = settings.loudVolumeThresholdPct === pct;
              return (
                <button
                  key={pct}
                  type="button"
                  onClick={() => onUpdateSettings({ loudVolumeThresholdPct: pct })}
                  className={`min-h-[36px] rounded-full font-mono text-xs font-semibold ${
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
        </div>

        <div className="pt-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Music haptics</div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                Pulse tactile vibration on supported mobile devices along with the beat
              </div>
            </div>
            <GreenSwitch
              checked={settings.musicHapticsEnabled}
              label="Music haptics"
              onToggle={() => onUpdateSettings({ musicHapticsEnabled: !settings.musicHapticsEnabled })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-slate-700 dark:text-zinc-300">Sensitivity</span>
                <span className="font-mono tabular-nums text-slate-500">{settings.hapticsSensitivityPct}%</span>
              </div>
              <input
                type="range"
                aria-label="Haptics sensitivity"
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
              Blend outgoing & incoming songs with smooth crossfade transitions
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
      </div>

      {/* Audio Output & Bit-Perfect Controls */}
      <div className="space-y-2">
        <div className="px-1 text-sm font-medium text-slate-700 dark:text-zinc-300">Audio output</div>
        <div className="vesper-glass rounded-3xl p-5 space-y-4 divide-y divide-slate-200/70 dark:divide-white/[0.06]">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                Hi-res and bit-perfect audio
              </div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                Bypass DSP & mixer resampling to preserve original FLAC/DSD precision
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
              <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Skip silence</div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                Trim silent lead-in and lead-out gaps when DSP is active
              </div>
            </div>
            <GreenSwitch
              checked={settings.skipSilence}
              label="Skip silence"
              onToggle={() => onUpdateSettings({ skipSilence: !settings.skipSilence })}
            />
          </div>

          <div className="flex items-center justify-between gap-3 pt-4">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Spatial audio</div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                Widen stereo stage with Mid-Side virtualizer and binaural headphone crossfeed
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
                        ? `Open your phone’s built-in ${systemEffectsInfo.panelTitle} panel attached to Verspor’s audio session`
                        : `Open ${systemEffectsInfo.panelTitle} for device audio adjustments`
                      : 'Automatically detects Dolby Atmos, DeepField, SoundAlive, Xiaomi Sound, or MusicFX in Android APK'}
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
              <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                Lock screen & notification controls
              </div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                Display artwork, seekbar and play/next transport in system notification panel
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
                Hold Volume Up or Down (~0.5s) to skip Next or Previous track in pocket or lockscreen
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

          <div className="flex items-center justify-between gap-3 pt-4">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                Folder-by auto EQ &amp; MSEB presets
              </div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                Automatically load saved EQ/MSEB tuning when playing tracks from a configured folder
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

          <div className="flex items-center justify-between gap-3 pt-4">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                Shake phone to skip track
              </div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                Firmly shake your phone to jump to the next track without touching the screen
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
        </div>
      </div>

      {/* Offline Ambient Focus Soundscape */}
      <div className="space-y-2">
        <div className="px-1 text-sm font-medium text-slate-700 dark:text-zinc-300">
          Ambient Focus Soundscape
        </div>
        <div className="vesper-glass rounded-3xl p-5 space-y-4">
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
              Procedural Background Texture (100% Offline)
            </div>
            <div className="text-xs text-slate-500 dark:text-zinc-400">
              Mix gentle Rain, Vinyl Crackle, Cafe Atmosphere, or Deep Brown Noise beneath music
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {(
              [
                { id: 'off', label: 'Off' },
                { id: 'rain', label: 'Rain' },
                { id: 'vinyl', label: 'Vinyl' },
                { id: 'cafe', label: 'Cafe' },
                { id: 'brown-noise', label: 'Deep Noise' },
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
                      ? { backgroundColor: accentColor, color: '#ffffff' }
                      : undefined
                  }
                  className={`min-h-[40px] rounded-2xl px-3 text-xs font-semibold transition-colors ${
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
            <div className="flex items-center gap-3 pt-1">
              <span className="text-xs text-slate-500 dark:text-zinc-400 shrink-0">Ambience Mix</span>
              <input
                type="range"
                aria-label="Ambient soundscape level"
                min={5}
                max={80}
                value={settings.ambientSoundVolumePct ?? 28}
                onChange={(e) => onUpdateSettings({ ambientSoundVolumePct: Number(e.target.value) })}
                className="vesper-slider flex-1 min-w-0"
              />
              <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-zinc-200 w-10 text-right">
                {settings.ambientSoundVolumePct ?? 28}%
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Scrobbling */}
      <div className="space-y-2">
        <div className="px-1 text-sm font-medium text-slate-700 dark:text-zinc-300">Scrobbling</div>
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
              className="h-10 w-full rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-black/35 px-3.5 font-mono text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400"
            />
          </div>
        </div>
      </div>

      {/* Listening Statistics Link */}
      <button
        type="button"
        onClick={onOpenStats}
        className="vesper-glass flex w-full items-center justify-between gap-3 rounded-3xl p-5 text-left hover:bg-white/90 dark:hover:bg-white/[0.06]"
      >
        <div className="min-w-0">
          <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Listening statistics</div>
          <div className="text-xs text-slate-500 dark:text-zinc-400">
            View lossless play ratio, top artists & rewind summary stored locally on this device
          </div>
        </div>
        <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
      </button>
    </section>
  );
}
