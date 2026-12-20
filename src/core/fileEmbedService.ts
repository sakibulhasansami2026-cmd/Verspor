import {
  embedMetadataInAndroidAudioFile,
  hasNativeAudioTagEmbedBridge,
  requestAndroidBatchMediaWritePermission,
} from './androidBridge';
import { writeAudioBytesToDesktopHandle } from './folderHandles';
import { updateCachedLocalTrackBinary } from './localLibraryDb';
import {
  embedTagsInAudioBytes,
  isPermanentFileEmbedSupported,
  normalizeImageMime,
} from './tagWriter';
import type { Track } from './types';

export interface PermanentEmbedInput {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  year?: number;
  lyrics?: string;
  artFile?: File | null;
  artDataUrl?: string | null;
  artRemoteUrl?: string | null;
}

export interface PermanentEmbedOutcome {
  ok: boolean;
  mode: 'android-mediastore' | 'desktop-handle' | 'download-copy' | 'app-only';
  writtenToDisk: boolean;
  updatedObjectUrl?: string;
  updatedArtUrl?: string | null;
  message: string;
  error?: string;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const sub = bytes.subarray(i, Math.min(i + chunk, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

function base64DataUrlToBytes(dataUrl: string): { bytes: Uint8Array; mime: string } | null {
  const idx = dataUrl.indexOf('base64,');
  if (idx < 0) return null;
  const header = dataUrl.slice(0, idx);
  const mimeMatch = header.match(/data:([^;]+);/);
  const mime = mimeMatch?.[1] || 'image/jpeg';
  const raw = atob(dataUrl.slice(idx + 7));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return { bytes: out, mime };
}

async function normalizeImageBlobToJpegOrPng(
  blob: Blob
): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const raw = new Uint8Array(await blob.arrayBuffer());
  if (raw.length === 0) return null;
  const isPng =
    raw.length >= 8 && raw[0] === 0x89 && raw[1] === 0x50 && raw[2] === 0x4e && raw[3] === 0x47;
  const isJpeg = raw.length >= 3 && raw[0] === 0xff && raw[1] === 0xd8 && raw[2] === 0xff;
  if ((isPng || isJpeg) && raw.length <= 5 * 1024 * 1024) {
    return { bytes: raw, mime: isPng ? 'image/png' : 'image/jpeg' };
  }

  // Transcode WebP/oversized image cleanly via offscreen canvas to JPEG (never alters audio)
  if (typeof document === 'undefined') {
    return { bytes: raw, mime: normalizeImageMime(raw, blob.type) };
  }
  try {
    const objUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode error'));
        el.src = objUrl;
      });
      const maxSide = 1200;
      const scale =
        img.naturalWidth > maxSide || img.naturalHeight > maxSide
          ? maxSide / Math.max(img.naturalWidth, img.naturalHeight)
          : 1;
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return { bytes: raw, mime: normalizeImageMime(raw, blob.type) };
      ctx.drawImage(img, 0, 0, w, h);
      const jpegBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92)
      );
      if (!jpegBlob) return { bytes: raw, mime: normalizeImageMime(raw, blob.type) };
      return { bytes: new Uint8Array(await jpegBlob.arrayBuffer()), mime: 'image/jpeg' };
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  } catch {
    return { bytes: raw, mime: normalizeImageMime(raw, blob.type) };
  }
}

export async function prepareBatchEmbedPermissions(tracks: Track[]): Promise<boolean> {
  if (!hasNativeAudioTagEmbedBridge()) return true;
  const androidIds = tracks
    .filter(
      (t) =>
        isPermanentFileEmbedSupported(t.fileName || t.codec) &&
        (t.id.startsWith('android-ms-') || Boolean(t.objectUrl?.includes('/vesper-media/')))
    )
    .map((t) => t.objectUrl || t.id);
  if (androidIds.length === 0) return true;
  return requestAndroidBatchMediaWritePermission(androidIds);
}

