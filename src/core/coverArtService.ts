const ARTWORK_CACHE_KEY = 'vesper_artwork_cache_v1';
const CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

interface ArtworkCacheEntry {
  url: string | null;
  fetchedAt: number;
}

const SKIP_NAMES = new Set([
  'unknown artist',
  'local artist',
  'various artists',
  'unknown album',
  'device library',
  'device audio',
  'singles',
]);

const inFlight = new Map<string, Promise<string | null>>();

function loadArtworkCache(): Record<string, ArtworkCacheEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(ARTWORK_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ArtworkCacheEntry>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveArtworkCacheEntry(cacheKey: string, url: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const cache = loadArtworkCache();
    cache[cacheKey] = { url, fetchedAt: Date.now() };
    const entries = Object.entries(cache);
    if (entries.length > 260) {
      entries.sort((a, b) => b[1].fetchedAt - a[1].fetchedAt);
      const trimmed = Object.fromEntries(entries.slice(0, 220));
      window.localStorage.setItem(ARTWORK_CACHE_KEY, JSON.stringify(trimmed));
      return;
    }
    window.localStorage.setItem(ARTWORK_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors
  }
}

function normalizeKey(kind: 'artist' | 'album', raw: string): string {
  return `${kind}::${raw.trim().toLowerCase()}`;
}

export function readCachedArtworkUrl(kind: 'artist' | 'album', key: string): string | null | undefined {
  const cache = loadArtworkCache();
  const entry = cache[normalizeKey(kind, key)];
  if (!entry) return undefined;
  if (Date.now() - entry.fetchedAt > CACHE_TTL_MS) return undefined;
  return entry.url;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 4200): Promise<T | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : null;

  try {
    const res = await fetch(url, {
      signal: controller?.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    if (timer !== null && typeof window !== 'undefined') {
      window.clearTimeout(timer);
    }
  }
}

interface DeezerArtistSearchResponse {
  data?: Array<{
    name?: string;
    picture_xl?: string;
    picture_big?: string;
    picture_medium?: string;
  }>;
}

interface DeezerAlbumSearchResponse {
  data?: Array<{
    title?: string;
    cover_xl?: string;
    cover_big?: string;
    cover_medium?: string;
  }>;
}

interface MusicBrainzReleaseResponse {
  releases?: Array<{ id?: string }>;
}

export async function fetchArtistPortraitUrl(artistName: string): Promise<string | null> {
  const clean = artistName.trim();
  if (!clean || SKIP_NAMES.has(clean.toLowerCase())) return null;

  const cacheKey = normalizeKey('artist', clean);
  const cached = readCachedArtworkUrl('artist', clean);
  if (cached !== undefined) return cached;

  const existing = inFlight.get(cacheKey);
  if (existing) return existing;

  const task = (async () => {
    const q = encodeURIComponent(clean);
    const deezer = await fetchJsonWithTimeout<DeezerArtistSearchResponse>(
      `https://api.deezer.com/search/artist?q=${q}&limit=3`
    );
    const first = deezer?.data?.[0];
    const url = first?.picture_xl || first?.picture_big || first?.picture_medium || null;
    saveArtworkCacheEntry(cacheKey, url);
    inFlight.delete(cacheKey);
    return url;
  })();

  inFlight.set(cacheKey, task);
  return task;
}

export async function fetchAlbumCoverUrl(
  artistName: string,
  albumTitle: string
): Promise<string | null> {
  const cleanAlbum = albumTitle.trim();
  const cleanArtist = artistName.trim();
  if (!cleanAlbum || SKIP_NAMES.has(cleanAlbum.toLowerCase())) return null;

  const composite = `${cleanArtist}::${cleanAlbum}`;
  const cacheKey = normalizeKey('album', composite);
  const cached = readCachedArtworkUrl('album', composite);
  if (cached !== undefined) return cached;

  const existing = inFlight.get(cacheKey);
  if (existing) return existing;

  const task = (async () => {
    const queryStr =
      cleanArtist && !SKIP_NAMES.has(cleanArtist.toLowerCase())
        ? `artist:"${cleanArtist}" album:"${cleanAlbum}"`
        : cleanAlbum;
    const deezer = await fetchJsonWithTimeout<DeezerAlbumSearchResponse>(
      `https://api.deezer.com/search/album?q=${encodeURIComponent(queryStr)}&limit=3`
    );
    let url =
      deezer?.data?.[0]?.cover_xl ||
      deezer?.data?.[0]?.cover_big ||
      deezer?.data?.[0]?.cover_medium ||
      null;

    // Fallback to MusicBrainz + Cover Art Archive if Deezer didn't match
    if (!url) {
      const mbQuery =
        cleanArtist && !SKIP_NAMES.has(cleanArtist.toLowerCase())
          ? `release:"${cleanAlbum}" AND artist:"${cleanArtist}"`
          : `release:"${cleanAlbum}"`;
      const mb = await fetchJsonWithTimeout<MusicBrainzReleaseResponse>(
        `https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(mbQuery)}&fmt=json&limit=2`
      );
      const mbid = mb?.releases?.[0]?.id;
      if (mbid) {
        url = `https://coverartarchive.org/release/${mbid}/front-500`;
      }
    }

    saveArtworkCacheEntry(cacheKey, url);
    inFlight.delete(cacheKey);
    return url;
  })();

  inFlight.set(cacheKey, task);
  return task;
}
