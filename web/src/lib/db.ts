import type { AppSettings, Cue, Track } from './types';

const DB_NAME = 'newyearmusic';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Dieser Browser stellt keinen lokalen Speicher (IndexedDB) bereit.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('tracks')) db.createObjectStore('tracks', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('cues')) db.createObjectStore('cues', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error('Lokaler Speicher konnte nicht geöffnet werden.'));
    request.onblocked = () => reject(new Error('Der lokale Speicher ist von einem anderen Tab blockiert. Schließe andere Tabs der App.'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Speicherzugriff fehlgeschlagen.'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Speichern fehlgeschlagen.'));
    tx.onabort = () => reject(tx.error ?? new Error('Speichern wurde abgebrochen.'));
  });
}

export async function getAllTracks(): Promise<Track[]> {
  const db = await openDb();
  const tx = db.transaction('tracks', 'readonly');
  const result = await requestResult(tx.objectStore('tracks').getAll() as IDBRequest<Track[]>);
  return result.sort((a, b) => a.createdAt - b.createdAt);
}

export async function putTrack(track: Track): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('tracks', 'readwrite');
  tx.objectStore('tracks').put(track);
  await transactionDone(tx);
}

export async function deleteTrack(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('tracks', 'readwrite');
  tx.objectStore('tracks').delete(id);
  await transactionDone(tx);
}

export async function getAllCues(): Promise<Cue[]> {
  const db = await openDb();
  const tx = db.transaction('cues', 'readonly');
  const result = await requestResult(tx.objectStore('cues').getAll() as IDBRequest<Cue[]>);
  return result.sort((a, b) => a.targetAt - b.targetAt);
}

export async function putCue(cue: Cue): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('cues', 'readwrite');
  tx.objectStore('cues').put(cue);
  await transactionDone(tx);
}

export async function deleteCue(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('cues', 'readwrite');
  tx.objectStore('cues').delete(id);
  await transactionDone(tx);
}

export async function getSetting<K extends keyof AppSettings>(key: K): Promise<AppSettings[K] | undefined> {
  const db = await openDb();
  const tx = db.transaction('settings', 'readonly');
  const record = (await requestResult(tx.objectStore('settings').get(key))) as
    | { key: string; value: AppSettings[K] }
    | undefined;
  return record?.value;
}

export async function setSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('settings', 'readwrite');
  tx.objectStore('settings').put({ key, value });
  await transactionDone(tx);
}
