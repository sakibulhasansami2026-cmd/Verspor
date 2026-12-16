import { fetchHttpsTextCompat } from './androidBridge';
import type { Track } from './types';

export interface OnlineLyricsResult {
  syncedLyrics: string;
  plainLyrics: string;
  source: 'online' | 'none';
  provider?: string;
}

const LYRICS_CACHE_KEY = 'vesper_online_lyrics_cache_v2';

interface CachedLyricsEntry {
  syncedLyrics: string;
  plainLyrics: string;
  provider?: string;
  fetchedAt: number;
}

const GENERIC_ARTIST_REGEX =
  /^(unknown(\s+artist)?|local\s+artist|<unknown>|various(\s+artists)?|music|downloads?|audio)$/i;

const GENERIC_ALBUM_REGEX =
  /^(local\s+folder|device\s+(audio|library)|unknown(\s+album)?|<unknown>|downloads?|music|singles?)$/i;

function makeCacheKey(artist: string, title: string): string {
  return `${artist.trim().toLowerCase()}::${title.trim().toLowerCase()}`;
}

export function sanitizeTrackMetadataForLyrics(
  track: Pick<Track, 'title' | 'artist' | 'album' | 'durationSec'>
): {
  title: string;
  artist: string;
  primaryArtist: string;
  album: string;
  durationSec: number;
} {
  let rawTitle = (track.title || '')
    .replace(/\.(flac|mp3|wav|m4a|opus|ogg|aac|alac|dsf|dff|aiff)$/i, '')
    .replace(/_/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(
      /\((?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video|lyrics)|lyric\s*video|lyrics|hq|hd|hi-?res|remastered[^)]*|feat\.?[^)]*|ft\.?[^)]*)\)/gi,
      ' '
    )
    .replace(/^\d{1,3}\s*[-._)]\s+/, '')
    .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  let rawArtist = (track.artist || '')
    .replace(/_/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if ((!rawArtist || GENERIC_ARTIST_REGEX.test(rawArtist)) && rawTitle.includes(' - ')) {
    const parts = rawTitle.split(' - ');
    const left = parts[0]?.trim() || '';
    const right = parts.slice(1).join(' - ').trim();
    if (left && right) {
      rawArtist = left;
      rawTitle = right;
    }
  }

  if (GENERIC_ARTIST_REGEX.test(rawArtist)) {
    rawArtist = '';
  }

  const primaryArtist =
    rawArtist.split(/\s*(?:,|&|\/|feat\.?|ft\.?|featuring|×)\s*/i)[0]?.trim() || rawArtist;

  const rawAlbum = (track.album || '').replace(/_/g, ' ').trim();
  const album = GENERIC_ALBUM_REGEX.test(rawAlbum) ? '' : rawAlbum;

  return {
    title: rawTitle || track.title.trim(),
    artist: rawArtist,
    primaryArtist,
    album,
    durationSec: Number.isFinite(track.durationSec) && track.durationSec > 0 ? Math.round(track.durationSec) : 0,
  };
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
      provider: entry.provider,
    };
  } catch {
    return null;
  }
}

function writeLyricsCache(
  artist: string,
  title: string,
  syncedLyrics: string,
  plainLyrics: string,
  provider?: string
): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(LYRICS_CACHE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, CachedLyricsEntry>) : {};
    map[makeCacheKey(artist, title)] = {
      syncedLyrics,
      plainLyrics,
      provider,
      fetchedAt: Date.now(),
    };
    const keys = Object.keys(map);
    if (keys.length > 220) {
      const sorted = keys.sort((a, b) => (map[b]?.fetchedAt ?? 0) - (map[a]?.fetchedAt ?? 0));
      const trimmed: Record<string, CachedLyricsEntry> = {};
      for (const k of sorted.slice(0, 180)) {
        trimmed[k] = map[k];
      }
      window.localStorage.setItem(LYRICS_CACHE_KEY, JSON.stringify(trimmed));
      return;
    }
    window.localStorage.setItem(LYRICS_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage limits
  }
}

export interface LrclibRecord {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  trackName?: string;
  artistName?: string;
  duration?: number;
  instrumental?: boolean;
}

