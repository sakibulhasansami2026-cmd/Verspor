import { useEffect, useRef, useState } from 'react';
import { Fingerprint, Lock, Music2, Pause, Play, SkipBack, SkipForward, Unlock } from 'lucide-react';
import {
  getNativePocketGuardLockStatus,
  lockScreenNowViaNative,
  openNativeFingerprintLockSettings,
  type PocketGuardLockStatus,
} from '../core/androidBridge';
import { formatDuration } from '../core/libraryEngine';
import type { Track } from '../core/types';

interface PocketGuardOverlayProps {
  open: boolean;
  track: Track | null;
  isPlaying: boolean;
  currentTimeSec: number;
  accentColor: string;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onUnlock: () => void;
}

export function PocketGuardOverlay({
  open,
  track,
  isPlaying,
  currentTimeSec,
  accentColor,
  onTogglePlay,
  onPrev,
  onNext,
  onUnlock,
}: PocketGuardOverlayProps) {
  const [holdProgress, setHoldProgress] = useState(0);
  const [slidePct, setSlidePct] = useState(0);
  const [slidePx, setSlidePx] = useState(0);
  const [lockStatus, setLockStatus] = useState<PocketGuardLockStatus | null>(null);
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );
  const holdTimerRef = useRef<number | null>(null);
  const holdStartRef = useRef<number>(0);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const slidingRef = useRef(false);

  useEffect(() => {
    if (!open) {
      setHoldProgress(0);
      setSlidePct(0);
      setSlidePx(0);
      if (holdTimerRef.current) {
        window.clearInterval(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      return;
    }
    const updateClock = () => {
      setClockText(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    };
    const refreshStatus = () => {
      setLockStatus(getNativePocketGuardLockStatus());
    };
    updateClock();
    refreshStatus();
    const timer = window.setInterval(updateClock, 15000);
    const onFocus = () => refreshStatus();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [open]);

  if (!open) return null;

  const clearHold = () => {
    if (holdTimerRef.current) {
      window.clearInterval(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setHoldProgress(0);
  };

  const startHold = () => {
    clearHold();
    holdStartRef.current = Date.now();
    holdTimerRef.current = window.setInterval(() => {
      const elapsed = Date.now() - holdStartRef.current;
      const pct = Math.min(100, Math.round((elapsed / 850) * 100));
      setHoldProgress(pct);
      if (pct >= 100) {
        clearHold();
        onUnlock();
      }
    }, 24);
  };

  const updateSlideFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const usable = Math.max(40, rect.width - 56);
    const dx = Math.max(0, Math.min(usable, clientX - rect.left - 28));
    const pct = Math.round((dx / usable) * 100);
    setSlidePct(pct);
    setSlidePx(dx);
    if (pct >= 88) {
      slidingRef.current = false;
      setSlidePct(0);
      setSlidePx(0);
      onUnlock();
    }
  };

  const statusLine =
    lockStatus?.mode === 'fingerprint'
      ? 'Fingerprint & Face Unlock stay active · Pass this guard to open the app or unlock screen'
      : lockStatus?.mode === 'admin-legacy'
      ? 'Android 8 Device Admin lock · PIN/password required after screen off'
      : lockStatus?.supportsFingerprintLock
      ? 'Enable Verspor Screen Lock in Accessibility so locking keeps Fingerprint & Face Unlock working.'
      : 'Lock-screen touch guard active · Slide or hold below to pass through';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pocket Touch Guard active"
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-0 z-[95] flex flex-col items-center justify-between bg-black px-6 py-10 text-white select-none touch-none"
    >
      {/* Top Minimal Battery-Safe Clock & Guard Status */}
      <div className="flex flex-col items-center gap-2.5 pt-4">
        <div className="font-mono text-4xl font-semibold tracking-tight tabular-nums text-white/90">
          {clockText}
        </div>
        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300">
          <Lock className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
          <span>Pocket Touch Guard Active</span>
        </div>
        <div className="text-[11px] text-zinc-400 text-center max-w-[290px] leading-relaxed">
          {statusLine}
        </div>

        {/* One-tap Fingerprint-Safe Lock setup (Android 9+ APK only) */}
        {lockStatus?.supportsFingerprintLock && lockStatus.mode !== 'fingerprint' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openNativeFingerprintLockSettings();
            }}
            style={{ borderColor: accentColor, color: accentColor }}
            className="mt-1 inline-flex items-center gap-1.5 rounded-full border bg-white/[0.06] px-3.5 py-1.5 text-[11px] font-semibold active:scale-95 transition-transform"
          >
            <Fingerprint className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Enable Fingerprint-Safe Lock</span>
          </button>
        )}

        {lockStatus?.mode === 'fingerprint' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              lockScreenNowViaNative();
            }}
            className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-3.5 py-1.5 text-[11px] font-semibold text-emerald-300 active:scale-95 transition-transform"
          >
            <Fingerprint className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sleep Screen (Fingerprint Ready)</span>
          </button>
        )}
      </div>

      {/* Center Minimal Track Telemetry + Quick Transport */}
      <div className="w-full max-w-sm rounded-3xl border border-white/[0.1] bg-zinc-950/90 p-5 text-center space-y-4">
        <div className="space-y-1.5">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-2xl bg-white/[0.05]">
            <Music2 className="h-5 w-5" style={{ color: accentColor }} aria-hidden="true" />
          </div>
          <div className="truncate font-display text-base font-bold text-white">
            {track?.title ?? 'Verspor Hi-Fi'}
          </div>
          <div className="truncate text-xs text-zinc-400">
            {track?.artist ?? 'Lossless Audio'}
          </div>
          {track && (
            <div className="font-mono text-[11px] tabular-nums text-zinc-500">
              {isPlaying ? 'Playing' : 'Paused'} · {formatDuration(currentTimeSec)} /{' '}
              {formatDuration(track.durationSec)}
            </div>
          )}
        </div>

        {/* Transport Controls inside Pocket Guard */}
        <div className="flex items-center justify-center gap-5 pt-1">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPrev();
            }}
            aria-label="Previous track"
            className="flex h-12 w-12 items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.06] text-white hover:bg-white/[0.14] active:scale-95 transition-transform"
          >
            <SkipBack className="h-5 w-5 fill-current" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTogglePlay();
            }}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            style={{ backgroundColor: accentColor }}
            className="flex h-14 w-14 items-center justify-center rounded-full text-zinc-950 shadow-lg hover:brightness-110 active:scale-95 transition-transform"
          >
            {isPlaying ? (
              <Pause className="h-6 w-6 fill-current" aria-hidden="true" />
            ) : (
              <Play className="h-6 w-6 fill-current translate-x-0.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onNext();
            }}
            aria-label="Next track"
            className="flex h-12 w-12 items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.06] text-white hover:bg-white/[0.14] active:scale-95 transition-transform"
          >
            <SkipForward className="h-5 w-5 fill-current" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Mandatory Unlock Formality: Slide Track OR Hold Button 1s */}
      <div className="w-full max-w-sm space-y-4 pb-6">
        <div
          ref={trackRef}
          onPointerDown={(e) => {
            slidingRef.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            updateSlideFromClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (slidingRef.current) {
              updateSlideFromClientX(e.clientX);
            }
          }}
          onPointerUp={() => {
            slidingRef.current = false;
            setSlidePct(0);
            setSlidePx(0);
          }}
          onPointerCancel={() => {
            slidingRef.current = false;
            setSlidePct(0);
            setSlidePx(0);
          }}
          className="relative flex h-14 items-center rounded-full border border-white/[0.14] bg-zinc-900/90 px-1.5 overflow-hidden"
        >
          <div
            className="absolute inset-y-0 left-0 opacity-20 transition-none"
            style={{ width: `${slidePct}%`, backgroundColor: accentColor }}
          />
          <div
            className="relative z-10 flex h-11 w-11 items-center justify-center rounded-full text-zinc-950 shadow-lg"
            style={{
              backgroundColor: accentColor,
              transform: `translateX(${slidePx}px)`,
            }}
          >
            <Unlock className="h-5 w-5" aria-hidden="true" />
          </div>
          <span className="pointer-events-none flex-1 text-center text-xs font-semibold tracking-wide text-zinc-300">
            Slide right to pass guard &amp; unlock
          </span>
        </div>

        <button
          type="button"
          onPointerDown={startHold}
          onPointerUp={clearHold}
          onPointerLeave={clearHold}
          onPointerCancel={clearHold}
          className="relative flex min-h-[48px] w-full items-center justify-center overflow-hidden rounded-2xl border border-white/[0.12] bg-white/[0.04] text-xs font-semibold text-zinc-300"
        >
          <span
            className="absolute inset-y-0 left-0 transition-none opacity-30"
            style={{ width: `${holdProgress}%`, backgroundColor: accentColor }}
          />
          <span className="relative z-10">
            {holdProgress > 5 ? `Unlocking... ${holdProgress}%` : 'Or press & hold here (1s) to unlock'}
          </span>
        </button>
      </div>
    </div>
  );
}
