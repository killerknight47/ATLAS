/**
 * ATLAS Local Device Ephemeral Storage & Cache Utilities
 * Managed device-only storage for local UI preferences, active view filters, and offline draft states.
 */

export const LOCAL_PREFERENCE_KEYS = {
  ACTIVE_VIEW: 'atlas_ephemeral_active_view',
  SIDEBAR_COLLAPSED: 'atlas_ephemeral_sidebar_collapsed',
  DRAFT_TASK_INPUT: 'atlas_ephemeral_draft_task_input',
  TIMER_EPHEMERAL_STATE: 'atlas_ephemeral_timer_state',
  OFFLINE_CACHE_METADATA: 'atlas_ephemeral_cache_metadata',
};

/**
 * Saves ephemeral device-only local UI preference
 */
export function setLocalDevicePreference<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn('Failed to set local preference:', key, e);
  }
}

/**
 * Reads ephemeral device-only local UI preference
 */
export function getLocalDevicePreference<T>(key: string, fallback: T): T {
  try {
    const item = localStorage.getItem(key);
    if (item !== null) {
      return JSON.parse(item) as T;
    }
  } catch (e) {
    console.warn('Failed to read local preference:', key, e);
  }
  return fallback;
}

/**
 * Clears local ephemeral UI preferences
 */
export function clearLocalDevicePreferences(): void {
  try {
    Object.values(LOCAL_PREFERENCE_KEYS).forEach((key) => {
      localStorage.removeItem(key);
    });
  } catch (e) {
    console.warn('Failed to clear local preferences:', e);
  }
}
