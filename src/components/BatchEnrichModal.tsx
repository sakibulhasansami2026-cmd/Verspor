import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, FileCheck2, ImagePlus, Sparkles, X } from 'lucide-react';
import { batchEnrichMissingMetadata, type BatchEnrichResult } from '../core/batchEnricher';
import {
  embedMetadataPermanentlyInTrack,
  prepareBatchEmbedPermissions,
} from '../core/fileEmbedService';
import { isPermanentFileEmbedSupported } from '../core/tagWriter';
import type { Track } from '../core/types';

export interface BatchEnrichFinalPayload extends BatchEnrichResult {
  objectUrlUpdates?: Record<string, string>;
  embeddedFileCount?: number;
}

interface BatchEnrichModalProps {
  tracks: Track[];
  accentColor: string;
  accentInkColor: string;
  onApplyEnrichment: (result: BatchEnrichFinalPayload) => void;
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
  const [embedInFiles, setEmbedInFiles] = useState(true);
  const [running, setRunning] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState<string>('');
  const [done, setDone] = useState(false);
  const [completed, setCompleted] = useState(0);
  const [total, setTotal] = useState(0);
  const [currentTitle, setCurrentTitle] = useState('');
  const [foundArtCount, setFoundArtCount] = useState(0);
  const [foundLyricsCount, setFoundLyricsCount] = useState(0);
  const [embeddedFileCount, setEmbeddedFileCount] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const missingStats = useMemo(() => {
    const missingArt = tracks.filter((t) => !t.artUrl).length;
    const missingLyrics = tracks.filter((t) => !t.lrcLyrics?.trim() && !t.plainLyrics?.trim()).length;
    const embeddable = tracks.filter((t) => isPermanentFileEmbedSupported(t.fileName || t.codec)).length;
    return { missingArt, missingLyrics, embeddable };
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
    setEmbeddedFileCount(0);
    setPhaseLabel('Fetching');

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

    const nextArtUpdates = { ...res.artUpdates };
    const objectUrlUpdates: Record<string, string> = {};
    let writtenCount = 0;

    if (embedInFiles && !ctrl.signal.aborted) {
      const updatedIds = new Set([
        ...Object.keys(res.artUpdates),
        ...Object.keys(res.lyricsUpdates),
      ]);
      const targets = tracks.filter(
        (t) => updatedIds.has(t.id) && isPermanentFileEmbedSupported(t.fileName || t.codec)
      );

      if (targets.length > 0) {
        setPhaseLabel('Writing Files');
        setCompleted(0);
        setTotal(targets.length);
        setCurrentTitle('Requesting file write access...');

        const permGranted = await prepareBatchEmbedPermissions(targets);
        if (permGranted && !ctrl.signal.aborted) {
          for (let i = 0; i < targets.length; i++) {
            if (ctrl.signal.aborted) break;
            const t = targets[i];
            setCurrentTitle(`Embedding ${t.title}`);
            const newArt = res.artUpdates[t.id];
            const newLyr = res.lyricsUpdates[t.id];
            const lyrText = newLyr ? newLyr.lrcLyrics || newLyr.plainLyrics : undefined;

            const outcome = await embedMetadataPermanentlyInTrack(
              t,
              {
                lyrics: lyrText,
                artRemoteUrl: newArt,
              },
              { allowDownloadFallback: false }
            );
            if (outcome.ok && outcome.writtenToDisk) {
              writtenCount += 1;
              setEmbeddedFileCount(writtenCount);
              if (outcome.updatedArtUrl) {
                nextArtUpdates[t.id] = outcome.updatedArtUrl;
              }
              if (outcome.updatedObjectUrl) {
                objectUrlUpdates[t.id] = outcome.updatedObjectUrl;
              }
            }
            setCompleted(i + 1);
          }
        }
      }
    }

    onApplyEnrichment({
      ...res,
      artUpdates: nextArtUpdates,
      objectUrlUpdates: Object.keys(objectUrlUpdates).length > 0 ? objectUrlUpdates : undefined,
      embeddedFileCount: writtenCount,
    });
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

        {missingStats.embeddable > 0 && (
          <label className="flex items-start gap-2.5 rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] px-3.5 py-2.5 cursor-pointer">
            <input
              type="checkbox"
              disabled={running}
              checked={embedInFiles}
              onChange={(e) => setEmbedInFiles(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-emerald-500"
            />
            <span className="min-w-0 text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-zinc-100">
                <FileCheck2 className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                Also embed permanently into audio files
              </span>
              <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-zinc-400">
                Writes covers &amp; lyrics into your original .flac / .mp3 / .m4a files losslessly (when file write access is available).
              </span>
            </span>
          </label>
        )}

        {(running || done || completed > 0) && (
          <div className="rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between font-mono tabular-nums">
              <span className="text-slate-600 dark:text-zinc-300">
                {phaseLabel || 'Processed'} {completed}/{Math.max(1, total)}
              </span>
              <span style={{ color: accentColor }}>
                +{foundArtCount} art · +{foundLyricsCount} lyrics
                {embeddedFileCount > 0 ? ` · ${embeddedFileCount} files` : ''}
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
                {running ? currentTitle : `Finished updating ${completed} tracks`}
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
              Updated {foundArtCount} cover{foundArtCount === 1 ? '' : 's'} &amp; {foundLyricsCount}{' '}
              lyric sheet{foundLyricsCount === 1 ? '' : 's'}
              {embeddedFileCount > 0
                ? ` (${embeddedFileCount} written permanently inside audio files)`
                : ''}.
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
