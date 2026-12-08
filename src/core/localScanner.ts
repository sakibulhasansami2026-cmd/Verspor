import type { ScannedFileEntry } from './folderHandles';
import { inferCodecFromFilename } from './libraryEngine';
import { classifyLyricsText, extractAudioTagsFromFile } from './tagParser';
import type { LyricsSource, Track } from './types';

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

function getFolderAndBase(relPath: string, fallbackName: string): {
  folderSegments: string;
  fileName: string;
  sidecarKey: string;
} {
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = normalized.split('/').filter(Boolean);
  const fileName = parts[parts.length - 1] || fallbackName;
  const folderSegments = parts.length > 1 ? parts.slice(0, -1).join('/') : 'Downloads';
  const baseName = stripExtension(fileName).toLowerCase();
  const sidecarKey = `${folderSegments.toLowerCase()}::${baseName}`;
  return { folderSegments, fileName, sidecarKey };
}

export async function scanLocalEntries(entries: ScannedFileEntry[]): Promise<Track[]> {
  const lrcSidecars = new Map<string, File>();
  const audioEntries: ScannedFileEntry[] = [];

  for (const entry of entries) {
    const ext = entry.file.name.split('.').pop()?.toLowerCase() ?? '';
    if (ext === 'lrc') {
      const { sidecarKey } = getFolderAndBase(entry.relativePath, entry.file.name);
      lrcSidecars.set(sidecarKey, entry.file);
    } else if (SUPPORTED_AUDIO_EXTENSIONS.has(ext)) {
      audioEntries.push(entry);
    }
  }

  const results: Track[] = [];
  const stamp = Date.now();

  for (let i = 0; i < audioEntries.length; i++) {
    const { file, relativePath } = audioEntries[i];
    const { folderSegments, fileName, sidecarKey } = getFolderAndBase(relativePath, file.name);
    const folderParts = folderSegments.split('/').filter(Boolean);
    const folderPath = `/Local Folder/${folderSegments}`;

    const codec = inferCodecFromFilename(fileName);
    const extracted = await extractAudioTagsFromFile(file);

    const sampleRateHz = extracted.sampleRateHz ?? (codec === 'FLAC' ? 44100 : 48000);
    const bitDepth: 16 | 24 | 32 | 1 =
      extracted.bitDepth ?? (codec === 'DSD' ? 1 : 16);
    const durationSec = extracted.durationSec ?? 210;

    // Pair sidecar .lrc file in the same directory if available
    let lrcLyrics = extracted.lrcLyrics ?? '';
    let plainLyrics = extracted.plainLyrics;
    let lyricsSource: LyricsSource = lrcLyrics || plainLyrics ? 'embedded' : 'none';

    const sidecarFile = lrcSidecars.get(sidecarKey);
    if (sidecarFile) {
      try {
        const sidecarText = await sidecarFile.text();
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

    let artUrl: string | null = null;
    if (extracted.artworkBytes && extracted.artworkBytes.length > 0) {
      try {
        const blob = new Blob([new Uint8Array(extracted.artworkBytes)], {
          type: extracted.artworkMime || 'image/jpeg',
        });
        artUrl = URL.createObjectURL(blob);
      } catch {
        artUrl = null;
      }
    }

    const baseTitle = stripExtension(fileName).replace(/^\d+\s*[-–.]\s*/, '').trim();
    const inferredAlbum =
      folderParts.length >= 1 ? folderParts[folderParts.length - 1] : 'Local Folder';
    const inferredArtist =
      folderParts.length >= 2 ? folderParts[folderParts.length - 2] : 'Local Artist';
    const bitrateKbps =
      durationSec > 0 ? Math.round((file.size * 8) / durationSec / 1000) : 1411;

    results.push({
      id: `local-${stamp}-${i}-${fileName}`,
      title: extracted.title || baseTitle || fileName,
      artist: extracted.artist || inferredArtist,
      albumArtist: extracted.albumArtist || extracted.artist || inferredArtist,
      album: extracted.album || inferredAlbum,
      genre: extracted.genre || 'Local Audio',
      year: extracted.year || new Date(file.lastModified || stamp).getFullYear(),
      trackNumber: extracted.trackNumber ?? i + 1,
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
      addedAt: file.lastModified || stamp,
      lastPlayedPositionSec: 0,
      isLocalFile: true,
      objectUrl: URL.createObjectURL(file),
    });
  }

  return results;
}

export async function scanLocalFileList(files: FileList): Promise<Track[]> {
  const entries: ScannedFileEntry[] = Array.from(files).map((file) => {
    const relPath =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    return { file, relativePath: relPath };
  });
  return scanLocalEntries(entries);
}
