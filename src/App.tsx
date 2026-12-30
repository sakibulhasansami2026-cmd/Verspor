import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Megaphone, Usb, Volume2, X } from 'lucide-react';
import { AbxTestModal } from './components/AbxTestModal';
import { AdminConsoleView } from './components/AdminConsoleView';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { BatchEnrichModal, type BatchEnrichFinalPayload } from './components/BatchEnrichModal';
import { BatchTagFixModal } from './components/BatchTagFixModal';
import { DrScannerModal } from './components/DrScannerModal';
import { EarBalanceTestModal } from './components/EarBalanceTestModal';
import { EqualizerView } from './components/EqualizerView';
import { FullLyricsModal } from './components/FullLyricsModal';
import { GlassVolumeOverlay } from './components/GlassVolumeOverlay';
import { HomeView } from './components/HomeView';
import { LibraryView } from './components/LibraryView';
import { LiquidGlassFilter } from './components/LiquidGlassFilter';
import { LyricsSyncEditorModal } from './components/LyricsSyncEditorModal';
import { MiniPlayer } from './components/MiniPlayer';
import { NowPlayingView } from './components/NowPlayingView';
import { PocketGuardOverlay } from './components/PocketGuardOverlay';
import { RingtoneCutterModal } from './components/RingtoneCutterModal';
import { SearchView } from './components/SearchView';
import { SettingsView, type SettingsSubPage } from './components/SettingsView';
import { ShareCardModal } from './components/ShareCardModal';
import { SplashScreen } from './components/SplashScreen';
import { TagEditorModal, type TagEditorSavePayload } from './components/TagEditorModal';
import { TopBar } from './components/TopBar';
import { UsbDacView } from './components/UsbDacView';
import {
  INITIAL_DOCK_SCROLL_STATE,
  expandDockFromCollapsedTap,
  stepDockScrollState,
  type DockScrollState,
} from './components/glass/dockScrollState';
import type { ApkUpdateProgressState } from './components/settings/UpdatesSettingsPage';
import {
  deriveHarmonicPalette,
  ensureReadableAccentHex,
  extractArtworkPalette,
  type ArtworkPalette,
} from './core/artworkColors';
import {
  checkNativeAudioPermission,
  engageNativePocketGuardLock,
  getNativeAppVersionInfo,
  getNativeUsbHardwareStatus,
  getPlatformScanMode,
  hasNativePlaybackEngine,
  isAndroidUserAgent,
  notifyNativePlaybackState,
  releaseNativePocketGuardLock,
  requestNativeAudioPermission,
  requestNativeUsbHardwareAccess,
  saveNativeLocalBackup,
  saveNativeTextFile,
  scanAllNativeDeviceAudio,
  setNativeHardwareVolume,
  setNativeVolumeInterceptEnabled,
  syncNativeTileState,
  syncNativeVolumeLongPressSkip,
  syncSystemBarsToAndroid,
  triggerNativeApkUpdate,
  type NativePlaybackSnapshot,
} from './core/androidBridge';
import {
  DEFAULT_REMOTE_CONFIG,
  DEFAULT_WEB_VERSION,
  isAdminRouteLocation,
  isNewerAppVersion,
  isValidHttpsApkUrl,
  sanitizeRemoteConfig,
  type AppRemoteConfig,
  type InstalledAppVersion,
} from './core/appUpdates';
import {
  fetchPublicAppConfig,
  testFirestoreConnection,
} from './core/firebaseClient';
import { embedMetadataPermanentlyInTrack } from './core/fileEmbedService';
import { SilenceTrimmerTracker } from './core/silenceTrimmer';
import type { ProposedTagFix } from './core/tagCleaner';
import { classifyLyricsText } from './core/tagParser';
import {
  computeSwipeVisualDragPx,
  resolveSwipeNavigationTarget,
  shouldBlockPageSwipe,
  shouldCommitPageSwipe,
} from './core/pageSwipe';
import {
  clearSavedDirectoryHandle,
  collectEntriesFromDirectoryHandle,
  ensureDirectoryPermission,
  loadSavedDirectoryHandle,
  pickDirectoryHandle,
  supportsDirectoryPicker,
} from './core/folderHandles';
import {
  addRecentSearch,
  addTrackNextInQueue,
  buildNestedFolderTree,
  buildOrderedFolderPlaybackQueue,
  buildSimilarSongRadio,
  clampProfileVolumeToSafeLimit,
  clampVolumeStep,
  computeGlassSurfaceTokens,
  createFolderAudioPreset,
  createOutputAudioProfile,
  filterActiveLibrary,
  filterOutHiddenTracks,
  getContrastTextColor,
  getFolderNodeAtPath,
  getOutputProfileKey,
  isSingleFolderQueue,
  removeRecentSearch,
  resolveEffectiveThemeMode,
  resolveNextPlaybackAction,
  resolveOtherAppAudioMode,
  shouldAutoExitPureMode,
  shouldConfirmLoudVolume,
  stepDacVolume100,
  volumeStepToDb,
} from './core/libraryEngine';
import { clearCachedLocalTracks, loadCachedLocalTracks } from './core/localLibraryDb';
import { mergeScannedTracks, scanLocalEntries, scanLocalFileList } from './core/localScanner';
import { fetchOnlineLyrics, readLyricsCache, sanitizeTrackMetadataForLyrics } from './core/lyricsOnline';
import {
  DEFAULT_DSP_SETTINGS,
  DEFAULT_LIBRARY_SETTINGS,
  loadPersistedState,
  parseLocalBackup,
  sanitizeDspSettings,
  savePersistedState,
  serializeLocalBackup,
  type PersistedState,
} from './core/persistence';
import { getAppStyleDescriptor, resolveRootSurfacePalette } from './core/themeStyles';
import type { DrReplayGainResult } from './core/replayGainScanner';
import {
  DEFAULT_EQ_PRESETS,
  MATERIAL_PALETTES,
  SEED_DAC_DEVICES,
} from './core/seedLibrary';
import {
  buildSmartMoodMix,
  computeSmartCrossfadeSec,
  extractActiveLyricLine,
} from './core/moodMixEngine';
import type {
  AppSection,
  CueChapter,
  DacDeviceProfile,
  DiagnosticLogEntry,
  DspSettings,
  EqPreset,
  LibrarySettings,
  LibraryTab,
  MoodMixMode,
  RepeatMode,
  ThemeSettings,
  Track,
} from './core/types';
import {
  buildProfileFromDetectedDac,
  isSameDetectedUsbDevice,
  requestUsbDacPermissionDetailed,
  scanUsbDacsDetailed,
  subscribeUsbDacChanges,
  unlockAudioOutputLabels,
  type DetectedUsbDac,
  type UsbPermissionAttemptResult,
} from './core/usbDetector';
import { ambientNoiseEngine } from './playback/ambientNoiseEngine';
import { vesperAudio } from './playback/audioEngine';
import {
  registerMediaSessionHandlers,
  syncMediaSessionMetadata,
  syncMediaSessionPosition,
} from './playback/mediaSession';

const REMOTE_CONFIG_CACHE_KEY = 'vesper_remote_config_v1';
const HANDLED_UPDATE_VERSION_KEY = 'vesper_handled_update_version_code_v1';

function detectIsAdminRoute(): boolean {
  if (typeof window === 'undefined') return false;
  if (hasNativePlaybackEngine()) return false;
  return isAdminRouteLocation(window.location);
}

function loadCachedRemoteConfig(): AppRemoteConfig {
  if (typeof window === 'undefined') return DEFAULT_REMOTE_CONFIG;
  try {
    const raw = window.localStorage.getItem(REMOTE_CONFIG_CACHE_KEY);
    if (!raw) return DEFAULT_REMOTE_CONFIG;
    return sanitizeRemoteConfig(JSON.parse(raw) as Partial<AppRemoteConfig>);
  } catch {
    return DEFAULT_REMOTE_CONFIG;
  }
}

function loadHandledUpdateVersionCode(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(HANDLED_UPDATE_VERSION_KEY);
    const num = raw ? Number(raw) : 0;
    return Number.isFinite(num) && num > 0 ? num : 0;
  } catch {
    return 0;
  }
}

