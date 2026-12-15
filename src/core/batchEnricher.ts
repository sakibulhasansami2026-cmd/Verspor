import { fetchAlbumCoverUrl, fetchArtistPortraitUrl } from './coverArtService';
import { fetchOnlineLyrics } from './lyricsOnline';
import type { Track } from './types';

export interface BatchEnrichProgress {
  completed: number;
  total: number;
  currentTitle: string;
  foundArtCount: number;
  foundLyricsCount: number;
}

export interface BatchEnrichResult {
  artUpdates: Record<string, string>;
  lyricsUpdates: Record<
    string,
    { lrcLyrics: string; plainLyrics?: string; lyricsSource: 'online' }
  >;
  foundArtCount: number;
  foundLyricsCount: number;
}

/**
 * Scans library tracks missing cover art or lyrics and sequentially fetches
 * hi-res artwork + synced/plain lyrics, persisting clean results without overwhelming APIs.
 */
export async function batchEnrichMissingMetadata(
  tracks: Track[],
  options: { fetchArt: boolean; fetchLyrics: boolean },
  onProgress?: (progress: BatchEnrichProgress) => void,
  signal?: AbortSignal
): Promise<BatchEnrichResult> {
  const candidates = tracks.filter((t) => {
    const needsArt = options.fetchArt && !t.artUrl;
    const needsLyrics =
      options.fetchLyrics && !t.lrcLyrics?.trim() && !t.plainLyrics?.trim();
    return needsArt || needsLyrics;
  });

  const artUpdates: Record<string, string> = {};
  const lyricsUpdates: BatchEnrichResult['lyricsUpdates'] = {};
  let foundArtCount = 0;
  let foundLyricsCount = 0;

  for (let i = 0; i < candidates.length; i++) {
    if (signal?.aborted) break;
    const t = candidates[i];

    if (options.fetchArt && !t.artUrl) {
      try {
        let cover = await fetchAlbumCoverUrl(t.artist, t.album);
        if (!cover && t.artist) {
          cover = await fetchArtistPortraitUrl(t.artist);
        }
        if (cover) {
          artUpdates[t.id] = cover;
          foundArtCount += 1;
        }
      } catch {
        // Ignore single failure
      }
    }

    if (signal?.aborted) break;

    if (options.fetchLyrics && !t.lrcLyrics?.trim() && !t.plainLyrics?.trim()) {
      try {
        const res = await fetchOnlineLyrics(t);
        if (res.syncedLyrics || res.plainLyrics) {
          lyricsUpdates[t.id] = {
            lrcLyrics: res.syncedLyrics,
            plainLyrics: res.plainLyrics,
            lyricsSource: 'online',
          };
          foundLyricsCount += 1;
        }
      } catch {
        // Ignore single failure
      }
    }

    onProgress?.({
      completed: i + 1,
      total: candidates.length,
      currentTitle: `${t.title} — ${t.artist}`,
      foundArtCount,
      foundLyricsCount,
    });

    if (i < candidates.length - 1 && !signal?.aborted) {
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
  }

  return {
    artUpdates,
    lyricsUpdates,
    foundArtCount,
    foundLyricsCount,
  };
}
