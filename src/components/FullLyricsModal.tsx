import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Globe, Mic2, Minus, Pause, Play, Plus, RefreshCw, Share2, Upload, X } from 'lucide-react';
import {
  hasNativeTextDownloadBridge,
  saveNativeTextFile,
  shareNativeTextFile,
} from '../core/androidBridge';
import {
  formatDuration,
  getActiveLyricIndex,
  getLyricLineVisualState,
  parseLrc,
  resolveLyricsAnimationStyle,
} from '../core/libraryEngine';
import { formatTrackToLrcDocument, getLrcDownloadFilename } from '../core/tagCleaner';
import { readLyricsTextFromFile } from '../core/tagParser';
import type { LyricsAnimationStyle, Track } from '../core/types';

interface FullLyricsModalProps {
  open: boolean;
  track: Track | null;
  currentTimeSec: number;
  isPlaying: boolean;
  lyricsAnimationStyle?: LyricsAnimationStyle;
  isFetchingOnline: boolean;
  onlineLookupError: string | null;
  vocalRemoverEnabled?: boolean;
  onToggleVocalRemover?: () => void;
  onClose: () => void;
  onSeek: (sec: number) => void;
  onTogglePlay: () => void;
  onAdjustOffsetMs: (trackId: string, deltaMs: number) => void;
  onImportLrc: (trackId: string, lrcText: string) => void;
  onFetchOnlineLyrics: (track: Track, forceRefresh?: boolean) => void;
  onOpenSyncLyrics?: () => void;
  onOpenShareCard?: () => void;
}

