export type AudioCodec = 'FLAC' | 'ALAC' | 'WAV' | 'DSD' | 'OPUS' | 'MP3' | 'AAC';

export type StorageRoot = 'Internal Storage' | 'SD Card' | 'Local Folder';

export type VisualizerMode = 'bars' | 'waveform' | 'halo' | 'vu';

export type LyricsSource = 'embedded' | 'sidecar-lrc' | 'online' | 'manual' | 'none';

export interface SynthProfile {
  rootHz: number;
  scaleIntervals: number[];
  tempoBpm: number;
  timbre: 'warm-piano' | 'analog-pad' | 'cello-strings' | 'acoustic-pluck' | 'quartz-bell';
}

export interface CueChapter {
  trackNumber: number;
  title: string;
  performer: string;
  startSec: number;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  albumArtist: string;
  album: string;
  genre: string;
  year: number;
  trackNumber: number;
  discNumber: number;
  totalTracks?: number;
  totalDiscs?: number;
  composer?: string;
  conductor?: string;
  lyricist?: string;
  performer?: string;
  bpm?: number;
  isrc?: string;
  publisher?: string;
  catalogNumber?: string;
  copyright?: string;
  encoder?: string;
  comment?: string;
  mood?: string;
  language?: string;
  grouping?: string;
  md5Signature?: string;
  channels?: number;
  totalSamples?: number;
  replayGainTrackPeak?: number;
  replayGainAlbumPeak?: number;
  drScore?: number; // Dynamic Range score DR1..DR20
  truePeakDb?: number; // True peak in dBTP
  rawTags?: Record<string, string[]>;
  durationSec: number;
  codec: AudioCodec;
  bitDepth: 16 | 24 | 32 | 1;
  sampleRateHz: number;
  bitrateKbps: number;
  fileSizeBytes: number;
  replayGainTrackDb: number;
  replayGainAlbumDb: number;
  folderPath: string;
  storageRoot: StorageRoot;
  fileName: string;
  artUrl: string | null;
  dominantColor: string;
  lrcLyrics: string;
  plainLyrics?: string;
  lyricsSource?: LyricsSource;
  lyricsOffsetMs?: number;
  playCount: number;
  lastPlayedAt?: number;
  rating?: number; // 0..5
  addedAt: number;
  lastPlayedPositionSec: number;
  isLocalFile?: boolean;
  objectUrl?: string;
  synthProfile?: SynthProfile;
  cueChapters?: CueChapter[];
}

export type DsdOutputMode = 'native' | 'dop' | 'pcm';
export type DacGainMode = 'low' | 'high';
export type DacDigitalFilter = 'fast-linear' | 'slow-linear' | 'minimum-phase' | 'nos';

export interface DacDeviceProfile {
  id: string;
  name: string;
  chipset: string;
  connectionType: 'USB-C OTG' | 'Internal AudioTrack' | 'Bluetooth LDAC';
  driverPath: 'Path A (Android 14+ Bit-Perfect Mixer)' | 'Path B (Custom NDK libusb UAC2)' | 'Android AudioTrack';
  maxSampleRateHz: number;
  maxBitDepth: 16 | 24 | 32;
  supportsDsdDop: boolean;
  supportsNativeDsd: boolean;
  hasHardwareVolume: boolean;
  minDb: number;
  maxDb: number;
  resDb: number;
  currentDb: number;
  volumeStep: number; // 0..100 HiBy-style 100-step volume
  maxVolumeBoostDb: number; // 0..6 dB max headroom/boost
  gainMode: DacGainMode;
  usbExclusiveMode: boolean;
  bitPerfectEnabled: boolean;
  sampleRateAutoSwitch: boolean;
  dsdMode: DsdOutputMode;
  digitalFilter: DacDigitalFilter;
  usbBufferMs: 10 | 20 | 40 | 80;
  usbVendorId?: number;
  usbProductId?: number;
  sinkDeviceId?: string;
  isDetectedLive?: boolean;
}

export const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export interface EqPreset {
  id: string;
  name: string;
  gains: number[]; // length 10, dB (-12 to +12)
  isCustom?: boolean;
}

export type ParametricFilterType = 'peaking' | 'lowshelf' | 'highshelf' | 'highpass' | 'lowpass';