export function triggerTaggedAudioDownload(fileName: string, blob: Blob): void {
  if (typeof document === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function embedMetadataPermanentlyInTrack(
  track: Track,
  input: PermanentEmbedInput,
  options?: { allowDownloadFallback?: boolean }
): Promise<PermanentEmbedOutcome> {
  if (!isPermanentFileEmbedSupported(track.fileName || track.codec)) {
    return {
      ok: false,
      mode: 'app-only',
      writtenToDisk: false,
      message: `Format "${track.codec}" does not support direct file tag writing; changes saved inside Verspor library only.`,
      error: 'Unsupported codec for permanent file write',
    };
  }

  // 1. Native Android APK MediaStore path (streaming Kotlin AudioTagWriter + OS write confirmation)
  const isAndroidMediaTrack =
    hasNativeAudioTagEmbedBridge() &&
    (track.id.startsWith('android-ms-') ||
      Boolean(track.objectUrl?.includes('/vesper-media/')) ||
      Boolean(track.objectUrl?.startsWith('content://')));

  if (isAndroidMediaTrack) {
    let artBase64: string | undefined;
    let artMime: string | undefined;
    let artUrl: string | undefined;

    if (input.artFile) {
      const normalized = await normalizeImageBlobToJpegOrPng(input.artFile);
      if (normalized) {
        artBase64 = uint8ToBase64(normalized.bytes);
        artMime = normalized.mime;
      }
    } else if (input.artDataUrl) {
      const parsed = base64DataUrlToBytes(input.artDataUrl);
      if (parsed) {
        const normalized = await normalizeImageBlobToJpegOrPng(
          new Blob([new Uint8Array(parsed.bytes)], { type: parsed.mime })
        );
        if (normalized) {
          artBase64 = uint8ToBase64(normalized.bytes);
          artMime = normalized.mime;
        }
      }
    } else if (input.artRemoteUrl && input.artRemoteUrl.startsWith('https://')) {
      artUrl = input.artRemoteUrl;
    }

    const res = await embedMetadataInAndroidAudioFile(track.objectUrl || track.id, {
      title: input.title,
      artist: input.artist,
      album: input.album,
      genre: input.genre,
      year: input.year,
      lyrics: input.lyrics,
      artBase64,
      artMime,
      artUrl,
    });

    if (!res.ok) {
      return {
        ok: false,
        mode: 'android-mediastore',
        writtenToDisk: false,
        message: res.error || 'Could not write tags into device audio file.',
        error: res.error,
      };
    }

    const localArtPreview =
      input.artFile
        ? URL.createObjectURL(input.artFile)
        : input.artDataUrl || res.artUrl || input.artRemoteUrl || undefined;

    return {
      ok: true,
      mode: 'android-mediastore',
      writtenToDisk: true,
      updatedArtUrl: localArtPreview,
      message: `Permanently embedded into ${track.fileName} (${(res.format || track.codec).toUpperCase()})`,
    };
  }

  // 2. Desktop / Web Audio File path via pure TypeScript tagWriter + FileSystemFileHandle
  if (!track.objectUrl) {
    return {
      ok: false,
      mode: 'app-only',
      writtenToDisk: false,
      message: 'Original audio binary stream is unavailable in this browser session.',
      error: 'Missing local objectUrl',
    };
  }

  let audioBytes: Uint8Array;
  try {
    const resp = await fetch(track.objectUrl);
    if (!resp.ok) throw new Error('Unable to read local audio file');
    audioBytes = new Uint8Array(await resp.arrayBuffer());
  } catch (err) {
    return {
      ok: false,
      mode: 'app-only',
      writtenToDisk: false,
      message: err instanceof Error ? err.message : 'Unable to read audio file bytes.',
      error: 'Audio read failed',
    };
  }

  let artworkBytes: Uint8Array | undefined;
  let artworkMime: string | undefined;
  let artBlobForCache: Blob | null = null;

  if (input.artFile) {
    const norm = await normalizeImageBlobToJpegOrPng(input.artFile);
    if (norm) {
      artworkBytes = norm.bytes;
      artworkMime = norm.mime;
      artBlobForCache = new Blob([new Uint8Array(norm.bytes)], { type: norm.mime });
    }
  } else if (input.artDataUrl) {
    const parsed = base64DataUrlToBytes(input.artDataUrl);
    if (parsed) {
      const norm = await normalizeImageBlobToJpegOrPng(
        new Blob([new Uint8Array(parsed.bytes)], { type: parsed.mime })
      );
      if (norm) {
        artworkBytes = norm.bytes;
        artworkMime = norm.mime;
        artBlobForCache = new Blob([new Uint8Array(norm.bytes)], { type: norm.mime });
      }
    }
  } else if (input.artRemoteUrl && input.artRemoteUrl.startsWith('https://')) {
    try {
      const imgResp = await fetch(input.artRemoteUrl);
      if (imgResp.ok) {
        const norm = await normalizeImageBlobToJpegOrPng(await imgResp.blob());
        if (norm) {
          artworkBytes = norm.bytes;
          artworkMime = norm.mime;
          artBlobForCache = new Blob([new Uint8Array(norm.bytes)], { type: norm.mime });
        }
      }
    } catch {
      // Ignore CORS-blocked remote artwork in pure browser mode; still embed text + lyrics
    }
  }

  const writeResult = embedTagsInAudioBytes(audioBytes, track.fileName, {
    title: input.title,
    artist: input.artist,
    album: input.album,
    genre: input.genre,
    year: input.year,
    lyrics: input.lyrics,
    artworkBytes,
    artworkMime,
  });

  if (!writeResult.ok || !writeResult.bytes) {
    return {
      ok: false,
      mode: 'app-only',
      writtenToDisk: false,
      message: writeResult.error || 'Could not serialize audio tags.',
      error: writeResult.error,
    };
  }

  const outBytesCopy = new Uint8Array(writeResult.bytes.byteLength);
  outBytesCopy.set(writeResult.bytes);
  const updatedAudioBlob = new Blob([outBytesCopy], {
    type:
      writeResult.format === 'flac'
        ? 'audio/flac'
        : writeResult.format === 'mp3'
        ? 'audio/mpeg'
        : 'audio/mp4',
  });
  const nextObjectUrl = URL.createObjectURL(updatedAudioBlob);
  const nextArtUrl = artBlobForCache
    ? URL.createObjectURL(artBlobForCache)
    : input.artRemoteUrl || undefined;

  const updatedMeta: Track = {
    ...track,
    title: input.title?.trim() || track.title,
    artist: input.artist?.trim() || track.artist,
    album: input.album?.trim() || track.album,
    genre: input.genre?.trim() || track.genre,
    year: input.year ?? track.year,
    lrcLyrics: input.lyrics !== undefined ? input.lyrics : track.lrcLyrics,
    lyricsSource: input.lyrics ? 'embedded' : track.lyricsSource,
    fileSizeBytes: outBytesCopy.byteLength,
  };

  await updateCachedLocalTrackBinary(updatedMeta, updatedAudioBlob, artBlobForCache);

  const diskRes = await writeAudioBytesToDesktopHandle(
    track.folderPath,
    track.fileName,
    outBytesCopy
  );

  if (diskRes.written) {
    return {
      ok: true,
      mode: 'desktop-handle',
      writtenToDisk: true,
      updatedObjectUrl: nextObjectUrl,
      updatedArtUrl: nextArtUrl,
      message: `Permanently written into ${track.fileName} on disk.`,
    };
  }

  if (options?.allowDownloadFallback !== false) {
    triggerTaggedAudioDownload(track.fileName, updatedAudioBlob);
    return {
      ok: true,
      mode: 'download-copy',
      writtenToDisk: false,
      updatedObjectUrl: nextObjectUrl,
      updatedArtUrl: nextArtUrl,
      message: `Downloaded updated ${track.fileName} with embedded tags/lyrics/art.`,
    };
  }

  return {
    ok: true,
    mode: 'app-only',
    writtenToDisk: false,
    updatedObjectUrl: nextObjectUrl,
    updatedArtUrl: nextArtUrl,
    message: `Saved inside Verspor library cache (re-grant folder access to overwrite original file on disk).`,
  };
}
