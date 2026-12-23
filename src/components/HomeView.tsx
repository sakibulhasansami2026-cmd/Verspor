import { memo, useMemo } from 'react';
import {
  AudioLines,
  ChevronRight,
  Disc3,
  FolderSearch,
  Pause,
  Play,
  RefreshCw,
  Search,
  Settings2,
  Shuffle,
  Sparkles,
  TrendingUp,
  Usb,
} from 'lucide-react';
import { buildSmartDailyMixes, formatDuration, formatSampleRate, isHiResTrack } from '../core/libraryEngine';
import { MOOD_MIX_MODES } from '../core/moodMixEngine';
import { isOtherAppStyle } from '../core/themeStyles';
import type { HomeSectionId, LibrarySettings, LibraryTab, MoodMixMode, PlayHistoryEntry, Track } from '../core/types';
import { AlbumCover } from './AlbumCover';

interface HomeViewProps {
  tracks: Track[];
  recentTracks: Track[];
  currentTrack: Track | null;
  isPlaying: boolean;
  isScanning: boolean;
  scanStatusNotice?: string | null;
  storagePermissionGranted: boolean;
  savedFolderLabel: string | null;
  localTrackCount: number;
  currentTimeSec: number;
  settings: LibrarySettings;
  accentColor: string;
  accentInkColor: string;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  onOpenLibrarySection: (tab: LibraryTab) => void;
  onGrantAndAutoScan: () => void;
  onPickAudioFiles: () => void;
  onTogglePlay: () => void;
  onOpenNowPlaying: () => void;
  onPlayTrack: (track: Track, queue?: Track[]) => void;
  onPlayAlbum: (albumTracks: Track[]) => void;
  onShuffleLibrary?: () => void;
  onOpenEqualizer?: () => void;
  onOpenDac?: () => void;
  onOpenStats?: () => void;
  usbDacConnected?: boolean;
  playHistoryEntries?: PlayHistoryEntry[];
  onStartMoodMix?: (mode: MoodMixMode, seedTrack?: Track | null) => void;
  activeMoodMixMode?: MoodMixMode | null;
}

