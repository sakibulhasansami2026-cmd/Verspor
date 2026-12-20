import type { Track } from './types';

const DB_NAME = 'vesper_hifi_library_db_v1';
const TRACK_STORE = 'local_tracks';
const DB_OPEN_TIMEOUT_MS = 5000;
const TX_TIMEOUT_MS = 8000;
const CHUNK_SIZE = 12;
const MAX_SINGLE_AUDIO_BLOB_BYTES = 45 * 1024 * 1024; // 45 MB per file
const MAX_TOTAL_AUDIO_CACHE_BYTES = 350 * 1024 * 1024; // 350 MB session write budget

interface StoredLocalTrackRecord {
  id: string;
  trackMeta: Omit<Track, 'objectUrl' | 'artUrl'>;
  audioBlob: Blob | null;
  artBlob: Blob | null;
}

let cachedDbPromise: Promise<IDBDatabase | null> | null = null;

function openLibraryDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return Promise.resolve(null);
  if (cachedDbPromise) return cachedDbPromise;

  cachedDbPromise = new Promise((resolve) => {
    let settled = false;
    const finish = (db: IDBDatabase | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (!db) {
        cachedDbPromise = null;
      } else {
        db.onversionchange = () => {
          db.close();
          cachedDbPromise = null;
        };
      }
      resolve(db);
    };

    const timer = window.setTimeout(() => finish(null), DB_OPEN_TIMEOUT_MS);

    try {
      const req = window.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(TRACK_STORE)) {
          db.createObjectStore(TRACK_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => finish(req.result);
      req.onerror = () => finish(null);
      req.onblocked = () => finish(null);
    } catch {
      finish(null);
    }
  });

  return cachedDbPromise;
}

function writeChunk(
  db: IDBDatabase,
  records: StoredLocalTrackRecord[]
): Promise<{ ok: boolean; quotaExceeded: boolean }> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean, quotaExceeded = false) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve({ ok, quotaExceeded });
    };

    const timer = window.setTimeout(() => finish(false, false), TX_TIMEOUT_MS);

    try {
      const tx = db.transaction(TRACK_STORE, 'readwrite');
      const store = tx.objectStore(TRACK_STORE);

      for (const rec of records) {
        store.put(rec);
      }

      tx.oncomplete = () => finish(true, false);
      tx.onerror = () => {
        const errName = tx.error?.name ?? '';
        finish(false, errName === 'QuotaExceededError');
      };
      tx.onabort = () => {
        const errName = tx.error?.name ?? '';
        finish(false, errName === 'QuotaExceededError');
      };
    } catch (err) {
      const isQuota = err instanceof DOMException && err.name === 'QuotaExceededError';
      finish(false, isQuota);
    }
  });
}

export async function saveLocalTracksToCache(
  entries: { track: Track; audioFile: File; artBlob?: Blob | null }[],
  onProgress?: (saved: number, total: number) => void
): Promise<void> {
  if (entries.length === 0) return;
  const db = await openLibraryDb();
  if (!db) return;

  let cachedAudioBytes = 0;
  let audioCachingDisabled = false;

  for (let start = 0; start < entries.length; start += CHUNK_SIZE) {
    const slice = entries.slice(start, start + CHUNK_SIZE);
    const records: StoredLocalTrackRecord[] = slice.map(({ track, audioFile, artBlob }) => {
      const { objectUrl: _obj, artUrl: _art, ...restMeta } = track;
      const stableId = `local::${track.folderPath}::${track.fileName}`;
      const canStoreAudio =
        !audioCachingDisabled &&
        audioFile.size > 0 &&
        audioFile.size <= MAX_SINGLE_AUDIO_BLOB_BYTES &&
        cachedAudioBytes + audioFile.size <= MAX_TOTAL_AUDIO_CACHE_BYTES;

      if (canStoreAudio) {
        cachedAudioBytes += audioFile.size;
      }

      return {
        id: stableId,
        trackMeta: {
          ...restMeta,
          id: stableId,
        },
        audioBlob: canStoreAudio ? audioFile : null,
        artBlob: artBlob && artBlob.size <= 4 * 1024 * 1024 ? artBlob : null,
      };
    });

    const outcome = await writeChunk(db, records);
    if (!outcome.ok && outcome.quotaExceeded) {
      // Stop caching raw audio blobs to stay responsive, then save metadata-only records
      audioCachingDisabled = true;
      const metaOnlyRecords = records.map((r) => ({ ...r, audioBlob: null }));
      await writeChunk(db, metaOnlyRecords);
    } else if (!outcome.ok) {
      // Retry once without heavy audio blobs so track metadata still persists
      const metaOnlyRecords = records.map((r) => ({ ...r, audioBlob: null }));
      const retry = await writeChunk(db, metaOnlyRecords);
      if (!retry.ok) {
        // Avoid hanging on a wedged browser storage backend
        break;
      }
      audioCachingDisabled = true;
    }

    onProgress?.(Math.min(entries.length, start + slice.length), entries.length);
  }
}

