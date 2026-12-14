import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Bookmark,
  Check,
  Clock,
  Download,
  FileCode2,
  FolderSync,
  Gauge,
  Globe,
  GripVertical,
  History,
  LayoutGrid,
  ListMusic,
  Lock,
  Maximize2,
  Mic2,
  Minus,
  Plus,
  RefreshCw,
  Repeat,
  Repeat1,
  RotateCcw,
  Share2,
  Sliders,
  Star,
  StopCircle,
  Trash2,
  Unlock,
  Usb,
  Volume2,
  X,
} from 'lucide-react';
import { getNativeUsbHardwareStatus } from '../core/androidBridge';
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
import { PLAYER_LAYOUT_OPTIONS } from '../core/seedLibrary';
import {
  analyzeTrackLosslessAuthenticity,
  type SpectrogramAnalysis,
} from '../core/spectrogramAnalyzer';
import { formatTrackToLrcDocument, getLrcDownloadFilename } from '../core/tagCleaner';
import type {
  DacDeviceProfile,
  DspSettings,
  LibrarySettings,
  PlayerLayout,
  RepeatMode,
  Track,
  VisualizerMode,
} from '../core/types';
import { SignalChainMeter } from './SignalChainMeter';
import { SpectrumCanvas } from './SpectrumCanvas';

export type InfoModalTab = 'controls' | 'lyrics' | 'queue' | 'recent' | 'tags';