export interface ParametricBand {
  id: string;
  freqHz: number; // 20..20000
  gainDb: number; // -15..+15
  q: number; // 0.3..12.0
  type: ParametricFilterType;
  enabled: boolean;
}

export interface MsebSettings {
  enabled: boolean;
  overallTemp: number; // -10..+10 (Overall tonal temperature: Cool <-> Warm)
  bass: number; // -10..+10 (Sub-bass extension: Light <-> Deep)
  bassTexture: number; // -10..+10 (Bass texture & punch: Fast <-> Lush)
  warmth: number; // -10..+10 (Note thickness / body: Thin <-> Thick)
  vocal: number; // -10..+10 (Vocal presence 1.45 kHz: Recessed <-> Forward)
  femaleOvertones: number; // -10..+10 (Female overtones 3.4 kHz: Dry <-> Bright)
  sibilanceLf: number; // -10..+10 (Sibilance LF 5.2 kHz: Soft <-> Crisp)
  sibilance: number; // -10..+10 (Sibilance HF 7.8 kHz: Soft <-> Crisp)
  air: number; // -10..+10 (HF impulse & air 13 kHz: Dark <-> Airy)
  soundstage: number; // 0..100 (Crossfeed / spatial width)
}

export type ReplayGainMode = 'off' | 'track' | 'album';
export type EqEngineMode = 'graphic' | 'parametric';
export type ResamplerQuality = 'standard' | 'sox-high' | 'ultra-64bit';
export type ReverbPreset = 'off' | 'studio' | 'concert-hall' | 'cathedral' | 'slowed-reverb';
export type AnalogWarmthMode = 'off' | 'tube' | 'tape';

export interface DspSettings {
  pureMode: boolean; // true = bit-perfect bypasses all DSP
  eqEnabled: boolean;
  eqMode: EqEngineMode;
  activePresetId: string;
  bandGains: number[]; // length 10
  parametricBands: ParametricBand[];
  mseb: MsebSettings;
  preampDb: number; // -12..+6
  autoPreamp: boolean;
  bassBoostDb: number; // 0..12
  virtualizerPct: number; // 0..100
  crossfeedPct: number; // 0..100 headphone speaker feel
  channelSwap: boolean;
  monoMode: boolean;
  loudnessEnabled: boolean;
  limiterEnabled: boolean;
  balance: number; // -1 (Left) .. 0 .. +1 (Right)
  replayGainMode: ReplayGainMode;
  resamplerQuality: ResamplerQuality;
  crossfadeSec: number; // 0..12
  playbackSpeed: number; // 0.5..2.0
  pitchSemitones: number; // -12..+12
  reverbPreset: ReverbPreset;
  reverbWetPct: number; // 0..60
  analogWarmthMode?: AnalogWarmthMode;
  vocalRemoverEnabled?: boolean;
  equalizerEngine?: 'studio' | 'system';
  activeAutoEqProfileId?: string | null;
  nightListeningEnabled?: boolean;
  pcmDitherMode?: 'off' | 'tpdf';
  smoothPlayPauseFade?: boolean;
  smartCrossfadeEnabled?: boolean;
}

export interface OutputAudioProfile {
  deviceKey: string;
  deviceName: string;
  connectionType: DacDeviceProfile['connectionType'];
  dsp: DspSettings;
  volumeStep: number;
  safeVolumeLimitStep?: number; // 15..100 auto-clamp cap on connect
  updatedAt: number;
}

export interface FolderAudioPreset {
  folderPath: string;
  folderName: string;
  dsp: DspSettings;
  updatedAt: number;
}

export type MoodMixMode = 'auto-flow' | 'energetic' | 'chill' | 'focus';

export interface SmartDailyMix {
  id: 'late-night-chill' | 'high-energy' | 'forgotten-favorites' | 'hires-focus';
  title: string;
  subtitle: string;
  tracks: Track[];
  accentTint: string;
}

export type ThemeMode = 'system' | 'dark' | 'amoled' | 'light';
export type AppStyle =
  | 'mornye'
  | 'material'
  | 'warm-tube'
  | 'obsidian-studio'
  | 'nordic-paper'
  | 'midnight-matcha'
  | 'walkman-retro';
