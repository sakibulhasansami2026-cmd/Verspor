import { formatSampleRate } from './libraryEngine';
import type { Track } from './types';

export interface NativeAndroidTrackRecord {
  id: string;
  uri: string;
  title: string;
  artist: string;
  albumArtist?: string;
  album: string;
  genre?: string;
  year?: number;
  trackNumber?: number;
  discNumber?: number;
  durationSec: number;
  folderPath: string;
  fileName: string;
  fileSizeBytes: number;
  sampleRateHz?: number;
  bitDepth?: 16 | 24 | 32 | 1;
  bitrateKbps?: number;
  channels?: number;
  artUri?: string;
  lrcLyrics?: string;
  addedAt?: number;
}

export interface NativeAndroidUsbDac {
  id: string;
  modelName: string;
  manufacturer?: string;
  vendorId?: number;
  productId?: number;
  maxSampleRateHz?: number;
  connectionType?: 'USB-C OTG' | 'Bluetooth LDAC' | 'Internal AudioTrack';
  supportsNativeDsd?: boolean;
  supportsDsdDop?: boolean;
  hasHardwareVolume?: boolean;
}

export interface NativePlaybackSnapshot {
  nativeActive: boolean;
  trackId: string | null;
  positionSec: number;
  durationSec: number;
  isPlaying: boolean;
  sampleRateHz?: number | null;
  bitDepth?: number | null;
  bitrateKbps?: number | null;
  channels?: number | null;
  outputSampleRateHz?: number | null;
  outputBitDepth?: number | null;
  bitPerfectMixerActive?: boolean;
  mixerModeLabel?: string | null;
  bufferCapacityMs?: number | null;
  underrunCount?: number | null;
  rmsL?: number;
  rmsR?: number;
  peakL?: number;
  peakR?: number;
}

export interface LiveAudioMeterSample {
  active: boolean;
  rmsL: number;
  rmsR: number;
  peakL: number;
  peakR: number;
  bass: number;
  bassPeak: number;
  vocal: number;
  outputLatencyMs: number;
}

export interface NativeUsbHardwareStatus {
  usbConnected: boolean;
  usbExclusive: boolean;
  uacHardwareActive: boolean;
  uacVolumeMode?: 'uac2-hardware' | 'uac1-hardware' | 'fixed-gain-os' | 'permission-needed' | 'none';
  uacFeatureUnitId?: number;
  directUsbActive?: boolean;
  hasUsbHostPermission?: boolean;
  bitPerfectMixerActive?: boolean;
  mixerModeLabel?: string;
  driverPath?: string;
  activeOutputRateHz?: number;
  activeOutputBitDepth?: number;
  supportedSampleRates?: number[];
  step100: number;
  currentDb: number;
  minDb: number;
  maxDb: number;
  resDb?: number;
}

export interface VesperAndroidBridgeApi {
  hasAudioPermission?: () => boolean;
  requestAudioPermission?: () => Promise<boolean> | boolean;
  scanAllDeviceAudio?: () => Promise<string | NativeAndroidTrackRecord[]> | string | NativeAndroidTrackRecord[];
  getConnectedUsbDacs?: () => Promise<string | NativeAndroidUsbDac[]> | string | NativeAndroidUsbDac[];
  updateMediaNotification?: (payloadJson: string) => void;
  setHardwareVolume?: (step100: number, vendorId: number, productId: number) => number;
  setHardwareVolumeExclusive?: (
    step100: number,
    vendorId: number,
    productId: number,
    exclusive: boolean
  ) => number;
  getHardwareVolume?: () => number;
  getUsbHardwareStatus?: () => string;
  setVolumeInterceptEnabled?: (enabled: boolean) => void;
  requestUsbHardwareAccess?: () => boolean;
  playNativeQueue?: (
    queueJson: string,
    startIndex: IntOrNum,
    startSec: number,
    speed: number,
    pureMode: boolean,
    bandGainsJson: string,
    repeatMode: string,
    shuffle: boolean
  ) => boolean;
  playNativeQueueFull?: (
    queueJson: string,
    startIndex: IntOrNum,
    startSec: number,
    speed: number,
    pureMode: boolean,
    bandGainsJson: string,
    repeatMode: string,
    shuffle: boolean,
    fullDspJson: string
  ) => boolean;
  controlNativePlayback?: (action: string, value: number, extraJson: string) => boolean;
  getNativePlaybackSnapshot?: () => string;
  getLiveAudioMeter?: (extraOffsetMs: number) => string;
  getAppVersionInfo?: () => string;
  downloadAndInstallApk?: (apkUrl: string, versionName: string) => boolean;
  openSystemAudioEffects?: () => boolean;
  getSystemAudioEffectsInfo?: () => string;
  savePosterImage?: (base64Png: string, fileName: StringOrStr) => string;
  sharePosterImage?: (base64Png: string, fileName: string, title: string, text: string) => boolean;
  setVolumeLongPressSkipEnabled?: (enabled: boolean) => void;
  saveLocalBackupFile?: (jsonContent: string, fileName: string) => string;
  saveAudioClipFile?: (base64Wav: string, fileName: string, asRingtone: boolean) => string;
  openSoundSettings?: () => boolean;
  syncSystemBars?: (bgHex: string, isLight: boolean) => void;
  fetchHttpsGetAsync?: (requestId: string, url: string) => void;
  saveTextDownloadFile?: (content: string, fileName: string, subFolder: string, mimeType: string) => string;
  shareTextFile?: (content: string, fileName: string, title: StringOrStr, mimeType: string) => boolean;
  engagePocketGuardLock?: () => boolean;
  releasePocketGuardLock?: () => void;
  getPocketGuardLockStatus?: () => string;
  openFingerprintLockSettings?: () => boolean;
  lockScreenNowOnly?: () => boolean;
  isIgnoringBatteryOptimizations?: () => boolean;
  requestIgnoreBatteryOptimizations?: () => boolean;
  embedMetadataInAudioFileAsync?: (requestId: string, trackIdOrUri: string, payloadJson: string) => void;
  requestBatchMediaWriteAsync?: (requestId: string, trackIdsJson: string) => void;
  syncTileState?: (payloadJson: string) => void;
  getDeviceBatteryStatus?: () => string;
}