const PLAY_MODES: { id: RepeatMode; label: string }[] = [
  { id: 'folder', label: 'Folder Next' },
  { id: 'all', label: 'Play All' },
  { id: 'one', label: 'Repeat One' },
  { id: 'once', label: 'Play Once' },
  { id: 'off', label: 'Stop End' },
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
  onOpenFullLyrics: () => void;
  onOpenSyncLyrics?: () => void;
  onOpenShareCard?: () => void;
  onAdjustLyricsOffset: (trackId: string, deltaMs: number) => void;
  onFetchOnlineLyrics: (track: Track, forceRefresh?: boolean) => void;
  onRateTrack: (trackId: string, rating: number) => void;
  onToggleLockQueue?: () => void;
  onSetVolumeStep?: (step: number) => void;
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
  visualizerMode,
  playerLayout,
  isFetchingOnlineLyrics,
  onlineLookupError,
  accentColor,
  accentInkColor,
  usbDacConnected,
  sleepTimerRemainingSec,
  onClose,
  onChangePlayerLayout,
  onSeek,
  onSelectRepeatMode,
  onChangePlaybackSpeed,
  onUpdateSleepTimer,
  onChangeVisualizerMode,
  onSetAbPoint,
  onSelectTrack,
  onMoveQueueItem,
  onReorderQueue,
  onRemoveQueueItem,
  onEditTags,
  onTogglePureMode,
  onConnectUsbDac,
  onOpenDacPanel,
  onOpenEqualizerPanel,
  onOpenFullLyrics,
  onOpenSyncLyrics,
  onOpenShareCard,
  onAdjustLyricsOffset,
  onFetchOnlineLyrics,
  onRateTrack,
  onToggleLockQueue,
  onSetVolumeStep,
}: PlayerInfoSheetProps) {
  const [activeTab, setActiveTab] = useState<InfoModalTab>(initialTab);
  const [spectralAnalysis, setSpectralAnalysis] = useState<SpectrogramAnalysis | null>(null);
  const [spectralBusy, setSpectralBusy] = useState(false);
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const lyricsScrollRef = useRef<HTMLDivElement | null>(null);
  const lyricsActiveLineRef = useRef<HTMLButtonElement | null>(null);
  const userPauseRef = useRef(0);
  const spectralCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragFromRef = useRef<number | null>(null);
  const dragOverRef = useRef<number | null>(null);
  const nativeUsbStatus = getNativeUsbHardwareStatus();

  const isMaterial = librarySettings.theme.appStyle === 'material';
  const isBitPerfectActive = dac.bitPerfectEnabled && dsp.pureMode;
  const routeSummary = formatOutputRoute(track, dac, dsp);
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

  const renderModeIcon = (sizeClass = 'h-3.5 w-3.5') => {
    if (repeatMode === 'one') return <Repeat1 className={sizeClass} aria-hidden="true" />;
    if (repeatMode === 'folder') return <FolderSync className={sizeClass} aria-hidden="true" />;
    if (repeatMode === 'once') return <StopCircle className={sizeClass} aria-hidden="true" />;
    return <Repeat className={sizeClass} aria-hidden="true" />;
  };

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

  const tabButtonClass = (active: boolean) =>
    `flex min-h-[38px] items-center justify-center gap-1 rounded-xl px-2 text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-colors ${
      active
        ? isMaterial
          ? ''
          : 'bg-slate-900 text-white dark:bg-white dark:text-zinc-950 shadow-sm'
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
        isMaterial ? 'bg-slate-900/35 dark:bg-black/65' : 'bg-slate-900/35 dark:bg-black/65 backdrop-blur-md'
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
            className="vesper-glass-subtle flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-700 dark:text-zinc-200 hover:opacity-85"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 pt-3">
          <div
            role="tablist"
            aria-label="Player options and track details"
            className="vesper-glass-subtle grid grid-cols-5 gap-1 rounded-2xl p-1"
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
              {/* 1. 7 Player Layouts Selector */}
              <div className="vesper-glass-subtle rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  <span className="inline-flex items-center gap-1.5">
                    <LayoutGrid className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                    <span>Player Interface Layout</span>
                  </span>
                  <span className="font-mono text-[11px]" style={{ color: accentColor }}>
                    7 Styles
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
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
                              ? {
                                  backgroundColor: 'var(--mat-container)',
                                  color: 'var(--mat-on-container)',
                                  borderColor: 'var(--mat-border-strong)',
                                }
                              : {
                                  backgroundColor: `${accentColor}1c`,
                                  borderColor: accentColor,
                                }
                            : undefined
                        }
                        className={`flex min-h-[48px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
                          active
                            ? 'text-slate-900 dark:text-zinc-50'
                            : 'bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.05] dark:hover:bg-white/[0.09] border-slate-900/[0.09] dark:border-white/[0.09] text-slate-800 dark:text-zinc-200'
                        }`}
                      >
                        <div className="min-w-0">
                          <div
                            className="text-xs font-semibold truncate"
                            style={active && !isMaterial ? { color: accentColor } : undefined}
                          >
                            {opt.name}
                          </div>
                          <div className="text-[10px] opacity-75 truncate">{opt.tagline}</div>
                        </div>
                        {active && (
                          <Check
                            className="h-3.5 w-3.5 shrink-0"
                            style={!isMaterial ? { color: accentColor } : undefined}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Hardware DAC Volume / System Volume */}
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
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-white/[0.1] bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-slate-700 dark:text-zinc-200"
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
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-white/[0.1] bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-slate-700 dark:text-zinc-200"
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
                    Controlled by device buttons (connect USB DAC for 100-step UAC control)
                  </span>
                </div>
              )}

              {/* 3. Output Route & DSP */}
              <div className="vesper-glass-subtle rounded-2xl p-3.5 space-y-2.5">
                <div className="text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  Output Route &amp; Signal Processing
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenDacPanel();
                    }}
                    title={routeSummary}
                    className="inline-flex min-h-[38px] max-w-full items-center gap-2 rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] px-3 py-1.5 font-mono text-xs text-slate-800 dark:text-zinc-100 overflow-hidden"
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
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200"
                  >
                    <span>USB Probe</span>
                  </button>

                  <button
                    type="button"
                    onClick={onTogglePureMode}
                    style={
                      dsp.pureMode
                        ? isMaterial
                          ? {
                              backgroundColor: 'var(--mat-container)',
                              color: 'var(--mat-on-container)',
                              borderColor: 'var(--mat-border-strong)',
                            }
                          : {
                              backgroundColor: `${accentColor}28`,
                              borderColor: `${accentColor}77`,
                              color: accentColor,
                            }
                        : undefined
                    }
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200/80 dark:border-white/[0.1] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200"
                  >
                    <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{dsp.pureMode ? 'Pure Bit-Perfect' : 'DSP Active'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenEqualizerPanel();
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200"
                  >
                    <span>Open 10-Band EQ</span>
                  </button>
                </div>
              </div>

              {/* 4. CUE Chapters (moved cleanly into (i) hub) */}
              {chapters.length > 0 && (
                <div className="vesper-glass-subtle rounded-2xl p-3.5 space-y-2">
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
                                : { backgroundColor: accentColor, color: accentInkColor }
                              : undefined
                          }
                          className={`min-h-[34px] rounded-xl px-2.5 py-1 text-left text-xs font-medium transition-colors ${
                            active
                              ? ''
                              : 'bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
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

              {/* 5. Play Mode */}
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
                        className={`min-h-[36px] rounded-xl px-3 text-xs font-semibold transition-colors ${
                          active
                            ? ''
                            : 'bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
                        }`}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 6. Playback Speed */}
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
                          className={`min-h-[32px] rounded-lg px-2.5 font-mono text-xs font-semibold ${
                            active
                              ? ''
                              : 'bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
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

              {/* 7. Sleep Timer */}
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
                            : 'bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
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
                        : 'bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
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
                          className={`min-h-[30px] rounded-lg px-2.5 font-mono text-[11px] font-semibold ${
                            active
                              ? ''
                              : 'bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-slate-600 dark:text-zinc-300 border border-slate-200/80 dark:border-white/[0.08]'
                          }`}
                        >
                          {fadeSec === 0 ? 'Instant' : `${fadeSec}s`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 8. Visualizer */}
              <SpectrumCanvas
                isPlaying={isPlaying}
                currentTimeSec={effectiveTimeSec}
                accentColor={accentColor}
                accentInkColor={accentInkColor}
                isBitPerfect={isBitPerfectActive}
                mode={visualizerMode}
                onChangeMode={onChangeVisualizerMode}
              />

              {/* 9. A-B Loop */}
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
                    className={`min-h-[34px] rounded-lg px-3 font-mono text-xs font-semibold ${
                      abRepeat.aSec !== null
                        ? ''
                        : 'bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.08] dark:hover:bg-white/[0.12] text-slate-700 dark:text-zinc-200 border border-slate-200/80 dark:border-white/[0.08]'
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
                    className={`min-h-[34px] rounded-lg px-3 font-mono text-xs font-semibold ${
                      abRepeat.bSec !== null
                        ? ''
                        : 'bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.08] dark:hover:bg-white/[0.12] text-slate-700 dark:text-zinc-200 border border-slate-200/80 dark:border-white/[0.08]'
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

              {/* 10. Rating & Tag Editor */}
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
                    onClick={() => setActiveTab('tags')}
                    className="min-h-[36px] rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] px-3 text-xs font-semibold text-slate-800 dark:text-zinc-100"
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
                        : { backgroundColor: accentColor, color: accentInkColor }
                    }
                    className="min-h-[36px] rounded-xl px-3 text-xs font-semibold hover:opacity-90"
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
                    <div className="vesper-glass-subtle flex items-center gap-1 rounded-xl px-2 py-1">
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
                  {onOpenSyncLyrics && (
                    <button
                      type="button"
                      onClick={onOpenSyncLyrics}
                      title="Open LRC Sync Maker"
                      className="vesper-glass-subtle inline-flex min-h-[36px] items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-white/80 dark:hover:bg-white/[0.12]"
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
                      className="vesper-glass-subtle inline-flex min-h-[36px] items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-white/80 dark:hover:bg-white/[0.12]"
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
                      className="vesper-glass-subtle inline-flex min-h-[36px] items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-white/80 dark:hover:bg-white/[0.12]"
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
                    className="vesper-glass-subtle inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-white/80 dark:hover:bg-white/[0.12] disabled:opacity-50"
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
                        : { backgroundColor: accentColor, color: accentInkColor }
                    }
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold shadow-sm hover:opacity-90"
                  >
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Full</span>
                  </button>
                </div>
              </div>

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
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-full px-3 text-[11px] font-medium bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-zinc-300"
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

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEditTags(track);
                }}
                className="vesper-glass-subtle w-full min-h-[42px] rounded-xl text-xs font-semibold text-slate-900 dark:text-zinc-100 hover:bg-white/80 dark:hover:bg-white/[0.12] transition-colors"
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
