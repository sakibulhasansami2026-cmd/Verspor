import { useEffect, useRef, useState } from 'react';
import {
  buildDeterministicWaveform,
  extractTrackWaveformPeaks,
} from '../core/waveformExtractor';
import type { Track } from '../core/types';

interface WaveformSeekbarProps {
  track: Track;
  durationSec: number;
  currentTimeSec: number;
  accentColor: string;
  abRepeat: { aSec: number | null; bSec: number | null };
  compact?: boolean;
  onScrubStart?: () => void;
  onScrubChange?: (sec: number) => void;
  onSeek: (sec: number) => void;
}

const BAR_COUNT = 72;

export function WaveformSeekbar({
  track,
  durationSec,
  currentTimeSec,
  accentColor,
  abRepeat,
  compact = false,
  onScrubStart,
  onScrubChange,
  onSeek,
}: WaveformSeekbarProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const [peaks, setPeaks] = useState<number[]>(() =>
    buildDeterministicWaveform(track.id, BAR_COUNT)
  );
  const [decodedReal, setDecodedReal] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setPeaks(buildDeterministicWaveform(track.id, BAR_COUNT));
    setDecodedReal(false);

    void extractTrackWaveformPeaks(track, BAR_COUNT).then((res) => {
      if (cancelled) return;
      setPeaks(res.peaks);
      setDecodedReal(res.decodedFromAudio);
    });

    return () => {
      cancelled = true;
    };
  }, [track]);

  const safeDuration = Math.max(0.1, durationSec || track.durationSec || 1);
  const progress = Math.max(0, Math.min(1, currentTimeSec / safeDuration));

  const resolveSecFromClientX = (clientX: number): number => {
    const el = containerRef.current;
    if (!el) return currentTimeSec;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return currentTimeSec;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Number((ratio * safeDuration).toFixed(2));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    onScrubStart?.();
    const sec = resolveSecFromClientX(e.clientX);
    onScrubChange?.(sec);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const sec = resolveSecFromClientX(e.clientX);
    onScrubChange?.(sec);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const sec = resolveSecFromClientX(e.clientX);
    onSeek(sec);
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 15 : 5;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onSeek(Math.min(safeDuration, currentTimeSec + step));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onSeek(Math.max(0, currentTimeSec - step));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onSeek(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onSeek(safeDuration);
    }
  };

  const aRatio =
    abRepeat.aSec !== null ? Math.max(0, Math.min(1, abRepeat.aSec / safeDuration)) : null;
  const bRatio =
    abRepeat.bSec !== null ? Math.max(0, Math.min(1, abRepeat.bSec / safeDuration)) : null;

  return (
    <div className="space-y-1">
      <div
        ref={containerRef}
        id="now-playing-seek"
        role="slider"
        tabIndex={0}
        aria-label="Waveform playback position"
        aria-valuemin={0}
        aria-valuemax={Math.round(safeDuration)}
        aria-valuenow={Math.round(currentTimeSec)}
        title={decodedReal ? 'PCM Waveform Scrubber' : 'Waveform Scrubber'}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onKeyDown={handleKeyDown}
        className={`relative flex ${
          compact ? 'h-9 min-h-[36px]' : 'h-12 min-h-[44px]'
        } w-full cursor-pointer touch-none select-none items-center gap-[2px] rounded-xl px-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400`}
      >
        {/* A-B Loop Range Highlight */}
        {aRatio !== null && bRatio !== null && bRatio > aRatio && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-1 rounded-md border border-dashed"
            style={{
              left: `${aRatio * 100}%`,
              width: `${(bRatio - aRatio) * 100}%`,
              backgroundColor: `${accentColor}1c`,
              borderColor: `${accentColor}88`,
            }}
          />
        )}

        {peaks.map((amp, idx) => {
          const barPos = (idx + 0.5) / peaks.length;
          const isPlayed = barPos <= progress;
          const heightPct = Math.round(Math.max(16, Math.min(100, amp * 100)));
          return (
            <span
              key={idx}
              aria-hidden="true"
              className="flex-1 rounded-full transition-colors duration-75"
              style={{
                height: `${heightPct}%`,
                backgroundColor: isPlayed ? accentColor : 'rgba(148, 163, 184, 0.34)',
                opacity: isPlayed ? 0.96 : 0.72,
              }}
            />
          );
        })}

        {/* A / B Markers */}
        {aRatio !== null && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0.5 w-0.5 rounded-full bg-emerald-400"
            style={{ left: `${aRatio * 100}%` }}
          />
        )}
        {bRatio !== null && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0.5 w-0.5 rounded-full bg-rose-400"
            style={{ left: `${bRatio * 100}%` }}
          />
        )}

        {/* Active Playhead Line */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-1 w-[2.5px] -translate-x-1/2 rounded-full shadow-sm"
          style={{
            left: `${progress * 100}%`,
            backgroundColor: '#ffffff',
            boxShadow: `0 0 8px ${accentColor}`,
          }}
        />
      </div>
    </div>
  );
}
