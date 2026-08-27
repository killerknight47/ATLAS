import { FirebaseDataService } from '../lib/firebaseDataService';

/**
 * Persistence adapter for the Atlas Engine (productivity tool).
 *
 * Local-first (localStorage) with Firestore sync when signed in. All
 * Firestore keys are `engine_`-prefixed so engine data can never collide
 * with the host app's `chat_sessions` / `chat_projects` / `byok_keys` keys
 * in the shared `users/{uid}/data/{key}` namespace.
 *
 * Sync discipline (added to stop link/data loss):
 * - Every local save is timestamped (`atlas_engine_<key>_ts`).
 * - `saveCloud` skips writes whose payload is identical to the value the
 *   cloud subscription last delivered — otherwise each applied snapshot
 *   would retrigger the save effect and ping-pong writes forever.
 * - `subscribeCloud` resolves FIRST CONTACT by timestamp: cloud state is
 *   applied only when newer than the local cache; otherwise the local
 *   cache is pushed up. After first contact, live cloud updates win.
 */

const LS_PREFIX = 'atlas_engine_';
const CLOUD_PREFIX = 'engine_';
const TS_SUFFIX = '_ts';

/** JSON of the value currently believed to be in Firestore, per key. */
const cloudJsonByKey = new Map<string, string>();

function toJson(value: unknown): string {
  try {
    return JSON.stringify(value ?? null);
  } catch {
    return '';
  }
}

export function loadLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(LS_PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function loadLocalTs(key: string): number {
  try {
    return Number(localStorage.getItem(LS_PREFIX + key + TS_SUFFIX) || 0);
  } catch {
    return 0;
  }
}

function hasLocal(key: string): boolean {
  try {
    return localStorage.getItem(LS_PREFIX + key) !== null;
  } catch {
    return false;
  }
}

export function saveLocal(key: string, value: unknown): void {
  try {
    localStorage.setItem(LS_PREFIX + key, JSON.stringify(value));
    localStorage.setItem(LS_PREFIX + key + TS_SUFFIX, String(Date.now()));
  } catch {
    // storage unavailable — cloud sync still covers signed-in users
  }
}

export function saveCloud(uid: string | null | undefined, key: string, value: unknown): void {
  if (!uid) return;
  const json = toJson(value);
  if (json && cloudJsonByKey.get(key) === json) return; // echo of cloud-applied state
  cloudJsonByKey.set(key, json);
  void FirebaseDataService.saveUserData(uid, CLOUD_PREFIX + key, value).catch(() => {
    cloudJsonByKey.delete(key); // allow the next change to retry the write
  });
}

export function subscribeCloud<T>(
  uid: string | null | undefined,
  key: string,
  onData: (data: T) => void
): () => void {
  if (!uid) return () => {};
  let firstContact = true;
  return FirebaseDataService.subscribeToUserData<T>(uid, CLOUD_PREFIX + key, (data, updatedAt) => {
    if (data == null) {
      // Cloud has nothing yet — push the local cache up on first contact.
      if (firstContact) {
        firstContact = false;
        if (hasLocal(key)) saveCloud(uid, key, loadLocal(key, data as unknown as T));
      }
      return;
    }
    const json = toJson(data);
    if (cloudJsonByKey.get(key) === json) return; // echo of our own write

    if (firstContact) {
      firstContact = false;
      const cloudTs = updatedAt ? Date.parse(updatedAt) || 0 : 0;
      if (hasLocal(key) && loadLocalTs(key) >= cloudTs) {
        // Local cache is newer (e.g. link set while signed out) — keep it and push up.
        saveCloud(uid, key, loadLocal(key, data));
        return;
      }
    }
    cloudJsonByKey.set(key, json);
    onData(data);
  });
}
