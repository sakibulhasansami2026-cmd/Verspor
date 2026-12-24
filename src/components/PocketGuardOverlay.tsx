import { useEffect, useRef, useState } from 'react';
import {
  Fingerprint,
  Lock,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Unlock,
  Zap,
} from 'lucide-react';
import {
  getNativeDeviceBatteryStatus,
  getNativePocketGuardLockStatus,
  lockScreenNowViaNative,
  openNativeFingerprintLockSettings,
  type DeviceBatteryStatus,
  type PocketGuardLockStatus,
} from '../core/androidBridge';
import { formatDuration } from '../core/libraryEngine';
import { DEFAULT_LOCK_SCREEN_CONFIG, sanitizeLockScreenConfig } from '../core/persistence';
import type { LockScreenConfig, Track } from '../core/types';

interface PocketGuardOverlayProps {
  open: boolean;
  track: Track | null;
  isPlaying: boolean;
  currentTimeSec: number;
  activeLyricLine?: string;
  lockScreenConfig?: LockScreenConfig;
  onUpdateLockScreenConfig?: (next: LockScreenConfig) => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onUnlock: () => void;
}

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
}

interface NavigatorWithBattery extends Navigator {
  getBattery?: () => Promise<BatteryManagerLike>;
}

const EDIT_TOGGLES: Array<{ key: keyof Omit<LockScreenConfig, 'unlockMode'>; label: string }> = [
  { key: 'showClock', label: 'Clock' },
  { key: 'use24HourClock', label: '24-hour time' },
  { key: 'showDate', label: 'Date' },
  { key: 'showBattery', label: 'Battery charge' },
  { key: 'showTrackInfo', label: 'Song title & artist' },
  { key: 'showProgress', label: 'Progress bar' },
  { key: 'showControls', label: 'Playback controls' },
  { key: 'showLyrics', label: 'Active lyric line' },
];

const UNLOCK_MODES: Array<{ value: LockScreenConfig['unlockMode']; label: string }> = [
  { value: 'slide', label: 'Slide' },
  { value: 'hold', label: 'Hold' },
  { value: 'both', label: 'Both' },
];

