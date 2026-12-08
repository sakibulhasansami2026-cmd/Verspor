import type { Track } from './types';

export interface OnlineLyricsResult {
  syncedLyrics: string;
  plainLyrics: string;
  source: 'online' | 'none';
}

const LYRICS_CACHE_KEY = 'vesper_online_lyrics_cache_v1';

interface CachedLyricsEntry {
  syncedLyrics: string;
  plainLyrics: string;
  fetchedAt: number;
}

function makeCacheKey(artist: string, title: string): string {
  return `${artist.trim().toLowerCase()}::${title.trim().toLowerCase()}`;
}

export function readLyricsCache(artist: string, title: string): OnlineLyricsResult | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LYRICS_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, CachedLyricsEntry>;
    const entry = map[makeCacheKey(artist, title)];
    if (!entry) return null;
    if (!entry.syncedLyrics && !entry.plainLyrics) return null;
    return {
      syncedLyrics: entry.syncedLyrics,
      plainLyrics: entry.plainLyrics,
      source: 'online',
    };
  } catch {
    return null;
  }
}

function writeLyricsCache(artist: string, title: string, syncedLyrics: string, plainLyrics: string): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(LYRICS_CACHE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, CachedLyricsEntry>) : {};
    map[makeCacheKey(artist, title)] = {
      syncedLyrics,
      plainLyrics,
      fetchedAt: Date.now(),
    };
    window.localStorage.setItem(LYRICS_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage limits
  }
}

interface LrclibRecord {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  trackName?: string;
  artistName?: string;
}

export async function fetchOnlineLyrics(
  track: Pick<Track, 'title' | 'artist' | 'album' | 'durationSec'>,
  forceRefresh = false
): Promise<OnlineLyricsResult> {
  if (!forceRefresh) {
    const cached = readLyricsCache(track.artist, track.title);
    if (cached) return cached;
  }

  const cleanTitle = track.title.replace(/\([^)]*\)|\[[^\]]*\]/g, '').trim() || track.title;
  const cleanArtist =
    track.artist === 'Local Artist' || track.artist === 'Unknown Artist' ? '' : track.artist.trim();

  try {
    const params = new URLSearchParams({
      track_name: cleanTitle,
      artist_name: cleanArtist || track.album,
    });
    if (track.album && track.album !== 'Local Folder') {
      params.set('album_name', track.album);
    }
    if (track.durationSec > 0) {
      params.set('duration', String(Math.round(track.durationSec)));
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 6500);

    try {
      const res = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });

      if (res.ok) {
        const data = (await res.json()) as LrclibRecord;
        const synced = data.syncedLyrics?.trim() ?? '';
        const plain = data.plainLyrics?.trim() ?? '';
        if (synced || plain) {
          writeLyricsCache(track.artist, track.title, synced, plain);
          return { syncedLyrics: synced, plainLyrics: plain, source: 'online' };
        }
      }

      // Secondary fallback: keyword search on lrclib.net
      const q = cleanArtist ? `${cleanArtist} ${cleanTitle}` : cleanTitle;
      const searchRes = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (searchRes.ok) {
        const list = (await searchRes.json()) as LrclibRecord[];
        const best = list.find((item) => item.syncedLyrics?.trim()) ?? list.find((item) => item.plainLyrics?.trim());
        if (best) {
          const synced = best.syncedLyrics?.trim() ?? '';
          const plain = best.plainLyrics?.trim() ?? '';
          writeLyricsCache(track.artist, track.title, synced, plain);
          return { syncedLyrics: synced, plainLyrics: plain, source: 'online' };
        }
      }
    } finally {
      window.clearTimeout(timer);
    }
  } catch {
    // Offline or network blocked
  }

  return { syncedLyrics: '', plainLyrics: '', source: 'none' };
}
