import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Bookmark,
  Clock,
  Download,
  FileCode2,
  FlaskConical,
  Gauge,
  Globe,
  GripVertical,
  History,
  ListMusic,
  Lock,
  Maximize2,
  Mic2,
  Minus,
  Music2,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Scissors,
  Share2,
  Shield,
  Sliders,
  Star,
  Trash2,
  Unlock,
  Waves,
  X,
} from 'lucide-react';
import {
  getNativeUsbHardwareStatus,
  getSystemAudioEffectsInfo,
  hasNativePlaybackEngine,
  hasNativeTextDownloadBridge,
  openSystemAudioEffectsPanel,
  saveNativeTextFile,
} from '../core/androidBridge';
import {
  formatDuration,
  formatTrackSpec,
  getActiveLyricIndex,
  getCompleteTrackMetadataRows,
  getLyricLineVisualState,
  parseLrc,
  resolveLyricsAnimationStyle,
} from '../core/libraryEngine';
import {
  analyzeTrackLosslessAuthenticity,
  type SpectrogramAnalysis,
} from '../core/spectrogramAnalyzer';
import { formatTrackToLrcDocument, getLrcDownloadFilename } from '../core/tagCleaner';
import { MOOD_MIX_MODES } from '../core/moodMixEngine';
import type {
  AmbientSoundClarity,
  AmbientSoundMode,
  DacDeviceProfile,
  DspSettings,
  LibrarySettings,
  MoodMixMode,
  PlayerLayout,
  RepeatMode,
  ReverbPreset,
  Track,
  TrackBookmark,
  VisualizerMode,
} from '../core/types';
import { SignalChainMeter } from './SignalChainMeter';

export type InfoModalTab = 'controls' | 'lyrics' | 'queue' | 'recent' | 'tags';

const PLAY_MODE_LABELS: Record<RepeatMode, string> = {
  folder: 'Folder Next',
  all: 'Play All',
  one: 'Repeat One',
  once: 'Play Once',
  off: 'Stop End',
};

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
    container.scrollTop +
    (eRect.top - cRect.top) -
    container.clientHeight / 2 +
    child.clientHeight / 2;
  container.scrollTo({
    top: Math.max(0, targetTop),
    behavior: smooth ? 'smooth' : 'auto',
  });
}

interface PlayerInfoSheetProps {
  open: boolean;
  initialTab?: InfoModalTab;
  track: Track;
  queue: Track[];
  recentTracks: Track[];
  isPlaying: boolean;
  effectiveTimeSec: number;
  repeatMode: RepeatMode;
  abRepeat: { aSec: number | null; bSec: number | null };
  dac: DacDeviceProfile;
  dsp: DspSettings;
  librarySettings: LibrarySettings;
  visualizerMode: VisualizerMode;
  playerLayout: PlayerLayout;
  isFetchingOnlineLyrics: boolean;
  onlineLookupError: string | null;
  accentColor: string;
  accentInkColor: string;
  usbDacConnected: boolean;
  sleepTimerRemainingSec: number | null;
  onClose: () => void;
  onChangePlayerLayout: (layout: PlayerLayout) => void;
  onSeek: (sec: number) => void;
  onSelectRepeatMode: (mode: RepeatMode) => void;
  onChangePlaybackSpeed: (speed: number) => void;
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
  onTogglePureMode: () => void;
  onConnectUsbDac: () => void;
  onOpenDacPanel: () => void;
  onOpenEqualizerPanel: () => void;
  onUpdateDsp?: (patch: Partial<DspSettings>) => void;
  onOpenFullLyrics: () => void;
  onOpenSyncLyrics?: () => void;
  onOpenShareCard?: () => void;
  onCutRingtone?: (track: Track) => void;
  onOpenAbxTest?: () => void;
  onAdjustLyricsOffset: (trackId: string, deltaMs: number) => void;
  onFetchOnlineLyrics: (track: Track, forceRefresh?: boolean) => void;
  onRateTrack: (trackId: string, rating: number) => void;
  onToggleLockQueue?: () => void;
  onSetVolumeStep?: (step: number) => void;
  bookmarks?: TrackBookmark[];
  onAddBookmark?: (trackId: string, timeSec: number, label?: string) => void;
  onDeleteBookmark?: (trackId: string, bookmarkId: string) => void;
  onSaveQueueAsPlaylist?: (name: string) => void;
  onStartRadio?: (track: Track) => void;
  onStartMoodMix?: (mode: MoodMixMode, seedTrack?: Track | null) => void;
  activeMoodMixMode?: MoodMixMode | null;
  onToggleVocalRemover?: () => void;
  onOpenPocketGuard?: () => void;
  onUpdateAmbientSound?: (
    patch: Pick<
      Partial<LibrarySettings>,
      'ambientSoundMode' | 'ambientSoundVolumePct' | 'ambientSoundClarity'
    >
  ) => void;
}

