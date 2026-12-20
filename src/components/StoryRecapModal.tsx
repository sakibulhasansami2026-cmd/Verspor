import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, ChevronLeft, ChevronRight, Pause, Play, Share2, X } from 'lucide-react';
import { computeYearRecapStory } from '../core/libraryEngine';
import type { PlayHistoryEntry, Track } from '../core/types';
import { AlbumCover } from './AlbumCover';
import { MusicRecapModal } from './MusicRecapModal';

interface StoryRecapModalProps {
  open: boolean;
  tracks: Track[];
  playHistoryEntries?: PlayHistoryEntry[];
  accentColor: string;
  onClose: () => void;
  onOpenFullStats?: () => void;
}

const SLIDE_DURATION_MS = 5500;
const TOTAL_SLIDES = 13;

interface SlidePalette {
  bg: string;
  text: string;
  muted: string;
  highlight: string;
  pillBg: string;
  pillText: string;
  shapeColor: string;
  shapeOpacity: number;
  barActive: string;
  barMuted: string;
  isLight: boolean;
}

const SLIDE_PALETTES: SlidePalette[] = [
  // 0: Intro
  {
    bg: '#4B396E',
    text: '#FFFFFF',
    muted: '#DDD3F6',
    highlight: '#FFFFFF',
    pillBg: 'rgba(255,255,255,0.14)',
    pillText: '#FFFFFF',
    shapeColor: '#FFFFFF',
    shapeOpacity: 0.1,
    barActive: '#FFFFFF',
    barMuted: 'rgba(255,255,255,0.28)',
    isLight: false,
  },
  // 1: Minutes listened
  {
    bg: '#573347',
    text: '#FFE7EE',
    muted: '#E8BCCD',
    highlight: '#FFC6DA',
    pillBg: 'rgba(255,255,255,0.14)',
    pillText: '#FFE7EE',
    shapeColor: '#FFFFFF',
    shapeOpacity: 0.09,
    barActive: '#FFFFFF',
    barMuted: 'rgba(255,255,255,0.28)',
    isLight: false,
  },
  // 2: Year in numbers
  {
    bg: '#474252',
    text: '#FFFFFF',
    muted: '#D1CADF',
    highlight: '#EAE1FF',
    pillBg: 'rgba(255,255,255,0.13)',
    pillText: '#FFFFFF',
    shapeColor: '#FFFFFF',
    shapeOpacity: 0.09,
    barActive: '#FFFFFF',
    barMuted: 'rgba(255,255,255,0.28)',
    isLight: false,
  },
  // 3: Month by month (Light lavender)
  {
    bg: '#C9B8F5',
    text: '#2B194C',
    muted: '#4A3573',
    highlight: '#2B194C',
    pillBg: 'rgba(43,25,76,0.10)',
    pillText: '#2B194C',
    shapeColor: '#3B236A',
    shapeOpacity: 0.1,
    barActive: '#2B194C',
    barMuted: 'rgba(43,25,76,0.24)',
    isLight: true,
  },
  // 4: Where your year began (Light rose)
  {
    bg: '#E5A9BC',
    text: '#3B1625',
    muted: '#5D2B40',
    highlight: '#3B1625',
    pillBg: 'rgba(59,22,37,0.10)',
    pillText: '#3B1625',
    shapeColor: '#5B2237',
    shapeOpacity: 0.11,
    barActive: '#3B1625',
    barMuted: 'rgba(59,22,37,0.22)',
    isLight: true,
  },
  // 5: Your top artist (Light rose + scalloped frame)
  {
    bg: '#E5A9BC',
    text: '#3B1625',
    muted: '#5D2B40',
    highlight: '#3B1625',
    pillBg: 'rgba(59,22,37,0.10)',
    pillText: '#3B1625',
    shapeColor: '#5B2237',
    shapeOpacity: 0.11,
    barActive: '#3B1625',
    barMuted: 'rgba(59,22,37,0.22)',
    isLight: true,
  },
  // 6: Artists on rotation
  {
    bg: '#424049',
    text: '#FFFFFF',
    muted: '#C8C3D4',
    highlight: '#FFFFFF',
    pillBg: 'rgba(255,255,255,0.12)',
    pillText: '#FFFFFF',
    shapeColor: '#FFFFFF',
    shapeOpacity: 0.08,
    barActive: '#FFFFFF',
    barMuted: 'rgba(255,255,255,0.28)',
    isLight: false,
  },
  // 7: Artist of the month
  {
    bg: '#4B396E',
    text: '#FFFFFF',
    muted: '#D5C9F2',
    highlight: '#FFFFFF',
    pillBg: 'rgba(255,255,255,0.14)',
    pillText: '#FFFFFF',
    shapeColor: '#FFFFFF',
    shapeOpacity: 0.1,
    barActive: '#FFFFFF',
    barMuted: 'rgba(255,255,255,0.28)',
    isLight: false,
  },
  // 8: Your top song
  {
    bg: '#573347',
    text: '#FFE7EE',
    muted: '#E8BCCD',
    highlight: '#FFFFFF',
    pillBg: 'rgba(255,255,255,0.14)',
    pillText: '#FFE7EE',
    shapeColor: '#FFFFFF',
    shapeOpacity: 0.09,
    barActive: '#FFFFFF',
    barMuted: 'rgba(255,255,255,0.28)',
    isLight: false,
  },
  // 9: Songs on repeat
  {
    bg: '#474252',
    text: '#FFFFFF',
    muted: '#CFC8DD',
    highlight: '#FFFFFF',
    pillBg: 'rgba(255,255,255,0.13)',
    pillText: '#FFFFFF',
    shapeColor: '#FFFFFF',
    shapeOpacity: 0.09,
    barActive: '#FFFFFF',
    barMuted: 'rgba(255,255,255,0.28)',
    isLight: false,
  },
  // 10: Top album (Light lavender)
  {
    bg: '#C9B8F5',
    text: '#2B194C',
    muted: '#4A3573',
    highlight: '#2B194C',
    pillBg: 'rgba(43,25,76,0.10)',
    pillText: '#2B194C',
    shapeColor: '#3B236A',
    shapeOpacity: 0.1,
    barActive: '#2B194C',
    barMuted: 'rgba(43,25,76,0.24)',
    isLight: true,
  },
  // 11: Listening rhythm
  {
    bg: '#424049',
    text: '#FFFFFF',
    muted: '#C8C3D4',
    highlight: '#FFFFFF',
    pillBg: 'rgba(255,255,255,0.12)',
    pillText: '#FFFFFF',
    shapeColor: '#FFFFFF',
    shapeOpacity: 0.08,
    barActive: '#FFFFFF',
    barMuted: 'rgba(255,255,255,0.28)',
    isLight: false,
  },
  // 12: Summary + Share
  {
    bg: '#4B396E',
    text: '#FFFFFF',
    muted: '#D5C9F2',
    highlight: '#FFFFFF',
    pillBg: '#DFD2FC',
    pillText: '#2B194C',
    shapeColor: '#FFFFFF',
    shapeOpacity: 0.1,
    barActive: '#FFFFFF',
    barMuted: 'rgba(255,255,255,0.28)',
    isLight: false,
  },
];

