import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowLeft,
  Check,
  FolderSync,
  Globe,
  Info,
  LayoutGrid,
  ListMusic,
  Lock,
  MessageSquareQuote,
  Mic2,
  MoreHorizontal,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Star,
  StopCircle,
  Volume1,
  Volume2,
  X,
} from 'lucide-react';
import {
  getSystemAudioEffectsInfo,
  hasNativePlaybackEngine,
  openSystemAudioEffectsPanel,
} from '../core/androidBridge';
import type { ArtworkPalette } from '../core/artworkColors';
import {
  canTapCoverForLyrics,
  formatDuration,
  getActiveLyricIndex,
  getLyricLineVisualState,
  parseLrc,
  resolveLyricsAnimationStyle,
  shouldScrollMarqueeTitle,
} from '../core/libraryEngine';
import { PLAYER_LAYOUT_OPTIONS } from '../core/seedLibrary';
import { getAppStyleDescriptor } from '../core/themeStyles';
import type {
  AmbientSoundClarity,
  AmbientSoundMode,
  DacDeviceProfile,
  DspSettings,
  LibrarySettings,
  PlayerLayout,
  RepeatMode,
  Track,
  TrackBookmark,
  VisualizerMode,
} from '../core/types';
import { vesperAudio } from '../playback/audioEngine';
import { AlbumCover } from './AlbumCover';
import { AudioInfoSheet, getTrackQualityLabel } from './AudioInfoSheet';
import { LyricsSyncEditorModal } from './LyricsSyncEditorModal';
import { PlayerInfoSheet, type InfoModalTab } from './PlayerInfoSheet';
import { ShareCardModal } from './ShareCardModal';
import { SpectrumCanvas } from './SpectrumCanvas';
import { UsbHqBadge } from './UsbHqBadge';
import { WaveformSeekbar } from './WaveformSeekbar';

function LosslessWaveGlyph({ className = 'h-3 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M2 7c1.6-4.2 3.2-4.2 4.8 0s3.2 4.2 4.8 0 3.2-4.2 4.8 0 3.2 4.2 4.8 0" />
      <path d="M2 10.2c1.6-4.2 3.2-4.2 4.8 0s3.2 4.2 4.8 0 3.2-4.2 4.8 0 3.2 4.2 4.8 0" opacity="0.6" />
    </svg>
  );
}

function AppleRewindGlyph({ className = 'h-9 w-11' }: { className?: string }) {
  return (
    <svg viewBox="0 0 42 26" fill="currentColor" className={className} aria-hidden="true">
      <path d="M20.2 3.6c0-1.3-1.4-2.1-2.5-1.4L2.4 11.6c-1 .6-1 2.2 0 2.8l15.3 9.4c1.1.7 2.5-.1 2.5-1.4V3.6z" />
      <path d="M39.2 3.6c0-1.3-1.4-2.1-2.5-1.4L21.4 11.6c-1 .6-1 2.2 0 2.8l15.3 9.4c1.1.7 2.5-.1 2.5-1.4V3.6z" />
    </svg>
  );
}

function AppleFastForwardGlyph({ className = 'h-9 w-11' }: { className?: string }) {
  return (
    <svg viewBox="0 0 42 26" fill="currentColor" className={className} aria-hidden="true">
      <path d="M2.8 3.6c0-1.3 1.4-2.1 2.5-1.4l15.3 9.4c1 .6 1 2.2 0 2.8L5.3 23.8c-1.1.7-2.5-.1-2.5-1.4V3.6z" />
      <path d="M21.8 3.6c0-1.3 1.4-2.1 2.5-1.4l15.3 9.4c1 .6 1 2.2 0 2.8L24.3 23.8c-1.1.7-2.5-.1-2.5-1.4V3.6z" />
    </svg>
  );
}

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
  playerLayout?: PlayerLayout;
  artPalette?: ArtworkPalette;
  isFetchingOnlineLyrics: boolean;
  onlineLookupError: string | null;
  accentColor: string;
  accentInkColor: string;
  onChangePlayerLayout?: (layout: PlayerLayout) => void;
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
  onReorderQueue?: (fromIndex: number, toIndex: number) => void;
  onRemoveQueueItem: (index: number) => void;
  onEditTags: (track: Track) => void;
  onSaveLrc?: (trackId: string, lrcText: string) => void;
  onSaveAndEmbedLrc?: (trackId: string, lrcText: string) => Promise<void>;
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
  onCutRingtone?: (track: Track) => void;
  onOpenAbxTest?: () => void;
  trackBookmarks?: Record<string, TrackBookmark[]>;
  onAddBookmark?: (trackId: string, timeSec: number, label?: string) => void;
  onDeleteBookmark?: (trackId: string, bookmarkId: string) => void;
  onSaveQueueAsPlaylist?: (name: string) => void;
  onStartRadio?: (track: Track) => void;
  onStartMoodMix?: (mode: import('../core/types').MoodMixMode, seedTrack?: Track | null) => void;
  activeMoodMixMode?: import('../core/types').MoodMixMode | null;
  onToggleVocalRemover?: () => void;
  onOpenPocketGuard?: () => void;
  onUpdateAmbientSound?: (
    patch: {
      ambientSoundMode?: AmbientSoundMode;
      ambientSoundVolumePct?: number;
      ambientSoundClarity?: AmbientSoundClarity;
    }
  ) => void;
  onUpdateDsp?: (patch: Partial<DspSettings>) => void;
  usbDacConnected?: boolean;
  onBack: () => void;
}

const PLAY_MODES: { id: RepeatMode; label: string }[] = [
  { id: 'folder', label: 'Folder Next' },
  { id: 'all', label: 'Play All' },
  { id: 'one', label: 'Repeat One' },
  { id: 'once', label: 'Play Once' },
  { id: 'off', label: 'Stop End' },
];

function scrollContainerToElement(
  container: HTMLDivElement | null,
  child: HTMLElement | null,
  smooth = true
) {
  if (!container || !child) return;
  const cRect = container.getBoundingClientRect();
  const eRect = child.getBoundingClientRect();
  const targetTop =
    container.scrollTop +
    (eRect.top - cRect.top) -
    container.clientHeight / 2 +
    child.clientHeight / 2;
  container.scrollTo({
    top: Math.max(0, targetTop),
    behavior: smooth ? 'smooth' : 'auto',
  });
}