type StringOrStr = string;

type IntOrNum = number;

export type PlatformScanMode = 'native-android-apk' | 'desktop-directory-picker' | 'mobile-web-picker';

export function getAndroidBridge(): VesperAndroidBridgeApi | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as { VesperAndroidBridge?: VesperAndroidBridgeApi };
  return win.VesperAndroidBridge ?? null;
}

export function isAndroidUserAgent(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent || '');
}

export function getPlatformScanMode(): PlatformScanMode {
  if (getAndroidBridge()) return 'native-android-apk';
  if (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  ) {
    return 'desktop-directory-picker';
  }
  return 'mobile-web-picker';
}

export function hasNativePlaybackEngine(): boolean {
  const bridge = getAndroidBridge();
  return Boolean(bridge?.playNativeQueueFull || bridge?.playNativeQueue);
}

export function isNativeAndroidMediaUri(uri: string | null | undefined): boolean {
  if (!uri) return false;
  return uri.includes('/vesper-media/') || uri.startsWith('content://');
}

export function checkNativeAudioPermission(): boolean | null {
  const bridge = getAndroidBridge();
  if (!bridge?.hasAudioPermission) return null;
  try {
    return Boolean(bridge.hasAudioPermission());
  } catch {
    return null;
  }
}

export async function requestNativeAudioPermission(): Promise<boolean> {
  const bridge = getAndroidBridge();
  if (!bridge?.requestAudioPermission) return false;
  try {
    if (bridge.hasAudioPermission?.()) return true;
    return await new Promise<boolean>((resolve) => {
      const win = window as unknown as {
        __vesperOnPermissionResult?: (granted: boolean) => void;
      };
      const timer = window.setTimeout(() => {
        delete win.__vesperOnPermissionResult;
        resolve(Boolean(bridge.hasAudioPermission?.()));
      }, 45000);

      win.__vesperOnPermissionResult = (granted: boolean) => {
        window.clearTimeout(timer);
        delete win.__vesperOnPermissionResult;
        resolve(Boolean(granted));
      };

      Promise.resolve(bridge.requestAudioPermission!())
        .then((immediate) => {
          if (immediate === true) {
            window.clearTimeout(timer);
            delete win.__vesperOnPermissionResult;
            resolve(true);
          }
        })
        .catch(() => {
          window.clearTimeout(timer);
          delete win.__vesperOnPermissionResult;
          resolve(false);
        });
    });
  } catch {
    return false;
  }
}

