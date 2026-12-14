import { resolveLyricsAnimationStyle } from './libraryEngine';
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
  LibrarySettings,
  OutputAudioProfile,
  PlayHistoryEntry,
  RepeatMode,
  Track,
} from './types';

const STORAGE_KEY = 'vesper_hifi_state_v2';

export interface PersistedState {
  dsp: DspSettings;
  eqPresets: EqPreset[];
  dacProfiles: DacDeviceProfile[];
  activeDacId: string;
  librarySettings: LibrarySettings;
  repeatMode: RepeatMode;
  recentlyPlayedIds: string[];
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
        | 'rating'
        | 'lastPlayedPositionSec'
        | 'lyricsOffsetMs'
        | 'lrcLyrics'
        | 'plainLyrics'
        | 'lyricsSource'
        | 'replayGainTrackDb'
        | 'replayGainAlbumDb'
        | 'replayGainTrackPeak'
      >
    >
  >;
  savedCustomPlaylists: { id: string; name: string; trackIds: string[] }[];
  savedOutputProfiles: Record<string, OutputAudioProfile>;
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
  activeAutoEqProfileId: null,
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
    glassClarityPct: 82,
    glassOutlines: true,
    alwaysUseBlur: true,
    useSystemFont: false,
    customFontName: null,
    customFontDataUrl: null,
    heroAnimations: true,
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
  musicHapticsEnabled: false,
  hapticsSensitivityPct: 50,
  hapticsStrengthPct: 50,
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
};

const DEFAULT_INTERNAL_DAC_ID = 'internal-ldac';

export function loadPersistedState(): PersistedState {
  const fallback: PersistedState = {
    dsp: DEFAULT_DSP_SETTINGS,
    eqPresets: DEFAULT_EQ_PRESETS,
    dacProfiles: SEED_DAC_DEVICES,
    activeDacId: DEFAULT_INTERNAL_DAC_ID,
    librarySettings: DEFAULT_LIBRARY_SETTINGS,
    repeatMode: 'folder',
    recentlyPlayedIds: [],
    playHistoryEntries: [],
    trackOverrides: {},
    savedCustomPlaylists: [],
    savedOutputProfiles: {},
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
      dsp: {
        ...DEFAULT_DSP_SETTINGS,
        ...parsed.dsp,
        mseb: { ...DEFAULT_DSP_SETTINGS.mseb, ...parsed.dsp?.mseb },
        parametricBands: Array.isArray(parsed.dsp?.parametricBands)
          ? parsed.dsp.parametricBands
          : DEFAULT_PARAMETRIC_BANDS,
      },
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
        theme: { ...DEFAULT_LIBRARY_SETTINGS.theme, ...parsed.librarySettings?.theme },
      },
      repeatMode: parsed.repeatMode || 'folder',
      recentlyPlayedIds: Array.isArray(parsed.recentlyPlayedIds)
        ? parsed.recentlyPlayedIds
        : fallback.recentlyPlayedIds,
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
