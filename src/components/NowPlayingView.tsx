import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bookmark,
  Clock,
  Disc3,
  FileCode2,
  FolderSync,
  Gauge,
  Globe,
  History,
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
} from '../core/libraryEngine';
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
  onUpdateSleepTimer: (patch: Pick<Partial<LibrarySettings>, 'sleepTimerMinutes' | 'sleepAfterCurrentTrack'>) => void;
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
  onBack: () => void;
}

type SideTab = 'lyrics' | 'queue' | 'recent' | 'tags';
type DockDrawer = 'mode' | 'speed' | 'sleep' | 'visualizer' | 'ab' | null;

const PLAY_MODES: { id: RepeatMode; label: string; shortLabel: string }[] = [
  { id: 'folder', label: 'Folder Next', shortLabel: 'Folder' },
  { id: 'all', label: 'Play All', shortLabel: 'All' },
  { id: 'one', label: 'Repeat One', shortLabel: '1x' },
  { id: 'once', label: 'Play Once', shortLabel: 'Once' },
  { id: 'off', label: 'Stop End', shortLabel: 'End' },
];

const SPEED_PRESETS = [0.75, 1.0, 1.25, 1.5, 2.0];

const VIZ_SHORT_LABEL: Record<VisualizerMode, string> = {
  bars: 'Bars',
  waveform: 'Wave',
  halo: 'Halo',
  vu: 'VU',
};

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
  onBack,
}: NowPlayingViewProps) {
  const [sideTab, setSideTab] = useState<SideTab>('lyrics');
  const [activeDrawer, setActiveDrawer] = useState<DockDrawer>(null);
  const [showArtworkLyrics, setShowArtworkLyrics] = useState(false);
  const [isIdleLyricsFocus, setIsIdleLyricsFocus] = useState(false);

  const artworkScrollRef = useRef<HTMLDivElement | null>(null);
  const artworkActiveLineRef = useRef<HTMLButtonElement | null>(null);
  const sideScrollRef = useRef<HTMLDivElement | null>(null);
  const sideActiveLineRef = useRef<HTMLButtonElement | null>(null);

  const artworkUserPauseRef = useRef(0);
  const sideUserPauseRef = useRef(0);

  const [liveTimeSec, setLiveTimeSec] = useState(currentTimeSec);
  const [scrubSec, setScrubSec] = useState<number | null>(null);
  const isScrubbingRef = useRef(false);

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
  }, [track?.id]);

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
  const plainLyricsText = track.plainLyrics?.trim() || (lyrics.length === 0 ? track.lrcLyrics.trim() : '');

  const toggleDrawer = (drawer: Exclude<DockDrawer, null>) => {
    setActiveDrawer((prev) => (prev === drawer ? null : drawer));
  };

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

  const sleepLabel = librarySettings.sleepAfterCurrentTrack
    ? 'Track'
    : librarySettings.sleepTimerMinutes
    ? `${librarySettings.sleepTimerMinutes}m`
    : 'Off';

  const isFullScreenCover = librarySettings.coverArtStyle === 'fullscreen';
  const coverFadeStopPct = Math.max(15, Math.min(90, librarySettings.coverFadePct));
  const isCompactDockHidden =
    librarySettings.compactPlayerWithLyrics && (showArtworkLyrics || isIdleLyricsFocus);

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
      {/* Pure Distraction-Free Player Header: Back Icon Only */}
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

        {onSetVolumeStep && (
          <div className="vesper-glass-subtle flex items-center gap-2.5 rounded-full px-3.5 py-1.5 min-w-0 w-48 sm:w-64">
            <Volume2 className="h-4 w-4 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
            <label htmlFor="np-hw-volume" className="sr-only">
              Hardware DAC volume
            </label>
            <input
              id="np-hw-volume"
              type="range"
              min={0}
              max={100}
              step={1}
              value={dac.volumeStep}
              onChange={(e) => onSetVolumeStep(Number(e.target.value))}
              className="vesper-slider flex-1 min-w-0"
            />
            <span className="font-mono text-[11px] tabular-nums text-slate-700 dark:text-zinc-200 shrink-0">
              {dac.volumeStep}%
            </span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
      {/* Minimalistic Frosted Glass Hero Stage (Left 7 cols) */}
      <div className="vesper-glass relative overflow-hidden min-w-0 lg:col-span-7 rounded-3xl p-4 sm:p-6 md:p-8 space-y-4 sm:space-y-6">
        {isFullScreenCover ? (
          <div className="relative -mx-4 -mt-4 sm:-mx-6 sm:-mt-6 md:-mx-8 md:-mt-8 h-72 sm:h-80 overflow-hidden bg-zinc-950">
            <button
              type="button"
              onClick={() => setShowArtworkLyrics((v) => !v)}
              aria-pressed={showArtworkLyrics}
              aria-label={
                showArtworkLyrics
                  ? 'Show album artwork'
                  : 'Tap album art to view synced lyrics'
              }
              className="group relative block h-full w-full text-left focus:outline-none"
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
              {!showArtworkLyrics && (
                <div className="pointer-events-none absolute bottom-3 right-4 inline-flex items-center gap-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15 px-3 py-1.5 text-[11px] font-medium text-white/95">
                  <Mic2 className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                  <span>Tap for Lyrics</span>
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
                onClick={() => setShowArtworkLyrics((v) => !v)}
                aria-pressed={showArtworkLyrics}
                aria-label={
                  showArtworkLyrics
                    ? 'Show album artwork'
                    : 'Tap album art to view synced lyrics'
                }
                className="group relative block h-full w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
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
                {!showArtworkLyrics && (
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 via-black/35 to-transparent px-3 py-2.5 text-[11px] font-medium text-white/90">
                    <span className="inline-flex items-center gap-1.5">
                      <Mic2 className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                      <span>Tap for Lyrics</span>
                    </span>
                    {lyrics.length > 0 && (
                      <span className="font-mono text-[10px] opacity-80">Lyrics</span>
                    )}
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
          <div
            className={`min-w-0 w-full flex-1 text-center ${
              isFullScreenCover ? 'sm:text-left' : 'sm:text-left'
            } space-y-2`}
          >
            <div className="font-mono text-xs font-medium" style={{ color: accentColor }}>
              {isBitPerfectActive
                ? dac.usbExclusiveMode
                  ? 'USB Exclusive · Pure Bit-Perfect'
                  : 'Pure Bit-Perfect Signal Path'
                : 'HiBy-Class DSP Engine'}
              {dsp.playbackSpeed !== 1 ? ` · ${dsp.playbackSpeed.toFixed(2)}x` : ''}
            </div>

            <h1 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50 text-balance">
              {track.title}
            </h1>

            <p className="text-sm text-slate-600 dark:text-zinc-300 truncate">
              {track.artist} · {track.album} ({track.year})
            </p>

            <div className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400">
              {formatTrackSpec(track)}
              {track.channels ? ` · ${track.channels}ch` : ''}
            </div>

            {/* Subtle Star Rating */}
            <div className="flex items-center justify-center sm:justify-start gap-0.5 pt-0.5" aria-label="Track rating">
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
                      className={`h-3.5 w-3.5 ${
                        filled ? 'fill-current' : 'text-slate-300 dark:text-zinc-600'
                      }`}
                      style={filled ? { color: accentColor } : undefined}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>

            {/* Frosted Glass DAC & DSP Quick Bar */}
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1.5 min-w-0 w-full">
              <button
                type="button"
                onClick={onOpenDacPanel}
                title={routeSummary}
                className="vesper-glass-subtle inline-flex min-h-[38px] max-w-full items-center gap-2 rounded-xl px-3 py-1.5 font-mono text-xs text-slate-800 dark:text-zinc-100 hover:bg-white/80 dark:hover:bg-white/[0.1] transition-colors overflow-hidden"
              >
                <Usb className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                <span className="truncate">
                  {dac.name}
                  {dac.usbExclusiveMode ? ' · USB Exclusive' : ''}
                </span>
              </button>

              <button
                type="button"
                onClick={onConnectUsbDac}
                title="Detect or connect USB DAC"
                className="vesper-glass-subtle inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-white/80 dark:hover:bg-white/[0.1] whitespace-nowrap transition-colors"
              >
                <span>USB Probe</span>
              </button>

              <button
                type="button"
                onClick={onTogglePureMode}
                style={
                  dsp.pureMode
                    ? { backgroundColor: `${accentColor}28`, borderColor: `${accentColor}77`, color: accentColor }
                    : undefined
                }
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  dsp.pureMode
                    ? ''
                    : 'vesper-glass-subtle text-slate-700 dark:text-zinc-300'
                }`}
              >
                <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{dsp.pureMode ? 'Pure' : 'DSP'}</span>
              </button>

              <button
                type="button"
                onClick={onOpenEqualizerPanel}
                className="vesper-glass-subtle inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-white/80 dark:hover:bg-white/[0.1] whitespace-nowrap transition-colors"
              >
                <span>EQ</span>
              </button>
            </div>
          </div>
        </div>

        {/* High-Precision Seek Scrubber (safe for dragging all the way to 0:00) */}
        <div className="space-y-1.5">
          <label htmlFor="now-playing-seek" className="sr-only">
            Track playback position
          </label>
          <input
            id="now-playing-seek"
            type="range"
            min={0}
            max={track.durationSec}
            step={0.1}
            value={Math.min(effectiveTimeSec, track.durationSec)}
            onPointerDown={() => {
              isScrubbingRef.current = true;
            }}
            onTouchStart={() => {
              isScrubbingRef.current = true;
            }}
            onChange={(e) => {
              const val = Number(e.target.value);
              if (isScrubbingRef.current) {
                setScrubSec(val);
              } else {
                setLiveTimeSec(val);
                onSeek(val);
              }
            }}
            onPointerUp={(e) => {
              if (isScrubbingRef.current) {
                commitScrub(Number((e.currentTarget as HTMLInputElement).value));
              }
            }}
            onPointerCancel={() => {
              isScrubbingRef.current = false;
              setScrubSec(null);
            }}
            onTouchEnd={(e) => {
              if (isScrubbingRef.current) {
                commitScrub(Number((e.currentTarget as HTMLInputElement).value));
              }
            }}
            className="vesper-slider w-full"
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
            style={{ backgroundColor: accentColor, color: accentInkColor }}
            className="flex h-16 w-16 items-center justify-center rounded-full shadow-xl transition-transform hover:opacity-95 active:scale-95"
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

        {/* Frosted Compact Icon Dock for Mode, Speed, Sleep, Visualizer, A-B */}
        {!isCompactDockHidden && (
        <div className="space-y-3">
          <div className="vesper-glass-subtle grid grid-cols-5 gap-1.5 rounded-2xl p-1.5">
            <button
              type="button"
              onClick={() => toggleDrawer('mode')}
              aria-expanded={activeDrawer === 'mode'}
              style={activeDrawer === 'mode' ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
              className={`flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-medium transition-colors ${
                activeDrawer === 'mode'
                  ? 'shadow-sm'
                  : 'text-slate-600 dark:text-zinc-300 hover:bg-white/60 dark:hover:bg-white/[0.08]'
              }`}
            >
              {renderModeIcon('h-4 w-4')}
              <span className="truncate max-w-full">{activeModeObj.shortLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => toggleDrawer('speed')}
              aria-expanded={activeDrawer === 'speed'}
              style={
                activeDrawer === 'speed'
                  ? { backgroundColor: accentColor, color: accentInkColor }
                  : dsp.playbackSpeed !== 1
                  ? { color: accentColor }
                  : undefined
              }
              className={`flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-medium transition-colors ${
                activeDrawer === 'speed'
                  ? 'shadow-sm'
                  : 'text-slate-600 dark:text-zinc-300 hover:bg-white/60 dark:hover:bg-white/[0.08]'
              }`}
            >
              <Gauge className="h-4 w-4" aria-hidden="true" />
              <span className="font-mono tabular-nums">{dsp.playbackSpeed.toFixed(2)}x</span>
            </button>

            <button
              type="button"
              onClick={() => toggleDrawer('sleep')}
              aria-expanded={activeDrawer === 'sleep'}
              style={
                activeDrawer === 'sleep'
                  ? { backgroundColor: accentColor, color: accentInkColor }
                  : librarySettings.sleepTimerMinutes !== null || librarySettings.sleepAfterCurrentTrack
                  ? { color: accentColor }
                  : undefined
              }
              className={`flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-medium transition-colors ${
                activeDrawer === 'sleep'
                  ? 'shadow-sm'
                  : 'text-slate-600 dark:text-zinc-300 hover:bg-white/60 dark:hover:bg-white/[0.08]'
              }`}
            >
              <Clock className="h-4 w-4" aria-hidden="true" />
              <span>{sleepLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => toggleDrawer('visualizer')}
              aria-expanded={activeDrawer === 'visualizer'}
              style={activeDrawer === 'visualizer' ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
              className={`flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-medium transition-colors ${
                activeDrawer === 'visualizer'
                  ? 'shadow-sm'
                  : 'text-slate-600 dark:text-zinc-300 hover:bg-white/60 dark:hover:bg-white/[0.08]'
              }`}
            >
              <Activity className="h-4 w-4" aria-hidden="true" />
              <span>{VIZ_SHORT_LABEL[visualizerMode]}</span>
            </button>

            <button
              type="button"
              onClick={() => toggleDrawer('ab')}
              aria-expanded={activeDrawer === 'ab'}
              style={
                activeDrawer === 'ab'
                  ? { backgroundColor: accentColor, color: accentInkColor }
                  : abRepeat.aSec !== null || abRepeat.bSec !== null
                  ? { color: accentColor }
                  : undefined
              }
              className={`flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-medium transition-colors ${
                activeDrawer === 'ab'
                  ? 'shadow-sm'
                  : 'text-slate-600 dark:text-zinc-300 hover:bg-white/60 dark:hover:bg-white/[0.08]'
              }`}
            >
              <Repeat className="h-4 w-4" aria-hidden="true" />
              <span className="font-mono">
                {abRepeat.aSec !== null && abRepeat.bSec !== null ? 'A-B On' : 'A-B'}
              </span>
            </button>
          </div>

          {/* Single Clean Expandable Glass Drawer Tray */}
          {activeDrawer === 'mode' && (
            <div className="vesper-glass-subtle rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-zinc-300">
                <span>Playback Mode</span>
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
                      style={active ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
                      className={`min-h-[36px] rounded-xl px-3 text-xs font-semibold transition-colors ${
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
          )}

          {activeDrawer === 'speed' && (
            <div className="vesper-glass-subtle rounded-2xl p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                  Playback Speed
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {SPEED_PRESETS.map((spd) => {
                    const active = Math.abs(dsp.playbackSpeed - spd) < 0.02;
                    return (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => onChangePlaybackSpeed(spd)}
                        style={active ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
                        className={`min-h-[32px] rounded-lg px-2.5 font-mono text-xs font-semibold ${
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
          )}

          {activeDrawer === 'sleep' && (
            <div className="vesper-glass-subtle rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-zinc-300">
                <span>Sleep Timer</span>
                <span className="font-mono text-[11px]" style={{ color: accentColor }}>
                  {librarySettings.sleepAfterCurrentTrack
                    ? 'Stop After Current Track'
                    : librarySettings.sleepTimerMinutes
                    ? `${librarySettings.sleepTimerMinutes} minutes`
                    : 'Disabled'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[null, 15, 30, 60].map((mins) => {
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
                      style={active ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
                      className={`min-h-[36px] rounded-xl px-3 font-mono text-xs font-semibold ${
                        active
                          ? ''
                          : 'bg-white/65 dark:bg-white/[0.06] text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
                      }`}
                    >
                      {mins === null ? 'Off' : `${mins} min`}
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
                      ? { backgroundColor: accentColor, color: accentInkColor }
                      : undefined
                  }
                  className={`min-h-[36px] rounded-xl px-3 text-xs font-semibold ${
                    librarySettings.sleepAfterCurrentTrack
                      ? ''
                      : 'bg-white/65 dark:bg-white/[0.06] text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
                  }`}
                >
                  Stop After Track
                </button>
              </div>
            </div>
          )}

          {activeDrawer === 'visualizer' && (
            <SpectrumCanvas
              isPlaying={isPlaying}
              currentTimeSec={effectiveTimeSec}
              accentColor={accentColor}
              accentInkColor={accentInkColor}
              isBitPerfect={isBitPerfectActive}
              mode={visualizerMode}
              onChangeMode={onChangeVisualizerMode}
            />
          )}

          {activeDrawer === 'ab' && (
            <div className="vesper-glass-subtle flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs">
              <div className="font-medium text-slate-700 dark:text-zinc-300">
                A-B Loop{' '}
                <span className="ml-2 font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                  {abRepeat.aSec !== null ? `A ${formatDuration(abRepeat.aSec)}` : 'A --:--'}
                  {' · '}
                  {abRepeat.bSec !== null ? `B ${formatDuration(abRepeat.bSec)}` : 'B --:--'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSetAbPoint('A')}
                  style={abRepeat.aSec !== null ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
                  className={`min-h-[34px] rounded-lg px-3 font-mono text-xs font-semibold ${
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
                  style={abRepeat.bSec !== null ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
                  className={`min-h-[34px] rounded-lg px-3 font-mono text-xs font-semibold ${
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
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-white/40 dark:hover:bg-white/[0.1]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Embedded CUE Sheet Chapters */}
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
    </section>
  );
}