function normalizeText(input: string | undefined): string {
  return (input || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function pickBestLrclibCandidate(
  candidates: LrclibRecord[],
  cleanTitle: string,
  cleanArtist: string,
  durationSec: number
): LrclibRecord | null {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const targetTitle = normalizeText(cleanTitle);
  const targetArtist = normalizeText(cleanArtist);

  let best: LrclibRecord | null = null;
  let bestScore = -1;

  for (const item of candidates) {
    const synced = item.syncedLyrics?.trim() ?? '';
    const plain = item.plainLyrics?.trim() ?? '';
    if (!synced && !plain) continue;

    let score = synced ? 45 : 20;
    const itemTitle = normalizeText(item.trackName);
    const itemArtist = normalizeText(item.artistName);

    if (targetTitle && itemTitle === targetTitle) {
      score += 35;
    } else if (targetTitle && (itemTitle.includes(targetTitle) || targetTitle.includes(itemTitle))) {
      score += 20;
    }

    if (targetArtist) {
      if (itemArtist === targetArtist) {
        score += 30;
      } else if (itemArtist.includes(targetArtist) || targetArtist.includes(itemArtist)) {
        score += 18;
      }
    }

    if (durationSec > 0 && typeof item.duration === 'number' && item.duration > 0) {
      const diff = Math.abs(item.duration - durationSec);
      if (diff <= 2) score += 25;
      else if (diff <= 6) score += 16;
      else if (diff <= 15) score += 6;
      else if (diff > 45) score -= 18;
    }

    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  return bestScore >= 25 ? best : candidates.find((c) => c.syncedLyrics?.trim() || c.plainLyrics?.trim()) ?? null;
}

async function getJsonSafe<T>(url: string, timeoutMs = 9500): Promise<T | null> {
  const res = await fetchHttpsTextCompat(url, timeoutMs);
  if (!res.ok || !res.text) return null;
  try {
    return JSON.parse(res.text) as T;
  } catch {
    return null;
  }
}

async function fetchFromLrclibGet(params: {
  trackName: string;
  artistName: string;
  albumName?: string;
  durationSec?: number;
}): Promise<{ syncedLyrics: string; plainLyrics: string } | null> {
  if (!params.trackName || !params.artistName) return null;
  const qs = new URLSearchParams({
    track_name: params.trackName,
    artist_name: params.artistName,
  });
  if (params.albumName) qs.set('album_name', params.albumName);
  if (params.durationSec && params.durationSec > 0) {
    qs.set('duration', String(params.durationSec));
  }
  const data = await getJsonSafe<LrclibRecord>(`https://lrclib.net/api/get?${qs.toString()}`);
  if (!data) return null;
  const synced = data.syncedLyrics?.trim().replace(/\r\n/g, '\n') ?? '';
  const plain = data.plainLyrics?.trim().replace(/\r\n/g, '\n') ?? '';
  if (!synced && !plain) return null;
  return { syncedLyrics: synced, plainLyrics: plain };
}

async function fetchFromLyricsOvh(artist: string, title: string): Promise<string> {
  if (!artist || !title) return '';
  const url = `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`;
  const data = await getJsonSafe<{ lyrics?: string }>(url, 8500);
  const raw = data?.lyrics?.trim().replace(/\r\n/g, '\n') ?? '';
  return raw;
}

export async function fetchOnlineLyrics(
  track: Pick<Track, 'title' | 'artist' | 'album' | 'durationSec'>,
  forceRefresh = false
): Promise<OnlineLyricsResult> {
  const meta = sanitizeTrackMetadataForLyrics(track);

  if (!forceRefresh) {
    const cached =
      readLyricsCache(track.artist, track.title) ??
      readLyricsCache(meta.primaryArtist || meta.artist, meta.title);
    if (cached) return cached;
  }

  const persistAndReturn = (
    syncedLyrics: string,
    plainLyrics: string,
    provider: string
  ): OnlineLyricsResult => {
    const cleanSynced = syncedLyrics.replace(/\r\n/g, '\n').trim();
    const cleanPlain = plainLyrics.replace(/\r\n/g, '\n').trim();
    writeLyricsCache(track.artist, track.title, cleanSynced, cleanPlain, provider);
    if (meta.primaryArtist || meta.title) {
      writeLyricsCache(meta.primaryArtist || meta.artist, meta.title, cleanSynced, cleanPlain, provider);
    }
    return {
      syncedLyrics: cleanSynced,
      plainLyrics: cleanPlain,
      source: 'online',
      provider,
    };
  };

  try {
    // 1) Exact LRCLIB match with cleaned metadata
    if (meta.artist && meta.title) {
      const exact = await fetchFromLrclibGet({
        trackName: meta.title,
        artistName: meta.artist,
        albumName: meta.album || undefined,
        durationSec: meta.durationSec,
      });
      if (exact) {
        return persistAndReturn(exact.syncedLyrics, exact.plainLyrics, 'LRCLIB Exact');
      }

      // 2) Relaxed LRCLIB get without album/duration mismatch
      if (meta.album || meta.primaryArtist !== meta.artist) {
        const relaxed = await fetchFromLrclibGet({
          trackName: meta.title,
          artistName: meta.primaryArtist || meta.artist,
          durationSec: meta.durationSec,
        });
        if (relaxed) {
          return persistAndReturn(relaxed.syncedLyrics, relaxed.plainLyrics, 'LRCLIB Match');
        }
      }

      // 3) Structured LRCLIB search (track_name + artist_name)
      const structQs = new URLSearchParams({
        track_name: meta.title,
        artist_name: meta.primaryArtist || meta.artist,
      });
      const structList = await getJsonSafe<LrclibRecord[]>(
        `https://lrclib.net/api/search?${structQs.toString()}`
      );
      const bestStruct = structList
        ? pickBestLrclibCandidate(structList, meta.title, meta.primaryArtist || meta.artist, meta.durationSec)
        : null;
      if (bestStruct) {
        return persistAndReturn(
          bestStruct.syncedLyrics ?? '',
          bestStruct.plainLyrics ?? '',
          'LRCLIB Search'
        );
      }
    }

    // 4) Full keyword LRCLIB search (artist + title, then title-only if needed)
    const queries = Array.from(
      new Set(
        [
          meta.primaryArtist ? `${meta.primaryArtist} ${meta.title}` : '',
          meta.title,
        ].filter(Boolean)
      )
    );
    for (const q of queries) {
      const list = await getJsonSafe<LrclibRecord[]>(
        `https://lrclib.net/api/search?q=${encodeURIComponent(q)}`
      );
      const best = list
        ? pickBestLrclibCandidate(list, meta.title, meta.primaryArtist || meta.artist, meta.durationSec)
        : null;
      if (best) {
        return persistAndReturn(best.syncedLyrics ?? '', best.plainLyrics ?? '', 'LRCLIB Discovery');
      }
    }

    // 5) Fallback provider: Lyrics.ovh (especially helpful for plain lyrics when LRCLIB lacks a track)
    if (meta.primaryArtist && meta.title) {
      const ovhPlain = await fetchFromLyricsOvh(meta.primaryArtist, meta.title);
      if (ovhPlain) {
        return persistAndReturn('', ovhPlain, 'Lyrics.ovh');
      }
    }
  } catch {
    // Offline or timeout
  }

  return { syncedLyrics: '', plainLyrics: '', source: 'none' };
}