export function PocketGuardOverlay({
  open,
  track,
  isPlaying,
  currentTimeSec,
  activeLyricLine,
  lockScreenConfig,
  onUpdateLockScreenConfig,
  onTogglePlay,
  onPrev,
  onNext,
  onUnlock,
}: PocketGuardOverlayProps) {
  const [holdProgress, setHoldProgress] = useState(0);
  const [slidePct, setSlidePct] = useState(0);
  const [slidePx, setSlidePx] = useState(0);
  const [lockStatus, setLockStatus] = useState<PocketGuardLockStatus | null>(null);
  const [battery, setBattery] = useState<DeviceBatteryStatus | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());

  const holdTimerRef = useRef<number | null>(null);
  const holdStartRef = useRef<number>(0);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const slidingRef = useRef(false);

  const config = sanitizeLockScreenConfig(lockScreenConfig);

  useEffect(() => {
    if (!open) {
      setHoldProgress(0);
      setSlidePct(0);
      setSlidePx(0);
      setEditOpen(false);
      if (holdTimerRef.current) {
        window.clearInterval(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      return;
    }

    const updateClock = () => setNow(new Date());
    const refreshStatus = () => setLockStatus(getNativePocketGuardLockStatus());
    const readNativeBattery = (): boolean => {
      const nativeBat = getNativeDeviceBatteryStatus();
      if (nativeBat) {
        setBattery(nativeBat);
        return true;
      }
      return false;
    };

    updateClock();
    refreshStatus();
    const hasNativeBat = readNativeBattery();

    const clockTimer = window.setInterval(updateClock, 15000);
    const batteryTimer = window.setInterval(() => {
      readNativeBattery();
    }, 10000);

    let batteryObj: BatteryManagerLike | null = null;
    let disposed = false;
    const syncWebBattery = () => {
      if (!batteryObj || disposed) return;
      if (getNativeDeviceBatteryStatus()) return;
      const pct = Math.max(0, Math.min(100, Math.round(batteryObj.level * 100)));
      setBattery({ percent: pct, charging: Boolean(batteryObj.charging) });
    };

    const nav = navigator as NavigatorWithBattery;
    if (!hasNativeBat && typeof nav.getBattery === 'function') {
      nav
        .getBattery()
        .then((mgr) => {
          if (disposed) return;
          batteryObj = mgr;
          syncWebBattery();
          mgr.addEventListener('levelchange', syncWebBattery);
          mgr.addEventListener('chargingchange', syncWebBattery);
        })
        .catch(() => {
          // Browser battery API unavailable
        });
    }

    const onFocus = () => {
      refreshStatus();
      readNativeBattery();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);

    return () => {
      disposed = true;
      window.clearInterval(clockTimer);
      window.clearInterval(batteryTimer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      if (batteryObj) {
        batteryObj.removeEventListener('levelchange', syncWebBattery);
        batteryObj.removeEventListener('chargingchange', syncWebBattery);
      }
    };
  }, [open]);

  if (!open) return null;

  const clockText = now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: !config.use24HourClock,
  });

  const dateText = now.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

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

  const progressPct =
    track && track.durationSec > 0
      ? Math.max(0, Math.min(100, (currentTimeSec / track.durationSec) * 100))
      : 0;

  const toggleConfigKey = (key: keyof Omit<LockScreenConfig, 'unlockMode'>) => {
    if (!onUpdateLockScreenConfig) return;
    onUpdateLockScreenConfig({
      ...config,
      [key]: !config[key],
    });
  };

  const setUnlockMode = (mode: LockScreenConfig['unlockMode']) => {
    if (!onUpdateLockScreenConfig) return;
    onUpdateLockScreenConfig({
      ...config,
      unlockMode: mode,
    });
  };

  const showSlide = config.unlockMode === 'slide' || config.unlockMode === 'both';
  const showHold = config.unlockMode === 'hold' || config.unlockMode === 'both';

  return (
    <>
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Lock screen"
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-0 z-[95] flex flex-col items-center justify-between bg-black px-7 py-8 text-white select-none"
    >
      {/* Top minimal row: lock indicator + edit button */}
      <div className="flex w-full max-w-sm items-center justify-between pt-2">
        <div className="flex items-center gap-1.5 text-white/50">
          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="text-[11px] font-medium tracking-wider uppercase">Locked</span>
        </div>

        {onUpdateLockScreenConfig && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setEditOpen((prev) => !prev);
            }}
            aria-label="Edit lock screen"
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/20 bg-black px-3 text-[11px] font-medium text-white/80 hover:border-white/40 hover:text-white active:scale-95 transition-transform"
          >
            <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
            <span>Edit</span>
          </button>
        )}
      </div>

      {/* Upper center: ultra-simple B&W clock, date, and battery bar */}
      <div className="flex w-full max-w-sm flex-col items-center gap-3">
        {config.showClock && (
          <div className="font-sans text-[68px] font-extralight leading-none tracking-tight tabular-nums text-white">
            {clockText}
          </div>
        )}

        {config.showDate && (
          <div className="text-[13px] font-normal tracking-wide text-white/60">
            {dateText}
          </div>
        )}

        {config.showBattery && battery !== null && (
          <div
            className="mt-1 inline-flex items-center gap-2.5"
            aria-label={`Battery ${battery.percent}%${battery.charging ? ', charging' : ''}`}
          >
            <div className="h-[6px] w-20 overflow-hidden rounded-full bg-white/15">
              <div
                className={`h-full rounded-full transition-[width] duration-300 ${
                  battery.charging ? 'bg-emerald-500' : 'bg-white'
                }`}
                style={{ width: `${battery.percent}%` }}
              />
            </div>
            <div className="inline-flex items-center gap-1 text-[12px] font-medium tabular-nums text-white/80">
              {battery.charging && <Zap className="h-3 w-3 fill-white text-white" aria-hidden="true" />}
              <span>{battery.percent}%</span>
            </div>
          </div>
        )}
      </div>

      {/* Middle: ultra-clean borderless track info, progress, lyrics, controls */}
      <div className="flex w-full max-w-sm flex-col items-center gap-5 text-center">
        {config.showTrackInfo && (
          <div className="w-full space-y-1">
            <div className="truncate text-[18px] font-medium tracking-tight text-white">
              {track?.title ?? 'No track'}
            </div>
            <div className="truncate text-[13px] font-normal text-white/55">
              {track?.artist ?? 'Ready to play'}
            </div>
          </div>
        )}

        {config.showLyrics && activeLyricLine && (
          <div className="max-w-[300px] line-clamp-2 text-[13px] font-light leading-relaxed text-white/65">
            {activeLyricLine}
          </div>
        )}

        {config.showProgress && track && (
          <div className="w-full max-w-[260px] space-y-1.5">
            <div className="h-[2px] w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-white transition-[width] duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between font-mono text-[10px] tabular-nums text-white/45">
              <span>{formatDuration(currentTimeSec)}</span>
              <span>{formatDuration(track.durationSec)}</span>
            </div>
          </div>
        )}

        {config.showControls && (
          <div className="flex items-center justify-center gap-7 pt-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onPrev();
              }}
              aria-label="Previous track"
              className="flex h-11 w-11 items-center justify-center rounded-full text-white/75 hover:text-white active:scale-95 transition-transform"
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
              className="flex h-14 w-14 items-center justify-center rounded-full bg-white text-black active:scale-95 transition-transform"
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
              className="flex h-11 w-11 items-center justify-center rounded-full text-white/75 hover:text-white active:scale-95 transition-transform"
            >
              <SkipForward className="h-5 w-5 fill-current" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Native Android fingerprint sleep/setup (strictly monochrome) */}
        {lockStatus?.supportsFingerprintLock && lockStatus.mode !== 'fingerprint' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openNativeFingerprintLockSettings();
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/20 px-3.5 py-1.5 text-[11px] font-medium text-white/75 hover:border-white/40 hover:text-white active:scale-95 transition-transform"
          >
            <Fingerprint className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Enable Fingerprint Lock</span>
          </button>
        )}

        {lockStatus?.mode === 'fingerprint' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              lockScreenNowViaNative();
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/25 px-3.5 py-1.5 text-[11px] font-medium text-white/85 hover:border-white/50 active:scale-95 transition-transform"
          >
            <Fingerprint className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sleep Screen</span>
          </button>
        )}
      </div>

      {/* Bottom unlock controls (pure black & white) */}
      <div className="w-full max-w-sm space-y-3 pb-3 touch-none">
        {showSlide && (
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
            className="relative flex h-13 items-center rounded-full border border-white/20 bg-black px-1.5 overflow-hidden"
          >
            <div
              className="absolute inset-y-0 left-0 bg-white/15 transition-none"
              style={{ width: `${slidePct}%` }}
            />
            <div
              className="relative z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white text-black"
              style={{ transform: `translateX(${slidePx}px)` }}
            >
              <Unlock className="h-4 w-4" aria-hidden="true" />
            </div>
            <span className="pointer-events-none flex-1 pr-6 text-center text-[12px] font-medium tracking-wide text-white/60">
              Slide to unlock
            </span>
          </div>
        )}

        {showHold && (
          <button
            type="button"
            onPointerDown={startHold}
            onPointerUp={clearHold}
            onPointerLeave={clearHold}
            onPointerCancel={clearHold}
            className="relative flex h-12 w-full items-center justify-center overflow-hidden rounded-full border border-white/20 bg-black text-[12px] font-medium text-white/75"
          >
            <span
              className="absolute inset-y-0 left-0 bg-white/20 transition-none"
              style={{ width: `${holdProgress}%` }}
            />
            <span className="relative z-10">
              {holdProgress > 5 ? `Unlocking ${holdProgress}%` : 'Press & hold to unlock'}
            </span>
          </button>
        )}
      </div>
    </div>

      {/* Monochrome Edit Bottom Sheet (rendered outside main flex flow for clean mobile scrolling) */}
      {editOpen && onUpdateLockScreenConfig && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit lock screen layout"
          onClick={() => setEditOpen(false)}
          style={{ backgroundColor: 'rgba(0, 0, 0, 0.75)' }}
          className="fixed inset-0 z-[97] flex items-end justify-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-t-3xl border border-b-0 border-white/20 bg-black px-6 pt-3.5 pb-7 text-white"
          >
            <div className="mx-auto mb-3.5 h-1 w-10 rounded-full bg-white/25" />

            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[16px] font-semibold text-white">Edit Lock Screen</h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onUpdateLockScreenConfig({ ...DEFAULT_LOCK_SCREEN_CONFIG })}
                  className="rounded-full border border-white/20 px-3 py-1.5 text-[12px] font-medium text-white/75 hover:border-white/40 hover:text-white"
                >
                  Reset
                </button>
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  className="rounded-full bg-white px-4 py-1.5 text-[12px] font-semibold text-black active:scale-95 transition-transform"
                >
                  Done
                </button>
              </div>
            </div>

            <div className="max-h-[62dvh] space-y-0.5 overflow-y-auto pr-0.5">
              {EDIT_TOGGLES.map((item) => {
                const enabled = Boolean(config[item.key]);
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    onClick={() => toggleConfigKey(item.key)}
                    className="flex w-full items-center justify-between rounded-xl px-2 py-2 text-left hover:bg-white/[0.06]"
                  >
                    <span className="text-[14px] font-normal text-white">{item.label}</span>
                    <span
                      className={`relative inline-flex h-[26px] w-[46px] shrink-0 items-center rounded-full border transition-colors ${
                        enabled ? 'border-white bg-white' : 'border-white/30 bg-black'
                      }`}
                    >
                      <span
                        className={`inline-block h-[18px] w-[18px] rounded-full transition-transform ${
                          enabled
                            ? 'translate-x-[23px] bg-black'
                            : 'translate-x-[3px] bg-white/75'
                        }`}
                      />
                    </span>
                  </button>
                );
              })}

              <div className="pt-3">
                <div className="mb-2 px-2 text-[12px] font-medium text-white/55">
                  Unlock style
                </div>
                <div className="grid grid-cols-3 gap-2 px-1">
                  {UNLOCK_MODES.map((opt) => {
                    const active = config.unlockMode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setUnlockMode(opt.value)}
                        className={`rounded-full border py-2 text-[12px] font-medium transition-colors ${
                          active
                            ? 'border-white bg-white text-black'
                            : 'border-white/20 bg-black text-white/75 hover:border-white/40'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
