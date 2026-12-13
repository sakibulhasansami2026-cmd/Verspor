import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bookmark,
  Clock,
  Disc3,
  Download,
  FileCode2,
  FolderSync,
  Gauge,
  Globe,
  History,
  Info,
  ListMusic,
  Lock,
  Maximize2,
  Mic2,
  Minus,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Repeat1,
  RotateCcw,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Star,
  StopCircle,
  Trash2,
  Unlock,
  Usb,
  Volume2,
  X,
} from 'lucide-react';
import {
  formatDuration,
  formatOutputRoute,
  formatTrackSpec,
  getActiveLyricIndex,
  getCompleteTrackMetadataRows,
  getLyricLineVisualState,
  parseLrc,
  resolveLyricsAnimationStyle,
  shouldScrollMarqueeTitle,
} from '../core/libraryEngine';
import {
  analyzeTrackLosslessAuthenticity,
  type SpectrogramAnalysis,
} from '../core/spectrogramAnalyzer';
import { formatTrackToLrcDocument, getLrcDownloadFilename } from '../core/tagCleaner';
import type {
  DacDeviceProfile,
  DspSettings,
  LibrarySettings,
  RepeatMode,
  Track,
  VisualizerMode,
} from '../core/types';
import { AlbumCover } from './AlbumCover';
import { SpectrumCanvas } from './SpectrumCanvas';
import { WaveformSeekbar } from './WaveformSeekbar';
import { vesperAudio } from '../playback/audioEngine';

interface NowPlayingViewProps {
  track: Track | null;
  queue: Track[];
  recentTracks: Track[];
  isPlaying: boolean;
  currentTimeSec: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  abRepeat: { aSec: number | null; bSec: number | null };
  dac: DacDeviceProfile;
  dsp: DspSettings;
  librarySettings: LibrarySettings;
  visualizerMode: VisualizerMode;
  isFetchingOnlineLyrics: boolean;
  onlineLookupError: string | null;
  accentColor: string;
  accentInkColor: string;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleShuffle: () => void;
  onSelectRepeatMode: (mode: RepeatMode) => void;
  onChangePlaybackSpeed: (speed: number) => void;
  sleepTimerRemainingSec?: number | null;
  onUpdateSleepTimer: (
    patch: Pick<
      Partial<LibrarySettings>,
      'sleepTimerMinutes' | 'sleepAfterCurrentTrack' | 'sleepFadeOutSec'
    >
  ) => void;
  onChangeVisualizerMode: (mode: VisualizerMode) => void;
  onSetAbPoint: (point: 'A' | 'B' | 'clear') => void;
  onSelectTrack: (track: Track) => void;
  onMoveQueueItem: (index: number, direction: -1 | 1) => void;
  onRemoveQueueItem: (index: number) => void;
  onEditTags: (track: Track) => void;
  onTogglePureMode: () => void;
  onConnectUsbDac: () => void;
  onOpenDacPanel: () => void;
  onOpenEqualizerPanel: () => void;
  onOpenFullLyrics: () => void;
  onAdjustLyricsOffset: (trackId: string, deltaMs: number) => void;
  onFetchOnlineLyrics: (track: Track, forceRefresh?: boolean) => void;
  onRateTrack: (trackId: string, rating: number) => void;
  onToggleLockQueue?: () => void;
  onSetVolumeStep?: (step: number) => void;
  usbDacConnected?: boolean;
  onBack: () => void;
}

type SideTab = 'lyrics' | 'queue' | 'recent' | 'tags';

const PLAY_MODES: { id: RepeatMode; label: string; shortLabel: string }[] = [
  { id: 'folder', label: 'Folder Next', shortLabel: 'Folder' },
  { id: 'all', label: 'Play All', shortLabel: 'All' },
  { id: 'one', label: 'Repeat One', shortLabel: '1x' },
  { id: 'once', label: 'Play Once', shortLabel: 'Once' },
  { id: 'off', label: 'Stop End', shortLabel: 'End' },
];

const SPEED_PRESETS = [0.75, 1.0, 1.25, 1.5, 2.0];

function scrollContainerToElement(
  container: HTMLDivElement | null,
  child: HTMLElement | null,
  smooth = true
) {
  if (!container || !child) return;
  const cRect = container.getBoundingClientRect();
  const eRect = child.getBoundingClientRect();
  const targetTop =
    container.scrollTop + (eRect.top - cRect.top) - container.clientHeight / 2 + child.clientHeight / 2;
  container.scrollTo({
    top: Math.max(0, targetTop),
    behavior: smooth ? 'smooth' : 'auto',
  });
}