export const NowPlayingView = memo(function NowPlayingView({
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
  playerLayout = 'immersive-blur',
  artPalette,
  isFetchingOnlineLyrics,
  onlineLookupError,
  accentColor,
  accentInkColor,
  onChangePlayerLayout,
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
  onReorderQueue,
  onRemoveQueueItem,
  onEditTags,
  onSaveLrc,
  onSaveAndEmbedLrc,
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
  onCutRingtone,
  onOpenAbxTest,
  trackBookmarks,
  onAddBookmark,
  onDeleteBookmark,
  onSaveQueueAsPlaylist,
  onStartRadio,
  onStartMoodMix,
  activeMoodMixMode = null,
  onToggleVocalRemover,
  onOpenPocketGuard,
  onUpdateAmbientSound,
  onUpdateDsp,
  usbDacConnected = false,
  onBack,
}: NowPlayingViewProps) {
  const [controlsModalOpen, setControlsModalOpen] = useState(false);
  const [controlsInitialTab, setControlsInitialTab] = useState<InfoModalTab>('controls');
  const [audioInfoOpen, setAudioInfoOpen] = useState(false);
  const [localVolPct, setLocalVolPct] = useState<number>(dac.volumeStep ?? 55);
  const [syncEditorOpen, setSyncEditorOpen] = useState(false);
  const [shareCardOpen, setShareCardOpen] = useState(false);
  const [layoutPickerOpen, setLayoutPickerOpen] = useState(false);
  const [showArtworkLyrics, setShowArtworkLyrics] = useState(false);
  const [showTotalDuration, setShowTotalDuration] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('vesper-show-total-duration') === '1';
    } catch {
      return false;
    }
  });
  const toggleShowTotalDuration = () => {
    setShowTotalDuration((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('vesper-show-total-duration', next ? '1' : '0');
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  };
  const [systemEqNotice, setSystemEqNotice] = useState<string | null>(null);
  const verticalTouchRef = useRef<{ x: number; y: number } | null>(null);
  const [marqueeState, setMarqueeState] = useState<{
    scrolling: boolean;
    shiftPx: number;
    durationSec: number;
  }>({
    scrolling: false,
    shiftPx: 0,
    durationSec: 9,
  });

  const appStyle = librarySettings.theme.appStyle;
  const isMinimalUi = Boolean(librarySettings.theme.minimalUi);
  const styleDescriptor = getAppStyleDescriptor(appStyle);
  const isMaterial = appStyle === 'material';
  const isGlassTheme = appStyle === 'mornye' || appStyle === 'midnight-matcha';
  const isMeshWaveBackdrop = librarySettings.theme.backgroundStyle === 'mesh-wave';
  const isBoxyTheme = appStyle === 'obsidian-studio' || appStyle === 'walkman-retro';
  const palettePrimary = artPalette?.primary || track?.dominantColor || accentColor;
  const paletteSecondary = artPalette?.secondary || accentColor;

  const artworkScrollRef = useRef<HTMLDivElement | null>(null);
  const artworkActiveLineRef = useRef<HTMLButtonElement | null>(null);
  const titleContainerRef = useRef<HTMLDivElement | null>(null);
  const titleInnerRef = useRef<HTMLHeadingElement | null>(null);
  const artworkUserPauseRef = useRef(0);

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

  useEffect(() => {
    if (!isScrubbingRef.current) {
      setLiveTimeSec(currentTimeSec);
    }
  }, [currentTimeSec, track?.id]);

  useEffect(() => {
    if (typeof dac.volumeStep === 'number' && Number.isFinite(dac.volumeStep)) {
      setLocalVolPct(Math.max(0, Math.min(100, dac.volumeStep)));
    }
  }, [dac.volumeStep]);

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

  const allowCoverLyrics = canTapCoverForLyrics(playerLayout, librarySettings.tapCoverForLyrics);
  const showHeaderLayoutButton = Boolean(librarySettings.showPlayerLayoutButton);

  useEffect(() => {
    setShowArtworkLyrics(false);
    isScrubbingRef.current = false;
    setScrubSec(null);
    setSwipeOffsetPx(0);
  }, [track?.id]);

  useEffect(() => {
    if (!allowCoverLyrics) {
      setShowArtworkLyrics(false);
    }
  }, [allowCoverLyrics, playerLayout]);

  useEffect(() => {
    if (!showHeaderLayoutButton) {
      setLayoutPickerOpen(false);
    }
  }, [showHeaderLayoutButton]);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!systemEqNotice) return;
    const t = window.setTimeout(() => setSystemEqNotice(null), 3200);
    return () => window.clearTimeout(t);
  }, [systemEqNotice]);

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
  }, [track?.id, track?.title, playerLayout]);

  const smoothLyricScroll =
    resolveLyricsAnimationStyle(librarySettings.lyricsAnimationStyle) !== 'instant';

  useEffect(() => {
    if (!showArtworkLyrics || activeLyricIdx < 0) return;
    if (Date.now() < artworkUserPauseRef.current) return;
    scrollContainerToElement(artworkScrollRef.current, artworkActiveLineRef.current, smoothLyricScroll);
  }, [showArtworkLyrics, activeLyricIdx, smoothLyricScroll]);

  if (!track) {
    return (
      <section className="flex min-h-[100dvh] w-full flex-col justify-between p-4 sm:p-6">
        <div className="flex items-center">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            data-testid="player-back-button"
            className="vesper-glass-subtle flex h-11 w-11 items-center justify-center rounded-full text-slate-800 dark:text-zinc-100 hover:opacity-85 transition-opacity"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="vesper-glass mx-auto max-w-md rounded-3xl p-10 text-center">
          <p className="text-sm text-slate-500 dark:text-zinc-400">
            Select a track from your Library to begin playback.
          </p>
        </div>
        <div />
      </section>
    );
  }

  const isBitPerfectActive = dac.bitPerfectEnabled && dsp.pureMode;
  const plainLyricsText =
    track.plainLyrics?.trim() || (lyrics.length === 0 ? track.lrcLyrics?.trim() ?? '' : '');

  const cycleNextMode = () => {
    const idx = PLAY_MODES.findIndex((m) => m.id === repeatMode);
    const next = PLAY_MODES[(idx + 1) % PLAY_MODES.length];
    onSelectRepeatMode(next.id);
  };

  const renderModeIcon = (sizeClass = 'h-5 w-5') => {
    if (repeatMode === 'one') return <Repeat1 className={sizeClass} aria-hidden="true" />;
    if (repeatMode === 'folder') return <FolderSync className={sizeClass} aria-hidden="true" />;
    if (repeatMode === 'once') return <StopCircle className={sizeClass} aria-hidden="true" />;
    return <Repeat className={sizeClass} aria-hidden="true" />;
  };

  const activeModeObj = PLAY_MODES.find((m) => m.id === repeatMode) ?? PLAY_MODES[1];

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
    if (!allowCoverLyrics) {
      return;
    }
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

  const trackSampleRateStr = `${track.sampleRateHz >= 1000000 ? `${(track.sampleRateHz / 1000000).toFixed(2)} MHz` : `${Number.isInteger(track.sampleRateHz / 1000) ? track.sampleRateHz / 1000 : (track.sampleRateHz / 1000).toFixed(1)} kHz`}`;
  const specLine = `${track.codec} · ${track.codec === 'DSD' ? '1-bit' : `${track.bitDepth}bit`} · ${trackSampleRateStr}${track.channels ? ` · ${track.channels}ch` : ''}`;
  const routeLine = isBitPerfectActive
    ? usbDacConnected && dac.usbExclusiveMode
      ? 'USB Exclusive · Bit-Perfect'
      : 'Pure Bit-Perfect'
    : dsp.equalizerEngine === 'system'
    ? 'Phone System EQ'
    : 'Studio DSP';

  const handleControlCardTapToDismissLyrics = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!showArtworkLyrics) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, select, textarea, a, [role="slider"], #now-playing-seek')) {
      return;
    }
    setShowArtworkLyrics(false);
  };

  const renderLyricsOverlay = (compact = false, posterStage = false) => {
    if (!allowCoverLyrics || !showArtworkLyrics) return null;
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className={
          posterStage
            ? 'relative z-20 flex h-full w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-white/15 px-5 py-3 text-white shadow-2xl'
            : `absolute inset-0 z-20 flex flex-col text-white ${compact ? 'px-3 py-2.5' : 'px-4 py-3 sm:px-5 sm:py-4'}`
        }
        style={{
          background: `linear-gradient(165deg, rgba(12,14,22,0.74) 0%, ${track.dominantColor}44 52%, rgba(10,12,18,0.92) 100%)`,
          backdropFilter: isMaterial ? undefined : 'blur(10px)',
        }}
        data-testid="artwork-lyrics-overlay"
      >
        <div
          ref={artworkScrollRef}
          onWheel={() => {
            artworkUserPauseRef.current = Date.now() + 3000;
          }}
          onTouchMove={() => {
            artworkUserPauseRef.current = Date.now() + 3000;
          }}
          className="spotify-lyrics-mask min-h-0 flex-1 overflow-y-auto py-3 pr-1 space-y-2"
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
                  className={`vesper-lyric-line block w-full text-left rounded-lg px-1.5 py-0.5 font-display ${
                    compact ? 'text-xs sm:text-sm' : 'text-sm sm:text-base'
                  } leading-snug ${isActive ? 'font-bold text-white' : 'font-medium text-white'}`}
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
            <div className="whitespace-pre-line text-xs sm:text-sm leading-relaxed text-white/90 px-1">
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
    );
  };

  const renderInteractiveCoverButton = (
    containerClass: string,
    imageClass = '',
    showHintStrip = true
  ) => (
    <div className={`relative overflow-hidden ${containerClass}`}>
      <button
        type="button"
        onPointerDown={handleCoverPointerDown}
        onPointerMove={handleCoverPointerMove}
        onPointerUp={handleCoverPointerUp}
        onPointerCancel={handleCoverPointerCancel}
        onClick={handleCoverActivate}
        aria-pressed={allowCoverLyrics ? showArtworkLyrics : undefined}
        aria-label={
          !allowCoverLyrics
            ? 'Double-tap to play or pause, swipe left or right to skip track'
            : showArtworkLyrics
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
          } ${imageClass}`}
        />
        {Math.abs(swipeOffsetPx) > 18 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45 text-xs font-semibold text-white">
            {swipeOffsetPx < 0 ? 'Next Track →' : '← Prev Track'}
          </div>
        )}
        {showHintStrip && !isMinimalUi && allowCoverLyrics && !showArtworkLyrics && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/75 via-black/30 to-transparent px-3 py-2 text-[11px] font-medium text-white/90">
            <span className="inline-flex items-center gap-1.5">
              <Mic2 className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
              <span>Tap Lyrics · 2x Play</span>
            </span>
            <span className="font-mono text-[10px] opacity-80">Swipe</span>
          </div>
        )}
      </button>
      {renderLyricsOverlay(false)}
    </div>
  );

  const renderMarqueeTitle = (alignClass = 'text-center', sizeClass = 'text-2xl sm:text-3xl', forceWhite = false) => (
    <div ref={titleContainerRef} className={`w-full overflow-hidden ${alignClass}`}>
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
        className={`vesper-marquee-track inline-block min-w-full whitespace-nowrap font-display ${sizeClass} font-bold tracking-tight ${
          forceWhite ? 'text-white' : 'text-slate-900 dark:text-zinc-50'
        }`}
      >
        {track.title}
      </h1>
    </div>
  );

  const renderWaveformScrubber = (forceLightLabels = false, compact = false) => (
    <div className={`${compact ? 'space-y-1' : 'space-y-1.5'} w-full`}>
      <WaveformSeekbar
        track={track}
        durationSec={track.durationSec}
        currentTimeSec={effectiveTimeSec}
        accentColor={accentColor}
        abRepeat={abRepeat}
        compact={compact}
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
      <div
        className={`flex items-center justify-between font-mono ${
          compact ? 'text-[11px]' : 'text-xs'
        } tabular-nums ${
          forceLightLabels ? 'text-white/75' : 'text-slate-500 dark:text-zinc-400'
        }`}
      >
        <span>{formatDuration(effectiveTimeSec)}</span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleShowTotalDuration();
          }}
          aria-label={
            showTotalDuration
              ? `Total duration ${formatDuration(track.durationSec)}. Tap to show remaining time.`
              : `Remaining time ${formatDuration(Math.max(0, track.durationSec - effectiveTimeSec))}. Tap to show total duration.`
          }
          title={showTotalDuration ? 'Tap for remaining time' : 'Tap for total duration'}
          data-testid="np-duration-toggle"
          className="cursor-pointer rounded px-1 -mr-1 text-right transition-opacity hover:opacity-80 active:opacity-60"
        >
          {showTotalDuration
            ? formatDuration(track.durationSec)
            : `-${formatDuration(Math.max(0, track.durationSec - effectiveTimeSec))}`}
        </button>
      </div>
    </div>
  );

  const renderTransportRow = (
    variant: 'center' | 'spread' | 'editorial' | 'deck' | 'compact' = 'center',
    forceWhiteIcons = false
  ) => {
    const iconIdleColor = forceWhiteIcons
      ? 'text-white/85 hover:bg-white/15'
      : 'text-slate-700 dark:text-zinc-100 hover:bg-slate-900/5 dark:hover:bg-white/[0.08]';
    const subIdleColor = forceWhiteIcons
      ? 'text-white/75 hover:bg-white/15'
      : 'text-slate-500 dark:text-zinc-300 hover:bg-slate-900/5 dark:hover:bg-white/[0.08]';

    const playButtonShape = isBoxyTheme
      ? 'rounded-xl'
      : isMaterial
      ? isPlaying
        ? 'rounded-full'
        : 'rounded-[22px]'
      : appStyle === 'nordic-paper'
      ? 'rounded-2xl'
      : 'rounded-full';
    const playButtonStyle: CSSProperties = isMaterial
      ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
      : isGlassTheme
      ? ({ '--vesper-btn-tint': accentColor, color: accentInkColor } as CSSProperties)
      : { backgroundColor: accentColor, color: accentInkColor };

    const activePillStyle = (isActive: boolean): CSSProperties | undefined => {
      if (!isActive) return undefined;
      if (isMaterial) {
        return { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' };
      }
      if (isGlassTheme) {
        return { '--vesper-btn-tint': accentColor } as CSSProperties;
      }
      return { color: accentColor, backgroundColor: `${accentColor}26` };
    };

    const liquidControlSurface = isGlassTheme
      ? `vesper-liquid-btn ${forceWhiteIcons ? 'text-white' : 'text-slate-900 dark:text-white'}`
      : '';
    const liquidSecondarySurface = isGlassTheme
      ? `vesper-liquid-btn ${forceWhiteIcons ? 'text-white/90' : 'text-slate-700 dark:text-zinc-100'}`
      : '';

    if (variant === 'editorial') {
      return (
        <div className="flex items-center justify-between gap-3 w-full">
          <div className="flex items-center gap-2 sm:gap-4">
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause playback' : 'Play track'}
              style={playButtonStyle}
              className={`flex h-16 w-20 items-center justify-center rounded-2xl transition-transform hover:opacity-95 active:scale-95 ${
                isMaterial
                  ? 'border border-[var(--mat-border)]'
                  : isGlassTheme
                  ? 'vesper-liquid-btn-accent'
                  : 'shadow-xl'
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
              onClick={onPrev}
              aria-label="Previous track"
              className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
                isGlassTheme ? liquidControlSurface : `rounded-xl ${iconIdleColor}`
              }`}
            >
              <SkipBack className="h-6 w-6 fill-current" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onNext}
              aria-label="Next track"
              className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
                isGlassTheme ? liquidControlSurface : `rounded-xl ${iconIdleColor}`
              }`}
            >
              <SkipForward className="h-6 w-6 fill-current" aria-hidden="true" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-label={shuffle ? 'Disable shuffle' : 'Enable shuffle'}
              aria-pressed={shuffle}
              data-active={shuffle ? 'true' : undefined}
              style={activePillStyle(shuffle)}
              className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
                isGlassTheme ? liquidSecondarySurface : `rounded-xl ${shuffle ? '' : subIdleColor}`
              }`}
            >
              <Shuffle className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={cycleNextMode}
              title={`Play Mode: ${activeModeObj.label}`}
              aria-label={`Cycle play mode (current: ${activeModeObj.label})`}
              data-active={repeatMode !== 'off' ? 'true' : undefined}
              style={activePillStyle(repeatMode !== 'off')}
              className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
                isGlassTheme ? liquidSecondarySurface : `rounded-xl ${repeatMode !== 'off' ? '' : subIdleColor}`
              }`}
            >
              {renderModeIcon('h-5 w-5')}
            </button>
          </div>
        </div>
      );
    }

    if (variant === 'deck') {
      return (
        <div className="grid grid-cols-5 gap-2 w-full">
          <button
            type="button"
            onClick={onToggleShuffle}
            aria-label={shuffle ? 'Disable shuffle' : 'Enable shuffle'}
            aria-pressed={shuffle}
            data-active={shuffle ? 'true' : undefined}
            style={
              shuffle
                ? isMaterial
                  ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                  : isGlassTheme
                  ? ({ '--vesper-btn-tint': accentColor } as CSSProperties)
                  : { color: accentColor, backgroundColor: `${accentColor}24`, borderColor: `${accentColor}66` }
                : undefined
            }
            className={`${
              isGlassTheme
                ? `vesper-liquid-btn ${shuffle ? '' : 'text-slate-700 dark:text-zinc-100'}`
                : 'vesper-glass-subtle'
            } flex h-12 items-center justify-center rounded-xl transition-colors`}
          >
            <Shuffle className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onPrev}
            aria-label="Previous track"
            className={`${
              isGlassTheme ? 'vesper-liquid-btn text-slate-900 dark:text-white' : 'vesper-glass-subtle text-slate-800 dark:text-zinc-100'
            } flex h-12 items-center justify-center rounded-xl hover:opacity-85 transition-opacity`}
          >
            <SkipBack className="h-5 w-5 fill-current" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause playback' : 'Play track'}
            style={playButtonStyle}
            className={`flex h-12 items-center justify-center rounded-xl font-semibold transition-transform active:scale-95 ${
              isGlassTheme ? 'vesper-liquid-btn-accent' : 'shadow-md'
            }`}
          >
            {isPlaying ? (
              <Pause className="h-5 w-5 fill-current" aria-hidden="true" />
            ) : (
              <Play className="h-5 w-5 fill-current ml-0.5" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={onNext}
            aria-label="Next track"
            className={`${
              isGlassTheme ? 'vesper-liquid-btn text-slate-900 dark:text-white' : 'vesper-glass-subtle text-slate-800 dark:text-zinc-100'
            } flex h-12 items-center justify-center rounded-xl hover:opacity-85 transition-opacity`}
          >
            <SkipForward className="h-5 w-5 fill-current" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={cycleNextMode}
            title={`Play Mode: ${activeModeObj.label}`}
            aria-label={`Cycle play mode (current: ${activeModeObj.label})`}
            data-active={repeatMode !== 'off' ? 'true' : undefined}
            style={
              repeatMode !== 'off'
                ? isMaterial
                  ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                  : isGlassTheme
                  ? ({ '--vesper-btn-tint': accentColor } as CSSProperties)
                  : { color: accentColor, backgroundColor: `${accentColor}24`, borderColor: `${accentColor}66` }
                : undefined
            }
            className={`${
              isGlassTheme
                ? `vesper-liquid-btn ${repeatMode !== 'off' ? '' : 'text-slate-700 dark:text-zinc-100'}`
                : 'vesper-glass-subtle'
            } flex h-12 items-center justify-center rounded-xl transition-colors`}
          >
            {renderModeIcon('h-4 w-4')}
          </button>
        </div>
      );
    }

    if (variant === 'compact') {
      return (
        <div className="flex items-center justify-between gap-1.5 w-full">
          <button
            type="button"
            onClick={onToggleShuffle}
            aria-label={shuffle ? 'Disable shuffle' : 'Enable shuffle'}
            aria-pressed={shuffle}
            data-active={shuffle ? 'true' : undefined}
            style={activePillStyle(shuffle)}
            className={`flex h-9 w-9 items-center justify-center transition-colors ${
              isGlassTheme ? `rounded-full ${liquidSecondarySurface}` : `rounded-xl ${shuffle ? '' : subIdleColor}`
            }`}
          >
            <Shuffle className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onPrev}
            aria-label="Previous track"
            className={`flex h-10 w-10 items-center justify-center transition-colors ${
              isGlassTheme ? `rounded-full ${liquidControlSurface}` : `rounded-xl ${iconIdleColor}`
            }`}
          >
            <SkipBack className="h-5 w-5 fill-current" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause playback' : 'Play track'}
            style={playButtonStyle}
            className={`flex h-12 w-12 items-center justify-center ${playButtonShape} transition-transform hover:opacity-95 active:scale-95 ${
              isMaterial
                ? 'border border-[var(--mat-border)]'
                : isGlassTheme
                ? 'vesper-liquid-btn-accent'
                : 'shadow-lg'
            }`}
          >
            {isPlaying ? (
              <Pause className="h-5 w-5 fill-current" aria-hidden="true" />
            ) : (
              <Play className="h-5 w-5 fill-current ml-0.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            aria-label="Next track"
            className={`flex h-10 w-10 items-center justify-center transition-colors ${
              isGlassTheme ? `rounded-full ${liquidControlSurface}` : `rounded-xl ${iconIdleColor}`
            }`}
          >
            <SkipForward className="h-5 w-5 fill-current" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={cycleNextMode}
            title={`Play Mode: ${activeModeObj.label}`}
            aria-label={`Cycle play mode (current: ${activeModeObj.label})`}
            data-active={repeatMode !== 'off' ? 'true' : undefined}
            style={activePillStyle(repeatMode !== 'off')}
            className={`flex h-9 w-9 items-center justify-center transition-colors ${
              isGlassTheme ? `rounded-full ${liquidSecondarySurface}` : `rounded-xl ${repeatMode !== 'off' ? '' : subIdleColor}`
            }`}
          >
            {renderModeIcon('h-4 w-4')}
          </button>
        </div>
      );
    }

    return (
      <div
        className={`flex items-center w-full ${
          variant === 'spread' ? 'justify-between gap-2' : 'justify-center gap-3 sm:gap-6'
        }`}
      >
        <button
          type="button"
          onClick={onToggleShuffle}
          aria-label={shuffle ? 'Disable shuffle' : 'Enable shuffle'}
          aria-pressed={shuffle}
          data-active={shuffle ? 'true' : undefined}
          style={activePillStyle(shuffle)}
          className={`flex h-11 w-11 items-center justify-center transition-colors ${
            isGlassTheme ? `rounded-full ${liquidSecondarySurface}` : `rounded-xl ${shuffle ? '' : subIdleColor}`
          }`}
        >
          <Shuffle className="h-5 w-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onPrev}
          aria-label="Previous track"
          className={`flex h-12 w-12 items-center justify-center transition-colors ${
            isGlassTheme ? `rounded-full ${liquidControlSurface}` : `rounded-xl ${iconIdleColor}`
          }`}
        >
          <SkipBack className="h-6 w-6 fill-current" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause playback' : 'Play track'}
          style={playButtonStyle}
          className={`flex h-16 w-16 items-center justify-center ${playButtonShape} transition-transform hover:opacity-95 active:scale-95 ${
            isMaterial
              ? 'border border-[var(--mat-border)]'
              : isGlassTheme
              ? 'vesper-liquid-btn-accent'
              : 'shadow-xl'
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
          className={`flex h-12 w-12 items-center justify-center transition-colors ${
            isGlassTheme ? `rounded-full ${liquidControlSurface}` : `rounded-xl ${iconIdleColor}`
          }`}
        >
          <SkipForward className="h-6 w-6 fill-current" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={cycleNextMode}
          title={`Play Mode: ${activeModeObj.label}`}
          aria-label={`Cycle play mode (current: ${activeModeObj.label})`}
          data-active={repeatMode !== 'off' ? 'true' : undefined}
          style={activePillStyle(repeatMode !== 'off')}
          className={`flex h-11 w-11 items-center justify-center transition-colors ${
            isGlassTheme ? `rounded-full ${liquidSecondarySurface}` : `rounded-xl ${repeatMode !== 'off' ? '' : subIdleColor}`
          }`}
        >
          {renderModeIcon('h-5 w-5')}
        </button>
      </div>
    );
  };

  const activeLayoutOption =
    PLAYER_LAYOUT_OPTIONS.find((o) => o.id === playerLayout) ?? PLAYER_LAYOUT_OPTIONS[0];
  const isPosterDarkHeader = playerLayout === 'full-bleed-poster';

  const headerPillBtnClass = isPosterDarkHeader
    ? 'vesper-liquid-btn text-white'
    : isMaterial
    ? 'bg-[var(--mat-card-alt)] border border-[var(--mat-border)] text-slate-900 dark:text-zinc-100'
    : isGlassTheme
    ? 'vesper-liquid-btn text-slate-900 dark:text-white'
    : 'vesper-glass-subtle text-slate-800 dark:text-zinc-100';

  const topHeaderBar = (
    <header className="relative z-30 flex items-center justify-between gap-3 px-4 sm:px-6 pt-3 sm:pt-4">
      <button
        type="button"
        onClick={onBack}
        aria-label="Back"
        data-testid="player-back-button"
        className={`flex h-11 w-11 items-center justify-center rounded-full transition-opacity hover:opacity-85 ${headerPillBtnClass}`}
      >
        <ArrowLeft className="h-5 w-5" aria-hidden="true" />
      </button>

      <div className="flex items-center gap-2">
        {!isMinimalUi && (
          <UsbHqBadge
            dac={dac}
            dsp={dsp}
            track={track}
            usbDacConnected={usbDacConnected}
            accentColor={accentColor}
            onClick={onOpenDacPanel}
          />
        )}

        {showHeaderLayoutButton && onChangePlayerLayout && (
          <button
            type="button"
            onClick={() => setLayoutPickerOpen((v) => !v)}
            aria-label={`Switch player interface (${activeLayoutOption.name})`}
            aria-expanded={layoutPickerOpen}
            title={`Player Interface: ${activeLayoutOption.name}`}
            className={`flex h-11 items-center gap-2 rounded-full px-3.5 text-xs font-semibold transition-opacity hover:opacity-85 ${headerPillBtnClass}`}
          >
            <LayoutGrid
              className="h-4 w-4 shrink-0"
              style={!isGlassTheme && !isPosterDarkHeader ? { color: accentColor } : undefined}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{activeLayoutOption.name}</span>
          </button>
        )}

        {!isMinimalUi && onOpenPocketGuard && (
          <button
            type="button"
            onClick={onOpenPocketGuard}
            aria-label="Lock screen in pocket touch guard"
            title="Pocket Touch Guard"
            className={`flex h-11 w-11 items-center justify-center rounded-full transition-opacity hover:opacity-85 ${headerPillBtnClass}`}
          >
            <Lock
              className="h-4 w-4"
              style={!isGlassTheme && !isPosterDarkHeader ? { color: accentColor } : undefined}
              aria-hidden="true"
            />
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            const opened = openSystemAudioEffectsPanel();
            if (!opened) {
              setSystemEqNotice(
                hasNativePlaybackEngine()
                  ? 'Could not launch phone equalizer; opened Verspor Equalizer instead.'
                  : 'Phone EQ (Vivo DeepField / Dolby) launches on Android device — opening App EQ in preview.'
              );
              onOpenEqualizerPanel();
            }
          }}
          aria-label="Open Phone System Equalizer"
          data-testid="np-system-eq-button"
          title={getSystemAudioEffectsInfo()?.panelTitle ?? 'Phone System EQ'}
          className={`flex h-11 w-11 items-center justify-center rounded-full transition-opacity hover:opacity-85 ${headerPillBtnClass}`}
        >
          <Sliders
            className="h-4 w-4"
            style={!isGlassTheme && !isPosterDarkHeader ? { color: accentColor } : undefined}
            aria-hidden="true"
          />
        </button>

        {!isMinimalUi && (
          <button
            type="button"
            onClick={() => setShareCardOpen(true)}
            aria-label="Create lyric and track poster share card"
            title="Share Poster Card"
            className={`flex h-11 w-11 items-center justify-center rounded-full transition-opacity hover:opacity-85 ${headerPillBtnClass}`}
          >
            <Share2
              className="h-4 w-4"
              style={!isGlassTheme && !isPosterDarkHeader ? { color: accentColor } : undefined}
              aria-hidden="true"
            />
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setControlsInitialTab('controls');
            setControlsModalOpen(true);
          }}
          aria-label="Audio and track controls"
          data-testid="np-info-controls-button"
          title="Controls, Lyrics, Queue, Recent & Track Info"
          className={`flex h-11 w-11 items-center justify-center rounded-full transition-opacity hover:opacity-85 ${headerPillBtnClass}`}
        >
          <Info
            className="h-5 w-5"
            style={!isGlassTheme && !isPosterDarkHeader ? { color: accentColor } : undefined}
            aria-hidden="true"
          />
        </button>
      </div>
      {systemEqNotice && (
        <div className="vesper-glass vesper-glass-floating pointer-events-none absolute top-full left-1/2 mt-2 -translate-x-1/2 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[11px] font-medium text-slate-900 dark:text-zinc-100">
          {systemEqNotice}
        </div>
      )}
    </header>
  );

  const layoutQuickDock = showHeaderLayoutButton && layoutPickerOpen && onChangePlayerLayout && (
    <div className="relative z-30 mx-4 sm:mx-6 mt-2">
      <div className="vesper-glass vesper-glass-modal rounded-2xl p-2.5 shadow-xl text-slate-900 dark:text-zinc-100">
        <div className="flex items-center justify-between px-1.5 pb-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
            Select Player Interface ({styleDescriptor.label})
          </span>
          <button
            type="button"
            onClick={() => setLayoutPickerOpen(false)}
            aria-label="Close layout switcher"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-black/5 dark:hover:bg-white/[0.08]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {PLAYER_LAYOUT_OPTIONS.map((opt) => {
            const active = playerLayout === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangePlayerLayout(opt.id)}
                style={
                  active
                    ? isMaterial
                      ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                      : { backgroundColor: accentColor, color: accentInkColor }
                    : undefined
                }
                className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors ${
                  active
                    ? ''
                    : 'bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-slate-700 dark:text-zinc-200 border border-slate-200/80 dark:border-white/[0.08]'
                }`}
              >
                {active && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{opt.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  const renderLayoutBody = () => {
    switch (playerLayout) {
      case 'full-bleed-poster': {
        return (
          <div className="relative flex-1 flex flex-col justify-between min-h-0">
            {/* Full-bleed edge-to-edge poster canvas behind top & center */}
            <div className="absolute inset-0 z-0 overflow-hidden">
              <button
                type="button"
                onPointerDown={handleCoverPointerDown}
                onPointerMove={handleCoverPointerMove}
                onPointerUp={handleCoverPointerUp}
                onPointerCancel={handleCoverPointerCancel}
                onClick={handleCoverActivate}
                aria-pressed={allowCoverLyrics ? showArtworkLyrics : undefined}
                aria-label={
                  allowCoverLyrics
                    ? 'Tap for lyrics, double-tap to play or pause, swipe left or right to skip track'
                    : 'Double-tap to play or pause, swipe left or right to skip track'
                }
                style={
                  swipeOffsetPx !== 0
                    ? { transform: `translateX(${swipeOffsetPx}px)`, transition: 'none' }
                    : { transform: 'translateX(0px)', transition: 'transform 220ms ease-out' }
                }
                className="relative block h-full w-full touch-pan-y text-left focus:outline-none"
              >
                <AlbumCover
                  artUrl={track.artUrl}
                  title={track.album}
                  dominantColor={track.dominantColor}
                  size="lg"
                  className={`h-full w-full rounded-none shadow-none transition-transform duration-700 ${
                    showArtworkLyrics ? 'scale-105 opacity-30' : isPlaying ? 'scale-[1.03]' : ''
                  }`}
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background: isMaterial
                      ? 'linear-gradient(to bottom, rgba(0,0,0,0.42) 0%, rgba(0,0,0,0.08) 28%, rgba(0,0,0,0.52) 64%, var(--mat-bg) 96%)'
                      : 'linear-gradient(to bottom, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.10) 28%, rgba(8,10,16,0.72) 66%, rgba(8,10,16,0.96) 100%)',
                  }}
                />
                {Math.abs(swipeOffsetPx) > 18 && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35 text-xs font-semibold text-white">
                    {swipeOffsetPx < 0 ? 'Next Track →' : '← Previous Track'}
                  </div>
                )}
              </button>
            </div>

            {topHeaderBar}
            {layoutQuickDock}

            {/* Bounded Middle Poster Stage (hosts inline lyrics strictly clear of top header & bottom console) */}
            <div
              className={`relative z-10 flex-1 min-h-[150px] flex items-stretch justify-center px-5 sm:px-8 py-2.5 overflow-hidden ${
                allowCoverLyrics && showArtworkLyrics ? 'max-h-[46dvh]' : 'pointer-events-none'
              }`}
            >
              {renderLyricsOverlay(false, true)}
            </div>

            {/* Anchored Bottom Edge Poster Console */}
            <div className="relative z-20 mx-auto w-full max-w-2xl px-5 sm:px-8 pb-6 sm:pb-8 space-y-5">
              <div className="space-y-1.5 text-left">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="font-mono text-xs font-semibold truncate"
                    style={{ color: accentColor }}
                  >
                    {routeLine}
                  </span>
                  {!isMinimalUi && allowCoverLyrics && !showArtworkLyrics && (
                    <span className="font-mono text-[11px] text-white/65 shrink-0">
                      Tap Cover Lyrics · 2x Play
                    </span>
                  )}
                </div>
                {renderMarqueeTitle('text-left', 'text-3xl sm:text-4xl', !isMaterial)}
                <p
                  className={`text-sm sm:text-base truncate ${
                    isMaterial ? 'text-slate-600 dark:text-zinc-300' : 'text-white/80'
                  }`}
                >
                  {track.artist} · {track.album} ({track.year})
                </p>
                <div
                  className={`font-mono text-xs tabular-nums truncate ${
                    isMaterial ? 'text-slate-500 dark:text-zinc-400' : 'text-white/60'
                  }`}
                >
                  {specLine}
                </div>
              </div>

              <div
                onClick={handleControlCardTapToDismissLyrics}
                className={
                  isMaterial
                    ? 'rounded-3xl p-4 border border-[var(--mat-border)] space-y-4'
                    : 'vesper-glass-dark rounded-3xl border p-4 sm:p-5 space-y-4'
                }
                style={isMaterial ? { backgroundColor: 'var(--mat-card)' } : undefined}
              >
                {renderWaveformScrubber(!isMaterial)}
                {renderTransportRow('center', !isMaterial)}
              </div>
            </div>
          </div>
        );
      }

      case 'vinyl-turntable': {
        return (
          <div className="flex-1 flex flex-col justify-between min-h-0">
            {topHeaderBar}
            {layoutQuickDock}

            <div className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-5 py-4 gap-6 sm:gap-8">
              {/* Turntable Plinth */}
              <div
                className={`relative flex items-center justify-center p-6 sm:p-8 ${
                  isMaterial
                    ? 'rounded-[32px] border border-[var(--mat-border)]'
                    : 'vesper-glass rounded-[32px]'
                }`}
                style={isMaterial ? { backgroundColor: 'var(--mat-card)' } : undefined}
              >
                {/* Pivoting Analog Tonearm (top-right corner) */}
                <svg
                  viewBox="0 0 120 120"
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-2 -top-2 z-20 h-28 w-28 sm:h-32 sm:w-32 transition-transform duration-700 ease-out"
                  style={{
                    transformOrigin: '86px 26px',
                    transform: isPlaying ? 'rotate(0deg)' : 'rotate(-24deg)',
                  }}
                >
                  <circle cx="86" cy="26" r="14" fill="#27272a" stroke="rgba(255,255,255,0.22)" strokeWidth="2" />
                  <circle cx="86" cy="26" r="6" fill={accentColor} />
                  <path
                    d="M 86 26 L 62 72 L 42 96"
                    fill="none"
                    stroke="rgba(228,228,231,0.9)"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <rect x="33" y="92" width="14" height="8" rx="2" transform="rotate(-38 40 96)" fill={accentColor} />
                </svg>

                {/* Spinning Grooved Vinyl Record */}
                <div
                  className="relative flex h-60 w-60 sm:h-72 sm:w-72 items-center justify-center rounded-full shadow-2xl"
                  style={{
                    background: `radial-gradient(circle, #18181b 28%, #09090b 32%, #18181b 36%, #09090b 44%, #18181b 52%, #09090b 62%, #18181b 72%, #09090b 84%, ${palettePrimary}55 100%)`,
                    boxShadow: isMaterial
                      ? '0 20px 50px -15px rgba(0,0,0,0.45)'
                      : `0 0 55px -16px ${palettePrimary}aa, 0 22px 50px -15px rgba(0,0,0,0.7)`,
                  }}
                >
                  <div
                    className="vesper-spin-vinyl relative h-36 w-36 sm:h-44 sm:w-44 overflow-hidden rounded-full ring-4 ring-black/60"
                    style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}
                  >
                    <button
                      type="button"
                      onPointerDown={handleCoverPointerDown}
                      onPointerMove={handleCoverPointerMove}
                      onPointerUp={handleCoverPointerUp}
                      onPointerCancel={handleCoverPointerCancel}
                      onClick={handleCoverActivate}
                      aria-label={
                        allowCoverLyrics
                          ? 'Tap vinyl label for lyrics, double-tap to play or pause, swipe to skip track'
                          : 'Double-tap to play or pause, swipe to skip track'
                      }
                      className="block h-full w-full focus:outline-none"
                    >
                      <AlbumCover
                        artUrl={track.artUrl}
                        title={track.album}
                        dominantColor={track.dominantColor}
                        size="lg"
                        className="h-full w-full rounded-full"
                      />
                    </button>
                  </div>
                  {/* Center Spindle */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute h-5 w-5 rounded-full border-2 border-white/60 shadow-inner"
                    style={{
                      backgroundColor: isMaterial ? 'var(--mat-container)' : '#18181b',
                    }}
                  />
                  {renderLyricsOverlay(true)}
                </div>
              </div>

              {/* Track Info & Turntable Deck Controls */}
              <div className="w-full space-y-4 text-center">
                <div className="space-y-1">
                  <div className="font-mono text-xs font-semibold" style={{ color: accentColor }}>
                    {routeLine}
                  </div>
                  {renderMarqueeTitle('text-center', 'text-2xl sm:text-3xl')}
                  <p className="text-sm text-slate-600 dark:text-zinc-300 truncate">
                    {track.artist} · {track.album}
                  </p>
                  <div className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400 truncate">
                    {specLine}
                  </div>
                </div>
                <div onClick={handleControlCardTapToDismissLyrics} className="space-y-4">
                  {renderWaveformScrubber(false)}
                  {renderTransportRow('center', false)}
                </div>
              </div>
            </div>
            <div className="pb-4" />
          </div>
        );
      }

      case 'editorial-cover': {
        return (
          <div className="flex-1 flex flex-col justify-between min-h-0">
            {topHeaderBar}
            {layoutQuickDock}

            <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-between px-6 sm:px-10 py-6 gap-6">
              {/* Top Asymmetric Cover + Route Spec */}
              <div className="flex items-end justify-between gap-4 pt-2">
                {renderInteractiveCoverButton(
                  'h-48 w-48 sm:h-60 sm:w-60 rounded-2xl shadow-xl ring-1 ring-black/10 dark:ring-white/15 bg-zinc-950',
                  '',
                  false
                )}
                <div className="hidden sm:flex flex-col items-end text-right font-mono text-xs text-slate-500 dark:text-zinc-400 space-y-1 pb-1">
                  <span className="font-semibold" style={{ color: accentColor }}>
                    {track.codec}
                  </span>
                  <span className="tabular-nums">
                    {track.codec === 'DSD' ? '1-bit' : `${track.bitDepth}bit`} / {trackSampleRateStr}
                  </span>
                  <span>{routeLine}</span>
                </div>
              </div>

              {/* Oversized Editorial Headline + Hairline Divider */}
              <div className="space-y-4">
                <div className="space-y-1.5 text-left">
                  <div className="font-mono text-[11px] uppercase tracking-widest text-slate-500 dark:text-zinc-400 sm:hidden">
                    {specLine}
                  </div>
                  {renderMarqueeTitle('text-left', 'text-3xl sm:text-5xl')}
                  <p className="font-display text-base sm:text-xl text-slate-600 dark:text-zinc-300 truncate">
                    {track.artist} — <span className="opacity-80">{track.album}</span>
                  </p>
                </div>

                <div
                  className="h-px w-full"
                  style={{
                    backgroundColor: isMaterial
                      ? 'var(--mat-border-strong)'
                      : 'rgba(148, 163, 184, 0.25)',
                  }}
                />

                <div onClick={handleControlCardTapToDismissLyrics} className="space-y-4 pt-1">
                  {renderWaveformScrubber(false)}
                  {renderTransportRow('editorial', false)}
                </div>
              </div>
            </div>
          </div>
        );
      }

      case 'compact-split': {
        return (
          <div className="flex-1 flex flex-col justify-between min-h-0">
            {topHeaderBar}
            {layoutQuickDock}

            <div className="mx-auto flex w-full max-w-3xl flex-1 items-center justify-center px-4 sm:px-6 py-2.5 sm:py-4">
              <div className="grid w-full grid-cols-1 md:grid-cols-12 gap-3.5 sm:gap-5 items-center">
                {/* Left / Top Zone: Compact Framed Artwork Showcase */}
                <div className="md:col-span-5 flex flex-col items-center">
                  <div
                    className={`w-full max-w-[205px] sm:max-w-[236px] p-2 sm:p-2.5 ${
                      isMaterial
                        ? 'rounded-2xl border border-[var(--mat-border)]'
                        : 'vesper-glass rounded-2xl'
                    }`}
                    style={isMaterial ? { backgroundColor: 'var(--mat-card)' } : undefined}
                  >
                    {renderInteractiveCoverButton(
                      'aspect-square w-full rounded-xl bg-zinc-950 ring-1 ring-white/10'
                    )}
                    <div className="mt-2 flex items-center justify-between px-0.5 font-mono text-[10px] text-slate-500 dark:text-zinc-400">
                      <span className="truncate">{track.album}</span>
                      <span className="tabular-nums shrink-0">{track.year}</span>
                    </div>
                  </div>
                </div>

                {/* Right / Bottom Zone: High-DPI Compact Transport Console */}
                <div className="md:col-span-7">
                  <div
                    onClick={handleControlCardTapToDismissLyrics}
                    className={`rounded-2xl p-3.5 sm:p-4 space-y-3 ${
                      isMaterial
                        ? 'border border-[var(--mat-border)]'
                        : 'vesper-glass'
                    }`}
                    style={isMaterial ? { backgroundColor: 'var(--mat-card-alt)' } : undefined}
                  >
                    <div className="space-y-0.5 text-left">
                      <div className="font-mono text-[11px] font-semibold" style={{ color: accentColor }}>
                        {routeLine}
                      </div>
                      {renderMarqueeTitle('text-left', 'text-lg sm:text-xl')}
                      <p className="text-xs text-slate-600 dark:text-zinc-300 truncate">
                        {track.artist}
                      </p>
                      <div className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-zinc-400">
                        {specLine}
                      </div>
                    </div>

                    {renderWaveformScrubber(false, true)}
                    {renderTransportRow('compact', false)}
                  </div>
                </div>
              </div>
            </div>
            <div className="pb-1.5" />
          </div>
        );
      }

      case 'retro-cassette': {
        return (
          <div className="flex-1 flex flex-col justify-between min-h-0">
            {topHeaderBar}
            {layoutQuickDock}

            <div className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-5 py-4 gap-6">
              {/* Custom Tactile Hi-Fi Cassette Shell */}
              <div
                className={`relative w-full max-w-md rounded-3xl p-4 sm:p-5 shadow-2xl ${
                  isMaterial
                    ? 'border-2 border-[var(--mat-border-strong)]'
                    : 'vesper-glass'
                }`}
                style={
                  isMaterial
                    ? { backgroundColor: 'var(--mat-card)' }
                    : {
                        boxShadow: `0 20px 55px -18px ${palettePrimary}80`,
                      }
                }
              >
                {/* Corner Screws */}
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 dark:text-zinc-500 pb-2 px-1">
                  <span>SIDE A · TYPE IV METAL</span>
                  <span style={{ color: accentColor }}>{track.codec}</span>
                </div>

                {/* Inner Tape Window & Album Art Label */}
                <div className="relative overflow-hidden rounded-2xl border border-slate-300/60 dark:border-white/[0.14] bg-zinc-950 p-3 space-y-3">
                  <button
                    type="button"
                    onPointerDown={handleCoverPointerDown}
                    onPointerMove={handleCoverPointerMove}
                    onPointerUp={handleCoverPointerUp}
                    onPointerCancel={handleCoverPointerCancel}
                    onClick={handleCoverActivate}
                    aria-label={
                      allowCoverLyrics
                        ? 'Tap cassette window for lyrics, double-tap to play or pause, swipe to skip track'
                        : 'Double-tap to play or pause, swipe to skip track'
                    }
                    className="relative flex items-center gap-3 w-full text-left rounded-xl overflow-hidden bg-white/[0.06] p-2 hover:bg-white/[0.09] transition-colors"
                  >
                    <AlbumCover
                      artUrl={track.artUrl}
                      title={track.album}
                      dominantColor={track.dominantColor}
                      size="md"
                      className="h-14 w-14 shrink-0 rounded-lg"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-display text-sm font-bold text-white truncate">
                        {track.title}
                      </div>
                      <div className="text-xs text-zinc-300 truncate">{track.artist}</div>
                      <div className="font-mono text-[10px] text-zinc-400 truncate mt-0.5">
                        {allowCoverLyrics ? 'Tap Lyrics · 2x Play · Swipe' : '2x Play · Swipe'}
                      </div>
                    </div>
                  </button>

                  {/* Dual Rotating Tape Reels Window */}
                  <div className="relative flex items-center justify-around rounded-xl bg-black/75 border border-white/10 py-4 px-4">
                    {[0, 1].map((reelIdx) => (
                      <div
                        key={reelIdx}
                        className="vesper-spin-reel relative flex h-16 w-16 items-center justify-center rounded-full border-4 border-zinc-700 bg-zinc-900"
                        style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}
                      >
                        <div
                          className="h-9 w-9 rounded-full border-2 border-dashed"
                          style={{ borderColor: accentColor }}
                        />
                        <div className="absolute h-3 w-3 rounded-full bg-white/80" />
                      </div>
                    ))}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-12 bottom-3 h-1 rounded-full opacity-50"
                      style={{ backgroundColor: accentColor }}
                    />
                  </div>

                  {renderLyricsOverlay(true)}
                </div>

                {/* Trapezoid Bottom Magnetic Head Bridge */}
                <div className="mx-auto mt-3 flex w-3/4 items-center justify-between rounded-t-xl border-x border-t border-slate-300/60 dark:border-white/[0.12] bg-slate-200/40 dark:bg-black/40 px-5 py-2 font-mono text-[10px] text-slate-500 dark:text-zinc-400">
                  <span>● CAPSTAN</span>
                  <span>{formatDuration(effectiveTimeSec)} / {formatDuration(track.durationSec)}</span>
                  <span>PINCH ●</span>
                </div>
              </div>

              <div className="w-full max-w-md space-y-4">
                <div className="text-center space-y-0.5">
                  {renderMarqueeTitle('text-center', 'text-xl sm:text-2xl')}
                  <div className="font-mono text-xs text-slate-500 dark:text-zinc-400 truncate">
                    {specLine} · {routeLine}
                  </div>
                </div>
                <div onClick={handleControlCardTapToDismissLyrics} className="space-y-4">
                  {renderWaveformScrubber(false)}
                  {renderTransportRow('deck', false)}
                </div>
              </div>
            </div>
            <div className="pb-4" />
          </div>
        );
      }

      case 'visualizer-hero': {
        return (
          <div className="flex-1 flex flex-col justify-between min-h-0">
            {topHeaderBar}
            {layoutQuickDock}

            <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-between px-5 sm:px-8 py-4 sm:py-6 gap-5">
              {/* Compact Header Row: Interactive Thumbnail Cover + Track Title */}
              <div className="flex items-center gap-4">
                {renderInteractiveCoverButton(
                  'h-20 w-20 sm:h-24 sm:w-24 shrink-0 rounded-2xl shadow-lg ring-1 ring-white/15 bg-zinc-950',
                  '',
                  false
                )}
                <div className="min-w-0 flex-1 space-y-1 text-left">
                  <div className="font-mono text-xs font-semibold truncate" style={{ color: accentColor }}>
                    {routeLine}
                  </div>
                  {renderMarqueeTitle('text-left', 'text-xl sm:text-2xl')}
                  <p className="text-sm text-slate-600 dark:text-zinc-300 truncate">
                    {track.artist} · {track.album}
                  </p>
                  <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-zinc-400 truncate">
                    {specLine}
                  </div>
                </div>
              </div>

              {/* Hero Live Spectrum Stage */}
              <div
                className={`rounded-3xl p-4 sm:p-5 ${
                  isMaterial
                    ? 'border border-[var(--mat-border)]'
                    : 'vesper-glass'
                }`}
                style={isMaterial ? { backgroundColor: 'var(--mat-card)' } : undefined}
              >
                <SpectrumCanvas
                  isPlaying={isPlaying}
                  currentTimeSec={effectiveTimeSec}
                  accentColor={accentColor}
                  accentInkColor={accentInkColor}
                  isBitPerfect={isBitPerfectActive}
                  mode={visualizerMode}
                  onChangeMode={onChangeVisualizerMode}
                  canvasHeightClass="h-44 sm:h-60"
                />
              </div>

              {/* Scrubber & Primary Transport */}
              <div onClick={handleControlCardTapToDismissLyrics} className="space-y-4 pb-2">
                {renderWaveformScrubber(false)}
                {renderTransportRow('center', false)}
              </div>
            </div>
          </div>
        );
      }

      case 'immersive-blur':
      default: {
        const qualityInfo = getTrackQualityLabel(track);
        const progressPct =
          track.durationSec > 0
            ? Math.max(0, Math.min(100, (effectiveTimeSec / track.durationSec) * 100))
            : 0;
        const remainingSec = Math.max(0, track.durationSec - effectiveTimeSec);
        const isStarred = (track.rating ?? 0) > 0;
        const coverScale = Math.max(0.65, Math.min(1, (librarySettings.coverSizePct ?? 100) / 100));
        const activeRouteLabel =
          usbDacConnected && dac.usbExclusiveMode && isBitPerfectActive
            ? 'USB Bit-Perfect'
            : isBitPerfectActive
            ? 'Bit-Perfect'
            : null;

        return (
          <div className="relative flex flex-1 flex-col justify-between min-h-[100dvh] px-6 sm:px-8 pt-2 pb-7 text-white select-none">
            {/* Subtle blurred album tint layer for authentic iOS 26 Now Playing warmth */}
            {track.artUrl && (
              <img
                src={track.artUrl}
                alt=""
                aria-hidden="true"
                className="pointer-events-none fixed inset-0 h-full w-full scale-150 object-cover opacity-[0.22] blur-[90px]"
              />
            )}
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-0"
              style={{
                background: `linear-gradient(180deg, ${palettePrimary}66 0%, ${palettePrimary}4a 45%, rgba(28, 22, 19, 0.72) 100%)`,
              }}
            />

            {/* Minimal Top Header: Back + App EQ on left, Phone System EQ + Lock Phone on right */}
            <div className="relative z-20 mx-auto flex w-full max-w-md items-center justify-between pt-1 pb-2 px-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onBack}
                  aria-label="Back"
                  data-testid="player-back-button"
                  className="vesper-liquid-btn flex h-9 w-9 items-center justify-center rounded-full text-white/95"
                  title="Back"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const opened = openSystemAudioEffectsPanel();
                    if (!opened) {
                      setSystemEqNotice(
                        hasNativePlaybackEngine()
                          ? 'Could not launch phone equalizer; opened Verspor Equalizer instead.'
                          : 'Phone EQ (Vivo DeepField / Dolby) launches on Android device — opening App EQ in preview.'
                      );
                      onOpenEqualizerPanel();
                    }
                  }}
                  aria-label="Open Phone System Equalizer"
                  data-testid="np-system-eq-button"
                  className="vesper-liquid-btn flex h-9 w-9 items-center justify-center rounded-full text-white/95"
                  title={getSystemAudioEffectsInfo()?.panelTitle ?? 'Phone System EQ / Vivo DeepField'}
                >
                  <Sliders className="h-4 w-4" aria-hidden="true" />
                </button>

                {onOpenPocketGuard && (
                  <button
                    type="button"
                    onClick={onOpenPocketGuard}
                    aria-label="Lock Phone Screen (Pocket Guard)"
                    data-testid="np-lock-button"
                    className="vesper-liquid-btn flex h-9 w-9 items-center justify-center rounded-full text-white/95"
                    title="Lock Phone Screen"
                  >
                    <Lock className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              {systemEqNotice && (
                <div className="vesper-glass-dark pointer-events-none absolute top-full left-1/2 mt-1.5 -translate-x-1/2 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-[11px] font-medium text-white">
                  {systemEqNotice}
                </div>
              )}
            </div>

            {/* Centered Artwork Stage */}
            <div className="relative z-10 mx-auto flex w-full max-w-md flex-1 items-center justify-center py-3 sm:py-5">
              <div
                className="w-full flex items-center justify-center transition-transform duration-300"
                style={{
                  maxWidth: `${Math.round(332 * coverScale)}px`,
                  transform: isPlaying ? 'scale(1)' : 'scale(0.95)',
                }}
              >
                {renderInteractiveCoverButton(
                  'relative aspect-square w-full rounded-[20px] shadow-[0_24px_56px_-14px_rgba(0,0,0,0.62)] ring-1 ring-white/[0.08] bg-zinc-950',
                  '',
                  false
                )}
              </div>
            </div>

            {/* Lower Apple Music / iOS 26 Control Deck */}
            <div
              onClick={handleControlCardTapToDismissLyrics}
              className="relative z-10 mx-auto w-full max-w-md space-y-6"
            >
              {/* Title, Artist + Star & More (···) */}
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  {renderMarqueeTitle('text-left', 'text-[22px] sm:text-[25px] leading-tight', true)}
                  <p className="mt-0.5 truncate text-[16px] sm:text-[17px] text-white/65 leading-snug">
                    {track.artist}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onRateTrack(track.id, isStarred ? 0 : 5)}
                    aria-label={isStarred ? 'Remove favorite' : 'Favorite track'}
                    aria-pressed={isStarred}
                    className={`flex h-10 w-10 items-center justify-center rounded-full text-white/90 transition-transform active:scale-95 ${
                      isGlassTheme ? 'vesper-liquid-btn' : 'hover:bg-white/10'
                    }`}
                  >
                    <Star
                      className={`h-5 w-5 ${isStarred ? 'fill-white text-white' : 'text-white/85'}`}
                      aria-hidden="true"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setControlsInitialTab('controls');
                      setControlsModalOpen(true);
                    }}
                    aria-label="More options"
                    data-testid="np-more-options-btn"
                    className={`flex h-10 w-10 items-center justify-center rounded-full text-white/90 transition-transform active:scale-95 ${
                      isGlassTheme ? 'vesper-liquid-btn' : 'hover:bg-white/10'
                    }`}
                  >
                    <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Sleek Capsule Progress Scrubber + Clickable Lossless Pill */}
              <div className="space-y-2.5" data-no-swipe>
                <div className="relative flex h-6 items-center">
                  <div className="h-[7px] w-full overflow-hidden rounded-full bg-white/[0.18]">
                    <div
                      className="h-full rounded-full bg-white/75 transition-[width] duration-75"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <input
                    id="now-playing-seek"
                    type="range"
                    min={0}
                    max={Math.max(1, track.durationSec)}
                    step={0.1}
                    value={Math.min(track.durationSec, Math.max(0, effectiveTimeSec))}
                    aria-label="Seek position"
                    onPointerDown={() => {
                      isScrubbingRef.current = true;
                    }}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setScrubSec(val);
                    }}
                    onPointerUp={(e) => {
                      commitScrub(Number((e.target as HTMLInputElement).value));
                    }}
                    onTouchEnd={(e) => {
                      commitScrub(Number((e.target as HTMLInputElement).value));
                    }}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                </div>

                <div className="flex items-center justify-between gap-2 text-[12px] font-medium tabular-nums">
                  <span className="min-w-[44px] text-white/55">
                    {formatDuration(effectiveTimeSec)}
                  </span>

                  <button
                    type="button"
                    data-testid="np-quality-badge"
                    onClick={() => setAudioInfoOpen(true)}
                    aria-label={`Audio info: ${qualityInfo.label}`}
                    className="vesper-liquid-pill inline-flex items-center gap-1.5 rounded-full px-3 py-[3px] text-[12px] font-medium text-white/90 hover:brightness-110"
                  >
                    {qualityInfo.isLossless && (
                      <LosslessWaveGlyph className="h-[11px] w-[17px] text-white/90" />
                    )}
                    <span>{qualityInfo.label}</span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleShowTotalDuration();
                    }}
                    aria-label={
                      showTotalDuration
                        ? `Total duration ${formatDuration(track.durationSec)}. Tap to show remaining time.`
                        : `Remaining time ${formatDuration(remainingSec)}. Tap to show total duration.`
                    }
                    title={showTotalDuration ? 'Tap for remaining time' : 'Tap for total duration'}
                    data-testid="np-duration-toggle"
                    className="min-w-[44px] cursor-pointer rounded px-1 -mr-1 text-right text-white/55 transition-colors hover:text-white/85 active:text-white"
                  >
                    {showTotalDuration
                      ? formatDuration(track.durationSec)
                      : `-${formatDuration(remainingSec)}`}
                  </button>
                </div>
              </div>

              {/* Bold Bare Transport Row */}
              <div className="flex items-center justify-center gap-11 py-1">
                <button
                  type="button"
                  onClick={onPrev}
                  aria-label="Previous track"
                  className="flex h-14 w-14 items-center justify-center text-white transition-transform hover:opacity-90 active:scale-90"
                >
                  <AppleRewindGlyph className="h-7 w-10" />
                </button>

                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? 'Pause playback' : 'Play track'}
                  className="flex h-16 w-16 items-center justify-center text-white transition-transform hover:opacity-90 active:scale-90"
                >
                  {isPlaying ? (
                    <Pause className="h-12 w-12 fill-white" aria-hidden="true" />
                  ) : (
                    <Play className="h-12 w-12 fill-white ml-1" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={onNext}
                  aria-label="Next track"
                  className="flex h-14 w-14 items-center justify-center text-white transition-transform hover:opacity-90 active:scale-90"
                >
                  <AppleFastForwardGlyph className="h-7 w-10" />
                </button>
              </div>

              {/* Sleek Volume Slider Bar */}
              <div className="flex items-center gap-3.5 pt-1" data-no-swipe>
                <Volume1 className="h-[18px] w-[18px] shrink-0 text-white/55" aria-hidden="true" />
                <div className="relative flex h-6 flex-1 items-center">
                  <div className="h-[7px] w-full overflow-hidden rounded-full bg-white/[0.18]">
                    <div
                      className="h-full rounded-full bg-white/85"
                      style={{ width: `${localVolPct}%` }}
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={localVolPct}
                    aria-label="Playback volume"
                    onChange={(e) => {
                      const nextVal = Number(e.target.value);
                      setLocalVolPct(nextVal);
                      onSetVolumeStep?.(nextVal);
                    }}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                </div>
                <Volume2 className="h-[18px] w-[18px] shrink-0 text-white/55" aria-hidden="true" />
              </div>

              {/* Bottom 3-Icon Toolbar: Lyrics · Output/DAC · Queue */}
              <div className="flex items-center justify-around pt-1">
                <button
                  type="button"
                  onClick={onOpenFullLyrics}
                  aria-label="Lyrics"
                  data-testid="np-lyrics-btn"
                  className={`flex h-11 w-14 items-center justify-center rounded-full transition-colors active:scale-95 ${
                    isGlassTheme
                      ? 'vesper-liquid-btn text-white/90'
                      : 'text-white/70 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <MessageSquareQuote className="h-[21px] w-[21px]" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setControlsInitialTab('queue');
                    setControlsModalOpen(true);
                  }}
                  aria-label="Queue"
                  data-testid="np-queue-btn"
                  className={`flex h-11 w-14 items-center justify-center rounded-full transition-colors active:scale-95 ${
                    isGlassTheme
                      ? 'vesper-liquid-btn text-white/90'
                      : 'text-white/70 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <ListMusic className="h-[21px] w-[21px]" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        );
      }
    }
  };

  return (
    <section
      data-player-layout={playerLayout}
      onTouchStart={(e) => {
        if (controlsModalOpen || audioInfoOpen || syncEditorOpen || shareCardOpen || layoutPickerOpen) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest('input, textarea, select, [data-no-swipe], [data-testid="spotify-lyrics-stage"], [data-testid="artwork-lyrics-overlay"]')) {
          verticalTouchRef.current = null;
          return;
        }
        const t = e.touches[0];
        if (t) {
          verticalTouchRef.current = { x: t.clientX, y: t.clientY };
        }
      }}
      onTouchEnd={(e) => {
        const start = verticalTouchRef.current;
        verticalTouchRef.current = null;
        if (!start || controlsModalOpen || audioInfoOpen || syncEditorOpen || shareCardOpen || layoutPickerOpen) return;
        const t = e.changedTouches[0];
        if (!t) return;
        const dx = t.clientX - start.x;
        const dy = t.clientY - start.y;
        if (Math.abs(dy) >= 76 && Math.abs(dy) > Math.abs(dx) * 1.45) {
          if (dy > 0) {
            onBack();
          } else {
            setControlsInitialTab('queue');
            setControlsModalOpen(true);
          }
        }
      }}
      className="relative flex min-h-[100dvh] w-full flex-col overflow-x-clip"
    >
      {renderLayoutBody()}

      <PlayerInfoSheet
        open={controlsModalOpen}
        initialTab={controlsInitialTab}
        track={track}
        queue={queue}
        recentTracks={recentTracks}
        isPlaying={isPlaying}
        effectiveTimeSec={effectiveTimeSec}
        repeatMode={repeatMode}
        abRepeat={abRepeat}
        dac={dac}
        dsp={dsp}
        librarySettings={librarySettings}
        visualizerMode={visualizerMode}
        playerLayout={playerLayout}
        isFetchingOnlineLyrics={isFetchingOnlineLyrics}
        onlineLookupError={onlineLookupError}
        accentColor={accentColor}
        accentInkColor={accentInkColor}
        usbDacConnected={usbDacConnected}
        sleepTimerRemainingSec={sleepTimerRemainingSec}
        onClose={() => setControlsModalOpen(false)}
        onChangePlayerLayout={(layout) => onChangePlayerLayout?.(layout)}
        onSeek={onSeek}
        onSelectRepeatMode={onSelectRepeatMode}
        onChangePlaybackSpeed={onChangePlaybackSpeed}
        onUpdateSleepTimer={onUpdateSleepTimer}
        onChangeVisualizerMode={onChangeVisualizerMode}
        onSetAbPoint={onSetAbPoint}
        onSelectTrack={onSelectTrack}
        onMoveQueueItem={onMoveQueueItem}
        onReorderQueue={onReorderQueue}
        onRemoveQueueItem={onRemoveQueueItem}
        onEditTags={onEditTags}
        onTogglePureMode={onTogglePureMode}
        onConnectUsbDac={onConnectUsbDac}
        onOpenDacPanel={onOpenDacPanel}
        onOpenEqualizerPanel={onOpenEqualizerPanel}
        onOpenFullLyrics={onOpenFullLyrics}
        onOpenSyncLyrics={() => {
          setControlsModalOpen(false);
          setSyncEditorOpen(true);
        }}
        onOpenShareCard={() => {
          setControlsModalOpen(false);
          setShareCardOpen(true);
        }}
        onCutRingtone={onCutRingtone}
        onOpenAbxTest={onOpenAbxTest}
        onAdjustLyricsOffset={onAdjustLyricsOffset}
        onFetchOnlineLyrics={onFetchOnlineLyrics}
        onRateTrack={onRateTrack}
        onToggleLockQueue={onToggleLockQueue}
        onSetVolumeStep={onSetVolumeStep}
        bookmarks={trackBookmarks?.[track.id] ?? []}
        onAddBookmark={onAddBookmark}
        onDeleteBookmark={onDeleteBookmark}
        onSaveQueueAsPlaylist={onSaveQueueAsPlaylist}
        onStartRadio={onStartRadio}
        onStartMoodMix={onStartMoodMix}
        activeMoodMixMode={activeMoodMixMode}
        onToggleVocalRemover={onToggleVocalRemover}
        onOpenPocketGuard={onOpenPocketGuard}
        onUpdateAmbientSound={onUpdateAmbientSound}
        onUpdateDsp={onUpdateDsp}
      />

      <LyricsSyncEditorModal
        open={syncEditorOpen}
        track={track}
        isPlaying={isPlaying}
        accentColor={accentColor}
        onClose={() => setSyncEditorOpen(false)}
        onTogglePlay={onTogglePlay}
        onSeek={onSeek}
        onSaveLrc={(trackId, lrcText) => {
          onSaveLrc?.(trackId, lrcText);
        }}
        onSaveAndEmbedLrc={onSaveAndEmbedLrc}
      />

      <ShareCardModal
        open={shareCardOpen}
        track={track}
        currentTimeSec={effectiveTimeSec}
        accentColor={accentColor}
        onClose={() => setShareCardOpen(false)}
      />

      <AudioInfoSheet
        open={audioInfoOpen}
        track={track}
        dac={dac}
        dsp={dsp}
        settings={librarySettings}
        usbDacConnected={usbDacConnected}
        onClose={() => setAudioInfoOpen(false)}
        onOpenSpectrumAnalysis={() => {
          setControlsInitialTab('tags');
          setControlsModalOpen(true);
        }}
      />
    </section>
  );
});
