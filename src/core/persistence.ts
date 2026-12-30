import { resolveLyricsAnimationStyle, resolveOtherAppAudioMode } from './libraryEngine';
import {
  DEFAULT_EQ_PRESETS,
  DEFAULT_EXCLUDED_FOLDERS,
  DEFAULT_PARAMETRIC_BANDS,
  SEED_DAC_DEVICES,
} from './seedLibrary';
import type {
  DacDeviceProfile,
  DiagnosticLogEntry,
  DspSettings,
  EqPreset,
  FolderAudioPreset,
  LibrarySettings,
  LockScreenConfig,
  OutputAudioProfile,
  PlayHistoryEntry,
  RepeatMode,
  Track,
  TrackBookmark,
} from './types';

export const LOCAL_BACKUP_VERSION = 1;

const STORAGE_KEY = 'vesper_hifi_state_v2';

export interface PersistedState {
  dsp: DspSettings;
  eqPresets: EqPreset[];
  dacProfiles: DacDeviceProfile[];
  activeDacId: string;
  librarySettings: LibrarySettings;
  repeatMode: RepeatMode;
  recentlyPlayedIds: string[];
  recentSearches?: string[];
  playHistoryEntries: PlayHistoryEntry[];
  trackOverrides: Record<
    string,
    Partial<
      Pick<
        Track,
        | 'title'
        | 'artist'
        | 'album'
        | 'genre'
        | 'year'
        | 'bpm'
        | 'playCount'
        | 'lastPlayedAt'
        | 'rating'
        | 'lastPlayedPositionSec'
        | 'lyricsOffsetMs'
        | 'lrcLyrics'
        | 'plainLyrics'
        | 'lyricsSource'
        | 'artUrl'
        | 'dominantColor'
        | 'replayGainTrackDb'
        | 'replayGainAlbumDb'
        | 'replayGainTrackPeak'
        | 'drScore'
        | 'truePeakDb'
      >
    >
  >;
  savedCustomPlaylists: { id: string; name: string; trackIds: string[] }[];
  savedOutputProfiles: Record<string, OutputAudioProfile>;
  savedFolderPresets: Record<string, FolderAudioPreset>;
  trackBookmarks?: Record<string, TrackBookmark[]>;
  hiddenTrackIds?: string[];
  lastPlaybackSession?: {
    trackId: string;
    positionSec: number;
    timestamp: number;
  };
  diagnosticLogs: DiagnosticLogEntry[];
}

export const DEFAULT_DSP_SETTINGS: DspSettings = {
  pureMode: true,
  eqEnabled: false,
  eqMode: 'graphic',
  equalizerEngine: 'studio',
  activePresetId: 'flat',
  bandGains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  parametricBands: DEFAULT_PARAMETRIC_BANDS,
  mseb: {
    enabled: false,
    overallTemp: 0,
    bass: 0,
    bassTexture: 0,
    warmth: 0,
    vocal: 0,
    femaleOvertones: 0,
    sibilanceLf: 0,
    sibilance: 0,
    air: 0,
    soundstage: 0,
  },
  preampDb: 0,
  autoPreamp: true,
  bassBoostDb: 0,
  virtualizerPct: 0,
  crossfeedPct: 0,
  channelSwap: false,
  monoMode: false,
  loudnessEnabled: false,
  limiterEnabled: true,
  balance: 0,
  replayGainMode: 'album',
  resamplerQuality: 'ultra-64bit',
  crossfadeSec: 0,
  playbackSpeed: 1.0,
  pitchSemitones: 0,
  reverbPreset: 'off',
  reverbWetPct: 0,
  analogWarmthMode: 'off',
  vocalRemoverEnabled: false,
  activeAutoEqProfileId: null,
  nightListeningEnabled: false,
  pcmDitherMode: 'off',
  smoothPlayPauseFade: true,
  smartCrossfadeEnabled: false,
};

