import { useMemo } from 'react';
import { FolderSearch, Pause, Play, RefreshCw, Search } from 'lucide-react';
import { formatDuration } from '../core/libraryEngine';
import type { Track } from '../core/types';
import { AlbumCover } from './AlbumCover';

interface HomeViewProps {
  tracks: Track[];
  currentTrack: Track | null;
  isPlaying: boolean;
  isScanning: boolean;
  storagePermissionGranted: boolean;
  savedFolderLabel: string | null;
  currentTimeSec: number;
  accentColor: string;
  accentInkColor: string;
  glassOpacityPct: number;
  onOpenSearch: () => void;
  onGrantAndAutoScan: () => void;
  onTogglePlay: () => void;
  onOpenNowPlaying: () => void;
  onPlayAlbum: (albumTracks: Track[]) => void;
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export function HomeView({
  tracks,
  currentTrack,
  isPlaying,
  isScanning,
  storagePermissionGranted,
  savedFolderLabel,
  currentTimeSec,
  accentColor,
  accentInkColor,
  glassOpacityPct,
  onOpenSearch,
  onGrantAndAutoScan,
  onTogglePlay,
  onOpenNowPlaying,
  onPlayAlbum,
}: HomeViewProps) {
  const recentAlbums = useMemo(() => {
    const map = new Map<
      string,
      { album: string; artist: string; artUrl: string | null; dominantColor: string; addedAt: number; tracks: Track[] }
    >();
    for (const t of tracks) {
      const existing = map.get(t.album);
      if (existing) {
        existing.tracks.push(t);
        existing.addedAt = Math.max(existing.addedAt, t.addedAt);
      } else {
        map.set(t.album, {
          album: t.album,
          artist: t.albumArtist,
          artUrl: t.artUrl,
          dominantColor: t.dominantColor,
          addedAt: t.addedAt,
          tracks: [t],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.addedAt - a.addedAt);
  }, [tracks]);

  const progressPct =
    currentTrack && currentTrack.durationSec > 0
      ? Math.min(100, (currentTimeSec / currentTrack.durationSec) * 100)
      : 0;

  return (
    <section className="space-y-8">
      {/* 1. Greeting + Search Icon Trigger */}
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50 text-balance">
          {getGreeting()}
        </h1>
        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Open search"
          className="vesper-glass-subtle flex h-11 w-11 items-center justify-center rounded-2xl text-slate-700 dark:text-zinc-200 transition-colors hover:bg-white dark:hover:bg-white/[0.12]"
        >
          <Search className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* First-Launch Storage Permission & Auto-Scan Strip (shown until local folder linked) */}
      {(!storagePermissionGranted || !savedFolderLabel) && (
        <div className="vesper-glass-subtle flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              Storage Permission & Auto-Scan
            </div>
            <div className="text-xs text-slate-500 dark:text-zinc-400">
              Grant folder access once to auto-scan your device songs, embedded tags, art & .lrc lyrics on launch.
            </div>
          </div>
          <button
            type="button"
            disabled={isScanning}
            onClick={onGrantAndAutoScan}
            style={{ backgroundColor: accentColor, color: accentInkColor }}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-xl px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-60"
          >
            {isScanning ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <FolderSearch className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isScanning ? 'Scanning...' : 'Allow & Auto-Scan'}</span>
          </button>
        </div>
      )}

      {/* 2. Continue Listening Frosted Glass Hero Card */}
      {currentTrack && (
        <div
          className="vesper-glass relative overflow-hidden rounded-3xl p-6 md:p-8"
          style={{
            backgroundImage: `radial-gradient(ellipse 80% 90% at 15% 20%, ${currentTrack.dominantColor}34, transparent 65%)`,
            opacity: Math.max(0.85, 0.72 + (glassOpacityPct / 100) * 0.28),
          }}
        >
          <div className="flex flex-col sm:flex-row items-center gap-6">
            <button
              type="button"
              onClick={onOpenNowPlaying}
              aria-label={`Open ${currentTrack.title} in Now Playing`}
              className="shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4"
            >
              <AlbumCover
                artUrl={currentTrack.artUrl}
                title={currentTrack.album}
                dominantColor={currentTrack.dominantColor}
                size="lg"
                className="h-36 w-36 md:h-44 md:w-44 rounded-2xl shadow-xl"
              />
            </button>

            <div className="min-w-0 flex-1 w-full text-center sm:text-left space-y-3">
              <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                Continue listening
              </div>
              <button
                type="button"
                onClick={onOpenNowPlaying}
                className="block w-full text-center sm:text-left focus-visible:outline-2"
              >
                <h2 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50 truncate">
                  {currentTrack.title}
                </h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-zinc-300 truncate">
                  {currentTrack.artist} · {currentTrack.album}
                </p>
              </button>

              {/* Progress hairline */}
              <div className="pt-1 space-y-1.5">
                <div className="h-1 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.12]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${progressPct}%`, backgroundColor: accentColor }}
                  />
                </div>
                <div className="flex items-center justify-between font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400">
                  <span>{formatDuration(currentTimeSec)}</span>
                  <span>{formatDuration(currentTrack.durationSec)}</span>
                </div>
              </div>

              <div className="pt-1 flex justify-center sm:justify-start">
                <button
                  type="button"
                  onClick={onTogglePlay}
                  style={{ backgroundColor: accentColor, color: accentInkColor }}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-6 py-2.5 text-sm font-semibold shadow-sm transition-transform hover:opacity-95 active:scale-[0.98]"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                      <span>Resume</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. Recently Added / Albums Grid (Large Art, Minimal Text) */}
      <div className="space-y-4">
        <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-100">
          Recently Added
        </h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {recentAlbums.map((alb) => (
            <button
              key={alb.album}
              type="button"
              onClick={() => onPlayAlbum(alb.tracks)}
              aria-label={`Play ${alb.album} by ${alb.artist}`}
              className="group text-left rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-white/75 dark:bg-white/[0.04] p-3 transition-colors hover:bg-white dark:hover:bg-white/[0.08] focus-visible:outline-2"
            >
              <AlbumCover
                artUrl={alb.artUrl}
                title={alb.album}
                dominantColor={alb.dominantColor}
                className="aspect-square w-full rounded-xl"
              />
              <div className="mt-3 truncate font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
                {alb.album}
              </div>
              <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-zinc-400">
                {alb.artist}
              </div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
