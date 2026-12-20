import type { ScannedFileEntry } from './folderHandles';
import { inferCodecFromFilename } from './libraryEngine';
import { saveLocalTracksToCache } from './localLibraryDb';
import {
  classifyLyricsText,
  extractAudioTagsFromFile,
  readLyricsTextFromFile,
} from './tagParser';
import type { LyricsSource, Track } from './types';

export interface LocalScanProgress {
  phase: 'reading' | 'caching';
  completed: number;
  total: number;
  currentFileName?: string;
}

export interface LocalScanOptions {
  onProgress?: (progress: LocalScanProgress) => void;
  signal?: AbortSignal;
  concurrency?: number;
  skipCache?: boolean;
}

const SUPPORTED_AUDIO_EXTENSIONS = new Set([
  'flac',
  'wav',
  'mp3',
  'ogg',
  'opus',
  'm4a',
  'aac',
  'aiff',
  'dsf',
  'dff',
]);

function stripExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx > 0 ? fileName.slice(0, idx) : fileName;
}

function sanitizeSegment(raw: string, fallback: string): string {
  const clean = raw.replace(/[\\/:*?"<>|]+/g, ' ').trim();
  return clean || fallback;
}

function getFolderAndBase(relPath: string, fallbackName: string): {
  folderSegments: string;
  hasExplicitDirectory: boolean;
  fileName: string;
  sidecarKey: string;
} {
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = normalized.split('/').filter(Boolean);
  const fileName = parts[parts.length - 1] || fallbackName;
  const hasExplicitDirectory = parts.length > 1;
  const folderSegments = hasExplicitDirectory ? parts.slice(0, -1).join('/') : '';
  const baseName = stripExtension(fileName).toLowerCase();
  const sidecarKey = `${folderSegments.toLowerCase()}::${baseName}`;
  return { folderSegments, hasExplicitDirectory, fileName, sidecarKey };
}

const SUPPORTED_COVER_STEMS = new Set(['cover', 'folder', 'front', 'album', 'albumart', 'artwork']);
const SUPPORTED_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp']);

export async function scanLocalEntries(
  entries: ScannedFileEntry[],
  options?: LocalScanOptions
): Promise<Track[]> {
  const lrcSidecars = new Map<string, File>();
  const lrcByFileStem = new Map<string, File>();
  const folderCovers = new Map<string, File>();
  const audioEntries: ScannedFileEntry[] = [];

  for (const entry of entries) {
    const ext = entry.file.name.split('.').pop()?.toLowerCase() ?? '';
    if (ext === 'lrc') {
      const { sidecarKey, fileName } = getFolderAndBase(entry.relativePath, entry.file.name);
      lrcSidecars.set(sidecarKey, entry.file);
      lrcByFileStem.set(stripExtension(fileName).toLowerCase(), entry.file);
    } else if (SUPPORTED_IMAGE_EXTENSIONS.has(ext)) {
      const { folderSegments, fileName } = getFolderAndBase(entry.relativePath, entry.file.name);
      const stem = stripExtension(fileName).toLowerCase();
      const key = folderSegments.toLowerCase();
      if (SUPPORTED_COVER_STEMS.has(stem) || !folderCovers.has(key)) {
        folderCovers.set(key, entry.file);
      }
    } else if (SUPPORTED_AUDIO_EXTENSIONS.has(ext)) {
      audioEntries.push(entry);
    }
  }

  const total = audioEntries.length;
  if (total === 0) return [];

  const results: Track[] = new Array(total);
  const cacheBatch: { track: Track; audioFile: File; artBlob: Blob | null }[] = new Array(total);
  const stamp = Date.now();
  const concurrency = Math.max(1, Math.min(8, options?.concurrency ?? 4));
  let completed = 0;

  const processOne = async (index: number): Promise<void> => {
    const { file, relativePath } = audioEntries[index];
    const { folderSegments, hasExplicitDirectory, fileName, sidecarKey } = getFolderAndBase(
      relativePath,
      file.name
    );

    const codec = inferCodecFromFilename(fileName);
    const extracted = await extractAudioTagsFromFile(file);

    const sampleRateHz = extracted.sampleRateHz ?? (codec === 'FLAC' ? 44100 : 48000);
    const bitDepth: 16 | 24 | 32 | 1 =
      extracted.bitDepth ?? (codec === 'DSD' ? 1 : 16);
    const durationSec = extracted.durationSec ?? 210;

    // Pair sidecar .lrc file (directory-exact first, then stem fallback for flat multi-file Android picks)
    let lrcLyrics = extracted.lrcLyrics ?? '';
    let plainLyrics = extracted.plainLyrics;
    let lyricsSource: LyricsSource = lrcLyrics || plainLyrics ? 'embedded' : 'none';

    const sidecarFile =
      lrcSidecars.get(sidecarKey) ?? lrcByFileStem.get(stripExtension(fileName).toLowerCase());
    if (sidecarFile) {
      try {
        const sidecarText = await readLyricsTextFromFile(sidecarFile);
        const classified = classifyLyricsText(sidecarText);
        if (classified.lrcLyrics) {
          lrcLyrics = classified.lrcLyrics;
          lyricsSource = 'sidecar-lrc';
        } else if (classified.plainLyrics && !lrcLyrics) {
          plainLyrics = classified.plainLyrics;
          lyricsSource = 'sidecar-lrc';
        }
      } catch {
        // Ignore unreadable .lrc sidecar
      }
    }

    let artBlob: Blob | null = null;
    let artUrl: string | null = null;
    if (extracted.artworkBytes && extracted.artworkBytes.length > 0) {
      try {
        artBlob = new Blob([new Uint8Array(extracted.artworkBytes)], {
          type: extracted.artworkMime || 'image/jpeg',
        });
        artUrl = typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(artBlob) : null;
      } catch {
        artBlob = null;
        artUrl = null;
      }
    } else {
      const folderCover = folderCovers.get(folderSegments.toLowerCase());
      if (folderCover) {
        artBlob = folderCover;
        artUrl =
          typeof URL !== 'undefined' && URL.createObjectURL
            ? URL.createObjectURL(folderCover)
            : null;
      }
    }

    const baseTitle = stripExtension(fileName).replace(/^\d+\s*[-–.]\s*/, '').trim();
    const folderParts = folderSegments.split('/').filter(Boolean);
    const inferredAlbum =
      hasExplicitDirectory && folderParts.length >= 1
        ? folderParts[folderParts.length - 1]
        : 'Device Library';
    const inferredArtist =
      hasExplicitDirectory && folderParts.length >= 2
        ? folderParts[folderParts.length - 2]
        : 'Local Artist';

    const resolvedArtist = extracted.artist || inferredArtist;
    const resolvedAlbum = extracted.album || inferredAlbum;
    const folderPath = hasExplicitDirectory
      ? `/Local Folder/${folderSegments}`
      : `/Device Audio/${sanitizeSegment(resolvedArtist, 'Unknown Artist')}/${sanitizeSegment(resolvedAlbum, 'Singles')}`;

    const bitrateKbps =
      durationSec > 0 ? Math.round((file.size * 8) / durationSec / 1000) : 1411;

    const stableId = `local::${folderPath}::${fileName}`;
    const track: Track = {
      id: stableId,
      title: extracted.title || baseTitle || fileName,
      artist: resolvedArtist,
      albumArtist: extracted.albumArtist || resolvedArtist,
      album: resolvedAlbum,
      genre: extracted.genre || 'Local Audio',
      year: extracted.year || new Date(file.lastModified || stamp).getFullYear(),
      trackNumber: extracted.trackNumber ?? index + 1,
      totalTracks: extracted.totalTracks,
      discNumber: extracted.discNumber ?? 1,
      totalDiscs: extracted.totalDiscs,
      composer: extracted.composer,
      conductor: extracted.conductor,
      lyricist: extracted.lyricist,
      performer: extracted.performer,
      bpm: extracted.bpm,
      isrc: extracted.isrc,
      publisher: extracted.publisher,
      catalogNumber: extracted.catalogNumber,
      copyright: extracted.copyright,
      encoder: extracted.encoder,
      comment: extracted.comment,
      mood: extracted.mood,
      language: extracted.language,
      grouping: extracted.grouping,
      md5Signature: extracted.md5Signature,
      channels: extracted.channels ?? 2,
      totalSamples: extracted.totalSamples,
      replayGainTrackPeak: extracted.replayGainTrackPeak,
      replayGainAlbumPeak: extracted.replayGainAlbumPeak,
      rawTags: extracted.rawTags,
      cueChapters: extracted.cueChapters,
      durationSec,
      codec,
      bitDepth,
      sampleRateHz,
      bitrateKbps,
      fileSizeBytes: file.size,
      replayGainTrackDb: extracted.replayGainTrackDb ?? 0,
      replayGainAlbumDb: extracted.replayGainAlbumDb ?? 0,
      folderPath,
      storageRoot: 'Local Folder',
      fileName,
      artUrl,
      dominantColor: '#f59e0b',
      lrcLyrics,
      plainLyrics,
      lyricsSource,
      playCount: 0,
      addedAt: file.lastModified > 0 ? file.lastModified : Math.max(1, stamp - index),
      lastPlayedPositionSec: 0,
      isLocalFile: true,
      objectUrl:
        typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(file) : undefined,
    };

    results[index] = track;
    cacheBatch[index] = { track, audioFile: file, artBlob };
    completed += 1;
    if (completed === total || completed % 4 === 0 || total <= 12) {
      options?.onProgress?.({
        phase: 'reading',
        completed,
        total,
        currentFileName: fileName,
      });
    }
  };

  for (let start = 0; start < total; start += concurrency) {
    if (options?.signal?.aborted) break;
    const end = Math.min(total, start + concurrency);
    const batch: Promise<void>[] = [];
    for (let i = start; i < end; i++) {
      batch.push(processOne(i));
    }
    await Promise.all(batch);
    // Cooperatively yield to the UI thread between batches so large imports never freeze rendering
    await new Promise<void>((r) => setTimeout(r, 0));
  }

  const finalResults = results.filter((t): t is Track => Boolean(t));
  const finalCacheBatch = cacheBatch.filter(
    (entry): entry is { track: Track; audioFile: File; artBlob: Blob | null } => Boolean(entry)
  );

  // Persist scanned files + tags in chunked IndexedDB batches; never block completion forever
  if (!options?.skipCache && finalCacheBatch.length > 0 && !options?.signal?.aborted) {
    options?.onProgress?.({
      phase: 'caching',
      completed: 0,
      total: finalCacheBatch.length,
    });
    try {
      await saveLocalTracksToCache(finalCacheBatch, (saved, cacheTotal) => {
        options?.onProgress?.({
          phase: 'caching',
          completed: saved,
          total: cacheTotal,
        });
      });
    } catch {
      // Non-fatal: tracks are still usable in-session immediately
    }
  }

  return finalResults;
}

export async function scanLocalFileList(
  files: FileList,
  options?: LocalScanOptions
): Promise<Track[]> {
  const entries: ScannedFileEntry[] = Array.from(files).map((file) => {
    const relPath =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    return { file, relativePath: relPath };
  });
  return scanLocalEntries(entries, options);
}

export function mergeScannedTracks(existing: Track[], incoming: Track[]): Track[] {
  const byId = new Map<string, Track>();
  for (const t of existing) byId.set(t.id, t);
  for (const t of incoming) byId.set(t.id, t);
  return Array.from(byId.values());
}
