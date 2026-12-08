import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Disc3, Pause, Play, Usb, X } from 'lucide-react';
import { AlbumCover } from './components/AlbumCover';
import { EqualizerView } from './components/EqualizerView';
import { FullLyricsModal } from './components/FullLyricsModal';
import { GlassVolumeOverlay } from './components/GlassVolumeOverlay';
import { HomeView } from './components/HomeView';
import { LibraryView } from './components/LibraryView';
import { MiniPlayer } from './components/MiniPlayer';
import { NowPlayingView } from './components/NowPlayingView';
import { SearchView } from './components/SearchView';
import { SettingsView } from './components/SettingsView';
import { TagEditorModal } from './components/TagEditorModal';
import { TopBar } from './components/TopBar';
import { UsbDacView } from './components/UsbDacView';
import {
  collectEntriesFromDirectoryHandle,
  ensureDirectoryPermission,
  loadSavedDirectoryHandle,
  pickDirectoryHandle,
  supportsDirectoryPicker,
} from './core/folderHandles';
import {
  buildNestedFolderTree,
  clampVolumeStep,
  filterActiveLibrary,
  formatDuration,
  getContrastTextColor,
  resolveNextPlaybackAction,
  stepDacVolume100,
  volumeStepToDb,
} from './core/libraryEngine';
import { scanLocalEntries, scanLocalFileList } from './core/localScanner';
import { fetchOnlineLyrics, readLyricsCache } from './core/lyricsOnline';
import { loadPersistedState, savePersistedState, type PersistedState } from './core/persistence';
import { SEED_TRACKS } from './core/seedLibrary';
import type {
  AppSection,
  CueChapter,
  DacDeviceProfile,
  DiagnosticLogEntry,
  DspSettings,
  EqPreset,
  LibrarySettings,
  LibraryTab,
  RepeatMode,
  ThemeSettings,
  Track,
} from './core/types';
import {
  buildProfileFromDetectedDac,
  requestUsbDacPermission,
  scanConnectedUsbDacs,
  subscribeUsbDacChanges,
  type DetectedUsbDac,
} from './core/usbDetector';
import { vesperAudio } from './playback/audioEngine';

