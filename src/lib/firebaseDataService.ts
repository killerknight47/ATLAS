import {
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  onSnapshot,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from './firebase';

export interface UserProfile {
  uid: string;
  email?: string | null;
  createdAt: string;
  lastSeenAt: string;
}

export interface UserPreferences {
  theme?: 'dark';
  defaultSwarmTier?: 'TIER_1_DIRECT' | 'TIER_2_TACTICAL_PLANNING' | 'TIER_3_FULL_SWARM';
  autoSaveSession?: boolean;
  [key: string]: any;
}

export interface UserAppData {
  value: any;
  updatedAt: string;
}

function sanitizeForFirestore(obj: any): any {
  if (obj === undefined) return null;
  if (obj === null || typeof obj !== 'object') return obj;
  if (obj instanceof Date) return obj.toISOString();
  if (Array.isArray(obj)) {
    return obj.map(sanitizeForFirestore);
  }
  const clean: Record<string, any> = {};
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (val !== undefined) {
      clean[key] = sanitizeForFirestore(val);
    }
  }
  return clean;
}

/**
 * FirebaseDataService
 * Decoupled data access service for user-scoped persistence.
 */
export class FirebaseDataService {
  /**
   * Initializes or updates the minimal root user record upon authentication
   */
  static async initUserProfile(uid: string, email?: string | null): Promise<UserProfile> {
    if (!uid) throw new Error('UID is required to initialize user record');

    const userRef = doc(db, 'users', uid);
    const existingSnap = await getDoc(userRef);
    const nowIso = new Date().toISOString();

    if (!existingSnap.exists()) {
      const minimalRecord: UserProfile = {
        uid,
        email: email || null,
        createdAt: nowIso,
        lastSeenAt: nowIso,
      };
      await setDoc(userRef, minimalRecord);
      return minimalRecord;
    } else {
      // Update last seen timestamp
      const data = existingSnap.data() as UserProfile;
      await setDoc(userRef, { lastSeenAt: nowIso }, { merge: true });
      return {
        ...data,
        lastSeenAt: nowIso,
      };
    }
  }

  /**
   * Retrieves root user profile
   */
  static async getUserProfile(uid: string): Promise<UserProfile | null> {
    if (!uid) return null;
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) return null;
    return snap.data() as UserProfile;
  }

  /**
   * Generic get method for user-scoped data
   */
  static async getUserData<T = any>(uid: string, key: string): Promise<T | null> {
    if (!uid || !key) return null;
    try {
      const dataRef = doc(db, 'users', uid, 'data', key);
      const snap = await getDoc(dataRef);
      if (!snap.exists()) return null;
      const data = snap.data();
      return (data?.value ?? null) as T;
    } catch (err) {
      console.warn(`[FirebaseDataService] Failed to read ${key} for user ${uid}:`, err);
      return null;
    }
  }

  /**
   * Generic save/update method for user-scoped data
   */
  static async saveUserData<T = any>(uid: string, key: string, value: T): Promise<void> {
    if (!uid || !key) throw new Error('UID and key are required');
    try {
      const dataRef = doc(db, 'users', uid, 'data', key);
      const payload: UserAppData = {
        value: sanitizeForFirestore(value),
        updatedAt: new Date().toISOString(),
      };
      await setDoc(dataRef, payload, { merge: true });
    } catch (err) {
      console.error(`[FirebaseDataService] Failed to save ${key} for user ${uid}:`, err);
      throw err;
    }
  }

  /**
   * Deletes a user-scoped data key
   */
  static async deleteUserData(uid: string, key: string): Promise<void> {
    if (!uid || !key) return;
    try {
      const dataRef = doc(db, 'users', uid, 'data', key);
      await deleteDoc(dataRef);
    } catch (err) {
      console.error(`[FirebaseDataService] Failed to delete ${key} for user ${uid}:`, err);
      throw err;
    }
  }

  /**
   * Saves user preferences
   */
  static async saveUserPreferences(uid: string, preferences: UserPreferences): Promise<void> {
    return this.saveUserData(uid, 'preferences', preferences);
  }

  /**
   * Retrieves user preferences
   */
  static async getUserPreferences(uid: string): Promise<UserPreferences | null> {
    return this.getUserData<UserPreferences>(uid, 'preferences');
  }

  /**
   * Saves persistent chat history / session
   */
  static async saveChatHistory(uid: string, messages: any[]): Promise<void> {
    return this.saveUserData(uid, 'chat_history', messages);
  }

  /**
   * Retrieves persistent chat history
   */
  static async getChatHistory(uid: string): Promise<any[] | null> {
    return this.getUserData<any[]>(uid, 'chat_history');
  }

  /**
   * Saves BYOK custom provider keys in user's secure private document
   */
  static async saveByokKeys(uid: string, keys: any): Promise<void> {
    return this.saveUserData(uid, 'byok_keys', keys);
  }

  /**
   * Retrieves BYOK custom provider keys
   */
  static async getByokKeys(uid: string): Promise<any | null> {
    return this.getUserData<any>(uid, 'byok_keys');
  }

  /**
   * Subscribes to real-time updates for a user data document
   */
  static subscribeToUserData<T = any>(
    uid: string,
    key: string,
    onData: (data: T | null, updatedAt?: string) => void
  ): () => void {
    if (!uid || !key) return () => {};
    const dataRef = doc(db, 'users', uid, 'data', key);
    return onSnapshot(
      dataRef,
      (snap) => {
        if (snap.metadata.hasPendingWrites) return;
        if (snap.exists()) {
          const d = snap.data();
          onData(d?.value ?? null, d?.updatedAt);
        } else {
          onData(null);
        }
      },
      (err) => {
        console.warn(`[FirebaseDataService] Realtime sync error for ${key}:`, err);
      }
    );
  }
}
