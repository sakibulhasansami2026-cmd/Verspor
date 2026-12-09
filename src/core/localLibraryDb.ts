import type { Track } from './types';

const DB_NAME = 'vesper_hifi_library_db_v1';
const TRACK_STORE = 'local_tracks';

interface StoredLocalTrackRecord {
  id: string;
  trackMeta: Omit<Track, 'objectUrl' | 'artUrl'>;
  audioBlob: Blob;
  artBlob: Blob | null;
}

function openLibraryDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(TRACK_STORE)) {
          db.createObjectStore(TRACK_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveLocalTracksToCache(
  entries: { track: Track; audioFile: File; artBlob?: Blob | null }[]
): Promise<void> {
  if (entries.length === 0) return;
  const db = await openLibraryDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(TRACK_STORE, 'readwrite');
      const store = tx.objectStore(TRACK_STORE);

      for (const { track, audioFile, artBlob } of entries) {
        const { objectUrl: _obj, artUrl: _art, ...restMeta } = track;
        // Stable deterministic key per folderPath + fileName so re-scanning updates cleanly
        const stableId = `local::${track.folderPath}::${track.fileName}`;
        const record: StoredLocalTrackRecord = {
          id: stableId,
          trackMeta: {
            ...restMeta,
            id: stableId,
          },
          audioBlob: audioFile,
          artBlob: artBlob ?? null,
        };
        store.put(record);
      }

      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadCachedLocalTracks(): Promise<Track[]> {
  const db = await openLibraryDb();
  if (!db) return [];

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TRACK_STORE, 'readonly');
      const req = tx.objectStore(TRACK_STORE).getAll();
      req.onsuccess = () => {
        const rows = (req.result as StoredLocalTrackRecord[]) || [];
        const hydrated: Track[] = rows.map((row) => {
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
        resolve(hydrated);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function clearCachedLocalTracks(): Promise<void> {
  const db = await openLibraryDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(TRACK_STORE, 'readwrite');
      tx.objectStore(TRACK_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