function buildFourierFlowerPath(
  cx: number,
  cy: number,
  baseR: number,
  amp: number,
  lobes: number,
  steps = 120
): string {
  const pts: string[] = [];
  for (let i = 0; i < steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const r = baseR + amp * Math.cos(lobes * theta);
    const x = cx + r * Math.cos(theta);
    const y = cy + r * Math.sin(theta);
    pts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`);
  }
  pts.push('Z');
  return pts.join(' ');
}

// Smooth organic Material 3 Expressive SVG paths
const STARBURST_10_PATH = buildFourierFlowerPath(100, 100, 78, 17, 10);
const MINI_BURST_12_PATH = buildFourierFlowerPath(100, 100, 75, 19, 12);
const SOFT_WAVE_8_PATH = buildFourierFlowerPath(100, 100, 82, 11, 8);
const SCALLOP_FLOWER_10_PATH = buildFourierFlowerPath(100, 100, 87, 8.5, 10);
const SCALLOP_UNIT_CLIP_PATH = buildFourierFlowerPath(0.5, 0.5, 0.44, 0.044, 10);

export function StoryRecapModal({
  open,
  tracks,
  playHistoryEntries = [],
  accentColor,
  onClose,
  onOpenFullStats,
}: StoryRecapModalProps) {
  const [slideIndex, setSlideIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [holdPaused, setHoldPaused] = useState(false);
  const [sharePosterOpen, setSharePosterOpen] = useState(false);
  const [navDirection, setNavDirection] = useState<1 | -1>(1);
  const [entered, setEntered] = useState(false);

  const pointerDownTsRef = useRef(0);
  const touchStartXRef = useRef<number | null>(null);

  const story = useMemo(
    () => computeYearRecapStory(tracks, playHistoryEntries, 2026),
    [tracks, playHistoryEntries]
  );

  // Reset when opened
  useEffect(() => {
    if (!open) {
      setEntered(false);
      return;
    }
    setSlideIndex(0);
    setProgress(0);
    setPaused(false);
    setHoldPaused(false);
    setSharePosterOpen(false);
    const id = window.requestAnimationFrame(() => setEntered(true));
    return () => window.cancelAnimationFrame(id);
  }, [open]);

  const goNext = useCallback(() => {
    setNavDirection(1);
    setSlideIndex((prev) => {
      if (prev >= TOTAL_SLIDES - 1) return prev;
      return prev + 1;
    });
    setProgress(0);
  }, []);

  const goPrev = useCallback(() => {
    setNavDirection(-1);
    setSlideIndex((prev) => {
      if (prev <= 0) return 0;
      return prev - 1;
    });
    setProgress(0);
  }, []);

  const jumpToSlide = useCallback((idx: number) => {
    setSlideIndex((prev) => {
      setNavDirection(idx >= prev ? 1 : -1);
      return Math.max(0, Math.min(TOTAL_SLIDES - 1, idx));
    });
    setProgress(0);
  }, []);

  // Auto-advance timer like Facebook / Instagram Stories
  useEffect(() => {
    if (!open || paused || holdPaused || sharePosterOpen) return;

    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(100, now - lastTime);
      lastTime = now;
      setProgress((prev) => {
        const next = prev + dt / SLIDE_DURATION_MS;
        if (next >= 1) {
          if (slideIndex < TOTAL_SLIDES - 1) {
            setNavDirection(1);
            setSlideIndex((s) => Math.min(TOTAL_SLIDES - 1, s + 1));
            return 0;
          }
          return 1;
        }
        return next;
      });
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [open, paused, holdPaused, sharePosterOpen, slideIndex]);

  // Keyboard navigation
  useEffect(() => {
    if (!open || sharePosterOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight') {
        goNext();
      } else if (e.key === 'ArrowLeft') {
        goPrev();
      } else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, sharePosterOpen, onClose, goNext, goPrev]);

  if (!open) return null;

  const palette = SLIDE_PALETTES[slideIndex] ?? SLIDE_PALETTES[0];
  const maxMonthMinutes = Math.max(1, ...story.monthlyMinutes.map((m) => m.minutes));

  const handleStageTap = (clientX: number, rect: DOMRect) => {
    const heldMs = performance.now() - pointerDownTsRef.current;
    if (heldMs > 220) return; // Long-press release should resume without skipping
    const ratio = (clientX - rect.left) / Math.max(1, rect.width);
    if (ratio < 0.33) {
      goPrev();
    } else {
      goNext();
    }
  };

  // Large page-change gear whip (non-multiple of tooth pitch) + continuous interlocking gear spins
  const baseOffset = entered ? 0 : -110;
  const topStarRotation = baseOffset + slideIndex * 156;
  const miniBurstRotation = baseOffset - slideIndex * 195;
  const bottomWaveRotation = baseOffset + slideIndex * 135;
  const bottomFlowerRotation = baseOffset - slideIndex * 162;
  const gearPlayState = paused || holdPaused ? 'paused' : 'running';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Your 2026 in Music Story Recap"
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/92 sm:p-4 md:p-6 backdrop-blur-xl select-none"
    >
      {/* Hidden SVG clipPath definition for the scalloped artist spotlight */}
      <svg width="0" height="0" className="absolute pointer-events-none" aria-hidden="true">
        <defs>
          <clipPath id="vesper-story-scallop-clip" clipPathUnits="objectBoundingBox">
            <path d={SCALLOP_UNIT_CLIP_PATH} />
          </clipPath>
        </defs>
      </svg>

      {/* Desktop prev button outside story frame */}
      <button
        type="button"
        onClick={goPrev}
        disabled={slideIndex === 0}
        aria-label="Previous story slide"
        className="hidden md:flex mr-4 h-12 w-12 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-25 transition-colors"
      >
        <ChevronLeft className="h-6 w-6" aria-hidden="true" />
      </button>

      {/* Story Card Stage */}
      <div
        onPointerDown={() => {
          pointerDownTsRef.current = performance.now();
          setHoldPaused(true);
        }}
        onPointerUp={() => setHoldPaused(false)}
        onPointerCancel={() => setHoldPaused(false)}
        onTouchStart={(e) => {
          touchStartXRef.current = e.changedTouches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          const startX = touchStartXRef.current;
          touchStartXRef.current = null;
          if (startX === null) return;
          const endX = e.changedTouches[0]?.clientX ?? startX;
          const dx = endX - startX;
          if (Math.abs(dx) > 48) {
            if (dx < 0) goNext();
            else goPrev();
          }
        }}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          handleStageTap(e.clientX, rect);
        }}
        style={{
          backgroundColor: palette.bg,
          color: palette.text,
        }}
        className="relative flex h-full w-full sm:max-w-[440px] sm:h-[92vh] sm:max-h-[880px] sm:rounded-[34px] sm:shadow-2xl flex-col overflow-hidden transition-colors duration-500 ease-out"
      >
        {/* Interlocking Rotating Gear Vector Shapes (continuous gear motion + page-turn spin) */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          {/* Top-right big primary gear (CW) */}
          <div
            className="absolute -top-24 -right-20 h-[360px] w-[360px] transition-transform duration-[820ms] ease-[cubic-bezier(0.18,0.92,0.28,1)] will-change-transform"
            style={{
              transform: `rotate(${topStarRotation}deg) scale(${slideIndex % 2 === 0 ? 1.04 : 0.96})`,
            }}
          >
            <svg
              viewBox="0 0 200 200"
              className="vesper-gear-cw-slow h-full w-full"
              style={{
                color: palette.shapeColor,
                opacity: palette.shapeOpacity,
                animationPlayState: gearPlayState,
              }}
            >
              <path d={STARBURST_10_PATH} fill="currentColor" />
            </svg>
          </div>

          {/* Upper-left interlocking small gear (CCW) */}
          <div
            className="absolute top-32 left-4 h-24 w-24 transition-transform duration-[820ms] ease-[cubic-bezier(0.18,0.92,0.28,1)] will-change-transform"
            style={{
              transform: `rotate(${miniBurstRotation}deg)`,
            }}
          >
            <svg
              viewBox="0 0 200 200"
              className="vesper-gear-ccw-fast h-full w-full"
              style={{
                color: palette.shapeColor,
                opacity: palette.shapeOpacity * 1.45,
                animationPlayState: gearPlayState,
              }}
            >
              <path d={MINI_BURST_12_PATH} fill="currentColor" />
            </svg>
          </div>

          {/* Bottom-left large gear wheel (CCW) */}
          <div
            className="absolute -bottom-24 -left-20 h-72 w-72 transition-transform duration-[820ms] ease-[cubic-bezier(0.18,0.92,0.28,1)] will-change-transform"
            style={{
              transform: `rotate(${bottomWaveRotation}deg)`,
            }}
          >
            <svg
              viewBox="0 0 200 200"
              className="vesper-gear-ccw-slow h-full w-full"
              style={{
                color: palette.shapeColor,
                opacity: palette.shapeOpacity * 0.95,
                animationPlayState: gearPlayState,
              }}
            >
              <path d={SOFT_WAVE_8_PATH} fill="currentColor" />
            </svg>
          </div>

          {/* Bottom-right scalloped gear medallion (CW) */}
          <div
            className="absolute bottom-14 right-6 h-28 w-28 transition-transform duration-[820ms] ease-[cubic-bezier(0.18,0.92,0.28,1)] will-change-transform"
            style={{
              transform: `rotate(${bottomFlowerRotation}deg)`,
            }}
          >
            <svg
              viewBox="0 0 200 200"
              className="vesper-gear-cw-med h-full w-full"
              style={{
                color: palette.shapeColor,
                opacity: palette.shapeOpacity * 1.5,
                animationPlayState: gearPlayState,
              }}
            >
              <path d={SCALLOP_FLOWER_10_PATH} fill="currentColor" />
            </svg>
          </div>
        </div>

        {/* Top Story Segmented Progress Bars & Controls */}
        <header
          className="relative z-20 px-4 pt-4 sm:pt-5 vesper-safe-top space-y-3"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Story progress">
            {Array.from({ length: TOTAL_SLIDES }).map((_, idx) => {
              const fillPct =
                idx < slideIndex ? 100 : idx === slideIndex ? Math.min(100, progress * 100) : 0;
              return (
                <button
                  key={idx}
                  type="button"
                  role="tab"
                  aria-selected={idx === slideIndex}
                  aria-label={`Jump to slide ${idx + 1}`}
                  onClick={() => jumpToSlide(idx)}
                  className="group py-2 -my-2 flex-1"
                >
                  <div
                    className="h-[3.5px] w-full overflow-hidden rounded-full"
                    style={{ backgroundColor: palette.barMuted }}
                  >
                    <div
                      className="h-full rounded-full origin-left transition-[width] duration-75"
                      style={{
                        width: `${fillPct}%`,
                        backgroundColor: palette.barActive,
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? 'Resume story auto-advance' : 'Pause story auto-advance'}
                className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-black/10"
                style={{ color: palette.text }}
              >
                {paused ? (
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                ) : (
                  <Pause className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
              {onOpenFullStats && (
                <button
                  type="button"
                  onClick={onOpenFullStats}
                  aria-label="Open full listening stats"
                  title="Full Stats"
                  className="flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors hover:bg-black/10"
                  style={{ color: palette.muted }}
                >
                  <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Stats</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close 2026 Music Rewind"
              className="flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-black/10"
              style={{ color: palette.text }}
            >
              <X className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Active Story Slide Body */}
        <main className="relative z-10 flex flex-1 flex-col justify-center px-7 pb-10">
          <div
            key={slideIndex}
            data-direction={navDirection}
            className="vesper-story-content-enter w-full"
          >
            {/* SLIDE 0: Intro */}
            {slideIndex === 0 && (
              <div className="space-y-4 text-center px-2">
                <p className="font-display text-sm sm:text-base font-medium italic tracking-wide" style={{ color: palette.muted }}>
                  Year-end Rewind
                </p>
                <h2 className="font-display text-4xl sm:text-5xl font-bold italic tracking-tight leading-tight">
                  Your {story.year} in Music
                </h2>
                <p className="mx-auto max-w-xs text-sm sm:text-base italic leading-relaxed" style={{ color: palette.muted }}>
                  Everything you played this year, from your first song to your biggest month.
                </p>
              </div>
            )}

            {/* SLIDE 1: Total Minutes */}
            {slideIndex === 1 && (
              <div className="space-y-3 text-center">
                <p className="font-display text-base sm:text-lg italic" style={{ color: palette.muted }}>
                  You listened for
                </p>
                <div
                  className="font-display text-7xl sm:text-8xl font-bold tabular-nums leading-none"
                  style={{ color: palette.highlight }}
                >
                  {story.totalMinutes.toLocaleString()}
                </div>
                <div className="font-display text-2xl sm:text-3xl font-bold italic">minutes</div>
                <p className="pt-2 text-sm italic tabular-nums" style={{ color: palette.muted }}>
                  {story.totalPlays} plays · {story.uniqueSongs} tracks · {story.activeDays} active days
                </p>
              </div>
            )}

            {/* SLIDE 2: Year in Numbers */}
            {slideIndex === 2 && (
              <div className="space-y-6">
                <h2 className="font-display text-2xl sm:text-3xl font-bold italic">
                  Your year in numbers
                </h2>
                <div className="grid grid-cols-2 gap-x-6 gap-y-6">
                  <div>
                    <div className="font-display text-4xl sm:text-5xl font-bold italic tabular-nums" style={{ color: palette.highlight }}>
                      {story.uniqueSongs}
                    </div>
                    <div className="mt-1 text-sm italic" style={{ color: palette.muted }}>Songs</div>
                  </div>
                  <div>
                    <div className="font-display text-4xl sm:text-5xl font-bold italic tabular-nums" style={{ color: palette.highlight }}>
                      {story.uniqueArtists}
                    </div>
                    <div className="mt-1 text-sm italic" style={{ color: palette.muted }}>Artists</div>
                  </div>
                  <div>
                    <div className="font-display text-4xl sm:text-5xl font-bold italic tabular-nums" style={{ color: palette.highlight }}>
                      {story.uniqueAlbums}
                    </div>
                    <div className="mt-1 text-sm italic" style={{ color: palette.muted }}>Albums</div>
                  </div>
                  <div>
                    <div className="font-display text-4xl sm:text-5xl font-bold italic tabular-nums" style={{ color: palette.highlight }}>
                      {story.activeDays}
                    </div>
                    <div className="mt-1 text-sm italic" style={{ color: palette.muted }}>Days with music</div>
                  </div>
                </div>
                <div
                  className="inline-flex items-center rounded-full px-4 py-2 text-xs sm:text-sm italic font-medium tabular-nums"
                  style={{ backgroundColor: palette.pillBg, color: palette.pillText }}
                >
                  Music on {story.daysPctOfYear}% of your days
                </div>
              </div>
            )}

            {/* SLIDE 3: Month by Month */}
            {slideIndex === 3 && (
              <div className="space-y-6">
                <h2 className="font-display text-2xl sm:text-3xl font-bold italic">
                  Month by month
                </h2>
                <div className="space-y-2 pt-2">
                  <div className="grid grid-cols-12 items-end gap-1.5 sm:gap-2 h-44 px-1">
                    {story.monthlyMinutes.map((m) => {
                      const isPeak = story.biggestMonth?.monthIndex === m.monthIndex && m.minutes > 0;
                      const heightPct =
                        m.minutes > 0
                          ? Math.max(18, Math.round((m.minutes / maxMonthMinutes) * 100))
                          : 4;
                      return (
                        <div key={m.monthIndex} className="flex h-full items-end justify-center">
                          <div
                            className="w-full rounded-lg transition-all duration-500"
                            style={{
                              height: `${heightPct}%`,
                              backgroundColor: isPeak
                                ? palette.barActive
                                : m.minutes > 0
                                ? palette.barMuted
                                : 'rgba(43,25,76,0.08)',
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-12 gap-1.5 sm:gap-2 px-1 text-center font-mono text-xs font-semibold italic">
                    {story.monthlyMinutes.map((m) => (
                      <span key={m.monthIndex}>{m.letter}</span>
                    ))}
                  </div>
                </div>
                <p className="text-sm sm:text-base italic" style={{ color: palette.muted }}>
                  {story.biggestMonth
                    ? `Your biggest month was ${story.biggestMonth.fullName} (${story.biggestMonth.minutes} min)`
                    : 'Start playing lossless tracks to map your monthly peaks'}
                </p>
              </div>
            )}

            {/* SLIDE 4: Where your year began */}
            {slideIndex === 4 && (
              <div className="flex flex-col items-center text-center space-y-5">
                <p className="font-display text-base sm:text-lg italic" style={{ color: palette.muted }}>
                  Where your year began
                </p>
                <div className="h-52 w-52 sm:h-56 sm:w-56 overflow-hidden rounded-3xl shadow-2xl">
                  <AlbumCover
                    artUrl={story.firstListeningDay?.topTrack?.artUrl ?? null}
                    title={story.firstListeningDay?.topTrack?.album ?? 'Verspor Hi-Fi'}
                    dominantColor={story.firstListeningDay?.topTrack?.dominantColor ?? '#e5a9bc'}
                    size="lg"
                    className="h-full w-full rounded-none"
                  />
                </div>
                <div className="space-y-1 max-w-xs">
                  <h3 className="font-display text-2xl sm:text-3xl font-bold italic leading-tight">
                    {story.firstListeningDay?.topTrack?.title ?? 'Your Library Awaits'}
                  </h3>
                  <p className="text-sm italic" style={{ color: palette.muted }}>
                    {story.firstListeningDay?.topTrack?.artist ?? 'Verspor Hi-Fi'}
                  </p>
                </div>
                <div
                  className="rounded-full px-4 py-2 text-xs sm:text-sm italic font-medium"
                  style={{ backgroundColor: palette.pillBg, color: palette.pillText }}
                >
                  {story.firstListeningDay
                    ? `Your most-played song on your first listening day, ${story.firstListeningDay.dateLabel}`
                    : 'Press play on any song to start tracking'}
                </div>
              </div>
            )}

            {/* SLIDE 5: Your Top Artist (Scalloped Frame + Rotating Halo) */}
            {slideIndex === 5 && (
              <div className="flex flex-col items-center text-center space-y-5">
                <p className="font-display text-base sm:text-lg italic" style={{ color: palette.muted }}>
                  Your top artist
                </p>
                <div className="vesper-story-scallop-enter relative h-56 w-56 sm:h-60 sm:w-60 flex items-center justify-center">
                  {/* Rotating scalloped halo ring behind portrait */}
                  <svg
                    viewBox="0 0 200 200"
                    className="vesper-story-slow-spin absolute -inset-3 h-[calc(100%+24px)] w-[calc(100%+24px)] opacity-25"
                    style={{ animationPlayState: gearPlayState }}
                    aria-hidden="true"
                  >
                    <path d={SCALLOP_FLOWER_10_PATH} fill="currentColor" />
                  </svg>
                  <div
                    className="relative h-52 w-52 sm:h-56 sm:w-56 overflow-hidden shadow-2xl"
                    style={{ clipPath: 'url(#vesper-story-scallop-clip)' }}
                  >
                    <AlbumCover
                      artUrl={story.topArtist?.artUrl ?? null}
                      title={story.topArtist?.name ?? 'Top Artist'}
                      dominantColor={story.topArtist?.dominantColor ?? '#8b5cf6'}
                      size="lg"
                      className="h-full w-full rounded-none"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <h3 className="font-display text-3xl sm:text-4xl font-bold italic">
                    {story.topArtist?.name ?? 'Your Favorite Artist'}
                  </h3>
                  <p className="text-sm sm:text-base italic tabular-nums" style={{ color: palette.muted }}>
                    {story.topArtist
                      ? `${story.topArtist.minutes} min · ${story.topArtist.sharePct}% of your listening time`
                      : 'Listen more to crown your #1 artist'}
                  </p>
                </div>
              </div>
            )}

            {/* SLIDE 6: Artists on rotation */}
            {slideIndex === 6 && (
              <div className="space-y-5">
                <h2 className="font-display text-2xl sm:text-3xl font-bold italic">
                  Artists on rotation
                </h2>
                <div className="space-y-3.5">
                  {story.topArtists.slice(0, 5).map((ar, idx) => (
                    <div key={ar.name} className="flex items-center gap-4">
                      <span
                        className="w-6 font-display text-xl font-bold italic tabular-nums"
                        style={{ color: palette.muted }}
                      >
                        {idx + 1}
                      </span>
                      <div
                        className="h-12 w-12 shrink-0 overflow-hidden shadow-md"
                        style={{ clipPath: 'url(#vesper-story-scallop-clip)' }}
                      >
                        <AlbumCover
                          artUrl={ar.artUrl}
                          title={ar.name}
                          dominantColor={ar.dominantColor}
                          size="sm"
                          className="h-full w-full rounded-none"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-display text-base sm:text-lg font-bold italic">
                          {ar.name}
                        </div>
                        <div className="text-xs italic tabular-nums" style={{ color: palette.muted }}>
                          {ar.minutes} min
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* SLIDE 7: Artist of the month */}
            {slideIndex === 7 && (
              <div className="space-y-5">
                <h2 className="font-display text-2xl sm:text-3xl font-bold italic">
                  Artist of the month
                </h2>
                {story.artistOfMonth.length === 0 ? (
                  <p className="text-sm italic" style={{ color: palette.muted }}>
                    Your monthly top artists appear here automatically as you listen throughout {story.year}.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-x-4 gap-y-4">
                    {story.artistOfMonth.slice(0, 8).map((item) => (
                      <div key={item.monthIndex} className="flex items-center gap-3 min-w-0">
                        <div className="h-11 w-11 shrink-0 overflow-hidden rounded-full shadow-md">
                          <AlbumCover
                            artUrl={item.artUrl}
                            title={item.artist}
                            dominantColor={item.dominantColor}
                            size="sm"
                            className="h-full w-full rounded-none"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs italic font-medium" style={{ color: palette.muted }}>
                            {item.shortLabel}
                          </div>
                          <div className="truncate font-display text-sm font-bold italic">
                            {item.artist}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* SLIDE 8: Your top song */}
            {slideIndex === 8 && (
              <div className="flex flex-col items-center text-center space-y-5">
                <p className="font-display text-base sm:text-lg italic" style={{ color: palette.muted }}>
                  Your top song
                </p>
                <div className="h-52 w-52 sm:h-56 sm:w-56 overflow-hidden rounded-3xl shadow-2xl">
                  <AlbumCover
                    artUrl={story.topSong?.track.artUrl ?? null}
                    title={story.topSong?.track.album ?? 'Top Song'}
                    dominantColor={story.topSong?.track.dominantColor ?? accentColor}
                    size="lg"
                    className="h-full w-full rounded-none"
                  />
                </div>
                <div className="space-y-1 max-w-xs">
                  <h3 className="font-display text-3xl font-bold italic leading-tight">
                    {story.topSong?.track.title ?? 'Play a song'}
                  </h3>
                  <p className="text-sm italic" style={{ color: palette.muted }}>
                    {story.topSong?.track.artist ?? 'Verspor Hi-Fi'}
                  </p>
                </div>
                <div
                  className="rounded-full px-5 py-2 text-xs sm:text-sm italic font-medium tabular-nums"
                  style={{ backgroundColor: palette.pillBg, color: palette.pillText }}
                >
                  {story.topSong
                    ? `${story.topSong.plays} ${story.topSong.plays === 1 ? 'play' : 'plays'} · ${story.topSong.minutes} min`
                    : '0 plays'}
                </div>
              </div>
            )}

            {/* SLIDE 9: Songs on repeat */}
            {slideIndex === 9 && (
              <div className="space-y-5">
                <h2 className="font-display text-2xl sm:text-3xl font-bold italic">
                  Songs on repeat
                </h2>
                <div className="space-y-3.5">
                  {story.topSongs.slice(0, 5).map((entry, idx) => (
                    <div key={entry.track.id} className="flex items-center gap-3.5">
                      <span
                        className="w-6 font-display text-xl font-bold italic tabular-nums"
                        style={{ color: palette.muted }}
                      >
                        {idx + 1}
                      </span>
                      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl shadow-md">
                        <AlbumCover
                          artUrl={entry.track.artUrl}
                          title={entry.track.album}
                          dominantColor={entry.track.dominantColor}
                          size="sm"
                          className="h-full w-full rounded-none"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-display text-base font-bold italic">
                          {entry.track.title}
                        </div>
                        <div className="truncate text-xs italic" style={{ color: palette.muted }}>
                          {entry.track.artist}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* SLIDE 10: Top Album */}
            {slideIndex === 10 && (
              <div className="flex flex-col items-center text-center space-y-5">
                <p className="font-display text-base sm:text-lg italic" style={{ color: palette.muted }}>
                  The album you kept coming back to
                </p>
                <div className="h-52 w-52 sm:h-56 sm:w-56 overflow-hidden rounded-3xl shadow-2xl">
                  <AlbumCover
                    artUrl={story.topAlbum?.artUrl ?? null}
                    title={story.topAlbum?.album ?? 'Top Album'}
                    dominantColor={story.topAlbum?.dominantColor ?? '#9b87f5'}
                    size="lg"
                    className="h-full w-full rounded-none"
                  />
                </div>
                <div className="space-y-1 max-w-xs">
                  <h3 className="font-display text-3xl font-bold italic leading-tight">
                    {story.topAlbum?.album ?? 'Device Collection'}
                  </h3>
                  <p className="text-sm italic tabular-nums" style={{ color: palette.muted }}>
                    {story.topAlbum
                      ? `${story.topAlbum.artist} · ${story.topAlbum.minutes} min`
                      : 'Verspor Hi-Fi'}
                  </p>
                </div>
              </div>
            )}

            {/* SLIDE 11: Your listening rhythm */}
            {slideIndex === 11 && (
              <div className="space-y-6">
                <h2 className="font-display text-2xl sm:text-3xl font-bold italic">
                  Your listening rhythm
                </h2>
                <div className="space-y-5">
                  <div>
                    <div className="text-xs italic" style={{ color: palette.muted }}>Biggest day</div>
                    <div className="mt-0.5 font-display text-2xl sm:text-3xl font-bold italic tabular-nums">
                      {story.biggestDay ? `${story.biggestDay.dateLabel} · ${story.biggestDay.minutes} min` : 'Waiting for your first session'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs italic" style={{ color: palette.muted }}>Favorite day</div>
                    <div className="mt-0.5 font-display text-2xl sm:text-3xl font-bold italic">
                      {story.favoriteWeekday ?? 'Every day'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs italic" style={{ color: palette.muted }}>Longest streak</div>
                    <div className="mt-0.5 font-display text-2xl sm:text-3xl font-bold italic tabular-nums">
                      {story.longestStreakDays} {story.longestStreakDays === 1 ? 'day' : 'days'}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* SLIDE 12: That was your 2026 + Share */}
            {slideIndex === 12 && (
              <div className="space-y-6">
                <div className="space-y-1.5">
                  <h2 className="font-display text-3xl sm:text-4xl font-bold italic">
                    That was your {story.year}
                  </h2>
                  <p className="text-sm italic" style={{ color: palette.muted }}>
                    Here&apos;s to another year of great music.
                  </p>
                </div>

                <div className="space-y-4">
                  <div>
                    <div className="text-xs italic" style={{ color: palette.muted }}>You listened for</div>
                    <div className="font-display text-2xl font-bold italic tabular-nums">
                      {story.totalMinutes.toLocaleString()} minutes
                    </div>
                  </div>
                  <div>
                    <div className="text-xs italic" style={{ color: palette.muted }}>Your top artist</div>
                    <div className="font-display text-2xl font-bold italic truncate">
                      {story.topArtist?.name ?? 'Local Audiophile Library'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs italic" style={{ color: palette.muted }}>Your top song</div>
                    <div className="font-display text-2xl font-bold italic truncate">
                      {story.topSong?.track.title ?? 'Lossless Collection'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs italic" style={{ color: palette.muted }}>Biggest month</div>
                    <div className="font-display text-2xl font-bold italic">
                      {story.biggestMonth?.fullName ?? 'All Year'}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </main>

        {/* Footer Share CTA on Final Slide (or subtle slide indicator) */}
        <footer
          className="relative z-20 px-6 pb-7 vesper-safe-bottom flex items-center justify-center"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {slideIndex === TOTAL_SLIDES - 1 ? (
            <button
              type="button"
              onClick={() => setSharePosterOpen(true)}
              style={{
                backgroundColor: palette.pillBg,
                color: palette.pillText,
              }}
              className="inline-flex min-h-[48px] items-center gap-2.5 rounded-full px-8 text-sm font-semibold shadow-lg transition-transform hover:scale-105 active:scale-95"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
              <span>Share</span>
            </button>
          ) : (
            <div className="text-[11px] font-medium tracking-wide opacity-55">
              Tap sides to navigate · Hold to pause
            </div>
          )}
        </footer>
      </div>

      {/* Desktop next button outside story frame */}
      <button
        type="button"
        onClick={goNext}
        disabled={slideIndex >= TOTAL_SLIDES - 1}
        aria-label="Next story slide"
        className="hidden md:flex ml-4 h-12 w-12 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-25 transition-colors"
      >
        <ChevronRight className="h-6 w-6" aria-hidden="true" />
      </button>

      <MusicRecapModal
        open={sharePosterOpen}
        tracks={tracks}
        accentColor={accentColor}
        onClose={() => setSharePosterOpen(false)}
      />
    </div>
  );
}