export type MaterialPaletteId = 'ocean' | 'emerald' | 'lavender' | 'teal' | 'terracotta' | 'rose';
export type HistoryViewMode = 'list' | 'grid';
export type HomeSectionId = 'continue' | 'topPicks' | 'recent' | 'recommended';
export type CoverArtStyle = 'card' | 'fullscreen';
export type LyricsPreviewLength = 'short' | 'medium' | 'long';
export type LyricsAnimationStyle =
  | 'apple-flow'
  | 'smooth-fade'
  | 'gentle-lift'
  | 'focus-scale'
  | 'instant';
export type HeadphoneAutoPlayMode = 'off' | 'reconnect' | 'always';
export type OtherAppAudioMode = 'pause' | 'duck' | 'ignore';
export type AppLanguage = 'system' | 'en' | 'bn';
export type AmbientSoundMode =
  | 'off'
  | 'rain'
  | 'ocean'
  | 'stream'
  | 'vinyl'
  | 'cafe'
  | 'brown-noise';
export type AmbientSoundClarity = 'warm' | 'balanced' | 'crisp';

export type BackgroundStyle = 'ambient' | 'mesh-wave' | 'wallpaper';

export type PlayerLayout =
  | 'immersive-blur'
  | 'full-bleed-poster'
  | 'vinyl-turntable'
  | 'editorial-cover'
  | 'compact-split'
  | 'retro-cassette'
  | 'visualizer-hero';

export interface ThemeSettings {
  mode: ThemeMode;
  appStyle: AppStyle;
  materialPaletteId: MaterialPaletteId;
  accentColor: string;
  dynamicFromArt: boolean;
  glassIntensityPct: number; // 20..100
  glassClarityPct: number; // 0 (tinted) .. 100 (clear)
  liquidGlassStrengthPct?: number; // 0..100 (50 = balanced default, 100 = max water-glass lens)
  liquidGlassColorDistortionPct?: number; // 0 (pure neutral, 100% sat) .. 50 (balanced) .. 100 (vivid)
  glassOutlines: boolean;
  alwaysUseBlur: boolean;
  useSystemFont: boolean;
  customFontName: string | null;
  customFontDataUrl: string | null;
  heroAnimations: boolean;
  meshBeatPulse?: boolean;
  meshBrightnessPct?: number; // 20..160
  meshSensitivityPct?: number; // 10..100
  meshSyncOffsetMs?: number; // -150..350
  meshVividColors?: boolean;
  flatLayout?: boolean;
  minimalUi?: boolean;
  animationSpeedPct: number; // 50..150
  interfaceScalePct: number; // 85..110
  backgroundStyle?: BackgroundStyle;
  customWallpaperDataUrl?: string | null;
  wallpaperDimPct?: number; // 0..90
  playerLayout?: PlayerLayout;
}