export async function updateCachedLocalTrackBinary(
  track: Track,
  updatedAudioBlob?: Blob | null,
  updatedArtBlob?: Blob | null
): Promise<void> {
  const db = await openLibraryDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, TX_TIMEOUT_MS);

    try {
      const tx = db.transaction(TRACK_STORE, 'readwrite');
      const store = tx.objectStore(TRACK_STORE);
      const stableId = track.id.startsWith('local::')
        ? track.id
        : `local::${track.folderPath}::${track.fileName}`;
      const getReq = store.get(stableId);
      getReq.onsuccess = () => {
        const existing = getReq.result as StoredLocalTrackRecord | undefined;
        if (!existing) return;
        const { objectUrl: _obj, artUrl: _art, ...restMeta } = track;
        const nextRecord: StoredLocalTrackRecord = {
          id: stableId,
          trackMeta: {
            ...existing.trackMeta,
            ...restMeta,
            id: stableId,
          },
          audioBlob: updatedAudioBlob ?? existing.audioBlob,
          artBlob: updatedArtBlob ?? existing.artBlob,
        };
        store.put(nextRecord);
      };
      tx.oncomplete = finish;
      tx.onerror = finish;
      tx.onabort = finish;
    } catch {
      finish();
    }
  });
}

export async function loadCachedLocalTracks(): Promise<Track[]> {
  const db = await openLibraryDb();
  if (!db) return [];

  return new Promise((resolve) => {
    let settled = false;
    const finish = (tracks: Track[]) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(tracks);
    };
    const timer = window.setTimeout(() => finish([]), TX_TIMEOUT_MS);

    try {
      const tx = db.transaction(TRACK_STORE, 'readonly');
      const req = tx.objectStore(TRACK_STORE).getAll();
      req.onsuccess = () => {
        const rows = (req.result as StoredLocalTrackRecord[]) || [];
        const hydrated: Track[] = rows
          .filter((row) => Boolean(row.audioBlob))
          .map((row) => {
            const objectUrl = row.audioBlob ? URL.createObjectURL(row.audioBlob) : undefined;
            const artUrl = row.artBlob ? URL.createObjectURL(row.artBlob) : null;
            return {
              ...row.trackMeta,
              id: row.id,
              isLocalFile: true,
              objectUrl,
              artUrl,
            };
          });
        finish(hydrated);
      };
      req.onerror = () => finish([]);
      tx.onabort = () => finish([]);
    } catch {
      finish([]);
    }
  });
}

export async function clearCachedLocalTracks(): Promise<void> {
  const db = await openLibraryDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, TX_TIMEOUT_MS);

    try {
      const tx = db.transaction(TRACK_STORE, 'readwrite');
      tx.objectStore(TRACK_STORE).clear();
      tx.oncomplete = finish;
      tx.onerror = finish;
      tx.onabort = finish;
    } catch {
      finish();
    }
  });
}
