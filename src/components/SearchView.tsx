import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Clock, ListPlus, Search, Trash2, X } from 'lucide-react';
import { buildQuickSearchQueries, formatDuration, formatTrackSpec, searchTracks } from '../core/libraryEngine';
import type { CodecFilter, Track } from '../core/types';
import { AlbumCover } from './AlbumCover';

interface SearchViewProps {
  tracks: Track[];
  activeTrackId: string | null;
  accentColor: string;
  recentSearches?: string[];
  onSaveRecentSearch?: (query: string) => void;
  onRemoveRecentSearch?: (query: string) => void;
  onClearRecentSearches?: () => void;
  onPlayTrack: (track: Track, contextQueue: Track[]) => void;
  onAddToQueueNext: (track: Track) => void;
}

export const SearchView = memo(function SearchView({
  tracks,
  activeTrackId,
  accentColor,
  recentSearches = [],
  onSaveRecentSearch,
  onRemoveRecentSearch,
  onClearRecentSearches,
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

  const commitSearchTerm = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    onSaveRecentSearch?.(clean);
  };

  return (
    <section className="space-y-6">
      <div>
        <h1 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
          Instant Search
        </h1>
        <p className="vesper-minimal-hide mt-1 text-sm text-slate-500 dark:text-zinc-400">
          Search across titles, artists, albums, Vorbis comments, codecs, and folder paths.
        </p>
      </div>

      <div className="space-y-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            commitSearchTerm(query);
          }}
          className="relative"
        >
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
            className="vesper-glass-input h-12 w-full rounded-full pl-12 pr-11 text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-white/25"
          />
          {query.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label="Clear search query"
              className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {quickQueries.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => {
                  setQuery(q);
                  commitSearchTerm(q);
                }}
                className="vesper-liquid-pill min-h-[34px] rounded-full px-3.5 text-xs font-medium text-slate-700 dark:text-zinc-100 hover:brightness-105"
              >
                {q}
              </button>
            ))}
          </div>

          <div className="vesper-ios-segmented flex items-center gap-1 rounded-full p-1 ring-1 ring-white/[0.08]">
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
                className={`min-h-[32px] rounded-full px-3 text-xs font-medium transition-all ${
                  codecFilter === f.id
                    ? 'vesper-ios-segmented-active font-semibold text-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {query.trim().length === 0 && recentSearches.length > 0 && (
        <div
          data-testid="recent-searches-section"
          className="vesper-ios-group overflow-hidden rounded-[22px] divide-y divide-slate-200/70 dark:divide-white/[0.07]"
        >
          <div className="flex items-center justify-between gap-2 px-4 py-2.5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Recent Searches</span>
            </div>
            {onClearRecentSearches && (
              <button
                type="button"
                onClick={onClearRecentSearches}
                data-testid="clear-search-history-btn"
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-rose-600 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-rose-400 transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear all</span>
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-200/60 dark:divide-white/[0.06]">
            {recentSearches.map((term) => (
              <div
                key={term}
                className="flex items-center justify-between gap-2 px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-colors"
              >
                <button
                  type="button"
                  onClick={() => {
                    setQuery(term);
                    commitSearchTerm(term);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left text-sm text-slate-800 dark:text-zinc-100"
                >
                  <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-zinc-500" aria-hidden="true" />
                  <span className="truncate">{term}</span>
                </button>
                {onRemoveRecentSearch && (
                  <button
                    type="button"
                    onClick={() => onRemoveRecentSearch(term)}
                    aria-label={`Remove "${term}" from search history`}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:text-zinc-500 dark:hover:bg-white/10 dark:hover:text-zinc-200 transition-colors"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="vesper-ios-group overflow-hidden rounded-[26px] divide-y divide-slate-200/70 dark:divide-white/[0.07]">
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
                  onClick={() => {
                    commitSearchTerm(query);
                    onPlayTrack(track, results);
                  }}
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
                    onClick={() => {
                      commitSearchTerm(query);
                      onAddToQueueNext(track);
                    }}
                    aria-label={`Play next: ${track.title}`}
                    className="vesper-liquid-btn flex h-10 w-10 items-center justify-center rounded-full text-slate-700 dark:text-zinc-200 hover:brightness-110"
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