export const DEFAULT_LIBRARY_SETTINGS: LibrarySettings = {
  storagePermissionGranted: false,
  showDemoLibrary: false,
  excludedFolders: DEFAULT_EXCLUDED_FOLDERS,
  includedFolders: [],
  autoDetectContentObserver: true,
  autoScanOnLaunch: true,
  autoFetchOnlineLyrics: true,
  enableLockScreenControls: true,
  visualizerMode: 'bars',
  savedFolderLabel: null,
  theme: {
    mode: 'amoled',
    appStyle: 'mornye',
    materialPaletteId: 'ocean',
    accentColor: '#3b82f6',
    dynamicFromArt: false,
    glassIntensityPct: 72,
    glassClarityPct: 48,
    liquidGlassStrengthPct: 50,
    liquidGlassColorDistortionPct: 50,
    glassOutlines: true,
    alwaysUseBlur: true,
    useSystemFont: false,
    customFontName: null,
    customFontDataUrl: null,
    heroAnimations: true,
    meshBeatPulse: true,
    meshBrightnessPct: 100,
    meshSensitivityPct: 55,
    meshSyncOffsetMs: 0,
    meshVividColors: true,
    flatLayout: false,
    minimalUi: false,
    animationSpeedPct: 100,
    interfaceScalePct: 100,
    backgroundStyle: 'ambient',
    customWallpaperDataUrl: null,
    wallpaperDimPct: 45,
    playerLayout: 'immersive-blur',
  },
  language: 'system',
  historyViewMode: 'grid',
  showContinueListening: true,
  showTopPicks: true,
  showRecentlyPlayed: true,
  showRecommended: true,
  homeSectionOrder: ['continue', 'topPicks', 'recent', 'recommended'],
  coverArtStyle: 'card',
  coverFadePct: 55,
  wholeCoverInFullscreen: false,
  albumArtBesideLyrics: false,
  lyricsPreviewLength: 'medium',
  lyricsAnimationStyle: 'apple-flow',
  autoFullscreenLyrics: true,
  compactPlayerWithLyrics: false,
  animatedArtwork: true,
  noDuplicatesInQueue: false,
  lockQueue: false,
  pauseWhenMuted: true,
  headphoneAutoPlay: 'off',
  confirmLoudVolume: true,
  loudVolumeThresholdPct: 80,
  skipSilence: false,
  spatialAudio: true,
  turnQuietSongsUp: false,
  autoMixEnabled: false,
  transitionEffect: 'echo',
  autoplayLibrary: false,
  autoplayRandomnessPct: 0,
  personalizedAutoplay: true,
  songAnalysis: false,
  scrobbleLastFm: false,
  scrobbleLibreFm: false,
  scrobbleListenBrainz: false,
  scrobbleListenBrainzToken: '',
  sleepTimerMinutes: null,
  sleepAfterCurrentTrack: false,
  sleepFadeOutSec: 15,
  gaplessPlayback: true,
  autoSwitchProfilePerOutput: true,
  autoSwitchFolderPreset: true,
  volumeLongPressSkip: false,
  tapCoverForLyrics: true,
  showPlayerLayoutButton: false,
  ignoreAudioFocus: false,
  otherAppAudioMode: 'pause',
  ambientSoundMode: 'off',
  ambientSoundVolumePct: 42,
  ambientSoundClarity: 'crisp',
  shakeToSkipEnabled: false,
  shakeSensitivityPct: 45,
  playerMode: 'builtin',
  finePlayerVolume: false,
  playAlbumsStraightThrough: true,
  autoMixAutoDuration: true,
  beatMatchingMode: 'standard',
  podcastSkipBackSec: 15,
  podcastSkipForwardSec: 30,
  rewindOnResume: true,
  shuffleLibraryWhenEmpty: true,
  stopWhenClearedFromRecents: false,
  coverSizePct: 100,
  movingBackground: false,
  fullscreenAnimatedArtwork: false,
  hideStatusBarAnimatedArt: false,
  newPlaybackEngine: true,
  liveLyricMiniBarEnabled: true,
  lockScreenLyricNotification: true,
  lockScreenConfig: {
    showClock: true,
    use24HourClock: false,
    showDate: true,
    showBattery: true,
    showTrackInfo: true,
    showProgress: true,
    showControls: true,
    showLyrics: true,
    unlockMode: 'slide',
  },
};

