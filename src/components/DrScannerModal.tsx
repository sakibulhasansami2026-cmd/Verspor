import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Check, Play, X } from 'lucide-react';
import {
  scanTracksDrAndReplayGain,
  type DrBatchScanItem,
  type DrReplayGainResult,
} from '../core/replayGainScanner';
import type { Track } from '../core/types';

interface DrScannerModalProps {
  scopeTitle: string;
  tracks: Track[];
  accentColor: string;
  accentInkColor: string;
  onApplyResults: (updates: Record<string, DrReplayGainResult>) => void;
  onClose: () => void;
}

export function DrScannerModal({
  scopeTitle,
  tracks,
  accentColor,
  accentInkColor,
  onApplyResults,
  onClose,
}: DrScannerModalProps) {
  const [scanning, setScanning] = useState(false);
  const [done, setDone] = useState(false);
  const [completed, setCompleted] = useState(0);
  const [items, setItems] = useState<DrBatchScanItem[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const averageDr = useMemo(() => {
    if (items.length === 0) return null;
    const sum = items.reduce((acc, item) => acc + item.result.drScore, 0);
    return Math.round((sum / items.length) * 10) / 10;
  }, [items]);

  const startScan = async () => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setScanning(true);
    setDone(false);
    setCompleted(0);
    setItems([]);

    const results = await scanTracksDrAndReplayGain(
      tracks,
      (doneCount, _total, latest) => {
        setCompleted(doneCount);
        setItems((prev) => [latest, ...prev.slice(0, 79)]);
      },
      ctrl.signal
    );

    if (!ctrl.signal.aborted) {
      const updates: Record<string, DrReplayGainResult> = {};
      for (const r of results) {
        updates[r.trackId] = r.result;
      }
      onApplyResults(updates);
      setDone(true);
    }
    setScanning(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Dynamic Range and ReplayGain Scanner"
    >
      <div className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#101219] p-5 sm:p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
              style={{ backgroundColor: `${accentColor}1f`, color: accentColor }}
            >
              <Activity className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-50">
                DR &amp; ReplayGain Scanner
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                {scopeTitle} · {tracks.length} track{tracks.length === 1 ? '' : 's'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              abortRef.current?.abort();
              onClose();
            }}
            aria-label="Close DR scanner"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 dark:bg-white/[0.08] text-slate-600 dark:text-zinc-300"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] p-3">
            <div className="text-[11px] text-slate-500 dark:text-zinc-400">Progress</div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-zinc-100">
              {completed}/{tracks.length}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] p-3">
            <div className="text-[11px] text-slate-500 dark:text-zinc-400">Average DR</div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums" style={{ color: accentColor }}>
              {averageDr !== null ? `DR${averageDr}` : '—'}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] p-3">
            <div className="text-[11px] text-slate-500 dark:text-zinc-400">Loudness Ref</div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-zinc-100">
              -18 dBFS
            </div>
          </div>
        </div>

        {tracks.length > 0 && (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.08]">
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${(completed / Math.max(1, tracks.length)) * 100}%`,
                backgroundColor: accentColor,
              }}
            />
          </div>
        )}

        {items.length > 0 && (
          <div className="max-h-60 overflow-y-auto divide-y divide-slate-200/70 dark:divide-white/[0.06] rounded-2xl border border-slate-200 dark:border-white/[0.08]">
            {items.map((item) => {
              const drColor =
                item.result.drScore >= 12
                  ? '#10b981'
                  : item.result.drScore >= 8
                  ? '#f59e0b'
                  : '#f43f5e';
              return (
                <div key={item.trackId} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-900 dark:text-zinc-100">{item.title}</div>
                    <div className="truncate text-[11px] text-slate-500 dark:text-zinc-400">{item.artist}</div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums">
                    <span className="font-bold" style={{ color: drColor }}>
                      DR{item.result.drScore}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                      {item.result.truePeakDb > 0 ? '+' : ''}
                      {item.result.truePeakDb.toFixed(1)} dBTP
                    </span>
                    <span className="text-[11px] text-slate-700 dark:text-zinc-200">
                      {item.result.trackGainDb > 0 ? '+' : ''}
                      {item.result.trackGainDb.toFixed(1)} dB
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {done && (
          <div
            className="flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs text-slate-800 dark:text-zinc-100"
            style={{ borderColor: `${accentColor}44`, backgroundColor: `${accentColor}15` }}
          >
            <Check className="h-4 w-4 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
            <span>DR scores, True Peak (dBTP), and ReplayGain values saved for all scanned tracks.</span>
          </div>
        )}

        <div className="flex items-center gap-2.5">
          {scanning ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="flex min-h-[46px] w-full items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-500/10 text-sm font-semibold text-rose-500"
            >
              Stop Scan
            </button>
          ) : (
            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => void startScan()}
              style={{ backgroundColor: accentColor, color: accentInkColor }}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold disabled:opacity-45"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>{done ? 'Scan Again' : `Analyze ${tracks.length} Tracks`}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