export async function scanAllNativeDeviceAudio(): Promise<Track[] | null> {
  const bridge = getAndroidBridge();
  if (!bridge?.scanAllDeviceAudio) return null;
  try {
    const raw = await bridge.scanAllDeviceAudio();
    const records: NativeAndroidTrackRecord[] =
      typeof raw === 'string' ? (JSON.parse(raw) as NativeAndroidTrackRecord[]) : raw;
    if (!Array.isArray(records)) return null;

    return records.map((r, i) => {
      const ext = r.fileName.split('.').pop()?.toUpperCase() || 'FLAC';
      const codec =
        ext === 'WAV' || ext === 'ALAC' || ext === 'DSD' || ext === 'OPUS' || ext === 'MP3' || ext === 'AAC'
          ? ext
          : ext === 'M4A'
          ? 'ALAC'
          : ext === 'DSF' || ext === 'DFF'
          ? 'DSD'
          : 'FLAC';
      return {
        id: r.id || `android-ms-${i}-${r.fileName}`,
        title: r.title || r.fileName,
        artist: r.artist || 'Unknown Artist',
        albumArtist: r.albumArtist || r.artist || 'Unknown Artist',
        album: r.album || 'Device Audio',
        genre: r.genre || 'Music',
        year: r.year || new Date().getFullYear(),
        trackNumber: r.trackNumber ?? i + 1,
        discNumber: r.discNumber ?? 1,
        durationSec: Math.max(1, r.durationSec || 180),
        codec,
        bitDepth: r.bitDepth ?? (codec === 'DSD' ? 1 : 16),
        sampleRateHz: r.sampleRateHz ?? 44100,
        bitrateKbps: r.bitrateKbps ?? 1411,
        channels: r.channels ?? 2,
        fileSizeBytes: r.fileSizeBytes || 0,
        replayGainTrackDb: 0,
        replayGainAlbumDb: 0,
        folderPath: r.folderPath.startsWith('/') ? r.folderPath : `/${r.folderPath}`,
        storageRoot: r.folderPath.toLowerCase().includes('sd') ? 'SD Card' : 'Internal Storage',
        fileName: r.fileName,
        artUrl: r.artUri ?? null,
        dominantColor: '#f59e0b',
        lrcLyrics: r.lrcLyrics ?? '',
        lyricsSource: r.lrcLyrics ? 'embedded' : 'none',
        playCount: 0,
        addedAt:
          typeof r.addedAt === 'number' && Number.isFinite(r.addedAt) && r.addedAt > 0
            ? r.addedAt
            : Math.max(1, Date.now() - i * 1000),
        lastPlayedPositionSec: 0,
        isLocalFile: true,
        objectUrl: r.uri,
      };
    });
  } catch {
    return null;
  }
}

