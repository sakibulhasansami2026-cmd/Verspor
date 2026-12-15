import { useEffect, useMemo, useRef, useState } from 'react';
import { BellRing, Check, Download, ExternalLink, Pause, Play, Scissors, X } from 'lucide-react';
import { hasNativePosterBridge, openNativeSoundSettings, saveNativeAudioClip } from '../core/androidBridge';
import { cutTrackAudioClip, type CutClipResult } from '../core/audioCutter';
import { formatDuration } from '../core/libraryEngine';
import type { Track } from '../core/types';

interface RingtoneCutterModalProps {
  track: Track;
  accentColor: string;
  accentInkColor: string;
  onPauseMainPlayer?: () => void;
  onClose: () => void;
}

export function RingtoneCutterModal({
  track,
  accentColor,
  accentInkColor,
  onPauseMainPlayer,
  onClose,
}: RingtoneCutterModalProps) {
  const maxTrackSec = Math.max(12, Math.floor(track.durationSec || 30));
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(Math.min(maxTrackSec, 30));
  const [fadeInSec, setFadeInSec] = useState(1.2);
  const [fadeOutSec, setFadeOutSec] = useState(2.0);
  const [busy, setBusy] = useState(false);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [clipResult, setClipResult] = useState<CutClipResult | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const clipDuration = useMemo(() => Math.max(2, Math.min(45, endSec - startSec)), [startSec, endSec]);

  useEffect(() => {
    onPauseMainPlayer?.();
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  const handleStartChange = (nextStart: number) => {
    const safeStart = Math.max(0, Math.min(maxTrackSec - 3, nextStart));
    setStartSec(safeStart);
    if (endSec - safeStart < 3) {
      setEndSec(Math.min(maxTrackSec, safeStart + 3));
    } else if (endSec - safeStart > 45) {
      setEndSec(safeStart + 45);
    }
    setClipResult(null);
  };

  const handleEndChange = (nextEnd: number) => {
    const clampedEnd = Math.max(startSec + 3, Math.min(maxTrackSec, nextEnd));
    if (clampedEnd - startSec > 45) {
      setEndSec(startSec + 45);
    } else {
      setEndSec(clampedEnd);
    }
    setClipResult(null);
  };

  const ensureClipRendered = async (): Promise<CutClipResult> => {
    if (clipResult) return clipResult;
    setBusy(true);
    setErrorMessage(null);
    try {
      const rendered = await cutTrackAudioClip(track, {
        startSec,
        endSec,
        fadeInSec,
        fadeOutSec,
        maxClipDurationSec: 45,
      });
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
      previewUrlRef.current = rendered.blobUrl;
      setClipResult(rendered);
      return rendered;
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePreview = async () => {
    if (isPreviewPlaying && previewAudioRef.current) {
      previewAudioRef.current.pause();
      setIsPreviewPlaying(false);
      return;
    }
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const rendered = await ensureClipRendered();
      if (!previewAudioRef.current) {
        previewAudioRef.current = new Audio();
      }
      const audio = previewAudioRef.current;
      audio.src = rendered.blobUrl;
      audio.onended = () => setIsPreviewPlaying(false);
      await audio.play();
      setIsPreviewPlaying(true);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not render audio preview.');
      setIsPreviewPlaying(false);
    }
  };

  const handleSaveOutput = async (asRingtone: boolean) => {
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const rendered = await ensureClipRendered();
      const nativeRes = saveNativeAudioClip(rendered.base64Wav, rendered.suggestedFileName, asRingtone);
      if (nativeRes) {
        if (nativeRes.ok) {
          setStatusMessage(
            asRingtone
              ? `Saved to Phone ${nativeRes.location || 'Ringtones/Verspor'}. Tap "Open Phone Sound Settings" below to pick it as your ringtone!`
              : `Saved audio clip to Phone ${nativeRes.location || 'Music/Verspor'}.`
          );
        } else {
          setErrorMessage(nativeRes.error || 'Failed to save audio clip on Android storage.');
        }
        return;
      }

      // Browser download fallback
      const a = document.createElement('a');
      a.href = rendered.blobUrl;
      a.download = rendered.suggestedFileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setStatusMessage(
        `Downloaded "${rendered.suggestedFileName}" (${rendered.durationSec}s WAV with fade-in/out).`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to trim audio file.');
    }
  };

  const isNativeApk = hasNativePosterBridge();
  const startPct = (startSec / maxTrackSec) * 100;
  const widthPct = ((endSec - startSec) / maxTrackSec) * 100;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Ringtone & Audio Clip Cutter"
    >
      <div className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#101219] p-5 sm:p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
              style={{ backgroundColor: `${accentColor}1f`, color: accentColor }}
            >
              <Scissors className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-50">
                Ringtone &amp; Audio Clip Cutter
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                {track.title} · {track.artist}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close ringtone cutter"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 dark:bg-white/[0.08] text-slate-600 dark:text-zinc-300"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Visual Range Window */}
        <div className="rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] p-4 space-y-3">
          <div className="relative h-14 overflow-hidden rounded-xl bg-slate-200/70 dark:bg-black/40 flex items-center px-2">
            {/* Deterministic visual bars */}
            <div className="flex w-full items-center justify-between gap-0.5 h-10 opacity-45">
              {Array.from({ length: 44 }).map((_, idx) => {
                const h = 24 + Math.abs(Math.sin(idx * 0.72 + track.title.length)) * 72;
                return (
                  <div
                    key={idx}
                    className="flex-1 rounded-full bg-slate-500 dark:bg-zinc-400"
                    style={{ height: `${h}%` }}
                  />
                );
              })}
            </div>
            <div
              className="absolute inset-y-0 border-x-2 pointer-events-none"
              style={{
                left: `${startPct}%`,
                width: `${Math.max(4, widthPct)}%`,
                borderColor: accentColor,
                backgroundColor: `${accentColor}28`,
              }}
            />
          </div>

          <div className="flex items-center justify-between font-mono text-xs tabular-nums">
            <span className="text-slate-600 dark:text-zinc-300">Start: {formatDuration(startSec)}</span>
            <span className="font-semibold" style={{ color: accentColor }}>
              Clip: {Math.round(clipDuration)}s (Max 45s)
            </span>
            <span className="text-slate-600 dark:text-zinc-300">End: {formatDuration(endSec)}</span>
          </div>
        </div>

        {/* Trim Sliders */}
        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <label htmlFor="cutter-start" className="font-medium text-slate-700 dark:text-zinc-300">
                Start Point
              </label>
              <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400">{formatDuration(startSec)}</span>
            </div>
            <input
              id="cutter-start"
              type="range"
              min={0}
              max={Math.max(1, maxTrackSec - 3)}
              step={1}
              value={startSec}
              onChange={(e) => handleStartChange(Number(e.target.value))}
              className="vesper-slider w-full"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <label htmlFor="cutter-end" className="font-medium text-slate-700 dark:text-zinc-300">
                End Point
              </label>
              <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400">{formatDuration(endSec)}</span>
            </div>
            <input
              id="cutter-end"
              type="range"
              min={Math.min(maxTrackSec, startSec + 3)}
              max={Math.min(maxTrackSec, startSec + 45)}
              step={1}
              value={endSec}
              onChange={(e) => handleEndChange(Number(e.target.value))}
              className="vesper-slider w-full"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-slate-600 dark:text-zinc-400">Fade-In</span>
                <span className="font-mono tabular-nums" style={{ color: accentColor }}>{fadeInSec.toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={3}
                step={0.3}
                value={fadeInSec}
                onChange={(e) => {
                  setFadeInSec(Number(e.target.value));
                  setClipResult(null);
                }}
                className="vesper-slider w-full"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-slate-600 dark:text-zinc-400">Fade-Out</span>
                <span className="font-mono tabular-nums" style={{ color: accentColor }}>{fadeOutSec.toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={4}
                step={0.5}
                value={fadeOutSec}
                onChange={(e) => {
                  setFadeOutSec(Number(e.target.value));
                  setClipResult(null);
                }}
                className="vesper-slider w-full"
              />
            </div>
          </div>
        </div>

        {errorMessage && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-500">
            {errorMessage}
          </div>
        )}

        {statusMessage && (
          <div
            className="flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed text-slate-800 dark:text-zinc-100"
            style={{ borderColor: `${accentColor}44`, backgroundColor: `${accentColor}15` }}
          >
            <Check className="h-4 w-4 shrink-0 mt-0.5" style={{ color: accentColor }} aria-hidden="true" />
            <span>{statusMessage}</span>
          </div>
        )}

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleTogglePreview()}
            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 dark:border-white/[0.12] bg-slate-100 dark:bg-white/[0.06] text-sm font-semibold text-slate-900 dark:text-zinc-100 hover:bg-slate-200/70 dark:hover:bg-white/[0.1]"
          >
            {isPreviewPlaying ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
            <span>{busy ? 'Rendering Preview...' : isPreviewPlaying ? 'Pause Clip Preview' : 'Preview Trimmed Clip'}</span>
          </button>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveOutput(true)}
              style={{ backgroundColor: accentColor, color: accentInkColor }}
              className="flex min-h-[46px] items-center justify-center gap-2 rounded-2xl px-4 text-xs font-semibold hover:opacity-90"
            >
              <BellRing className="h-4 w-4" aria-hidden="true" />
              <span>Save as Phone Ringtone</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveOutput(false)}
              className="flex min-h-[46px] items-center justify-center gap-2 rounded-2xl border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-white/[0.05] px-4 text-xs font-semibold text-slate-800 dark:text-zinc-100 hover:bg-slate-50 dark:hover:bg-white/[0.09]"
            >
              <Download className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
              <span>Save Shareable WAV Clip</span>
            </button>
          </div>

          {isNativeApk && (
            <button
              type="button"
              onClick={() => openNativeSoundSettings()}
              className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl text-xs font-medium text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.05]"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open Phone Sound Settings</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