export interface LibrarySettings {
  storagePermissionGranted: boolean;
  showDemoLibrary: boolean;
  excludedFolders: string[];
  includedFolders: string[]; // empty = all folders (except excluded)
  autoDetectContentObserver: boolean;
  autoScanOnLaunch: boolean;
  autoFetchOnlineLyrics: boolean;
  enableLockScreenControls: boolean;
  visualizerMode: VisualizerMode;
  savedFolderLabel: string | null;
  theme: ThemeSettings;
  language: AppLanguage;
  historyViewMode: HistoryViewMode;
  showContinueListening: boolean;
  showTopPicks: boolean;
  showRecentlyPlayed: boolean;
  showRecommended: boolean;
  homeSectionOrder: HomeSectionId[];
  coverArtStyle: CoverArtStyle;
  coverFadePct: number; // 20..90
  wholeCoverInFullscreen: boolean;
  albumArtBesideLyrics: boolean;
  lyricsPreviewLength: LyricsPreviewLength;
  lyricsAnimationStyle: LyricsAnimationStyle;
  autoFullscreenLyrics: boolean;
  compactPlayerWithLyrics: boolean;
  animatedArtwork: boolean;
  noDuplicatesInQueue: boolean;
  lockQueue: boolean;
  pauseWhenMuted: boolean;
  headphoneAutoPlay: HeadphoneAutoPlayMode;
  confirmLoudVolume: boolean;
  loudVolumeThresholdPct: 60 | 70 | 80 | 90;
  skipSilence: boolean;
  spatialAudio: boolean;
  turnQuietSongsUp: boolean;
  autoMixEnabled: boolean;
  transitionEffect: 'none' | 'crossfade' | 'echo' | 'wash';
  autoplayLibrary: boolean;
  autoplayRandomnessPct: number; // 0..100
  personalizedAutoplay: boolean;
  songAnalysis: boolean;
  scrobbleLastFm: boolean;
  scrobbleLibreFm: boolean;
  scrobbleListenBrainz: boolean;
  scrobbleListenBrainzToken?: string;
  sleepTimerMinutes: number | null;
  sleepAfterCurrentTrack: boolean;
  sleepFadeOutSec?: number; // 0 | 15 | 30
  gaplessPlayback: boolean;
  autoSwitchProfilePerOutput: boolean;
  autoSwitchFolderPreset: boolean;
  volumeLongPressSkip: boolean;
  tapCoverForLyrics: boolean;
  showPlayerLayoutButton: boolean;
  ignoreAudioFocus: boolean;
  otherAppAudioMode?: OtherAppAudioMode;
  ambientSoundMode?: AmbientSoundMode;
  ambientSoundVolumePct?: number; // 0..100
  ambientSoundClarity?: AmbientSoundClarity;
  shakeToSkipEnabled?: boolean;
  shakeSensitivityPct?: number; // 10..100
  playerMode?: 'builtin' | 'external';
  finePlayerVolume?: boolean;
  playAlbumsStraightThrough?: boolean;
  autoMixAutoDuration?: boolean;
  beatMatchingMode?: 'off' | 'standard' | 'tight';
  podcastSkipBackSec?: 5 | 10 | 15 | 30 | 60;
  podcastSkipForwardSec?: 10 | 15 | 30 | 45 | 60;
  rewindOnResume?: boolean;
  shuffleLibraryWhenEmpty?: boolean;
  stopWhenClearedFromRecents?: boolean;
  coverSizePct?: number; // 60..100
  movingBackground?: boolean;
  fullscreenAnimatedArtwork?: boolean;
  hideStatusBarAnimatedArt?: boolean;
  newPlaybackEngine?: boolean;
  liveLyricMiniBarEnabled?: boolean;
  lockScreenLyricNotification?: boolean;
  lockScreenConfig?: LockScreenConfig;
}

export interface LockScreenConfig {
  showClock: boolean;
  use24HourClock: boolean;
  showDate: boolean;
  showBattery: boolean;
  showTrackInfo: boolean;
  showProgress: boolean;
  showControls: boolean;
  showLyrics: boolean;
  unlockMode: 'slide' | 'hold' | 'both';
}

export interface FolderNode {
  path: string;
  name: string;
  storageRoot: StorageRoot;
  trackCount: number;
  subfolders: FolderNode[];
}

export interface NestedFolderNode {
  path: string;
  name: string;
  parentPath: string | null;
  depth: number;
  storageRoot: StorageRoot;
  directTracks: Track[];
  subfolders: NestedFolderNode[];
  totalTrackCount: number;
}

export interface LyricWordToken {
  timeSec: number;
  text: string;
}

export interface LyricLine {
  timeSec: number;
  text: string;
  words?: LyricWordToken[];
}

export interface TrackBookmark {
  id: string;
  timeSec: number;
  label: string;
  createdAt: number;
}

export type AppSection = 'home' | 'library' | 'search' | 'settings' | 'playing' | 'equalizer' | 'dac';
export type LibraryTab = 'hub' | 'songs' | 'folders' | 'albums' | 'artists' | 'genres' | 'playlists';
export type CodecFilter =
  | 'all'
  | 'flac'
  | 'hires'
  | 'dsd'
  | 'mp3'
  | 'opus'
  | 'aac'
  | 'alac'
  | 'wav';
export type BpmBandFilter = 'all' | 'chill' | 'groove' | 'upbeat';
export type SortField = 'title' | 'artist' | 'sampleRate' | 'addedAt';
export type RepeatMode = 'folder' | 'all' | 'one' | 'once' | 'off';

export interface PlayHistoryEntry {
  id: string;
  trackId: string;
  title: string;
  artist: string;
  album: string;
  playedAt: number;
}

export interface DiagnosticLogEntry {
  timestamp: string;
  category: 'SCAN' | 'DAC' | 'DSP' | 'PLAYBACK' | 'THEME' | 'LYRICS';
  message: string;
}