export default function App() {
  const initialPersisted = useMemo(() => loadPersistedState(), []);

  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => detectIsAdminRoute());
  const [installedVersion] = useState<InstalledAppVersion>(() => {
    const nativeInfo = getNativeAppVersionInfo();
    if (nativeInfo) {
      return { ...nativeInfo, isNativeApk: true };
    }
    return DEFAULT_WEB_VERSION;
  });
  const [remoteConfig, setRemoteConfig] = useState<AppRemoteConfig>(() => loadCachedRemoteConfig());
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateCheckError, setUpdateCheckError] = useState<string | null>(null);
  const [lastUpdateCheckAt, setLastUpdateCheckAt] = useState<string | null>(null);
  const [handledUpdateVersionCode, setHandledUpdateVersionCode] = useState<number>(() =>
    loadHandledUpdateVersionCode()
  );
  const [updateModalDismissedThisLaunch, setUpdateModalDismissedThisLaunch] = useState(false);
  const [announcementDismissed, setAnnouncementDismissed] = useState(false);
  const [apkDownloadProgress, setApkDownloadProgress] = useState<ApkUpdateProgressState>({
    active: false,
    percent: 0,
    phase: 'idle',
    message: '',
  });

  const [activeSection, setActiveSection] = useState<AppSection>('home');
  const [settingsSubPage, setSettingsSubPage] = useState<SettingsSubPage>('hub');
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('hub');
  const [libraryFolderPath, setLibraryFolderPath] = useState<string>('/');
  const [localImportedTracks, setLocalImportedTracks] = useState<Track[]>([]);
  const [cueOverrides, setCueOverrides] = useState<Record<string, CueChapter[]>>({});
  const [persisted, setPersisted] = useState<PersistedState>(initialPersisted);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true
  );
  const [pendingLoudStep, setPendingLoudStep] = useState<number | null>(null);

  const [queue, setQueue] = useState<Track[]>([]);
  const [activeTrackId, setActiveTrackId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [shuffle, setShuffle] = useState(false);
  const [activeMoodMixMode, setActiveMoodMixMode] = useState<MoodMixMode | null>(null);
  const [abRepeat, setAbRepeat] = useState<{ aSec: number | null; bSec: number | null }>({
    aSec: null,
    bSec: null,
  });

  const [isScanning, setIsScanning] = useState(false);
  const [scanStatusNotice, setScanStatusNotice] = useState<string | null>(null);
  const [diagnosticsStatusMessage, setDiagnosticsStatusMessage] = useState<string | null>(null);
  const [dacStudioBypassGuard, setDacStudioBypassGuard] = useState(false);
  const [isFetchingOnlineLyrics, setIsFetchingOnlineLyrics] = useState(false);
  const [onlineLookupError, setOnlineLookupError] = useState<string | null>(null);
  const [detectedUsbDacs, setDetectedUsbDacs] = useState<DetectedUsbDac[]>([]);
  const [hasRedactedAudioOutputs, setHasRedactedAudioOutputs] = useState(false);
  const [usbExclusiveBanner, setUsbExclusiveBanner] = useState<string | null>(null);
  const [fullLyricsOpen, setFullLyricsOpen] = useState(false);
  const [globalSyncEditorOpen, setGlobalSyncEditorOpen] = useState(false);
  const [globalShareCardOpen, setGlobalShareCardOpen] = useState(false);
  const [editingTrack, setEditingTrack] = useState<Track | null>(null);
  const [batchTagFixOpen, setBatchTagFixOpen] = useState(false);
  const [abxOpen, setAbxOpen] = useState(false);
  const [earBalanceOpen, setEarBalanceOpen] = useState(false);
  const [ringtoneTrack, setRingtoneTrack] = useState<Track | null>(null);
  const [drScannerTarget, setDrScannerTarget] = useState<{ tracks: Track[]; scopeTitle: string } | null>(null);
  const [batchEnrichOpen, setBatchEnrichOpen] = useState(false);
  const [backupStatusMessage, setBackupStatusMessage] = useState<string | null>(null);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);
  const sleepDeadlineRef = useRef<number | null>(null);
  const [volumeOverlayVisible, setVolumeOverlayVisible] = useState(false);
  const [pocketGuardOpen, setPocketGuardOpen] = useState(false);
  const dockScrollRef = useRef<DockScrollState>(INITIAL_DOCK_SCROLL_STATE);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [splashVisible, setSplashVisible] = useState(() => !detectIsAdminRoute());

  const volumeTimerRef = useRef<number | null>(null);
  const loudConfirmedThisSessionRef = useRef(false);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const audioFilesInputRef = useRef<HTMLInputElement | null>(null);
  const attemptedLyricsIdsRef = useRef<Set<string>>(new Set());
  const lastConnectedUsbIdRef = useRef<string | null>(null);
  const lastAutoAppliedFolderRef = useRef<string | null>(null);
  const currentTimeRef = useRef(0);
  const lastNonPlayerSectionRef = useRef<AppSection>('home');
  const lastSubReturnSectionRef = useRef<AppSection>('home');
  const initialSessionRef = useRef(initialPersisted.lastPlaybackSession);
  const hydrationDoneRef = useRef(false);
  const persistedRef = useRef(persisted);
  const mainSwipeRef = useRef<HTMLElement | null>(null);
  const pageSwipeSessionRef = useRef<{
    startX: number;
    startY: number;
    startTs: number;
    axis: 'pending' | 'horizontal' | 'cancelled';
  } | null>(null);
  const pageEnterTimerRef = useRef<number | null>(null);
  const [pageSwipeDragX, setPageSwipeDragX] = useState(0);
  const [pageSwipeTabOffset, setPageSwipeTabOffset] = useState<number | null>(null);
  const [pageEnterAnim, setPageEnterAnim] = useState<'left' | 'right' | null>(null);

  useEffect(() => {
    const syncRoute = () => setIsAdminRoute(detectIsAdminRoute());
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  const refreshRemoteConfig = useCallback(async () => {
    setCheckingUpdate(true);
    setUpdateCheckError(null);
    try {
      const fetched = await fetchPublicAppConfig();
      if (fetched) {
        setRemoteConfig(fetched);
        try {
          window.localStorage.setItem(REMOTE_CONFIG_CACHE_KEY, JSON.stringify(fetched));
        } catch {
          // ignore cache error
        }
      }
      setLastUpdateCheckAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    } catch (err) {
      setUpdateCheckError(
        err instanceof Error ? err.message : 'Unable to reach update server right now.'
      );
    } finally {
      setCheckingUpdate(false);
    }
  }, []);

  useEffect(() => {
    void testFirestoreConnection();
    void refreshRemoteConfig();
  }, [refreshRemoteConfig]);

  const latestRemoteVersionCodeRef = useRef(remoteConfig.latestVersionCode);
  useEffect(() => {
    latestRemoteVersionCodeRef.current = remoteConfig.latestVersionCode;
  }, [remoteConfig.latestVersionCode]);

  const markUpdateVersionHandled = useCallback((versionCode: number) => {
    setHandledUpdateVersionCode((prev) => {
      const next = Math.max(prev, versionCode);
      try {
        window.localStorage.setItem(HANDLED_UPDATE_VERSION_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const win = window as unknown as {
      __vesperOnApkUpdateProgress?: (pct: number, phase: string, message: string) => void;
    };
    win.__vesperOnApkUpdateProgress = (pct, phase, message) => {
      const normalizedPhase =
        phase === 'downloading' ||
        phase === 'installing' ||
        phase === 'permission_required' ||
        phase === 'error'
          ? phase
          : 'idle';
      setApkDownloadProgress({
        active: normalizedPhase === 'downloading',
        percent: Math.max(0, Math.min(100, Math.round(pct))),
        phase: normalizedPhase,
        message: message || '',
      });
      if (normalizedPhase === 'installing') {
        markUpdateVersionHandled(latestRemoteVersionCodeRef.current);
      }
    };
    return () => {
      delete win.__vesperOnApkUpdateProgress;
    };
  }, [markUpdateVersionHandled]);

  useEffect(() => {
    if (
      activeSection === 'home' ||
      activeSection === 'library' ||
      activeSection === 'search' ||
      activeSection === 'settings'
    ) {
      lastNonPlayerSectionRef.current = activeSection;
    }
  }, [activeSection]);

  useEffect(() => {
    currentTimeRef.current = currentTimeSec;
  }, [currentTimeSec]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    dockScrollRef.current = INITIAL_DOCK_SCROLL_STATE;
    setDockCollapsed(false);
  }, [activeSection, libraryTab]);

  useEffect(() => {
    if (activeSection === 'playing') {
      dockScrollRef.current = INITIAL_DOCK_SCROLL_STATE;
      setDockCollapsed(false);
      return;
    }
    let rafId = 0;
    const flush = () => {
      rafId = 0;
      const prev = dockScrollRef.current;
      const next = stepDockScrollState(prev, window.scrollY);
      dockScrollRef.current = next;
      if (next.collapsed !== prev.collapsed) {
        setDockCollapsed(next.collapsed);
      }
    };
    const handleScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(flush);
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [activeSection]);

  const repeatMode = persisted.repeatMode;

  const appendLog = useCallback(
    (category: DiagnosticLogEntry['category'], message: string) => {
      setPersisted((prev) => ({
        ...prev,
        diagnosticLogs: [
          ...prev.diagnosticLogs.slice(-79),
          { timestamp: new Date().toISOString(), category, message },
        ],
      }));
    },
    []
  );

  // Merge user local tracks + overrides + cached lyrics + CUE chapters (no built-in demo tracks)
  const allRawTracks = useMemo(() => {
    return localImportedTracks.map((t) => {
      const ov = persisted.trackOverrides[t.id];
      const cues = cueOverrides[t.album];
      const merged: Track = {
        ...t,
        ...(ov ?? {}),
        ...(cues ? { cueChapters: cues } : {}),
      };
      if (!merged.lrcLyrics && !merged.plainLyrics) {
        const meta = sanitizeTrackMetadataForLyrics(merged);
        const cached =
          readLyricsCache(merged.artist, merged.title) ??
          readLyricsCache(meta.primaryArtist || meta.artist, meta.title);
        if (cached) {
          merged.lrcLyrics = cached.syncedLyrics;
          merged.plainLyrics = cached.plainLyrics;
          merged.lyricsSource = 'online';
        }
      }
      return merged;
    });
  }, [
    localImportedTracks,
    persisted.trackOverrides,
    cueOverrides,
  ]);

  const activeTracks = useMemo(
    () =>
        filterOutHiddenTracks(
          filterActiveLibrary(
            allRawTracks,
            persisted.librarySettings.excludedFolders,
            persisted.librarySettings.includedFolders
          ),
          persisted.hiddenTrackIds ?? []
        ),
    [
      allRawTracks,
      persisted.librarySettings.excludedFolders,
      persisted.librarySettings.includedFolders,
      persisted.hiddenTrackIds,
    ]
  );

  const nestedFolderRoot = useMemo(() => buildNestedFolderTree(activeTracks), [activeTracks]);

  const recentTracks = useMemo(
    () =>
      persisted.recentlyPlayedIds
        .map((id) => activeTracks.find((t) => t.id === id))
        .filter((t): t is Track => Boolean(t)),
    [persisted.recentlyPlayedIds, activeTracks]
  );

  const activeDac = useMemo(
    () =>
      persisted.dacProfiles.find((d) => d.id === persisted.activeDacId) ??
      persisted.dacProfiles[0],
    [persisted.dacProfiles, persisted.activeDacId]
  );

  const currentTrack = useMemo(
    () =>
      activeTracks.find((t) => t.id === activeTrackId) ??
      queue.find((t) => t.id === activeTrackId) ??
      activeTracks[0] ??
      null,
    [activeTracks, queue, activeTrackId]
  );

  const theme = persisted.librarySettings.theme;
  const isGlassTheme = theme.appStyle === 'mornye' || theme.appStyle === 'midnight-matcha';
  const rawThemeMode = resolveEffectiveThemeMode(theme.mode, systemPrefersDark);
  const effectiveThemeMode: 'light' | 'dark' | 'amoled' =
    isGlassTheme && rawThemeMode === 'light' ? 'amoled' : rawThemeMode;
  const activeMaterialPalette =
    MATERIAL_PALETTES.find((p) => p.id === theme.materialPaletteId) ?? MATERIAL_PALETTES[0];

  const [artPalette, setArtPalette] = useState<ArtworkPalette>(() =>
    deriveHarmonicPalette(theme.accentColor)
  );

  useEffect(() => {
    let active = true;
    const baseColor = currentTrack?.dominantColor ?? theme.accentColor;
    const seedKey = currentTrack ? `${currentTrack.album}::${currentTrack.artist}` : undefined;
    setArtPalette(deriveHarmonicPalette(baseColor, seedKey));
    void extractArtworkPalette(currentTrack?.artUrl, baseColor, seedKey).then((palette) => {
      if (active) setArtPalette(palette);
    });
    return () => {
      active = false;
    };
  }, [currentTrack?.id, currentTrack?.artUrl, currentTrack?.dominantColor, currentTrack?.album, currentTrack?.artist, theme.accentColor]);

  const rawAccent =
    theme.dynamicFromArt && currentTrack
      ? artPalette.primary
      : theme.appStyle === 'material'
      ? activeMaterialPalette.accent
      : theme.accentColor;
  const effectiveAccent = ensureReadableAccentHex(rawAccent, effectiveThemeMode);
  const accentInkColor = getContrastTextColor(effectiveAccent);
  const isMaterial = theme.appStyle === 'material';

  // Follow OS dark/light preference when theme.mode === 'system'
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Sync Tailwind dark class, Mornye liquid-glass & Material You tokens, animations, fonts & UI scale on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', isGlassTheme || effectiveThemeMode !== 'light');
    root.dataset.appStyle = theme.appStyle;
    root.dataset.glassTheme = isGlassTheme ? 'true' : 'false';
    root.dataset.glassFull = theme.alwaysUseBlur ? 'true' : 'false';
    root.dataset.noBlur = theme.alwaysUseBlur ? 'false' : 'true';
    root.dataset.flatLayout = theme.flatLayout ? 'true' : 'false';
    root.dataset.minimalUi = theme.minimalUi ? 'true' : 'false';
    vesperAudio.setMeshSyncOffsetMs(theme.meshSyncOffsetMs ?? 0);
    root.style.setProperty('--vesper-accent', effectiveAccent);

    const accentClean = effectiveAccent.trim().replace(/^#/, '');
    const accentRgb = /^[0-9a-fA-F]{6}$/.test(accentClean)
      ? `${parseInt(accentClean.slice(0, 2), 16)}, ${parseInt(accentClean.slice(2, 4), 16)}, ${parseInt(accentClean.slice(4, 6), 16)}`
      : '59, 130, 246';
    root.style.setProperty('--lg-accent', effectiveAccent);
    root.style.setProperty('--lg-accent-rgb', accentRgb);

    const isLightMat = effectiveThemeMode === 'light';
    const isAmoledMat = effectiveThemeMode === 'amoled';
    const matBg = isAmoledMat
      ? '#000000'
      : isLightMat
      ? activeMaterialPalette.lightBg
      : activeMaterialPalette.darkBg;
    root.style.setProperty('--mat-bg', matBg);
    root.style.setProperty(
      '--mat-card',
      isAmoledMat ? '#0d1015' : isLightMat ? activeMaterialPalette.lightCard : activeMaterialPalette.darkCard
    );
    root.style.setProperty(
      '--mat-card-alt',
      isAmoledMat ? '#161b22' : isLightMat ? activeMaterialPalette.lightCardAlt : activeMaterialPalette.darkCardAlt
    );
    root.style.setProperty(
      '--mat-container',
      isLightMat ? activeMaterialPalette.lightContainer : activeMaterialPalette.primaryContainer
    );
    root.style.setProperty(
      '--mat-on-container',
      isLightMat ? activeMaterialPalette.lightOnContainer : activeMaterialPalette.onPrimaryContainer
    );
    root.style.setProperty(
      '--mat-border',
      isLightMat ? 'rgba(15, 23, 42, 0.09)' : isAmoledMat ? 'rgba(255, 255, 255, 0.11)' : 'rgba(255, 255, 255, 0.08)'
    );
    root.style.setProperty(
      '--mat-border-strong',
      isLightMat ? 'rgba(15, 23, 42, 0.16)' : isAmoledMat ? 'rgba(255, 255, 255, 0.18)' : 'rgba(255, 255, 255, 0.14)'
    );

    const styleDesc = getAppStyleDescriptor(theme.appStyle);
    const customSurface = resolveRootSurfacePalette(theme.appStyle, effectiveThemeMode);
    const matCardResolved = isAmoledMat
      ? '#0d1015'
      : isLightMat
      ? activeMaterialPalette.lightCard
      : activeMaterialPalette.darkCard;
    const matCardAltResolved = isAmoledMat
      ? '#161b22'
      : isLightMat
      ? activeMaterialPalette.lightCardAlt
      : activeMaterialPalette.darkCardAlt;
    const fallbackBg = isAmoledMat
      ? '#000000'
      : isLightMat
      ? '#f4f5f8'
      : '#090A0F';
    const fallbackCard = isMaterial ? matCardResolved : isAmoledMat ? '#0d1015' : isLightMat ? '#ffffff' : '#131620';
    const fallbackCardAlt = isMaterial ? matCardAltResolved : isAmoledMat ? '#161b22' : isLightMat ? '#eef1f6' : '#1b1f2c';
    const fallbackBorder = isLightMat
      ? 'rgba(15, 23, 42, 0.09)'
      : 'rgba(255, 255, 255, 0.1)';
    const fallbackBorderStrong = isLightMat
      ? 'rgba(15, 23, 42, 0.18)'
      : 'rgba(255, 255, 255, 0.2)';

    const resolvedBg = customSurface?.bg ?? (isMaterial ? matBg : fallbackBg);
    root.style.setProperty('--theme-bg', resolvedBg);
    root.style.setProperty('--theme-surface', customSurface?.card ?? fallbackCard);
    root.style.setProperty('--theme-surface-alt', customSurface?.cardAlt ?? fallbackCardAlt);
    root.style.setProperty('--theme-border', customSurface?.border ?? fallbackBorder);
    root.style.setProperty('--theme-border-strong', customSurface?.borderStrong ?? fallbackBorderStrong);
    if (document.body) {
      document.body.style.backgroundColor = resolvedBg;
      document.body.style.color = isLightMat ? '#0f172a' : '#f4f4f5';
    }
    syncSystemBarsToAndroid(resolvedBg, isLightMat);

    const glassTokens = computeGlassSurfaceTokens({
      clarityPct: theme.glassClarityPct ?? 50,
      mode: effectiveThemeMode,
      alwaysUseBlur: theme.alwaysUseBlur,
      glassOutlines: theme.glassOutlines,
    });
    const clarityClamped = Math.max(0, Math.min(100, Number(theme.glassClarityPct ?? 50)));
    const clarityNorm = clarityClamped / 100;
    const tintFactor = 1 - clarityNorm;
    // Piecewise Glass Clarity mapping:
    //   0%  -> rich frosted smoke (tint 0.76, blur 28px, refractBlur 8.8px)
    //   50% -> matches PREVIOUS 100% (tint 0.24, blur 18px, refractBlur 5.0px)
    //   100%-> ultra crystal-clear water glass (tint 0.04, blur 4px, refractBlur 0.6px)
    const lgTintAlpha = theme.alwaysUseBlur
      ? clarityNorm <= 0.5
        ? 0.76 - (clarityNorm / 0.5) * 0.52
        : 0.24 - ((clarityNorm - 0.5) / 0.5) * 0.20
      : 0.86 + 0.10 * tintFactor;
    const rawStrength = Number(theme.liquidGlassStrengthPct);
    const lgStrengthPct = Number.isFinite(rawStrength)
      ? Math.max(0, Math.min(100, Math.round(rawStrength)))
      : 50;
    const lgRefractStrength = lgStrengthPct / 50; // 0..2.0 (50% => 1.0 baseline, 100% => 2.0 max)
    const rawColorDistortion = Number(theme.liquidGlassColorDistortionPct);
    const lgColorDistortionPct = Number.isFinite(rawColorDistortion)
      ? Math.max(0, Math.min(100, Math.round(rawColorDistortion)))
      : 50;
    const lgColorBoost =
      lgColorDistortionPct <= 50
        ? lgColorDistortionPct / 50
        : 1 + ((lgColorDistortionPct - 50) / 50) * 0.65; // 0 => neutral (100% sat), 50 => 1.0 baseline, 100 => 1.65 vivid
    const lgBlurPx = theme.alwaysUseBlur
      ? clarityNorm <= 0.5
        ? Math.round(28 - (clarityNorm / 0.5) * 10)
        : Math.round(18 - ((clarityNorm - 0.5) / 0.5) * 14)
      : 0;
    const baseRefractBlur =
      clarityNorm <= 0.5
        ? 8.8 - (clarityNorm / 0.5) * 3.8
        : 5.0 - ((clarityNorm - 0.5) / 0.5) * 4.4;
    const lgRefractBlurPx = theme.alwaysUseBlur
      ? Number(Math.max(0.5, Math.min(11, baseRefractBlur + (1 - Math.min(1, lgRefractStrength)) * 1.4)).toFixed(2))
      : 0;

    root.classList.toggle('vesper-android-webview', hasNativePlaybackEngine());
    root.dataset.glassOutlines = String(Boolean(theme.glassOutlines));
    root.dataset.activeSection = activeSection;
    root.style.setProperty('--vesper-glass-outline-alpha', String(glassTokens.outlineAlpha));
    root.style.setProperty('--vesper-ui-scale', `${theme.interfaceScalePct}%`);
    root.style.setProperty(
      '--vesper-anim-factor',
      theme.heroAnimations ? String(100 / Math.max(50, theme.animationSpeedPct)) : '0.01'
    );
    root.style.setProperty('--vesper-glass-blur', `${glassTokens.blurPx}px`);
    root.style.setProperty('--vesper-glass-blur-subtle', `${glassTokens.subtleBlurPx}px`);
    root.style.setProperty('--vesper-glass-top', glassTokens.topRgba);
    root.style.setProperty('--vesper-glass-mid', glassTokens.midRgba);
    root.style.setProperty('--vesper-glass-bottom', glassTokens.bottomRgba);
    root.style.setProperty('--vesper-glass-subtle-bg', glassTokens.subtleRgba);
    root.style.setProperty('--vesper-glass-bar-top', glassTokens.barTopRgba);
    root.style.setProperty('--vesper-glass-bar-mid', glassTokens.barMidRgba);
    root.style.setProperty('--vesper-glass-bar-bottom', glassTokens.barBottomRgba);
    root.style.setProperty('--lg-blur', `${lgBlurPx}px`);
    root.style.setProperty('--lg-refract-blur', `${lgRefractBlurPx}px`);
    root.style.setProperty('--lg-refract-strength', lgRefractStrength.toFixed(3));
    root.style.setProperty('--lg-color-boost', lgColorBoost.toFixed(3));
    root.style.setProperty('--lg-saturate', `${Math.round(100 + 85 * lgColorBoost)}%`);
    root.style.setProperty('--lg-tint', lgTintAlpha.toFixed(3));
    root.style.setProperty('--lg-outline', theme.glassOutlines ? glassTokens.outlineAlpha.toFixed(3) : '0');

    const existingStyle = document.getElementById('vesper-custom-font');
    if (theme.customFontDataUrl && theme.customFontName) {
      const styleEl = existingStyle ?? document.createElement('style');
      styleEl.id = 'vesper-custom-font';
      styleEl.textContent = `@font-face { font-family: 'VesperUserFont'; src: url('${theme.customFontDataUrl}'); font-display: swap; }`;
      if (!existingStyle) document.head.appendChild(styleEl);
      root.style.setProperty('--font-sans', `'VesperUserFont', 'DM Sans', system-ui, sans-serif`);
      root.style.setProperty('--font-display', `'VesperUserFont', 'Outfit', system-ui, sans-serif`);
    } else {
      if (existingStyle) existingStyle.remove();
      if (theme.useSystemFont) {
        root.style.setProperty('--font-sans', `system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`);
        root.style.setProperty('--font-display', `system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`);
      } else {
        root.style.setProperty('--font-sans', styleDesc.bodyFont);
        root.style.setProperty('--font-display', styleDesc.displayFont);
      }
    }
  }, [
    isGlassTheme,
    effectiveThemeMode,
    theme.appStyle,
    activeMaterialPalette,
    theme.glassIntensityPct,
    theme.glassClarityPct,
    theme.liquidGlassStrengthPct,
    theme.liquidGlassColorDistortionPct,
    theme.glassOutlines,
    theme.alwaysUseBlur,
    theme.flatLayout,
    theme.minimalUi,
    theme.meshSyncOffsetMs,
    theme.useSystemFont,
    theme.customFontDataUrl,
    theme.customFontName,
    theme.heroAnimations,
    theme.animationSpeedPct,
    theme.interfaceScalePct,
    effectiveAccent,
    activeSection,
  ]);

  // Debounced persistence to localStorage so playback ticks never block the main thread
  useEffect(() => {
    const timer = window.setTimeout(() => {
      savePersistedState(persisted);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [persisted]);

  // Auto-dismiss USB / audio output toast banner after 3.6s
  useEffect(() => {
    if (!usbExclusiveBanner) return;
    const timer = window.setTimeout(() => {
      setUsbExclusiveBanner(null);
    }, 3600);
    return () => window.clearTimeout(timer);
  }, [usbExclusiveBanner]);

  // Sync DSP & hardware DAC gain whenever track/DSP/DAC/queue/output flags change
  useEffect(() => {
    const otherAppAudioMode = resolveOtherAppAudioMode(persisted.librarySettings);
    vesperAudio.applyDspAndVolume(currentTrack, persisted.dsp, activeDac, {
      repeatMode: persisted.repeatMode,
      shuffle,
      gaplessPlayback: persisted.librarySettings.gaplessPlayback,
      skipSilence: persisted.librarySettings.skipSilence,
      ignoreAudioFocus: otherAppAudioMode === 'ignore',
      otherAppAudioMode,
    });
  }, [
    currentTrack,
    persisted.dsp,
    activeDac,
    persisted.repeatMode,
    shuffle,
    persisted.librarySettings.gaplessPlayback,
    persisted.librarySettings.skipSilence,
    persisted.librarySettings.ignoreAudioFocus,
    persisted.librarySettings.otherAppAudioMode,
  ]);

  const activeEqPreset = useMemo(
    () =>
      persisted.eqPresets.find((p) => p.id === persisted.dsp.activePresetId) ??
      persisted.eqPresets[0] ??
      null,
    [persisted.eqPresets, persisted.dsp.activePresetId]
  );

  const activeLiveLyricLine = useMemo(
    () => extractActiveLyricLine(currentTrack, currentTimeSec),
    [currentTrack, currentTimeSec]
  );

  const lastSentTileSignatureRef = useRef<string>('');

  // Configure Smart Auto-Crossfade + Prebuffer next track when Gapless or Crossfade is active
  useEffect(() => {
    const idx = currentTrack ? queue.findIndex((t) => t.id === currentTrack.id) : -1;
    const nextTrack = idx >= 0 && idx + 1 < queue.length ? queue[idx + 1] : null;
    const smartCrossfadeSec = computeSmartCrossfadeSec(currentTrack, nextTrack, {
      dsp: persisted.dsp,
      librarySettings: persisted.librarySettings,
    });
    vesperAudio.configureSmartCrossfade({
      crossfadeSec: smartCrossfadeSec,
      nextTrack,
    });
    if (isPlaying && nextTrack && (persisted.librarySettings.gaplessPlayback || smartCrossfadeSec > 0)) {
      vesperAudio.prebufferNextTrack(nextTrack, smartCrossfadeSec > 0);
    }
  }, [
    isPlaying,
    currentTrack,
    queue,
    persisted.dsp,
    persisted.librarySettings,
  ]);

  const isUsbDacConnected = Boolean(
    detectedUsbDacs.some((d) => d.connectionType !== 'Bluetooth LDAC') ||
      getNativeUsbHardwareStatus()?.usbConnected
  );

  // Keep Android hardware volume key interception & pocket volume long-press skip in sync
  useEffect(() => {
    setNativeVolumeInterceptEnabled(
      Boolean(isUsbDacConnected && activeDac.isDetectedLive && activeDac.usbExclusiveMode)
    );
  }, [isUsbDacConnected, activeDac.isDetectedLive, activeDac.usbExclusiveMode]);

  useEffect(() => {
    syncNativeVolumeLongPressSkip(Boolean(persisted.librarySettings.volumeLongPressSkip));
  }, [persisted.librarySettings.volumeLongPressSkip]);

  const switchActiveDacWithMemory = useCallback(
    (
      prev: PersistedState,
      nextDacId: string,
      candidateProfiles?: DacDeviceProfile[],
      forcePureIfUnsaved = false
    ): PersistedState => {
      const profiles = candidateProfiles ?? prev.dacProfiles;
      const prevDac = prev.dacProfiles.find((d) => d.id === prev.activeDacId);
      const nextProfilesMap = { ...(prev.savedOutputProfiles ?? {}) };

      if (prevDac && prevDac.id !== nextDacId) {
        const prevKey = getOutputProfileKey(prevDac);
        const prevLimit = nextProfilesMap[prevKey]?.safeVolumeLimitStep;
        nextProfilesMap[prevKey] = createOutputAudioProfile(prevDac, prev.dsp, prevLimit);
      }

      const targetDac = profiles.find((d) => d.id === nextDacId);
      const nextKey = targetDac ? getOutputProfileKey(targetDac) : null;
      const autoSwitch = prev.librarySettings.autoSwitchProfilePerOutput;
      const savedTargetProfile = autoSwitch && nextKey ? nextProfilesMap[nextKey] : undefined;

      const restoredVolStep = savedTargetProfile
        ? clampProfileVolumeToSafeLimit(
            savedTargetProfile.volumeStep,
            savedTargetProfile.safeVolumeLimitStep
          )
        : targetDac
        ? clampProfileVolumeToSafeLimit(
            targetDac.volumeStep,
            nextKey ? nextProfilesMap[nextKey]?.safeVolumeLimitStep : undefined
          )
        : 75;

      const patchedProfiles =
        savedTargetProfile && targetDac
          ? profiles.map((d) =>
              d.id === targetDac.id
                ? {
                    ...d,
                    volumeStep: restoredVolStep,
                    currentDb: volumeStepToDb(restoredVolStep, d),
                  }
                : d
            )
          : profiles;

      const nextDsp: DspSettings = savedTargetProfile
        ? sanitizeDspSettings(savedTargetProfile.dsp, DEFAULT_DSP_SETTINGS)
        : forcePureIfUnsaved
        ? { ...prev.dsp, pureMode: true }
        : prev.dsp;

      return {
        ...prev,
        dacProfiles: patchedProfiles,
        activeDacId: nextDacId,
        savedOutputProfiles: nextProfilesMap,
        dsp: nextDsp,
      };
    },
    []
  );

  const activateDetectedUsbDac = useCallback(
    (detected: DetectedUsbDac, showBanner = true) => {
      let resolvedStep = 75;
      setPersisted((prev) => {
        const idx = prev.dacProfiles.findIndex(
          (d) =>
            d.id === detected.id ||
            d.name.toLowerCase() === detected.modelName.toLowerCase() ||
            (detected.vendorId !== undefined &&
              d.usbVendorId === detected.vendorId &&
              d.usbProductId === detected.productId)
        );
        const existing = idx >= 0 ? prev.dacProfiles[idx] : undefined;
        const nextProfile = buildProfileFromDetectedDac(detected, existing);
        const nextProfiles =
          idx >= 0
            ? prev.dacProfiles.map((p, i) => (i === idx ? nextProfile : p))
            : [nextProfile, ...prev.dacProfiles];

        const switched = switchActiveDacWithMemory(
          prev,
          nextProfile.id,
          nextProfiles,
          detected.connectionType !== 'Bluetooth LDAC'
        );
        resolvedStep = clampVolumeStep(
          switched.dacProfiles.find((d) => d.id === nextProfile.id)?.volumeStep ?? 75
        );
        return switched;
      });
      if (detected.sinkDeviceId) {
        void vesperAudio.setOutputSinkId(detected.sinkDeviceId);
      }
      if (detected.connectionType !== 'Bluetooth LDAC') {
        requestNativeUsbHardwareAccess();
      }
      const targetKey =
        detected.vendorId !== undefined && detected.productId !== undefined && detected.vendorId > 0
          ? `usb:${detected.vendorId}:${detected.productId}`
          : `dac:${detected.id}`;
      const savedProfile = persistedRef.current.librarySettings.autoSwitchProfilePerOutput
        ? persistedRef.current.savedOutputProfiles?.[targetKey]
        : undefined;
      const targetStep = clampProfileVolumeToSafeLimit(
        savedProfile?.volumeStep ?? resolvedStep,
        savedProfile?.safeVolumeLimitStep
      );
      if (detected.connectionType !== 'Bluetooth LDAC') {
        setNativeHardwareVolume(
          targetStep,
          detected.vendorId ?? 0,
          detected.productId ?? 0,
          true
        );
      }
      if (showBanner) {
        setUsbExclusiveBanner(
          savedProfile
            ? `Restored Audio Profile · ${detected.modelName} (Cap ${savedProfile.safeVolumeLimitStep ?? 100}%)`
            : detected.connectionType === 'Bluetooth LDAC'
            ? `Bluetooth Audio Active · ${detected.modelName}`
            : `USB Exclusive Bit-Perfect Enabled · ${detected.modelName}`
        );
      }
      appendLog(
        'DAC',
        savedProfile
          ? `Audio output connected (${detected.modelName}); restored per-device DSP & volume cap.`
          : `Audio output connected (${detected.modelName}); active route configured.`
      );
    },
    [appendLog, switchActiveDacWithMemory]
  );

  // Automatic USB DAC plug-and-play detection (Native Android + MediaDevices + WebUSB)
  useEffect(() => {
    let active = true;
    const syncUsbDacs = async () => {
      const report = await scanUsbDacsDetailed();
      if (!active) return;
      const physicalDevices = report.devices.filter((d) => d.connectionType !== 'Bluetooth LDAC');
      setDetectedUsbDacs(physicalDevices);
      setHasRedactedAudioOutputs(report.hasRedactedAudioOutputs);

      if (physicalDevices.length > 0) {
        const primary = physicalDevices[0];
        if (!isSameDetectedUsbDevice(lastConnectedUsbIdRef.current, activeDacRef.current, primary)) {
          lastConnectedUsbIdRef.current = primary.id;
          activateDetectedUsbDac(primary, true);
        } else {
          lastConnectedUsbIdRef.current = primary.id;
        }
      } else {
        const wasConnected = lastConnectedUsbIdRef.current !== null;
        lastConnectedUsbIdRef.current = null;
        setUsbExclusiveBanner(null);
        const shouldRevertLegacyUsbProfile = activeDacRef.current.connectionType === 'USB-C OTG';
        if (wasConnected || shouldRevertLegacyUsbProfile) {
          setPersisted((prev) => {
            const cleanedProfiles = prev.dacProfiles.map((d) =>
              d.isDetectedLive || d.connectionType === 'USB-C OTG'
                ? { ...d, isDetectedLive: false, usbExclusiveMode: false }
                : d
            );
            const hasInternal = cleanedProfiles.some((d) => d.id === 'internal-ldac');
            const targetId =
              shouldRevertLegacyUsbProfile && hasInternal ? 'internal-ldac' : prev.activeDacId;
            return switchActiveDacWithMemory(prev, targetId, cleanedProfiles, false);
          });
        }
        if (wasConnected) {
          if (isPlayingRef.current) {
            setIsPlaying(false);
            vesperAudio.setPlayingState(false, currentTrackRef.current, dspRef.current, activeDacRef.current);
            appendLog('PLAYBACK', 'External USB DAC disconnected; playback paused.');
          } else {
            appendLog('DAC', 'External USB DAC disconnected; reverted to internal audio profile.');
          }
        }
      }
    };

    void syncUsbDacs();
    const unsubscribe = subscribeUsbDacChanges(() => {
      void syncUsbDacs();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [activateDetectedUsbDac, appendLog, switchActiveDacWithMemory]);

  const handleConnectUsbDac = useCallback(async (): Promise<UsbPermissionAttemptResult> => {
    requestNativeUsbHardwareAccess();
    const attempt = await requestUsbDacPermissionDetailed();
    if (attempt.device && attempt.device.connectionType !== 'Bluetooth LDAC') {
      lastConnectedUsbIdRef.current = attempt.device.id;
      setDetectedUsbDacs((prev) => [
        attempt.device!,
        ...prev.filter((d) => d.id !== attempt.device!.id),
      ]);
      activateDetectedUsbDac(attempt.device, true);
      return attempt;
    }
    const report = await scanUsbDacsDetailed();
    const physicalDevices = report.devices.filter((d) => d.connectionType !== 'Bluetooth LDAC');
    setHasRedactedAudioOutputs(report.hasRedactedAudioOutputs);
    if (physicalDevices.length > 0) {
      lastConnectedUsbIdRef.current = physicalDevices[0].id;
      setDetectedUsbDacs(physicalDevices);
      activateDetectedUsbDac(physicalDevices[0], true);
      return { device: physicalDevices[0], reason: 'audiooutput-detected' };
    }
    return attempt;
  }, [activateDetectedUsbDac]);

  const handleUnlockAudioLabels = useCallback(async (): Promise<number> => {
    const report = await unlockAudioOutputLabels();
    const physicalDevices = report.devices.filter((d) => d.connectionType !== 'Bluetooth LDAC');
    setDetectedUsbDacs(physicalDevices);
    setHasRedactedAudioOutputs(report.hasRedactedAudioOutputs);
    if (physicalDevices.length > 0) {
      lastConnectedUsbIdRef.current = physicalDevices[0].id;
      activateDetectedUsbDac(physicalDevices[0], true);
    }
    return physicalDevices.length;
  }, [activateDetectedUsbDac]);

  const userInteractedPlaybackRef = useRef(false);

  // Hydrate offline IndexedDB cached tracks + native Android MediaStore + saved DirectoryHandle on launch
  useEffect(() => {
    let cancelled = false;
    const restoreSessionForTracks = (tracks: Track[]) => {
      // Never overwrite current track/position if user has already started/paused/seeked playback
      if (userInteractedPlaybackRef.current || isPlayingRef.current || vesperAudio.isNativeMode()) {
        return;
      }
      const savedSession = initialSessionRef.current;
      const targetTrack = savedSession?.trackId
        ? tracks.find((t) => t.id === savedSession.trackId)
        : null;
      if (targetTrack) {
        setActiveTrackId(targetTrack.id);
        const pos = Math.max(0, Math.min(targetTrack.durationSec, savedSession?.positionSec ?? 0));
        setCurrentTimeSec(pos);
        currentTimeRef.current = pos;
        vesperAudio.resetDemoClock(pos);
      } else {
        setActiveTrackId((prevId) => prevId ?? tracks[0]?.id ?? null);
      }
    };

    const hydrateOnLaunch = async () => {
      try {
        const cached = await loadCachedLocalTracks();
        if (!cancelled && cached.length > 0) {
          setLocalImportedTracks((prev) => mergeScannedTracks(prev, cached));
          setQueue((prev) => (prev.every((t) => !t.isLocalFile) ? cached : prev));
          restoreSessionForTracks(cached);
          setPersisted((prev) => ({
            ...prev,
            librarySettings: {
              ...prev.librarySettings,
              storagePermissionGranted: true,
            },
          }));
        }

        // Check Native Android APK permission & auto-scan MediaStore
        const nativePerm = checkNativeAudioPermission();
        if (nativePerm === true) {
          setIsScanning(true);
          try {
            const nativeTracks = await scanAllNativeDeviceAudio();
            if (!cancelled && nativeTracks && nativeTracks.length > 0) {
              setLocalImportedTracks((prev) => mergeScannedTracks(prev, nativeTracks));
              setQueue(nativeTracks);
              restoreSessionForTracks(nativeTracks);
              setPersisted((prev) => ({
                ...prev,
                librarySettings: {
                  ...prev.librarySettings,
                  storagePermissionGranted: true,
                  savedFolderLabel: 'Android MediaStore',
                },
              }));
            }
          } finally {
            if (!cancelled) setIsScanning(false);
          }
        }

        // Auto-rescan saved File System Access API folder on desktop if already authorized
        if (persisted.librarySettings.autoScanOnLaunch) {
          const handle = await loadSavedDirectoryHandle();
          if (!handle || cancelled) return;
          const granted = await ensureDirectoryPermission(handle, false);
          if (!granted || cancelled) return;
          setIsScanning(true);
          try {
            const entries = await collectEntriesFromDirectoryHandle(handle, {
              onProgress: (info) => {
                if (!cancelled) {
                  setScanStatusNotice(
                    `Scanning folders (${info.scannedFolders}) — found ${info.foundFiles} files...`
                  );
                }
              },
            });
            const scanned = await scanLocalEntries(entries, {
              onProgress: (p) => {
                if (!cancelled) {
                  setScanStatusNotice(
                    p.phase === 'reading'
                      ? `Reading tags ${p.completed} / ${p.total}...`
                      : `Caching library ${p.completed} / ${p.total}...`
                  );
                }
              },
            });
            if (!cancelled && scanned.length > 0) {
              setLocalImportedTracks((prev) => mergeScannedTracks(prev, scanned));
              setQueue((prev) => (prev.length === 0 ? scanned : prev));
              restoreSessionForTracks(scanned);
              appendLog('SCAN', `Auto-scanned ${scanned.length} local tracks from "${handle.name}" on launch.`);
            }
          } catch {
            // Non-fatal on launch auto-scan
          } finally {
            if (!cancelled) setIsScanning(false);
          }
        }
      } finally {
        if (!cancelled) {
          hydrationDoneRef.current = true;
        }
      }
    };

    void hydrateOnLaunch();
    return () => {
      cancelled = true;
    };
  }, [persisted.librarySettings.autoScanOnLaunch, appendLog]);

  const handleFetchOnlineLyrics = useCallback(
    async (track: Track, forceRefresh = false) => {
      if (!remoteConfig.enableOnlineLyrics) {
        setOnlineLookupError('Online lyrics lookup is temporarily disabled by the app admin.');
        return;
      }
      setIsFetchingOnlineLyrics(true);
      setOnlineLookupError(null);
      try {
        const res = await fetchOnlineLyrics(track, forceRefresh);
        if (res.source === 'online' && (res.syncedLyrics || res.plainLyrics)) {
          setPersisted((prev) => ({
            ...prev,
            trackOverrides: {
              ...prev.trackOverrides,
              [track.id]: {
                ...prev.trackOverrides[track.id],
                lrcLyrics: res.syncedLyrics || prev.trackOverrides[track.id]?.lrcLyrics || '',
                plainLyrics: res.plainLyrics || prev.trackOverrides[track.id]?.plainLyrics || '',
                lyricsSource: 'online',
              },
            },
          }));
          appendLog('LYRICS', `Fetched online lyrics for "${track.title}".`);
        } else {
          setOnlineLookupError('No matching lyrics returned from online lookup.');
        }
      } finally {
        setIsFetchingOnlineLyrics(false);
      }
    },
    [appendLog, remoteConfig.enableOnlineLyrics]
  );

  // Automatic 3-source fallback: if track has no embedded/sidecar lyrics, auto-fetch online once per track
  useEffect(() => {
    if (!currentTrack || !persisted.librarySettings.autoFetchOnlineLyrics || !remoteConfig.enableOnlineLyrics) {
      return;
    }
    if (currentTrack.lrcLyrics?.trim() || currentTrack.plainLyrics?.trim()) {
      setOnlineLookupError(null);
      return;
    }
    if (attemptedLyricsIdsRef.current.has(currentTrack.id)) return;
    attemptedLyricsIdsRef.current.add(currentTrack.id);
    void handleFetchOnlineLyrics(currentTrack, false);
  }, [
    currentTrack,
    persisted.librarySettings.autoFetchOnlineLyrics,
    remoteConfig.enableOnlineLyrics,
    handleFetchOnlineLyrics,
  ]);

  const showVolumeOverlay = useCallback(() => {
    setVolumeOverlayVisible(true);
    if (volumeTimerRef.current !== null) {
      window.clearTimeout(volumeTimerRef.current);
    }
    volumeTimerRef.current = window.setTimeout(() => {
      setVolumeOverlayVisible(false);
    }, 1800);
  }, []);

  const flushPlaybackSession = useCallback((trackId: string | null, posSec: number) => {
    if (!trackId) return;
    const session = {
      trackId,
      positionSec: Math.max(0, posSec),
      timestamp: Date.now(),
    };
    const nextState: PersistedState = {
      ...persistedRef.current,
      lastPlaybackSession: session,
    };
    persistedRef.current = nextState;
    savePersistedState(nextState);
  }, []);

  const handlePlayTrack = useCallback(
    (track: Track, contextQueue?: Track[], repeatModeOverride?: RepeatMode) => {
      const targetQueue =
        contextQueue && contextQueue.length > 0
          ? contextQueue
          : queue.some((q) => q.id === track.id)
          ? queue
          : [track, ...queue];

      userInteractedPlaybackRef.current = true;
      vesperAudio.resetDemoClock(0);

      const folderPreset =
        persistedRef.current.librarySettings.autoSwitchFolderPreset &&
        track.folderPath !== lastAutoAppliedFolderRef.current
          ? persistedRef.current.savedFolderPresets?.[track.folderPath]
          : undefined;
      if (track.folderPath) {
        lastAutoAppliedFolderRef.current = track.folderPath;
      }
      const nextDspForPlay: DspSettings = folderPreset
        ? sanitizeDspSettings(folderPreset.dsp, DEFAULT_DSP_SETTINGS)
        : persisted.dsp;

      const effectiveRepeatMode = repeatModeOverride ?? persisted.repeatMode;
      const shouldBuildFolderQueue =
        (effectiveRepeatMode === 'folder' ||
          (effectiveRepeatMode === 'all' && isSingleFolderQueue(targetQueue) !== null)) &&
        !shuffle;
      const nativeQueueOverride =
        shouldBuildFolderQueue && track.folderPath
          ? buildOrderedFolderPlaybackQueue(nestedFolderRoot, track.folderPath, targetQueue)
          : undefined;

      // Dispatch hardware/audio start IMMEDIATELY inside the user gesture before React state churn
      const otherAppAudioMode = resolveOtherAppAudioMode(persisted.librarySettings);
      vesperAudio.startTrack(track, nextDspForPlay, activeDac, 0, {
        queue: targetQueue,
        nativeQueueOverride,
        repeatMode: effectiveRepeatMode,
        shuffle,
        gaplessPlayback: persisted.librarySettings.gaplessPlayback,
        skipSilence: persisted.librarySettings.skipSilence,
        ignoreAudioFocus: otherAppAudioMode === 'ignore',
        otherAppAudioMode,
      });

      if (contextQueue && contextQueue.length > 0) {
        setQueue(contextQueue);
      } else if (!queue.some((q) => q.id === track.id)) {
        setQueue((prev) => [track, ...prev]);
      }

      setActiveTrackId(track.id);
      setCurrentTimeSec(0);
      currentTimeRef.current = 0;
      setAbRepeat({ aSec: null, bSec: null });
      setIsPlaying(true);

      const nowMs = Date.now();
      const session = { trackId: track.id, positionSec: 0, timestamp: nowMs };

      setPersisted((prev) => ({
        ...prev,
        dsp: nextDspForPlay,
        lastPlaybackSession: session,
        recentlyPlayedIds: [track.id, ...prev.recentlyPlayedIds.filter((id) => id !== track.id)].slice(
          0,
          25
        ),
        playHistoryEntries: [
          {
            id: `ph-${nowMs}-${track.id.slice(0, 8)}`,
            trackId: track.id,
            title: track.title,
            artist: track.artist,
            album: track.album,
            playedAt: nowMs,
          },
          ...(prev.playHistoryEntries ?? []),
        ].slice(0, 200),
        diagnosticLogs: [
          ...prev.diagnosticLogs.slice(-79),
          {
            timestamp: new Date().toISOString(),
            category: 'PLAYBACK',
            message: folderPreset
              ? `Started ${track.title} · Applied folder EQ preset "${folderPreset.folderName}"`
              : `Started ${track.title} (${track.codec} ${track.bitDepth}bit/${track.sampleRateHz}Hz)`,
          },
        ],
        trackOverrides: {
          ...prev.trackOverrides,
          [track.id]: {
            ...prev.trackOverrides[track.id],
            playCount: (prev.trackOverrides[track.id]?.playCount ?? track.playCount) + 1,
            lastPlayedAt: nowMs,
          },
        },
      }));
    },
    [
      queue,
      nestedFolderRoot,
      persisted.dsp,
      activeDac,
      persisted.repeatMode,
      shuffle,
      persisted.librarySettings.gaplessPlayback,
      persisted.librarySettings.skipSilence,
      persisted.librarySettings.ignoreAudioFocus,
      persisted.librarySettings.otherAppAudioMode,
    ]
  );

  const handlePlayFolder = useCallback(
    (folderTracks: Track[], autoNextFolder: boolean, startTrack?: Track) => {
      if (folderTracks.length === 0) return;
      const target = startTrack ?? folderTracks[0];
      if (autoNextFolder) {
        setPersisted((prev) => ({ ...prev, repeatMode: 'folder' }));
        handlePlayTrack(target, folderTracks, 'folder');
        return;
      }
      handlePlayTrack(target, folderTracks);
    },
    [handlePlayTrack]
  );

  const handleTogglePlay = useCallback(() => {
    if (!currentTrack) return;
    userInteractedPlaybackRef.current = true;
    const next = !isPlaying;
    const capturedPos = Math.max(
      0,
      vesperAudio.getLiveTimeSec() ?? currentTimeRef.current
    );
    const otherAppAudioMode = resolveOtherAppAudioMode(persisted.librarySettings);
    vesperAudio.setPlayingState(next, currentTrack, persisted.dsp, activeDac, {
      queue,
      repeatMode: persisted.repeatMode,
      shuffle,
      gaplessPlayback: persisted.librarySettings.gaplessPlayback,
      skipSilence: persisted.librarySettings.skipSilence,
      ignoreAudioFocus: otherAppAudioMode === 'ignore',
      otherAppAudioMode,
      resumeAtSec: capturedPos,
    });
    if (!next) {
      currentTimeRef.current = capturedPos;
      setCurrentTimeSec(capturedPos);
      flushPlaybackSession(currentTrack.id, capturedPos);
    }
    setIsPlaying(next);
  }, [
    currentTrack,
    isPlaying,
    persisted.dsp,
    activeDac,
    queue,
    persisted.repeatMode,
    shuffle,
    persisted.librarySettings.gaplessPlayback,
    persisted.librarySettings.skipSilence,
    persisted.librarySettings.ignoreAudioFocus,
    persisted.librarySettings.otherAppAudioMode,
    flushPlaybackSession,
  ]);

  const handleSeek = useCallback(
    (sec: number) => {
      userInteractedPlaybackRef.current = true;
      const clamped = Math.max(0, sec);
      setCurrentTimeSec(clamped);
      currentTimeRef.current = clamped;
      vesperAudio.seekLocalMedia(clamped);
      flushPlaybackSession(currentTrack?.id ?? activeTrackId, clamped);
      if (persisted.librarySettings.enableLockScreenControls && currentTrack) {
        if (!hasNativePlaybackEngine() || !vesperAudio.isNativeMode()) {
          syncMediaSessionPosition(
            vesperAudio.getMediaDurationSec() ?? currentTrack.durationSec,
            clamped,
            vesperAudio.getEffectivePlaybackSpeed()
          );
          notifyNativePlaybackState({
            track: currentTrack,
            isPlaying,
            positionSec: clamped,
          });
        }
      }
    },
    [
      persisted.librarySettings.enableLockScreenControls,
      currentTrack,
      activeTrackId,
      isPlaying,
      persisted.dsp.playbackSpeed,
      flushPlaybackSession,
    ]
  );

  const handleNext = useCallback(() => {
    if (!currentTrack) return;
    const resolution = resolveNextPlaybackAction({
      queue,
      currentTrack,
      repeatMode,
      shuffle,
      folderRoot: nestedFolderRoot,
    });

    if (resolution.action === 'restart') {
      setCurrentTimeSec(0);
      currentTimeRef.current = 0;
      vesperAudio.resetDemoClock(0);
      const otherAppAudioMode = resolveOtherAppAudioMode(persisted.librarySettings);
      vesperAudio.startTrack(currentTrack, persisted.dsp, activeDac, 0, {
        queue,
        repeatMode,
        shuffle,
        gaplessPlayback: persisted.librarySettings.gaplessPlayback,
        skipSilence: persisted.librarySettings.skipSilence,
        ignoreAudioFocus: otherAppAudioMode === 'ignore',
        otherAppAudioMode,
      });
      return;
    }

    if (resolution.action === 'play') {
      handlePlayTrack(resolution.track);
      return;
    }

    if (resolution.action === 'switch-folder') {
      appendLog('PLAYBACK', `Auto-advanced to next folder "${resolution.folderName}".`);
      handlePlayTrack(resolution.track, resolution.tracks);
      return;
    }

    setIsPlaying(false);
    vesperAudio.setPlayingState(false, currentTrack, persisted.dsp, activeDac);
  }, [
    queue,
    currentTrack,
    repeatMode,
    shuffle,
    nestedFolderRoot,
    persisted.dsp,
    activeDac,
    persisted.librarySettings.gaplessPlayback,
    persisted.librarySettings.skipSilence,
    persisted.librarySettings.ignoreAudioFocus,
    persisted.librarySettings.otherAppAudioMode,
    handlePlayTrack,
    appendLog,
  ]);

  const handlePrev = useCallback(() => {
    if (queue.length === 0 || !currentTrack) return;
    if (currentTimeRef.current > 4) {
      handleSeek(0);
      return;
    }
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    const prevIdx = idx > 0 ? idx - 1 : queue.length - 1;
    handlePlayTrack(queue[prevIdx]);
  }, [queue, currentTrack, handlePlayTrack, handleSeek]);

  // Keep latest handlers in refs for native audio callbacks & MediaSession handlers
  const handleNextRef = useRef(handleNext);
  const handlePrevRef = useRef(handlePrev);
  const handleTogglePlayRef = useRef(handleTogglePlay);
  const handleSeekRef = useRef(handleSeek);
  const currentTrackRef = useRef(currentTrack);
  const isPlayingRef = useRef(isPlaying);
  const showVolumeOverlayRef = useRef(showVolumeOverlay);
  const sleepAfterTrackRef = useRef(persisted.librarySettings.sleepAfterCurrentTrack);
  const dspRef = useRef(persisted.dsp);
  const activeDacRef = useRef(activeDac);
  const activeTracksRef = useRef(activeTracks);
  const queueRef = useRef(queue);
  const nestedFolderRootRef = useRef(nestedFolderRoot);

  useEffect(() => {
    handleNextRef.current = handleNext;
    handlePrevRef.current = handlePrev;
    handleTogglePlayRef.current = handleTogglePlay;
    handleSeekRef.current = handleSeek;
    currentTrackRef.current = currentTrack;
    isPlayingRef.current = isPlaying;
    showVolumeOverlayRef.current = showVolumeOverlay;
    sleepAfterTrackRef.current = persisted.librarySettings.sleepAfterCurrentTrack;
    dspRef.current = persisted.dsp;
    activeDacRef.current = activeDac;
    persistedRef.current = persisted;
    activeTracksRef.current = activeTracks;
    queueRef.current = queue;
    nestedFolderRootRef.current = nestedFolderRoot;
  }, [
    handleNext,
    handlePrev,
    handleTogglePlay,
    handleSeek,
    currentTrack,
    isPlaying,
    showVolumeOverlay,
    persisted.librarySettings.sleepAfterCurrentTrack,
    persisted.dsp,
    activeDac,
    persisted,
    activeTracks,
    queue,
    nestedFolderRoot,
  ]);

  // Subscribe once to native <audio> ended/timeupdate/error/crossfade events (zero polling lag or glitch)
  useEffect(() => {
    vesperAudio.setCallbacks({
      onEnded: () => {
        if (sleepAfterTrackRef.current) {
          setIsPlaying(false);
          vesperAudio.setPlayingState(false, currentTrackRef.current, dspRef.current, activeDacRef.current);
          return;
        }
        handleNextRef.current();
      },
      onAutoCrossfadeAdvance: (incomingTrack) => {
        if (sleepAfterTrackRef.current) {
          setIsPlaying(false);
          vesperAudio.setPlayingState(false, incomingTrack, dspRef.current, activeDacRef.current);
          return;
        }
        setActiveTrackId(incomingTrack.id);
        setCurrentTimeSec(0);
        currentTimeRef.current = 0;
        setAbRepeat({ aSec: null, bSec: null });
        const nowMs = Date.now();
        setPersisted((prev) => ({
          ...prev,
          lastPlaybackSession: { trackId: incomingTrack.id, positionSec: 0, timestamp: nowMs },
          recentlyPlayedIds: [
            incomingTrack.id,
            ...prev.recentlyPlayedIds.filter((id) => id !== incomingTrack.id),
          ].slice(0, 25),
        }));
        appendLog('PLAYBACK', `Crossfaded seamlessly into "${incomingTrack.title}".`);
      },
      onAudioError: (message) => {
        setScanStatusNotice(message);
        appendLog('PLAYBACK', message);
      },
    });
  }, [appendLog]);

  // Relaxed 250ms UI progress sync (high-frequency lyric sync lives inside NowPlayingView directly)
  useEffect(() => {
    if (!isPlaying || !currentTrack) return;
    let lastTickMs = performance.now();

    const timer = window.setInterval(() => {
      const now = performance.now();
      const speed = vesperAudio.getEffectivePlaybackSpeed();
      const elapsedSec = Math.min(0.5, Math.max(0, (now - lastTickMs) / 1000)) * speed;
      lastTickMs = now;

      const mediaTime = vesperAudio.getCurrentMediaTimeSec();
      const effectiveDuration = vesperAudio.getMediaDurationSec() ?? currentTrack.durationSec;
      const next = mediaTime !== null ? mediaTime : vesperAudio.advanceDemoClock(elapsedSec);

      if (abRepeat.aSec !== null && abRepeat.bSec !== null && next >= abRepeat.bSec) {
        vesperAudio.seekLocalMedia(abRepeat.aSec);
        currentTimeRef.current = abRepeat.aSec;
        setCurrentTimeSec(abRepeat.aSec);
        return;
      }

      if (!vesperAudio.isNativeMode() && next >= effectiveDuration) {
        if (persisted.librarySettings.sleepAfterCurrentTrack) {
          setIsPlaying(false);
          vesperAudio.setPlayingState(false, currentTrack, persisted.dsp, activeDac);
          currentTimeRef.current = 0;
          setCurrentTimeSec(0);
          return;
        }
        currentTimeRef.current = 0;
        setCurrentTimeSec(0);
        handleNextRef.current();
        return;
      }

      currentTimeRef.current = next;
      setCurrentTimeSec(next);

      if (
        persisted.librarySettings.enableLockScreenControls &&
        !hasNativePlaybackEngine()
      ) {
        syncMediaSessionPosition(effectiveDuration, next, speed);
      }
    }, 250);

    return () => window.clearInterval(timer);
  }, [
    isPlaying,
    currentTrack,
    persisted.dsp,
    activeDac,
    persisted.librarySettings.sleepAfterCurrentTrack,
    persisted.librarySettings.enableLockScreenControls,
    abRepeat,
  ]);

  // Lock Screen & Notification Shade Controls (W3C MediaSession API on Web, authoritative Native MediaSessionCompat on Android APK)
  useEffect(() => {
    const win = window as unknown as {
      __vesperMediaAction?: (action: string, seekSec?: number) => void;
    };

    if (!persisted.librarySettings.enableLockScreenControls) {
      syncMediaSessionMetadata(null, false);
      notifyNativePlaybackState({ track: null, isPlaying: false, positionSec: 0 });
      delete win.__vesperMediaAction;
      return;
    }

    let pausedByWebFocus = false;
    const onPlay = () => {
      pausedByWebFocus = false;
      vesperAudio.setFocusDuckFactor(1.0);
      if (currentTrackRef.current) {
        userInteractedPlaybackRef.current = true;
        setIsPlaying(true);
        vesperAudio.setPlayingState(true, currentTrackRef.current, dspRef.current, activeDacRef.current, {
          resumeAtSec: currentTimeRef.current,
        });
      }
    };
    const onPause = () => {
      pausedByWebFocus = false;
      vesperAudio.setFocusDuckFactor(1.0);
      userInteractedPlaybackRef.current = true;
      setIsPlaying(false);
      vesperAudio.setPlayingState(false, currentTrackRef.current, dspRef.current, activeDacRef.current);
    };

    win.__vesperMediaAction = (action: string, seekSec?: number) => {
      if (action === 'play') onPlay();
      else if (action === 'pause_noisy') {
        onPause();
        appendLog('PLAYBACK', 'Audio output disconnected; playback paused.');
      } else if (action === 'focus_duck') {
        vesperAudio.setFocusDuckFactor(0.2);
      } else if (action === 'focus_pause') {
        vesperAudio.setFocusDuckFactor(1.0);
        if (isPlayingRef.current) {
          pausedByWebFocus = true;
          setIsPlaying(false);
          vesperAudio.setPlayingState(false, currentTrackRef.current, dspRef.current, activeDacRef.current);
        }
      } else if (action === 'focus_restore' || action === 'focus_resume') {
        vesperAudio.setFocusDuckFactor(1.0);
        if (pausedByWebFocus && !isPlayingRef.current) {
          pausedByWebFocus = false;
          onPlay();
        }
      } else if (action === 'pause' || action === 'stop') onPause();
      else if (action === 'toggle') handleTogglePlayRef.current();
      else if (action === 'next') handleNextRef.current();
      else if (action === 'prev') handlePrevRef.current();
      else if (action === 'seekto' && typeof seekSec === 'number') handleSeekRef.current(seekSec);
      else if (action === 'cycle_eq') {
        const list = persistedRef.current.eqPresets;
        if (list.length > 0) {
          const curIdx = list.findIndex((p) => p.id === persistedRef.current.dsp.activePresetId);
          const nextPreset = list[(curIdx + 1) % list.length];
          setPersisted((prev) => ({
            ...prev,
            dsp: {
              ...prev.dsp,
              pureMode: false,
              eqEnabled: true,
              eqMode: 'graphic',
              activePresetId: nextPreset.id,
              bandGains: [...nextPreset.gains],
            },
          }));
          setUsbExclusiveBanner(`EQ Preset · ${nextPreset.name}`);
          appendLog('DSP', `Quick-switched EQ preset to "${nextPreset.name}".`);
        }
      }
    };

    // Inside Android APK, VesperMediaService owns MediaSessionCompat. Registering Chromium's
    // navigator.mediaSession creates a second competing session that triggers phantom play/pause.
    const unregister = hasNativePlaybackEngine()
      ? () => {
          syncMediaSessionMetadata(null, false);
        }
      : registerMediaSessionHandlers({
          onPlay,
          onPause,
          onPrev: () => handlePrevRef.current(),
          onNext: () => handleNextRef.current(),
          onSeekTo: (sec) => handleSeekRef.current(sec),
          onSeekBy: (delta) => handleSeekRef.current(currentTimeRef.current + delta),
        });

    return () => {
      unregister();
      delete win.__vesperMediaAction;
    };
  }, [persisted.librarySettings.enableLockScreenControls, appendLog]);

  // Sync Native Foreground VesperMediaService playback + OS Hardware Volume + Android Back Button
  useEffect(() => {
    const win = window as unknown as {
      __vesperSyncNativePlaybackState?: (snapshotJson: string) => void;
      __vesperOnHardwareVolumeChanged?: (step100: number, showHud?: boolean) => void;
    };

    let lastNativeSnapTrackId: string | null = null;
    win.__vesperSyncNativePlaybackState = (snapshotJson: string) => {
      try {
        const snap = JSON.parse(snapshotJson) as NativePlaybackSnapshot;
        if (!snap || !snap.nativeActive) return;
        vesperAudio.syncNativeSnapshot(snap);
        const trackChanged = Boolean(snap.trackId && snap.trackId !== lastNativeSnapTrackId);
        if (snap.trackId) {
          lastNativeSnapTrackId = snap.trackId;
          setActiveTrackId((prevId) => (prevId === snap.trackId ? prevId : snap.trackId));
          if (trackChanged) {
            const incoming = activeTracksRef.current.find((t) => t.id === snap.trackId);
            const curQueue = queueRef.current;
            const curFolder = isSingleFolderQueue(curQueue);
            const mode = persistedRef.current.repeatMode;
            if (
              incoming &&
              incoming.folderPath &&
              curFolder &&
              incoming.folderPath !== curFolder &&
              (mode === 'folder' || mode === 'all')
            ) {
              const nextFolderNode = getFolderNodeAtPath(
                nestedFolderRootRef.current,
                incoming.folderPath
              );
              if (nextFolderNode.directTracks.length > 0) {
                setQueue(nextFolderNode.directTracks);
              }
            }
          }
        }
        setIsPlaying(Boolean(snap.isPlaying));
        if (Number.isFinite(snap.positionSec)) {
          const pos = Math.max(0, snap.positionSec);
          if (trackChanged || pos > 0 || snap.isPlaying || currentTimeRef.current <= 0.5) {
            currentTimeRef.current = pos;
            setCurrentTimeSec(pos);
          }
        }
      } catch {
        // Ignore malformed native snapshot JSON
      }
    };

    win.__vesperOnHardwareVolumeChanged = (step100: number, showHud?: boolean) => {
      const clamped = clampVolumeStep(step100);
      setPersisted((prev) => ({
        ...prev,
        dacProfiles: prev.dacProfiles.map((d) =>
          d.id === prev.activeDacId
            ? { ...d, volumeStep: clamped, currentDb: volumeStepToDb(clamped, d) }
            : d
        ),
      }));
      const uacStatus = getNativeUsbHardwareStatus();
      if (showHud && (uacStatus?.uacHardwareActive || uacStatus?.usbConnected)) {
        showVolumeOverlayRef.current();
      }
    };

    return () => {
      delete win.__vesperSyncNativePlaybackState;
      delete win.__vesperOnHardwareVolumeChanged;
    };
  }, []);

  useEffect(() => {
    const win = window as unknown as {
      __vesperHandleBack?: () => boolean;
    };
    win.__vesperHandleBack = () => {
      if (pocketGuardOpen) {
        return true;
      }
      if (pendingLoudStep !== null) {
        setPendingLoudStep(null);
        return true;
      }
      if (abxOpen) {
        setAbxOpen(false);
        return true;
      }
      if (earBalanceOpen) {
        setEarBalanceOpen(false);
        return true;
      }
      if (ringtoneTrack !== null) {
        setRingtoneTrack(null);
        return true;
      }
      if (drScannerTarget !== null) {
        setDrScannerTarget(null);
        return true;
      }
      if (batchEnrichOpen) {
        setBatchEnrichOpen(false);
        return true;
      }
      if (globalSyncEditorOpen) {
        setGlobalSyncEditorOpen(false);
        return true;
      }
      if (globalShareCardOpen) {
        setGlobalShareCardOpen(false);
        return true;
      }
      if (editingTrack !== null) {
        setEditingTrack(null);
        return true;
      }
      if (fullLyricsOpen) {
        setFullLyricsOpen(false);
        return true;
      }
      if (activeSection === 'equalizer' || activeSection === 'dac') {
        setActiveSection(lastSubReturnSectionRef.current);
        return true;
      }
      if (activeSection === 'playing') {
        setActiveSection(lastNonPlayerSectionRef.current);
        return true;
      }
      if (activeSection === 'settings' && settingsSubPage !== 'hub') {
        setSettingsSubPage('hub');
        return true;
      }
      if (activeSection === 'library') {
        if (libraryTab === 'folders' && libraryFolderPath !== '/') {
          const parts = libraryFolderPath.split('/').filter(Boolean);
          parts.pop();
          setLibraryFolderPath(parts.length > 0 ? `/${parts.join('/')}` : '/');
          return true;
        }
        const defaultTab: LibraryTab = theme.appStyle === 'material' ? 'songs' : 'hub';
        if (libraryTab !== defaultTab) {
          setLibraryTab(defaultTab);
          return true;
        }
        setActiveSection('home');
        return true;
      }
      if (activeSection === 'search' || activeSection === 'settings') {
        setActiveSection('home');
        return true;
      }
      return false;
    };
    return () => {
      delete win.__vesperHandleBack;
    };
  }, [
    pocketGuardOpen,
    pendingLoudStep,
    abxOpen,
    earBalanceOpen,
    ringtoneTrack,
    drScannerTarget,
    batchEnrichOpen,
    globalSyncEditorOpen,
    globalShareCardOpen,
    editingTrack,
    fullLyricsOpen,
    activeSection,
    settingsSubPage,
    libraryTab,
    libraryFolderPath,
    theme.appStyle,
  ]);

  useEffect(() => {
    const liveLyricsEnabled = persisted.librarySettings.lockScreenLyricNotification ?? true;
    const eqPresetId = activeEqPreset?.id ?? 'flat';
    const eqPresetName = persisted.dsp.pureMode ? 'Pure Mode' : activeEqPreset?.name ?? 'Custom EQ';
    const serializedPresets = persisted.eqPresets.map((p) => ({
      id: p.id,
      name: p.name,
      gains: p.gains,
    }));
    const sig = [
      currentTrack?.id ?? 'none',
      isPlaying ? '1' : '0',
      liveLyricsEnabled ? activeLiveLyricLine ?? '' : '',
      persisted.dsp.pureMode ? 'pure' : 'dsp',
      eqPresetId,
      eqPresetName,
      String(serializedPresets.length),
      persisted.librarySettings.enableLockScreenControls ? 'ls1' : 'ls0',
    ].join('|');

    if (sig !== lastSentTileSignatureRef.current) {
      lastSentTileSignatureRef.current = sig;
      syncNativeTileState({
        track: currentTrack,
        isPlaying,
        liveLyricLine: activeLiveLyricLine,
        liveLyricsEnabled,
        pureMode: persisted.dsp.pureMode,
        activeEqPresetId: eqPresetId,
        activeEqPresetName: eqPresetName,
        eqPresets: serializedPresets,
      });
      if (persisted.librarySettings.enableLockScreenControls) {
        notifyNativePlaybackState({
          track: currentTrack,
          isPlaying,
          positionSec: currentTimeRef.current,
          liveLyricLine: activeLiveLyricLine,
          liveLyricsEnabled,
          pureMode: persisted.dsp.pureMode,
          activeEqPresetId: eqPresetId,
          activeEqPresetName: eqPresetName,
          eqPresets: serializedPresets,
        });
      }
    }

    if (!persisted.librarySettings.enableLockScreenControls) return;
    if (hasNativePlaybackEngine()) return;
    syncMediaSessionMetadata(currentTrack, isPlaying);
    if (currentTrack) {
      syncMediaSessionPosition(
        vesperAudio.getMediaDurationSec() ?? currentTrack.durationSec,
        currentTimeRef.current,
        vesperAudio.getEffectivePlaybackSpeed()
      );
    }
  }, [
    persisted.librarySettings.enableLockScreenControls,
    persisted.librarySettings.lockScreenLyricNotification,
    persisted.dsp.pureMode,
    persisted.dsp.playbackSpeed,
    persisted.eqPresets,
    activeEqPreset,
    activeLiveLyricLine,
    currentTrack,
    isPlaying,
  ]);

  // Sleep timer countdown with gentle fade-out ramp
  useEffect(() => {
    const mins = persisted.librarySettings.sleepTimerMinutes;
    const fadeSec = persisted.librarySettings.sleepFadeOutSec ?? 15;
    if (mins === null || mins <= 0 || !isPlaying) {
      sleepDeadlineRef.current = null;
      setSleepRemainingSec(null);
      vesperAudio.setSleepFadeFactor(1.0);
      return;
    }

    sleepDeadlineRef.current = Date.now() + mins * 60 * 1000;
    setSleepRemainingSec(mins * 60);
    vesperAudio.setSleepFadeFactor(1.0);

    const interval = window.setInterval(() => {
      const deadline = sleepDeadlineRef.current;
      if (!deadline) return;
      const remainingMs = deadline - Date.now();
      const remainingSec = Math.max(0, remainingMs / 1000);
      setSleepRemainingSec(Math.ceil(remainingSec));

      if (fadeSec > 0 && remainingSec <= fadeSec) {
        vesperAudio.setSleepFadeFactor(Math.max(0, Math.min(1, remainingSec / fadeSec)));
      }

      if (remainingMs <= 0) {
        window.clearInterval(interval);
        sleepDeadlineRef.current = null;
        setSleepRemainingSec(null);
        setIsPlaying(false);
        vesperAudio.setPlayingState(
          false,
          currentTrackRef.current,
          dspRef.current,
          activeDacRef.current
        );
        vesperAudio.setSleepFadeFactor(1.0);
        setPersisted((prev) => ({
          ...prev,
          librarySettings: { ...prev.librarySettings, sleepTimerMinutes: null },
        }));
        appendLog('PLAYBACK', `Sleep timer paused playback after ${mins} minutes (${fadeSec}s fade).`);
      }
    }, 250);

    return () => {
      window.clearInterval(interval);
      vesperAudio.setSleepFadeFactor(1.0);
    };
  }, [
    persisted.librarySettings.sleepTimerMinutes,
    persisted.librarySettings.sleepFadeOutSec,
    isPlaying,
    appendLog,
  ]);

  // Offline procedural ambient soundscape layer (Rain / Ocean / Stream / Vinyl / Cafe / Velvet Noise)
  useEffect(() => {
    ambientNoiseEngine.sync(
      persisted.librarySettings.ambientSoundMode ?? 'off',
      persisted.librarySettings.ambientSoundVolumePct ?? 42,
      isPlaying,
      persisted.librarySettings.ambientSoundClarity ?? 'crisp'
    );
  }, [
    persisted.librarySettings.ambientSoundMode,
    persisted.librarySettings.ambientSoundVolumePct,
    persisted.librarySettings.ambientSoundClarity,
    isPlaying,
  ]);

  // Real-time zero-decode Skip Dead Air (Smart Silence Trimmer)
  const silenceTrackerRef = useRef<SilenceTrimmerTracker | null>(null);

  useEffect(() => {
    if (!silenceTrackerRef.current) {
      silenceTrackerRef.current = new SilenceTrimmerTracker();
    }
    const tracker = silenceTrackerRef.current;
    if (!isPlaying || !currentTrack || !persisted.librarySettings.skipSilence) {
      tracker.reset();
      return;
    }

    const trackId = currentTrack.id;
    const fallbackDuration = currentTrack.durationSec;

    const timer = window.setInterval(() => {
      const levels = vesperAudio.getStereoLevels();
      const durationSec = vesperAudio.getMediaDurationSec() ?? fallbackDuration;
      const levelLinear = Math.max(
        levels.left,
        levels.right,
        levels.peakLeft * 0.5,
        levels.peakRight * 0.5
      );
      const action = tracker.update({
        trackId,
        currentTimeSec: currentTimeRef.current,
        durationSec,
        nowMs: performance.now(),
        levelLinear,
        metered: levels.metered,
        isPlaying: true,
      });
      if (action.type === 'seek-intro') {
        handleSeekRef.current(action.targetSec);
      } else if (action.type === 'skip-outro') {
        handleNextRef.current();
      }
    }, 120);

    return () => {
      window.clearInterval(timer);
    };
  }, [isPlaying, currentTrack?.id, currentTrack?.durationSec, persisted.librarySettings.skipSilence]);

  // Accelerometer Shake-to-Skip listener (gravity-compensated, 2-spike confirmation, configurable sensitivity)
  useEffect(() => {
    if (!persisted.librarySettings.shakeToSkipEnabled || typeof window === 'undefined') {
      return;
    }
    const sensPct = Math.max(10, Math.min(100, persisted.librarySettings.shakeSensitivityPct ?? 45));
    // 10% -> 26.4 m/s² (hard shake), 45% -> 20.8 m/s² (firm shake), 100% -> 12.0 m/s² (light shake)
    const threshold = 28 - (sensPct / 100) * 16;

    let gravX = 0;
    let gravY = 0;
    let gravZ = 0;
    let gravityInitialized = false;
    let firstPeakAt = 0;
    let lastPeakAt = 0;
    let lastSkipAt = 0;

    const onMotion = (e: DeviceMotionEvent) => {
      const lin = e.acceleration;
      const hasLinear =
        lin !== null &&
        typeof lin.x === 'number' &&
        Number.isFinite(lin.x) &&
        typeof lin.y === 'number' &&
        Number.isFinite(lin.y) &&
        typeof lin.z === 'number' &&
        Number.isFinite(lin.z);

      let ax = 0;
      let ay = 0;
      let az = 0;

      if (hasLinear && lin) {
        ax = lin.x!;
        ay = lin.y!;
        az = lin.z!;
      } else {
        const gAcc = e.accelerationIncludingGravity;
        if (
          !gAcc ||
          typeof gAcc.x !== 'number' ||
          !Number.isFinite(gAcc.x) ||
          typeof gAcc.y !== 'number' ||
          !Number.isFinite(gAcc.y) ||
          typeof gAcc.z !== 'number' ||
          !Number.isFinite(gAcc.z)
        ) {
          return;
        }
        if (!gravityInitialized) {
          gravX = gAcc.x;
          gravY = gAcc.y;
          gravZ = gAcc.z;
          gravityInitialized = true;
          return;
        }
        // High-pass isolate user motion by subtracting low-pass gravity estimate
        gravX = gravX * 0.85 + gAcc.x * 0.15;
        gravY = gravY * 0.85 + gAcc.y * 0.15;
        gravZ = gravZ * 0.85 + gAcc.z * 0.15;
        ax = gAcc.x - gravX;
        ay = gAcc.y - gravY;
        az = gAcc.z - gravZ;
      }

      const magnitude = Math.sqrt(ax * ax + ay * ay + az * az);
      if (magnitude < threshold) return;

      const now = Date.now();
      if (now - lastSkipAt < 2500) return;
      if (now - lastPeakAt < 80) return; // debounce single impulse samples
      lastPeakAt = now;

      if (firstPeakAt > 0 && now - firstPeakAt <= 550) {
        firstPeakAt = 0;
        lastSkipAt = now;
        handleNextRef.current();
      } else {
        firstPeakAt = now;
      }
    };
    window.addEventListener('devicemotion', onMotion);
    return () => window.removeEventListener('devicemotion', onMotion);
  }, [persisted.librarySettings.shakeToSkipEnabled, persisted.librarySettings.shakeSensitivityPct]);

  const applyValidatedVolumeStep = useCallback(
    (clampedStep: number) => {
      setNativeHardwareVolume(
        clampedStep,
        activeDac.usbVendorId ?? 0,
        activeDac.usbProductId ?? 0,
        isUsbDacConnected && activeDac.usbExclusiveMode
      );
      setPersisted((prev) => ({
        ...prev,
        dacProfiles: prev.dacProfiles.map((d) =>
          d.id === prev.activeDacId
            ? { ...d, volumeStep: clampedStep, currentDb: volumeStepToDb(clampedStep, d) }
            : d
        ),
      }));
      if (persisted.librarySettings.pauseWhenMuted && clampedStep === 0 && isPlaying) {
        setIsPlaying(false);
        vesperAudio.setPlayingState(false, currentTrack, persisted.dsp, activeDac);
      }
      showVolumeOverlay();
    },
    [
      persisted.librarySettings.pauseWhenMuted,
      persisted.dsp,
      isPlaying,
      currentTrack,
      activeDac,
      isUsbDacConnected,
      showVolumeOverlay,
    ]
  );

  const handleStepHardwareVolume = useCallback(
    (deltaSteps: number) => {
      const stepped = stepDacVolume100(activeDac, deltaSteps);
      if (
        !loudConfirmedThisSessionRef.current &&
        shouldConfirmLoudVolume({
          currentStep: activeDac.volumeStep,
          targetStep: stepped.volumeStep,
          confirmEnabled: persisted.librarySettings.confirmLoudVolume,
          thresholdPct: persisted.librarySettings.loudVolumeThresholdPct,
        })
      ) {
        setPendingLoudStep(stepped.volumeStep);
        return;
      }
      applyValidatedVolumeStep(stepped.volumeStep);
    },
    [
      activeDac,
      persisted.librarySettings.confirmLoudVolume,
      persisted.librarySettings.loudVolumeThresholdPct,
      applyValidatedVolumeStep,
    ]
  );

  const handleSetVolumeStep = useCallback(
    (step: number) => {
      const clamped = clampVolumeStep(step);
      if (
        !loudConfirmedThisSessionRef.current &&
        shouldConfirmLoudVolume({
          currentStep: activeDac.volumeStep,
          targetStep: clamped,
          confirmEnabled: persisted.librarySettings.confirmLoudVolume,
          thresholdPct: persisted.librarySettings.loudVolumeThresholdPct,
        })
      ) {
        setPendingLoudStep(clamped);
        return;
      }
      applyValidatedVolumeStep(clamped);
    },
    [
      activeDac.volumeStep,
      persisted.librarySettings.confirmLoudVolume,
      persisted.librarySettings.loudVolumeThresholdPct,
      applyValidatedVolumeStep,
    ]
  );

  // Native desktop / APK application shell behavior: keyboard shortcuts, Escape back, and suppress web context menus/drag ghosts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable = Boolean(
        target &&
          (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
      );

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setActiveSection('search');
        return;
      }

      if (e.key === 'Escape') {
        const win = window as unknown as { __vesperHandleBack?: () => boolean };
        if (win.__vesperHandleBack?.()) {
          e.preventDefault();
        }
        return;
      }

      if (inEditable) return;

      if (e.code === 'Space' || e.key === 'MediaPlayPause') {
        e.preventDefault();
        handleTogglePlayRef.current();
      } else if (e.key === 'MediaTrackNext') {
        e.preventDefault();
        handleNextRef.current();
      } else if (e.key === 'MediaTrackPrevious') {
        e.preventDefault();
        handlePrevRef.current();
      } else if (e.key === 'ArrowRight' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        const dur = currentTrackRef.current?.durationSec ?? 0;
        if (dur > 0) {
          e.preventDefault();
          handleSeekRef.current(Math.min(dur, currentTimeRef.current + 5));
        }
      } else if (e.key === 'ArrowLeft' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        if (currentTrackRef.current) {
          e.preventDefault();
          handleSeekRef.current(Math.max(0, currentTimeRef.current - 5));
        }
      } else if (e.key === '/' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setActiveSection('search');
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleStepHardwareVolume(2);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        handleStepHardwareVolume(-2);
      } else if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === '1') {
          e.preventDefault();
          setActiveSection('home');
        } else if (e.key === '2') {
          e.preventDefault();
          setActiveSection('library');
        } else if (e.key === '3') {
          e.preventDefault();
          setActiveSection('search');
        } else if (e.key === '4') {
          e.preventDefault();
          setActiveSection('settings');
        }
      } else if ((e.key === 'm' || e.key === 'M') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        handleStepHardwareVolume(activeDacRef.current.volumeStep > 0 ? -activeDacRef.current.volumeStep : 50);
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.closest('input, textarea, select, [contenteditable="true"], .vesper-selectable'))
      ) {
        return;
      }
      e.preventDefault();
    };

    const onDragStart = (e: DragEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('img, a, button')) {
        e.preventDefault();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('dragstart', onDragStart);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('dragstart', onDragStart);
    };
  }, [handleStepHardwareVolume]);

  // Persist last playback session cleanly without forcing full-App React re-renders during active ticks
  useEffect(() => {
    if (!activeTrackId) return;
    const persistSessionSnapshot = (syncReactState: boolean) => {
      if (!hydrationDoneRef.current) return;
      const pos = Math.max(0, currentTimeRef.current);
      const nextSession = {
        trackId: activeTrackId,
        positionSec: pos,
        timestamp: Date.now(),
      };
      persistedRef.current = {
        ...persistedRef.current,
        lastPlaybackSession: nextSession,
      };
      savePersistedState(persistedRef.current);
      if (syncReactState) {
        setPersisted((prev) => ({
          ...prev,
          lastPlaybackSession: nextSession,
        }));
      }
      flushPlaybackSession(activeTrackId, pos);
    };

    const onPeriodicSave = () => persistSessionSnapshot(false);
    const onLifecycleSave = () => persistSessionSnapshot(true);

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        persistSessionSnapshot(true);
      }
    };

    const interval = window.setInterval(onPeriodicSave, 10000);
    window.addEventListener('beforeunload', onLifecycleSave);
    window.addEventListener('pagehide', onLifecycleSave);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('beforeunload', onLifecycleSave);
      window.removeEventListener('pagehide', onLifecycleSave);
      document.removeEventListener('visibilitychange', onVisibility);
      persistSessionSnapshot(true);
    };
  }, [activeTrackId, flushPlaybackSession]);

  const handleCreatePlaylist = useCallback(
    (name: string, trackIds: string[]) => {
      const newPlaylist = {
        id: `pl-${Date.now()}`,
        name,
        trackIds,
      };
      setPersisted((prev) => ({
        ...prev,
        savedCustomPlaylists: [...prev.savedCustomPlaylists, newPlaylist],
      }));
      setScanStatusNotice(`Created playlist "${name}" with ${trackIds.length} tracks.`);
      appendLog('PLAYBACK', `Created custom playlist "${name}" (${trackIds.length} tracks).`);
    },
    [appendLog]
  );

  const handleDeletePlaylist = useCallback((id: string) => {
    setPersisted((prev) => ({
      ...prev,
      savedCustomPlaylists: prev.savedCustomPlaylists.filter((p) => p.id !== id),
    }));
  }, []);

  const handleUpdatePlaylistTracks = useCallback((id: string, trackIds: string[]) => {
    setPersisted((prev) => ({
      ...prev,
      savedCustomPlaylists: prev.savedCustomPlaylists.map((p) =>
        p.id === id ? { ...p, trackIds } : p
      ),
    }));
  }, []);

  const handleLocalFilesSelected = async (
    files: FileList | null,
    inputEl?: HTMLInputElement | null
  ) => {
    if (!files || files.length === 0) return;
    setIsScanning(true);
    setScanStatusNotice(`Preparing ${files.length} selected files...`);
    try {
      const scanned = await scanLocalFileList(files, {
        onProgress: (p) => {
          setScanStatusNotice(
            p.phase === 'reading'
              ? `Reading tags ${p.completed} / ${p.total}...`
              : `Caching library ${p.completed} / ${p.total}...`
          );
        },
      });
      if (scanned.length > 0) {
        const mergedNext = mergeScannedTracks(localImportedTracks, scanned);
        setLocalImportedTracks(mergedNext);
        setQueue(mergedNext);
        setActiveTrackId((prevId) => prevId ?? scanned[0].id);
        setPersisted((prev) => ({
          ...prev,
          librarySettings: {
            ...prev.librarySettings,
            storagePermissionGranted: true,
            savedFolderLabel: scanned[0].folderPath.split('/').slice(0, 3).join('/'),
          },
        }));
        const msg = `Added ${scanned.length} audio tracks (ready offline with embedded tags, art & lyrics).`;
        setScanStatusNotice(msg);
        appendLog('SCAN', msg);
        setActiveSection('library');
      } else {
        const msg = 'No supported lossless/audio files (.flac, .wav, .mp3, .m4a, .opus, .dsf) found in selection.';
        setScanStatusNotice(msg);
        appendLog('SCAN', msg);
      }
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? `Import interrupted: ${err.message}`
          : 'Could not read selected files. Try importing smaller folder batches.';
      setScanStatusNotice(msg);
      appendLog('SCAN', msg);
    } finally {
      if (inputEl) inputEl.value = '';
      setIsScanning(false);
    }
  };

  const triggerFolderPermissionAndScan = async () => {
    setScanStatusNotice(null);

    // 1. Native Android APK wrapper (READ_MEDIA_AUDIO + full MediaStore auto-scan)
    if (getPlatformScanMode() === 'native-android-apk') {
      setIsScanning(true);
      try {
        const granted = await requestNativeAudioPermission();
        if (!granted) {
          setPersisted((prev) => ({
            ...prev,
            librarySettings: { ...prev.librarySettings, storagePermissionGranted: false },
          }));
          setScanStatusNotice('Audio storage permission was denied by Android.');
          return;
        }
        const tracks = await scanAllNativeDeviceAudio();
        if (tracks && tracks.length > 0) {
          setLocalImportedTracks((prev) => mergeScannedTracks(prev, tracks));
          setQueue(tracks);
          setActiveTrackId(tracks[0].id);
          setPersisted((prev) => ({
            ...prev,
            librarySettings: {
              ...prev.librarySettings,
              storagePermissionGranted: true,
              savedFolderLabel: 'Android MediaStore',
            },
          }));
          const msg = `Permission granted: auto-scanned ${tracks.length} tracks from device storage.`;
          setScanStatusNotice(msg);
          appendLog('SCAN', msg);
          setActiveSection('library');
        } else {
          setPersisted((prev) => ({
            ...prev,
            librarySettings: { ...prev.librarySettings, storagePermissionGranted: true },
          }));
          setScanStatusNotice('Permission granted, but MediaStore reported 0 audio files.');
        }
      } finally {
        setIsScanning(false);
      }
      return;
    }

    // 2. Desktop File System Access API (persistent folder handle)
    if (supportsDirectoryPicker()) {
      const handle = await pickDirectoryHandle();
      if (handle) {
        setIsScanning(true);
        setScanStatusNotice(`Scanning "${handle.name}"...`);
        try {
          const entries = await collectEntriesFromDirectoryHandle(handle, {
            onProgress: (info) => {
              setScanStatusNotice(
                `Scanning "${info.currentFolder}" (${info.scannedFolders} folders, ${info.foundFiles} files)...`
              );
            },
          });
          const scanned = await scanLocalEntries(entries, {
            onProgress: (p) => {
              setScanStatusNotice(
                p.phase === 'reading'
                  ? `Reading tags ${p.completed} / ${p.total}...`
                  : `Caching library ${p.completed} / ${p.total}...`
              );
            },
          });
          if (scanned.length > 0) {
            const mergedNext = mergeScannedTracks(localImportedTracks, scanned);
            setLocalImportedTracks(mergedNext);
            setQueue(mergedNext);
            setActiveTrackId((prevId) => prevId ?? scanned[0].id);
            setPersisted((prev) => ({
              ...prev,
              librarySettings: {
                ...prev.librarySettings,
                storagePermissionGranted: true,
                savedFolderLabel: handle.name,
              },
            }));
            const msg = `Scanned & cached ${scanned.length} tracks in "${handle.name}".`;
            setScanStatusNotice(msg);
            appendLog('SCAN', msg);
            setActiveSection('library');
          } else {
            setScanStatusNotice(`Folder "${handle.name}" opened, but contained 0 audio files.`);
          }
          return;
        } catch (err) {
          const msg =
            err instanceof Error && err.message
              ? `Folder scan interrupted: ${err.message}`
              : 'Could not complete folder scan.';
          setScanStatusNotice(msg);
          appendLog('SCAN', msg);
          return;
        } finally {
          setIsScanning(false);
        }
      }
      return;
    }

    // 3. Mobile Browser / WebView fallback: cannot silently auto-scan OS storage without native APK wrapper
    if (isAndroidUserAgent()) {
      setScanStatusNotice(
        'Mobile browsers cannot grant background full-device storage access. Select your songs below via "Select Audio Files" (cached offline after picking), or use the Verspor Hi-Fi Android APK for one-tap full MediaStore scan.'
      );
      audioFilesInputRef.current?.click();
    } else {
      folderInputRef.current?.click();
    }
  };

  const handlePickAudioFiles = () => {
    setScanStatusNotice(null);
    audioFilesInputRef.current?.click();
  };

  const handleRescanSavedFolder = async () => {
    if (getPlatformScanMode() === 'native-android-apk') {
      setIsScanning(true);
      try {
        const nativeTracks = await scanAllNativeDeviceAudio();
        if (nativeTracks && nativeTracks.length > 0) {
          setLocalImportedTracks((prev) => mergeScannedTracks(prev, nativeTracks));
          setScanStatusNotice(`Rescanned MediaStore: ${nativeTracks.length} device tracks indexed.`);
          appendLog('SCAN', `Rescanned Android MediaStore (${nativeTracks.length} tracks).`);
        }
      } finally {
        setIsScanning(false);
      }
      return;
    }

    const handle = await loadSavedDirectoryHandle();
    if (handle) {
      const ok = await ensureDirectoryPermission(handle, true);
      if (ok) {
        setIsScanning(true);
        try {
          const entries = await collectEntriesFromDirectoryHandle(handle, {
            onProgress: (info) => {
              setScanStatusNotice(
                `Rescanning "${info.currentFolder}" (${info.foundFiles} files)...`
              );
            },
          });
          const scanned = await scanLocalEntries(entries, {
            onProgress: (p) => {
              setScanStatusNotice(
                p.phase === 'reading'
                  ? `Reading tags ${p.completed} / ${p.total}...`
                  : `Caching library ${p.completed} / ${p.total}...`
              );
            },
          });
          if (scanned.length > 0) {
            setLocalImportedTracks((prev) => mergeScannedTracks(prev, scanned));
          }
          setScanStatusNotice(`Rescanned "${handle.name}": ${scanned.length} local tracks indexed.`);
          appendLog('SCAN', `Rescanned "${handle.name}": ${scanned.length} local tracks indexed.`);
          return;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Folder rescan failed.';
          setScanStatusNotice(msg);
          appendLog('SCAN', msg);
          return;
        } finally {
          setIsScanning(false);
        }
      }
    }
    setScanStatusNotice(`Library index verified (${activeTracks.length} active tracks).`);
    appendLog('SCAN', `Verified active library index (${activeTracks.length} active tracks).`);
  };

  const handleRevokePermission = async () => {
    await clearSavedDirectoryHandle();
    setPersisted((prev) => ({
      ...prev,
      librarySettings: {
        ...prev.librarySettings,
        storagePermissionGranted: false,
        savedFolderLabel: null,
      },
    }));
    setScanStatusNotice('Saved folder handle permission cleared.');
    appendLog('SCAN', 'Revoked saved storage folder handle permission.');
  };

  const handleClearLocalCache = async () => {
    for (const t of localImportedTracks) {
      if (t.objectUrl?.startsWith('blob:')) URL.revokeObjectURL(t.objectUrl);
      if (t.artUrl?.startsWith('blob:')) URL.revokeObjectURL(t.artUrl);
    }
    await clearCachedLocalTracks();
    await clearSavedDirectoryHandle();
    setLocalImportedTracks([]);
    setPersisted((prev) => ({
      ...prev,
      librarySettings: {
        ...prev.librarySettings,
        storagePermissionGranted: false,
        savedFolderLabel: null,
      },
    }));
    setQueue([]);
    setActiveTrackId(null);
    setScanStatusNotice('Cleared all offline cached audio files and album art.');
    appendLog('SCAN', 'Cleared IndexedDB offline track cache.');
  };

  const handleResetAllSettings = () => {
    setPersisted((prev) => ({
      ...prev,
      dsp: DEFAULT_DSP_SETTINGS,
      eqPresets: DEFAULT_EQ_PRESETS,
      dacProfiles: SEED_DAC_DEVICES,
      activeDacId: 'internal-ldac',
      librarySettings: {
        ...DEFAULT_LIBRARY_SETTINGS,
        storagePermissionGranted: localImportedTracks.length > 0,
        savedFolderLabel: prev.librarySettings.savedFolderLabel,
      },
      repeatMode: 'folder',
      diagnosticLogs: [
        {
          timestamp: new Date().toISOString(),
          category: 'SCAN',
          message: 'Restored default audio, DSP, DAC & theme settings.',
        },
      ],
    }));
    setScanStatusNotice('All audio, DAC, and appearance settings reset to defaults.');
  };

  const handleUpdateDsp = (patch: Partial<DspSettings>) => {
    setPersisted((prev) => {
      const shouldExitPure = shouldAutoExitPureMode(patch);
      return {
        ...prev,
        dsp: {
          ...prev.dsp,
          ...patch,
          ...(shouldExitPure ? { pureMode: false } : {}),
        },
      };
    });
  };

  const handleSelectEqPreset = (preset: EqPreset) => {
    setPersisted((prev) => ({
      ...prev,
      dsp: {
        ...prev.dsp,
        pureMode: false,
        eqEnabled: true,
        eqMode: 'graphic',
        activePresetId: preset.id,
        bandGains: [...preset.gains],
      },
    }));
    appendLog('DSP', `Applied EQ preset "${preset.name}".`);
  };

  const handleSaveCustomPreset = (name: string, gains: number[]) => {
    const id = `custom-${Date.now()}`;
    const newPreset: EqPreset = { id, name, gains: [...gains], isCustom: true };
    setPersisted((prev) => ({
      ...prev,
      eqPresets: [...prev.eqPresets, newPreset],
      dsp: {
        ...prev.dsp,
        pureMode: false,
        eqEnabled: true,
        eqMode: 'graphic',
        activePresetId: id,
        bandGains: [...gains],
      },
    }));
    appendLog('DSP', `Saved custom EQ preset "${name}".`);
  };

  const handleUpdateDac = (id: string, patch: Partial<DacDeviceProfile>) => {
    setPersisted((prev) => ({
      ...prev,
      dacProfiles: prev.dacProfiles.map((d) => (d.id === id ? { ...d, ...patch } : d)),
    }));
  };

  const handleSaveProfileForDac = (dac: DacDeviceProfile) => {
    const existingLimit = persistedRef.current.savedOutputProfiles?.[getOutputProfileKey(dac)]?.safeVolumeLimitStep;
    const prof = createOutputAudioProfile(dac, persisted.dsp, existingLimit);
    setPersisted((prev) => ({
      ...prev,
      savedOutputProfiles: {
        ...(prev.savedOutputProfiles ?? {}),
        [prof.deviceKey]: prof,
      },
    }));
    appendLog('DAC', `Saved DSP & volume profile for "${dac.name}".`);
  };

  const handleUpdateSavedProfileLimit = (deviceKey: string, safeVolumeLimitStep: number) => {
    setPersisted((prev) => {
      const existing = prev.savedOutputProfiles?.[deviceKey];
      if (!existing) return prev;
      return {
        ...prev,
        savedOutputProfiles: {
          ...prev.savedOutputProfiles,
          [deviceKey]: {
            ...existing,
            safeVolumeLimitStep: clampProfileVolumeToSafeLimit(safeVolumeLimitStep),
            updatedAt: Date.now(),
          },
        },
      };
    });
  };

  const handleDeleteSavedProfile = (deviceKey: string) => {
    setPersisted((prev) => {
      const next = { ...(prev.savedOutputProfiles ?? {}) };
      delete next[deviceKey];
      return { ...prev, savedOutputProfiles: next };
    });
    appendLog('DAC', `Removed saved output profile (${deviceKey}).`);
  };

  const handleSaveFolderPreset = (folderPath: string) => {
    const preset = createFolderAudioPreset(folderPath, persistedRef.current.dsp);
    setPersisted((prev) => ({
      ...prev,
      savedFolderPresets: {
        ...(prev.savedFolderPresets ?? {}),
        [folderPath]: preset,
      },
    }));
    setScanStatusNotice(`Saved EQ/MSEB preset for folder "${preset.folderName}".`);
    appendLog('DSP', `Saved folder auto-preset for ${folderPath}.`);
  };

  const handleClearFolderPreset = (folderPath: string) => {
    setPersisted((prev) => {
      const next = { ...(prev.savedFolderPresets ?? {}) };
      delete next[folderPath];
      return { ...prev, savedFolderPresets: next };
    });
    setScanStatusNotice('Removed saved folder EQ preset.');
    appendLog('DSP', `Cleared folder auto-preset for ${folderPath}.`);
  };

  const handleApplyDrResults = (updates: Record<string, DrReplayGainResult>) => {
    const entries = Object.entries(updates);
    if (entries.length === 0) return;
    setPersisted((prev) => {
      const nextOverrides = { ...prev.trackOverrides };
      for (const [trackId, res] of entries) {
        nextOverrides[trackId] = {
          ...nextOverrides[trackId],
          replayGainTrackDb: res.trackGainDb,
          replayGainTrackPeak: res.trackPeak,
          drScore: res.drScore,
          truePeakDb: res.truePeakDb,
        };
      }
      return { ...prev, trackOverrides: nextOverrides };
    });
    setScanStatusNotice(`Saved Dynamic Range & ReplayGain scores for ${entries.length} tracks.`);
    appendLog('SCAN', `DR & ReplayGain scan stored results for ${entries.length} tracks.`);
  };

  const handleApplyBatchEnrich = (result: BatchEnrichFinalPayload) => {
    setPersisted((prev) => {
      const nextOverrides = { ...prev.trackOverrides };
      for (const [trackId, artUrl] of Object.entries(result.artUpdates)) {
        nextOverrides[trackId] = {
          ...nextOverrides[trackId],
          artUrl,
        };
      }
      for (const [trackId, lyr] of Object.entries(result.lyricsUpdates)) {
        nextOverrides[trackId] = {
          ...nextOverrides[trackId],
          lrcLyrics: lyr.lrcLyrics,
          plainLyrics: lyr.plainLyrics,
          lyricsSource: result.embeddedFileCount ? 'embedded' : lyr.lyricsSource,
        };
      }
      return { ...prev, trackOverrides: nextOverrides };
    });

    if (result.objectUrlUpdates && Object.keys(result.objectUrlUpdates).length > 0) {
      const updates = result.objectUrlUpdates;
      setLocalImportedTracks((prev) =>
        prev.map((t) => (updates[t.id] ? { ...t, objectUrl: updates[t.id] } : t))
      );
    }

    const fileNote =
      result.embeddedFileCount && result.embeddedFileCount > 0
        ? ` Wrote tags permanently into ${result.embeddedFileCount} audio files.`
        : '';
    const msg = `Enriched ${result.foundArtCount} album covers & ${result.foundLyricsCount} lyrics offline.${fileNote}`;
    setScanStatusNotice(msg);
    appendLog('SCAN', msg);
  };

  const handleReorderQueue = (fromIdx: number, toIdx: number) => {
    if (persisted.librarySettings.lockQueue) return;
    if (fromIdx === toIdx) return;
    setQueue((prev) => {
      if (fromIdx < 0 || toIdx < 0 || fromIdx >= prev.length || toIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
  };

  const handleUpdateLibrarySettings = (patch: Partial<LibrarySettings>) => {
    setPersisted((prev) => ({
      ...prev,
      librarySettings: { ...prev.librarySettings, ...patch },
    }));
  };

  const handleUpdateTheme = (patch: Partial<ThemeSettings>) => {
    setPersisted((prev) => ({
      ...prev,
      librarySettings: {
        ...prev.librarySettings,
        theme: { ...prev.librarySettings.theme, ...patch },
      },
    }));
    if (patch.mode) {
      appendLog('THEME', `Switched theme mode to ${patch.mode}.`);
    }
  };

  const handleSaveTags = async (trackId: string, payload: TagEditorSavePayload) => {
    const targetTrack = allRawTracks.find((t) => t.id === trackId);
    const lyricsText = payload.lyrics?.trim();
    const classifiedLyrics = lyricsText ? classifyLyricsText(lyricsText) : {};
    const tempArtUrl = payload.artFile
      ? URL.createObjectURL(payload.artFile)
      : payload.artRemoteUrl || undefined;

    setPersisted((prev) => ({
      ...prev,
      trackOverrides: {
        ...prev.trackOverrides,
        [trackId]: {
          ...prev.trackOverrides[trackId],
          title: payload.title,
          artist: payload.artist,
          album: payload.album,
          genre: payload.genre,
          year: payload.year,
          ...(lyricsText
            ? {
                lrcLyrics: classifiedLyrics.lrcLyrics,
                plainLyrics: classifiedLyrics.plainLyrics,
                lyricsSource: 'manual' as const,
              }
            : {
                lrcLyrics: undefined,
                plainLyrics: undefined,
              }),
          ...(tempArtUrl ? { artUrl: tempArtUrl } : {}),
        },
      },
    }));

    if (payload.embedInFile && targetTrack) {
      const outcome = await embedMetadataPermanentlyInTrack(targetTrack, {
        title: payload.title,
        artist: payload.artist,
        album: payload.album,
        genre: payload.genre,
        year: payload.year,
        lyrics: lyricsText,
        artFile: payload.artFile,
        artRemoteUrl: payload.artRemoteUrl,
      });

      if (!outcome.ok) {
        setScanStatusNotice(outcome.message);
        appendLog('SCAN', outcome.message);
        throw new Error(outcome.message);
      }

      setPersisted((prev) => ({
        ...prev,
        trackOverrides: {
          ...prev.trackOverrides,
          [trackId]: {
            ...prev.trackOverrides[trackId],
            ...(outcome.updatedArtUrl ? { artUrl: outcome.updatedArtUrl } : {}),
            ...(lyricsText ? { lyricsSource: 'embedded' as const } : {}),
          },
        },
      }));

      if (outcome.updatedObjectUrl || outcome.updatedArtUrl) {
        setLocalImportedTracks((prev) =>
          prev.map((t) =>
            t.id === trackId
              ? {
                  ...t,
                  ...(outcome.updatedObjectUrl ? { objectUrl: outcome.updatedObjectUrl } : {}),
                  ...(outcome.updatedArtUrl ? { artUrl: outcome.updatedArtUrl } : {}),
                }
              : t
          )
        );
      }

      setScanStatusNotice(outcome.message);
      appendLog('SCAN', outcome.message);
    }
  };

  const handleApplyBatchTagFixes = (fixes: ProposedTagFix[]) => {
    if (fixes.length === 0) return;
    setPersisted((prev) => {
      const nextOverrides = { ...prev.trackOverrides };
      for (const fix of fixes) {
        nextOverrides[fix.trackId] = {
          ...nextOverrides[fix.trackId],
          title: fix.after.title,
          artist: fix.after.artist,
          album: fix.after.album,
        };
      }
      return { ...prev, trackOverrides: nextOverrides };
    });
    setScanStatusNotice(`Cleaned metadata on ${fixes.length} tracks.`);
    appendLog('SCAN', `Batch Tag Auto-Fix updated ${fixes.length} tracks.`);
  };

  const handleAdjustLyricsOffset = (trackId: string, deltaMs: number) => {
    setPersisted((prev) => {
      const currentOffset = prev.trackOverrides[trackId]?.lyricsOffsetMs ?? 0;
      return {
        ...prev,
        trackOverrides: {
          ...prev.trackOverrides,
          [trackId]: {
            ...prev.trackOverrides[trackId],
            lyricsOffsetMs: currentOffset + deltaMs,
          },
        },
      };
    });
  };

  const handleImportLrc = (trackId: string, lrcText: string) => {
    const classified = classifyLyricsText(lrcText);
    setPersisted((prev) => ({
      ...prev,
      trackOverrides: {
        ...prev.trackOverrides,
        [trackId]: {
          ...prev.trackOverrides[trackId],
          lrcLyrics: classified.lrcLyrics,
          plainLyrics: classified.plainLyrics,
          lyricsSource: 'manual',
        },
      },
    }));
    appendLog('LYRICS', `Imported external .lrc lyrics for track ${trackId}.`);
  };

  const handleSaveAndEmbedLrc = async (trackId: string, lrcText: string) => {
    handleImportLrc(trackId, lrcText);
    const targetTrack = allRawTracks.find((t) => t.id === trackId);
    if (!targetTrack) return;
    const outcome = await embedMetadataPermanentlyInTrack(targetTrack, {
      lyrics: lrcText,
    });
    if (outcome.ok) {
      setPersisted((prev) => ({
        ...prev,
        trackOverrides: {
          ...prev.trackOverrides,
          [trackId]: {
            ...prev.trackOverrides[trackId],
            lrcLyrics: lrcText,
            lyricsSource: 'embedded',
          },
        },
      }));
      if (outcome.updatedObjectUrl) {
        const nextUrl = outcome.updatedObjectUrl;
        setLocalImportedTracks((prev) =>
          prev.map((t) => (t.id === trackId ? { ...t, objectUrl: nextUrl } : t))
        );
      }
    }
    setScanStatusNotice(outcome.message);
    appendLog('LYRICS', outcome.message);
  };

  const handleRateTrack = (trackId: string, rating: number) => {
    setPersisted((prev) => ({
      ...prev,
      trackOverrides: {
        ...prev.trackOverrides,
        [trackId]: {
          ...prev.trackOverrides[trackId],
          rating,
        },
      },
    }));
  };

  const handleAddBookmark = useCallback(
    (trackId: string, timeSec: number, label?: string) => {
      const clampedSec = Math.max(0, Math.round(timeSec * 10) / 10);
      const entry = {
        id: `bm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timeSec: clampedSec,
        label: label?.trim() || '',
        createdAt: Date.now(),
      };
      setPersisted((prev) => {
        const currentList = prev.trackBookmarks?.[trackId] ?? [];
        const nextList = [...currentList, entry].sort((a, b) => a.timeSec - b.timeSec);
        return {
          ...prev,
          trackBookmarks: {
            ...(prev.trackBookmarks ?? {}),
            [trackId]: nextList,
          },
        };
      });
      appendLog('PLAYBACK', `Pinned bookmark at ${Math.floor(clampedSec)}s on track ${trackId}.`);
    },
    [appendLog]
  );

  const handleDeleteBookmark = useCallback((trackId: string, bookmarkId: string) => {
    setPersisted((prev) => {
      const currentList = prev.trackBookmarks?.[trackId] ?? [];
      const nextList = currentList.filter((b) => b.id !== bookmarkId);
      const nextMap = { ...(prev.trackBookmarks ?? {}) };
      if (nextList.length === 0) {
        delete nextMap[trackId];
      } else {
        nextMap[trackId] = nextList;
      }
      return {
        ...prev,
        trackBookmarks: nextMap,
      };
    });
  }, []);

  const handleSaveQueueAsPlaylist = useCallback(
    (name: string) => {
      const ids = queue.map((t) => t.id);
      if (ids.length === 0) return;
      handleCreatePlaylist(name, ids);
    },
    [queue, handleCreatePlaylist]
  );

  const handleSetAbPoint = (point: 'A' | 'B' | 'clear') => {
    if (point === 'clear') {
      setAbRepeat({ aSec: null, bSec: null });
      return;
    }
    if (point === 'A') {
      setAbRepeat({ aSec: Math.floor(currentTimeRef.current), bSec: null });
    } else {
      const start = abRepeat.aSec ?? 0;
      const end = Math.max(start + 2, Math.floor(currentTimeRef.current));
      setAbRepeat({ aSec: start, bSec: end });
    }
  };

  const handleExportBackup = () => {
    const json = serializeLocalBackup(persistedRef.current);
    const fileName = `verspor-phone-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const nativePath = saveNativeLocalBackup(json, fileName);
    if (nativePath) {
      setBackupStatusMessage(`Backup saved locally on phone: ${nativePath}`);
      appendLog('SCAN', `Saved phone-local backup (${nativePath}).`);
      return;
    }
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
    setBackupStatusMessage(`Saved local phone backup file (${fileName}).`);
    appendLog('SCAN', `Exported local phone backup (${fileName}).`);
  };

  const handleImportBackup = async (file: File) => {
    try {
      const text = await file.text();
      const res = parseLocalBackup(text, persistedRef.current);
      if (res.ok) {
        setPersisted(res.state);
        savePersistedState(res.state);
        setBackupStatusMessage(res.summary);
        appendLog('SCAN', res.summary);
      } else {
        setBackupStatusMessage(res.error);
      }
    } catch {
      setBackupStatusMessage('Failed to read backup file from device storage.');
    }
  };

  const handleExportDiagnostics = () => {
    const diag = vesperAudio.getDiagnostics();
    const header = [
      `Verspor Hi-Fi Diagnostic Log — ${new Date().toISOString()}`,
      `Active DAC: ${activeDac.name} (${activeDac.chipset}) · Driver=${activeDac.driverPath} · Filter=${activeDac.digitalFilter} · Gain=${activeDac.gainMode}(+${activeDac.maxVolumeBoostDb}dB) · Buffer=${activeDac.usbBufferMs}ms · DSD=${activeDac.dsdMode}`,
      `Volume: Step ${activeDac.volumeStep}/100 (${activeDac.currentDb} dB)`,
      `DSP: ${persisted.dsp.pureMode ? 'Pure Bit-Perfect' : 'Studio DSP'} · Engine=${persisted.dsp.equalizerEngine ?? 'studio'} · Resampler=${persisted.dsp.resamplerQuality} · Speed=${persisted.dsp.playbackSpeed}x`,
      `Path: ${diag.signalPath} · SampleRate=${diag.contextSampleRateHz ?? 'native'}Hz`,
      `Theme: ${theme.mode} · Accent=${effectiveAccent}`,
      '--- EVENTS ---',
    ];
    const lines = persisted.diagnosticLogs.map(
      (l) => `${l.timestamp} [${l.category}] ${l.message}`
    );
    const content = [...header, ...lines].join('\n') + '\n';
    const fileName = `vesper-hifi-diagnostics-${new Date().toISOString().slice(0, 10)}.log`;

    const nativeSave = saveNativeTextFile({
      content,
      fileName,
      subFolder: 'Logs',
      mimeType: 'text/plain',
    });
    if (nativeSave?.ok) {
      const msg = `Saved log to ${nativeSave.location ?? fileName}`;
      setDiagnosticsStatusMessage(msg);
      appendLog('SCAN', `Exported diagnostics (${msg}).`);
      return;
    }

    try {
      const blob = new Blob([content], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      const msg = `Downloaded ${fileName} (${persisted.diagnosticLogs.length} events)`;
      setDiagnosticsStatusMessage(msg);
      appendLog('SCAN', `Exported diagnostics log (${fileName}).`);
    } catch {
      setDiagnosticsStatusMessage('Unable to export diagnostic log on this browser.');
    }
  };

  const hasUpdateAvailable =
    remoteConfig.enableUpdatePrompt &&
    isNewerAppVersion(
      installedVersion.versionCode,
      installedVersion.versionName,
      remoteConfig.latestVersionCode,
      remoteConfig.latestVersionName
    );

  const handleInstallAppUpdate = useCallback(() => {
    const url = remoteConfig.apkDownloadUrl.trim();
    if (!url || !isValidHttpsApkUrl(url)) {
      setUpdateCheckError('No valid HTTPS APK download link has been published yet.');
      return;
    }
    if (installedVersion.isNativeApk) {
      setApkDownloadProgress({
        active: true,
        percent: 5,
        phase: 'downloading',
        message: `Downloading Verspor Hi-Fi v${remoteConfig.latestVersionName}...`,
      });
      const started = triggerNativeApkUpdate(url, remoteConfig.latestVersionName);
      if (!started) {
        setApkDownloadProgress({
          active: false,
          percent: 0,
          phase: 'error',
          message: 'Could not start Android APK installer bridge.',
        });
      }
      return;
    }
    markUpdateVersionHandled(remoteConfig.latestVersionCode);
    setUpdateModalDismissedThisLaunch(true);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noreferrer';
    anchor.download = `Verspor-HiFi-v${remoteConfig.latestVersionName}.apk`;
    anchor.click();
  }, [
    installedVersion.isNativeApk,
    remoteConfig.apkDownloadUrl,
    remoteConfig.latestVersionName,
    remoteConfig.latestVersionCode,
    markUpdateVersionHandled,
  ]);

  const handleNavigateSection = (
    section: AppSection,
    options?: { allowDisconnectedDac?: boolean }
  ) => {
    if (section === 'equalizer' && !remoteConfig.enableEqualizer) {
      return;
    }
    const allowOfflineDac = Boolean(options?.allowDisconnectedDac);
    if (section === 'dac' && (!remoteConfig.enableUsbDacMode || (!isUsbDacConnected && !allowOfflineDac))) {
      return;
    }
    if (section === 'dac') {
      setDacStudioBypassGuard(allowOfflineDac);
    }
    if (section === 'equalizer' || section === 'dac') {
      lastSubReturnSectionRef.current = activeSection;
    }
    if (section === 'library' && activeSection === 'library') {
      setLibraryTab(theme.appStyle === 'material' ? 'songs' : 'hub');
    }
    if (section === 'settings') {
      setSettingsSubPage('hub');
    }
    setActiveSection(section);
  };

  const handleAddToQueueNext = useCallback(
    (t: Track) => {
      setQueue((prev) =>
        addTrackNextInQueue(
          prev,
          currentTrack?.id ?? null,
          t,
          persisted.librarySettings.noDuplicatesInQueue
        )
      );
    },
    [currentTrack?.id, persisted.librarySettings.noDuplicatesInQueue]
  );

  const handleHideTracks = useCallback(
    (trackIds: string[]) => {
      if (trackIds.length === 0) return;
      const idSet = new Set(trackIds);
      setPersisted((prev) => ({
        ...prev,
        hiddenTrackIds: Array.from(new Set([...(prev.hiddenTrackIds ?? []), ...trackIds])),
      }));
      setQueue((prev) => prev.filter((item) => !idSet.has(item.id)));
      appendLog('SCAN', `Hid ${trackIds.length} track(s) from active library.`);
    },
    [appendLog]
  );

  const handleUnhideAllTracks = useCallback(() => {
    setPersisted((prev) => ({ ...prev, hiddenTrackIds: [] }));
    appendLog('SCAN', 'Restored all previously hidden tracks.');
  }, [appendLog]);

  const handleStartSimilarRadio = useCallback(
    (seedTrack: Track) => {
      const radioQueue = buildSimilarSongRadio(seedTrack, activeTracks, 30);
      if (radioQueue.length === 0) return;
      handlePlayTrack(radioQueue[0], radioQueue);
      appendLog('PLAYBACK', `Started Similar Song Radio from "${seedTrack.title}" (${radioQueue.length} tracks).`);
    },
    [activeTracks, handlePlayTrack, appendLog]
  );

  const handleStartMoodMix = useCallback(
    (mode: MoodMixMode, seedTrack?: Track | null) => {
      const resolvedSeed = seedTrack ?? currentTrack;
      const mixQueue = buildSmartMoodMix(activeTracks, {
        mode,
        seedTrack: resolvedSeed,
        limit: 36,
      });
      if (mixQueue.length === 0) return;
      setActiveMoodMixMode(mode);
      if (resolvedSeed && currentTrack && resolvedSeed.id === currentTrack.id && isPlaying) {
        setQueue(mixQueue);
      } else {
        handlePlayTrack(mixQueue[0], mixQueue);
      }
      appendLog('PLAYBACK', `Generated "${mode}" Mood Mix (${mixQueue.length} tracks, BPM & energy matched).`);
    },
    [activeTracks, currentTrack, isPlaying, handlePlayTrack, appendLog]
  );

  const hasBlockingModalOpen = Boolean(
    fullLyricsOpen ||
      editingTrack ||
      abxOpen ||
      earBalanceOpen ||
      pocketGuardOpen ||
      drScannerTarget ||
      batchTagFixOpen ||
      batchEnrichOpen ||
      ringtoneTrack ||
      globalSyncEditorOpen ||
      globalShareCardOpen
  );

  const triggerPageEnterAnim = useCallback((dir: 'left' | 'right') => {
    setPageEnterAnim(dir);
    if (pageEnterTimerRef.current !== null) {
      window.clearTimeout(pageEnterTimerRef.current);
    }
    pageEnterTimerRef.current = window.setTimeout(() => {
      pageEnterTimerRef.current = null;
      setPageEnterAnim(null);
    }, 240);
  }, []);

  useEffect(() => {
    return () => {
      if (pageEnterTimerRef.current !== null) {
        window.clearTimeout(pageEnterTimerRef.current);
      }
    };
  }, []);

  const handleMainTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (hasBlockingModalOpen || activeSection === 'playing' || e.touches.length !== 1) {
      pageSwipeSessionRef.current = null;
      return;
    }
    const target = e.target as HTMLElement | null;
    if (shouldBlockPageSwipe(target, mainSwipeRef.current)) {
      pageSwipeSessionRef.current = null;
      return;
    }
    const t = e.touches[0];
    pageSwipeSessionRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      startTs: performance.now(),
      axis: 'pending',
    };
  };

  const handleMainTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    const s = pageSwipeSessionRef.current;
    if (!s || s.axis === 'cancelled' || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - s.startX;
    const dy = t.clientY - s.startY;

    if (s.axis === 'pending') {
      if (Math.hypot(dx, dy) < 12) return;
      if (Math.abs(dy) >= Math.abs(dx) * 0.85) {
        s.axis = 'cancelled';
        return;
      }
      s.axis = 'horizontal';
    }

    const canBack = Boolean(
      resolveSwipeNavigationTarget({
        activeSection,
        settingsSubPage,
        lastSubReturnSection: lastSubReturnSectionRef.current,
        deltaStep: -1,
      })
    );
    const canForward = Boolean(
      resolveSwipeNavigationTarget({
        activeSection,
        settingsSubPage,
        lastSubReturnSection: lastSubReturnSectionRef.current,
        deltaStep: 1,
      })
    );

    const { visualPx, tabOffset } = computeSwipeVisualDragPx({
      rawDx: dx,
      viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 390,
      canGoRightSwipeBack: canBack,
      canGoLeftSwipeForward: canForward,
    });
    setPageSwipeDragX(visualPx);
    setPageSwipeTabOffset(tabOffset === 0 ? null : tabOffset);
  };

  const resetSwipeVisuals = () => {
    setPageSwipeDragX(0);
    setPageSwipeTabOffset(null);
  };

  const handleMainTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const s = pageSwipeSessionRef.current;
    pageSwipeSessionRef.current = null;
    if (!s || s.axis !== 'horizontal') {
      if (pageSwipeDragX !== 0 || pageSwipeTabOffset !== null) {
        resetSwipeVisuals();
      }
      return;
    }

    const t = e.changedTouches[0];
    const dx = t ? t.clientX - s.startX : 0;
    const durationMs = performance.now() - s.startTs;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;

    resetSwipeVisuals();

    if (!shouldCommitPageSwipe({ dx, durationMs, viewportWidth: vw })) {
      return;
    }

    const deltaStep: 1 | -1 = dx < 0 ? 1 : -1;
    const target = resolveSwipeNavigationTarget({
      activeSection,
      settingsSubPage,
      lastSubReturnSection: lastSubReturnSectionRef.current,
      deltaStep,
    });
    if (!target) return;

    dockScrollRef.current = INITIAL_DOCK_SCROLL_STATE;
    setDockCollapsed(false);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    triggerPageEnterAnim(target.direction === 1 ? 'right' : 'left');

    if (target.kind === 'settings-hub') {
      setSettingsSubPage('hub');
    } else if (target.nextSection) {
      handleNavigateSection(target.nextSection);
    }
  };

  if (isAdminRoute) {
    return (
      <AdminConsoleView
        initialConfig={remoteConfig}
        onConfigPublished={(next) => {
          setRemoteConfig(next);
          try {
            window.localStorage.setItem(REMOTE_CONFIG_CACHE_KEY, JSON.stringify(next));
          } catch {
            // ignore storage errors
          }
        }}
        onApplyDefaultsLocally={(cfg) => {
          handleUpdateTheme({
            mode: cfg.defaultThemeMode,
            appStyle: cfg.defaultAppStyle,
            glassClarityPct: cfg.defaultGlassClarityPct,
            accentColor: cfg.defaultAccentColor,
            dynamicFromArt: false,
          });
        }}
        onExitAdmin={() => {
          if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.delete('admin');
            if (url.searchParams.get('route')?.toLowerCase() === 'admin') {
              url.searchParams.delete('route');
            }
            const cleanPath = url.pathname.replace(/\/+$/, '');
            if (cleanPath.toLowerCase() === '/admin' || cleanPath.toLowerCase().endsWith('/admin')) {
              url.pathname = cleanPath.slice(0, -6) || '/';
            }
            if (isAdminRouteLocation({ pathname: '', hash: url.hash, search: '' })) {
              url.hash = '';
            }
            window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
          }
          setIsAdminRoute(false);
        }}
      />
    );
  }

  const customRootSurface = resolveRootSurfacePalette(theme.appStyle, effectiveThemeMode);
  const rootSurfaceClass = customRootSurface
    ? effectiveThemeMode === 'light'
      ? 'text-slate-900'
      : 'text-zinc-100'
    : isMaterial
    ? effectiveThemeMode === 'light'
      ? 'text-slate-900'
      : 'text-zinc-100'
    : effectiveThemeMode === 'light'
    ? 'bg-[#f4f5f8] text-slate-900'
    : effectiveThemeMode === 'amoled'
    ? 'bg-black text-zinc-100'
    : 'bg-[#090A0F] text-zinc-100';

  return (
    <div
      className={`relative min-h-screen transition-colors duration-200 ${rootSurfaceClass}`}
      style={
        customRootSurface
          ? { backgroundColor: customRootSurface.bg }
          : isMaterial
          ? { backgroundColor: 'var(--mat-bg)' }
          : undefined
      }
    >
      {isGlassTheme && (
        <LiquidGlassFilter
          strengthPct={theme.liquidGlassStrengthPct ?? 50}
          colorDistortionPct={theme.liquidGlassColorDistortionPct ?? 50}
        />
      )}
      {splashVisible && <SplashScreen onComplete={() => setSplashVisible(false)} />}

      {/* Warm Tube radial filament glow (zero-lag CSS gradient) */}
      {theme.appStyle === 'warm-tube' && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0"
          style={{
            background:
              effectiveThemeMode === 'light'
                ? 'radial-gradient(circle at 50% -10%, rgba(245, 158, 11, 0.14), transparent 55%)'
                : 'radial-gradient(circle at 50% -12%, rgba(245, 158, 11, 0.18), transparent 58%)',
          }}
        />
      )}

      {/* Ambient Glow, GPU-safe Beat-Reactive Live Mesh, or Custom Wallpaper across all 7 themes */}
      <AmbientBackdrop
        backgroundStyle={theme.backgroundStyle ?? 'ambient'}
        effectiveThemeMode={effectiveThemeMode}
        customWallpaperDataUrl={theme.customWallpaperDataUrl ?? null}
        wallpaperDimPct={theme.wallpaperDimPct ?? 45}
        accentColor={effectiveAccent}
        palette={artPalette}
        isPlaying={isPlaying}
        animationSpeedPct={theme.animationSpeedPct}
        heroAnimations={theme.heroAnimations}
        meshBeatPulse={theme.meshBeatPulse !== false}
        meshBrightnessPct={theme.meshBrightnessPct ?? 100}
        meshSensitivityPct={theme.meshSensitivityPct ?? 55}
        meshSyncOffsetMs={theme.meshSyncOffsetMs ?? 0}
        meshVividColors={theme.meshVividColors !== false}
      />

      {/* Hidden zero-upload local folder input (Desktop/Browser directory scan) */}
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        accept="audio/*,.flac,.wav,.dsf,.dff,.opus,.m4a,.mp3,.aac,.alac,.aiff,.lrc,.cue,.jpg,.jpeg,.png,.webp"
        className="sr-only"
        onChange={(e) => void handleLocalFilesSelected(e.target.files, e.currentTarget)}
      />

      {/* Hidden zero-upload multi-audio file picker (works reliably on Android & mobile browsers) */}
      <input
        ref={audioFilesInputRef}
        type="file"
        multiple
        accept="audio/*,.flac,.wav,.dsf,.dff,.m4a,.opus,.ogg,.mp3,.aac,.alac,.aiff,.lrc,.cue,.jpg,.jpeg,.png,.webp"
        className="sr-only"
        onChange={(e) => void handleLocalFilesSelected(e.target.files, e.currentTarget)}
      />

      <div className="relative z-10 flex min-h-screen min-w-0 flex-col">
        {activeSection !== 'playing' && (
          <TopBar
            activeSection={activeSection}
            appStyle={theme.appStyle}
            accentColor={effectiveAccent}
            accentInkColor={accentInkColor}
            language={persisted.librarySettings.language}
            minimalUi={Boolean(theme.minimalUi)}
            dockCollapsed={isGlassTheme && dockCollapsed}
            gestureTabOffset={pageSwipeTabOffset}
            onExpandCollapsedDock={() => {
              const next = expandDockFromCollapsedTap(window.scrollY);
              dockScrollRef.current = next;
              setDockCollapsed(next.collapsed);
            }}
            onCollapsedSearchClick={() => {
              if (activeSection === 'search') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
                dockScrollRef.current = INITIAL_DOCK_SCROLL_STATE;
                setDockCollapsed(false);
                const input = document.querySelector<HTMLInputElement>('main input[type="search"], main input');
                input?.focus();
              } else {
                dockScrollRef.current = INITIAL_DOCK_SCROLL_STATE;
                setDockCollapsed(false);
                handleNavigateSection('search');
              }
            }}
            onNavigate={(section) => {
              dockScrollRef.current = INITIAL_DOCK_SCROLL_STATE;
              setDockCollapsed(false);
              handleNavigateSection(section);
            }}
          />
        )}

        <main
          ref={mainSwipeRef}
          onTouchStart={handleMainTouchStart}
          onTouchMove={handleMainTouchMove}
          onTouchEnd={handleMainTouchEnd}
          onTouchCancel={() => {
            pageSwipeSessionRef.current = null;
            resetSwipeVisuals();
          }}
          style={{
            touchAction: activeSection === 'playing' ? undefined : 'pan-y',
            transform:
              pageSwipeDragX !== 0
                ? `translate3d(${pageSwipeDragX}px, 0, 0)`
                : undefined,
            transition:
              pageSwipeDragX === 0
                ? 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)'
                : 'none',
          }}
          className={`${
            activeSection === 'playing'
              ? 'w-full min-w-0 flex-1 flex flex-col overflow-x-clip'
              : 'mx-auto w-full min-w-0 max-w-7xl flex-1 overflow-x-clip px-4 md:px-8 pt-[calc(1.5rem+env(safe-area-inset-top,0px))] md:pt-6 pb-[calc(10.5rem+env(safe-area-inset-bottom,0px))]'
          }${
            pageSwipeDragX === 0 && pageEnterAnim === 'right'
              ? ' vesper-page-enter-right'
              : pageSwipeDragX === 0 && pageEnterAnim === 'left'
              ? ' vesper-page-enter-left'
              : ''
          }`}
        >
          {/* Admin Announcement Banner */}
          {remoteConfig.announcementBanner.trim() && !announcementDismissed && activeSection !== 'playing' && (
            <div className="mb-4 vesper-glass flex items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-xs">
              <div className="flex min-w-0 items-center gap-2.5">
                <Megaphone className="h-4 w-4 shrink-0" style={{ color: effectiveAccent }} aria-hidden="true" />
                <span className="truncate font-medium text-slate-900 dark:text-zinc-100">
                  {remoteConfig.announcementBanner}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAnnouncementDismissed(true)}
                aria-label="Dismiss announcement"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Top in-app update banner intentionally moved to launch-only centered Update Modal */}

          {/* Auto USB Exclusive Detection Banner (auto-dismisses after ~3.6s) */}
          {usbExclusiveBanner && remoteConfig.enableUsbDacMode && activeSection !== 'playing' && (
            <div
              className={`mb-4 flex items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-xs ${
                theme.appStyle === 'material'
                  ? 'bg-[var(--mat-container)] text-[var(--mat-on-container)]'
                  : 'vesper-glass'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setUsbExclusiveBanner(null);
                  handleNavigateSection('dac');
                }}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
              >
                <Usb
                  className="h-4 w-4 shrink-0"
                  style={{ color: theme.appStyle === 'material' ? 'var(--mat-on-container)' : effectiveAccent }}
                  aria-hidden="true"
                />
                <span
                  className={`truncate font-mono font-medium ${
                    theme.appStyle === 'material' ? '' : 'text-slate-900 dark:text-zinc-100'
                  }`}
                >
                  {usbExclusiveBanner}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setUsbExclusiveBanner(null)}
                aria-label="Dismiss USB DAC notice"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {activeSection === 'home' && (
            <HomeView
              tracks={activeTracks}
              recentTracks={recentTracks}
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              isScanning={isScanning}
              scanStatusNotice={scanStatusNotice}
              storagePermissionGranted={persisted.librarySettings.storagePermissionGranted}
              savedFolderLabel={persisted.librarySettings.savedFolderLabel}
              localTrackCount={localImportedTracks.length}
              currentTimeSec={currentTimeSec}
              settings={persisted.librarySettings}
              accentColor={effectiveAccent}
              accentInkColor={accentInkColor}
              onOpenSearch={() => setActiveSection('search')}
              onOpenSettings={() => {
                setSettingsSubPage('hub');
                setActiveSection('settings');
              }}
              onOpenLibrarySection={(tab) => {
                setLibraryTab(tab);
                setActiveSection('library');
              }}
              onGrantAndAutoScan={() => void triggerFolderPermissionAndScan()}
              onPickAudioFiles={handlePickAudioFiles}
              onTogglePlay={handleTogglePlay}
              onOpenNowPlaying={() => setActiveSection('playing')}
              onPlayTrack={handlePlayTrack}
              onPlayAlbum={(albumTracks) => {
                if (albumTracks.length > 0) {
                  handlePlayTrack(albumTracks[0], albumTracks);
                  setActiveSection('playing');
                }
              }}
              onShuffleLibrary={() => {
                if (activeTracks.length > 0) {
                  const shuffled = [...activeTracks].sort(() => Math.random() - 0.5);
                  setShuffle(true);
                  handlePlayTrack(shuffled[0], shuffled);
                }
              }}
              onOpenEqualizer={() => handleNavigateSection('equalizer')}
              onOpenDac={() => handleNavigateSection('dac', { allowDisconnectedDac: true })}
              onOpenStats={() => {
                setSettingsSubPage('stats');
                setActiveSection('settings');
              }}
              usbDacConnected={isUsbDacConnected}
              playHistoryEntries={persisted.playHistoryEntries}
              onStartMoodMix={handleStartMoodMix}
              activeMoodMixMode={activeMoodMixMode}
            />
          )}

          {activeSection === 'library' && (
            <LibraryView
              tracks={activeTracks}
              appStyle={theme.appStyle}
              allRawTrackCount={allRawTracks.length}
              localTrackCount={localImportedTracks.length}
              excludedCount={allRawTracks.length - activeTracks.length}
              activeTrackId={currentTrack?.id ?? null}
              isPlaying={isPlaying}
              isScanning={isScanning}
              storagePermissionGranted={persisted.librarySettings.storagePermissionGranted}
              scanStatusNotice={scanStatusNotice}
              accentColor={effectiveAccent}
              accentInkColor={accentInkColor}
              activeTab={libraryTab}
              currentFolderPath={libraryFolderPath}
              onChangeTab={setLibraryTab}
              onChangeFolderPath={setLibraryFolderPath}
              onPlayTrack={handlePlayTrack}
              onPlayFolder={handlePlayFolder}
              onAddToQueueNext={handleAddToQueueNext}
              onEditTags={(t) => setEditingTrack(t)}
              onImportLrc={handleImportLrc}
              onGrantAndAutoScan={() => void triggerFolderPermissionAndScan()}
              onScanLocalFolder={() => void triggerFolderPermissionAndScan()}
              onPickAudioFiles={handlePickAudioFiles}
              onRescanLibrary={() => void handleRescanSavedFolder()}
              onImportM3u={(name, trackIds) => {
                setPersisted((prev) => ({
                  ...prev,
                  savedCustomPlaylists: [
                    ...prev.savedCustomPlaylists,
                    { id: `m3u-${Date.now()}`, name, trackIds },
                  ],
                }));
              }}
              onImportCueChapters={(albumTitle, chapters) => {
                setCueOverrides((prev) => ({ ...prev, [albumTitle]: chapters }));
                appendLog('SCAN', `Loaded ${chapters.length} CUE chapters for "${albumTitle}".`);
              }}
              onNavigateSettings={() => {
                setSettingsSubPage('hub');
                setActiveSection('settings');
              }}
              onNavigateSearch={() => setActiveSection('search')}
              customPlaylists={persisted.savedCustomPlaylists}
              onCreatePlaylist={handleCreatePlaylist}
              onDeletePlaylist={handleDeletePlaylist}
              onUpdatePlaylistTracks={handleUpdatePlaylistTracks}
              onOpenBatchTagFix={() => setBatchTagFixOpen(true)}
              savedFolderPresets={persisted.savedFolderPresets}
              onSaveFolderPreset={handleSaveFolderPreset}
              onClearFolderPreset={handleClearFolderPreset}
              onOpenDrScanner={(tracksToScan, scopeTitle) =>
                setDrScannerTarget({ tracks: tracksToScan, scopeTitle })
              }
              onOpenBatchEnrich={() => setBatchEnrichOpen(true)}
              onOpenAbxTest={() => setAbxOpen(true)}
              onCutRingtone={(t) => setRingtoneTrack(t)}
              onStartRadio={handleStartSimilarRadio}
              onHideTracks={handleHideTracks}
              playHistoryEntries={persisted.playHistoryEntries}
            />
          )}

          {activeSection === 'search' && (
            <SearchView
              tracks={activeTracks}
              activeTrackId={currentTrack?.id ?? null}
              accentColor={effectiveAccent}
              recentSearches={persisted.recentSearches}
              onSaveRecentSearch={(term) =>
                setPersisted((prev) => ({
                  ...prev,
                  recentSearches: addRecentSearch(prev.recentSearches ?? [], term),
                }))
              }
              onRemoveRecentSearch={(term) =>
                setPersisted((prev) => ({
                  ...prev,
                  recentSearches: removeRecentSearch(prev.recentSearches ?? [], term),
                }))
              }
              onClearRecentSearches={() =>
                setPersisted((prev) => ({
                  ...prev,
                  recentSearches: [],
                }))
              }
              onPlayTrack={handlePlayTrack}
              onAddToQueueNext={handleAddToQueueNext}
            />
          )}

          {activeSection === 'playing' && (
            <NowPlayingView
              track={currentTrack}
              queue={queue}
              recentTracks={recentTracks}
              isPlaying={isPlaying}
              currentTimeSec={currentTimeSec}
              shuffle={shuffle}
              repeatMode={repeatMode}
              abRepeat={abRepeat}
              dac={activeDac}
              dsp={persisted.dsp}
              librarySettings={persisted.librarySettings}
              visualizerMode={persisted.librarySettings.visualizerMode}
              playerLayout={theme.playerLayout ?? 'immersive-blur'}
              artPalette={artPalette}
              isFetchingOnlineLyrics={isFetchingOnlineLyrics}
              onlineLookupError={onlineLookupError}
              accentColor={effectiveAccent}
              accentInkColor={accentInkColor}
              onChangePlayerLayout={(layout) => handleUpdateTheme({ playerLayout: layout })}
              onTogglePlay={handleTogglePlay}
              onPrev={handlePrev}
              onNext={handleNext}
              onSeek={handleSeek}
              onToggleShuffle={() => setShuffle((s) => !s)}
              onSelectRepeatMode={(mode: RepeatMode) =>
                setPersisted((prev) => ({ ...prev, repeatMode: mode }))
              }
              onChangePlaybackSpeed={(speed) => handleUpdateDsp({ playbackSpeed: speed })}
              sleepTimerRemainingSec={sleepRemainingSec}
              onUpdateSleepTimer={(patch) => handleUpdateLibrarySettings(patch)}
              onChangeVisualizerMode={(mode) =>
                handleUpdateLibrarySettings({ visualizerMode: mode })
              }
              onSetAbPoint={handleSetAbPoint}
              onSelectTrack={(t) => handlePlayTrack(t)}
              onMoveQueueItem={(idx, dir) => {
                if (persisted.librarySettings.lockQueue) return;
                setQueue((prev) => {
                  const target = idx + dir;
                  if (target < 0 || target >= prev.length) return prev;
                  const copy = [...prev];
                  const [item] = copy.splice(idx, 1);
                  copy.splice(target, 0, item);
                  return copy;
                });
              }}
              onReorderQueue={handleReorderQueue}
              onRemoveQueueItem={(idx) => {
                if (persisted.librarySettings.lockQueue) return;
                setQueue((prev) => prev.filter((_, i) => i !== idx));
              }}
              onEditTags={(t) => setEditingTrack(t)}
              onSaveLrc={handleImportLrc}
              onSaveAndEmbedLrc={handleSaveAndEmbedLrc}
              onTogglePureMode={() => handleUpdateDsp({ pureMode: !persisted.dsp.pureMode })}
              onConnectUsbDac={() => void handleConnectUsbDac()}
              onOpenDacPanel={() => handleNavigateSection('dac')}
              onOpenEqualizerPanel={() => handleNavigateSection('equalizer')}
              onOpenFullLyrics={() => setFullLyricsOpen(true)}
              onAdjustLyricsOffset={handleAdjustLyricsOffset}
              onFetchOnlineLyrics={(t, force) => void handleFetchOnlineLyrics(t, force)}
              onRateTrack={handleRateTrack}
              onToggleLockQueue={() =>
                handleUpdateLibrarySettings({ lockQueue: !persisted.librarySettings.lockQueue })
              }
              onSetVolumeStep={handleSetVolumeStep}
              onCutRingtone={(t) => setRingtoneTrack(t)}
              onOpenAbxTest={() => setAbxOpen(true)}
              trackBookmarks={persisted.trackBookmarks}
              onAddBookmark={handleAddBookmark}
              onDeleteBookmark={handleDeleteBookmark}
              onSaveQueueAsPlaylist={handleSaveQueueAsPlaylist}
              onStartRadio={handleStartSimilarRadio}
              onStartMoodMix={handleStartMoodMix}
              activeMoodMixMode={activeMoodMixMode}
              onToggleVocalRemover={() =>
                handleUpdateDsp({ vocalRemoverEnabled: !persisted.dsp.vocalRemoverEnabled })
              }
              onOpenPocketGuard={() => {
                setPocketGuardOpen(true);
                engageNativePocketGuardLock();
              }}
              onUpdateAmbientSound={(patch) => handleUpdateLibrarySettings(patch)}
              onUpdateDsp={handleUpdateDsp}
              usbDacConnected={isUsbDacConnected}
              onBack={() => setActiveSection(lastNonPlayerSectionRef.current)}
            />
          )}

          {activeSection === 'equalizer' && (
            <EqualizerView
              dsp={persisted.dsp}
              presets={persisted.eqPresets}
              isDacBitPerfect={activeDac.bitPerfectEnabled}
              savedProfileDeviceName={
                persisted.savedOutputProfiles?.[getOutputProfileKey(activeDac)] ? activeDac.name : null
              }
              currentFolderPath={currentTrack?.folderPath ?? null}
              hasSavedFolderPreset={Boolean(
                currentTrack?.folderPath && persisted.savedFolderPresets?.[currentTrack.folderPath]
              )}
              onSaveFolderPreset={handleSaveFolderPreset}
              onClearFolderPreset={handleClearFolderPreset}
              onOpenAbxTest={() => setAbxOpen(true)}
              ambientSoundMode={persisted.librarySettings.ambientSoundMode ?? 'off'}
              ambientSoundVolumePct={persisted.librarySettings.ambientSoundVolumePct ?? 42}
              ambientSoundClarity={persisted.librarySettings.ambientSoundClarity ?? 'crisp'}
              onChangeAmbientSound={(patch) => handleUpdateLibrarySettings(patch)}
              accentColor={effectiveAccent}
              accentInkColor={accentInkColor}
              onChangeDsp={handleUpdateDsp}
              onSelectPreset={handleSelectEqPreset}
              onSaveCustomPreset={handleSaveCustomPreset}
              onBack={() => setActiveSection(lastSubReturnSectionRef.current)}
            />
          )}

          {activeSection === 'dac' && (
            <UsbDacView
              devices={persisted.dacProfiles}
              activeDac={activeDac}
              detectedUsbDacs={detectedUsbDacs}
              hasRedactedAudioOutputs={hasRedactedAudioOutputs}
              currentTrack={currentTrack}
              dsp={persisted.dsp}
              isPlaying={isPlaying}
              allowDisconnectedStudio={dacStudioBypassGuard}
              autoSwitchProfilePerOutput={persisted.librarySettings.autoSwitchProfilePerOutput}
              savedOutputProfiles={persisted.savedOutputProfiles}
              accentColor={effectiveAccent}
              accentInkColor={accentInkColor}
              onSelectDac={(id) => {
                setPersisted((prev) => switchActiveDacWithMemory(prev, id, prev.dacProfiles, false));
                appendLog('DAC', `Switched active DAC profile to ${id}.`);
              }}
              onUpdateDac={handleUpdateDac}
              onConnectUsbDac={handleConnectUsbDac}
              onUnlockAudioLabels={handleUnlockAudioLabels}
              onStepHardwareVolume={handleStepHardwareVolume}
              onSetVolumeStep={handleSetVolumeStep}
              onTogglePureMode={() => handleUpdateDsp({ pureMode: !persisted.dsp.pureMode })}
              onToggleAutoSwitchProfile={() =>
                handleUpdateLibrarySettings({
                  autoSwitchProfilePerOutput: !persisted.librarySettings.autoSwitchProfilePerOutput,
                })
              }
              onSaveProfileForDac={handleSaveProfileForDac}
              onDeleteSavedProfile={handleDeleteSavedProfile}
              onUpdateSavedProfileLimit={handleUpdateSavedProfileLimit}
              onOpenAbxTest={() => setAbxOpen(true)}
              onBack={() => {
                setDacStudioBypassGuard(false);
                setActiveSection(lastSubReturnSectionRef.current);
              }}
            />
          )}

          {activeSection === 'settings' && (
            <SettingsView
              settings={persisted.librarySettings}
              dsp={persisted.dsp}
              activeDac={activeDac}
              repeatMode={repeatMode}
              onSelectRepeatMode={(mode: RepeatMode) =>
                setPersisted((prev) => ({ ...prev, repeatMode: mode }))
              }
              allRawTracks={allRawTracks}
              activeTracks={activeTracks}
              localTrackCount={localImportedTracks.length}
              diagnosticLogs={persisted.diagnosticLogs}
              scanStatusNotice={scanStatusNotice}
              accentColor={effectiveAccent}
              accentInkColor={accentInkColor}
              activeSubPage={settingsSubPage}
              onChangeSubPage={setSettingsSubPage}
              onUpdateSettings={handleUpdateLibrarySettings}
              onUpdateDsp={handleUpdateDsp}
              onUpdateDac={handleUpdateDac}
              onUpdateTheme={handleUpdateTheme}
              onGrantAndAutoScan={() => void triggerFolderPermissionAndScan()}
              onPickAudioFiles={handlePickAudioFiles}
              onRevokePermission={() => void handleRevokePermission()}
              onClearLocalCache={() => void handleClearLocalCache()}
              onResetAllSettings={handleResetAllSettings}
              onExportBackup={handleExportBackup}
              onImportBackup={(file) => void handleImportBackup(file)}
              onExportDiagnostics={handleExportDiagnostics}
              diagnosticsStatusMessage={diagnosticsStatusMessage}
              onOpenEqualizer={() => handleNavigateSection('equalizer')}
              onOpenDac={() => handleNavigateSection('dac', { allowDisconnectedDac: true })}
              onPlayTrack={handlePlayTrack}
              installedVersion={installedVersion}
              remoteConfig={remoteConfig}
              checkingUpdate={checkingUpdate}
              updateCheckError={updateCheckError}
              lastUpdateCheckAt={lastUpdateCheckAt}
              apkDownloadProgress={apkDownloadProgress}
              onCheckUpdates={() => void refreshRemoteConfig()}
              onInstallUpdate={handleInstallAppUpdate}
              backupStatusMessage={backupStatusMessage}
              hiddenTrackCount={(persisted.hiddenTrackIds ?? []).length}
              onUnhideAllTracks={handleUnhideAllTracks}
              usbDacConnected={isUsbDacConnected}
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              onOpenAbxTest={() => setAbxOpen(true)}
              onOpenEarBalanceTest={() => setEarBalanceOpen(true)}
              onOpenDrScanner={(tracksToScan, scopeTitle) =>
                setDrScannerTarget({ tracks: tracksToScan, scopeTitle })
              }
            />
          )}
        </main>

        {activeSection !== 'playing' && (
          <MiniPlayer
            track={currentTrack}
            appStyle={theme.appStyle}
            isPlaying={isPlaying}
            currentTimeSec={currentTimeSec}
            dac={activeDac}
            dsp={persisted.dsp}
            accentColor={effectiveAccent}
            accentInkColor={accentInkColor}
            usbDacConnected={isUsbDacConnected}
            minimalUi={Boolean(theme.minimalUi)}
            dockCollapsed={isGlassTheme && dockCollapsed}
            liveLyricLine={activeLiveLyricLine}
            showLiveLyric={persisted.librarySettings.liveLyricMiniBarEnabled ?? true}
            onOpenNowPlaying={() => setActiveSection('playing')}
            onTogglePlay={handleTogglePlay}
            onNext={handleNext}
            onOpenDac={() => handleNavigateSection('dac')}
          />
        )}

        <FullLyricsModal
          open={fullLyricsOpen}
          track={currentTrack}
          currentTimeSec={currentTimeSec}
          isPlaying={isPlaying}
          lyricsAnimationStyle={persisted.librarySettings.lyricsAnimationStyle}
          isFetchingOnline={isFetchingOnlineLyrics}
          onlineLookupError={onlineLookupError}
          vocalRemoverEnabled={Boolean(persisted.dsp.vocalRemoverEnabled)}
          onToggleVocalRemover={() =>
            handleUpdateDsp({ vocalRemoverEnabled: !persisted.dsp.vocalRemoverEnabled })
          }
          onClose={() => setFullLyricsOpen(false)}
          onSeek={handleSeek}
          onTogglePlay={handleTogglePlay}
          onAdjustOffsetMs={handleAdjustLyricsOffset}
          onImportLrc={handleImportLrc}
          onFetchOnlineLyrics={(t, force) => void handleFetchOnlineLyrics(t, force)}
          onOpenSyncLyrics={() => {
            setFullLyricsOpen(false);
            setGlobalSyncEditorOpen(true);
          }}
          onOpenShareCard={() => {
            setFullLyricsOpen(false);
            setGlobalShareCardOpen(true);
          }}
        />

        <GlassVolumeOverlay
          visible={volumeOverlayVisible}
          dac={activeDac}
          accentColor={effectiveAccent}
          uacActive={isUsbDacConnected}
        />

        {/* Confirm Loud Volume Guard Modal */}
        {pendingLoudStep !== null && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="loud-volume-title"
            className="vesper-glass-backdrop fixed inset-0 z-50 flex items-center justify-center px-4"
          >
            <div className="vesper-glass vesper-glass-modal w-full max-w-sm rounded-3xl p-6 space-y-4 text-slate-900 dark:text-zinc-100">
              <div className="flex items-center gap-3">
                <div
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
                  style={{ backgroundColor: `${effectiveAccent}24`, color: effectiveAccent }}
                >
                  <Volume2 className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="loud-volume-title"
                    className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-50"
                  >
                    High Volume Warning
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    Raise DAC output above {persisted.librarySettings.loudVolumeThresholdPct}% to{' '}
                    {pendingLoudStep}%?
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingLoudStep(null)}
                  className="min-h-[40px] rounded-full px-4 text-xs font-semibold bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-200"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = pendingLoudStep;
                    loudConfirmedThisSessionRef.current = true;
                    setPendingLoudStep(null);
                    applyValidatedVolumeStep(target);
                  }}
                  style={{ backgroundColor: effectiveAccent, color: accentInkColor }}
                  className="min-h-[40px] rounded-full px-5 text-xs font-semibold hover:opacity-90"
                >
                  Allow Louder Output
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Launch-Only Centered App Update Modal (shown once per new latestVersionCode after splash) */}
        {!splashVisible &&
          hasUpdateAvailable &&
          !updateModalDismissedThisLaunch &&
          (remoteConfig.mandatoryUpdate || handledUpdateVersionCode < remoteConfig.latestVersionCode) && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="launch-update-title"
              className="vesper-glass-backdrop fixed inset-0 z-50 flex items-center justify-center px-4"
            >
              <div className="vesper-glass vesper-glass-modal w-full max-w-md rounded-3xl p-6 space-y-4 shadow-2xl text-slate-900 dark:text-zinc-100">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl"
                      style={{ backgroundColor: `${effectiveAccent}24`, color: effectiveAccent }}
                    >
                      <Download className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <h2
                        id="launch-update-title"
                        className="font-display text-lg font-bold text-slate-900 dark:text-zinc-50"
                      >
                        Verspor Hi-Fi v{remoteConfig.latestVersionName}
                      </h2>
                      <p className="font-mono text-xs text-slate-500 dark:text-zinc-400">
                        New release available · Build {remoteConfig.latestVersionCode}
                      </p>
                    </div>
                  </div>
                  {!remoteConfig.mandatoryUpdate && (
                    <button
                      type="button"
                      onClick={() => {
                        markUpdateVersionHandled(remoteConfig.latestVersionCode);
                        setUpdateModalDismissedThisLaunch(true);
                      }}
                      aria-label="Close update popup"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {remoteConfig.releaseNotes.trim() && (
                  <div className="rounded-2xl border border-slate-200/70 dark:border-white/[0.08] bg-slate-50/75 dark:bg-black/30 p-3.5 text-xs leading-relaxed text-slate-700 dark:text-zinc-300 max-h-40 overflow-y-auto whitespace-pre-line">
                    {remoteConfig.releaseNotes}
                  </div>
                )}

                {(apkDownloadProgress.active || apkDownloadProgress.phase !== 'idle') && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-600 dark:text-zinc-300">
                      <span className="truncate">{apkDownloadProgress.message || 'Downloading APK...'}</span>
                      <span className="font-mono tabular-nums shrink-0">{apkDownloadProgress.percent}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.1]">
                      <div
                        className="h-full rounded-full transition-all duration-200"
                        style={{ width: `${apkDownloadProgress.percent}%`, backgroundColor: effectiveAccent }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  {!remoteConfig.mandatoryUpdate && (
                    <button
                      type="button"
                      onClick={() => {
                        markUpdateVersionHandled(remoteConfig.latestVersionCode);
                        setUpdateModalDismissedThisLaunch(true);
                      }}
                      className="min-h-[42px] rounded-full px-4 text-xs font-semibold bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-200"
                    >
                      Later
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={apkDownloadProgress.active}
                    onClick={handleInstallAppUpdate}
                    style={{ backgroundColor: effectiveAccent, color: accentInkColor }}
                    className="min-h-[42px] rounded-full px-5 text-xs font-semibold hover:opacity-90 disabled:opacity-60"
                  >
                    {apkDownloadProgress.active ? 'Downloading...' : 'Update Now'}
                  </button>
                </div>
              </div>
            </div>
          )}

        <TagEditorModal
          key={editingTrack?.id ?? 'closed'}
          track={editingTrack}
          accentColor={effectiveAccent}
          accentInkColor={accentInkColor}
          onClose={() => setEditingTrack(null)}
          onSave={handleSaveTags}
        />

        <BatchTagFixModal
          open={batchTagFixOpen}
          tracks={activeTracks}
          accentColor={effectiveAccent}
          accentInkColor={accentInkColor}
          onClose={() => setBatchTagFixOpen(false)}
          onApplyFixes={handleApplyBatchTagFixes}
        />

        <LyricsSyncEditorModal
          open={globalSyncEditorOpen}
          track={currentTrack}
          isPlaying={isPlaying}
          accentColor={effectiveAccent}
          onClose={() => setGlobalSyncEditorOpen(false)}
          onTogglePlay={handleTogglePlay}
          onSeek={handleSeek}
          onSaveLrc={handleImportLrc}
          onSaveAndEmbedLrc={handleSaveAndEmbedLrc}
        />

        <ShareCardModal
          open={globalShareCardOpen}
          track={currentTrack}
          currentTimeSec={currentTimeSec}
          accentColor={effectiveAccent}
          onClose={() => setGlobalShareCardOpen(false)}
        />

        {abxOpen && (
          <AbxTestModal
            track={currentTrack}
            accentColor={effectiveAccent}
            accentInkColor={accentInkColor}
            onPauseMainPlayer={() => {
              if (isPlaying) handleTogglePlay();
            }}
            onClose={() => setAbxOpen(false)}
          />
        )}

        {earBalanceOpen && (
          <EarBalanceTestModal
            dsp={persisted.dsp}
            accentColor={effectiveAccent}
            accentInkColor={accentInkColor}
            onPauseMainPlayer={() => {
              if (isPlaying) handleTogglePlay();
            }}
            onApplyDsp={handleUpdateDsp}
            onClose={() => setEarBalanceOpen(false)}
          />
        )}

        {ringtoneTrack && (
          <RingtoneCutterModal
            track={ringtoneTrack}
            accentColor={effectiveAccent}
            accentInkColor={accentInkColor}
            onPauseMainPlayer={() => {
              if (isPlaying) handleTogglePlay();
            }}
            onClose={() => setRingtoneTrack(null)}
          />
        )}

        {drScannerTarget && (
          <DrScannerModal
            scopeTitle={drScannerTarget.scopeTitle}
            tracks={drScannerTarget.tracks}
            accentColor={effectiveAccent}
            accentInkColor={accentInkColor}
            onApplyResults={handleApplyDrResults}
            onClose={() => setDrScannerTarget(null)}
          />
        )}

        {batchEnrichOpen && (
          <BatchEnrichModal
            tracks={activeTracks}
            accentColor={effectiveAccent}
            accentInkColor={accentInkColor}
            onApplyEnrichment={handleApplyBatchEnrich}
            onClose={() => setBatchEnrichOpen(false)}
          />
        )}

        <PocketGuardOverlay
          open={pocketGuardOpen}
          track={currentTrack}
          isPlaying={isPlaying}
          currentTimeSec={currentTimeSec}
          activeLyricLine={activeLiveLyricLine ?? undefined}
          lockScreenConfig={persisted.librarySettings.lockScreenConfig}
          onTogglePlay={handleTogglePlay}
          onPrev={handlePrev}
          onNext={handleNext}
          onUnlock={() => {
            setPocketGuardOpen(false);
            releaseNativePocketGuardLock();
          }}
        />
      </div>
    </div>
  );
}
