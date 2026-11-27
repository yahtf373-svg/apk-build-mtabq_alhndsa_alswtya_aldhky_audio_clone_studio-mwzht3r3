import type { SavedTakeRecord } from '../types/audio';

const DB_NAME = 'audio_clone_studio_db_v1';
const STORE_NAME = 'recorded_takes';
const DB_VERSION = 1;

let memoryFallback: SavedTakeRecord[] = [];

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function listSavedTakes(): Promise<SavedTakeRecord[]> {
  const db = await openDb();
  if (!db) return [...memoryFallback];

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as SavedTakeRecord[]) || [];
        items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        resolve(items);
      };
      req.onerror = () => resolve([...memoryFallback]);
    } catch {
      resolve([...memoryFallback]);
    }
  });
}

export async function saveTakeRecord(record: SavedTakeRecord): Promise<void> {
  memoryFallback = [record, ...memoryFallback.filter((item) => item.id !== record.id)];
  const db = await openDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteTakeRecord(id: string): Promise<void> {
  memoryFallback = memoryFallback.filter((item) => item.id !== id);
  const db = await openDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