export function FullLyricsModal({
  open,
  track,
  currentTimeSec,
  isPlaying,
  lyricsAnimationStyle = 'apple-flow',
  isFetchingOnline,
  onlineLookupError,
  vocalRemoverEnabled = false,
  onToggleVocalRemover,
  onClose,
  onSeek,
  onTogglePlay,
  onAdjustOffsetMs,
  onImportLrc,
  onFetchOnlineLyrics,
  onOpenSyncLyrics,
  onOpenShareCard,
}: FullLyricsModalProps) {
  const [userScrollingPausedUntil, setUserScrollingPausedUntil] = useState(0);
  const [lrcNotice, setLrcNotice] = useState<string | null>(null);
  const modalScrollRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  const offsetMs = track?.lyricsOffsetMs ?? 0;
  const lines = useMemo(
    () => (track ? parseLrc(track.lrcLyrics, offsetMs) : []),
    [track, offsetMs]
  );
  const activeIdx = useMemo(
    () => getActiveLyricIndex(lines, currentTimeSec),
    [lines, currentTimeSec]
  );

  const resolvedAnimStyle = resolveLyricsAnimationStyle(lyricsAnimationStyle);

  // Auto-scroll active line inside the modal container only (never scrolling window)
  useEffect(() => {
    if (!open || activeIdx < 0) return;
    if (Date.now() < userScrollingPausedUntil) return;
    const container = modalScrollRef.current;
    const child = activeLineRef.current;
    if (!container || !child) return;
    const cRect = container.getBoundingClientRect();
    const eRect = child.getBoundingClientRect();
    const targetTop =
      container.scrollTop + (eRect.top - cRect.top) - container.clientHeight / 2 + child.clientHeight / 2;
    container.scrollTo({
      top: Math.max(0, targetTop),
      behavior: resolvedAnimStyle === 'instant' ? 'auto' : 'smooth',
    });
  }, [open, activeIdx, userScrollingPausedUntil, resolvedAnimStyle]);

  if (!open || !track) return null;

  const handleFileImport = async (file: File | undefined) => {
    if (!file) return;
    const text = await readLyricsTextFromFile(file);
    if (!text) {
      setLrcNotice(`"${file.name}" was empty.`);
      window.setTimeout(() => setLrcNotice(null), 3200);
      return;
    }
    onImportLrc(track.id, text);
    setLrcNotice(`Loaded "${file.name}".`);
    window.setTimeout(() => setLrcNotice(null), 3200);
  };

  const lrcExportDoc = formatTrackToLrcDocument(track);
  const handleSaveLrc = () => {
    if (!lrcExportDoc) return;
    const fileName = getLrcDownloadFilename(track);

    if (hasNativeTextDownloadBridge()) {
      const res = saveNativeTextFile({
        content: lrcExportDoc,
        fileName,
        subFolder: 'Lyrics',
        mimeType: 'text/plain',
      });
      if (res?.ok) {
        setLrcNotice(`Saved ${res.location || `Downloads/Verspor/Lyrics/${fileName}`}`);
      } else {
        setLrcNotice(res?.error || 'Could not save .lrc file to Downloads.');
      }
      window.setTimeout(() => setLrcNotice(null), 4200);
      return;
    }

    const blob = new Blob([lrcExportDoc], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setLrcNotice(`Downloaded ${fileName}`);
    window.setTimeout(() => setLrcNotice(null), 3600);
  };

  const handleShareLrc = () => {
    if (!lrcExportDoc) return;
    const fileName = getLrcDownloadFilename(track);
    const shared = shareNativeTextFile({
      content: lrcExportDoc,
      fileName,
      title: `${track.title} — ${track.artist} (.lrc)`,
      mimeType: 'text/plain',
    });
    if (shared) {
      setLrcNotice(`Opened share sheet for ${fileName}`);
      window.setTimeout(() => setLrcNotice(null), 3200);
    }
  };

  const plainText = track.plainLyrics?.trim() || (lines.length === 0 ? (track.lrcLyrics?.trim() ?? '') : '');
  const sourceLabel =
    track.lyricsSource === 'embedded'
      ? 'Embedded Tag'
      : track.lyricsSource === 'sidecar-lrc'
      ? 'Sidecar .LRC'
      : track.lyricsSource === 'online'
      ? 'Online Auto-Fetch'
      : track.lyricsSource === 'manual'
      ? 'Imported .LRC'
      : 'No Local Lyrics';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Full-screen lyrics for ${track.title}`}
      className="fixed inset-0 z-50 flex flex-col text-white"
      style={{
        backgroundColor: '#090a0f',
        backgroundImage: `linear-gradient(160deg, ${track.dominantColor}cc 0%, #090a0f 75%)`,
      }}
    >
      {/* Top Bar */}
      <div className="vesper-glass-dark flex flex-col gap-2.5 px-4 sm:px-6 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-3.5 border-b">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="truncate font-display text-lg font-semibold">{track.title}</div>
            <div className="truncate text-xs text-white/75">
              {track.artist} · {track.album} · {sourceLabel}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close full-screen lyrics"
            className="vesper-liquid-btn flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white/90"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex w-full items-center gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {/* Lyrics timing offset +/- 0.5s */}
          {lines.length > 0 && (
            <div className="vesper-liquid-pill flex shrink-0 items-center gap-1 rounded-xl px-2 py-1">
              <button
                type="button"
                onClick={() => onAdjustOffsetMs(track.id, -500)}
                aria-label="Delay lyrics by 0.5 seconds"
                className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/15"
              >
                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <span className="font-mono text-xs tabular-nums px-1.5">
                {(offsetMs / 1000 >= 0 ? '+' : '') + (offsetMs / 1000).toFixed(1)}s
              </span>
              <button
                type="button"
                onClick={() => onAdjustOffsetMs(track.id, 500)}
                aria-label="Advance lyrics by 0.5 seconds"
                className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/15"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={isFetchingOnline}
            onClick={() => onFetchOnlineLyrics(track, true)}
            className="vesper-liquid-pill inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-medium whitespace-nowrap hover:brightness-110 disabled:opacity-50"
          >
            {isFetchingOnline ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isFetchingOnline ? 'Searching...' : 'Fetch Online'}</span>
          </button>

          <label className="vesper-liquid-pill inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-medium whitespace-nowrap hover:brightness-110">
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Import .lrc</span>
            <input
              type="file"
              accept=".lrc,.txt,text/plain,application/octet-stream,*/*"
              className="sr-only"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                void handleFileImport(file);
              }}
            />
          </label>

          {onToggleVocalRemover && (
            <button
              type="button"
              onClick={onToggleVocalRemover}
              aria-pressed={vocalRemoverEnabled}
              title="Toggle Real-Time Karaoke Vocal Reducer"
              className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-medium whitespace-nowrap border transition-colors ${
                vocalRemoverEnabled
                  ? 'bg-rose-500/80 border-rose-300/60 text-white'
                  : 'bg-black/25 border-white/15 hover:bg-white/15'
              }`}
            >
              <Mic2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Karaoke</span>
            </button>
          )}

          {onOpenSyncLyrics && (
            <button
              type="button"
              onClick={onOpenSyncLyrics}
              title="Open Interactive LRC Sync Maker"
              className="vesper-liquid-pill inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-medium whitespace-nowrap hover:brightness-110"
            >
              <Mic2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sync Maker</span>
            </button>
          )}

          {onOpenShareCard && (
            <button
              type="button"
              onClick={onOpenShareCard}
              title="Create Lyric Poster Card"
              className="vesper-liquid-pill inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-medium whitespace-nowrap hover:brightness-110"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Share Card</span>
            </button>
          )}

          {lrcExportDoc && (
            <button
              type="button"
              onClick={handleSaveLrc}
              title="Download .lrc file for offline playback"
              className="vesper-liquid-pill inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-medium whitespace-nowrap hover:brightness-110"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Save .lrc</span>
            </button>
          )}

          {lrcExportDoc && hasNativeTextDownloadBridge() && (
            <button
              type="button"
              onClick={handleShareLrc}
              title="Share .lrc lyrics file"
              className="vesper-liquid-pill inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-medium whitespace-nowrap hover:brightness-110"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Share .lrc</span>
            </button>
          )}
        </div>
      </div>

      {lrcNotice && (
        <div className="px-4 sm:px-6 py-2 text-xs font-medium text-emerald-200 bg-emerald-950/70 border-b border-emerald-400/25 flex items-center justify-between gap-3">
          <span className="truncate">{lrcNotice}</span>
          <button
            type="button"
            onClick={() => setLrcNotice(null)}
            className="text-emerald-200/80 hover:text-white shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Scrollable Lyrics */}
      <div
        ref={modalScrollRef}
        onWheel={() => setUserScrollingPausedUntil(Date.now() + 3000)}
        onTouchMove={() => setUserScrollingPausedUntil(Date.now() + 3000)}
        className="spotify-lyrics-mask flex-1 overflow-y-auto px-6 py-14 md:px-16"
      >
        <div className="mx-auto max-w-3xl space-y-6">
          {lines.length > 0 ? (
            lines.map((line, idx) => {
              const lineState = getLyricLineVisualState(idx, activeIdx);
              const isActive = lineState === 'active';
              return (
                <button
                  key={`${line.timeSec}-${idx}`}
                  ref={isActive ? activeLineRef : null}
                  type="button"
                  onClick={() => onSeek(line.timeSec)}
                  data-anim={resolvedAnimStyle}
                  data-state={lineState}
                  className={`vesper-lyric-line block w-full text-left rounded-2xl px-4 py-2 font-display text-2xl md:text-3xl leading-snug text-white ${
                    isActive ? 'font-bold' : 'font-semibold'
                  }`}
                >
                  {line.words && isActive ? (
                    <span className="flex flex-wrap gap-x-2 gap-y-1">
                      {line.words.map((w, wi) => {
                        const wordReached = currentTimeSec >= w.timeSec;
                        return (
                          <span
                            key={`${w.timeSec}-${wi}`}
                            className={`transition-colors duration-200 ${
                              wordReached ? 'text-white' : 'text-white/45'
                            }`}
                          >
                            {w.text}
                          </span>
                        );
                      })}
                    </span>
                  ) : (
                    <span>{line.text}</span>
                  )}
                </button>
              );
            })
          ) : plainText ? (
            <div className="whitespace-pre-line text-xl md:text-2xl leading-relaxed text-white/85 font-display">
              {plainText}
            </div>
          ) : (
            <div className="py-20 text-center space-y-4">
              <p className="text-base text-white/70">
                {onlineLookupError || 'No embedded tag or sidecar .lrc lyrics found for this track.'}
              </p>
              <button
                type="button"
                disabled={isFetchingOnline}
                onClick={() => onFetchOnlineLyrics(track, true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white px-5 text-sm font-semibold text-zinc-950 hover:opacity-90 disabled:opacity-50"
              >
                <Globe className="h-4 w-4" aria-hidden="true" />
                <span>{isFetchingOnline ? 'Searching Online...' : 'Search Lyrics Online'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Mini Transport */}
      <div className="vesper-glass-dark flex items-center justify-between gap-4 px-6 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] border-t">
        <span className="font-mono text-xs tabular-nums text-white/80">
          {formatDuration(currentTimeSec)} / {formatDuration(track.durationSec)}
        </span>
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-zinc-950 hover:scale-105 transition-transform"
        >
          {isPlaying ? (
            <Pause className="h-5 w-5 fill-current" aria-hidden="true" />
          ) : (
            <Play className="h-5 w-5 fill-current ml-0.5" aria-hidden="true" />
          )}
        </button>
        <span className="text-xs text-white/65">
          {lines.length > 0 ? 'Tap any line to seek' : plainText ? 'Unsynced Lyrics' : 'Offline Ready'}
        </span>
      </div>
    </div>
  );
}
