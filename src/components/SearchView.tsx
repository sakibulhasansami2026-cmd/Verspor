import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ListPlus, Search } from 'lucide-react';
import { buildQuickSearchQueries, formatDuration, formatTrackSpec, searchTracks } from '../core/libraryEngine';
import type { CodecFilter, Track } from '../core/types';
import { AlbumCover } from './AlbumCover';

interface SearchViewProps {
  tracks: Track[];
  activeTrackId: string | null;
  accentColor: string;
  onPlayTrack: (track: Track, contextQueue: Track[]) => void;
  onAddToQueueNext: (track: Track) => void;
}

export const SearchView = memo(function SearchView({
  tracks,
  activeTrackId,
  accentColor,
  onPlayTrack,
  onAddToQueueNext,
}: SearchViewProps) {
  const [query, setQuery] = useState('');
  const [codecFilter, setCodecFilter] = useState<CodecFilter>('all');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const quickQueries = useMemo(() => buildQuickSearchQueries(tracks), [tracks]);

  const results = useMemo(
    () => searchTracks(tracks, query, codecFilter, 'sampleRate'),
    [tracks, query, codecFilter]
  );

  return (
    <section className="space-y-6">
      <div>
        <h1 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
          Instant Search
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-zinc-400">
          Search across titles, artists, albums, Vorbis comments, codecs, and folder paths.
        </p>
      </div>

      <div className="space-y-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400 dark:text-zinc-400"
            aria-hidden="true"
          />
          <label htmlFor="dedicated-fts-search" className="sr-only">
            Search music library
          </label>
          <input
            ref={inputRef}
            id="dedicated-fts-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type song, artist, album, folder, or 24bit..."
            className="h-12 w-full rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-white/80 dark:bg-white/[0.05] pl-12 pr-4 text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-amber-400/40"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {quickQueries.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setQuery(q)}
                className="min-h-[34px] rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white/70 dark:bg-white/[0.04] px-3 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-white dark:hover:bg-white/[0.08]"
              >
                {q}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white/70 dark:bg-white/[0.04] p-1">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'flac', label: 'FLAC' },
                { id: 'hires', label: 'Hi-Res' },
                { id: 'dsd', label: 'DSD' },
              ] as { id: CodecFilter; label: string }[]
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setCodecFilter(f.id)}
                className={`min-h-[32px] rounded-lg px-2.5 text-xs font-medium transition-colors ${
                  codecFilter === f.id
                    ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                    : 'text-slate-600 dark:text-zinc-400'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-[#11131b]/90 divide-y divide-slate-200/70 dark:divide-white/[0.06]">
        {results.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-zinc-400">
            No matching tracks found.
          </div>
        ) : (
          results.map((track) => {
            const isCurrent = track.id === activeTrackId;
            return (
              <div
                key={track.id}
                className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onPlayTrack(track, results)}
                  aria-label={`Play ${track.title} by ${track.artist}`}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <AlbumCover
                    artUrl={track.artUrl}
                    title={track.album}
                    dominantColor={track.dominantColor}
                    size="sm"
                    className="h-11 w-11 shrink-0 rounded-lg"
                  />
                  <div className="min-w-0">
                    <div
                      className="truncate text-sm font-medium text-slate-900 dark:text-zinc-100"
                      style={isCurrent ? { color: accentColor } : undefined}
                    >
                      {track.title}
                    </div>
                    <div className="truncate text-xs text-slate-500 dark:text-zinc-400">
                      {track.artist} · {track.folderPath}
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="hidden md:inline font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400">
                    {formatTrackSpec(track)}
                  </span>
                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400">
                    {formatDuration(track.durationSec)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onAddToQueueNext(track)}
                    aria-label={`Play next: ${track.title}`}
                    className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
                  >
                    <ListPlus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
});
