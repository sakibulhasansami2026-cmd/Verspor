import { useMemo } from 'react';
import {
  AudioLines,
  ChevronRight,
  FolderSearch,
  Pause,
  Play,
  RefreshCw,
  Search,
  Settings2,
  Shuffle,
  TrendingUp,
  Usb,
} from 'lucide-react';
import { formatDuration, isHiResTrack } from '../core/libraryEngine';
import type { HomeSectionId, LibrarySettings, LibraryTab, Track } from '../core/types';
import { AlbumCover } from './AlbumCover';

interface HomeViewProps {
  tracks: Track[];
  recentTracks: Track[];
  currentTrack: Track | null;
  isPlaying: boolean;
  isScanning: boolean;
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
}

export function HomeView({
  tracks,
  recentTracks,
  currentTrack,
  isPlaying,
  isScanning,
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
}: HomeViewProps) {
  const isMaterial = settings.theme.appStyle === 'material';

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

  const progressPct =
    currentTrack && currentTrack.durationSec > 0
      ? Math.min(100, (currentTimeSec / currentTrack.durationSec) * 100)
      : 0;

  const homeTitle = settings.language === 'bn' ? 'হোম' : 'Home';
  const materialGreeting = settings.language === 'bn' ? 'সুরের জগতে স্বাগতম' : 'Time to unwind';

  if (isMaterial) {
    return (
      <section className="space-y-6">
        {/* Material Greeting Header */}
        <div className="flex items-center justify-between gap-4 pt-1">
          <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
            {materialGreeting}
          </h1>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenSearch}
              aria-label="Open search"
              className="flex h-10 w-10 items-center justify-center rounded-full text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-white/[0.08]"
            >
              <Search className="h-[19px] w-[19px]" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open settings"
              className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-slate-200/70 dark:hover:bg-white/[0.08]"
              style={{ color: accentColor }}
            >
              <Settings2 className="h-[19px] w-[19px]" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* First-Launch Storage Permission & Auto-Scan Strip */}
        {(!storagePermissionGranted || localTrackCount === 0) && (
          <div className="vesper-glass flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-3xl px-4 py-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                {savedFolderLabel ? `Connected: ${savedFolderLabel}` : 'Scan Device Music'}
              </div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                Grant folder access once to index FLAC & local audio offline.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isScanning}
                onClick={onPickAudioFiles}
                className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full border border-slate-200 dark:border-white/[0.12] px-3.5 text-xs font-semibold text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.08] disabled:opacity-60"
              >
                <span>Select Files</span>
              </button>
              <button
                type="button"
                disabled={isScanning}
                onClick={onGrantAndAutoScan}
                style={{ backgroundColor: accentColor, color: accentInkColor }}
                className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold hover:opacity-90 disabled:opacity-60"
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

        {/* Continue listening tonal container card */}
        {settings.showContinueListening && currentTrack && (
          <div className="space-y-2.5">
            <div className="text-base font-semibold text-slate-900 dark:text-zinc-100">
              Continue listening
            </div>
            <div
              className="rounded-[24px] p-4 flex items-center gap-4 border border-[var(--mat-border)]"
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
                    {currentTrack.artist}
                  </p>
                </div>

                <div className="h-1 w-full overflow-hidden rounded-full bg-current/15">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${progressPct}%`, backgroundColor: accentColor }}
                  />
                </div>
              </button>

              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause' : 'Resume'}
                style={{ backgroundColor: accentColor, color: accentInkColor }}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition-transform hover:opacity-95 active:scale-95"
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

        {/* Shortcuts 2x2 Material Grid */}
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
              className="flex min-h-[112px] flex-col justify-between rounded-[24px] border border-[var(--mat-border-strong)] p-4 text-left transition-transform hover:-translate-y-0.5 active:scale-[0.98]"
            >
              <span
                className="flex h-10 w-10 items-center justify-center rounded-full"
                style={{ backgroundColor: accentColor, color: accentInkColor }}
              >
                <Shuffle className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="font-display text-sm sm:text-base font-semibold">
                Shuffle library
              </span>
            </button>

            <button
              type="button"
              onClick={() => (onOpenEqualizer ? onOpenEqualizer() : onOpenNowPlaying())}
              className="vesper-glass flex min-h-[112px] flex-col justify-between rounded-[24px] p-4 text-left transition-transform hover:-translate-y-0.5 active:scale-[0.98]"
            >
              <span
                className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--mat-border)]"
                style={{ backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }}
              >
                <AudioLines className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="font-display text-sm sm:text-base font-medium text-slate-900 dark:text-zinc-100">
                Equalizer
              </span>
            </button>

            <button
              type="button"
              onClick={() => (onOpenStats ? onOpenStats() : onOpenSettings())}
              className="vesper-glass flex min-h-[112px] flex-col justify-between rounded-[24px] p-4 text-left transition-transform hover:-translate-y-0.5 active:scale-[0.98]"
            >
              <span
                className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--mat-border)]"
                style={{ backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }}
              >
                <TrendingUp className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="font-display text-sm sm:text-base font-medium text-slate-900 dark:text-zinc-100">
                Listening statistics
              </span>
            </button>

            <button
              type="button"
              onClick={() => (onOpenDac ? onOpenDac() : onOpenLibrarySection('folders'))}
              className="vesper-glass flex min-h-[112px] flex-col justify-between rounded-[24px] p-4 text-left transition-transform hover:-translate-y-0.5 active:scale-[0.98]"
            >
              <span
                className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--mat-border)]"
                style={{ backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }}
              >
                <Usb className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="font-display text-sm sm:text-base font-medium text-slate-900 dark:text-zinc-100">
                USB DAC
              </span>
            </button>
          </div>
        </div>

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
                  className="vesper-glass group w-[132px] sm:w-[144px] md:w-auto shrink-0 rounded-2xl p-2 text-left transition-transform hover:-translate-y-0.5"
                >
                  <AlbumCover
                    artUrl={alb.artUrl}
                    title={alb.album}
                    dominantColor={alb.dominantColor}
                    size="md"
                    className="aspect-square w-full rounded-xl"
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
                  className="group relative aspect-square overflow-hidden rounded-2xl border border-[var(--mat-border)] text-left transition-transform hover:-translate-y-0.5 focus-visible:outline-2"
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
        <div key="continue" className="vesper-glass overflow-hidden rounded-3xl p-4 sm:p-5">
          <div className="flex items-center gap-4">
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
                className="h-20 w-20 sm:h-24 sm:w-24 rounded-2xl shadow-lg"
              />
            </button>

            <div className="min-w-0 flex-1 space-y-2">
              <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                Continue listening
              </div>
              <button
                type="button"
                onClick={onOpenNowPlaying}
                className="block w-full text-left"
              >
                <h2 className="font-display text-lg sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50 truncate">
                  {currentTrack.title}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-300 truncate">
                  {currentTrack.artist} · {currentTrack.album}
                </p>
              </button>

              <div className="space-y-1">
                <div className="h-1 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.12]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${progressPct}%`, backgroundColor: accentColor }}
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
              style={{ backgroundColor: accentColor, color: accentInkColor }}
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full shadow-md transition-transform hover:opacity-95 active:scale-95"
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
                className="group relative w-[136px] sm:w-[152px] md:w-auto shrink-0 aspect-square overflow-hidden rounded-2xl text-left shadow-md transition-transform hover:-translate-y-0.5 focus-visible:outline-2"
                style={{ backgroundColor: alb.dominantColor }}
              >
                <AlbumCover
                  artUrl={alb.artUrl}
                  title={alb.album}
                  dominantColor={alb.dominantColor}
                  size="md"
                  className="h-full w-full rounded-none"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-[58%]"
                  style={{
                    background: `linear-gradient(to top, rgba(8,10,16,0.92) 0%, ${alb.dominantColor}bd 55%, transparent 100%)`,
                  }}
                />
                <div className="absolute inset-x-0 bottom-0 p-2.5 space-y-0.5 text-white">
                  <div className="font-display text-[13px] font-semibold leading-tight truncate text-white">
                    {alb.album}
                  </div>
                  <div className="truncate text-[11px] text-white/75">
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
            <div className="vesper-glass overflow-hidden rounded-2xl divide-y divide-slate-200/70 dark:divide-white/[0.06]">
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
            className="vesper-glass-subtle flex h-10 w-10 items-center justify-center rounded-full text-slate-700 dark:text-zinc-200 hover:bg-white dark:hover:bg-white/[0.12]"
          >
            <Search className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open settings"
            className="vesper-glass-subtle flex h-10 w-10 items-center justify-center rounded-full hover:bg-white dark:hover:bg-white/[0.12]"
            style={{ color: accentColor }}
          >
            <Settings2 className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* First-Launch Storage Permission & Auto-Scan Strip */}
      {(!storagePermissionGranted || localTrackCount === 0) && (
        <div className="vesper-glass-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 rounded-2xl px-4 py-3.5">
          <div className="min-w-0 space-y-1">
            <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              {savedFolderLabel ? `Connected: ${savedFolderLabel}` : 'Load Device Music & Storage Permission'}
            </div>
            <div className="text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
              Scan your music folder or multi-select all FLAC/audio files once; tracks stay cached offline automatically.
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isScanning}
              onClick={onPickAudioFiles}
              className="inline-flex min-h-[38px] shrink-0 items-center gap-2 rounded-full border border-slate-200 dark:border-white/[0.12] bg-white/70 dark:bg-white/[0.06] px-3.5 text-xs font-semibold text-slate-800 dark:text-zinc-100 hover:bg-white dark:hover:bg-white/[0.12] disabled:opacity-60"
            >
              <span>Select Audio Files</span>
            </button>
            <button
              type="button"
              disabled={isScanning}
              onClick={onGrantAndAutoScan}
              style={{ backgroundColor: accentColor, color: accentInkColor }}
              className="inline-flex min-h-[38px] shrink-0 items-center gap-2 rounded-full px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-60"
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
        <div className="vesper-glass rounded-3xl p-6 sm:p-8 text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-900/5 dark:bg-white/[0.08]">
            <AudioLines className="h-7 w-7" style={{ color: accentColor }} aria-hidden="true" />
          </div>
          <div className="mx-auto max-w-md space-y-1.5">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-100">
              Your Music Library Is Empty
            </h2>
            <p className="text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
              Grant storage access or select local FLAC, WAV, ALAC, or MP3 files above to build your offline collection.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {onOpenEqualizer && (
              <button
                type="button"
                onClick={onOpenEqualizer}
                className="vesper-glass-subtle inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 text-xs font-semibold text-slate-800 dark:text-zinc-100 hover:bg-white dark:hover:bg-white/[0.12]"
              >
                <AudioLines className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                <span>Open 10-Band EQ</span>
              </button>
            )}
            {onOpenDac && (
              <button
                type="button"
                onClick={onOpenDac}
                className="vesper-glass-subtle inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 text-xs font-semibold text-slate-800 dark:text-zinc-100 hover:bg-white dark:hover:bg-white/[0.12]"
              >
                <Usb className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                <span>USB DAC Studio</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Render Sections in Configurable Order */}
      {settings.homeSectionOrder.map((sec) => renderSection(sec))}
    </section>
  );
}