export async function getNativeAndroidUsbDacs(): Promise<NativeAndroidUsbDac[]> {
  const bridge = getAndroidBridge();
  if (!bridge?.getConnectedUsbDacs) return [];
  try {
    const raw = await bridge.getConnectedUsbDacs();
    const list: NativeAndroidUsbDac[] =
      typeof raw === 'string' ? (JSON.parse(raw) as NativeAndroidUsbDac[]) : raw;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function setNativeHardwareVolume(
  step100: number,
  vendorId = 0,
  productId = 0,
  exclusive = true
): number | null {
  const bridge = getAndroidBridge();
  const clamped = Math.max(0, Math.min(100, Math.round(step100)));
  try {
    if (bridge?.setHardwareVolumeExclusive) {
      return bridge.setHardwareVolumeExclusive(clamped, vendorId || 0, productId || 0, Boolean(exclusive));
    }
    if (bridge?.setHardwareVolume) {
      return bridge.setHardwareVolume(clamped, vendorId || 0, productId || 0);
    }
    return null;
  } catch {
    return null;
  }
}

export function getNativeHardwareVolume(): number | null {
  const bridge = getAndroidBridge();
  if (!bridge?.getHardwareVolume) return null;
  try {
    return bridge.getHardwareVolume();
  } catch {
    return null;
  }
}

export function setNativeVolumeInterceptEnabled(enabled: boolean): void {
  const bridge = getAndroidBridge();
  if (!bridge?.setVolumeInterceptEnabled) return;
  try {
    bridge.setVolumeInterceptEnabled(Boolean(enabled));
  } catch {
    // Ignore native volume intercept sync errors
  }
}

export function getNativeUsbHardwareStatus(): NativeUsbHardwareStatus | null {
  const bridge = getAndroidBridge();
  if (!bridge?.getUsbHardwareStatus) return null;
  try {
    const raw = bridge.getUsbHardwareStatus();
    const parsed = JSON.parse(raw) as Partial<NativeUsbHardwareStatus>;
    return parsed && typeof parsed.usbConnected === 'boolean'
      ? {
          usbConnected: parsed.usbConnected,
          usbExclusive: Boolean(parsed.usbExclusive),
          uacHardwareActive: Boolean(parsed.uacHardwareActive),
          uacVolumeMode:
            parsed.uacVolumeMode === 'uac2-hardware' ||
            parsed.uacVolumeMode === 'uac1-hardware' ||
            parsed.uacVolumeMode === 'fixed-gain-os' ||
            parsed.uacVolumeMode === 'permission-needed' ||
            parsed.uacVolumeMode === 'none'
              ? parsed.uacVolumeMode
              : undefined,
          uacFeatureUnitId:
            typeof parsed.uacFeatureUnitId === 'number' ? parsed.uacFeatureUnitId : undefined,
          directUsbActive: Boolean(parsed.directUsbActive),
          hasUsbHostPermission:
            typeof parsed.hasUsbHostPermission === 'boolean' ? parsed.hasUsbHostPermission : undefined,
          bitPerfectMixerActive: Boolean(parsed.bitPerfectMixerActive),
          mixerModeLabel: typeof parsed.mixerModeLabel === 'string' ? parsed.mixerModeLabel : undefined,
          driverPath: typeof parsed.driverPath === 'string' ? parsed.driverPath : undefined,
          activeOutputRateHz:
            typeof parsed.activeOutputRateHz === 'number' ? parsed.activeOutputRateHz : undefined,
          activeOutputBitDepth:
            typeof parsed.activeOutputBitDepth === 'number' ? parsed.activeOutputBitDepth : undefined,
          supportedSampleRates: Array.isArray(parsed.supportedSampleRates)
            ? parsed.supportedSampleRates.filter((n): n is number => typeof n === 'number' && n > 0)
            : undefined,
          step100: typeof parsed.step100 === 'number' ? parsed.step100 : 70,
          currentDb: typeof parsed.currentDb === 'number' ? parsed.currentDb : -18,
          minDb: typeof parsed.minDb === 'number' ? parsed.minDb : -60,
          maxDb: typeof parsed.maxDb === 'number' ? parsed.maxDb : 0,
          resDb: typeof parsed.resDb === 'number' ? parsed.resDb : undefined,
        }
      : null;
  } catch {
    return null;
  }
}

export function requestNativeUsbHardwareAccess(): boolean {
  const bridge = getAndroidBridge();
  if (!bridge?.requestUsbHardwareAccess) return false;
  try {
    return Boolean(bridge.requestUsbHardwareAccess());
  } catch {
    return false;
  }
}

export function playNativeQueueOnAndroid(params: {
  queue: Track[];
  startIndex: number;
  startSec: number;
  speed: number;
  pureMode: boolean;
  bandGains: number[];
  repeatMode: string;
  shuffle: boolean;
  fullDsp?: Record<string, unknown>;
}): boolean {
  const bridge = getAndroidBridge();
  if ((!bridge?.playNativeQueueFull && !bridge?.playNativeQueue) || params.queue.length === 0) return false;
  try {
    const payload = params.queue
      .filter((t) => isNativeAndroidMediaUri(t.objectUrl))
      .map((t) => ({
        id: t.id,
        uri: t.objectUrl,
        title: t.title,
        artist: t.artist,
        album: t.album,
        artUrl: t.artUrl ?? '',
        specLine: `${t.codec} · ${t.codec === 'DSD' ? '1-bit' : `${t.bitDepth}bit`} · ${formatSampleRate(t.sampleRateHz)}`,
        durationSec: t.durationSec,
      }));
    if (payload.length === 0) return false;
    const startTrack = params.queue[params.startIndex];
    const mappedIndex = Math.max(
      0,
      payload.findIndex((item) => item.id === startTrack?.id)
    );
    if (bridge.playNativeQueueFull) {
      return Boolean(
        bridge.playNativeQueueFull(
          JSON.stringify(payload),
          mappedIndex,
          params.startSec,
          params.speed,
          params.pureMode,
          JSON.stringify(params.bandGains),
          params.repeatMode,
          params.shuffle,
          JSON.stringify(params.fullDsp ?? {})
        )
      );
    }
    return Boolean(
      bridge.playNativeQueue!(
        JSON.stringify(payload),
        mappedIndex,
        params.startSec,
        params.speed,
        params.pureMode,
        JSON.stringify(params.bandGains),
        params.repeatMode,
        params.shuffle
      )
    );
  } catch {
    return false;
  }
}

export function controlNativePlaybackOnAndroid(
  action: 'play' | 'pause' | 'toggle' | 'seek' | 'jump' | 'next' | 'prev' | 'speed' | 'dsp' | 'sleepfade' | 'stop',
  value = 0,
  extra?: Record<string, unknown>
): boolean {
  const bridge = getAndroidBridge();
  if (!bridge?.controlNativePlayback) return false;
  try {
    return Boolean(bridge.controlNativePlayback(action, value, extra ? JSON.stringify(extra) : '{}'));
  } catch {
    return false;
  }
}

export function getNativePlaybackSnapshot(): NativePlaybackSnapshot | null {
  const bridge = getAndroidBridge();
  if (!bridge?.getNativePlaybackSnapshot) return null;
  try {
    const raw = bridge.getNativePlaybackSnapshot();
    const parsed = JSON.parse(raw) as NativePlaybackSnapshot;
    return parsed && typeof parsed.nativeActive === 'boolean' ? parsed : null;
  } catch {
    return null;
  }
}

export function getNativeLiveAudioMeter(extraOffsetMs = 0): LiveAudioMeterSample | null {
  const bridge = getAndroidBridge();
  if (!bridge?.getLiveAudioMeter) return null;
  try {
    const safeOffset = Math.max(-150, Math.min(350, Math.round(Number(extraOffsetMs) || 0)));
    const raw = bridge.getLiveAudioMeter(safeOffset);
    const parsed = JSON.parse(raw) as Partial<LiveAudioMeterSample>;
    if (!parsed || typeof parsed.active !== 'boolean') return null;
    const clamp01 = (v: unknown) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
    return {
      active: parsed.active,
      rmsL: clamp01(parsed.rmsL),
      rmsR: clamp01(parsed.rmsR),
      peakL: clamp01(parsed.peakL),
      peakR: clamp01(parsed.peakR),
      bass: clamp01(parsed.bass),
      bassPeak: clamp01(parsed.bassPeak),
      vocal: clamp01(parsed.vocal),
      outputLatencyMs:
        typeof parsed.outputLatencyMs === 'number' && Number.isFinite(parsed.outputLatencyMs)
          ? Math.max(0, Math.round(parsed.outputLatencyMs))
          : 32,
    };
  } catch {
    return null;
  }
}

export function notifyNativePlaybackState(params: {
  track: Track | null;
  isPlaying: boolean;
  positionSec: number;
  liveLyricLine?: string | null;
  liveLyricsEnabled?: boolean;
  pureMode?: boolean;
  activeEqPresetId?: string;
  activeEqPresetName?: string;
  eqPresets?: { id: string; name: string; gains: number[] }[];
}): void {
  const bridge = getAndroidBridge();
  if (!bridge?.updateMediaNotification) return;
  try {
    bridge.updateMediaNotification(
      JSON.stringify({
        id: params.track?.id ?? null,
        title: params.track?.title ?? '',
        artist: params.track?.artist ?? '',
        album: params.track?.album ?? '',
        artUrl: params.track?.artUrl ?? null,
        specLine: params.track
          ? `${params.track.codec} · ${params.track.codec === 'DSD' ? '1-bit' : `${params.track.bitDepth}bit`} · ${formatSampleRate(params.track.sampleRateHz)}`
          : '',
        durationSec: params.track?.durationSec ?? 0,
        positionSec: params.positionSec,
        isPlaying: params.isPlaying,
        liveLyricLine: params.liveLyricLine ?? '',
        liveLyricsEnabled: params.liveLyricsEnabled ?? true,
        pureMode: params.pureMode,
        activeEqPresetId: params.activeEqPresetId,
        activeEqPresetName: params.activeEqPresetName,
        eqPresetsJson: params.eqPresets ? JSON.stringify(params.eqPresets) : undefined,
      })
    );
  } catch {
    // Ignore native bridge notification errors
  }
}

export function syncNativeTileState(params: {
  track: Track | null;
  isPlaying: boolean;
  liveLyricLine?: string | null;
  liveLyricsEnabled?: boolean;
  pureMode: boolean;
  activeEqPresetId: string;
  activeEqPresetName: string;
  eqPresets: { id: string; name: string; gains: number[] }[];
}): void {
  const bridge = getAndroidBridge();
  if (!bridge?.syncTileState) return;
  try {
    bridge.syncTileState(
      JSON.stringify({
        id: params.track?.id ?? null,
        title: params.track?.title ?? '',
        artist: params.track?.artist ?? '',
        isPlaying: params.isPlaying,
        liveLyricLine: params.liveLyricLine ?? '',
        liveLyricsEnabled: params.liveLyricsEnabled ?? true,
        pureMode: params.pureMode,
        activeEqPresetId: params.activeEqPresetId,
        activeEqPresetName: params.activeEqPresetName,
        eqPresetsJson: JSON.stringify(params.eqPresets),
      })
    );
  } catch {
    // Ignore native Quick Settings tile bridge errors
  }
}

export interface NativeAppVersionPayload {
  versionName: string;
  versionCode: number;
  packageName: string;
}

export function getNativeAppVersionInfo(): NativeAppVersionPayload | null {
  const bridge = getAndroidBridge();
  if (!bridge?.getAppVersionInfo) return null;
  try {
    const raw = bridge.getAppVersionInfo();
    const parsed = JSON.parse(raw) as Partial<NativeAppVersionPayload>;
    if (typeof parsed.versionName === 'string' && typeof parsed.versionCode === 'number') {
      return {
        versionName: parsed.versionName,
        versionCode: parsed.versionCode,
        packageName: parsed.packageName || 'com.vesper.hifi',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function triggerNativeApkUpdate(apkUrl: string, versionName: string): boolean {
  const bridge = getAndroidBridge();
  if (!bridge?.downloadAndInstallApk) return false;
  try {
    return Boolean(bridge.downloadAndInstallApk(apkUrl, versionName));
  } catch {
    return false;
  }
}

export interface SystemAudioEffectsInfo {
  supported: boolean;
  panelTitle: string;
  packageName: string;
  isNativeEffectPanel: boolean;
  manufacturer: string;
}

export function getSystemAudioEffectsInfo(): SystemAudioEffectsInfo | null {
  const bridge = getAndroidBridge();
  if (!bridge?.getSystemAudioEffectsInfo) return null;
  try {
    const raw = bridge.getSystemAudioEffectsInfo();
    const parsed = JSON.parse(raw) as Partial<SystemAudioEffectsInfo>;
    if (typeof parsed.supported === 'boolean' && typeof parsed.panelTitle === 'string') {
      return {
        supported: parsed.supported,
        panelTitle: parsed.panelTitle,
        packageName: typeof parsed.packageName === 'string' ? parsed.packageName : '',
        isNativeEffectPanel: Boolean(parsed.isNativeEffectPanel),
        manufacturer: typeof parsed.manufacturer === 'string' ? parsed.manufacturer : '',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function openSystemAudioEffectsPanel(): boolean {
  const bridge = getAndroidBridge();
  if (!bridge?.openSystemAudioEffects) return false;
  try {
    return Boolean(bridge.openSystemAudioEffects());
  } catch {
    return false;
  }
}

export function hasNativePosterBridge(): boolean {
  const bridge = getAndroidBridge();
  return Boolean(bridge?.savePosterImage || bridge?.sharePosterImage);
}

export function saveNativePosterImage(
  base64Png: string,
  fileName: string
): { ok: boolean; location?: string; error?: string } | null {
  const bridge = getAndroidBridge();
  if (!bridge?.savePosterImage) return null;
  try {
    const raw = bridge.savePosterImage(base64Png, fileName);
    const parsed = JSON.parse(raw) as { ok?: boolean; location?: string; error?: string };
    return {
      ok: Boolean(parsed.ok),
      location: typeof parsed.location === 'string' ? parsed.location : undefined,
      error: typeof parsed.error === 'string' ? parsed.error : undefined,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Native save failed' };
  }
}

export function shareNativePosterImage(params: {
  base64Png: string;
  fileName: string;
  title: string;
  text: string;
}): boolean | null {
  const bridge = getAndroidBridge();
  if (!bridge?.sharePosterImage) return null;
  try {
    return Boolean(bridge.sharePosterImage(params.base64Png, params.fileName, params.title, params.text));
  } catch {
    return false;
  }
}

export function syncNativeVolumeLongPressSkip(enabled: boolean): void {
  const bridge = getAndroidBridge();
  if (!bridge?.setVolumeLongPressSkipEnabled) return;
  try {
    bridge.setVolumeLongPressSkipEnabled(enabled);
  } catch {
    // Ignore bridge error
  }
}

export function saveNativeLocalBackup(
  jsonContent: string,
  fileName: string
): { ok: boolean; location?: string; error?: string } | null {
  const bridge = getAndroidBridge();
  if (!bridge?.saveLocalBackupFile) return null;
  try {
    const raw = bridge.saveLocalBackupFile(jsonContent, fileName);
    const parsed = JSON.parse(raw) as { ok?: boolean; location?: string; error?: string };
    return {
      ok: Boolean(parsed.ok),
      location: typeof parsed.location === 'string' ? parsed.location : undefined,
      error: typeof parsed.error === 'string' ? parsed.error : undefined,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Native backup save failed' };
  }
}

export function saveNativeAudioClip(
  base64Wav: string,
  fileName: string,
  asRingtone: boolean
): { ok: boolean; location?: string; error?: string } | null {
  const bridge = getAndroidBridge();
  if (!bridge?.saveAudioClipFile) return null;
  try {
    const raw = bridge.saveAudioClipFile(base64Wav, fileName, asRingtone);
    const parsed = JSON.parse(raw) as { ok?: boolean; location?: string; error?: string };
    return {
      ok: Boolean(parsed.ok),
      location: typeof parsed.location === 'string' ? parsed.location : undefined,
      error: typeof parsed.error === 'string' ? parsed.error : undefined,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Native audio save failed' };
  }
}

export function openNativeSoundSettings(): boolean {
  const bridge = getAndroidBridge();
  if (!bridge?.openSoundSettings) return false;
  try {
    return Boolean(bridge.openSoundSettings());
  } catch {
    return false;
  }
}

export function syncSystemBarsToAndroid(bgHex: string, isLight: boolean): void {
  const bridge = getAndroidBridge();
  if (!bridge?.syncSystemBars) return;
  try {
    bridge.syncSystemBars(bgHex, isLight);
  } catch {
    // Ignore bridge error
  }
}

const nativeHttpWaiters = new Map<
  string,
  { resolve: (val: { ok: boolean; status: number; text: string }) => void; timer: number }
>();

let nativeHttpSeq = 0;

export async function fetchHttpsTextCompat(
  url: string,
  timeoutMs = 9500
): Promise<{ ok: boolean; status: number; text: string }> {
  const bridge = getAndroidBridge();
  if (bridge?.fetchHttpsGetAsync && typeof window !== 'undefined') {
    const win = window as unknown as {
      __vesperNativeHttpCallback?: (id: string, status: number, body: string) => void;
    };
    if (!win.__vesperNativeHttpCallback) {
      win.__vesperNativeHttpCallback = (id: string, status: number, body: string) => {
        const entry = nativeHttpWaiters.get(id);
        if (!entry) return;
        nativeHttpWaiters.delete(id);
        window.clearTimeout(entry.timer);
        entry.resolve({
          ok: status >= 200 && status < 300,
          status,
          text: typeof body === 'string' ? body : '',
        });
      };
    }

    return new Promise((resolve) => {
      const reqId = `req_${Date.now()}_${++nativeHttpSeq}`;
      const timer = window.setTimeout(() => {
        nativeHttpWaiters.delete(reqId);
        resolve({ ok: false, status: 0, text: '' });
      }, timeoutMs);
      nativeHttpWaiters.set(reqId, { resolve, timer });
      try {
        bridge.fetchHttpsGetAsync!(reqId, url);
      } catch {
        nativeHttpWaiters.delete(reqId);
        window.clearTimeout(timer);
        resolve({ ok: false, status: 0, text: '' });
      }
    });
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : null;

  try {
    const res = await fetch(url, {
      signal: controller?.signal,
      headers: { Accept: 'application/json, text/plain, */*' },
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  } catch {
    return { ok: false, status: 0, text: '' };
  } finally {
    if (timer !== null && typeof window !== 'undefined') {
      window.clearTimeout(timer);
    }
  }
}

export function hasNativeTextDownloadBridge(): boolean {
  const bridge = getAndroidBridge();
  return Boolean(bridge?.saveTextDownloadFile);
}

export function saveNativeTextFile(params: {
  content: string;
  fileName: string;
  subFolder: string;
  mimeType: string;
}): { ok: boolean; location?: string; error?: string } | null {
  const bridge = getAndroidBridge();
  if (!bridge?.saveTextDownloadFile) return null;
  try {
    const raw = bridge.saveTextDownloadFile(
      params.content,
      params.fileName,
      params.subFolder,
      params.mimeType
    );
    const parsed = JSON.parse(raw) as { ok?: boolean; location?: string; error?: string };
    return {
      ok: Boolean(parsed.ok),
      location: typeof parsed.location === 'string' ? parsed.location : undefined,
      error: typeof parsed.error === 'string' ? parsed.error : undefined,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Native file save failed' };
  }
}

export function shareNativeTextFile(params: {
  content: string;
  fileName: string;
  title: string;
  mimeType: string;
}): boolean | null {
  const bridge = getAndroidBridge();
  if (!bridge?.shareTextFile) return null;
  try {
    return Boolean(
      bridge.shareTextFile(params.content, params.fileName, params.title, params.mimeType)
    );
  } catch {
    return false;
  }
}

export function engageNativePocketGuardLock(): boolean {
  const bridge = getAndroidBridge();
  if (!bridge?.engagePocketGuardLock) return false;
  try {
    return Boolean(bridge.engagePocketGuardLock());
  } catch {
    return false;
  }
}

export function releaseNativePocketGuardLock(): void {
  const bridge = getAndroidBridge();
  if (!bridge?.releasePocketGuardLock) return;
  try {
    bridge.releasePocketGuardLock();
  } catch {
    // Ignore bridge error
  }
}

export interface PocketGuardLockStatus {
  mode: 'fingerprint' | 'overlay' | 'admin-legacy';
  accessibilityEnabled: boolean;
  accessibilityReady: boolean;
  accessibilityReconnecting?: boolean;
  deviceAdminActive: boolean;
  supportsFingerprintLock: boolean;
}

export function getNativePocketGuardLockStatus(): PocketGuardLockStatus | null {
  const bridge = getAndroidBridge();
  if (!bridge?.getPocketGuardLockStatus) return null;
  try {
    const raw = bridge.getPocketGuardLockStatus();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PocketGuardLockStatus>;
    return {
      mode:
        parsed.mode === 'fingerprint' || parsed.mode === 'admin-legacy'
          ? parsed.mode
          : 'overlay',
      accessibilityEnabled: Boolean(parsed.accessibilityEnabled),
      accessibilityReady: Boolean(parsed.accessibilityReady),
      accessibilityReconnecting: Boolean(parsed.accessibilityReconnecting),
      deviceAdminActive: Boolean(parsed.deviceAdminActive),
      supportsFingerprintLock: Boolean(parsed.supportsFingerprintLock),
    };
  } catch {
    return null;
  }
}

export function openNativeFingerprintLockSettings(): boolean {
  const bridge = getAndroidBridge();
  if (!bridge?.openFingerprintLockSettings) return false;
  try {
    return Boolean(bridge.openFingerprintLockSettings());
  } catch {
    return false;
  }
}

export function lockScreenNowViaNative(): boolean {
  const bridge = getAndroidBridge();
  if (!bridge?.lockScreenNowOnly) return false;
  try {
    return Boolean(bridge.lockScreenNowOnly());
  } catch {
    return false;
  }
}

export function isNativeBatteryOptimizationIgnored(): boolean | null {
  const bridge = getAndroidBridge();
  if (!bridge?.isIgnoringBatteryOptimizations) return null;
  try {
    return Boolean(bridge.isIgnoringBatteryOptimizations());
  } catch {
    return null;
  }
}

export function requestNativeIgnoreBatteryOptimizations(): boolean {
  const bridge = getAndroidBridge();
  if (!bridge?.requestIgnoreBatteryOptimizations) return false;
  try {
    return Boolean(bridge.requestIgnoreBatteryOptimizations());
  } catch {
    return false;
  }
}

export interface DeviceBatteryStatus {
  percent: number;
  charging: boolean;
}

export function getNativeDeviceBatteryStatus(): DeviceBatteryStatus | null {
  const bridge = getAndroidBridge();
  if (!bridge?.getDeviceBatteryStatus) return null;
  try {
    const raw = bridge.getDeviceBatteryStatus();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DeviceBatteryStatus>;
    const pct = Number(parsed.percent);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null;
    return {
      percent: Math.round(pct),
      charging: Boolean(parsed.charging),
    };
  } catch {
    return null;
  }
}

export interface NativeEmbedTagsPayload {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  year?: number;
  lyrics?: string;
  artBase64?: string;
  artMime?: string;
  artUrl?: string;
}

export interface NativeEmbedTagsResponse {
  ok: boolean;
  format?: string;
  writtenToDisk?: boolean;
  artUrl?: string;
  error?: string;
}

const nativeEmbedWaiters = new Map<
  string,
  { resolve: (res: NativeEmbedTagsResponse) => void; timer: number }
>();

const nativeBatchWriteWaiters = new Map<
  string,
  { resolve: (granted: boolean) => void; timer: number }
>();

let nativeEmbedSeq = 0;

export function hasNativeAudioTagEmbedBridge(): boolean {
  const bridge = getAndroidBridge();
  return Boolean(bridge?.embedMetadataInAudioFileAsync);
}

export async function embedMetadataInAndroidAudioFile(
  trackIdOrUri: string,
  payload: NativeEmbedTagsPayload,
  timeoutMs = 90000
): Promise<NativeEmbedTagsResponse> {
  const bridge = getAndroidBridge();
  if (!bridge?.embedMetadataInAudioFileAsync || typeof window === 'undefined') {
    return { ok: false, error: 'Native audio tag embedder unavailable.' };
  }
  const win = window as unknown as {
    __vesperOnEmbedTagsResult?: (requestId: string, resultJson: string) => void;
  };
  if (!win.__vesperOnEmbedTagsResult) {
    win.__vesperOnEmbedTagsResult = (requestId: string, resultJson: string) => {
      const entry = nativeEmbedWaiters.get(requestId);
      if (!entry) return;
      nativeEmbedWaiters.delete(requestId);
      window.clearTimeout(entry.timer);
      try {
        const parsed = JSON.parse(resultJson) as NativeEmbedTagsResponse;
        entry.resolve({
          ok: Boolean(parsed.ok),
          format: parsed.format,
          writtenToDisk: parsed.writtenToDisk,
          artUrl: parsed.artUrl,
          error: parsed.error,
        });
      } catch {
        entry.resolve({ ok: false, error: 'Invalid response from native file tagger.' });
      }
    };
  }

  return new Promise((resolve) => {
    const reqId = `embed_${Date.now()}_${++nativeEmbedSeq}`;
    const timer = window.setTimeout(() => {
      nativeEmbedWaiters.delete(reqId);
      resolve({ ok: false, error: 'Timed out waiting to embed file metadata.' });
    }, timeoutMs);
    nativeEmbedWaiters.set(reqId, { resolve, timer });
    try {
      bridge.embedMetadataInAudioFileAsync!(reqId, trackIdOrUri, JSON.stringify(payload));
    } catch (err) {
      nativeEmbedWaiters.delete(reqId);
      window.clearTimeout(timer);
      resolve({ ok: false, error: err instanceof Error ? err.message : 'Native call failed.' });
    }
  });
}

export async function requestAndroidBatchMediaWritePermission(
  trackIdsOrUris: string[],
  timeoutMs = 60000
): Promise<boolean> {
  const bridge = getAndroidBridge();
  if (!bridge?.requestBatchMediaWriteAsync || typeof window === 'undefined' || trackIdsOrUris.length === 0) {
    return false;
  }
  const win = window as unknown as {
    __vesperOnBatchWritePermissionResult?: (requestId: string, granted: boolean) => void;
  };
  if (!win.__vesperOnBatchWritePermissionResult) {
    win.__vesperOnBatchWritePermissionResult = (requestId: string, granted: boolean) => {
      const entry = nativeBatchWriteWaiters.get(requestId);
      if (!entry) return;
      nativeBatchWriteWaiters.delete(requestId);
      window.clearTimeout(entry.timer);
      entry.resolve(Boolean(granted));
    };
  }

  return new Promise((resolve) => {
    const reqId = `batchwrite_${Date.now()}_${++nativeEmbedSeq}`;
    const timer = window.setTimeout(() => {
      nativeBatchWriteWaiters.delete(reqId);
      resolve(false);
    }, timeoutMs);
    nativeBatchWriteWaiters.set(reqId, { resolve, timer });
    try {
      bridge.requestBatchMediaWriteAsync!(reqId, JSON.stringify(trackIdsOrUris));
    } catch {
      nativeBatchWriteWaiters.delete(reqId);
      window.clearTimeout(timer);
      resolve(false);
    }
  });
}



