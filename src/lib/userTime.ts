export interface UserTimeContext {
  localDate: string;
  localTime: string;
  fullFormatted: string;
  timeZone: string;
  timeZoneOffset: string;
  timeOfDay: string;
  isoTime: string;
  unixTimestamp: number;
}

const USER_TIME_CACHE_KEY = 'atlas_user_time_cache';

/**
 * Captures user's local browser time, formats it cleanly,
 * caches it in localStorage, and returns the fresh time context object.
 */
export function getUserTimeContext(): UserTimeContext {
  const now = new Date();
  
  // Get browser timezone
  let timeZone = 'UTC';
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    timeZone = 'UTC';
  }

  // Calculate timezone offset (e.g., UTC-7 or UTC+5.5)
  const offsetMinutes = now.getTimezoneOffset();
  const absOffset = Math.abs(offsetMinutes);
  const hours = Math.floor(absOffset / 60);
  const mins = absOffset % 60;
  const offsetSign = offsetMinutes <= 0 ? '+' : '-';
  const timeZoneOffset = `UTC${offsetSign}${hours}${mins > 0 ? `:${mins < 10 ? '0' : ''}${mins}` : ''}`;

  // Time of Day determination
  const hour24 = now.getHours();
  let timeOfDay = 'Active Operational Window';
  if (hour24 >= 5 && hour24 < 12) {
    timeOfDay = 'Morning Block (05:00 - 12:00)';
  } else if (hour24 >= 12 && hour24 < 17) {
    timeOfDay = 'Afternoon Peak (12:00 - 17:00)';
  } else if (hour24 >= 17 && hour24 < 21) {
    timeOfDay = 'Evening Debrief (17:00 - 21:00)';
  } else if (hour24 >= 21 && hour24 < 24) {
    timeOfDay = 'Night Wind-Down (21:00 - 24:00)';
  } else {
    timeOfDay = 'Late Night / Early Dawn (00:00 - 05:00)';
  }

  const localDate = now.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });

  const localTime = now.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  });

  const fullFormatted = `${localDate} at ${localTime} (${timeZoneOffset})`;

  const userTimeObj: UserTimeContext = {
    localDate,
    localTime,
    fullFormatted,
    timeZone,
    timeZoneOffset,
    timeOfDay,
    isoTime: now.toISOString(),
    unixTimestamp: now.getTime()
  };

  // Cache in browser's local storage
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.setItem(USER_TIME_CACHE_KEY, JSON.stringify(userTimeObj));
    }
  } catch (e) {
    console.warn('[Gravity Time Cache] Unable to write to localStorage:', e);
  }

  return userTimeObj;
}

/**
 * Reads cached user time from localStorage with fallback to live computation
 */
export function getCachedUserTime(): UserTimeContext {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = localStorage.getItem(USER_TIME_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.fullFormatted) {
          return parsed;
        }
      }
    }
  } catch {
    // Ignore cache error, fallback to live
  }
  return getUserTimeContext();
}
