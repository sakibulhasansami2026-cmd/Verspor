import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Download,
  Edit3,
  FileCheck2,
  FileText,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  buildSyncedLrcFromLines,
  formatDuration,
  formatLrcTimestamp,
  getContrastTextColor,
  parseLrc,
} from '../core/libraryEngine';
import { getLrcDownloadFilename } from '../core/tagCleaner';
import { readLyricsTextFromFile } from '../core/tagParser';
import { isPermanentFileEmbedSupported } from '../core/tagWriter';
import type { Track } from '../core/types';
import { vesperAudio } from '../playback/audioEngine';

interface SyncLineRow {
  id: string;
  text: string;
  timeSec: number | null;
}

interface LyricsSyncEditorModalProps {
  open: boolean;
  track: Track | null;
  isPlaying: boolean;
  accentColor: string;
  onClose: () => void;
  onTogglePlay: () => void;
  onSeek: (sec: number) => void;
  onSaveLrc: (trackId: string, lrcText: string) => void;
  onSaveAndEmbedLrc?: (trackId: string, lrcText: string) => Promise<void>;
}

function buildInitialRows(track: Track | null): SyncLineRow[] {
  if (!track) return [];
  const parsed = parseLrc(track.lrcLyrics, 0);
  if (parsed.length > 0) {
    return parsed.map((line, idx) => ({
      id: `row-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      text: line.text,
      timeSec: line.timeSec,
    }));
  }
  const rawText = (track.plainLyrics || track.lrcLyrics || '').trim();
  if (!rawText) return [];
  return rawText
    .split(/\r?\n/)
    .map((line) => line.replace(/^\[\d{2}:\d{2}(?:\.\d{2,3})?\]/, '').trim())
    .filter(Boolean)
    .map((text, idx) => ({
      id: `row-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      text,
      timeSec: null,
    }));
}

export function LyricsSyncEditorModal({
  open,
  track,
  isPlaying,
  accentColor,
  onClose,
  onTogglePlay,
  onSeek,
  onSaveLrc,
  onSaveAndEmbedLrc,
}: LyricsSyncEditorModalProps) {
  const [rows, setRows] = useState<SyncLineRow[]>([]);
  const [cursorIndex, setCursorIndex] = useState(0);
  const [editMode, setEditMode] = useState(false);
  const [rawTextDraft, setRawTextDraft] = useState('');
  const [liveTimeSec, setLiveTimeSec] = useState(0);
  const [embeddingFile, setEmbeddingFile] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [historyStack, setHistoryStack] = useState<Array<{ rows: SyncLineRow[]; cursor: number }>>([]);
  const listRef = useRef<HTMLDivElement | null>(null);
  const lrcInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open || !track) return;
    const initial = buildInitialRows(track);
    setRows(initial);
    setRawTextDraft(initial.map((r) => r.text).join('\n'));
    const firstUnstamped = initial.findIndex((r) => r.timeSec === null);
    setCursorIndex(firstUnstamped >= 0 ? firstUnstamped : 0);
    setEditMode(initial.length === 0);
    setHistoryStack([]);
    setLiveTimeSec(vesperAudio.getLiveTimeSec() ?? 0);
  }, [open, track]);

  useEffect(() => {
    if (!open) return;
    let timer = 0;
    const updateClock = () => {
      setLiveTimeSec(vesperAudio.getLiveTimeSec() ?? 0);
      timer = window.setTimeout(updateClock, 50);
    };
    updateClock();
    return () => window.clearTimeout(timer);
  }, [open, isPlaying]);

  const stampCurrentLine = useCallback(() => {
    if (editMode || rows.length === 0) return;
    const idx = Math.max(0, Math.min(rows.length - 1, cursorIndex));
    const currentT = Math.max(0, vesperAudio.getLiveTimeSec() ?? liveTimeSec);
    setHistoryStack((prev) => [...prev.slice(-24), { rows, cursor: cursorIndex }]);
    setRows((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, timeSec: Math.round(currentT * 100) / 100 } : row))
    );
    if (idx < rows.length - 1) {
      setCursorIndex(idx + 1);
    }
  }, [editMode, rows, cursorIndex, liveTimeSec]);

  const handleUndo = useCallback(() => {
    setHistoryStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRows(last.rows);
      setCursorIndex(last.cursor);
      return prev.slice(0, -1);
    });
  }, []);

  useEffect(() => {
    if (!open || editMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === 'Enter') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'TEXTAREA' || tag === 'INPUT') return;
        e.preventDefault();
        stampCurrentLine();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, editMode, stampCurrentLine, handleUndo]);

  useEffect(() => {
    if (!open || editMode) return;
    const activeEl = listRef.current?.querySelector(`[data-sync-idx="${cursorIndex}"]`) as HTMLElement | null;
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [open, editMode, cursorIndex]);

  const stampedCount = useMemo(() => rows.filter((r) => r.timeSec !== null).length, [rows]);

  if (!open || !track) return null;

  const applyRawText = () => {
    const cleaned = rawTextDraft
      .split(/\r?\n/)
      .map((line) => line.replace(/^\[\d{2}:\d{2}(?:\.\d{2,3})?\]/, '').trim())
      .filter(Boolean);

    const nextRows: SyncLineRow[] = cleaned.map((text, idx) => {
      const existing = rows[idx];
      return {
        id: existing?.id ?? `row-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        text,
        timeSec: existing && existing.text === text ? existing.timeSec : null,
      };
    });
    setRows(nextRows);
    setCursorIndex(0);
    setEditMode(false);
  };

  const nudgeLine = (idx: number, deltaSec: number) => {
    setRows((prev) =>
      prev.map((r, i) =>
        i === idx && r.timeSec !== null
          ? { ...r, timeSec: Math.max(0, Math.round((r.timeSec + deltaSec) * 100) / 100) }
          : r
      )
    );
  };

  const clearLineStamp = (idx: number) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, timeSec: null } : r)));
  };

  const handleSave = () => {
    const lrc = buildSyncedLrcFromLines(rows);
    if (!lrc) return;
    onSaveLrc(track.id, lrc);
    onClose();
  };

  const handleSaveAndEmbed = async () => {
    const lrc = buildSyncedLrcFromLines(rows);
    if (!lrc || !onSaveAndEmbedLrc || embeddingFile) return;
    setEmbeddingFile(true);
    try {
      await onSaveAndEmbedLrc(track.id, lrc);
      onClose();
    } finally {
      setEmbeddingFile(false);
    }
  };

  const handleDownload = () => {
    const lrc = buildSyncedLrcFromLines(rows);
    if (!lrc) return;
    const doc = `[ti:${track.title}]\n[ar:${track.artist}]\n[al:${track.album}]\n${lrc}`;
    const blob = new Blob([doc], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = getLrcDownloadFilename(track);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`LRC Sync Maker for ${track.title}`}
      className="fixed inset-0 z-[70] flex items-center justify-center p-2 sm:p-5 bg-slate-900/35 dark:bg-black/70 backdrop-blur-md"
    >
      <div className="flex w-full max-w-2xl max-h-[92vh] flex-col overflow-hidden rounded-3xl border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-white/[0.08] px-4 py-3.5">
          <div className="min-w-0">
            <h3 className="truncate font-display text-base font-bold">LRC Sync Maker</h3>
            <p className="truncate text-xs text-slate-500 dark:text-zinc-400">
              {track.title} · {track.artist}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => lrcInputRef.current?.click()}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.06] px-3 text-xs font-medium hover:bg-slate-200 dark:hover:bg-white/[0.1]"
            >
              <FileText className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
              <span className="hidden sm:inline">Import .LRC</span>
              <span className="sm:hidden">.LRC</span>
            </button>
            <input
              ref={lrcInputRef}
              type="file"
              accept=".lrc,.txt,text/plain,application/octet-stream,*/*"
              className="sr-only"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (!file) return;
                void (async () => {
                  const text = await readLyricsTextFromFile(file);
                  if (!text) {
                    setImportNotice(`"${file.name}" was empty.`);
                    window.setTimeout(() => setImportNotice(null), 3000);
                    return;
                  }
                  const parsed = parseLrc(text, 0);
                  const nextRows: SyncLineRow[] =
                    parsed.length > 0
                      ? parsed.map((line, idx) => ({
                          id: `row-imp-${idx}-${Math.random().toString(36).slice(2, 6)}`,
                          text: line.text,
                          timeSec: line.timeSec,
                        }))
                      : text
                          .split(/\r?\n/)
                          .map((l) => l.replace(/^\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/, '').trim())
                          .filter(Boolean)
                          .map((t, idx) => ({
                            id: `row-imp-${idx}-${Math.random().toString(36).slice(2, 6)}`,
                            text: t,
                            timeSec: null,
                          }));
                  setRows(nextRows);
                  setRawTextDraft(nextRows.map((r) => r.text).join('\n'));
                  setCursorIndex(0);
                  setEditMode(false);
                  setHistoryStack([]);
                  setImportNotice(
                    `Loaded ${nextRows.length} lines from "${file.name}"${parsed.length > 0 ? ' (timed)' : ''}.`
                  );
                  window.setTimeout(() => setImportNotice(null), 3600);
                })();
              }}
            />
            <button
              type="button"
              onClick={() => {
                if (!editMode) {
                  setRawTextDraft(rows.map((r) => r.text).join('\n'));
                }
                setEditMode((v) => !v);
              }}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.06] px-3 text-xs font-medium hover:bg-slate-200 dark:hover:bg-white/[0.1]"
            >
              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
              {editMode ? 'Back to Sync' : 'Edit Lines'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close sync maker"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-white/[0.1]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        {importNotice && (
          <div className="border-b border-emerald-500/25 bg-emerald-500/10 px-4 py-1.5 text-xs text-emerald-700 dark:text-emerald-300">
            {importNotice}
          </div>
        )}

        {/* Transport Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-black/30 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onSeek(Math.max(0, liveTimeSec - 5))}
              aria-label="Rewind 5 seconds"
              className="flex h-10 items-center gap-1 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-white/[0.06] px-2.5 text-xs font-medium"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              -5s
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="flex h-10 w-10 items-center justify-center rounded-xl"
              style={{ backgroundColor: accentColor, color: getContrastTextColor(accentColor) }}
            >
              {isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={() => onSeek(Math.min(track.durationSec, liveTimeSec + 5))}
              aria-label="Forward 5 seconds"
              className="flex h-10 items-center gap-1 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-white/[0.06] px-2.5 text-xs font-medium"
            >
              +5s
              <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
            <span className="font-semibold text-slate-900 dark:text-white">
              {formatLrcTimestamp(liveTimeSec)}
            </span>
            <span className="text-slate-400 dark:text-zinc-500">
              / {formatDuration(track.durationSec)}
            </span>
            <span className="text-slate-500 dark:text-zinc-400">
              {stampedCount}/{rows.length} stamped
            </span>
          </div>
        </div>

        {/* Body */}
        {editMode ? (
          <div className="flex-1 flex flex-col gap-3 p-4 overflow-y-auto">
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Paste or type one lyric line per row. When ready, switch to Tap Sync and press Space or tap Stamp Line on the beat.
            </p>
            <textarea
              value={rawTextDraft}
              onChange={(e) => setRawTextDraft(e.target.value)}
              rows={12}
              placeholder="Paste lyrics lines here (one sentence per line)..."
              className="w-full flex-1 rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-black/35 p-3.5 text-sm leading-relaxed text-slate-900 dark:text-zinc-100 focus:outline-none"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={applyRawText}
                className="flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-sm font-semibold text-white"
                style={{ backgroundColor: accentColor }}
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                Load {rawTextDraft.split(/\r?\n/).filter((l) => l.trim()).length} Lines for Sync
              </button>
            </div>
          </div>
        ) : (
          <div ref={listRef} className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-1.5">
            {rows.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <p className="text-sm text-slate-500 dark:text-zinc-400">No lyric lines loaded yet.</p>
                <button
                  type="button"
                  onClick={() => setEditMode(true)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-xs font-semibold text-white"
                  style={{ backgroundColor: accentColor }}
                >
                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  Paste Lyric Lines
                </button>
              </div>
            ) : (
              rows.map((row, idx) => {
                const isCursor = idx === cursorIndex;
                return (
                  <div
                    key={row.id}
                    data-sync-idx={idx}
                    onClick={() => setCursorIndex(idx)}
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2 cursor-pointer transition-colors ${
                      isCursor
                        ? 'border-blue-500/60 bg-blue-500/10 dark:bg-blue-500/15'
                        : 'border-slate-200/80 dark:border-white/[0.06] bg-slate-50/70 dark:bg-white/[0.02] hover:bg-slate-100 dark:hover:bg-white/[0.05]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCursorIndex(idx);
                        if (row.timeSec !== null) {
                          onSeek(row.timeSec);
                        }
                      }}
                      className="shrink-0 rounded-lg bg-slate-200/80 dark:bg-black/40 px-2 py-1 font-mono text-[11px] font-semibold tabular-nums text-slate-700 dark:text-zinc-200"
                    >
                      {row.timeSec !== null ? formatLrcTimestamp(row.timeSec) : '[--:--.--]'}
                    </button>

                    <div className={`min-w-0 flex-1 text-sm ${isCursor ? 'font-semibold text-slate-900 dark:text-white' : 'text-slate-700 dark:text-zinc-300'}`}>
                      {row.text}
                    </div>

                    {row.timeSec !== null && (
                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => nudgeLine(idx, -0.2)}
                          className="h-8 rounded-lg px-1.5 font-mono text-[10px] bg-slate-200/70 dark:bg-white/[0.06] hover:bg-slate-300 dark:hover:bg-white/[0.12]"
                        >
                          -0.2
                        </button>
                        <button
                          type="button"
                          onClick={() => nudgeLine(idx, 0.2)}
                          className="h-8 rounded-lg px-1.5 font-mono text-[10px] bg-slate-200/70 dark:bg-white/[0.06] hover:bg-slate-300 dark:hover:bg-white/[0.12]"
                        >
                          +0.2
                        </button>
                        <button
                          type="button"
                          onClick={() => clearLineStamp(idx)}
                          aria-label="Clear timestamp"
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Bottom Action Footer */}
        {!editMode && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-black/40 px-4 py-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={rows.length === 0}
                onClick={stampCurrentLine}
                className="flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-sm font-semibold shadow-md disabled:opacity-40"
                style={{ backgroundColor: accentColor, color: getContrastTextColor(accentColor) }}
              >
                <Clock className="h-4 w-4" aria-hidden="true" />
                Stamp Line (Space)
              </button>
              <button
                type="button"
                disabled={historyStack.length === 0}
                onClick={handleUndo}
                aria-label="Undo last stamp"
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-white/[0.06] px-3 text-xs font-medium disabled:opacity-40"
              >
                <Undo2 className="h-4 w-4" aria-hidden="true" />
                Undo
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={stampedCount === 0}
                onClick={handleDownload}
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-white/[0.06] px-3 text-xs font-medium disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                .LRC
              </button>
              <button
                type="button"
                disabled={stampedCount === 0}
                onClick={handleSave}
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                Save Lyrics
              </button>
              {onSaveAndEmbedLrc && isPermanentFileEmbedSupported(track.fileName || track.codec) && (
                <button
                  type="button"
                  disabled={stampedCount === 0 || embeddingFile}
                  onClick={() => void handleSaveAndEmbed()}
                  className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40"
                >
                  {embeddingFile ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <FileCheck2 className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{embeddingFile ? 'Embedding...' : 'Embed in File'}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