export function PlayerInfoSheet({
  open,
  initialTab = 'controls',
  track,
  queue,
  recentTracks,
  isPlaying,
  effectiveTimeSec,
  repeatMode,
  abRepeat,
  dac,
  dsp,
  librarySettings,
  visualizerMode: _visualizerMode,
  playerLayout: _playerLayout,
  isFetchingOnlineLyrics,
  onlineLookupError,
  accentColor,
  accentInkColor,
  usbDacConnected: _usbDacConnected,
  sleepTimerRemainingSec,
  onClose,
  onChangePlayerLayout: _onChangePlayerLayout,
  onSeek,
  onSelectRepeatMode: _onSelectRepeatMode,
  onChangePlaybackSpeed,
  onUpdateSleepTimer,
  onChangeVisualizerMode: _onChangeVisualizerMode,
  onSetAbPoint,
  onSelectTrack,
  onMoveQueueItem,
  onReorderQueue,
  onRemoveQueueItem,
  onEditTags,
  onTogglePureMode: _onTogglePureMode,
  onConnectUsbDac: _onConnectUsbDac,
  onOpenDacPanel: _onOpenDacPanel,
  onOpenEqualizerPanel,
  onUpdateDsp,
  onOpenFullLyrics,
  onOpenSyncLyrics,
  onOpenShareCard,
  onCutRingtone,
  onOpenAbxTest,
  onAdjustLyricsOffset,
  onFetchOnlineLyrics,
  onRateTrack,
  onToggleLockQueue,
  onSetVolumeStep: _onSetVolumeStep,
  bookmarks = [],
  onAddBookmark,
  onDeleteBookmark,
  onSaveQueueAsPlaylist,
  onStartRadio,
  onStartMoodMix,
  activeMoodMixMode = null,
  onToggleVocalRemover,
  onOpenPocketGuard,
  onUpdateAmbientSound,
}: PlayerInfoSheetProps) {
  const [activeTab, setActiveTab] = useState<InfoModalTab>(initialTab);
  const [spectralAnalysis, setSpectralAnalysis] = useState<SpectrogramAnalysis | null>(null);
  const [spectralBusy, setSpectralBusy] = useState(false);
  const [lrcSaveNotice, setLrcSaveNotice] = useState<string | null>(null);
  const [systemEqNotice, setSystemEqNotice] = useState<string | null>(null);
  const [bookmarkNote, setBookmarkNote] = useState('');
  const [queueSavedNotice, setQueueSavedNotice] = useState<string | null>(null);
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const lyricsScrollRef = useRef<HTMLDivElement | null>(null);
  const lyricsActiveLineRef = useRef<HTMLButtonElement | null>(null);
  const userPauseRef = useRef(0);
  const spectralCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragFromRef = useRef<number | null>(null);
  const dragOverRef = useRef<number | null>(null);
  const nativeUsbStatus = getNativeUsbHardwareStatus();
  const systemEqInfo = getSystemAudioEffectsInfo();
  const phoneEqOnly = (dsp.equalizerEngine ?? 'studio') === 'system' && !dsp.eqEnabled;

  const isMaterial = librarySettings.theme.appStyle === 'material';
  const chapters = track.cueChapters ?? [];

  const offsetMs = track.lyricsOffsetMs ?? 0;
  const lyrics = useMemo(() => parseLrc(track.lrcLyrics, offsetMs), [track, offsetMs]);
  const activeLyricIdx = useMemo(
    () => getActiveLyricIndex(lyrics, effectiveTimeSec),
    [lyrics, effectiveTimeSec]
  );
  const metadataRows = useMemo(() => getCompleteTrackMetadataRows(track), [track]);
  const plainLyricsText =
    track.plainLyrics?.trim() || (lyrics.length === 0 ? track.lrcLyrics?.trim() ?? '' : '');
  const lrcExportDoc = formatTrackToLrcDocument(track);
  const queueRemainingSec = useMemo(() => {
    const idx = queue.findIndex((item) => item.id === track.id);
    const slice = idx >= 0 ? queue.slice(idx) : queue;
    const total = slice.reduce((acc, item) => acc + item.durationSec, 0);
    return Math.max(0, total - (idx >= 0 ? effectiveTimeSec : 0));
  }, [queue, track.id, effectiveTimeSec]);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    setSpectralAnalysis(null);
    setSpectralBusy(false);
  }, [track.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const smoothLyricScroll =
    resolveLyricsAnimationStyle(librarySettings.lyricsAnimationStyle) !== 'instant';

  useEffect(() => {
    if (!open || activeTab !== 'lyrics' || activeLyricIdx < 0) return;
    if (Date.now() < userPauseRef.current) return;
    scrollContainerToElement(
      lyricsScrollRef.current,
      lyricsActiveLineRef.current,
      smoothLyricScroll
    );
  }, [open, activeTab, activeLyricIdx, smoothLyricScroll]);

  useEffect(() => {
    const canvas = spectralCanvasRef.current;
    if (!open || !canvas || !spectralAnalysis || activeTab !== 'tags') return;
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
  }, [open, spectralAnalysis, activeTab]);

  if (!open) return null;

  const activeModeLabel = PLAY_MODE_LABELS[repeatMode] ?? 'Play All';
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

  const handleSaveLrcFile = () => {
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
        setLrcSaveNotice(`Saved ${res.location || `Downloads/Verspor/Lyrics/${fileName}`}`);
      } else {
        setLrcSaveNotice(res?.error || 'Could not save .lrc file.');
      }
      window.setTimeout(() => setLrcSaveNotice(null), 4000);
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
    setLrcSaveNotice(`Downloaded ${fileName}`);
    window.setTimeout(() => setLrcSaveNotice(null), 3500);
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

  const tabButtonClass = (active: boolean) =>
    `flex min-h-[38px] items-center justify-center gap-1 ${
      isMaterial ? 'rounded-xl' : 'rounded-full'
    } px-2 text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-all ${
      active
        ? isMaterial
          ? ''
          : 'vesper-ios-segmented-active text-slate-900 dark:text-white'
        : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
    }`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="np-controls-modal-title"
      data-testid="np-info-controls-modal"
      onClick={onClose}
      className={`fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:px-4 sm:py-6 ${
        isMaterial ? 'bg-slate-900/35 dark:bg-black/65' : 'vesper-glass-backdrop'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="vesper-glass vesper-glass-modal relative flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl text-slate-900 dark:text-zinc-100"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 dark:border-white/[0.08] px-5 py-4">
          <div className="min-w-0">
            <h2
              id="np-controls-modal-title"
              className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-zinc-50 truncate"
            >
              Player Hub &amp; Track Info
            </h2>
            <p className="truncate font-mono text-[11px] text-slate-500 dark:text-zinc-400">
              {track.title} · {formatTrackSpec(track)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close audio and track controls"
            className={`${
              isMaterial ? 'vesper-glass-subtle' : 'vesper-liquid-btn'
            } flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-700 dark:text-zinc-200 hover:opacity-85`}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 pt-3">
          <div
            role="tablist"
            aria-label="Player options and track details"
            className={`${
              isMaterial ? 'vesper-glass-subtle rounded-2xl' : 'vesper-ios-segmented rounded-full'
            } grid grid-cols-5 gap-1 p-1`}
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'controls'}
              onClick={() => setActiveTab('controls')}
              style={
                activeTab === 'controls' && isMaterial
                  ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                  : undefined
              }
              className={tabButtonClass(activeTab === 'controls')}
            >
              <Sliders className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden xs:inline sm:inline">Controls</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'lyrics'}
              onClick={() => setActiveTab('lyrics')}
              style={
                activeTab === 'lyrics' && isMaterial
                  ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                  : undefined
              }
              className={tabButtonClass(activeTab === 'lyrics')}
            >
              <Mic2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden xs:inline sm:inline">Lyrics</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'queue'}
              onClick={() => setActiveTab('queue')}
              style={
                activeTab === 'queue' && isMaterial
                  ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                  : undefined
              }
              className={tabButtonClass(activeTab === 'queue')}
            >
              <ListMusic className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden xs:inline sm:inline">Queue</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'recent'}
              onClick={() => setActiveTab('recent')}
              style={
                activeTab === 'recent' && isMaterial
                  ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                  : undefined
              }
              className={tabButtonClass(activeTab === 'recent')}
            >
              <History className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden xs:inline sm:inline">Recent</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'tags'}
              onClick={() => setActiveTab('tags')}
              style={
                activeTab === 'tags' && isMaterial
                  ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                  : undefined
              }
              className={tabButtonClass(activeTab === 'tags')}
            >
              <FileCode2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden xs:inline sm:inline">Info</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {activeTab === 'controls' && (
            <div className="space-y-4">
              {/* CUE Chapters (when available for active album/track) */}
              {chapters.length > 0 && (
                <div className={`${isMaterial ? 'vesper-glass-subtle' : 'vesper-glass-inset'} rounded-2xl p-3.5 space-y-2`}>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-zinc-100">
                    <Bookmark className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                    <span>CUE Chapters ({chapters.length})</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {chapters.map((ch, idx) => {
                      const nextStart = chapters[idx + 1]?.startSec ?? track.durationSec;
                      const active = effectiveTimeSec >= ch.startSec && effectiveTimeSec < nextStart;
                      return (
                        <button
                          key={`${ch.trackNumber}-${ch.startSec}`}
                          type="button"
                          onClick={() => {
                            onSeek(ch.startSec);
                            onClose();
                          }}
                          style={
                            active
                              ? isMaterial
                                ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                                : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                              : undefined
                          }
                          className={`min-h-[34px] rounded-full px-3 py-1 text-left text-xs font-medium transition-all ${
                            active
                              ? isMaterial
                                ? ''
                                : 'vesper-liquid-btn-accent'
                              : isMaterial
                              ? 'bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
                              : 'vesper-liquid-pill text-slate-700 dark:text-zinc-200'
                          }`}
                        >
                          <span className="font-mono opacity-75 mr-1">{formatDuration(ch.startSec)}</span>
                          <span>{ch.title}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Phone System EQ & App EQ Bypass */}
              <div className={`${isMaterial ? 'vesper-glass-subtle' : 'vesper-glass-inset'} rounded-2xl p-3.5 space-y-3`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-zinc-100">
                      <Sliders className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                      <span>Phone System EQ &amp; App EQ</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                      {phoneEqOnly
                        ? 'App EQ turned off — phone EQ / Dolby / SoundAlive controls sound cleanly.'
                        : systemEqInfo?.supported
                        ? `Launch ${systemEqInfo.panelTitle || 'your phone EQ panel'} directly or tune Verspor Equalizer.`
                        : 'Tune Verspor Equalizer or connect a phone sound effects panel inside Android.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const opened = openSystemAudioEffectsPanel();
                        if (!opened) {
                          setSystemEqNotice(
                            hasNativePlaybackEngine()
                              ? 'This device did not advertise a built-in system EQ panel.'
                              : 'System EQ panel is available inside the Android APK build.'
                          );
                          window.setTimeout(() => setSystemEqNotice(null), 4000);
                        }
                      }}
                      style={
                        isMaterial
                          ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                          : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                      }
                      className={`inline-flex min-h-[34px] items-center gap-1.5 px-3 text-xs font-semibold ${
                        isMaterial ? 'rounded-xl hover:opacity-90' : 'vesper-liquid-btn-accent rounded-full'
                      }`}
                    >
                      <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Open Phone EQ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenEqualizerPanel();
                      }}
                      className={`inline-flex min-h-[34px] items-center gap-1.5 px-3 text-xs font-semibold text-slate-800 dark:text-zinc-100 ${
                        isMaterial
                          ? 'rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1]'
                          : 'vesper-liquid-btn rounded-full'
                      }`}
                    >
                      <span>App EQ</span>
                    </button>
                  </div>
                </div>

                {onUpdateDsp && (
                  <div className="flex items-center justify-between gap-3 border-t border-slate-200/60 dark:border-white/[0.06] pt-2.5">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-800 dark:text-zinc-100">
                        Turn Off App EQ (Use Phone EQ Only)
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                        Bypass Verspor EQ/spatial so your phone equalizer runs without double filtering
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={phoneEqOnly}
                      onClick={() => {
                        if (phoneEqOnly) {
                          onUpdateDsp({ equalizerEngine: 'studio', eqEnabled: true, pureMode: false });
                        } else {
                          onUpdateDsp({ equalizerEngine: 'system', eqEnabled: false });
                        }
                      }}
                      style={
                        phoneEqOnly
                          ? isMaterial
                            ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                            : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                          : undefined
                      }
                      className={`min-h-[34px] min-w-[76px] shrink-0 px-3 text-xs font-semibold transition-all ${
                        isMaterial ? 'rounded-xl' : 'rounded-full'
                      } ${
                        phoneEqOnly
                          ? isMaterial
                            ? ''
                            : 'vesper-liquid-btn-accent'
                          : isMaterial
                          ? 'border border-slate-200/80 dark:border-white/[0.08] bg-slate-900/[0.045] dark:bg-white/[0.06] text-slate-700 dark:text-zinc-300'
                          : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
                      }`}
                    >
                      {phoneEqOnly ? 'Phone EQ' : 'App EQ'}
                    </button>
                  </div>
                )}

                {systemEqNotice && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    {systemEqNotice}
                  </div>
                )}
              </div>

              {/* Playback Speed */}
              <div className={`${isMaterial ? 'vesper-glass-subtle' : 'vesper-glass-inset'} rounded-2xl p-3.5 space-y-3`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-zinc-100">
                    <Gauge className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                    <span>Playback Speed</span>
                    {Math.abs(dsp.playbackSpeed - 1.0) > 0.01 && (
                      <button
                        type="button"
                        onClick={() => onChangePlaybackSpeed(1.0)}
                        className="ml-1 inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-300"
                      >
                        <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                        Reset 1.0x
                      </button>
                    )}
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
                                : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                              : undefined
                          }
                          className={`min-h-[34px] px-2.5 font-mono text-xs font-semibold ${
                            isMaterial ? 'rounded-lg' : 'rounded-full'
                          } ${
                            active
                              ? isMaterial
                                ? ''
                                : 'vesper-liquid-btn-accent'
                              : isMaterial
                              ? 'bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
                              : 'vesper-liquid-pill text-slate-700 dark:text-zinc-200'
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

              {/* Slowed + Reverb, Pitch Shift & Room Acoustics */}
              {onUpdateDsp && (
                <div className={`${isMaterial ? 'vesper-glass-subtle' : 'vesper-glass-inset'} rounded-2xl p-3.5 space-y-3`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-zinc-100">
                      <Music2 className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                      <span>Slowed + Reverb &amp; Pitch</span>
                    </span>
                    <span className="font-mono text-[11px] font-semibold tabular-nums" style={{ color: accentColor }}>
                      {(dsp.reverbPreset ?? 'off') === 'off'
                        ? 'Normal'
                        : `${dsp.reverbPreset === 'slowed-reverb' ? 'Slowed' : dsp.reverbPreset} · ${Math.round(dsp.reverbWetPct ?? 0)}%`}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      data-testid="np-slowed-reverb-preset"
                      onClick={() =>
                        onUpdateDsp({
                          pureMode: false,
                          playbackSpeed: 0.85,
                          pitchSemitones: -2,
                          reverbPreset: 'slowed-reverb',
                          reverbWetPct: 35,
                        })
                      }
                      style={
                        dsp.reverbPreset === 'slowed-reverb' && dsp.playbackSpeed <= 0.9
                          ? isMaterial
                            ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                            : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                          : undefined
                      }
                      className={`min-h-[36px] px-2 text-xs font-semibold transition-all ${
                        isMaterial ? 'rounded-xl' : 'rounded-full'
                      } ${
                        dsp.reverbPreset === 'slowed-reverb' && dsp.playbackSpeed <= 0.9
                          ? isMaterial
                            ? ''
                            : 'vesper-liquid-btn-accent'
                          : isMaterial
                          ? 'border border-slate-200/80 dark:border-white/[0.08] bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-slate-800 dark:text-zinc-200'
                          : 'vesper-liquid-btn text-slate-800 dark:text-zinc-100'
                      }`}
                    >
                      Slowed + Reverb
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateDsp({
                          pureMode: false,
                          playbackSpeed: 1.2,
                          pitchSemitones: 3,
                          reverbPreset: 'off',
                          reverbWetPct: 0,
                        })
                      }
                      style={
                        dsp.playbackSpeed >= 1.15 && (dsp.pitchSemitones ?? 0) >= 2.5
                          ? isMaterial
                            ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                            : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                          : undefined
                      }
                      className={`min-h-[36px] px-2 text-xs font-semibold transition-all ${
                        isMaterial ? 'rounded-xl' : 'rounded-full'
                      } ${
                        dsp.playbackSpeed >= 1.15 && (dsp.pitchSemitones ?? 0) >= 2.5
                          ? isMaterial
                            ? ''
                            : 'vesper-liquid-btn-accent'
                          : isMaterial
                          ? 'border border-slate-200/80 dark:border-white/[0.08] bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-slate-800 dark:text-zinc-200'
                          : 'vesper-liquid-btn text-slate-800 dark:text-zinc-100'
                      }`}
                    >
                      Nightcore
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateDsp({
                          playbackSpeed: 1.0,
                          pitchSemitones: 0,
                          reverbPreset: 'off',
                          reverbWetPct: 0,
                        })
                      }
                      className={`min-h-[36px] px-2 text-xs font-semibold text-slate-700 dark:text-zinc-200 ${
                        isMaterial
                          ? 'rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1]'
                          : 'vesper-liquid-btn rounded-full'
                      }`}
                    >
                      Normal 1.0x
                    </button>
                  </div>

                  {/* Pitch Shift */}
                  <div className="space-y-2 border-t border-slate-200/60 dark:border-white/[0.06] pt-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <label htmlFor="np-pitch-slider" className="font-semibold text-slate-700 dark:text-zinc-200">
                        Pitch Shift
                      </label>
                      <span className="font-mono font-semibold tabular-nums" style={{ color: accentColor }}>
                        {(dsp.pitchSemitones ?? 0) > 0
                          ? `+${(dsp.pitchSemitones ?? 0).toFixed(1)}`
                          : (dsp.pitchSemitones ?? 0).toFixed(1)}{' '}
                        st
                      </span>
                    </div>
                    <input
                      id="np-pitch-slider"
                      type="range"
                      min={-12}
                      max={12}
                      step={0.5}
                      value={dsp.pitchSemitones ?? 0}
                      onChange={(e) => onUpdateDsp({ pureMode: false, pitchSemitones: Number(e.target.value) })}
                      className="vesper-slider w-full"
                    />
                    <div className="flex items-center gap-1.5">
                      {[-4, -2, 0, 2, 4].map((st) => {
                        const active = Math.abs((dsp.pitchSemitones ?? 0) - st) < 0.05;
                        return (
                          <button
                            key={st}
                            type="button"
                            onClick={() =>
                              onUpdateDsp({ pureMode: st === 0 ? dsp.pureMode : false, pitchSemitones: st })
                            }
                            style={
                              active
                                ? isMaterial
                                  ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                                  : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                                : undefined
                            }
                            className={`min-h-[30px] flex-1 font-mono text-[11px] font-semibold ${
                              isMaterial ? 'rounded-lg' : 'rounded-full'
                            } ${
                              active
                                ? isMaterial
                                  ? ''
                                  : 'vesper-liquid-btn-accent'
                                : isMaterial
                                ? 'bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] text-slate-600 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
                                : 'vesper-liquid-pill text-slate-600 dark:text-zinc-200'
                            }`}
                          >
                            {st > 0 ? `+${st}` : st}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Room Acoustic Chamber */}
                  <div className="space-y-2 border-t border-slate-200/60 dark:border-white/[0.06] pt-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-700 dark:text-zinc-200">
                        Room Acoustic Chamber
                      </span>
                      <span className="font-mono font-semibold tabular-nums" style={{ color: accentColor }}>
                        {(dsp.reverbPreset ?? 'off') === 'off'
                          ? 'Bypassed'
                          : `${Math.round(dsp.reverbWetPct ?? 0)}% Wet`}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { id: 'off', label: 'Off' },
                          { id: 'studio', label: 'Studio' },
                          { id: 'concert-hall', label: 'Hall' },
                          { id: 'cathedral', label: 'Cathedral' },
                          { id: 'slowed-reverb', label: 'Slowed' },
                        ] as { id: ReverbPreset; label: string }[]
                      ).map((room) => {
                        const active = (dsp.reverbPreset ?? 'off') === room.id;
                        return (
                          <button
                            key={room.id}
                            type="button"
                            onClick={() =>
                              onUpdateDsp({
                                pureMode: room.id === 'off' ? dsp.pureMode : false,
                                reverbPreset: room.id,
                                reverbWetPct:
                                  room.id === 'off'
                                    ? 0
                                    : (dsp.reverbWetPct ?? 0) > 0
                                    ? dsp.reverbWetPct
                                    : room.id === 'slowed-reverb'
                                    ? 35
                                    : 24,
                              })
                            }
                            style={
                              active
                                ? isMaterial
                                  ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                                  : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                                : undefined
                            }
                            className={`min-h-[32px] flex-1 px-2 text-[11px] font-semibold ${
                              isMaterial ? 'rounded-lg' : 'rounded-full'
                            } ${
                              active
                                ? isMaterial
                                  ? ''
                                  : 'vesper-liquid-btn-accent'
                                : isMaterial
                                ? 'bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
                                : 'vesper-liquid-pill text-slate-700 dark:text-zinc-200'
                            }`}
                          >
                            {room.label}
                          </button>
                        );
                      })}
                    </div>

                    {(dsp.reverbPreset ?? 'off') !== 'off' && (
                      <div className="flex items-center gap-3 pt-0.5">
                        <label htmlFor="np-reverb-wet-slider" className="text-[11px] text-slate-500 dark:text-zinc-400 shrink-0">
                          Wet Mix
                        </label>
                        <input
                          id="np-reverb-wet-slider"
                          type="range"
                          min={0}
                          max={60}
                          step={2}
                          value={dsp.reverbWetPct ?? 30}
                          onChange={(e) => onUpdateDsp({ pureMode: false, reverbWetPct: Number(e.target.value) })}
                          className="vesper-slider flex-1 min-w-0"
                        />
                        <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-zinc-300 w-10 text-right">
                          {Math.round(dsp.reverbWetPct ?? 0)}%
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Sleep Timer */}
              <div className={`${isMaterial ? 'vesper-glass-subtle' : 'vesper-glass-inset'} rounded-2xl p-3.5 space-y-2.5`}>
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
                              : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                            : undefined
                        }
                        className={`min-h-[36px] px-3 font-mono text-xs font-semibold ${
                          isMaterial ? 'rounded-xl' : 'rounded-full'
                        } ${
                          active
                            ? isMaterial
                              ? ''
                              : 'vesper-liquid-btn-accent'
                            : isMaterial
                            ? 'bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
                            : 'vesper-liquid-pill text-slate-700 dark:text-zinc-200'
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
                          : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                        : undefined
                    }
                    className={`min-h-[36px] px-3.5 text-xs font-semibold ${
                      isMaterial ? 'rounded-xl' : 'rounded-full'
                    } ${
                      librarySettings.sleepAfterCurrentTrack
                        ? isMaterial
                          ? ''
                          : 'vesper-liquid-btn-accent'
                        : isMaterial
                        ? 'bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
                        : 'vesper-liquid-pill text-slate-700 dark:text-zinc-200'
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
                                : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                              : undefined
                          }
                          className={`min-h-[32px] px-2.5 font-mono text-[11px] font-semibold ${
                            isMaterial ? 'rounded-lg' : 'rounded-full'
                          } ${
                            active
                              ? isMaterial
                                ? ''
                                : 'vesper-liquid-btn-accent'
                              : isMaterial
                              ? 'bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-slate-600 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
                              : 'vesper-liquid-pill text-slate-600 dark:text-zinc-200'
                          }`}
                        >
                          {fadeSec === 0 ? 'Instant' : `${fadeSec}s`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* A-B Loop */}
              <div className={`${isMaterial ? 'vesper-glass-subtle' : 'vesper-glass-inset'} flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs`}>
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
                          : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                        : undefined
                    }
                    className={`min-h-[36px] px-3.5 font-mono text-xs font-semibold ${
                      isMaterial ? 'rounded-lg' : 'rounded-full'
                    } ${
                      abRepeat.aSec !== null
                        ? isMaterial
                          ? ''
                          : 'vesper-liquid-btn-accent'
                        : isMaterial
                        ? 'bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.08] dark:hover:bg-white/[0.12] text-slate-700 dark:text-zinc-200 border border-slate-200/80 dark:border-white/[0.08]'
                        : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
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
                          : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                        : undefined
                    }
                    className={`min-h-[36px] px-3.5 font-mono text-xs font-semibold ${
                      isMaterial ? 'rounded-lg' : 'rounded-full'
                    } ${
                      abRepeat.bSec !== null
                        ? isMaterial
                          ? ''
                          : 'vesper-liquid-btn-accent'
                        : isMaterial
                        ? 'bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.08] dark:hover:bg-white/[0.12] text-slate-700 dark:text-zinc-200 border border-slate-200/80 dark:border-white/[0.08]'
                        : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
                    }`}
                  >
                    Set B
                  </button>
                  {(abRepeat.aSec !== null || abRepeat.bSec !== null) && (
                    <button
                      type="button"
                      onClick={() => onSetAbPoint('clear')}
                      aria-label="Clear A-B loop"
                      className={`${
                        isMaterial ? 'rounded-lg hover:bg-white/40 dark:hover:bg-white/[0.1]' : 'vesper-liquid-btn rounded-full'
                      } flex h-9 w-9 items-center justify-center text-slate-500 dark:text-zinc-300`}
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              {/* Quick Listening Modes: Radio, Karaoke & Pocket Lock */}
              {(onStartRadio || onToggleVocalRemover || onOpenPocketGuard) && (
                <div className={`${isMaterial ? 'vesper-glass-subtle' : 'vesper-glass-inset'} rounded-2xl p-3.5 space-y-2.5`}>
                  <div className="text-xs font-semibold text-slate-800 dark:text-zinc-100">
                    Smart Modes
                  </div>
                  <div className="grid grid-cols-1 xs:grid-cols-3 gap-2">
                    {onStartRadio && (
                      <button
                        type="button"
                        onClick={() => {
                          onStartRadio(track);
                          onClose();
                        }}
                        className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 px-3 text-xs font-semibold text-slate-800 dark:text-zinc-100 ${
                          isMaterial
                            ? 'rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1]'
                            : 'vesper-liquid-btn rounded-full'
                        }`}
                      >
                        <Radio className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                        <span>Similar Radio</span>
                      </button>
                    )}

                    {onToggleVocalRemover && (
                      <button
                        type="button"
                        onClick={onToggleVocalRemover}
                        aria-pressed={Boolean(dsp.vocalRemoverEnabled)}
                        style={
                          dsp.vocalRemoverEnabled
                            ? isMaterial
                              ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                              : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                            : undefined
                        }
                        className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 px-3 text-xs font-semibold transition-colors ${
                          isMaterial
                            ? dsp.vocalRemoverEnabled
                              ? 'rounded-xl'
                              : 'rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-slate-800 dark:text-zinc-100'
                            : dsp.vocalRemoverEnabled
                            ? 'vesper-liquid-btn-accent rounded-full'
                            : 'vesper-liquid-btn rounded-full text-slate-800 dark:text-zinc-100'
                        }`}
                      >
                        <Mic2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{dsp.vocalRemoverEnabled ? 'Karaoke On' : 'Karaoke Mode'}</span>
                      </button>
                    )}

                    {onOpenPocketGuard && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenPocketGuard();
                        }}
                        className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 px-3 text-xs font-semibold text-slate-800 dark:text-zinc-100 ${
                          isMaterial
                            ? 'rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1]'
                            : 'vesper-liquid-btn rounded-full'
                        }`}
                      >
                        <Shield className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                        <span>Pocket Lock</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Offline Ambient Soundscape Layer */}
              {onUpdateAmbientSound && (
                <div className={`${isMaterial ? 'vesper-glass-subtle' : 'vesper-glass-inset'} rounded-2xl p-3.5 space-y-2.5`}>
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-800 dark:text-zinc-100">
                    <span className="inline-flex items-center gap-1.5">
                      <Waves className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                      <span>Ambient Soundscape</span>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-zinc-400">
                      {librarySettings.ambientSoundMode && librarySettings.ambientSoundMode !== 'off'
                        ? `${librarySettings.ambientSoundMode === 'brown-noise' ? 'velvet' : librarySettings.ambientSoundMode} · ${librarySettings.ambientSoundVolumePct ?? 42}%`
                        : 'Off'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'off', label: 'Off' },
                        { id: 'rain', label: 'Rain' },
                        { id: 'ocean', label: 'Ocean' },
                        { id: 'stream', label: 'Stream' },
                        { id: 'vinyl', label: 'Vinyl' },
                        { id: 'cafe', label: 'Cafe' },
                        { id: 'brown-noise', label: 'Velvet' },
                      ] as { id: AmbientSoundMode; label: string }[]
                    ).map((opt) => {
                      const active = (librarySettings.ambientSoundMode ?? 'off') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateAmbientSound({ ambientSoundMode: opt.id })}
                          style={
                            active
                              ? isMaterial
                                ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                                : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                              : undefined
                          }
                          className={`min-h-[34px] px-2.5 text-xs font-semibold ${
                            isMaterial
                              ? active
                                ? 'rounded-xl'
                                : 'rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
                              : active
                              ? 'vesper-liquid-btn-accent rounded-full'
                              : 'vesper-liquid-btn rounded-full text-slate-700 dark:text-zinc-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  {librarySettings.ambientSoundMode && librarySettings.ambientSoundMode !== 'off' && (
                    <div className="space-y-2.5 pt-1">
                      <div className="flex items-center gap-3">
                        <span className="text-[11px] text-slate-500 dark:text-zinc-400 shrink-0">Mix</span>
                        <input
                          type="range"
                          aria-label="Ambient soundscape volume"
                          min={5}
                          max={100}
                          value={librarySettings.ambientSoundVolumePct ?? 42}
                          onChange={(e) =>
                            onUpdateAmbientSound({ ambientSoundVolumePct: Number(e.target.value) })
                          }
                          className="vesper-slider flex-1 min-w-0"
                        />
                        <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-zinc-300 w-10 text-right">
                          {librarySettings.ambientSoundVolumePct ?? 42}%
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500 dark:text-zinc-400 shrink-0">Presence</span>
                        <div className="flex items-center gap-1">
                          {(
                            [
                              { id: 'warm', label: 'Warm' },
                              { id: 'balanced', label: 'Balanced' },
                              { id: 'crisp', label: 'Crisp Air' },
                            ] as { id: AmbientSoundClarity; label: string }[]
                          ).map((tone) => {
                            const active = (librarySettings.ambientSoundClarity ?? 'crisp') === tone.id;
                            return (
                              <button
                                key={tone.id}
                                type="button"
                                onClick={() => onUpdateAmbientSound({ ambientSoundClarity: tone.id })}
                                style={
                                  active
                                    ? isMaterial
                                      ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                                      : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                                    : undefined
                                }
                                className={`min-h-[28px] px-2.5 text-[10px] font-semibold ${
                                  isMaterial
                                    ? active
                                      ? 'rounded-lg'
                                      : 'rounded-lg bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
                                    : active
                                    ? 'vesper-liquid-btn-accent rounded-full'
                                    : 'vesper-liquid-btn rounded-full text-slate-700 dark:text-zinc-200'
                                }`}
                              >
                                {tone.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 9b. Per-Track Timestamp Bookmarks */}
              {onAddBookmark && (
                <div className={`${isMaterial ? 'vesper-glass-subtle' : 'vesper-glass-inset'} rounded-2xl px-4 py-3 space-y-2.5`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Bookmark className="h-4 w-4 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                      <span className="text-xs font-semibold text-slate-800 dark:text-zinc-100">
                        Timestamp Bookmarks
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                        {bookmarks.length} saved
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onAddBookmark(track.id, effectiveTimeSec, bookmarkNote.trim() || undefined);
                        setBookmarkNote('');
                      }}
                      style={
                        isMaterial
                          ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                          : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                      }
                      className={`inline-flex min-h-[40px] items-center gap-1.5 px-3.5 text-xs font-semibold hover:opacity-90 ${
                        isMaterial ? 'rounded-xl' : 'vesper-liquid-btn-accent rounded-full'
                      }`}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="tabular-nums">Pin {formatDuration(effectiveTimeSec)}</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={bookmarkNote}
                      onChange={(e) => setBookmarkNote(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          onAddBookmark(track.id, effectiveTimeSec, bookmarkNote.trim() || undefined);
                          setBookmarkNote('');
                        }
                      }}
                      placeholder="Optional note (e.g., Guitar solo, Drop, Vocal chorus)"
                      className={`min-w-0 flex-1 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none ${
                        isMaterial
                          ? 'border border-slate-200/80 dark:border-white/[0.1] bg-white/60 dark:bg-white/[0.05] focus:ring-2 focus:ring-amber-400/60'
                          : 'vesper-glass-input'
                      }`}
                    />
                  </div>

                  {bookmarks.length > 0 && (
                    <div className="space-y-1.5 pt-0.5 max-h-40 overflow-y-auto">
                      {bookmarks.map((bm) => (
                        <div
                          key={bm.id}
                          className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 ${
                            isMaterial
                              ? 'border border-slate-200/70 dark:border-white/[0.08] bg-slate-900/[0.03] dark:bg-white/[0.04]'
                              : 'vesper-glass-inset'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onSeek(bm.timeSec)}
                            className="flex min-w-0 flex-1 items-center gap-2.5 text-left min-h-[36px]"
                          >
                            <span
                              className="shrink-0 font-mono text-xs font-semibold tabular-nums"
                              style={{ color: accentColor }}
                            >
                              {formatDuration(bm.timeSec)}
                            </span>
                            <span className="truncate text-xs font-medium text-slate-700 dark:text-zinc-200">
                              {bm.label || `Saved spot @ ${formatDuration(bm.timeSec)}`}
                            </span>
                          </button>
                          {onDeleteBookmark && (
                            <button
                              type="button"
                              onClick={() => onDeleteBookmark(track.id, bm.id)}
                              aria-label={`Delete bookmark at ${formatDuration(bm.timeSec)}`}
                              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/15 hover:text-rose-500 dark:text-zinc-500 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 10. Rating & Tag Editor */}
              <div className={`${isMaterial ? 'vesper-glass-subtle' : 'vesper-glass-inset'} flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3`}>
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

                <div className="flex flex-wrap items-center gap-2">
                  {onCutRingtone && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onCutRingtone(track);
                      }}
                      className={`inline-flex min-h-[36px] items-center gap-1.5 px-3 text-xs font-semibold text-slate-800 dark:text-zinc-100 ${
                        isMaterial
                          ? 'rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1]'
                          : 'vesper-liquid-btn rounded-full'
                      }`}
                    >
                      <Scissors className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                      <span>Cut Ringtone</span>
                    </button>
                  )}
                  {onOpenAbxTest && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAbxTest();
                      }}
                      className={`inline-flex min-h-[36px] items-center gap-1.5 px-3 text-xs font-semibold text-slate-800 dark:text-zinc-100 ${
                        isMaterial
                          ? 'rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1]'
                          : 'vesper-liquid-btn rounded-full'
                      }`}
                    >
                      <FlaskConical className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                      <span>ABX Test</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab('tags')}
                    className={`min-h-[36px] px-3 text-xs font-semibold text-slate-800 dark:text-zinc-100 ${
                      isMaterial
                        ? 'rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1]'
                        : 'vesper-liquid-btn rounded-full'
                    }`}
                  >
                    File Info
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onEditTags(track);
                    }}
                    style={
                      isMaterial
                        ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                        : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                    }
                    className={`min-h-[36px] px-3.5 text-xs font-semibold hover:opacity-90 ${
                      isMaterial ? 'rounded-xl' : 'vesper-liquid-btn-accent rounded-full'
                    }`}
                  >
                    Edit Tags
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'lyrics' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                <div className="flex items-center gap-2">
                  {lyrics.length > 0 && (
                    <div className={`${isMaterial ? 'vesper-glass-subtle rounded-xl' : 'vesper-liquid-pill'} flex items-center gap-1 px-2 py-1`}>
                      <button
                        type="button"
                        onClick={() => onAdjustLyricsOffset(track.id, -500)}
                        aria-label="Delay lyrics by 0.5 seconds"
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 dark:text-zinc-300 hover:bg-white/40 dark:hover:bg-white/[0.08]"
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
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 dark:text-zinc-300 hover:bg-white/40 dark:hover:bg-white/[0.08]"
                      >
                        <Plus className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                  <span className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                    {lyricsSourceBadge}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {onToggleVocalRemover && (
                    <button
                      type="button"
                      onClick={onToggleVocalRemover}
                      aria-pressed={Boolean(dsp.vocalRemoverEnabled)}
                      title="Toggle Real-Time Karaoke Vocal Reducer"
                      style={
                        dsp.vocalRemoverEnabled
                          ? isMaterial
                            ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                            : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                          : undefined
                      }
                      className={`inline-flex min-h-[36px] items-center gap-1 px-3 text-xs font-semibold transition-colors ${
                        isMaterial
                          ? dsp.vocalRemoverEnabled
                            ? 'rounded-xl'
                            : 'vesper-glass-subtle rounded-xl text-slate-700 dark:text-zinc-200 hover:bg-white/80 dark:hover:bg-white/[0.12]'
                          : dsp.vocalRemoverEnabled
                          ? 'vesper-liquid-btn-accent rounded-full'
                          : 'vesper-liquid-btn rounded-full text-slate-700 dark:text-zinc-200'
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
                      title="Open LRC Sync Maker"
                      className={`inline-flex min-h-[36px] items-center gap-1 px-3 text-xs font-medium text-slate-700 dark:text-zinc-200 ${
                        isMaterial
                          ? 'vesper-glass-subtle rounded-xl hover:bg-white/80 dark:hover:bg-white/[0.12]'
                          : 'vesper-liquid-btn rounded-full'
                      }`}
                    >
                      <Mic2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Sync Maker</span>
                    </button>
                  )}
                  {onOpenShareCard && (
                    <button
                      type="button"
                      onClick={onOpenShareCard}
                      title="Share Lyric Poster Card"
                      className={`inline-flex min-h-[36px] items-center gap-1 px-3 text-xs font-medium text-slate-700 dark:text-zinc-200 ${
                        isMaterial
                          ? 'vesper-glass-subtle rounded-xl hover:bg-white/80 dark:hover:bg-white/[0.12]'
                          : 'vesper-liquid-btn rounded-full'
                      }`}
                    >
                      <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Share</span>
                    </button>
                  )}
                  {lrcExportDoc && (
                    <button
                      type="button"
                      onClick={handleSaveLrcFile}
                      title="Export .lrc file for offline playback"
                      className={`inline-flex min-h-[36px] items-center gap-1 px-3 text-xs font-medium text-slate-700 dark:text-zinc-200 ${
                        isMaterial
                          ? 'vesper-glass-subtle rounded-xl hover:bg-white/80 dark:hover:bg-white/[0.12]'
                          : 'vesper-liquid-btn rounded-full'
                      }`}
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Save .lrc</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isFetchingOnlineLyrics}
                    onClick={() => onFetchOnlineLyrics(track, true)}
                    title="Fetch lyrics online"
                    className={`inline-flex min-h-[36px] items-center gap-1.5 px-3 text-xs font-medium text-slate-700 dark:text-zinc-200 disabled:opacity-50 ${
                      isMaterial
                        ? 'vesper-glass-subtle rounded-xl hover:bg-white/80 dark:hover:bg-white/[0.12]'
                        : 'vesper-liquid-btn rounded-full'
                    }`}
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
                    onClick={() => {
                      onClose();
                      onOpenFullLyrics();
                    }}
                    style={
                      isMaterial
                        ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                        : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                    }
                    className={`inline-flex min-h-[36px] items-center gap-1.5 px-3.5 text-xs font-semibold shadow-sm hover:opacity-90 ${
                      isMaterial ? 'rounded-xl' : 'vesper-liquid-btn-accent rounded-full'
                    }`}
                  >
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Full</span>
                  </button>
                </div>
              </div>

              {lrcSaveNotice && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  {lrcSaveNotice}
                </div>
              )}

              <div
                className="relative rounded-2xl overflow-hidden border border-slate-200/80 dark:border-white/[0.1]"
                style={{
                  background: `linear-gradient(165deg, ${track.dominantColor}24 0%, ${track.dominantColor}12 52%, transparent 100%)`,
                }}
              >
                <div
                  ref={lyricsScrollRef}
                  onWheel={() => {
                    userPauseRef.current = Date.now() + 3000;
                  }}
                  onTouchMove={() => {
                    userPauseRef.current = Date.now() + 3000;
                  }}
                  data-testid="spotify-lyrics-stage"
                  className="spotify-lyrics-mask h-[360px] overflow-y-auto px-5 py-10 space-y-4"
                >
                  {lyrics.length > 0 ? (
                    lyrics.map((line, idx) => {
                      const lineState = getLyricLineVisualState(idx, activeLyricIdx);
                      const isActive = lineState === 'active';
                      const animStyle = resolveLyricsAnimationStyle(librarySettings.lyricsAnimationStyle);
                      return (
                        <button
                          key={`${line.timeSec}-${idx}`}
                          ref={isActive ? lyricsActiveLineRef : null}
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
                                    className={`transition-opacity duration-200 ${
                                      reached ? 'opacity-100' : 'opacity-45'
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
                  ) : plainLyricsText ? (
                    <div className="whitespace-pre-line font-display text-base sm:text-lg font-medium leading-relaxed text-slate-800 dark:text-white/85">
                      {plainLyricsText}
                    </div>
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center text-center space-y-3">
                      <p className="text-sm text-slate-600 dark:text-zinc-300">
                        {onlineLookupError || 'No embedded tag or sidecar .lrc lyrics found yet.'}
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

          {activeTab === 'queue' && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between text-xs text-slate-500 dark:text-zinc-400 px-1 gap-2">
                <div className="flex items-center gap-2">
                  <span>Active Queue ({queue.length})</span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-zinc-500">
                    · {formatDuration(queueRemainingSec)} left
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {onSaveQueueAsPlaylist && queue.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const label = `Queue Mix · ${new Date().toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}`;
                        onSaveQueueAsPlaylist(label);
                        setQueueSavedNotice(`Saved ${queue.length} tracks as "${label}"`);
                      }}
                      className={`inline-flex min-h-[34px] items-center gap-1 px-3 text-[11px] font-semibold text-slate-700 dark:text-zinc-200 ${
                        isMaterial
                          ? 'rounded-lg bg-slate-100 hover:bg-slate-200/80 dark:bg-white/[0.06] dark:hover:bg-white/[0.12]'
                          : 'vesper-liquid-btn rounded-full'
                      }`}
                    >
                      <ListMusic className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                      <span>Save Queue</span>
                    </button>
                  )}
                  {onToggleLockQueue && (
                    <button
                      type="button"
                      onClick={onToggleLockQueue}
                      aria-pressed={librarySettings.lockQueue}
                      style={
                        librarySettings.lockQueue
                          ? isMaterial
                            ? { backgroundColor: `${accentColor}22`, color: accentColor }
                            : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                          : undefined
                      }
                      className={`inline-flex min-h-[34px] items-center gap-1 rounded-full px-3 text-[11px] font-medium ${
                        isMaterial
                          ? 'bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-zinc-300'
                          : librarySettings.lockQueue
                          ? 'vesper-liquid-btn-accent'
                          : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
                      }`}
                    >
                      {librarySettings.lockQueue ? (
                        <Lock className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Unlock className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>{librarySettings.lockQueue ? 'Locked' : 'Lock'}</span>
                    </button>
                  )}
                  <span className="font-mono">{activeModeLabel}</span>
                </div>
              </div>
              {onStartMoodMix && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                  <span className="inline-flex items-center gap-1 shrink-0 text-[11px] font-semibold text-slate-500 dark:text-zinc-400 pr-1">
                    <Radio className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                    <span>Mood Mix</span>
                  </span>
                  {MOOD_MIX_MODES.map((m) => {
                    const selected = activeMoodMixMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        disabled={librarySettings.lockQueue}
                        onClick={() => {
                          onStartMoodMix(m.id, track);
                          setQueueSavedNotice(`${m.label} Mood Mix ready — BPM & energy blended`);
                        }}
                        aria-pressed={selected}
                        style={
                          selected
                            ? isMaterial
                              ? { backgroundColor: accentColor, color: accentInkColor }
                              : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                            : undefined
                        }
                        className={`inline-flex min-h-[34px] shrink-0 items-center px-3 rounded-full text-[11px] font-semibold transition-all disabled:opacity-40 ${
                          selected
                            ? isMaterial
                              ? ''
                              : 'vesper-liquid-btn-accent'
                            : isMaterial
                            ? 'bg-slate-100 dark:bg-white/[0.07] text-slate-700 dark:text-zinc-200 hover:opacity-90'
                            : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
                        }`}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              )}
              {queueSavedNotice && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  {queueSavedNotice}
                </div>
              )}
              <div
                className="divide-y divide-slate-200/70 dark:divide-white/[0.06]"
                onPointerMove={(e) => {
                  if (dragFromRef.current === null) return;
                  const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-queue-row-idx]');
                  const idxAttr = hit?.getAttribute('data-queue-row-idx');
                  if (idxAttr !== null && idxAttr !== undefined) {
                    const over = Number(idxAttr);
                    if (Number.isInteger(over) && over !== dragOverRef.current) {
                      dragOverRef.current = over;
                      setDragOverIdx(over);
                    }
                  }
                }}
                onPointerUp={() => {
                  const from = dragFromRef.current;
                  const to = dragOverRef.current;
                  dragFromRef.current = null;
                  dragOverRef.current = null;
                  setDragFromIdx(null);
                  setDragOverIdx(null);
                  if (from !== null && to !== null && from !== to && !librarySettings.lockQueue) {
                    if (onReorderQueue) {
                      onReorderQueue(from, to);
                    } else {
                      const stepDir = to > from ? 1 : -1;
                      for (let k = from; k !== to; k += stepDir) {
                        onMoveQueueItem(k, stepDir);
                      }
                    }
                  }
                }}
              >
                {queue.map((item, idx) => {
                  const current = item.id === track.id;
                  const isDragging = dragFromIdx === idx;
                  const isDropTarget = dragOverIdx === idx && dragFromIdx !== null && dragFromIdx !== idx;
                  return (
                    <div
                      key={`${item.id}-${idx}`}
                      data-queue-row-idx={idx}
                      draggable={!librarySettings.lockQueue}
                      onDragStart={() => {
                        dragFromRef.current = idx;
                        setDragFromIdx(idx);
                      }}
                      onDragOver={(e) => {
                        if (librarySettings.lockQueue) return;
                        e.preventDefault();
                        if (dragOverRef.current !== idx) {
                          dragOverRef.current = idx;
                          setDragOverIdx(idx);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const from = dragFromRef.current;
                        dragFromRef.current = null;
                        dragOverRef.current = null;
                        setDragFromIdx(null);
                        setDragOverIdx(null);
                        if (from !== null && from !== idx && !librarySettings.lockQueue && onReorderQueue) {
                          onReorderQueue(from, idx);
                        }
                      }}
                      onDragEnd={() => {
                        dragFromRef.current = null;
                        dragOverRef.current = null;
                        setDragFromIdx(null);
                        setDragOverIdx(null);
                      }}
                      className={`flex items-center justify-between gap-2 py-2.5 px-2 rounded-xl transition-colors ${
                        isDropTarget
                          ? 'ring-2 ring-blue-500/70 bg-blue-500/10'
                          : isDragging
                          ? 'opacity-60 bg-slate-900/[0.06] dark:bg-white/[0.06]'
                          : current
                          ? 'bg-slate-900/[0.07] dark:bg-white/[0.09]'
                          : ''
                      }`}
                    >
                      {!librarySettings.lockQueue && (
                        <button
                          type="button"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            dragFromRef.current = idx;
                            dragOverRef.current = idx;
                            setDragFromIdx(idx);
                            setDragOverIdx(idx);
                          }}
                          aria-label={`Drag to reorder ${item.title}`}
                          className="flex h-9 w-7 shrink-0 touch-none cursor-grab active:cursor-grabbing items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:text-zinc-500 dark:hover:text-zinc-200"
                        >
                          <GripVertical className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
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
                          className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-white/40 dark:hover:bg-white/[0.08] disabled:opacity-25"
                        >
                          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={librarySettings.lockQueue || idx === queue.length - 1}
                          onClick={() => onMoveQueueItem(idx, 1)}
                          aria-label={`Move ${item.title} down in queue`}
                          className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-white/40 dark:hover:bg-white/[0.08] disabled:opacity-25"
                        >
                          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={librarySettings.lockQueue}
                          onClick={() => onRemoveQueueItem(idx)}
                          aria-label={`Remove ${item.title} from queue`}
                          className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-red-500/15 hover:text-red-500 dark:hover:text-red-300 disabled:opacity-25"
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

          {activeTab === 'recent' && (
            <div className="divide-y divide-slate-200/70 dark:divide-white/[0.06]">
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
                    className="flex w-full items-center justify-between gap-3 py-2.5 px-2 text-left rounded-xl hover:bg-white/50 dark:hover:bg-white/[0.06]"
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

          {activeTab === 'tags' && (
            <div className="space-y-4" data-testid="file-info-inspector">
              <SignalChainMeter
                track={track}
                activeDac={dac}
                dsp={dsp}
                isPlaying={isPlaying}
                accentColor={accentColor}
                nativeActive={Boolean(nativeUsbStatus?.uacHardwareActive || nativeUsbStatus?.bitPerfectMixerActive)}
                bitPerfectMixerActive={Boolean(nativeUsbStatus?.bitPerfectMixerActive)}
                activeOutputRateHz={nativeUsbStatus?.activeOutputRateHz}
                activeOutputBitDepth={nativeUsbStatus?.activeOutputBitDepth}
                mixerModeLabel={nativeUsbStatus?.mixerModeLabel}
                compact
              />

              <div className={`${isMaterial ? 'vesper-glass-subtle' : 'vesper-glass-inset'} rounded-2xl p-3 space-y-2.5`}>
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
                    style={
                      isMaterial
                        ? { backgroundColor: accentColor, color: accentInkColor }
                        : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                    }
                    className={`min-h-[34px] shrink-0 px-3.5 text-xs font-semibold hover:opacity-90 disabled:opacity-50 ${
                      isMaterial ? 'rounded-xl' : 'vesper-liquid-btn-accent rounded-full'
                    }`}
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
                        {spectralAnalysis.measuredCutoffKhz} / {spectralAnalysis.nyquistKhz} kHz · DR
                        {spectralAnalysis.estimatedDynamicRangeDb}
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
                    <dl className={`${isMaterial ? 'vesper-glass-subtle' : 'vesper-glass-inset'} divide-y divide-slate-200/60 dark:divide-white/[0.06] rounded-2xl px-3 text-xs`}>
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

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEditTags(track);
                }}
                className={`w-full min-h-[42px] text-xs font-semibold text-slate-900 dark:text-zinc-100 transition-colors ${
                  isMaterial
                    ? 'vesper-glass-subtle rounded-xl hover:bg-white/80 dark:hover:bg-white/[0.12]'
                    : 'vesper-liquid-btn rounded-full'
                }`}
              >
                Edit Audio Tags
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