export function NowPlayingView({
  track,
  queue,
  recentTracks,
  isPlaying,
  currentTimeSec,
  shuffle,
  repeatMode,
  abRepeat,
  dac,
  dsp,
  librarySettings,
  visualizerMode,
  isFetchingOnlineLyrics,
  onlineLookupError,
  accentColor,
  accentInkColor,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onToggleShuffle,
  onSelectRepeatMode,
  onChangePlaybackSpeed,
  onUpdateSleepTimer,
  sleepTimerRemainingSec = null,
  onChangeVisualizerMode,
  onSetAbPoint,
  onSelectTrack,
  onMoveQueueItem,
  onRemoveQueueItem,
  onEditTags,
  onTogglePureMode,
  onConnectUsbDac,
  onOpenDacPanel,
  onOpenEqualizerPanel,
  onOpenFullLyrics,
  onAdjustLyricsOffset,
  onFetchOnlineLyrics,
  onRateTrack,
  onToggleLockQueue,
  onSetVolumeStep,
  usbDacConnected = false,
  onBack,
}: NowPlayingViewProps) {
  const [sideTab, setSideTab] = useState<SideTab>('lyrics');
  const [controlsModalOpen, setControlsModalOpen] = useState(false);
  const [showArtworkLyrics, setShowArtworkLyrics] = useState(false);
  const [isIdleLyricsFocus, setIsIdleLyricsFocus] = useState(false);
  const [marqueeState, setMarqueeState] = useState<{ scrolling: boolean; shiftPx: number; durationSec: number }>({
    scrolling: false,
    shiftPx: 0,
    durationSec: 9,
  });

  const isMaterial = librarySettings.theme.appStyle === 'material';

  const artworkScrollRef = useRef<HTMLDivElement | null>(null);
  const artworkActiveLineRef = useRef<HTMLButtonElement | null>(null);
  const sideScrollRef = useRef<HTMLDivElement | null>(null);
  const sideActiveLineRef = useRef<HTMLButtonElement | null>(null);
  const titleContainerRef = useRef<HTMLDivElement | null>(null);
  const titleInnerRef = useRef<HTMLHeadingElement | null>(null);

  const artworkUserPauseRef = useRef(0);
  const sideUserPauseRef = useRef(0);

  const [liveTimeSec, setLiveTimeSec] = useState(currentTimeSec);
  const [scrubSec, setScrubSec] = useState<number | null>(null);
  const isScrubbingRef = useRef(false);

  const [swipeOffsetPx, setSwipeOffsetPx] = useState(0);
  const coverGestureRef = useRef<{
    startX: number;
    startY: number;
    pointerId: number;
    swiped: boolean;
  } | null>(null);
  const lastTapTimeRef = useRef(0);
  const singleTapTimerRef = useRef<number | null>(null);

  const [spectralAnalysis, setSpectralAnalysis] = useState<SpectrogramAnalysis | null>(null);
  const [spectralBusy, setSpectralBusy] = useState(false);
  const spectralCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!isScrubbingRef.current) {
      setLiveTimeSec(currentTimeSec);
    }
  }, [currentTimeSec, track?.id]);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      if (isScrubbingRef.current) return;
      const t = vesperAudio.getLiveTimeSec();
      if (t !== null) setLiveTimeSec(t);
    }, 80);
    return () => window.clearInterval(timer);
  }, [isPlaying, track?.id]);

  const effectiveTimeSec =
    scrubSec !== null ? scrubSec : isPlaying ? liveTimeSec : currentTimeSec;

  const offsetMs = track?.lyricsOffsetMs ?? 0;
  const lyrics = useMemo(() => (track ? parseLrc(track.lrcLyrics, offsetMs) : []), [track, offsetMs]);
  const activeLyricIdx = useMemo(
    () => getActiveLyricIndex(lyrics, effectiveTimeSec),
    [lyrics, effectiveTimeSec]
  );
  const metadataRows = useMemo(
    () => (track ? getCompleteTrackMetadataRows(track) : []),
    [track]
  );

  useEffect(() => {
    setShowArtworkLyrics(false);
    isScrubbingRef.current = false;
    setScrubSec(null);
    setSpectralAnalysis(null);
    setSpectralBusy(false);
    setSwipeOffsetPx(0);
  }, [track?.id]);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const canvas = spectralCanvasRef.current;
    if (!canvas || !spectralAnalysis || sideTab !== 'tags') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { heatmapCols, measuredCutoffKhz, nyquistKhz } = spectralAnalysis;
    const cols = heatmapCols.length || 1;
    const rows = heatmapCols[0]?.length || 1;
    const w = canvas.width;
    const h = canvas.height;
    const cellW = w / cols;
    const cellH = h / rows;

    ctx.fillStyle = '#070910';
    ctx.fillRect(0, 0, w, h);

    for (let c = 0; c < cols; c++) {
      const col = heatmapCols[c];
      for (let r = 0; r < rows; r++) {
        const val = col[r] ?? 0;
        const y = h - (r + 1) * cellH;
        const x = c * cellW;
        // Inferno-inspired spectral color ramp
        if (val < 0.25) {
          const t = val / 0.25;
          ctx.fillStyle = `rgb(${Math.round(12 + 58 * t)}, ${Math.round(16 + 20 * t)}, ${Math.round(38 + 95 * t)})`;
        } else if (val < 0.6) {
          const t = (val - 0.25) / 0.35;
          ctx.fillStyle = `rgb(${Math.round(70 + 150 * t)}, ${Math.round(36 + 38 * t)}, ${Math.round(133 + 12 * (1 - t))})`;
        } else {
          const t = (val - 0.6) / 0.4;
          ctx.fillStyle = `rgb(${Math.round(220 + 35 * t)}, ${Math.round(74 + 165 * t)}, ${Math.round(45 + 115 * t)})`;
        }
        ctx.fillRect(x, y, Math.ceil(cellW), Math.ceil(cellH));
      }
    }

    // Draw measured cutoff shelf line
    const cutoffRatio = Math.max(0.05, Math.min(0.98, measuredCutoffKhz / Math.max(20, nyquistKhz)));
    const cutoffY = h - cutoffRatio * h;
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, cutoffY);
    ctx.lineTo(w, cutoffY);
    ctx.stroke();
    ctx.setLineDash([]);
  }, [spectralAnalysis, sideTab]);

  useEffect(() => {
    const measureMarquee = () => {
      const container = titleContainerRef.current;
      const inner = titleInnerRef.current;
      if (!container || !inner) return;
      const containerWidth = container.clientWidth;
      const textWidth = inner.scrollWidth;
      const scrolling = shouldScrollMarqueeTitle(textWidth, containerWidth);
      const shiftPx = scrolling ? Math.max(0, Math.ceil(textWidth - containerWidth + 8)) : 0;
      const durationSec = scrolling ? Math.max(6, Math.min(18, Math.round(shiftPx / 28) + 4)) : 9;
      setMarqueeState((prev) =>
        prev.scrolling === scrolling && prev.shiftPx === shiftPx && prev.durationSec === durationSec
          ? prev
          : { scrolling, shiftPx, durationSec }
      );
    };

    const rafId = window.requestAnimationFrame(measureMarquee);
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measureMarquee()) : null;
    if (observer && titleContainerRef.current) {
      observer.observe(titleContainerRef.current);
    }
    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
    };
  }, [track?.id, track?.title]);

  useEffect(() => {
    if (!controlsModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setControlsModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [controlsModalOpen]);

  const smoothLyricScroll =
    resolveLyricsAnimationStyle(librarySettings.lyricsAnimationStyle) !== 'instant';

  // Scroll ONLY inside the album art overlay container (never moves page scroll)
  useEffect(() => {
    if (!showArtworkLyrics || activeLyricIdx < 0) return;
    if (Date.now() < artworkUserPauseRef.current) return;
    scrollContainerToElement(artworkScrollRef.current, artworkActiveLineRef.current, smoothLyricScroll);
  }, [showArtworkLyrics, activeLyricIdx, smoothLyricScroll]);

  // Scroll ONLY inside the Spotify-style lyrics panel container (never moves page scroll)
  useEffect(() => {
    if (sideTab !== 'lyrics' || activeLyricIdx < 0) return;
    if (Date.now() < sideUserPauseRef.current) return;
    scrollContainerToElement(sideScrollRef.current, sideActiveLineRef.current, smoothLyricScroll);
  }, [sideTab, activeLyricIdx, smoothLyricScroll]);

  // Automatic fullscreen / compact lyrics idle focus timer
  useEffect(() => {
    if (!librarySettings.autoFullscreenLyrics || !isPlaying || (!showArtworkLyrics && sideTab !== 'lyrics')) {
      setIsIdleLyricsFocus(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setIsIdleLyricsFocus(true);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [librarySettings.autoFullscreenLyrics, isPlaying, showArtworkLyrics, sideTab, track?.id]);

  if (!track) {
    return (
      <section className="space-y-4">
        <div className="flex items-center">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="vesper-glass-subtle flex h-11 w-11 items-center justify-center rounded-full text-slate-800 dark:text-zinc-100 hover:bg-white/80 dark:hover:bg-white/[0.12] transition-colors"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="vesper-glass rounded-3xl p-12 text-center">
          <p className="text-sm text-slate-500 dark:text-zinc-400">
            Select a track from your Library to begin playback.
          </p>
        </div>
      </section>
    );
  }

  const isBitPerfectActive = dac.bitPerfectEnabled && dsp.pureMode;
  const routeSummary = formatOutputRoute(track, dac, dsp);
  const chapters = track.cueChapters ?? [];
  const plainLyricsText = track.plainLyrics?.trim() || (lyrics.length === 0 ? (track.lrcLyrics?.trim() ?? '') : '');

  const cycleNextMode = () => {
    const idx = PLAY_MODES.findIndex((m) => m.id === repeatMode);
    const next = PLAY_MODES[(idx + 1) % PLAY_MODES.length];
    onSelectRepeatMode(next.id);
  };

  const renderModeIcon = (sizeClass = 'h-4 w-4') => {
    if (repeatMode === 'one') return <Repeat1 className={sizeClass} aria-hidden="true" />;
    if (repeatMode === 'folder') return <FolderSync className={sizeClass} aria-hidden="true" />;
    if (repeatMode === 'once') return <StopCircle className={sizeClass} aria-hidden="true" />;
    return <Repeat className={sizeClass} aria-hidden="true" />;
  };

  const activeModeObj = PLAY_MODES.find((m) => m.id === repeatMode) ?? PLAY_MODES[1];
  const lyricsSourceBadge =
    track.lyricsSource === 'embedded'
      ? 'Embedded'
      : track.lyricsSource === 'sidecar-lrc'
      ? '.LRC File'
      : track.lyricsSource === 'online'
      ? 'Online'
      : track.lyricsSource === 'manual'
      ? 'Imported'
      : 'None';

  const metadataGroups: ('Audio Stream' | 'Release & Credits' | 'Embedded Tags')[] = [
    'Audio Stream',
    'Release & Credits',
    'Embedded Tags',
  ];

  const formatTimerCountdown = (sec: number): string => {
    const clamped = Math.max(0, Math.floor(sec));
    const m = Math.floor(clamped / 60);
    const s = clamped % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const sleepLabel = librarySettings.sleepAfterCurrentTrack
    ? 'After Track'
    : sleepTimerRemainingSec !== null && sleepTimerRemainingSec > 0
    ? `${formatTimerCountdown(sleepTimerRemainingSec)} left`
    : librarySettings.sleepTimerMinutes
    ? `${librarySettings.sleepTimerMinutes}m`
    : 'Off';

  const isFullScreenCover = librarySettings.coverArtStyle === 'fullscreen';
  const coverFadeStopPct = Math.max(15, Math.min(90, librarySettings.coverFadePct));

  const lrcExportDoc = formatTrackToLrcDocument(track);
  const handleSaveLrcFile = () => {
    if (!lrcExportDoc) return;
    const blob = new Blob([lrcExportDoc], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = getLrcDownloadFilename(track);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleRunSpectralAudit = async () => {
    if (spectralBusy) return;
    setSpectralBusy(true);
    try {
      const result = await analyzeTrackLosslessAuthenticity(track);
      setSpectralAnalysis(result);
    } finally {
      setSpectralBusy(false);
    }
  };

  const handleCoverPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (showArtworkLyrics) return;
    coverGestureRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      pointerId: e.pointerId,
      swiped: false,
    };
  };

  const handleCoverPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const g = coverGestureRef.current;
    if (!g || g.pointerId !== e.pointerId || showArtworkLyrics) return;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      setSwipeOffsetPx(Math.max(-84, Math.min(84, dx * 0.45)));
    }
  };

  const handleCoverPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const g = coverGestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    setSwipeOffsetPx(0);
    if (!showArtworkLyrics && Math.abs(dx) >= 56 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      g.swiped = true;
      lastTapTimeRef.current = 0;
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      if (dx < 0) {
        onNext();
      } else {
        onPrev();
      }
    }
  };

  const handleCoverPointerCancel = () => {
    coverGestureRef.current = null;
    setSwipeOffsetPx(0);
  };

  const handleCoverActivate = () => {
    if (coverGestureRef.current?.swiped) {
      coverGestureRef.current = null;
      return;
    }
    coverGestureRef.current = null;
    const now = Date.now();
    if (!showArtworkLyrics && now - lastTapTimeRef.current < 260) {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapTimeRef.current = 0;
      onTogglePlay();
      return;
    }
    lastTapTimeRef.current = now;
    if (singleTapTimerRef.current !== null) {
      window.clearTimeout(singleTapTimerRef.current);
    }
    singleTapTimerRef.current = window.setTimeout(() => {
      singleTapTimerRef.current = null;
      setShowArtworkLyrics((v) => !v);
    }, 220);
  };

  const commitScrub = (explicitVal?: number) => {
    const val = explicitVal ?? scrubSec;
    isScrubbingRef.current = false;
    setScrubSec(null);
    if (val === null || !Number.isFinite(val)) return;
    setLiveTimeSec(val);
    onSeek(val);
  };

  return (
    <section
      onPointerDown={() => {
        if (isIdleLyricsFocus) setIsIdleLyricsFocus(false);
      }}
      className="space-y-4"
    >
      {/* Clean Player Header: Back Arrow + Top-Right (i) Audio & Track Controls */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          data-testid="player-back-button"
          className="vesper-glass-subtle flex h-11 w-11 items-center justify-center rounded-full text-slate-800 dark:text-zinc-100 hover:bg-white/80 dark:hover:bg-white/[0.12] transition-colors"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => setControlsModalOpen(true)}
          aria-label="Audio and track controls"
          data-testid="np-info-controls-button"
          title="Audio, Volume, Speed, Sleep Timer & Visualizer"
          className="vesper-glass-subtle flex h-11 w-11 items-center justify-center rounded-full text-slate-800 dark:text-zinc-100 hover:bg-white/80 dark:hover:bg-white/[0.12] transition-colors"
        >
          <Info className="h-5 w-5" style={{ color: accentColor }} aria-hidden="true" />
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
      {/* Minimalistic Frosted Glass Hero Stage (Left 7 cols) */}
      <div className="vesper-glass relative overflow-hidden min-w-0 lg:col-span-7 rounded-3xl p-4 sm:p-6 md:p-8 space-y-4 sm:space-y-6">
        {isFullScreenCover ? (
          <div className="relative -mx-4 -mt-4 sm:-mx-6 sm:-mt-6 md:-mx-8 md:-mt-8 h-72 sm:h-80 overflow-hidden bg-zinc-950">
            <button
              type="button"
              onPointerDown={handleCoverPointerDown}
              onPointerMove={handleCoverPointerMove}
              onPointerUp={handleCoverPointerUp}
              onPointerCancel={handleCoverPointerCancel}
              onClick={handleCoverActivate}
              aria-pressed={showArtworkLyrics}
              aria-label={
                showArtworkLyrics
                  ? 'Show album artwork'
                  : 'Tap for lyrics, double-tap to play or pause, swipe left or right to skip track'
              }
              style={
                swipeOffsetPx !== 0
                  ? { transform: `translateX(${swipeOffsetPx}px)`, transition: 'none' }
                  : { transform: 'translateX(0px)', transition: 'transform 220ms ease-out' }
              }
              className="group relative block h-full w-full touch-pan-y text-left focus:outline-none"
            >
              <AlbumCover
                artUrl={track.artUrl}
                title={track.album}
                dominantColor={track.dominantColor}
                size="lg"
                className={`h-full w-full rounded-none shadow-none transition-all duration-700 ${
                  showArtworkLyrics
                    ? 'scale-105 opacity-25'
                    : librarySettings.animatedArtwork && isPlaying
                    ? 'scale-[1.04]'
                    : 'group-hover:scale-[1.02]'
                }`}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background: `linear-gradient(to bottom, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.18) ${Math.max(
                    18,
                    100 - coverFadeStopPct
                  )}%, rgba(10,11,16,0.92) 100%)`,
                }}
              />
              {Math.abs(swipeOffsetPx) > 18 && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35 text-xs font-semibold text-white">
                  {swipeOffsetPx < 0 ? 'Next Track →' : '← Previous Track'}
                </div>
              )}
              {!showArtworkLyrics && (
                <div className="pointer-events-none absolute bottom-3 right-4 inline-flex items-center gap-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15 px-3 py-1.5 text-[11px] font-medium text-white/95">
                  <Mic2 className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                  <span>Tap Lyrics · 2x Play · Swipe</span>
                </div>
              )}
            </button>

            {showArtworkLyrics && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-0 flex flex-col text-white p-4 sm:p-6"
                style={{
                  background: `linear-gradient(165deg, rgba(12,14,22,0.58) 0%, ${track.dominantColor}36 50%, rgba(10,12,18,0.88) 100%)`,
                }}
                data-testid="artwork-lyrics-overlay"
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/12 shrink-0">
                  <span className="text-[11px] font-medium tracking-wide text-white/75 truncate">
                    Lyrics · {lyricsSourceBadge}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onOpenFullLyrics}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold hover:underline"
                      style={{ color: accentColor }}
                    >
                      <Maximize2 className="h-3 w-3" aria-hidden="true" />
                      <span>Fullscreen</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowArtworkLyrics(false)}
                      aria-label="Close lyrics overlay and show album cover"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 shrink-0"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div
                  ref={artworkScrollRef}
                  onWheel={() => {
                    artworkUserPauseRef.current = Date.now() + 3000;
                  }}
                  onTouchMove={() => {
                    artworkUserPauseRef.current = Date.now() + 3000;
                  }}
                  className="spotify-lyrics-mask min-h-0 flex-1 overflow-y-auto py-4 pr-1 space-y-3"
                >
                  {lyrics.length > 0 ? (
                    lyrics.map((line, idx) => {
                      const lineState = getLyricLineVisualState(idx, activeLyricIdx);
                      const isActive = lineState === 'active';
                      const animStyle = resolveLyricsAnimationStyle(librarySettings.lyricsAnimationStyle);
                      return (
                        <button
                          key={`${line.timeSec}-${idx}`}
                          ref={isActive ? artworkActiveLineRef : null}
                          type="button"
                          onClick={() => onSeek(line.timeSec)}
                          data-anim={animStyle}
                          data-state={lineState}
                          className={`vesper-lyric-line block w-full text-left rounded-lg px-1.5 py-0.5 font-display text-base sm:text-lg leading-snug ${
                            isActive ? 'font-bold text-white' : 'font-medium text-white'
                          }`}
                        >
                          <span>{line.text}</span>
                        </button>
                      );
                    })
                  ) : plainLyricsText ? (
                    <div className="whitespace-pre-line text-sm leading-relaxed text-white/85 px-1">
                      {plainLyricsText}
                    </div>
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center text-center gap-2.5 px-2">
                      <p className="text-xs text-white/75">
                        {onlineLookupError || 'No lyrics embedded or saved for this track.'}
                      </p>
                      <button
                        type="button"
                        disabled={isFetchingOnlineLyrics}
                        onClick={() => onFetchOnlineLyrics(track, true)}
                        style={{ backgroundColor: accentColor, color: accentInkColor }}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                      >
                        <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isFetchingOnlineLyrics ? 'Searching...' : 'Fetch Online'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : null}

        <div className="flex flex-col sm:flex-row gap-4 sm:gap-6 items-center sm:items-end">
          {/* Interactive Album Art Stage — Tap to Toggle Synced Lyrics Overlay */}
          {!isFullScreenCover && (
            <div className="relative h-52 w-52 sm:h-64 sm:w-64 shrink-0 rounded-2xl overflow-hidden shadow-2xl shadow-black/35 dark:shadow-black/65 ring-1 ring-white/15 bg-zinc-950">
              <button
                type="button"
                onPointerDown={handleCoverPointerDown}
                onPointerMove={handleCoverPointerMove}
                onPointerUp={handleCoverPointerUp}
                onPointerCancel={handleCoverPointerCancel}
                onClick={handleCoverActivate}
                aria-pressed={showArtworkLyrics}
                aria-label={
                  showArtworkLyrics
                    ? 'Show album artwork'
                    : 'Tap for lyrics, double-tap to play or pause, swipe left or right to skip track'
                }
                style={
                  swipeOffsetPx !== 0
                    ? { transform: `translateX(${swipeOffsetPx}px)`, transition: 'none' }
                    : { transform: 'translateX(0px)', transition: 'transform 220ms ease-out' }
                }
                className="group relative block h-full w-full touch-pan-y text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                <AlbumCover
                  artUrl={track.artUrl}
                  title={track.album}
                  dominantColor={track.dominantColor}
                  size="lg"
                  className={`h-full w-full rounded-none shadow-none transition-all duration-700 ${
                    showArtworkLyrics
                      ? 'scale-105 opacity-25'
                      : librarySettings.animatedArtwork && isPlaying
                      ? 'scale-[1.03]'
                      : 'group-hover:scale-[1.02]'
                  }`}
                />
                {Math.abs(swipeOffsetPx) > 18 && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45 text-xs font-semibold text-white">
                    {swipeOffsetPx < 0 ? 'Next Track →' : '← Prev Track'}
                  </div>
                )}
                {!showArtworkLyrics && (
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 via-black/35 to-transparent px-3 py-2.5 text-[11px] font-medium text-white/90">
                    <span className="inline-flex items-center gap-1.5">
                      <Mic2 className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                      <span>Tap Lyrics · 2x Play</span>
                    </span>
                    <span className="font-mono text-[10px] opacity-80">Swipe</span>
                  </div>
                )}
              </button>

              {/* Spotify-Styled Synced Lyrics Overlay inside Album Art Frame */}
              {showArtworkLyrics && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute inset-0 flex flex-col text-white p-3.5"
                  style={{
                    background: `linear-gradient(165deg, rgba(12,14,22,0.58) 0%, ${track.dominantColor}36 50%, rgba(10,12,18,0.78) 100%)`,
                  }}
                  data-testid="artwork-lyrics-overlay"
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/12 shrink-0">
                    <span className="text-[11px] font-medium tracking-wide text-white/75 truncate">
                      Lyrics · {lyricsSourceBadge}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowArtworkLyrics(false)}
                      aria-label="Close lyrics overlay and show album cover"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 shrink-0"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>

                  <div
                    ref={artworkScrollRef}
                    onWheel={() => {
                      artworkUserPauseRef.current = Date.now() + 3000;
                    }}
                    onTouchMove={() => {
                      artworkUserPauseRef.current = Date.now() + 3000;
                    }}
                    className="spotify-lyrics-mask min-h-0 flex-1 overflow-y-auto py-4 pr-1 space-y-2.5"
                  >
                    {lyrics.length > 0 ? (
                      lyrics.map((line, idx) => {
                        const lineState = getLyricLineVisualState(idx, activeLyricIdx);
                        const isActive = lineState === 'active';
                        const animStyle = resolveLyricsAnimationStyle(librarySettings.lyricsAnimationStyle);
                        return (
                          <button
                            key={`${line.timeSec}-${idx}`}
                            ref={isActive ? artworkActiveLineRef : null}
                            type="button"
                            onClick={() => onSeek(line.timeSec)}
                            data-anim={animStyle}
                            data-state={lineState}
                            className={`vesper-lyric-line block w-full text-left rounded-lg px-1.5 py-0.5 font-display text-sm leading-snug ${
                              isActive ? 'font-bold text-white' : 'font-medium text-white'
                            }`}
                          >
                            {line.words && isActive ? (
                              <span className="inline-flex flex-wrap gap-x-1">
                                {line.words.map((w, wi) => (
                                  <span
                                    key={`${w.timeSec}-${wi}`}
                                    style={effectiveTimeSec >= w.timeSec ? { color: accentColor } : undefined}
                                    className={`transition-colors duration-200 ${
                                      effectiveTimeSec >= w.timeSec ? '' : 'text-white/50'
                                    }`}
                                  >
                                    {w.text}
                                  </span>
                                ))}
                              </span>
                            ) : (
                              <span>{line.text}</span>
                            )}
                          </button>
                        );
                      })
                    ) : plainLyricsText ? (
                      <div className="whitespace-pre-line text-xs leading-relaxed text-white/85 px-1">
                        {plainLyricsText}
                      </div>
                    ) : (
                      <div className="flex h-full flex-col items-center justify-center text-center gap-2.5 px-2">
                        <p className="text-xs text-white/75">
                          {onlineLookupError || 'No lyrics embedded or saved for this track.'}
                        </p>
                        <button
                          type="button"
                          disabled={isFetchingOnlineLyrics}
                          onClick={() => onFetchOnlineLyrics(track, true)}
                          style={{ backgroundColor: accentColor, color: accentInkColor }}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                        >
                          <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{isFetchingOnlineLyrics ? 'Searching...' : 'Fetch Online'}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-white/12 flex items-center justify-between gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowArtworkLyrics(false)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-white/75 hover:text-white"
                    >
                      <Disc3 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Show Cover</span>
                    </button>
                    <button
                      type="button"
                      onClick={onOpenFullLyrics}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold hover:underline"
                      style={{ color: accentColor }}
                    >
                      <Maximize2 className="h-3 w-3" aria-hidden="true" />
                      <span>Fullscreen</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Calm Minimalistic Metadata & Route Summary */}
          <div className="min-w-0 w-full flex-1 text-center sm:text-left space-y-2">
            <div className="font-mono text-xs font-medium truncate" style={{ color: accentColor }}>
              {isBitPerfectActive
                ? usbDacConnected && dac.usbExclusiveMode
                  ? 'USB Exclusive · Pure Bit-Perfect'
                  : 'Pure Bit-Perfect Signal Path'
                : dsp.equalizerEngine === 'system'
                ? 'Phone System EQ'
                : 'Studio Headroom DSP Engine'}
              {dsp.playbackSpeed !== 1 ? ` · ${dsp.playbackSpeed.toFixed(2)}x` : ''}
            </div>

            <div ref={titleContainerRef} className="w-full overflow-hidden">
              <h1
                ref={titleInnerRef}
                data-testid="np-track-title"
                data-scrolling={marqueeState.scrolling ? 'true' : 'false'}
                style={
                  marqueeState.scrolling
                    ? ({
                        '--vesper-marquee-shift': `-${marqueeState.shiftPx}px`,
                        '--vesper-marquee-duration': `${marqueeState.durationSec}s`,
                      } as React.CSSProperties)
                    : undefined
                }
                className="vesper-marquee-track inline-block min-w-full whitespace-nowrap font-display text-2xl md:text-3xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50"
              >
                {track.title}
              </h1>
            </div>

            <p className="text-sm text-slate-600 dark:text-zinc-300 truncate">
              {track.artist} · {track.album} ({track.year})
            </p>

            <div className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400 truncate">
              {formatTrackSpec(track)}
              {track.channels ? ` · ${track.channels}ch` : ''}
            </div>
          </div>
        </div>

        {/* High-Precision Waveform Seek Scrubber */}
        <div className="space-y-1.5">
          <WaveformSeekbar
            track={track}
            durationSec={track.durationSec}
            currentTimeSec={effectiveTimeSec}
            accentColor={accentColor}
            abRepeat={abRepeat}
            onScrubStart={() => {
              isScrubbingRef.current = true;
            }}
            onScrubChange={(val) => {
              setScrubSec(val);
            }}
            onSeek={(val) => {
              commitScrub(val);
            }}
          />
          <div className="flex items-center justify-between font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400">
            <span>{formatDuration(effectiveTimeSec)}</span>
            <span>-{formatDuration(Math.max(0, track.durationSec - effectiveTimeSec))}</span>
          </div>
        </div>

        {/* Primary Transport Controls */}
        <div className="flex items-center justify-center gap-3 sm:gap-7">
          <button
            type="button"
            onClick={onToggleShuffle}
            aria-label={shuffle ? 'Disable shuffle' : 'Enable shuffle'}
            aria-pressed={shuffle}
            style={shuffle ? { color: accentColor, backgroundColor: `${accentColor}24` } : undefined}
            className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
              shuffle ? '' : 'text-slate-500 dark:text-zinc-400 hover:bg-white/25 dark:hover:bg-white/[0.08]'
            }`}
          >
            <Shuffle className="h-5 w-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onPrev}
            aria-label="Previous track"
            className="flex h-12 w-12 items-center justify-center rounded-xl text-slate-700 dark:text-zinc-200 hover:bg-white/25 dark:hover:bg-white/[0.08] transition-colors"
          >
            <SkipBack className="h-6 w-6 fill-current" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause playback' : 'Play track'}
            style={
              isMaterial
                ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                : { backgroundColor: accentColor, color: accentInkColor }
            }
            className={`flex h-16 w-16 items-center justify-center rounded-full transition-transform hover:opacity-95 active:scale-95 ${
              isMaterial ? 'border border-[var(--mat-border)]' : 'shadow-xl'
            }`}
          >
            {isPlaying ? (
              <Pause className="h-7 w-7 fill-current" aria-hidden="true" />
            ) : (
              <Play className="h-7 w-7 fill-current ml-0.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            aria-label="Next track"
            className="flex h-12 w-12 items-center justify-center rounded-xl text-slate-700 dark:text-zinc-200 hover:bg-white/25 dark:hover:bg-white/[0.08] transition-colors"
          >
            <SkipForward className="h-6 w-6 fill-current" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={cycleNextMode}
            title={`Play Mode: ${activeModeObj.label}`}
            aria-label={`Cycle play mode (current: ${activeModeObj.label})`}
            style={repeatMode !== 'off' ? { color: accentColor, backgroundColor: `${accentColor}24` } : undefined}
            className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
              repeatMode !== 'off'
                ? ''
                : 'text-slate-500 dark:text-zinc-400 hover:bg-white/25 dark:hover:bg-white/[0.08]'
            }`}
          >
            {renderModeIcon('h-5 w-5')}
          </button>
        </div>

        {/* Embedded CUE Sheet Chapters (when present) */}
        {chapters.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-zinc-400 mr-1">
              <Bookmark className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
              CUE:
            </span>
            {chapters.map((ch, idx) => {
              const nextStart = chapters[idx + 1]?.startSec ?? track.durationSec;
              const active = effectiveTimeSec >= ch.startSec && effectiveTimeSec < nextStart;
              return (
                <button
                  key={`${ch.trackNumber}-${ch.startSec}`}
                  type="button"
                  onClick={() => onSeek(ch.startSec)}
                  style={active ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
                  className={`min-h-[32px] rounded-xl px-2.5 py-1 text-left text-xs font-medium transition-colors ${
                    active
                      ? 'shadow-sm'
                      : 'vesper-glass-subtle text-slate-700 dark:text-zinc-300 hover:bg-white/80 dark:hover:bg-white/[0.1]'
                  }`}
                >
                  <span className="font-mono opacity-75 mr-1">{formatDuration(ch.startSec)}</span>
                  <span>{ch.title}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Right Column (5 cols): Spotify-Style Lyrics / Queue / Recent / File Info */}
      <div className="vesper-glass relative overflow-hidden min-w-0 lg:col-span-5 rounded-3xl p-4 sm:p-6">
        <div
          role="tablist"
          aria-label="Now playing details"
          className="vesper-glass-subtle mb-4 grid grid-cols-4 gap-1 rounded-xl p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={sideTab === 'lyrics'}
            onClick={() => setSideTab('lyrics')}
            className={`flex min-h-[40px] items-center justify-center gap-1 rounded-lg text-[11px] sm:text-xs font-medium whitespace-nowrap transition-colors ${
              sideTab === 'lyrics'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-zinc-950 shadow-sm'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
            }`}
          >
            <Mic2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Lyrics</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sideTab === 'queue'}
            onClick={() => setSideTab('queue')}
            className={`flex min-h-[40px] items-center justify-center gap-1 rounded-lg text-[11px] sm:text-xs font-medium whitespace-nowrap transition-colors ${
              sideTab === 'queue'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-zinc-950 shadow-sm'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
            }`}
          >
            <ListMusic className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Queue</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sideTab === 'recent'}
            onClick={() => setSideTab('recent')}
            className={`flex min-h-[40px] items-center justify-center gap-1 rounded-lg text-[11px] sm:text-xs font-medium whitespace-nowrap transition-colors ${
              sideTab === 'recent'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-zinc-950 shadow-sm'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
            }`}
          >
            <History className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Recent</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sideTab === 'tags'}
            onClick={() => setSideTab('tags')}
            className={`flex min-h-[40px] items-center justify-center gap-1 rounded-lg text-[11px] sm:text-xs font-medium whitespace-nowrap transition-colors ${
              sideTab === 'tags'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-zinc-950 shadow-sm'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
            }`}
          >
            <FileCode2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>File Info</span>
          </button>
        </div>

        {/* Spotify-Style Synced & Plain Lyrics Canvas (Zero Line Timestamps) */}
        {sideTab === 'lyrics' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <div className="flex items-center gap-2">
                {lyrics.length > 0 && (
                  <div className="vesper-glass-subtle flex items-center gap-1 rounded-xl px-2 py-1">
                    <button
                      type="button"
                      onClick={() => onAdjustLyricsOffset(track.id, -500)}
                      aria-label="Delay lyrics by 0.5 seconds"
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 dark:text-zinc-300 hover:bg-white/40 dark:hover:bg-white/[0.08]"
                    >
                      <Minus className="h-3 w-3" aria-hidden="true" />
                    </button>
                    <span className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-zinc-300 px-1">
                      {(offsetMs / 1000 >= 0 ? '+' : '') + (offsetMs / 1000).toFixed(1)}s
                    </span>
                    <button
                      type="button"
                      onClick={() => onAdjustLyricsOffset(track.id, 500)}
                      aria-label="Advance lyrics by 0.5 seconds"
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 dark:text-zinc-300 hover:bg-white/40 dark:hover:bg-white/[0.08]"
                    >
                      <Plus className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                )}
                <span className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                  {lyricsSourceBadge}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {lrcExportDoc && (
                  <button
                    type="button"
                    onClick={handleSaveLrcFile}
                    title="Export .lrc file for offline playback"
                    className="vesper-glass-subtle inline-flex min-h-[34px] items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-white/80 dark:hover:bg-white/[0.12]"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Save .lrc</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isFetchingOnlineLyrics}
                  onClick={() => onFetchOnlineLyrics(track, true)}
                  title="Fetch lyrics online"
                  className="vesper-glass-subtle inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-white/80 dark:hover:bg-white/[0.12] disabled:opacity-50"
                >
                  {isFetchingOnlineLyrics ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Fetch</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenFullLyrics}
                  style={{ backgroundColor: accentColor, color: accentInkColor }}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold shadow-sm hover:opacity-90"
                >
                  <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Full</span>
                </button>
              </div>
            </div>

            <div
              className="relative rounded-2xl overflow-hidden border border-slate-200/70 dark:border-white/[0.1]"
              style={{
                background: `linear-gradient(165deg, ${track.dominantColor}2e 0%, ${track.dominantColor}12 52%, rgba(15, 18, 28, 0.22) 100%)`,
              }}
            >
              <div
                ref={sideScrollRef}
                onWheel={() => {
                  sideUserPauseRef.current = Date.now() + 3000;
                }}
                onTouchMove={() => {
                  sideUserPauseRef.current = Date.now() + 3000;
                }}
                data-testid="spotify-lyrics-stage"
                className="spotify-lyrics-mask h-[410px] overflow-y-auto px-5 py-10 space-y-4"
              >
                {lyrics.length > 0 ? (
                  lyrics.map((line, idx) => {
                    const lineState = getLyricLineVisualState(idx, activeLyricIdx);
                    const isActive = lineState === 'active';
                    const animStyle = resolveLyricsAnimationStyle(librarySettings.lyricsAnimationStyle);
                    return (
                      <button
                        key={`${line.timeSec}-${idx}`}
                        ref={isActive ? sideActiveLineRef : null}
                        type="button"
                        onClick={() => onSeek(line.timeSec)}
                        data-anim={animStyle}
                        data-state={lineState}
                        className={`vesper-lyric-line block w-full text-left font-display text-lg sm:text-xl leading-snug tracking-tight rounded-xl px-1.5 py-1 ${
                          isActive
                            ? 'font-bold text-slate-950 dark:text-white'
                            : 'font-semibold text-slate-900 dark:text-white'
                        }`}
                      >
                        {line.words && isActive ? (
                          <span className="inline-flex flex-wrap gap-x-1.5">
                            {line.words.map((w, wi) => {
                              const reached = effectiveTimeSec >= w.timeSec;
                              return (
                                <span
                                  key={`${w.timeSec}-${wi}`}
                                  style={reached ? { color: accentColor } : undefined}
                                  className={`transition-opacity duration-200 ${reached ? 'opacity-100' : 'opacity-45'}`}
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
                ) : plainLyricsText ? (
                  <div className="whitespace-pre-line font-display text-base sm:text-lg font-medium leading-relaxed text-slate-800 dark:text-white/85">
                    {plainLyricsText}
                  </div>
                ) : (
                  <div className="flex h-full flex-col items-center justify-center text-center space-y-3">
                    <p className="text-sm text-slate-600 dark:text-zinc-300">
                      {onlineLookupError ||
                        'No embedded tag or sidecar .lrc lyrics found yet.'}
                    </p>
                    <button
                      type="button"
                      disabled={isFetchingOnlineLyrics}
                      onClick={() => onFetchOnlineLyrics(track, true)}
                      style={{ backgroundColor: accentColor, color: accentInkColor }}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                    >
                      <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isFetchingOnlineLyrics ? 'Searching Lyrics...' : 'Search Lyrics Online'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Reorderable Queue View */}
        {sideTab === 'queue' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400 px-1 gap-2">
              <span>Active Queue ({queue.length})</span>
              <div className="flex items-center gap-2">
                {onToggleLockQueue && (
                  <button
                    type="button"
                    onClick={onToggleLockQueue}
                    aria-pressed={librarySettings.lockQueue}
                    style={
                      librarySettings.lockQueue
                        ? { backgroundColor: `${accentColor}22`, color: accentColor }
                        : undefined
                    }
                    className="inline-flex min-h-[28px] items-center gap-1 rounded-full px-2.5 text-[11px] font-medium bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-zinc-300"
                  >
                    {librarySettings.lockQueue ? (
                      <Lock className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Unlock className="h-3 w-3" aria-hidden="true" />
                    )}
                    <span>{librarySettings.lockQueue ? 'Locked' : 'Lock'}</span>
                  </button>
                )}
                <span className="font-mono">{activeModeObj.label}</span>
              </div>
            </div>
            <div className="max-h-[410px] overflow-y-auto pr-1 divide-y divide-slate-200/70 dark:divide-white/[0.06]">
              {queue.map((item, idx) => {
                const current = item.id === track.id;
                return (
                  <div
                    key={`${item.id}-${idx}`}
                    className={`flex items-center justify-between gap-2 py-2.5 px-2 rounded-lg ${
                      current ? 'bg-white/60 dark:bg-white/[0.08]' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectTrack(item)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div
                        className="truncate text-sm font-medium text-slate-800 dark:text-zinc-200"
                        style={current ? { color: accentColor } : undefined}
                      >
                        {item.title}
                      </div>
                      <div className="truncate text-xs text-slate-500 dark:text-zinc-500">
                        {item.artist} · {item.codec}
                      </div>
                    </button>
                    <div
                      className={`flex items-center gap-0.5 shrink-0 ${
                        librarySettings.lockQueue ? 'opacity-30 pointer-events-none' : ''
                      }`}
                    >
                      <button
                        type="button"
                        disabled={librarySettings.lockQueue || idx === 0}
                        onClick={() => onMoveQueueItem(idx, -1)}
                        aria-label={`Move ${item.title} up in queue`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-white/40 dark:hover:bg-white/[0.08] disabled:opacity-25"
                      >
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={librarySettings.lockQueue || idx === queue.length - 1}
                        onClick={() => onMoveQueueItem(idx, 1)}
                        aria-label={`Move ${item.title} down in queue`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-white/40 dark:hover:bg-white/[0.08] disabled:opacity-25"
                      >
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={librarySettings.lockQueue}
                        onClick={() => onRemoveQueueItem(idx)}
                        aria-label={`Remove ${item.title} from queue`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-red-500/15 hover:text-red-500 dark:hover:text-red-300 disabled:opacity-25"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Recently Played History */}
        {sideTab === 'recent' && (
          <div className="max-h-[420px] overflow-y-auto pr-1 divide-y divide-slate-200/70 dark:divide-white/[0.06]">
            {recentTracks.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500 dark:text-zinc-400">
                Played tracks will appear here.
              </p>
            ) : (
              recentTracks.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTrack(item)}
                  className="flex w-full items-center justify-between gap-3 py-2.5 px-2 text-left rounded-lg hover:bg-white/50 dark:hover:bg-white/[0.06]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-slate-800 dark:text-zinc-200">
                      {item.title}
                    </div>
                    <div className="truncate text-xs text-slate-500 dark:text-zinc-400">
                      {item.artist} · {item.album}
                    </div>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-slate-400 dark:text-zinc-500 shrink-0">
                    {formatDuration(item.durationSec)}
                  </span>
                </button>
              ))
            )}
          </div>
        )}

        {/* Complete FLAC STREAMINFO, Release Credits & Embedded Vorbis/ID3 Tags */}
        {sideTab === 'tags' && (
          <div className="space-y-4">
            <div className="max-h-[395px] overflow-y-auto pr-1 space-y-4" data-testid="file-info-inspector">
              {/* True Hi-Res / Lossless Spectrogram & Authenticity Checker */}
              <div className="vesper-glass-subtle rounded-2xl p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-zinc-100">
                      <Activity className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                      <span>Spectrogram &amp; Lossless Audit</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                      Detect ultrasonic extension vs lossy upscale transcode
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={spectralBusy}
                    onClick={() => void handleRunSpectralAudit()}
                    style={{ backgroundColor: accentColor, color: accentInkColor }}
                    className="min-h-[34px] shrink-0 rounded-xl px-3 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                  >
                    {spectralBusy ? 'Scanning...' : spectralAnalysis ? 'Re-Scan' : 'Run Audit'}
                  </button>
                </div>

                {spectralAnalysis && (
                  <div className="space-y-2 pt-1 border-t border-slate-200/60 dark:border-white/[0.08]">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span
                        className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
                          spectralAnalysis.verdict === 'true-hires' || spectralAnalysis.verdict === 'true-lossless'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : spectralAnalysis.verdict === 'lossy-upscale'
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {spectralAnalysis.verdictLabel}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-zinc-300">
                        {spectralAnalysis.measuredCutoffKhz} / {spectralAnalysis.nyquistKhz} kHz · DR{spectralAnalysis.estimatedDynamicRangeDb}
                      </span>
                    </div>

                    <div className="relative overflow-hidden rounded-xl border border-white/10 bg-[#070910]">
                      <canvas
                        ref={spectralCanvasRef}
                        width={384}
                        height={128}
                        className="block h-28 w-full"
                        aria-label={`Spectral heatmap for ${track.title}`}
                      />
                      <div className="pointer-events-none absolute right-2 top-1.5 rounded bg-black/65 px-1.5 py-0.5 font-mono text-[10px] text-white/85">
                        {spectralAnalysis.nyquistKhz} kHz Nyquist
                      </div>
                      <div className="pointer-events-none absolute bottom-1.5 right-2 rounded bg-black/65 px-1.5 py-0.5 font-mono text-[10px] text-white/75">
                        {spectralAnalysis.decodedRealSamples ? 'PCM FFT Probe' : 'Stream Header Audit'}
                      </div>
                    </div>

                    <p className="text-[11px] leading-relaxed text-slate-600 dark:text-zinc-300">
                      {spectralAnalysis.explanation}
                    </p>
                  </div>
                )}
              </div>

              {metadataGroups.map((group) => {
                const rows = metadataRows.filter((r) => r.group === group);
                if (rows.length === 0) return null;
                return (
                  <div key={group} className="space-y-1.5">
                    <div
                      className="text-[11px] font-semibold uppercase tracking-wider px-1"
                      style={{ color: accentColor }}
                    >
                      {group} ({rows.length})
                    </div>
                    <dl className="vesper-glass-subtle divide-y divide-slate-200/60 dark:divide-white/[0.06] rounded-2xl px-3 text-xs">
                      {rows.map((row, idx) => (
                        <div key={`${group}-${row.label}-${idx}`} className="flex items-start justify-between gap-3 py-2">
                          <dt className="text-slate-500 dark:text-zinc-400 shrink-0">{row.label}</dt>
                          <dd
                            className={`text-right text-slate-800 dark:text-zinc-200 break-all ${
                              row.mono ? 'font-mono text-[11px] tabular-nums' : ''
                            }`}
                          >
                            {row.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => onEditTags(track)}
              className="vesper-glass-subtle w-full min-h-[42px] rounded-xl text-xs font-semibold text-slate-900 dark:text-zinc-100 hover:bg-white/80 dark:hover:bg-white/[0.12] transition-colors"
            >
              Edit Audio Tags
            </button>
          </div>
        )}
      </div>
      </div>

      {/* (i) Audio & Track Controls Modal */}
      {controlsModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="np-controls-modal-title"
          data-testid="np-info-controls-modal"
          onClick={() => setControlsModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 px-4 py-6 backdrop-blur-md"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="vesper-glass relative flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-3 border-b border-slate-200/70 dark:border-white/[0.08] px-5 py-4">
              <div className="min-w-0">
                <h2
                  id="np-controls-modal-title"
                  className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-zinc-50 truncate"
                >
                  Audio & Track Controls
                </h2>
                <p className="truncate font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                  {track.title} · {formatTrackSpec(track)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setControlsModalOpen(false)}
                aria-label="Close audio and track controls"
                className="vesper-glass-subtle flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-700 dark:text-zinc-200 hover:opacity-85"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Modal Scrollable Controls Body */}
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-5">
              {/* 1. Hardware DAC Volume (only when USB DAC is physically attached) */}
              {usbDacConnected && onSetVolumeStep ? (
                <div className="vesper-glass-subtle rounded-2xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-zinc-100">
                      <Volume2 className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                      <span>Hardware DAC Volume</span>
                    </span>
                    <span className="font-mono tabular-nums text-slate-600 dark:text-zinc-300">
                      {dac.volumeStep}% ({dac.currentDb} dB)
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => onSetVolumeStep(Math.max(0, dac.volumeStep - 1))}
                      aria-label="Decrease volume by 1 step"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white/60 dark:bg-white/[0.06] text-slate-700 dark:text-zinc-200"
                    >
                      <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <input
                      id="np-modal-hw-volume"
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      aria-label="Hardware DAC volume"
                      value={dac.volumeStep}
                      onChange={(e) => onSetVolumeStep(Number(e.target.value))}
                      className="vesper-slider flex-1 min-w-0"
                    />
                    <button
                      type="button"
                      onClick={() => onSetVolumeStep(Math.min(100, dac.volumeStep + 1))}
                      aria-label="Increase volume by 1 step"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white/60 dark:bg-white/[0.06] text-slate-700 dark:text-zinc-200"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="vesper-glass-subtle flex items-center justify-between gap-3 rounded-2xl p-3.5 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-zinc-100">
                    <Volume2 className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                    <span>System Output Volume</span>
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-zinc-400 text-right">
                    Controlled by phone volume buttons (connect USB DAC for 100-step UAC hardware control)
                  </span>
                </div>
              )}

              {/* 2. Output DAC, USB Probe, Pure Bit-Perfect & EQ */}
              <div className="vesper-glass-subtle rounded-2xl p-3.5 space-y-2.5">
                <div className="text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  Output Route & Signal Processing
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setControlsModalOpen(false);
                      onOpenDacPanel();
                    }}
                    title={routeSummary}
                    className="inline-flex min-h-[36px] max-w-full items-center gap-2 rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-white/65 dark:bg-white/[0.06] px-3 py-1.5 font-mono text-xs text-slate-800 dark:text-zinc-100 overflow-hidden"
                  >
                    <Usb className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                    <span className="truncate">
                      {dac.name}
                      {usbDacConnected && dac.usbExclusiveMode ? ' · USB Exclusive' : ''}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onConnectUsbDac}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-white/65 dark:bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200"
                  >
                    <span>USB Probe</span>
                  </button>

                  <button
                    type="button"
                    onClick={onTogglePureMode}
                    style={
                      dsp.pureMode
                        ? isMaterial
                          ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)', borderColor: 'var(--mat-border-strong)' }
                          : { backgroundColor: `${accentColor}28`, borderColor: `${accentColor}77`, color: accentColor }
                        : undefined
                    }
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200/80 dark:border-white/[0.1] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200"
                  >
                    <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{dsp.pureMode ? 'Pure Bit-Perfect' : 'DSP Active'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setControlsModalOpen(false);
                      onOpenEqualizerPanel();
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-white/65 dark:bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200"
                  >
                    <span>Open 10-Band EQ</span>
                  </button>
                </div>
              </div>

              {/* 3. Playback Mode */}
              <div className="vesper-glass-subtle rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  <span className="inline-flex items-center gap-1.5">
                    {renderModeIcon('h-3.5 w-3.5')}
                    <span>Play Mode</span>
                  </span>
                  <span className="font-mono text-[11px]" style={{ color: accentColor }}>
                    {activeModeObj.label}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {PLAY_MODES.map((m) => {
                    const active = repeatMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onSelectRepeatMode(m.id)}
                        aria-pressed={active}
                        style={
                          active
                            ? isMaterial
                              ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                              : { backgroundColor: accentColor, color: accentInkColor }
                            : undefined
                        }
                        className={`min-h-[34px] rounded-xl px-3 text-xs font-semibold transition-colors ${
                          active
                            ? ''
                            : 'bg-white/65 dark:bg-white/[0.06] text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
                        }`}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 4. Playback Speed */}
              <div className="vesper-glass-subtle rounded-2xl p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-zinc-100">
                    <Gauge className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                    <span>Playback Speed</span>
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {SPEED_PRESETS.map((spd) => {
                      const active = Math.abs(dsp.playbackSpeed - spd) < 0.02;
                      return (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => onChangePlaybackSpeed(spd)}
                          style={
                            active
                              ? isMaterial
                                ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                                : { backgroundColor: accentColor, color: accentInkColor }
                              : undefined
                          }
                          className={`min-h-[30px] rounded-lg px-2.5 font-mono text-xs font-semibold ${
                            active
                              ? ''
                              : 'bg-white/65 dark:bg-white/[0.06] text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
                          }`}
                        >
                          {spd}x
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <label htmlFor="np-speed-slider" className="text-[11px] text-slate-500 dark:text-zinc-400 shrink-0">
                    Fine
                  </label>
                  <input
                    id="np-speed-slider"
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.05}
                    value={dsp.playbackSpeed}
                    onChange={(e) => onChangePlaybackSpeed(Number(e.target.value))}
                    className="vesper-slider flex-1 min-w-0"
                  />
                  <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-zinc-300 w-12 text-right">
                    {dsp.playbackSpeed.toFixed(2)}x
                  </span>
                </div>
              </div>

              {/* 5. Sleep Timer with Gentle Fade-Out */}
              <div className="vesper-glass-subtle rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                    <span>Sleep Timer</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums" style={{ color: accentColor }}>
                    {sleepLabel}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[null, 10, 15, 30, 45, 60].map((mins) => {
                    const active =
                      !librarySettings.sleepAfterCurrentTrack &&
                      librarySettings.sleepTimerMinutes === mins;
                    return (
                      <button
                        key={String(mins)}
                        type="button"
                        onClick={() =>
                          onUpdateSleepTimer({
                            sleepTimerMinutes: mins,
                            sleepAfterCurrentTrack: false,
                          })
                        }
                        style={
                          active
                            ? isMaterial
                              ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                              : { backgroundColor: accentColor, color: accentInkColor }
                            : undefined
                        }
                        className={`min-h-[34px] rounded-xl px-2.5 font-mono text-xs font-semibold ${
                          active
                            ? ''
                            : 'bg-white/65 dark:bg-white/[0.06] text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
                        }`}
                      >
                        {mins === null ? 'Off' : `${mins}m`}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSleepTimer({
                        sleepAfterCurrentTrack: !librarySettings.sleepAfterCurrentTrack,
                      })
                    }
                    style={
                      librarySettings.sleepAfterCurrentTrack
                        ? isMaterial
                          ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                          : { backgroundColor: accentColor, color: accentInkColor }
                        : undefined
                    }
                    className={`min-h-[34px] rounded-xl px-3 text-xs font-semibold ${
                      librarySettings.sleepAfterCurrentTrack
                        ? ''
                        : 'bg-white/65 dark:bg-white/[0.06] text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
                    }`}
                  >
                    After Track
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/60 dark:border-white/[0.06] pt-2">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-zinc-300">
                    Gentle Fade-Out
                  </span>
                  <div className="flex items-center gap-1.5">
                    {([0, 15, 30] as const).map((fadeSec) => {
                      const currentFade = librarySettings.sleepFadeOutSec ?? 15;
                      const active = currentFade === fadeSec;
                      return (
                        <button
                          key={fadeSec}
                          type="button"
                          onClick={() => onUpdateSleepTimer({ sleepFadeOutSec: fadeSec })}
                          style={
                            active
                              ? isMaterial
                                ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                                : { backgroundColor: accentColor, color: accentInkColor }
                              : undefined
                          }
                          className={`min-h-[28px] rounded-lg px-2.5 font-mono text-[11px] font-semibold ${
                            active
                              ? ''
                              : 'bg-white/65 dark:bg-white/[0.06] text-slate-600 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
                          }`}
                        >
                          {fadeSec === 0 ? 'Instant' : `${fadeSec}s`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 6. Live Spectrum Visualizer */}
              <SpectrumCanvas
                isPlaying={isPlaying}
                currentTimeSec={effectiveTimeSec}
                accentColor={accentColor}
                accentInkColor={accentInkColor}
                isBitPerfect={isBitPerfectActive}
                mode={visualizerMode}
                onChangeMode={onChangeVisualizerMode}
              />

              {/* 7. A-B Loop */}
              <div className="vesper-glass-subtle flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs">
                <div className="font-semibold text-slate-800 dark:text-zinc-100">
                  A-B Loop{' '}
                  <span className="ml-2 font-mono font-normal tabular-nums text-slate-500 dark:text-zinc-400">
                    {abRepeat.aSec !== null ? `A ${formatDuration(abRepeat.aSec)}` : 'A --:--'}
                    {' · '}
                    {abRepeat.bSec !== null ? `B ${formatDuration(abRepeat.bSec)}` : 'B --:--'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSetAbPoint('A')}
                    style={
                      abRepeat.aSec !== null
                        ? isMaterial
                          ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                          : { backgroundColor: accentColor, color: accentInkColor }
                        : undefined
                    }
                    className={`min-h-[32px] rounded-lg px-3 font-mono text-xs font-semibold ${
                      abRepeat.aSec !== null
                        ? ''
                        : 'bg-white/65 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-200 border border-slate-200/80 dark:border-white/[0.08]'
                    }`}
                  >
                    Set A
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetAbPoint('B')}
                    style={
                      abRepeat.bSec !== null
                        ? isMaterial
                          ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                          : { backgroundColor: accentColor, color: accentInkColor }
                        : undefined
                    }
                    className={`min-h-[32px] rounded-lg px-3 font-mono text-xs font-semibold ${
                      abRepeat.bSec !== null
                        ? ''
                        : 'bg-white/65 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-200 border border-slate-200/80 dark:border-white/[0.08]'
                    }`}
                  >
                    Set B
                  </button>
                  {(abRepeat.aSec !== null || abRepeat.bSec !== null) && (
                    <button
                      type="button"
                      onClick={() => onSetAbPoint('clear')}
                      aria-label="Clear A-B loop"
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-white/40 dark:hover:bg-white/[0.1]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              {/* 8. Track Rating & Full Info / Tag Shortcuts */}
              <div className="vesper-glass-subtle flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
                <div className="flex items-center gap-1" aria-label="Track rating">
                  <span className="text-xs font-semibold text-slate-800 dark:text-zinc-100 mr-1.5">
                    Rating
                  </span>
                  {[1, 2, 3, 4, 5].map((star) => {
                    const filled = (track.rating ?? 0) >= star;
                    return (
                      <button
                        key={star}
                        type="button"
                        onClick={() => onRateTrack(track.id, star)}
                        aria-label={`Rate ${star} out of 5 stars`}
                        className="p-1 rounded-md hover:bg-white/20 dark:hover:bg-white/[0.08]"
                      >
                        <Star
                          className={`h-4 w-4 ${
                            filled ? 'fill-current' : 'text-slate-300 dark:text-zinc-600'
                          }`}
                          style={filled ? { color: accentColor } : undefined}
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSideTab('tags');
                      setControlsModalOpen(false);
                    }}
                    className="min-h-[34px] rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-white/65 dark:bg-white/[0.06] px-3 text-xs font-semibold text-slate-800 dark:text-zinc-100"
                  >
                    File Info
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setControlsModalOpen(false);
                      onEditTags(track);
                    }}
                    style={
                      isMaterial
                        ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                        : { backgroundColor: accentColor, color: accentInkColor }
                    }
                    className="min-h-[34px] rounded-xl px-3 text-xs font-semibold hover:opacity-90"
                  >
                    Edit Tags
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
