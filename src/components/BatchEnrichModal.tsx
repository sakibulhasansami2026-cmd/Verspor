import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ImagePlus, Sparkles, X } from 'lucide-react';
import { batchEnrichMissingMetadata, type BatchEnrichResult } from '../core/batchEnricher';
import type { Track } from '../core/types';

interface BatchEnrichModalProps {
  tracks: Track[];
  accentColor: string;
  accentInkColor: string;
  onApplyEnrichment: (result: BatchEnrichResult) => void;
  onClose: () => void;
}

export function BatchEnrichModal({
  tracks,
  accentColor,
  accentInkColor,
  onApplyEnrichment,
  onClose,
}: BatchEnrichModalProps) {
  const [fetchArt, setFetchArt] = useState(true);
  const [fetchLyrics, setFetchLyrics] = useState(true);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const [completed, setCompleted] = useState(0);
  const [total, setTotal] = useState(0);
  const [currentTitle, setCurrentTitle] = useState('');
  const [foundArtCount, setFoundArtCount] = useState(0);
  const [foundLyricsCount, setFoundLyricsCount] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const missingStats = useMemo(() => {
    const missingArt = tracks.filter((t) => !t.artUrl).length;
    const missingLyrics = tracks.filter((t) => !t.lrcLyrics?.trim() && !t.plainLyrics?.trim()).length;
    return { missingArt, missingLyrics };
  }, [tracks]);

  const handleStart = async () => {
    if (!fetchArt && !fetchLyrics) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setRunning(true);
    setDone(false);
    setCompleted(0);
    setFoundArtCount(0);
    setFoundLyricsCount(0);

    const res = await batchEnrichMissingMetadata(
      tracks,
      { fetchArt, fetchLyrics },
      (prog) => {
        setCompleted(prog.completed);
        setTotal(prog.total);
        setCurrentTitle(prog.currentTitle);
        setFoundArtCount(prog.foundArtCount);
        setFoundLyricsCount(prog.foundLyricsCount);
      },
      ctrl.signal
    );

    onApplyEnrichment(res);
    setRunning(false);
    if (!ctrl.signal.aborted) {
      setDone(true);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Missing Album Art and Auto-Lyrics Fetcher"
    >
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#101219] p-5 sm:p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
              style={{ backgroundColor: `${accentColor}1f`, color: accentColor }}
            >
              <ImagePlus className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-50">
                Missing Art &amp; Auto-Lyrics Fetcher
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                One-tap enrichment for {missingStats.missingArt} missing covers &amp; {missingStats.missingLyrics} missing lyrics
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              abortRef.current?.abort();
              onClose();
            }}
            aria-label="Close enrichment fetcher"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 dark:bg-white/[0.08] text-slate-600 dark:text-zinc-300"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={running}
            onClick={() => setFetchArt((v) => !v)}
            style={fetchArt ? { borderColor: `${accentColor}77`, backgroundColor: `${accentColor}15` } : undefined}
            className="min-h-[54px] rounded-2xl border border-slate-200 dark:border-white/[0.08] px-3.5 py-2.5 text-left"
          >
            <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">Hi-Res Cover Art</div>
            <div className="text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums">
              {missingStats.missingArt} tracks missing
            </div>
          </button>

          <button
            type="button"
            disabled={running}
            onClick={() => setFetchLyrics((v) => !v)}
            style={fetchLyrics ? { borderColor: `${accentColor}77`, backgroundColor: `${accentColor}15` } : undefined}
            className="min-h-[54px] rounded-2xl border border-slate-200 dark:border-white/[0.08] px-3.5 py-2.5 text-left"
          >
            <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">Synced LRC Lyrics</div>
            <div className="text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums">
              {missingStats.missingLyrics} tracks missing
            </div>
          </button>
        </div>

        {(running || done || completed > 0) && (
          <div className="rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between font-mono tabular-nums">
              <span className="text-slate-600 dark:text-zinc-300">
                Processed {completed}/{Math.max(1, total)}
              </span>
              <span style={{ color: accentColor }}>
                +{foundArtCount} art · +{foundLyricsCount} lyrics
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.08]">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${(completed / Math.max(1, total)) * 100}%`,
                  backgroundColor: accentColor,
                }}
              />
            </div>
            {currentTitle && (
              <div className="truncate text-[11px] text-slate-500 dark:text-zinc-400">
                {running ? `Checking: ${currentTitle}` : `Finished checking ${completed} tracks`}
              </div>
            )}
          </div>
        )}

        {done && (
          <div
            className="flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs text-slate-800 dark:text-zinc-100"
            style={{ borderColor: `${accentColor}44`, backgroundColor: `${accentColor}15` }}
          >
            <Check className="h-4 w-4 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
            <span>
              Updated library with {foundArtCount} album cover{foundArtCount === 1 ? '' : 's'} and{' '}
              {foundLyricsCount} lyric sheet{foundLyricsCount === 1 ? '' : 's'}.
            </span>
          </div>
        )}

        <div className="flex items-center gap-2.5">
          {running ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="flex min-h-[46px] w-full items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-500/10 text-sm font-semibold text-rose-500"
            >
              Stop Fetching
            </button>
          ) : (
            <button
              type="button"
              disabled={!fetchArt && !fetchLyrics}
              onClick={() => void handleStart()}
              style={{ backgroundColor: accentColor, color: accentInkColor }}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold disabled:opacity-45"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>Fetch Missing Art &amp; Lyrics</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