export const DEFAULT_LOCK_SCREEN_CONFIG: LockScreenConfig = {
  showClock: true,
  use24HourClock: false,
  showDate: true,
  showBattery: true,
  showTrackInfo: true,
  showProgress: true,
  showControls: true,
  showLyrics: true,
  unlockMode: 'slide',
};

export function sanitizeLockScreenConfig(raw: unknown): LockScreenConfig {
  const src =
    raw && typeof raw === 'object' ? (raw as Partial<Record<keyof LockScreenConfig, unknown>>) : {};
  const unlockMode: LockScreenConfig['unlockMode'] =
    src.unlockMode === 'hold' || src.unlockMode === 'both' || src.unlockMode === 'slide'
      ? src.unlockMode
      : DEFAULT_LOCK_SCREEN_CONFIG.unlockMode;
  return {
    showClock: typeof src.showClock === 'boolean' ? src.showClock : DEFAULT_LOCK_SCREEN_CONFIG.showClock,
    use24HourClock:
      typeof src.use24HourClock === 'boolean'
        ? src.use24HourClock
        : DEFAULT_LOCK_SCREEN_CONFIG.use24HourClock,
    showDate: typeof src.showDate === 'boolean' ? src.showDate : DEFAULT_LOCK_SCREEN_CONFIG.showDate,
    showBattery:
      typeof src.showBattery === 'boolean' ? src.showBattery : DEFAULT_LOCK_SCREEN_CONFIG.showBattery,
    showTrackInfo:
      typeof src.showTrackInfo === 'boolean'
        ? src.showTrackInfo
        : DEFAULT_LOCK_SCREEN_CONFIG.showTrackInfo,
    showProgress:
      typeof src.showProgress === 'boolean' ? src.showProgress : DEFAULT_LOCK_SCREEN_CONFIG.showProgress,
    showControls:
      typeof src.showControls === 'boolean' ? src.showControls : DEFAULT_LOCK_SCREEN_CONFIG.showControls,
    showLyrics:
      typeof src.showLyrics === 'boolean' ? src.showLyrics : DEFAULT_LOCK_SCREEN_CONFIG.showLyrics,
    unlockMode,
  };
}

const DEFAULT_INTERNAL_DAC_ID = 'internal-ldac';

export function sanitizeMeshSyncOffsetMs(raw: unknown): number {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(-150, Math.min(350, Math.round(n))) : 0;
}

export function sanitizeDspSettings(
  raw: Partial<DspSettings> | undefined | null,
  base: DspSettings = DEFAULT_DSP_SETTINGS
): DspSettings {
  const src = raw ?? {};
  const rawSpeed = Number(src.playbackSpeed);
  const playbackSpeed =
    Number.isFinite(rawSpeed) && rawSpeed >= 0.5 && rawSpeed <= 2.0
      ? Math.round(rawSpeed * 100) / 100
      : Number.isFinite(rawSpeed) && rawSpeed > 0
      ? Math.max(0.5, Math.min(2.0, rawSpeed))
      : base.playbackSpeed;
  const rawPitch = Number(src.pitchSemitones);
  const pitchSemitones = Number.isFinite(rawPitch)
    ? Math.max(-12, Math.min(12, rawPitch))
    : base.pitchSemitones;

  return {
    ...base,
    ...src,
    playbackSpeed,
    pitchSemitones,
    bandGains: Array.isArray(src.bandGains) ? [...src.bandGains] : [...base.bandGains],
    parametricBands: Array.isArray(src.parametricBands)
      ? src.parametricBands.map((b) => ({ ...b }))
      : base.parametricBands.map((b) => ({ ...b })),
    mseb: { ...base.mseb, ...src.mseb },
    nightListeningEnabled: Boolean(src.nightListeningEnabled ?? base.nightListeningEnabled),
    pcmDitherMode: src.pcmDitherMode === 'tpdf' ? 'tpdf' : 'off',
    smoothPlayPauseFade: src.smoothPlayPauseFade ?? base.smoothPlayPauseFade ?? true,
    smartCrossfadeEnabled: Boolean(src.smartCrossfadeEnabled ?? base.smartCrossfadeEnabled),
  };
}

