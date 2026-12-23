import { useState } from 'react';
import { ArrowLeft, Disc3, Headphones, Mic2, Play, Share2, Sparkles } from 'lucide-react';
import { computeListeningStats, formatDuration } from '../core/libraryEngine';
import type { Track } from '../core/types';
import { AlbumCover } from './AlbumCover';
import { MusicRecapModal } from './MusicRecapModal';

interface ListeningStatsViewProps {
  tracks: Track[];
  accentColor: string;
  accentInkColor: string;
  onPlayTrack: (track: Track, queue?: Track[]) => void;
  onBack: () => void;
}

export function ListeningStatsView({
  tracks,
  accentColor,
  accentInkColor,
  onPlayTrack,
  onBack,
}: ListeningStatsViewProps) {
  const [recapOpen, setRecapOpen] = useState(false);
  const stats = computeListeningStats(tracks);
  const topTracks = [...tracks]
    .sort((a, b) => b.playCount - a.playCount || b.sampleRateHz - a.sampleRateHz)
    .slice(0, 6);

  return (
    <section className="space-y-6 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="vesper-liquid-btn inline-flex min-h-[42px] items-center gap-2 rounded-full px-4 text-sm font-medium text-slate-800 dark:text-white"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back</span>
        </button>

        <div className="flex items-center gap-2">
          {tracks.length > 0 && (
            <button
              type="button"
              onClick={() => setRecapOpen(true)}
              className="vesper-liquid-pill inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 text-xs font-semibold text-slate-800 dark:text-white hover:brightness-105"
            >
              <Share2 className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
              <span>2026 Recap Card</span>
            </button>
          )}

          {topTracks.length > 0 && (
            <button
              type="button"
              onClick={() => onPlayTrack(topTracks[0], topTracks)}
              style={{ ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }}
              className="vesper-liquid-btn-accent inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 text-xs font-semibold"
            >
              <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>Play Top Mix</span>
            </button>
          )}
        </div>
      </div>

      {/* Hero Rewind Card */}
      <div
        className="vesper-ios-group relative overflow-hidden rounded-[28px] p-6 sm:p-8"
        style={{
          backgroundImage: `radial-gradient(circle at 12% 10%, ${accentColor}30, transparent 58%), radial-gradient(circle at 88% 92%, ${accentColor}1c, transparent 54%)`,
        }}
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6">
          <div className="space-y-2 max-w-lg">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: accentColor }}>
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>Your 2026 in Music</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
              Listening Statistics
            </h1>
            <p className="text-sm text-slate-600 dark:text-white/65">
              Stored locally on your device. Counts lossless playback time, bit-perfect ratio, top artists, and most-played masters.
            </p>
          </div>
          <div
            className="font-mono text-2xl sm:text-3xl font-bold tabular-nums"
            style={{ color: accentColor }}
          >
            {stats.totalMinutes} min
          </div>
        </div>
      </div>

      {/* Key Metrics */}
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="vesper-glass rounded-[22px] p-4">
          <dt className="text-xs text-slate-500 dark:text-[#8e8e93]">Total Plays</dt>
          <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {stats.totalPlays}
          </dd>
        </div>
        <div className="vesper-glass rounded-[22px] p-4">
          <dt className="text-xs text-slate-500 dark:text-[#8e8e93]">Lossless Ratio</dt>
          <dd className="mt-1 font-display text-2xl font-bold tabular-nums" style={{ color: accentColor }}>
            {stats.flacRatioPct}%
          </dd>
        </div>
        <div className="vesper-glass rounded-[22px] p-4">
          <dt className="text-xs text-slate-500 dark:text-[#8e8e93]">Hi-Res 24-bit+</dt>
          <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {stats.hiResCount} tracks
          </dd>
        </div>
        <div className="vesper-glass rounded-[22px] p-4">
          <dt className="text-xs text-slate-500 dark:text-[#8e8e93]">Top Genre</dt>
          <dd className="mt-1 font-display text-lg font-semibold truncate text-slate-900 dark:text-white">
            {stats.topGenre ?? 'Lossless'}
          </dd>
        </div>
      </dl>

      {/* Top Artist & Top Track Spotlights */}
      {(stats.topArtist || stats.topTrack) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {stats.topArtist && (
            <div className="vesper-glass rounded-[24px] p-5 flex items-center gap-4">
              <div
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ring-1 ring-white/15"
                style={{ backgroundColor: `${accentColor}26`, color: accentColor }}
              >
                <Mic2 className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="text-xs text-slate-500 dark:text-[#8e8e93]">Most Played Artist</div>
                <div className="font-display text-lg font-semibold text-slate-900 dark:text-white truncate">
                  {stats.topArtist.name}
                </div>
                <div className="text-xs text-slate-500 dark:text-[#8e8e93] tabular-nums">
                  {stats.topArtist.plays} plays · {stats.topArtist.tracksCount} tracks
                </div>
              </div>
            </div>
          )}

          {stats.topTrack && (
            <button
              type="button"
              onClick={() => onPlayTrack(stats.topTrack!, topTracks)}
              className="vesper-glass rounded-[24px] p-5 flex items-center gap-4 text-left hover:bg-white/90 dark:hover:bg-white/[0.08] transition-colors"
            >
              <AlbumCover
                artUrl={stats.topTrack.artUrl}
                title={stats.topTrack.album}
                dominantColor={stats.topTrack.dominantColor}
                size="sm"
                className="h-12 w-12 shrink-0 rounded-xl"
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs text-slate-500 dark:text-[#8e8e93]">Top Played Master</div>
                <div className="font-display text-lg font-semibold text-slate-900 dark:text-white truncate">
                  {stats.topTrack.title}
                </div>
                <div className="text-xs text-slate-500 dark:text-[#8e8e93] truncate tabular-nums">
                  {stats.topTrack.artist} · {stats.topTrack.playCount} plays
                </div>
              </div>
              <Headphones className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {/* Top Rotation Tracks */}
      <div className="vesper-ios-group rounded-[26px] p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <Disc3 className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
          <span>Top Rotation</span>
        </div>
        <div className="divide-y divide-slate-200/70 dark:divide-white/[0.07]">
          {topTracks.map((t, index) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onPlayTrack(t, topTracks)}
              className="flex w-full items-center gap-3 py-2.5 px-2 text-left rounded-xl hover:bg-slate-100/70 dark:hover:bg-white/[0.05] transition-colors"
            >
              <span className="w-5 font-mono text-xs tabular-nums text-slate-400">{index + 1}</span>
              <AlbumCover
                artUrl={t.artUrl}
                title={t.album}
                dominantColor={t.dominantColor}
                size="sm"
                className="h-10 w-10 shrink-0 rounded-lg"
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-slate-900 dark:text-zinc-100">{t.title}</div>
                <div className="truncate text-xs text-slate-500 dark:text-zinc-400">
                  {t.artist} · {t.codec}
                </div>
              </div>
              <div className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400 shrink-0">
                {t.playCount} plays · {formatDuration(t.durationSec)}
              </div>
            </button>
          ))}
        </div>
      </div>

      <MusicRecapModal
        open={recapOpen}
        tracks={tracks}
        accentColor={accentColor}
        onClose={() => setRecapOpen(false)}
      />
    </section>
  );
}