export default function App() {
  const initialPersisted = useMemo(() => loadPersistedState(), []);

  const [activeSection, setActiveSection] = useState<AppSection>('home');
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('songs');
  const [libraryFolderPath, setLibraryFolderPath] = useState<string>('/');
  const [localImportedTracks, setLocalImportedTracks] = useState<Track[]>([]);
  const [cueOverrides, setCueOverrides] = useState<Record<string, CueChapter[]>>({});
  const [persisted, setPersisted] = useState<PersistedState>(initialPersisted);

  const [queue, setQueue] = useState<Track[]>(() =>
    filterActiveLibrary(
      SEED_TRACKS,
      initialPersisted.librarySettings.excludedFolders,
      initialPersisted.librarySettings.includedFolders
    )
  );
  const [activeTrackId, setActiveTrackId] = useState<string | null>(
    () =>
      filterActiveLibrary(
        SEED_TRACKS,
        initialPersisted.librarySettings.excludedFolders,
        initialPersisted.librarySettings.includedFolders
      )[0]?.id ?? null
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [shuffle, setShuffle] = useState(false);
  const [abRepeat, setAbRepeat] = useState<{ aSec: number | null; bSec: number | null }>({
    aSec: null,
    bSec: null,
  });

  const [isScanning, setIsScanning] = useState(false);
  const [isFetchingOnlineLyrics, setIsFetchingOnlineLyrics] = useState(false);
  const [onlineLookupError, setOnlineLookupError] = useState<string | null>(null);
  const [detectedUsbDacs, setDetectedUsbDacs] = useState<DetectedUsbDac[]>([]);
  const [usbExclusiveBanner, setUsbExclusiveBanner] = useState<string | null>(null);
  const [fullLyricsOpen, setFullLyricsOpen] = useState(false);
  const [editingTrack, setEditingTrack] = useState<Track | null>(null);
  const [volumeOverlayVisible, setVolumeOverlayVisible] = useState(false);
  const volumeTimerRef = useRef<number | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const attemptedLyricsIdsRef = useRef<Set<string>>(new Set());
  const lastConnectedUsbIdRef = useRef<string | null>(null);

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

  // Merge seed + locally scanned files + persisted overrides + cached online lyrics + CUE chapters
  const allRawTracks = useMemo(() => {
    return [...SEED_TRACKS, ...localImportedTracks].map((t) => {
      const ov = persisted.trackOverrides[t.id];
      const cues = cueOverrides[t.album];
      const merged: Track = {
        ...t,
        ...(ov ?? {}),
        ...(cues ? { cueChapters: cues } : {}),
      };
      if (!merged.lrcLyrics && !merged.plainLyrics) {
        const cached = readLyricsCache(merged.artist, merged.title);
        if (cached) {
          merged.lrcLyrics = cached.syncedLyrics;
          merged.plainLyrics = cached.plainLyrics;
          merged.lyricsSource = 'online';
        }
      }
      return merged;
    });
  }, [localImportedTracks, persisted.trackOverrides, cueOverrides]);

  const activeTracks = useMemo(
    () =>
      filterActiveLibrary(
        allRawTracks,
        persisted.librarySettings.excludedFolders,
        persisted.librarySettings.includedFolders
      ),
    [allRawTracks, persisted.librarySettings.excludedFolders, persisted.librarySettings.includedFolders]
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
  const effectiveAccent =
    theme.dynamicFromArt && currentTrack ? currentTrack.dominantColor : theme.accentColor;
  const accentInkColor = getContrastTextColor(effectiveAccent);

  // Sync Tailwind dark class and theme CSS variables on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme.mode !== 'light');
    root.style.setProperty('--vesper-accent', effectiveAccent);
    root.style.setProperty(
      '--vesper-glass-blur',
      `${Math.round(6 + (theme.glassIntensityPct / 100) * 12)}px`
    );
  }, [theme.mode, theme.glassIntensityPct, effectiveAccent]);

  // Persist changes to localStorage
  useEffect(() => {
    savePersistedState(persisted);
  }, [persisted]);

  // Keep Web Audio DSP & DAC gain synced whenever settings change
  useEffect(() => {
    vesperAudio.applyDspAndVolume(currentTrack, persisted.dsp, activeDac);
  }, [currentTrack, persisted.dsp, activeDac]);

  const activateDetectedUsbDac = useCallback(
    (detected: DetectedUsbDac, showBanner = true) => {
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

        return {
          ...prev,
          dacProfiles: nextProfiles,
          activeDacId: nextProfile.id,
          dsp: {
            ...prev.dsp,
            pureMode: true,
          },
        };
      });
      if (detected.sinkDeviceId) {
        void vesperAudio.setOutputSinkId(detected.sinkDeviceId);
      }
      if (showBanner) {
        setUsbExclusiveBanner(`USB Exclusive Bit-Perfect Enabled · ${detected.modelName}`);
      }
      appendLog(
        'DAC',
        `USB DAC connected (${detected.modelName}); USB Exclusive & Pure Bit-Perfect auto-enabled.`
      );
    },
    [appendLog]
  );

  // Automatic USB DAC plug-and-play detection (MediaDevices devicechange + WebUSB)
  useEffect(() => {
    let active = true;
    const syncUsbDacs = async () => {
      const found = await scanConnectedUsbDacs();
      if (!active) return;
      setDetectedUsbDacs(found);
      if (found.length > 0) {
        const primary = found[0];
        if (lastConnectedUsbIdRef.current !== primary.id) {
          lastConnectedUsbIdRef.current = primary.id;
          activateDetectedUsbDac(primary, true);
        }
      } else if (lastConnectedUsbIdRef.current !== null) {
        lastConnectedUsbIdRef.current = null;
        setUsbExclusiveBanner(null);
        setPersisted((prev) => ({
          ...prev,
          dacProfiles: prev.dacProfiles.map((d) =>
            d.isDetectedLive ? { ...d, isDetectedLive: false } : d
          ),
        }));
        appendLog('DAC', 'External USB DAC disconnected; reverted to saved output profile.');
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
  }, [activateDetectedUsbDac, appendLog]);

  const handleConnectUsbDac = useCallback(async (): Promise<DetectedUsbDac | null> => {
    const picked = await requestUsbDacPermission();
    if (picked) {
      lastConnectedUsbIdRef.current = picked.id;
      setDetectedUsbDacs((prev) => [picked, ...prev.filter((d) => d.id !== picked.id)]);
      activateDetectedUsbDac(picked, true);
      return picked;
    }
    const scanned = await scanConnectedUsbDacs();
    if (scanned.length > 0) {
      lastConnectedUsbIdRef.current = scanned[0].id;
      setDetectedUsbDacs(scanned);
      activateDetectedUsbDac(scanned[0], true);
      return scanned[0];
    }
    return null;
  }, [activateDetectedUsbDac]);

  // Auto-scan saved File System directory handle on startup if permission already granted
  useEffect(() => {
    if (!persisted.librarySettings.storagePermissionGranted || !persisted.librarySettings.autoScanOnLaunch) {
      return;
    }
    let cancelled = false;
    const runStartupScan = async () => {
      const handle = await loadSavedDirectoryHandle();
      if (!handle || cancelled) return;
      const granted = await ensureDirectoryPermission(handle, false);
      if (!granted || cancelled) return;
      setIsScanning(true);
      try {
        const entries = await collectEntriesFromDirectoryHandle(handle);
        const scanned = await scanLocalEntries(entries);
        if (!cancelled && scanned.length > 0) {
          setLocalImportedTracks(scanned);
          appendLog('SCAN', `Auto-scanned ${scanned.length} local tracks from "${handle.name}" on launch.`);
        }
      } finally {
        if (!cancelled) setIsScanning(false);
      }
    };
    void runStartupScan();
    return () => {
      cancelled = true;
    };
  }, [
    persisted.librarySettings.storagePermissionGranted,
    persisted.librarySettings.autoScanOnLaunch,
    appendLog,
  ]);

  const handleFetchOnlineLyrics = useCallback(
    async (track: Track, forceRefresh = false) => {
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
    [appendLog]
  );

  // Automatic 3-source fallback: if track has no embedded/sidecar lyrics, auto-fetch online once per track
  useEffect(() => {
    if (!currentTrack || !persisted.librarySettings.autoFetchOnlineLyrics) return;
    if (currentTrack.lrcLyrics.trim() || currentTrack.plainLyrics?.trim()) {
      setOnlineLookupError(null);
      return;
    }
    if (attemptedLyricsIdsRef.current.has(currentTrack.id)) return;
    attemptedLyricsIdsRef.current.add(currentTrack.id);
    void handleFetchOnlineLyrics(currentTrack, false);
  }, [currentTrack, persisted.librarySettings.autoFetchOnlineLyrics, handleFetchOnlineLyrics]);

  const showVolumeOverlay = useCallback(() => {
    setVolumeOverlayVisible(true);
    if (volumeTimerRef.current !== null) {
      window.clearTimeout(volumeTimerRef.current);
    }
    volumeTimerRef.current = window.setTimeout(() => {
      setVolumeOverlayVisible(false);
    }, 1800);
  }, []);

  const handlePlayTrack = useCallback(
    (track: Track, contextQueue?: Track[]) => {
      if (contextQueue && contextQueue.length > 0) {
        setQueue(contextQueue);
      } else if (!queue.some((q) => q.id === track.id)) {
        setQueue((prev) => [track, ...prev]);
      }

      setActiveTrackId(track.id);
      setCurrentTimeSec(0);
      setAbRepeat({ aSec: null, bSec: null });
      setIsPlaying(true);

      setPersisted((prev) => ({
        ...prev,
        recentlyPlayedIds: [track.id, ...prev.recentlyPlayedIds.filter((id) => id !== track.id)].slice(
          0,
          25
        ),
        diagnosticLogs: [
          ...prev.diagnosticLogs.slice(-79),
          {
            timestamp: new Date().toISOString(),
            category: 'PLAYBACK',
            message: `Started ${track.title} (${track.codec} ${track.bitDepth}bit/${track.sampleRateHz}Hz)`,
          },
        ],
        trackOverrides: {
          ...prev.trackOverrides,
          [track.id]: {
            ...prev.trackOverrides[track.id],
            playCount: (prev.trackOverrides[track.id]?.playCount ?? track.playCount) + 1,
          },
        },
      }));

      vesperAudio.startTrack(track, persisted.dsp, activeDac, 0);
    },
    [queue, persisted.dsp, activeDac]
  );

  const handlePlayFolder = useCallback(
    (folderTracks: Track[], autoNextFolder: boolean) => {
      if (folderTracks.length === 0) return;
      if (autoNextFolder) {
        setPersisted((prev) => ({ ...prev, repeatMode: 'folder' }));
      }
      handlePlayTrack(folderTracks[0], folderTracks);
    },
    [handlePlayTrack]
  );

  const handleTogglePlay = useCallback(() => {
    if (!currentTrack) return;
    const next = !isPlaying;
    setIsPlaying(next);
    vesperAudio.setPlayingState(next, currentTrack, persisted.dsp, activeDac);
  }, [currentTrack, isPlaying, persisted.dsp, activeDac]);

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
      vesperAudio.startTrack(currentTrack, persisted.dsp, activeDac, 0);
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
    handlePlayTrack,
    appendLog,
  ]);

  const handlePrev = useCallback(() => {
    if (queue.length === 0 || !currentTrack) return;
    if (currentTimeSec > 4) {
      setCurrentTimeSec(0);
      vesperAudio.seekLocalMedia(0);
      return;
    }
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    const prevIdx = idx > 0 ? idx - 1 : queue.length - 1;
    handlePlayTrack(queue[prevIdx]);
  }, [queue, currentTrack, currentTimeSec, handlePlayTrack]);

  // High-precision ~50ms playback clock anchored directly to <audio>.currentTime so synced lyrics never lag
  useEffect(() => {
    if (!isPlaying || !currentTrack) return;
    const speed = persisted.dsp.playbackSpeed;
    let lastTickMs = performance.now();

    const timer = window.setInterval(() => {
      const now = performance.now();
      const elapsedSec = Math.min(0.25, Math.max(0, (now - lastTickMs) / 1000)) * speed;
      lastTickMs = now;

      const mediaTime = vesperAudio.getCurrentMediaTimeSec();
      const effectiveDuration = vesperAudio.getMediaDurationSec() ?? currentTrack.durationSec;

      setCurrentTimeSec((prev) => {
        const next = mediaTime !== null ? mediaTime : prev + elapsedSec;
        if (abRepeat.aSec !== null && abRepeat.bSec !== null && next >= abRepeat.bSec) {
          vesperAudio.seekLocalMedia(abRepeat.aSec);
          return abRepeat.aSec;
        }
        if (next >= effectiveDuration) {
          if (persisted.librarySettings.sleepAfterCurrentTrack) {
            setIsPlaying(false);
            vesperAudio.setPlayingState(false, currentTrack, persisted.dsp, activeDac);
            return 0;
          }
          window.setTimeout(() => handleNext(), 0);
          return 0;
        }
        return next;
      });
    }, 50);

    return () => window.clearInterval(timer);
  }, [
    isPlaying,
    currentTrack,
    persisted.dsp,
    activeDac,
    persisted.librarySettings.sleepAfterCurrentTrack,
    abRepeat,
    handleNext,
  ]);

  // Sleep timer countdown enforcement
  useEffect(() => {
    const mins = persisted.librarySettings.sleepTimerMinutes;
    if (mins === null || mins <= 0 || !isPlaying) return;
    const timer = window.setTimeout(() => {
      setIsPlaying(false);
      vesperAudio.setPlayingState(false, currentTrack, persisted.dsp, activeDac);
      setPersisted((prev) => ({
        ...prev,
        librarySettings: { ...prev.librarySettings, sleepTimerMinutes: null },
      }));
      appendLog('PLAYBACK', `Sleep timer paused playback after ${mins} minutes.`);
    }, mins * 60 * 1000);
    return () => window.clearTimeout(timer);
  }, [
    persisted.librarySettings.sleepTimerMinutes,
    isPlaying,
    currentTrack,
    persisted.dsp,
    activeDac,
    appendLog,
  ]);

  const handleStepHardwareVolume = useCallback(
    (deltaSteps: number) => {
      setPersisted((prev) => ({
        ...prev,
        dacProfiles: prev.dacProfiles.map((d) => {
          if (d.id !== prev.activeDacId) return d;
          const stepped = stepDacVolume100(d, deltaSteps);
          return { ...d, volumeStep: stepped.volumeStep, currentDb: stepped.currentDb };
        }),
      }));
      showVolumeOverlay();
    },
    [showVolumeOverlay]
  );

  const handleSetVolumeStep = useCallback(
    (step: number) => {
      const clamped = clampVolumeStep(step);
      setPersisted((prev) => ({
        ...prev,
        dacProfiles: prev.dacProfiles.map((d) =>
          d.id === prev.activeDacId
            ? { ...d, volumeStep: clamped, currentDb: volumeStepToDb(clamped, d) }
            : d
        ),
      }));
      showVolumeOverlay();
    },
    [showVolumeOverlay]
  );

  // Keyboard shortcuts: Space (Play/Pause), + / - (100-Step DAC Volume)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleStepHardwareVolume(2);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        handleStepHardwareVolume(-2);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay, handleStepHardwareVolume]);

  const handleLocalFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsScanning(true);
    try {
      const scanned = await scanLocalFileList(files);
      if (scanned.length > 0) {
        setLocalImportedTracks(scanned);
        setQueue(scanned);
        setActiveTrackId(scanned[0].id);
        setPersisted((prev) => ({
          ...prev,
          librarySettings: {
            ...prev.librarySettings,
            storagePermissionGranted: true,
            savedFolderLabel: scanned[0].folderPath.split('/').slice(0, 3).join('/'),
          },
        }));
        appendLog('SCAN', `Auto-scanned ${scanned.length} local tracks (with embedded tags/art/lyrics & .lrc sidecars).`);
        setActiveSection('library');
      } else {
        appendLog('SCAN', 'Selected folder contained zero supported lossless/audio files.');
      }
    } finally {
      setIsScanning(false);
    }
  };

  const triggerFolderPermissionAndScan = async () => {
    if (supportsDirectoryPicker()) {
      const handle = await pickDirectoryHandle();
      if (handle) {
        setIsScanning(true);
        try {
          const entries = await collectEntriesFromDirectoryHandle(handle);
          const scanned = await scanLocalEntries(entries);
          setPersisted((prev) => ({
            ...prev,
            librarySettings: {
              ...prev.librarySettings,
              storagePermissionGranted: true,
              savedFolderLabel: handle.name,
            },
          }));
          if (scanned.length > 0) {
            setLocalImportedTracks(scanned);
            setQueue(scanned);
            setActiveTrackId(scanned[0].id);
            appendLog('SCAN', `Granted permission & auto-scanned ${scanned.length} tracks in "${handle.name}".`);
            setActiveSection('library');
          } else {
            appendLog('SCAN', `Folder "${handle.name}" granted; no supported audio files found.`);
          }
          return;
        } finally {
          setIsScanning(false);
        }
      }
    }
    // Fallback for browsers without showDirectoryPicker
    setPersisted((prev) => ({
      ...prev,
      librarySettings: { ...prev.librarySettings, storagePermissionGranted: true },
    }));
    folderInputRef.current?.click();
  };

  const handleRescanSavedFolder = async () => {
    const handle = await loadSavedDirectoryHandle();
    if (handle) {
      const ok = await ensureDirectoryPermission(handle, true);
      if (ok) {
        setIsScanning(true);
        try {
          const entries = await collectEntriesFromDirectoryHandle(handle);
          const scanned = await scanLocalEntries(entries);
          if (scanned.length > 0) {
            setLocalImportedTracks(scanned);
          }
          appendLog('SCAN', `Rescanned "${handle.name}": ${scanned.length} local tracks indexed.`);
          return;
        } finally {
          setIsScanning(false);
        }
      }
    }
    appendLog('SCAN', `Verified active MediaStore index (${activeTracks.length} active tracks).`);
  };

  const handleUpdateDsp = (patch: Partial<DspSettings>) => {
    setPersisted((prev) => ({
      ...prev,
      dsp: { ...prev.dsp, ...patch },
    }));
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

  const handleSaveTags = (
    trackId: string,
    patch: { title: string; artist: string; album: string; genre: string; year: number }
  ) => {
    setPersisted((prev) => ({
      ...prev,
      trackOverrides: {
        ...prev.trackOverrides,
        [trackId]: {
          ...prev.trackOverrides[trackId],
          ...patch,
        },
      },
    }));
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
    setPersisted((prev) => ({
      ...prev,
      trackOverrides: {
        ...prev.trackOverrides,
        [trackId]: {
          ...prev.trackOverrides[trackId],
          lrcLyrics: lrcText,
          lyricsSource: 'manual',
        },
      },
    }));
    appendLog('LYRICS', `Imported external .lrc lyrics for track ${trackId}.`);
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

  const handleSetAbPoint = (point: 'A' | 'B' | 'clear') => {
    if (point === 'clear') {
      setAbRepeat({ aSec: null, bSec: null });
      return;
    }
    if (point === 'A') {
      setAbRepeat({ aSec: Math.floor(currentTimeSec), bSec: null });
    } else {
      const start = abRepeat.aSec ?? 0;
      const end = Math.max(start + 2, Math.floor(currentTimeSec));
      setAbRepeat({ aSec: start, bSec: end });
    }
  };

  const handleExportBackup = () => {
    const blob = new Blob([JSON.stringify(persisted, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'vesper-hifi-backup.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<PersistedState>;
      if (parsed.dsp && parsed.librarySettings) {
        setPersisted((prev) => ({
          ...prev,
          ...parsed,
        }));
      }
    } catch {
      // Ignore malformed JSON backup
    }
  };

  const handleExportDiagnostics = () => {
    const header = [
      `Vesper Hi-Fi Diagnostic Log — ${new Date().toISOString()}`,
      `Active DAC: ${activeDac.name} (${activeDac.chipset}) · Step ${activeDac.volumeStep}/100 (${activeDac.currentDb} dB)`,
      `DSP: ${persisted.dsp.pureMode ? 'Pure Bit-Perfect' : 'DSP Active'} · Speed=${persisted.dsp.playbackSpeed}x`,
      `Theme: ${theme.mode} · Accent=${effectiveAccent}`,
      '--- EVENTS ---',
    ];
    const lines = persisted.diagnosticLogs.map(
      (l) => `${l.timestamp} [${l.category}] ${l.message}`
    );
    const blob = new Blob([[...header, ...lines].join('\n') + '\n'], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'vesper-hifi-diagnostics.log';
    a.click();
    URL.revokeObjectURL(url);
  };

  const rootSurfaceClass =
    theme.mode === 'light'
      ? 'bg-[#f4f5f8] text-slate-900'
      : theme.mode === 'amoled'
      ? 'bg-black text-zinc-100'
      : 'bg-[#090A0F] text-zinc-100';

  return (
    <div className={`relative min-h-screen overflow-x-hidden transition-colors duration-200 ${rootSurfaceClass}`}>
      {/* Luminous Seamless Ambient Backdrop for Frosted Glass Refraction */}
      {theme.mode !== 'amoled' && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
          style={{
            background:
              theme.mode === 'light'
                ? `radial-gradient(circle 520px at 18% 16%, ${currentTrack?.dominantColor ?? effectiveAccent}30, transparent 72%), radial-gradient(circle 460px at 84% 78%, ${effectiveAccent}24, transparent 72%)`
                : `radial-gradient(circle 620px at 16% 16%, ${currentTrack?.dominantColor ?? effectiveAccent}44, transparent 70%), radial-gradient(circle 560px at 84% 80%, ${effectiveAccent}30, transparent 70%), radial-gradient(circle 420px at 50% 45%, ${currentTrack?.dominantColor ?? effectiveAccent}1a, transparent 75%)`,
          }}
        />
      )}

      {/* Hidden zero-upload local folder input */}
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        accept="audio/*,.flac,.wav,.dsf,.dff,.opus,.alac,.lrc,.cue"
        className="sr-only"
        onChange={(e) => void handleLocalFilesSelected(e.target.files)}
      />

      <div className="relative z-10 flex min-h-screen min-w-0 flex-col">
        <TopBar
          activeSection={activeSection}
          accentColor={effectiveAccent}
          accentInkColor={accentInkColor}
          onNavigate={setActiveSection}
        />

        <main className="mx-auto w-full min-w-0 max-w-7xl flex-1 px-4 md:px-8 pt-6 pb-28 md:pb-32">
          {/* Auto USB Exclusive Detection Banner */}
          {usbExclusiveBanner && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-white/[0.12] bg-white/90 dark:bg-white/[0.06] px-4 py-2.5 text-xs backdrop-blur-md">
              <div className="flex min-w-0 items-center gap-2.5">
                <Usb className="h-4 w-4 shrink-0" style={{ color: effectiveAccent }} aria-hidden="true" />
                <span className="truncate font-mono font-medium text-slate-900 dark:text-zinc-100">
                  {usbExclusiveBanner}
                </span>
              </div>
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

          {/* Mobile non-sticky current track strip */}
          {currentTrack && activeSection !== 'playing' && activeSection !== 'home' && (
            <div className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-white/[0.04] p-3 backdrop-blur-md md:hidden">
              <button
                type="button"
                onClick={() => setActiveSection('playing')}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <AlbumCover
                  artUrl={currentTrack.artUrl}
                  title={currentTrack.album}
                  dominantColor={currentTrack.dominantColor}
                  size="sm"
                  className="h-10 w-10 shrink-0 rounded-lg"
                />
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">
                    {currentTrack.title}
                  </div>
                  <div className="truncate font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                    {currentTrack.codec} · {formatDuration(currentTimeSec)} / {formatDuration(currentTrack.durationSec)}
                  </div>
                </div>
              </button>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  style={{ backgroundColor: effectiveAccent, color: accentInkColor }}
                  className="flex h-10 w-10 items-center justify-center rounded-xl"
                >
                  {isPlaying ? (
                    <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="h-4 w-4 fill-current ml-0.5" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSection('playing')}
                  aria-label="Open Now Playing screen"
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-zinc-200"
                >
                  <Disc3 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {activeSection === 'home' && (
            <HomeView
              tracks={activeTracks}
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              isScanning={isScanning}
              storagePermissionGranted={persisted.librarySettings.storagePermissionGranted}
              savedFolderLabel={persisted.librarySettings.savedFolderLabel}
              currentTimeSec={currentTimeSec}
              accentColor={effectiveAccent}
              accentInkColor={accentInkColor}
              glassOpacityPct={theme.glassIntensityPct}
              onOpenSearch={() => setActiveSection('search')}
              onGrantAndAutoScan={() => void triggerFolderPermissionAndScan()}
              onTogglePlay={handleTogglePlay}
              onOpenNowPlaying={() => setActiveSection('playing')}
              onPlayAlbum={(albumTracks) => {
                if (albumTracks.length > 0) {
                  handlePlayTrack(albumTracks[0], albumTracks);
                  setActiveSection('playing');
                }
              }}
            />
          )}

          {activeSection === 'library' && (
            <LibraryView
              tracks={activeTracks}
              allRawTrackCount={allRawTracks.length}
              excludedCount={allRawTracks.length - activeTracks.length}
              activeTrackId={currentTrack?.id ?? null}
              isPlaying={isPlaying}
              isScanning={isScanning}
              storagePermissionGranted={persisted.librarySettings.storagePermissionGranted}
              accentColor={effectiveAccent}
              accentInkColor={accentInkColor}
              activeTab={libraryTab}
              currentFolderPath={libraryFolderPath}
              onChangeTab={setLibraryTab}
              onChangeFolderPath={setLibraryFolderPath}
              onPlayTrack={handlePlayTrack}
              onPlayFolder={handlePlayFolder}
              onAddToQueueNext={(t) => {
                setQueue((prev) => {
                  const filtered = prev.filter((item) => item.id !== t.id);
                  const curIdx = filtered.findIndex((item) => item.id === currentTrack?.id);
                  if (curIdx === -1) return [t, ...filtered];
                  const copy = [...filtered];
                  copy.splice(curIdx + 1, 0, t);
                  return copy;
                });
              }}
              onEditTags={(t) => setEditingTrack(t)}
              onGrantAndAutoScan={() => void triggerFolderPermissionAndScan()}
              onScanLocalFolder={() => void triggerFolderPermissionAndScan()}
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
              onNavigateSettings={() => setActiveSection('settings')}
              customPlaylists={persisted.savedCustomPlaylists}
            />
          )}

          {activeSection === 'search' && (
            <SearchView
              tracks={activeTracks}
              activeTrackId={currentTrack?.id ?? null}
              accentColor={effectiveAccent}
              onPlayTrack={handlePlayTrack}
              onAddToQueueNext={(t) => {
                setQueue((prev) => {
                  const filtered = prev.filter((item) => item.id !== t.id);
                  const curIdx = filtered.findIndex((item) => item.id === currentTrack?.id);
                  if (curIdx === -1) return [t, ...filtered];
                  const copy = [...filtered];
                  copy.splice(curIdx + 1, 0, t);
                  return copy;
                });
              }}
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
              isFetchingOnlineLyrics={isFetchingOnlineLyrics}
              onlineLookupError={onlineLookupError}
              accentColor={effectiveAccent}
              accentInkColor={accentInkColor}
              onTogglePlay={handleTogglePlay}
              onPrev={handlePrev}
              onNext={handleNext}
              onSeek={(sec) => {
                setCurrentTimeSec(sec);
                vesperAudio.seekLocalMedia(sec);
              }}
              onToggleShuffle={() => setShuffle((s) => !s)}
              onSelectRepeatMode={(mode: RepeatMode) =>
                setPersisted((prev) => ({ ...prev, repeatMode: mode }))
              }
              onChangePlaybackSpeed={(speed) => handleUpdateDsp({ playbackSpeed: speed })}
              onUpdateSleepTimer={(patch) => handleUpdateLibrarySettings(patch)}
              onChangeVisualizerMode={(mode) =>
                handleUpdateLibrarySettings({ visualizerMode: mode })
              }
              onSetAbPoint={handleSetAbPoint}
              onSelectTrack={(t) => handlePlayTrack(t)}
              onMoveQueueItem={(idx, dir) => {
                setQueue((prev) => {
                  const target = idx + dir;
                  if (target < 0 || target >= prev.length) return prev;
                  const copy = [...prev];
                  const [item] = copy.splice(idx, 1);
                  copy.splice(target, 0, item);
                  return copy;
                });
              }}
              onRemoveQueueItem={(idx) => {
                setQueue((prev) => prev.filter((_, i) => i !== idx));
              }}
              onEditTags={(t) => setEditingTrack(t)}
              onTogglePureMode={() => handleUpdateDsp({ pureMode: !persisted.dsp.pureMode })}
              onConnectUsbDac={() => void handleConnectUsbDac()}
              onOpenDacPanel={() => setActiveSection('dac')}
              onOpenEqualizerPanel={() => setActiveSection('equalizer')}
              onOpenFullLyrics={() => setFullLyricsOpen(true)}
              onAdjustLyricsOffset={handleAdjustLyricsOffset}
              onFetchOnlineLyrics={(t, force) => void handleFetchOnlineLyrics(t, force)}
              onRateTrack={handleRateTrack}
            />
          )}

          {activeSection === 'equalizer' && (
            <EqualizerView
              dsp={persisted.dsp}
              presets={persisted.eqPresets}
              isDacBitPerfect={activeDac.bitPerfectEnabled}
              accentColor={effectiveAccent}
              accentInkColor={accentInkColor}
              onChangeDsp={handleUpdateDsp}
              onSelectPreset={handleSelectEqPreset}
              onSaveCustomPreset={handleSaveCustomPreset}
              onBack={() => setActiveSection('playing')}
            />
          )}

          {activeSection === 'dac' && (
            <UsbDacView
              devices={persisted.dacProfiles}
              activeDac={activeDac}
              detectedUsbDacs={detectedUsbDacs}
              currentTrack={currentTrack}
              dsp={persisted.dsp}
              accentColor={effectiveAccent}
              accentInkColor={accentInkColor}
              onSelectDac={(id) => {
                setPersisted((prev) => ({ ...prev, activeDacId: id }));
                appendLog('DAC', `Switched active DAC profile to ${id}.`);
              }}
              onUpdateDac={handleUpdateDac}
              onConnectUsbDac={handleConnectUsbDac}
              onStepHardwareVolume={handleStepHardwareVolume}
              onSetVolumeStep={handleSetVolumeStep}
              onTogglePureMode={() => handleUpdateDsp({ pureMode: !persisted.dsp.pureMode })}
              onBack={() => setActiveSection('playing')}
            />
          )}

          {activeSection === 'settings' && (
            <SettingsView
              settings={persisted.librarySettings}
              allRawTracks={allRawTracks}
              activeTracks={activeTracks}
              diagnosticLogs={persisted.diagnosticLogs}
              accentColor={effectiveAccent}
              accentInkColor={accentInkColor}
              onUpdateSettings={handleUpdateLibrarySettings}
              onUpdateTheme={handleUpdateTheme}
              onAddLocalFolderClick={() => void triggerFolderPermissionAndScan()}
              onExportBackup={handleExportBackup}
              onImportBackup={(file) => void handleImportBackup(file)}
              onExportDiagnostics={handleExportDiagnostics}
              onOpenEqualizer={() => setActiveSection('equalizer')}
              onOpenDac={() => setActiveSection('dac')}
            />
          )}
        </main>

        {activeSection !== 'playing' && (
          <MiniPlayer
            track={currentTrack}
            isPlaying={isPlaying}
            currentTimeSec={currentTimeSec}
            dac={activeDac}
            dsp={persisted.dsp}
            accentColor={effectiveAccent}
            accentInkColor={accentInkColor}
            onOpenNowPlaying={() => setActiveSection('playing')}
            onTogglePlay={handleTogglePlay}
            onNext={handleNext}
            onOpenDac={() => setActiveSection('dac')}
          />
        )}

        <FullLyricsModal
          open={fullLyricsOpen}
          track={currentTrack}
          currentTimeSec={currentTimeSec}
          isPlaying={isPlaying}
          isFetchingOnline={isFetchingOnlineLyrics}
          onlineLookupError={onlineLookupError}
          onClose={() => setFullLyricsOpen(false)}
          onSeek={(sec) => {
            setCurrentTimeSec(sec);
            vesperAudio.seekLocalMedia(sec);
          }}
          onTogglePlay={handleTogglePlay}
          onAdjustOffsetMs={handleAdjustLyricsOffset}
          onImportLrc={handleImportLrc}
          onFetchOnlineLyrics={(t, force) => void handleFetchOnlineLyrics(t, force)}
        />

        <GlassVolumeOverlay
          visible={volumeOverlayVisible}
          dac={activeDac}
          accentColor={effectiveAccent}
        />

        <TagEditorModal
          key={editingTrack?.id ?? 'closed'}
          track={editingTrack}
          accentColor={effectiveAccent}
          accentInkColor={accentInkColor}
          onClose={() => setEditingTrack(null)}
          onSave={handleSaveTags}
        />
      </div>
    </div>
  );
}