export const HomeView = memo(function HomeView({
  tracks,
  recentTracks,
  currentTrack,
  isPlaying,
  isScanning,
  scanStatusNotice = null,
  storagePermissionGranted,
  savedFolderLabel,
  localTrackCount,
  currentTimeSec,
  settings,
  accentColor,
  accentInkColor,
  onOpenSearch,
  onOpenSettings,
  onOpenLibrarySection,
  onGrantAndAutoScan,
  onPickAudioFiles,
  onTogglePlay,
  onOpenNowPlaying,
  onPlayTrack,
  onPlayAlbum,
  onShuffleLibrary,
  onOpenEqualizer,
  onOpenDac,
  onOpenStats,
  usbDacConnected = false,
  playHistoryEntries = [],
  onStartMoodMix,
  activeMoodMixMode = null,
}: HomeViewProps) {
  const appStyle = settings.theme.appStyle;
  const isMaterial = appStyle === 'material';
  const isCustomOther = isOtherAppStyle(appStyle);
  const isMinimalUi = Boolean(settings.theme.minimalUi);

  const albums = useMemo(() => {
    const map = new Map<
      string,
      {
        album: string;
        artist: string;
        artUrl: string | null;
        dominantColor: string;
        addedAt: number;
        isHiRes: boolean;
        tracks: Track[];
      }
    >();
    for (const t of tracks) {
      const existing = map.get(t.album);
      if (existing) {
        existing.tracks.push(t);
        existing.addedAt = Math.max(existing.addedAt, t.addedAt);
        existing.isHiRes = existing.isHiRes || isHiResTrack(t);
      } else {
        map.set(t.album, {
          album: t.album,
          artist: t.albumArtist,
          artUrl: t.artUrl,
          dominantColor: t.dominantColor,
          addedAt: t.addedAt,
          isHiRes: isHiResTrack(t),
          tracks: [t],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.addedAt - a.addedAt);
  }, [tracks]);

  const recentPlayedItems = useMemo(() => {
    if (recentTracks.length > 0) return recentTracks.slice(0, 8);
    return tracks.slice(0, 8);
  }, [recentTracks, tracks]);

  const recommendedTracks = useMemo(() => {
    const recentIds = new Set(recentTracks.map((t) => t.id));
    const candidates = tracks.filter((t) => !recentIds.has(t.id) || isHiResTrack(t));
    return (candidates.length > 0 ? candidates : tracks)
      .slice()
      .sort((a, b) => b.sampleRateHz - a.sampleRateHz || b.addedAt - a.addedAt)
      .slice(0, 8);
  }, [tracks, recentTracks]);

  const quickPlayTracks = useMemo(() => {
    const merged: Track[] = [];
    const seen = new Set<string>();
    for (const t of [...recentPlayedItems, ...tracks]) {
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      merged.push(t);
      if (merged.length >= 6) break;
    }
    return merged;
  }, [recentPlayedItems, tracks]);

  const smartDailyMixes = useMemo(
    () => buildSmartDailyMixes(tracks, playHistoryEntries),
    [tracks, playHistoryEntries]
  );

  const progressPct =
    currentTrack && currentTrack.durationSec > 0
      ? Math.min(100, (currentTimeSec / currentTrack.durationSec) * 100)
      : 0;

  const hiResCount = useMemo(() => tracks.filter((t) => isHiResTrack(t)).length, [tracks]);

  const homeTitle = settings.language === 'bn' ? 'হোম' : 'Home';
  const materialGreeting = settings.language === 'bn' ? 'সুরের জগতে স্বাগতম' : 'Time to unwind';

  const isGlassLayout = !isMaterial && !isCustomOther;

  const scanPromptStrip = (!storagePermissionGranted || localTrackCount === 0) && (
    <div
      className={`${
        isGlassLayout ? 'vesper-glass-inset' : 'vesper-glass-subtle'
      } flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-[22px] px-4 py-3`}
    >
      <div className="min-w-0">
        <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
          {savedFolderLabel ? `Connected: ${savedFolderLabel}` : 'Scan Device Music'}
        </div>
        <div className="text-xs text-slate-500 dark:text-zinc-400">
          {scanStatusNotice || 'Grant folder access once to index FLAC & local audio offline.'}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <button
          type="button"
          disabled={isScanning}
          onClick={onPickAudioFiles}
          className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 px-3.5 text-xs font-semibold text-slate-800 dark:text-zinc-100 disabled:opacity-60 ${
            isGlassLayout
              ? 'vesper-liquid-btn rounded-full'
              : 'rounded-xl border border-slate-200 dark:border-white/[0.12] hover:bg-slate-100 dark:hover:bg-white/[0.08]'
          }`}
        >
          <span>Select Files</span>
        </button>
        <button
          type="button"
          disabled={isScanning}
          onClick={onGrantAndAutoScan}
          style={
            isGlassLayout
              ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
              : { backgroundColor: accentColor, color: accentInkColor }
          }
          className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-60 ${
            isGlassLayout ? 'vesper-liquid-btn-accent rounded-full' : 'rounded-xl'
          }`}
        >
          {isScanning ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <FolderSearch className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{isScanning ? 'Scanning...' : 'Allow & Auto-Scan'}</span>
        </button>
      </div>
    </div>
  );

  if (isCustomOther) {
    const isWarmTube = appStyle === 'warm-tube';
    const isObsidian = appStyle === 'obsidian-studio';
    const isNordic = appStyle === 'nordic-paper';
    const isMatcha = appStyle === 'midnight-matcha';
    const isWalkman = appStyle === 'walkman-retro';

    const customGreeting = isWarmTube
      ? settings.language === 'bn'
        ? 'সন্ধ্যার রাগ ও অ্যানালগ'
        : 'Evening Listening'
      : isObsidian
      ? settings.language === 'bn'
        ? 'মাস্টারিং কনসোল'
        : 'Master Console'
      : isNordic
      ? settings.language === 'bn'
        ? 'সংগীত সংগ্রহ'
        : 'Listening Journal'
      : isMatcha
      ? settings.language === 'bn'
        ? 'নীরব সুরের বাগান'
        : 'Matcha Sanctuary'
      : settings.language === 'bn'
      ? 'পোর্টেবল হাই-রেজ ডেক'
      : 'Hi-Res Walkman Deck';

    const cardRadius = isObsidian || isWalkman ? 'rounded-lg' : isNordic ? 'rounded-xl' : isWarmTube ? 'rounded-[18px]' : 'rounded-[26px]';
    const artRadius = isObsidian || isWalkman ? 'rounded-md' : isNordic ? 'rounded-lg' : isWarmTube ? 'rounded-xl' : 'rounded-2xl';
    const btnRadius = isObsidian || isWalkman ? 'rounded-md' : isNordic ? 'rounded-lg' : 'rounded-full';

    return (
      <section className="space-y-6">
        {/* Bespoke Header */}
        <div
          className={`flex items-end justify-between gap-4 ${
            isNordic || isObsidian ? 'border-b border-[var(--theme-border)] pb-4' : 'pt-1'
          }`}
        >
          <div className="min-w-0 space-y-1">
            {!isMinimalUi && (isObsidian || isWalkman || isWarmTube) && (
              <div className="font-mono text-[11px] uppercase tracking-widest text-slate-500 dark:text-zinc-400">
                <span style={{ color: accentColor }}>{tracks.length} TRACKS</span> · {hiResCount} HI-RES
              </div>
            )}
            <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight text-slate-900 dark:text-zinc-50 truncate">
              {customGreeting}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenSearch}
              aria-label="Open search"
              className={`vesper-glass-subtle flex h-10 w-10 items-center justify-center ${btnRadius} text-slate-700 dark:text-zinc-200 hover:opacity-90`}
            >
              <Search className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open settings"
              className={`vesper-glass-subtle flex h-10 w-10 items-center justify-center ${btnRadius} hover:opacity-90`}
              style={{ color: accentColor }}
            >
              <Settings2 className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          </div>
        </div>

        {scanPromptStrip}

        {/* Bespoke Hero Deck per Theme */}
        {currentTrack && isWalkman && (
          <div className="vesper-glass p-4 sm:p-5 space-y-4">
            {/* Recessed LCD Dot-Matrix Window */}
            <div className="rounded-md border-2 border-slate-700/60 bg-[#0b1914] p-3.5 sm:p-4 text-emerald-300 shadow-inner">
              <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-widest text-emerald-400/75 pb-2 border-b border-emerald-500/20">
                <span>{isPlaying ? 'PLAYING ▶' : 'PAUSED ⏸'}</span>
                <span>
                  {currentTrack.codec} · {currentTrack.bitDepth}BIT/{formatSampleRate(currentTrack.sampleRateHz)}
                </span>
              </div>
              <button
                type="button"
                onClick={onOpenNowPlaying}
                className="mt-3 flex w-full items-center gap-3.5 text-left"
              >
                <AlbumCover
                  artUrl={currentTrack.artUrl}
                  title={currentTrack.album}
                  dominantColor={currentTrack.dominantColor}
                  size="sm"
                  className="h-14 w-14 shrink-0 rounded-md border border-emerald-400/30"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="font-mono text-sm sm:text-base font-bold text-emerald-100 truncate">
                    {currentTrack.title}
                  </div>
                  <div className="font-mono text-xs text-emerald-300/80 truncate">
                    {currentTrack.artist} — {currentTrack.album}
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-sm bg-emerald-950">
                      <div
                        className="h-full transition-all duration-300"
                        style={{ width: `${progressPct}%`, backgroundColor: accentColor }}
                      />
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-emerald-200 shrink-0">
                      {formatDuration(currentTimeSec)}/{formatDuration(currentTrack.durationSec)}
                    </span>
                  </div>
                </div>
              </button>
            </div>

            {/* Physical Chamfered Transport & Rack Keys */}
            <div className={`grid ${usbDacConnected ? 'grid-cols-4' : 'grid-cols-3'} gap-2`}>
              <button
                type="button"
                onClick={onTogglePlay}
                style={{ backgroundColor: accentColor, color: accentInkColor }}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-md font-mono text-xs font-bold uppercase tracking-wider shadow active:translate-y-0.5"
              >
                {isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current" />}
                <span className="hidden sm:inline">{isPlaying ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onShuffleLibrary) onShuffleLibrary();
                }}
                className="vesper-glass-subtle flex min-h-[44px] items-center justify-center gap-1.5 rounded-md font-mono text-xs font-semibold text-slate-800 dark:text-zinc-100 active:translate-y-0.5"
              >
                <Shuffle className="h-3.5 w-3.5" style={{ color: accentColor }} />
                <span>Mix</span>
              </button>
              <button
                type="button"
                onClick={() => (onOpenEqualizer ? onOpenEqualizer() : onOpenNowPlaying())}
                className="vesper-glass-subtle flex min-h-[44px] items-center justify-center gap-1.5 rounded-md font-mono text-xs font-semibold text-slate-800 dark:text-zinc-100 active:translate-y-0.5"
              >
                <AudioLines className="h-3.5 w-3.5" style={{ color: accentColor }} />
                <span>EQ</span>
              </button>
              {usbDacConnected && (
                <button
                  type="button"
                  onClick={() => (onOpenDac ? onOpenDac() : onOpenLibrarySection('folders'))}
                  className="vesper-glass-subtle flex min-h-[44px] items-center justify-center gap-1.5 rounded-md font-mono text-xs font-semibold text-slate-800 dark:text-zinc-100 active:translate-y-0.5"
                >
                  <Usb className="h-3.5 w-3.5" style={{ color: accentColor }} />
                  <span>DAC</span>
                </button>
              )}
            </div>
          </div>
        )}

        {currentTrack && isObsidian && (
          <div className="vesper-glass p-4 sm:p-5 space-y-4">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={onOpenNowPlaying}
                className="shrink-0"
                aria-label={`Open ${currentTrack.title}`}
              >
                <AlbumCover
                  artUrl={currentTrack.artUrl}
                  title={currentTrack.album}
                  dominantColor={currentTrack.dominantColor}
                  size="md"
                  className="h-20 w-20 rounded-md border border-[var(--theme-border)]"
                />
              </button>
              <button
                type="button"
                onClick={onOpenNowPlaying}
                className="min-w-0 flex-1 text-left space-y-1.5"
              >
                <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider" style={{ color: accentColor }}>
                  <span>{currentTrack.codec}</span>
                  <span>·</span>
                  <span>{currentTrack.bitDepth}BIT / {formatSampleRate(currentTrack.sampleRateHz)}</span>
                </div>
                <div className="font-display text-lg sm:text-xl font-bold truncate text-slate-900 dark:text-zinc-50">
                  {currentTrack.title}
                </div>
                <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                  {currentTrack.artist} · {currentTrack.album}
                </div>
                <div className="flex items-center gap-2 pt-0.5">
                  <div className="h-[2px] flex-1 bg-slate-200 dark:bg-white/[0.1]">
                    <div className="h-full" style={{ width: `${progressPct}%`, backgroundColor: accentColor }} />
                  </div>
                  <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-zinc-400">
                    {formatDuration(currentTimeSec)}
                  </span>
                </div>
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                style={{ backgroundColor: accentColor, color: accentInkColor }}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md hover:opacity-90"
              >
                {isPlaying ? <Pause className="h-5 w-5 fill-current" /> : <Play className="h-5 w-5 fill-current ml-0.5" />}
              </button>
            </div>
            <div className={`grid ${usbDacConnected ? 'grid-cols-4' : 'grid-cols-3'} gap-2 pt-2 border-t border-[var(--theme-border)]`}>
              <button
                type="button"
                onClick={() => onShuffleLibrary?.()}
                className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-md border border-[var(--theme-border)] text-xs font-mono text-slate-700 dark:text-zinc-200 hover:border-[var(--theme-border-strong)]"
              >
                <Shuffle className="h-3.5 w-3.5" style={{ color: accentColor }} />
                <span className="hidden sm:inline">Shuffle</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenEqualizer?.()}
                className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-md border border-[var(--theme-border)] text-xs font-mono text-slate-700 dark:text-zinc-200 hover:border-[var(--theme-border-strong)]"
              >
                <AudioLines className="h-3.5 w-3.5" style={{ color: accentColor }} />
                <span className="hidden sm:inline">PEQ</span>
              </button>
              {usbDacConnected && (
                <button
                  type="button"
                  onClick={() => onOpenDac?.()}
                  className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-md border border-[var(--theme-border)] text-xs font-mono text-slate-700 dark:text-zinc-200 hover:border-[var(--theme-border-strong)]"
                >
                  <Usb className="h-3.5 w-3.5" style={{ color: accentColor }} />
                  <span className="hidden sm:inline">DAC</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => (onOpenStats ? onOpenStats() : onOpenSettings())}
                className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-md border border-[var(--theme-border)] text-xs font-mono text-slate-700 dark:text-zinc-200 hover:border-[var(--theme-border-strong)]"
              >
                <TrendingUp className="h-3.5 w-3.5" style={{ color: accentColor }} />
                <span className="hidden sm:inline">Stats</span>
              </button>
            </div>
          </div>
        )}

        {currentTrack && isWarmTube && (
          <div className="vesper-glass p-5 space-y-4">
            <div className="flex items-center justify-between text-xs font-mono text-amber-700 dark:text-amber-300/80">
              <span className="inline-flex items-center gap-2">
                <Disc3 className={`h-4 w-4 ${isPlaying ? 'vesper-spin-reel' : ''}`} style={{ color: accentColor }} />
                <span>CLASS-A VALVE STAGE</span>
              </span>
              <span className="tabular-nums">
                {formatDuration(currentTimeSec)} / {formatDuration(currentTrack.durationSec)}
              </span>
            </div>
            <div className="flex items-center gap-4">
              <button type="button" onClick={onOpenNowPlaying} className="shrink-0">
                <AlbumCover
                  artUrl={currentTrack.artUrl}
                  title={currentTrack.album}
                  dominantColor={currentTrack.dominantColor}
                  size="md"
                  className="h-20 w-20 sm:h-24 sm:w-24 rounded-xl border border-amber-500/35 shadow-lg"
                />
              </button>
              <button type="button" onClick={onOpenNowPlaying} className="min-w-0 flex-1 text-left space-y-1.5">
                <h2 className="font-display text-xl sm:text-2xl font-bold truncate text-slate-900 dark:text-amber-50">
                  {currentTrack.title}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-amber-200/75 truncate">
                  {currentTrack.artist} · {currentTrack.album}
                </p>
                <div className="h-1 w-full overflow-hidden rounded-full bg-amber-950/20 dark:bg-white/[0.08] mt-2">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${progressPct}%`,
                      backgroundColor: accentColor,
                      boxShadow: `0 0 10px ${accentColor}`,
                    }}
                  />
                </div>
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause' : 'Resume'}
                style={{ backgroundColor: accentColor, color: accentInkColor }}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full shadow-lg hover:opacity-95"
              >
                {isPlaying ? <Pause className="h-5 w-5 fill-current" /> : <Play className="h-5 w-5 fill-current ml-0.5" />}
              </button>
            </div>
            <div className="flex items-center gap-2 pt-1 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => onShuffleLibrary?.()}
                className="vesper-glass-subtle inline-flex min-h-[36px] shrink-0 items-center gap-1.5 px-3.5 text-xs font-semibold text-slate-800 dark:text-amber-100"
              >
                <Shuffle className="h-3.5 w-3.5" style={{ color: accentColor }} />
                <span>Shuffle</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenEqualizer?.()}
                className="vesper-glass-subtle inline-flex min-h-[36px] shrink-0 items-center gap-1.5 px-3.5 text-xs font-semibold text-slate-800 dark:text-amber-100"
              >
                <AudioLines className="h-3.5 w-3.5" style={{ color: accentColor }} />
                <span>Tube EQ / MSEB</span>
              </button>
              {usbDacConnected && (
                <button
                  type="button"
                  onClick={() => onOpenDac?.()}
                  className="vesper-glass-subtle inline-flex min-h-[36px] shrink-0 items-center gap-1.5 px-3.5 text-xs font-semibold text-slate-800 dark:text-amber-100"
                >
                  <Usb className="h-3.5 w-3.5" style={{ color: accentColor }} />
                  <span>USB DAC</span>
                </button>
              )}
            </div>
          </div>
        )}

        {currentTrack && (isNordic || isMatcha) && (
          <div className={`vesper-glass ${cardRadius} p-4 sm:p-5`}>
            <div className="flex items-center gap-4">
              <button type="button" onClick={onOpenNowPlaying} className="shrink-0">
                <AlbumCover
                  artUrl={currentTrack.artUrl}
                  title={currentTrack.album}
                  dominantColor={currentTrack.dominantColor}
                  size="md"
                  className={`h-20 w-20 sm:h-24 sm:w-24 ${artRadius}`}
                />
              </button>
              <div className="min-w-0 flex-1 space-y-2">
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                  {isNordic ? 'Featured Edition' : 'Now Resonating'}
                </div>
                <button type="button" onClick={onOpenNowPlaying} className="block w-full text-left">
                  <h2 className="font-display text-xl font-bold truncate text-slate-900 dark:text-zinc-50">
                    {currentTrack.title}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-zinc-300 truncate">
                    {currentTrack.artist} · {currentTrack.album}
                  </p>
                </button>
                <div className="h-1 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.1]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${progressPct}%`, backgroundColor: accentColor }}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause' : 'Resume'}
                style={{ backgroundColor: accentColor, color: accentInkColor }}
                className={`flex h-12 w-12 shrink-0 items-center justify-center ${btnRadius} transition-transform hover:opacity-95 active:scale-95`}
              >
                {isPlaying ? <Pause className="h-5 w-5 fill-current" /> : <Play className="h-5 w-5 fill-current ml-0.5" />}
              </button>
            </div>
          </div>
        )}

        {/* Smart Daily Mixes styled for active Others layout */}
        {!isMinimalUi && smartDailyMixes.length > 0 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 font-display text-lg font-semibold text-slate-900 dark:text-zinc-100">
                <Sparkles className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                <span>
                  {isWarmTube
                    ? 'Curated Sessions'
                    : isObsidian
                    ? 'Console Mixes'
                    : isNordic
                    ? 'Editorial Mixes'
                    : isWalkman
                    ? 'Cassette Mixes'
                    : 'Matcha Mixes'}
                </span>
              </div>
              {onStartMoodMix && tracks.length >= 2 && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {MOOD_MIX_MODES.map((m) => {
                    const selected = activeMoodMixMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onStartMoodMix(m.id, currentTrack)}
                        aria-pressed={selected}
                        style={
                          selected
                            ? { backgroundColor: accentColor, color: accentInkColor }
                            : undefined
                        }
                        className={`inline-flex min-h-[34px] shrink-0 items-center ${btnRadius} px-3 text-xs font-semibold transition-colors ${
                          selected
                            ? ''
                            : 'vesper-glass text-slate-700 dark:text-zinc-200 hover:opacity-90'
                        }`}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {smartDailyMixes.map((mix) => {
                const lead = mix.tracks[0];
                return (
                  <button
                    key={mix.id}
                    type="button"
                    onClick={() => lead && onPlayTrack(lead, mix.tracks)}
                    className={`vesper-glass ${cardRadius} group flex flex-col justify-between gap-2.5 p-3.5 text-left transition-transform hover:-translate-y-0.5`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <AlbumCover
                        artUrl={lead?.artUrl ?? null}
                        title={lead?.album ?? mix.title}
                        dominantColor={mix.accentTint}
                        size="sm"
                        className={`h-11 w-11 shrink-0 ${artRadius}`}
                      />
                      <span
                        className={`flex h-8 w-8 items-center justify-center ${btnRadius} shrink-0`}
                        style={{ backgroundColor: accentColor, color: accentInkColor }}
                      >
                        <Play className="h-3.5 w-3.5 fill-current ml-0.5" aria-hidden="true" />
                      </span>
                    </div>
                    <div className="min-w-0">
                      <div className="truncate font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
                        {mix.title}
                      </div>
                      <div className="truncate text-[11px] text-slate-500 dark:text-zinc-400">
                        {mix.tracks.length} tracks · {mix.subtitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Quick Albums Index */}
        {settings.showTopPicks && albums.length > 0 && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => onOpenLibrarySection('albums')}
              className="inline-flex items-center gap-1 font-display text-lg font-semibold text-slate-900 dark:text-zinc-100 hover:opacity-80"
            >
              <span>Albums</span>
              <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
            </button>
            <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1 md:grid md:grid-cols-4 lg:grid-cols-6 md:overflow-visible">
              {albums.slice(0, 6).map((alb) => (
                <button
                  key={alb.album}
                  type="button"
                  onClick={() => onPlayAlbum(alb.tracks)}
                  className={`vesper-glass ${cardRadius} group w-[136px] sm:w-[148px] md:w-auto shrink-0 p-2 text-left transition-transform hover:-translate-y-0.5`}
                >
                  <AlbumCover
                    artUrl={alb.artUrl}
                    title={alb.album}
                    dominantColor={alb.dominantColor}
                    size="md"
                    className={`aspect-square w-full ${artRadius}`}
                  />
                  <div className="mt-2 truncate font-display text-xs font-semibold text-slate-900 dark:text-zinc-100">
                    {alb.album}
                  </div>
                  <div className="truncate text-[11px] text-slate-500 dark:text-zinc-400">
                    {alb.artist}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Recent / Quick Play List */}
        {settings.showRecentlyPlayed && recentPlayedItems.length > 0 && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => onOpenLibrarySection('songs')}
              className="inline-flex items-center gap-1 font-display text-lg font-semibold text-slate-900 dark:text-zinc-100 hover:opacity-80"
            >
              <span>Recently Played</span>
              <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
            </button>
            <div className={`vesper-glass ${cardRadius} overflow-hidden divide-y divide-slate-200/70 dark:divide-white/[0.06]`}>
              {recentPlayedItems.slice(0, 6).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onPlayTrack(t, recentPlayedItems)}
                  className="vesper-fast-row flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-colors"
                >
                  <AlbumCover
                    artUrl={t.artUrl}
                    title={t.album}
                    dominantColor={t.dominantColor}
                    size="sm"
                    className={`h-10 w-10 shrink-0 ${artRadius}`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-slate-900 dark:text-zinc-100">
                      {t.title}
                    </div>
                    <div className="truncate text-xs text-slate-500 dark:text-zinc-400">
                      {t.artist} · {t.codec}
                    </div>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-slate-400 dark:text-zinc-500 shrink-0">
                    {formatDuration(t.durationSec)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
    );
  }

  if (isMaterial) {
    return (
      <section className="space-y-6">
        {/* Material Expressive Greeting Header */}
        <div className="flex items-center justify-between gap-4 pt-1">
          <div className="min-w-0 space-y-0.5">
            <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight text-slate-900 dark:text-zinc-50 truncate">
              {materialGreeting}
            </h1>
            <p className="text-xs font-mono text-slate-500 dark:text-zinc-400">
              <span className="tabular-nums">{tracks.length}</span> tracks ·{' '}
              <span className="tabular-nums" style={{ color: accentColor }}>
                {hiResCount} hi-res
              </span>
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenEqualizer && (
              <button
                type="button"
                onClick={onOpenEqualizer}
                aria-label="Open equalizer"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--mat-border)] bg-[var(--mat-card)] text-slate-700 dark:text-zinc-200 hover:bg-[var(--mat-card-alt)] transition-colors"
              >
                <AudioLines className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={onOpenSearch}
              aria-label="Open search"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--mat-border)] bg-[var(--mat-card)] text-slate-700 dark:text-zinc-200 hover:bg-[var(--mat-card-alt)] transition-colors"
            >
              <Search className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open settings"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--mat-border)] bg-[var(--mat-card)] hover:bg-[var(--mat-card-alt)] transition-colors"
              style={{ color: accentColor }}
            >
              <Settings2 className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* First-Launch Storage Permission & Auto-Scan Strip */}
        {(!storagePermissionGranted || localTrackCount === 0) && (
          <div
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-[24px] border border-[var(--mat-border)] px-4 py-3.5"
            style={{ backgroundColor: 'var(--mat-card)' }}
          >
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                {savedFolderLabel ? `Connected: ${savedFolderLabel}` : 'Scan Device Music'}
              </div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                {scanStatusNotice || 'Grant folder access once to index FLAC & local audio offline.'}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isScanning}
                onClick={onPickAudioFiles}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full border border-[var(--mat-border-strong)] bg-[var(--mat-card-alt)] px-4 text-xs font-semibold text-slate-800 dark:text-zinc-100 hover:opacity-90 disabled:opacity-60"
              >
                <span>Select Files</span>
              </button>
              <button
                type="button"
                disabled={isScanning}
                onClick={onGrantAndAutoScan}
                style={{ backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full border border-[var(--mat-border)] px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-60"
              >
                {isScanning ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <FolderSearch className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{isScanning ? 'Scanning...' : 'Allow & Auto-Scan'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Continue listening expressive M3 container card */}
        {settings.showContinueListening && currentTrack && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="text-base font-semibold text-slate-900 dark:text-zinc-100">
                Continue listening
              </div>
              <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-zinc-400">
                {currentTrack.codec} ·{' '}
                {currentTrack.codec === 'DSD' ? '1-bit' : `${currentTrack.bitDepth}-bit`} /{' '}
                {formatSampleRate(currentTrack.sampleRateHz)}
              </span>
            </div>
            <div
              className="rounded-[28px] p-4 sm:p-5 flex items-center gap-4 border border-[var(--mat-border-strong)]"
              style={{
                backgroundColor: 'var(--mat-container)',
                color: 'var(--mat-on-container)',
              }}
            >
              <button
                type="button"
                onClick={onOpenNowPlaying}
                aria-label={`Open ${currentTrack.title} in Now Playing`}
                className="shrink-0"
              >
                <AlbumCover
                  artUrl={currentTrack.artUrl}
                  title={currentTrack.album}
                  dominantColor={currentTrack.dominantColor}
                  size="md"
                  className="h-16 w-16 sm:h-20 sm:w-20 rounded-2xl border border-black/10 dark:border-white/10"
                />
              </button>

              <button
                type="button"
                onClick={onOpenNowPlaying}
                className="min-w-0 flex-1 text-left space-y-2"
              >
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold tracking-tight truncate">
                    {currentTrack.title}
                  </h2>
                  <p className="text-xs sm:text-sm opacity-80 truncate">
                    {currentTrack.artist} · {currentTrack.album}
                  </p>
                </div>

                <div className="space-y-1">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-current/15">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${progressPct}%`, backgroundColor: accentColor }}
                    />
                  </div>
                  <div className="flex items-center justify-between font-mono text-[10px] tabular-nums opacity-75">
                    <span>{formatDuration(currentTimeSec)}</span>
                    <span>{formatDuration(currentTrack.durationSec)}</span>
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause' : 'Resume'}
                style={{ backgroundColor: accentColor, color: accentInkColor }}
                className={`flex h-13 w-13 shrink-0 items-center justify-center transition-all duration-300 hover:opacity-95 active:scale-95 ${
                  isPlaying ? 'rounded-full' : 'rounded-[18px]'
                }`}
              >
                {isPlaying ? (
                  <Pause className="h-5 w-5 fill-current" aria-hidden="true" />
                ) : (
                  <Play className="h-5 w-5 fill-current ml-0.5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        )}

        {/* Shortcuts 2x2 Material Tonal Tiles */}
        {!isMinimalUi && (
        <div className="space-y-2.5">
          <div className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            Shortcuts
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => {
                if (onShuffleLibrary) {
                  onShuffleLibrary();
                } else if (tracks.length > 0) {
                  const shuffled = [...tracks].sort(() => Math.random() - 0.5);
                  onPlayTrack(shuffled[0], shuffled);
                }
              }}
              style={{
                backgroundColor: 'var(--mat-container)',
                color: 'var(--mat-on-container)',
              }}
              className="flex min-h-[118px] flex-col justify-between rounded-[24px] border border-[var(--mat-border-strong)] p-4 text-left transition-transform hover:-translate-y-0.5 active:scale-[0.98]"
            >
              <span
                className="flex h-10 w-10 items-center justify-center rounded-2xl"
                style={{ backgroundColor: accentColor, color: accentInkColor }}
              >
                <Shuffle className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <div className="font-display text-sm sm:text-base font-semibold leading-tight">
                  Shuffle library
                </div>
                <div className="text-[11px] opacity-75 mt-0.5 font-mono tabular-nums">
                  {tracks.length} tracks ready
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => (onOpenEqualizer ? onOpenEqualizer() : onOpenNowPlaying())}
              style={{ backgroundColor: 'var(--mat-card)' }}
              className="flex min-h-[118px] flex-col justify-between rounded-[24px] border border-[var(--mat-border)] p-4 text-left hover:bg-[var(--mat-card-alt)] transition-all hover:-translate-y-0.5 active:scale-[0.98]"
            >
              <span
                className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[var(--mat-border)]"
                style={{ backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }}
              >
                <AudioLines className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <div className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-zinc-100 leading-tight">
                  Equalizer &amp; MSEB
                </div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                  AutoEQ &amp; 12-band PEQ
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => (onOpenStats ? onOpenStats() : onOpenSettings())}
              style={{ backgroundColor: 'var(--mat-card)' }}
              className="flex min-h-[118px] flex-col justify-between rounded-[24px] border border-[var(--mat-border)] p-4 text-left hover:bg-[var(--mat-card-alt)] transition-all hover:-translate-y-0.5 active:scale-[0.98]"
            >
              <span
                className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[var(--mat-border)]"
                style={{ backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }}
              >
                <TrendingUp className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <div className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-zinc-100 leading-tight">
                  Listening stats
                </div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                  Top artists &amp; hours
                </div>
              </div>
            </button>

            {usbDacConnected ? (
              <button
                type="button"
                onClick={() => (onOpenDac ? onOpenDac() : onOpenLibrarySection('folders'))}
                style={{ backgroundColor: 'var(--mat-card)' }}
                className="flex min-h-[118px] flex-col justify-between rounded-[24px] border border-[var(--mat-border)] p-4 text-left hover:bg-[var(--mat-card-alt)] transition-all hover:-translate-y-0.5 active:scale-[0.98]"
              >
                <span
                  className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[var(--mat-border)]"
                  style={{ backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }}
                >
                  <Usb className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <div className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-zinc-100 leading-tight">
                    USB DAC Direct
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                    Bit-perfect audio route
                  </div>
                </div>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenLibrarySection('folders')}
                style={{ backgroundColor: 'var(--mat-card)' }}
                className="flex min-h-[118px] flex-col justify-between rounded-[24px] border border-[var(--mat-border)] p-4 text-left hover:bg-[var(--mat-card-alt)] transition-all hover:-translate-y-0.5 active:scale-[0.98]"
              >
                <span
                  className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[var(--mat-border)]"
                  style={{ backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }}
                >
                  <FolderSearch className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <div className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-zinc-100 leading-tight">
                    Music folders
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                    Browse lossless tree
                  </div>
                </div>
              </button>
            )}
          </div>
        </div>
        )}

        {/* Smart Daily Mixes (Material You) */}
        {!isMinimalUi && smartDailyMixes.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-base font-semibold text-slate-900 dark:text-zinc-100">
                <Sparkles className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                <span>Smart Daily Mixes</span>
              </div>
              {onStartMoodMix && tracks.length >= 2 && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {MOOD_MIX_MODES.map((m) => {
                    const selected = activeMoodMixMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onStartMoodMix(m.id, currentTrack)}
                        aria-pressed={selected}
                        style={
                          selected
                            ? { backgroundColor: accentColor, color: accentInkColor }
                            : { backgroundColor: 'var(--mat-card)' }
                        }
                        className={`inline-flex min-h-[34px] shrink-0 items-center rounded-full border border-[var(--mat-border)] px-3 text-xs font-semibold transition-colors ${
                          selected ? '' : 'text-slate-700 dark:text-zinc-200 hover:bg-[var(--mat-card-alt)]'
                        }`}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {smartDailyMixes.map((mix) => {
                const lead = mix.tracks[0];
                return (
                  <button
                    key={mix.id}
                    type="button"
                    onClick={() => lead && onPlayTrack(lead, mix.tracks)}
                    style={{ backgroundColor: 'var(--mat-card)' }}
                    className="group flex flex-col justify-between gap-2.5 rounded-[24px] border border-[var(--mat-border)] p-3.5 text-left hover:bg-[var(--mat-card-alt)] transition-all hover:-translate-y-0.5 active:scale-[0.98]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <AlbumCover
                        artUrl={lead?.artUrl ?? null}
                        title={lead?.album ?? mix.title}
                        dominantColor={mix.accentTint}
                        size="sm"
                        className="h-11 w-11 rounded-2xl shrink-0"
                      />
                      <span
                        className="flex h-9 w-9 items-center justify-center rounded-2xl shrink-0"
                        style={{ backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }}
                      >
                        <Play className="h-3.5 w-3.5 fill-current ml-0.5" aria-hidden="true" />
                      </span>
                    </div>
                    <div className="min-w-0">
                      <div className="truncate font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
                        {mix.title}
                      </div>
                      <div className="truncate text-[11px] text-slate-500 dark:text-zinc-400">
                        {mix.tracks.length} tracks · {mix.subtitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Recently Played Material Tonal Shelf */}
        {settings.showRecentlyPlayed && recentPlayedItems.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="text-base font-semibold text-slate-900 dark:text-zinc-100">
                Recently played
              </div>
              <button
                type="button"
                onClick={() => onOpenLibrarySection('folders')}
                className="text-xs font-medium hover:underline"
                style={{ color: accentColor }}
              >
                Browse folders
              </button>
            </div>
            <div
              className="rounded-[24px] border border-[var(--mat-border)] divide-y divide-[var(--mat-border)] overflow-hidden"
              style={{ backgroundColor: 'var(--mat-card)' }}
            >
              {recentPlayedItems.slice(0, 4).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onPlayTrack(t, tracks)}
                  className="flex w-full min-h-[56px] items-center gap-3 px-3.5 py-2.5 text-left hover:bg-[var(--mat-card-alt)] transition-colors"
                >
                  <AlbumCover
                    artUrl={t.artUrl}
                    title={t.album}
                    dominantColor={t.dominantColor}
                    size="sm"
                    className="h-10 w-10 shrink-0 rounded-xl"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-slate-900 dark:text-zinc-100">
                      {t.title}
                    </div>
                    <div className="truncate text-xs text-slate-500 dark:text-zinc-400">
                      {t.artist} · {t.codec}
                    </div>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400 shrink-0">
                    {formatDuration(t.durationSec)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Compact Top Picks in Material You */}
        {settings.showTopPicks && albums.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => onOpenLibrarySection('albums')}
                className="inline-flex items-center gap-1 text-base font-semibold text-slate-900 dark:text-zinc-100 hover:opacity-80"
              >
                <span>Top Picks for You</span>
                <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
              </button>
            </div>
            <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1 md:grid md:grid-cols-4 lg:grid-cols-6 md:overflow-visible">
              {albums.slice(0, 6).map((alb) => (
                <button
                  key={alb.album}
                  type="button"
                  onClick={() => onPlayAlbum(alb.tracks)}
                  aria-label={`Play ${alb.album} by ${alb.artist}`}
                  style={{ backgroundColor: 'var(--mat-card)' }}
                  className="group w-[132px] sm:w-[144px] md:w-auto shrink-0 rounded-[22px] border border-[var(--mat-border)] p-2.5 text-left hover:bg-[var(--mat-card-alt)] transition-all hover:-translate-y-0.5"
                >
                  <AlbumCover
                    artUrl={alb.artUrl}
                    title={alb.album}
                    dominantColor={alb.dominantColor}
                    size="md"
                    className="aspect-square w-full rounded-2xl"
                  />
                  <div className="mt-2 truncate font-display text-xs font-semibold text-slate-900 dark:text-zinc-100">
                    {alb.album}
                  </div>
                  <div className="truncate text-[11px] text-slate-500 dark:text-zinc-400">
                    {alb.artist}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Quick Play 3-Column Square Grid */}
        {quickPlayTracks.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="text-base font-semibold text-slate-900 dark:text-zinc-100">
                Quick play
              </div>
              <button
                type="button"
                onClick={() => onOpenLibrarySection('songs')}
                className="text-xs font-medium hover:underline"
                style={{ color: accentColor }}
              >
                See all
              </button>
            </div>

            <div className="grid grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3.5">
              {quickPlayTracks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onPlayTrack(t, tracks)}
                  aria-label={`Quick play ${t.title} by ${t.artist}`}
                  className="group relative aspect-square overflow-hidden rounded-[20px] border border-[var(--mat-border)] text-left transition-transform hover:-translate-y-0.5 focus-visible:outline-2"
                >
                  <AlbumCover
                    artUrl={t.artUrl}
                    title={t.album}
                    dominantColor={t.dominantColor}
                    size="md"
                    className="h-full w-full rounded-none"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/85 via-black/35 to-transparent"
                  />
                  <div className="absolute inset-x-0 bottom-0 p-2.5 text-white">
                    <div className="truncate font-display text-xs sm:text-sm font-semibold leading-tight">
                      {t.title}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
    );
  }

  const renderSection = (sectionId: HomeSectionId) => {
    if (sectionId === 'continue') {
      if (!settings.showContinueListening || !currentTrack) return null;
      return (
        <div
          key="continue"
          className="vesper-glass relative overflow-hidden rounded-[28px] p-4 sm:p-5"
        >
          {!isMinimalUi && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -left-10 -top-12 h-44 w-56 rounded-full opacity-25 dark:opacity-35 blur-3xl transition-colors duration-700"
              style={{ backgroundColor: currentTrack.dominantColor || accentColor }}
            />
          )}
          <div className="relative flex items-center gap-4">
            <button
              type="button"
              onClick={onOpenNowPlaying}
              aria-label={`Open ${currentTrack.title} in Now Playing`}
              className="vesper-press shrink-0"
            >
              <AlbumCover
                artUrl={currentTrack.artUrl}
                title={currentTrack.album}
                dominantColor={currentTrack.dominantColor}
                size="md"
                className="h-20 w-20 sm:h-24 sm:w-24 rounded-2xl shadow-xl shadow-black/25 dark:shadow-black/50 ring-1 ring-black/5 dark:ring-white/15"
              />
            </button>

            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                  Continue listening
                </span>
                <span className="hidden sm:inline font-mono text-[11px] tabular-nums text-slate-500 dark:text-zinc-400">
                  {currentTrack.codec} · {formatSampleRate(currentTrack.sampleRateHz)}
                </span>
              </div>
              <button
                type="button"
                onClick={onOpenNowPlaying}
                className="block w-full text-left"
              >
                <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-zinc-50 truncate">
                  {currentTrack.title}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-300 truncate">
                  {currentTrack.artist} · {currentTrack.album}
                </p>
              </button>

              <div className="space-y-1.5">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-900/10 dark:bg-white/[0.12]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${progressPct}%`,
                      backgroundColor: accentColor,
                      boxShadow: isMinimalUi ? undefined : `0 0 10px ${accentColor}80`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-500 dark:text-zinc-400">
                  <span>{formatDuration(currentTimeSec)}</span>
                  <span>{formatDuration(currentTrack.durationSec)}</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause' : 'Resume'}
              style={{
                '--vesper-btn-tint': accentColor,
                color: accentInkColor,
              } as React.CSSProperties}
              className="vesper-liquid-btn-accent flex h-12 w-12 sm:h-13 sm:w-13 shrink-0 items-center justify-center rounded-full hover:opacity-95"
            >
              {isPlaying ? (
                <Pause className="h-5 w-5 fill-current" aria-hidden="true" />
              ) : (
                <Play className="h-5 w-5 fill-current ml-0.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      );
    }

    if (sectionId === 'topPicks') {
      if (!settings.showTopPicks || albums.length === 0) return null;
      return (
        <div key="topPicks" className="space-y-3.5">
          <button
            type="button"
            onClick={() => onOpenLibrarySection('albums')}
            className="inline-flex items-center gap-1 font-display text-lg sm:text-xl font-semibold text-slate-900 dark:text-zinc-100 hover:opacity-80"
          >
            <span>Top Picks for You</span>
            <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </button>

          {/* Compact Square Album Tiles (2-3 visible on mobile, 4-6 grid on desktop) */}
          <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1 md:grid md:grid-cols-4 lg:grid-cols-6 md:overflow-visible">
            {albums.slice(0, 6).map((alb) => (
              <button
                key={alb.album}
                type="button"
                onClick={() => onPlayAlbum(alb.tracks)}
                aria-label={`Play ${alb.album} by ${alb.artist}`}
                className="vesper-press group relative w-[140px] sm:w-[156px] md:w-auto shrink-0 aspect-square overflow-hidden rounded-[22px] text-left shadow-xl shadow-black/30 dark:shadow-black/55 ring-1 ring-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] focus-visible:outline-2"
                style={{ backgroundColor: alb.dominantColor }}
              >
                <AlbumCover
                  artUrl={alb.artUrl}
                  title={alb.album}
                  dominantColor={alb.dominantColor}
                  size="md"
                  className="h-full w-full rounded-none transition-transform duration-500 ease-out group-hover:scale-[1.06]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-[62%]"
                  style={{
                    background: `linear-gradient(to top, rgba(8,10,16,0.92) 0%, ${alb.dominantColor}c4 50%, transparent 100%)`,
                  }}
                />
                <div className="absolute inset-x-0 bottom-0 p-3 space-y-0.5 text-white">
                  <div className="font-display text-[13px] font-semibold leading-tight truncate text-white">
                    {alb.album}
                  </div>
                  <div className="truncate text-[11px] text-white/80">
                    {alb.artist}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      );
    }

    if (sectionId === 'recent') {
      if (!settings.showRecentlyPlayed || recentPlayedItems.length === 0) return null;
      return (
        <div key="recent" className="space-y-3.5">
          <button
            type="button"
            onClick={() => onOpenLibrarySection('songs')}
            className="inline-flex items-center gap-1 font-display text-lg sm:text-xl font-semibold text-slate-900 dark:text-zinc-100 hover:opacity-80"
          >
            <span>Recently Played</span>
            <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </button>

          {settings.historyViewMode === 'grid' ? (
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
              {recentPlayedItems.slice(0, 6).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onPlayTrack(t, recentPlayedItems)}
                  className="vesper-glass group text-left rounded-2xl p-2.5 transition-transform hover:-translate-y-0.5"
                >
                  <AlbumCover
                    artUrl={t.artUrl}
                    title={t.album}
                    dominantColor={t.dominantColor}
                    className="aspect-square w-full rounded-xl"
                  />
                  <div className="mt-2.5 truncate font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
                    {t.title}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-zinc-400">
                    {t.artist}
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="vesper-ios-group overflow-hidden rounded-[26px] divide-y divide-slate-200/70 dark:divide-white/[0.07]">
              {recentPlayedItems.slice(0, 6).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onPlayTrack(t, recentPlayedItems)}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-colors"
                >
                  <AlbumCover
                    artUrl={t.artUrl}
                    title={t.album}
                    dominantColor={t.dominantColor}
                    size="sm"
                    className="h-11 w-11 shrink-0 rounded-xl"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-slate-900 dark:text-zinc-100">
                      {t.title}
                    </div>
                    <div className="truncate text-xs text-slate-500 dark:text-zinc-400">
                      {t.artist} · {t.album}
                    </div>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-slate-400 dark:text-zinc-500 shrink-0">
                    {formatDuration(t.durationSec)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }

    if (sectionId === 'recommended') {
      if (!settings.showRecommended || recommendedTracks.length === 0) return null;
      return (
        <div key="recommended" className="space-y-3.5">
          <button
            type="button"
            onClick={() => onOpenLibrarySection('genres')}
            className="inline-flex items-center gap-1 font-display text-lg sm:text-xl font-semibold text-slate-900 dark:text-zinc-100 hover:opacity-80"
          >
            <span>Recommended for you</span>
            <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </button>

          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
            {recommendedTracks.slice(0, 5).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onPlayTrack(t, recommendedTracks)}
                className="vesper-glass group text-left rounded-2xl p-2.5 transition-transform hover:-translate-y-0.5"
              >
                <AlbumCover
                  artUrl={t.artUrl}
                  title={t.album}
                  dominantColor={t.dominantColor}
                  className="aspect-square w-full rounded-xl"
                />
                <div className="mt-2.5 truncate font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  {t.title}
                </div>
                <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-zinc-400">
                  {t.artist} · {t.codec}
                </div>
              </button>
            ))}
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <section className="space-y-7">
      {/* Clean Mornye-Style Home Header */}
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
          {homeTitle}
        </h1>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenSearch}
            aria-label="Open search"
            className="vesper-liquid-btn flex h-10 w-10 items-center justify-center rounded-full text-slate-800 dark:text-white"
          >
            <Search className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open settings"
            className="vesper-liquid-btn flex h-10 w-10 items-center justify-center rounded-full"
            style={{ color: accentColor }}
          >
            <Settings2 className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* First-Launch Storage Permission & Auto-Scan Strip */}
      {(!storagePermissionGranted || localTrackCount === 0) && (
        <div className="vesper-ios-group flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 rounded-[26px] px-4 py-3.5">
          <div className="min-w-0 space-y-1">
            <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              {savedFolderLabel ? `Connected: ${savedFolderLabel}` : 'Load Device Music & Storage Permission'}
            </div>
            <div className="text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
              {scanStatusNotice ||
                'Scan your music folder or multi-select all FLAC/audio files once; tracks stay cached offline automatically.'}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isScanning}
              onClick={onPickAudioFiles}
              className="vesper-liquid-btn inline-flex min-h-[38px] shrink-0 items-center gap-2 rounded-full px-3.5 text-xs font-semibold text-slate-800 dark:text-zinc-100 disabled:opacity-60"
            >
              <span>Select Audio Files</span>
            </button>
            <button
              type="button"
              disabled={isScanning}
              onClick={onGrantAndAutoScan}
              style={{ ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }}
              className="vesper-liquid-btn-accent inline-flex min-h-[38px] shrink-0 items-center gap-2 rounded-full px-4 text-xs font-semibold hover:opacity-95 disabled:opacity-60"
            >
              {isScanning ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FolderSearch className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{isScanning ? 'Scanning...' : 'Allow & Auto-Scan'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Empty-State Quick Studio Card when no local tracks loaded yet */}
      {tracks.length === 0 && (
        <div className="vesper-ios-group rounded-[26px] p-6 sm:p-8 text-center space-y-4">
          <div className="vesper-glass-inset mx-auto flex h-14 w-14 items-center justify-center rounded-2xl">
            <AudioLines className="h-7 w-7" style={{ color: accentColor }} aria-hidden="true" />
          </div>
          <div className="mx-auto max-w-md space-y-1.5">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-100">
              Your Music Library Is Empty
            </h2>
            <p className="vesper-minimal-hide text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
              Grant storage access or select local FLAC, WAV, ALAC, or MP3 files above to build your offline collection.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {onOpenEqualizer && (
              <button
                type="button"
                onClick={onOpenEqualizer}
                className="vesper-liquid-btn inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 text-xs font-semibold text-slate-800 dark:text-zinc-100"
              >
                <AudioLines className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                <span>Open 10-Band EQ</span>
              </button>
            )}
            {onOpenDac && (
              <button
                type="button"
                onClick={onOpenDac}
                className="vesper-liquid-btn inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 text-xs font-semibold text-slate-800 dark:text-zinc-100"
              >
                <Usb className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                <span>USB DAC Studio</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Smart Daily Mixes (Mornye) */}
      {!isMinimalUi && smartDailyMixes.length > 0 && (
        <div className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="inline-flex items-center gap-1.5 font-display text-lg sm:text-xl font-semibold text-slate-900 dark:text-zinc-100">
              <Sparkles className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
              <span>Smart Daily Mixes</span>
            </div>
            {onStartMoodMix && tracks.length >= 2 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {MOOD_MIX_MODES.map((m) => {
                  const selected = activeMoodMixMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onStartMoodMix(m.id, currentTrack)}
                      aria-pressed={selected}
                      style={
                        selected
                          ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                          : undefined
                      }
                      className={`inline-flex min-h-[34px] shrink-0 items-center rounded-full px-3 text-xs font-semibold transition-transform active:scale-95 ${
                        selected
                          ? 'vesper-liquid-btn-accent'
                          : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {smartDailyMixes.map((mix) => {
              const lead = mix.tracks[0];
              return (
                <button
                  key={mix.id}
                  type="button"
                  onClick={() => lead && onPlayTrack(lead, mix.tracks)}
                  className="vesper-glass vesper-press group relative overflow-hidden flex flex-col justify-between gap-3.5 rounded-[22px] p-3.5 text-left"
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full opacity-20 dark:opacity-30 blur-2xl"
                    style={{ backgroundColor: mix.accentTint }}
                  />
                  <div className="relative flex items-center justify-between gap-2">
                    <AlbumCover
                      artUrl={lead?.artUrl ?? null}
                      title={lead?.album ?? mix.title}
                      dominantColor={mix.accentTint}
                      size="sm"
                      className="h-12 w-12 rounded-xl shrink-0 shadow-md ring-1 ring-black/5 dark:ring-white/15"
                    />
                    <span
                      className="flex h-9 w-9 items-center justify-center rounded-full shadow-md shrink-0 transition-transform duration-200 group-hover:scale-105"
                      style={{
                        backgroundColor: accentColor,
                        color: accentInkColor,
                        boxShadow: `0 6px 16px -4px ${accentColor}88`,
                      }}
                    >
                      <Play className="h-4 w-4 fill-current ml-0.5" aria-hidden="true" />
                    </span>
                  </div>
                  <div className="relative min-w-0 space-y-0.5">
                    <div className="truncate font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
                      {mix.title}
                    </div>
                    <div className="truncate text-xs text-slate-500 dark:text-zinc-400">
                      {mix.tracks.length} tracks · {mix.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Render Sections in Configurable Order */}
      {settings.homeSectionOrder.map((sec) => renderSection(sec))}
    </section>
  );
});