export function loadPersistedState(): PersistedState {
  const fallback: PersistedState = {
    dsp: DEFAULT_DSP_SETTINGS,
    eqPresets: DEFAULT_EQ_PRESETS,
    dacProfiles: SEED_DAC_DEVICES,
    activeDacId: DEFAULT_INTERNAL_DAC_ID,
    librarySettings: DEFAULT_LIBRARY_SETTINGS,
    repeatMode: 'folder',
    recentlyPlayedIds: [],
    recentSearches: [],
    playHistoryEntries: [],
    trackOverrides: {},
    savedCustomPlaylists: [],
    savedOutputProfiles: {},
    savedFolderPresets: {},
    trackBookmarks: {},
    hiddenTrackIds: [],
    diagnosticLogs: [
      {
        timestamp: new Date().toISOString(),
        category: 'SCAN',
        message: 'Audio engine initialized. Ready to index local device storage.',
      },
    ],
  };

  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const normalizedProfiles =
      Array.isArray(parsed.dacProfiles) && parsed.dacProfiles.length > 0
        ? parsed.dacProfiles.map((d, idx) => ({
            ...SEED_DAC_DEVICES[idx % SEED_DAC_DEVICES.length],
            ...d,
            isDetectedLive: false,
          }))
        : SEED_DAC_DEVICES;
    const savedActiveDacId = parsed.activeDacId;
    const isTransientUsbId =
      typeof savedActiveDacId === 'string' &&
      (savedActiveDacId.startsWith('usb-') || savedActiveDacId.startsWith('android-usb-'));
    return {
      dsp: sanitizeDspSettings(parsed.dsp, DEFAULT_DSP_SETTINGS),
      eqPresets:
        Array.isArray(parsed.eqPresets) && parsed.eqPresets.length > 0
          ? [
              ...parsed.eqPresets,
              ...DEFAULT_EQ_PRESETS.filter(
                (def) => !parsed.eqPresets!.some((saved) => saved.id === def.id)
              ),
            ]
          : DEFAULT_EQ_PRESETS,
      dacProfiles: normalizedProfiles,
      activeDacId:
        savedActiveDacId && !isTransientUsbId
          ? savedActiveDacId
          : DEFAULT_INTERNAL_DAC_ID,
      librarySettings: {
        ...DEFAULT_LIBRARY_SETTINGS,
        ...parsed.librarySettings,
        showDemoLibrary: false,
        includedFolders: Array.isArray(parsed.librarySettings?.includedFolders)
          ? parsed.librarySettings.includedFolders
          : [],
        homeSectionOrder:
          Array.isArray(parsed.librarySettings?.homeSectionOrder) &&
          parsed.librarySettings.homeSectionOrder.length > 0
            ? parsed.librarySettings.homeSectionOrder
            : DEFAULT_LIBRARY_SETTINGS.homeSectionOrder,
        lyricsAnimationStyle: resolveLyricsAnimationStyle(
          parsed.librarySettings?.lyricsAnimationStyle
        ),
        tapCoverForLyrics: parsed.librarySettings?.tapCoverForLyrics ?? true,
        showPlayerLayoutButton: parsed.librarySettings?.showPlayerLayoutButton ?? false,
        autoSwitchFolderPreset: parsed.librarySettings?.autoSwitchFolderPreset ?? true,
        volumeLongPressSkip: parsed.librarySettings?.volumeLongPressSkip ?? false,
        otherAppAudioMode: resolveOtherAppAudioMode(parsed.librarySettings),
        ignoreAudioFocus: resolveOtherAppAudioMode(parsed.librarySettings) === 'ignore',
        liveLyricMiniBarEnabled: parsed.librarySettings?.liveLyricMiniBarEnabled ?? true,
        lockScreenLyricNotification: parsed.librarySettings?.lockScreenLyricNotification ?? true,
        lockScreenConfig: sanitizeLockScreenConfig(parsed.librarySettings?.lockScreenConfig),
        shakeSensitivityPct: Math.max(
          10,
          Math.min(100, Number(parsed.librarySettings?.shakeSensitivityPct) || DEFAULT_LIBRARY_SETTINGS.shakeSensitivityPct!)
        ),
        theme: (() => {
          const mergedTheme = {
            ...DEFAULT_LIBRARY_SETTINGS.theme,
            ...parsed.librarySettings?.theme,
          };
          const isGlassStyle =
            mergedTheme.appStyle === 'mornye' || mergedTheme.appStyle === 'midnight-matcha';
          const rawMode = parsed.librarySettings?.theme?.mode;
          const resolvedMode = isGlassStyle
            ? rawMode === 'dark' || rawMode === 'amoled'
              ? rawMode
              : 'amoled'
            : rawMode === 'light' || rawMode === 'dark' || rawMode === 'amoled' || rawMode === 'system'
            ? rawMode
            : 'amoled';
          return {
            ...mergedTheme,
            mode: resolvedMode,
            accentColor: mergedTheme.accentColor ?? DEFAULT_LIBRARY_SETTINGS.theme.accentColor,
            dynamicFromArt:
              typeof parsed.librarySettings?.theme?.dynamicFromArt === 'boolean'
                ? parsed.librarySettings.theme.dynamicFromArt
                : false,
            glassClarityPct:
              typeof parsed.librarySettings?.theme?.glassClarityPct === 'number'
                ? parsed.librarySettings.theme.glassClarityPct
                : DEFAULT_LIBRARY_SETTINGS.theme.glassClarityPct,
            alwaysUseBlur:
              typeof parsed.librarySettings?.theme?.alwaysUseBlur === 'boolean'
                ? parsed.librarySettings.theme.alwaysUseBlur
                : DEFAULT_LIBRARY_SETTINGS.theme.alwaysUseBlur,
            glassOutlines:
              typeof parsed.librarySettings?.theme?.glassOutlines === 'boolean'
                ? parsed.librarySettings.theme.glassOutlines
                : DEFAULT_LIBRARY_SETTINGS.theme.glassOutlines,
            backgroundStyle:
              parsed.librarySettings?.theme?.backgroundStyle === 'wallpaper'
                ? 'wallpaper'
                : parsed.librarySettings?.theme?.backgroundStyle === 'mesh-wave'
                ? 'mesh-wave'
                : 'ambient',
          meshBeatPulse: parsed.librarySettings?.theme?.meshBeatPulse ?? true,
          meshBrightnessPct: Math.max(
            20,
            Math.min(160, Number(parsed.librarySettings?.theme?.meshBrightnessPct) || 100)
          ),
          meshSensitivityPct: Math.max(
            10,
            Math.min(100, Number(parsed.librarySettings?.theme?.meshSensitivityPct) || 55)
          ),
          meshSyncOffsetMs: sanitizeMeshSyncOffsetMs(
            parsed.librarySettings?.theme?.meshSyncOffsetMs
          ),
          meshVividColors: parsed.librarySettings?.theme?.meshVividColors ?? true,
            liquidGlassStrengthPct: (() => {
              const raw = Number(parsed.librarySettings?.theme?.liquidGlassStrengthPct);
              return Number.isFinite(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : 50;
            })(),
            liquidGlassColorDistortionPct: (() => {
              const raw = Number(parsed.librarySettings?.theme?.liquidGlassColorDistortionPct);
              return Number.isFinite(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : 50;
            })(),
            flatLayout: Boolean(parsed.librarySettings?.theme?.flatLayout),
            minimalUi: Boolean(parsed.librarySettings?.theme?.minimalUi),
          };
        })(),
      },
      repeatMode: parsed.repeatMode || 'folder',
      recentlyPlayedIds: Array.isArray(parsed.recentlyPlayedIds)
        ? parsed.recentlyPlayedIds
        : fallback.recentlyPlayedIds,
      recentSearches: Array.isArray(parsed.recentSearches)
        ? parsed.recentSearches
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .slice(0, 12)
        : fallback.recentSearches,
      playHistoryEntries: Array.isArray(parsed.playHistoryEntries)
        ? parsed.playHistoryEntries.slice(0, 200)
        : fallback.playHistoryEntries,
      trackOverrides: parsed.trackOverrides || {},
      savedCustomPlaylists: Array.isArray(parsed.savedCustomPlaylists)
        ? parsed.savedCustomPlaylists
        : fallback.savedCustomPlaylists,
      savedOutputProfiles:
        parsed.savedOutputProfiles && typeof parsed.savedOutputProfiles === 'object'
          ? parsed.savedOutputProfiles
          : {},
      savedFolderPresets:
        parsed.savedFolderPresets && typeof parsed.savedFolderPresets === 'object'
          ? parsed.savedFolderPresets
          : {},
      trackBookmarks:
        parsed.trackBookmarks && typeof parsed.trackBookmarks === 'object'
          ? parsed.trackBookmarks
          : {},
      hiddenTrackIds: Array.isArray(parsed.hiddenTrackIds)
        ? parsed.hiddenTrackIds.filter((id): id is string => typeof id === 'string')
        : [],
      lastPlaybackSession:
        parsed.lastPlaybackSession && typeof parsed.lastPlaybackSession.trackId === 'string'
          ? {
              trackId: parsed.lastPlaybackSession.trackId,
              positionSec: Math.max(0, Number(parsed.lastPlaybackSession.positionSec) || 0),
              timestamp: Number(parsed.lastPlaybackSession.timestamp) || Date.now(),
            }
          : undefined,
      diagnosticLogs: Array.isArray(parsed.diagnosticLogs)
        ? parsed.diagnosticLogs.slice(-80)
        : fallback.diagnosticLogs,
    };
  } catch {
    return fallback;
  }
}

export function savePersistedState(state: PersistedState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export interface LocalBackupBundle {
  format: 'verspor-local-backup';
  version: number;
  exportedAt: string;
  storageScope: 'phone-local-only';
  payload: Omit<PersistedState, 'diagnosticLogs'>;
}

export function serializeLocalBackup(state: PersistedState): string {
  const { diagnosticLogs: _omitLogs, ...rest } = state;
  // Strip large inline base64 wallpapers or cover dataUrls only if needed? Keep user artwork/settings intact locally!
  const bundle: LocalBackupBundle = {
    format: 'verspor-local-backup',
    version: LOCAL_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    storageScope: 'phone-local-only',
    payload: rest,
  };
  return JSON.stringify(bundle, null, 2);
}

export function parseLocalBackup(
  rawJson: string,
  currentState: PersistedState
): { ok: true; state: PersistedState; summary: string } | { ok: false; error: string } {
  try {
    const parsedRaw = JSON.parse(rawJson) as Partial<LocalBackupBundle> & Partial<PersistedState>;
    const payload =
      parsedRaw.format === 'verspor-local-backup' && parsedRaw.payload
        ? parsedRaw.payload
        : parsedRaw;

    if (!payload || typeof payload !== 'object' || (!payload.dsp && !payload.librarySettings && !payload.eqPresets)) {
      return { ok: false, error: 'Selected file is not a valid Verspor local backup JSON.' };
    }

    const merged: PersistedState = {
      ...currentState,
      dsp: payload.dsp
        ? sanitizeDspSettings(payload.dsp, currentState.dsp)
        : currentState.dsp,
      eqPresets:
        Array.isArray(payload.eqPresets) && payload.eqPresets.length > 0
          ? payload.eqPresets
          : currentState.eqPresets,
      dacProfiles:
        Array.isArray(payload.dacProfiles) && payload.dacProfiles.length > 0
          ? payload.dacProfiles.map((d, idx) => ({
              ...SEED_DAC_DEVICES[idx % SEED_DAC_DEVICES.length],
              ...d,
              isDetectedLive: false,
            }))
          : currentState.dacProfiles,
      activeDacId: typeof payload.activeDacId === 'string' ? payload.activeDacId : currentState.activeDacId,
      librarySettings: payload.librarySettings
        ? (() => {
            const resolvedFocusMode = resolveOtherAppAudioMode(payload.librarySettings);
            return {
              ...DEFAULT_LIBRARY_SETTINGS,
              ...payload.librarySettings,
              otherAppAudioMode: resolvedFocusMode,
              ignoreAudioFocus: resolvedFocusMode === 'ignore',
              liveLyricMiniBarEnabled: payload.librarySettings.liveLyricMiniBarEnabled ?? true,
              lockScreenLyricNotification: payload.librarySettings.lockScreenLyricNotification ?? true,
              lockScreenConfig: sanitizeLockScreenConfig(payload.librarySettings.lockScreenConfig),
              ambientSoundVolumePct: Math.max(
                0,
                Math.min(
                  100,
                  Number.isFinite(Number(payload.librarySettings.ambientSoundVolumePct))
                    ? Number(payload.librarySettings.ambientSoundVolumePct)
                    : DEFAULT_LIBRARY_SETTINGS.ambientSoundVolumePct!
                )
              ),
              ambientSoundClarity:
                payload.librarySettings.ambientSoundClarity === 'warm' ||
                payload.librarySettings.ambientSoundClarity === 'balanced' ||
                payload.librarySettings.ambientSoundClarity === 'crisp'
                  ? payload.librarySettings.ambientSoundClarity
                  : DEFAULT_LIBRARY_SETTINGS.ambientSoundClarity,
              shakeSensitivityPct: Math.max(
                10,
                Math.min(100, Number(payload.librarySettings.shakeSensitivityPct) || DEFAULT_LIBRARY_SETTINGS.shakeSensitivityPct!)
              ),
              theme: (() => {
                const rawRestoredTheme = {
                  ...DEFAULT_LIBRARY_SETTINGS.theme,
                  ...payload.librarySettings.theme,
                };
                const isGlassRestored =
                  rawRestoredTheme.appStyle === 'mornye' ||
                  rawRestoredTheme.appStyle === 'midnight-matcha';
                return {
                  ...rawRestoredTheme,
                  mode:
                    isGlassRestored &&
                    (rawRestoredTheme.mode === 'light' || rawRestoredTheme.mode === 'system')
                      ? 'amoled'
                      : rawRestoredTheme.mode,
                  backgroundStyle:
                    payload.librarySettings.theme?.backgroundStyle === 'wallpaper'
                      ? 'wallpaper'
                      : payload.librarySettings.theme?.backgroundStyle === 'mesh-wave'
                      ? 'mesh-wave'
                      : 'ambient',
                meshBeatPulse:
                  payload.librarySettings.theme?.meshBeatPulse ??
                  DEFAULT_LIBRARY_SETTINGS.theme.meshBeatPulse,
                meshBrightnessPct: Math.max(
                  20,
                  Math.min(160, Number(payload.librarySettings.theme?.meshBrightnessPct) || 100)
                ),
                meshSensitivityPct: Math.max(
                  10,
                  Math.min(100, Number(payload.librarySettings.theme?.meshSensitivityPct) || 55)
                ),
                meshSyncOffsetMs: sanitizeMeshSyncOffsetMs(
                  payload.librarySettings.theme?.meshSyncOffsetMs
                ),
                meshVividColors: payload.librarySettings.theme?.meshVividColors ?? true,
                  liquidGlassStrengthPct: (() => {
                    const raw = Number(payload.librarySettings.theme?.liquidGlassStrengthPct);
                    return Number.isFinite(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : 50;
                  })(),
                  liquidGlassColorDistortionPct: (() => {
                    const raw = Number(payload.librarySettings.theme?.liquidGlassColorDistortionPct);
                    return Number.isFinite(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : 50;
                  })(),
                  flatLayout: Boolean(payload.librarySettings.theme?.flatLayout),
                  minimalUi: Boolean(payload.librarySettings.theme?.minimalUi),
                };
              })(),
            };
          })()
        : currentState.librarySettings,
      repeatMode: payload.repeatMode || currentState.repeatMode,
      recentlyPlayedIds: Array.isArray(payload.recentlyPlayedIds)
        ? payload.recentlyPlayedIds
        : currentState.recentlyPlayedIds,
      playHistoryEntries: Array.isArray(payload.playHistoryEntries)
        ? payload.playHistoryEntries.slice(0, 200)
        : currentState.playHistoryEntries,
      trackOverrides:
        payload.trackOverrides && typeof payload.trackOverrides === 'object'
          ? { ...currentState.trackOverrides, ...payload.trackOverrides }
          : currentState.trackOverrides,
      savedCustomPlaylists: Array.isArray(payload.savedCustomPlaylists)
        ? payload.savedCustomPlaylists
        : currentState.savedCustomPlaylists,
      savedOutputProfiles:
        payload.savedOutputProfiles && typeof payload.savedOutputProfiles === 'object'
          ? { ...currentState.savedOutputProfiles, ...payload.savedOutputProfiles }
          : currentState.savedOutputProfiles,
      savedFolderPresets:
        payload.savedFolderPresets && typeof payload.savedFolderPresets === 'object'
          ? { ...currentState.savedFolderPresets, ...payload.savedFolderPresets }
          : currentState.savedFolderPresets,
      trackBookmarks:
        payload.trackBookmarks && typeof payload.trackBookmarks === 'object'
          ? { ...(currentState.trackBookmarks ?? {}), ...payload.trackBookmarks }
          : currentState.trackBookmarks ?? {},
      hiddenTrackIds: Array.isArray(payload.hiddenTrackIds)
        ? Array.from(
            new Set([
              ...(currentState.hiddenTrackIds ?? []),
              ...payload.hiddenTrackIds.filter((id): id is string => typeof id === 'string'),
            ])
          )
        : currentState.hiddenTrackIds ?? [],
      lastPlaybackSession: payload.lastPlaybackSession ?? currentState.lastPlaybackSession,
      diagnosticLogs: currentState.diagnosticLogs,
    };

    const customPresetCount = merged.eqPresets.filter((p) => p.isCustom).length;
    const folderCount = Object.keys(merged.savedFolderPresets).length;
    const outputCount = Object.keys(merged.savedOutputProfiles).length;
    const playlistCount = merged.savedCustomPlaylists.length;
    const summary = `Restored ${customPresetCount} custom EQ presets, ${playlistCount} playlists, ${outputCount} device profiles & ${folderCount} folder presets.`;

    return { ok: true, state: merged, summary };
  } catch {
    return { ok: false, error: 'Could not parse backup JSON file.' };
  }
}
