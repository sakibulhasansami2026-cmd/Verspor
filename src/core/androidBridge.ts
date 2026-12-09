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
  artUri?: string;
  lrcLyrics?: string;
}

export interface NativeAndroidUsbDac {
  id: string;
  modelName: string;
  manufacturer?: string;
  vendorId?: number;
  productId?: number;
  maxSampleRateHz?: number;
  supportsNativeDsd?: boolean;
  supportsDsdDop?: boolean;
  hasHardwareVolume?: boolean;
}

export interface VesperAndroidBridgeApi {
  hasAudioPermission?: () => boolean;
  requestAudioPermission?: () => Promise<boolean> | boolean;
  scanAllDeviceAudio?: () => Promise<string | NativeAndroidTrackRecord[]> | string | NativeAndroidTrackRecord[];
  getConnectedUsbDacs?: () => Promise<string | NativeAndroidUsbDac[]> | string | NativeAndroidUsbDac[];
  updateMediaNotification?: (payloadJson: string) => void;
}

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
        addedAt: Date.now(),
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

export function notifyNativePlaybackState(params: {
  track: Track | null;
  isPlaying: boolean;
  positionSec: number;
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
        durationSec: params.track?.durationSec ?? 0,
        positionSec: params.positionSec,
        isPlaying: params.isPlaying,
      })
    );
  } catch {
    // Ignore native bridge notification errors
  }
}
