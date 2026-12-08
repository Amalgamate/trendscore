/**
 * Notification preferences
 *
 * Persisted, per-user settings that control how the in-app notification
 * pipeline behaves: chime on new notification, browser push, unread reminder
 * timing, quiet hours.
 *
 * Design notes
 * ────────────
 * 1. STORAGE IS BEST-EFFORT. Safari private mode and some embedded webviews
 *    throw on localStorage access. Every read/write is wrapped so a storage
 *    failure degrades to in-memory defaults instead of crashing the provider.
 * 2. CLAMPING LIVES HERE, not in the UI. Values arriving from storage (or from
 *    an older build) are untrusted; `normalizePreferences` makes them safe so
 *    consumers never see a negative delay or a 3-day reminder interval.
 * 3. PREFERENCES ARE PER USER. Two accounts sharing a browser must not inherit
 *    each other's sound settings, so the key is scoped by user id.
 */

export const NOTIFICATION_PREFERENCES_VERSION = 1;

/** Defaults — 10 minute first reminder, 30 minute repeat floor. */
export const DEFAULT_NOTIFICATION_PREFERENCES = Object.freeze({
  soundEnabled: true,
  soundVolume: 0.5,
  /** Browser-level notifications (requires granted Notification permission). */
  browserEnabled: true,
  /** Only raise browser notifications while the app tab is not focused. */
  browserOnlyWhenHidden: true,
  /** Unread reminder toast. */
  reminderEnabled: true,
  /** Minutes a notification must stay unread before the first reminder. */
  reminderDelayMinutes: 10,
  /** Minimum minutes between two reminders for the same notification. */
  reminderRepeatMinutes: 30,
  /** Global ceiling on reminders per browser session. */
  reminderMaxPerSession: 6,
  /** Quiet hours in local time, 24h clock. Start > end means "overnight". */
  quietHoursEnabled: false,
  quietHoursStart: 21,
  quietHoursEnd: 7,
  /** Reduced motion / accessibility: visual pulse instead of sound+vibration. */
  vibrateEnabled: true,
});

const MINUTE_MS = 60 * 1000;

const STORAGE_PREFIX = 'trendscore_notification_prefs_v1';

export const getPreferencesStorageKey = (userId) =>
  `${STORAGE_PREFIX}_${userId || 'anonymous'}`;

const clampNumber = (value, { min, max, fallback }) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
};

const asBoolean = (value, fallback) => {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
};

const asHour = (value, fallback) => Math.round(clampNumber(value, { min: 0, max: 23, fallback }));

/** Coerce any object into a fully-populated, in-range preferences object. */
export function normalizePreferences(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const d = DEFAULT_NOTIFICATION_PREFERENCES;

  return {
    soundEnabled: asBoolean(source.soundEnabled, d.soundEnabled),
    soundVolume: clampNumber(source.soundVolume, { min: 0, max: 1, fallback: d.soundVolume }),
    browserEnabled: asBoolean(source.browserEnabled, d.browserEnabled),
    browserOnlyWhenHidden: asBoolean(source.browserOnlyWhenHidden, d.browserOnlyWhenHidden),
    reminderEnabled: asBoolean(source.reminderEnabled, d.reminderEnabled),
    reminderDelayMinutes: Math.round(
      clampNumber(source.reminderDelayMinutes, { min: 1, max: 240, fallback: d.reminderDelayMinutes })
    ),
    reminderRepeatMinutes: Math.round(
      clampNumber(source.reminderRepeatMinutes, { min: 5, max: 480, fallback: d.reminderRepeatMinutes })
    ),
    reminderMaxPerSession: Math.round(
      clampNumber(source.reminderMaxPerSession, { min: 1, max: 50, fallback: d.reminderMaxPerSession })
    ),
    quietHoursEnabled: asBoolean(source.quietHoursEnabled, d.quietHoursEnabled),
    quietHoursStart: asHour(source.quietHoursStart, d.quietHoursStart),
    quietHoursEnd: asHour(source.quietHoursEnd, d.quietHoursEnd),
    vibrateEnabled: asBoolean(source.vibrateEnabled, d.vibrateEnabled),
  };
}

export function loadPreferences(userId) {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }
  try {
    const raw = window.localStorage.getItem(getPreferencesStorageKey(userId));
    if (!raw) return { ...DEFAULT_NOTIFICATION_PREFERENCES };
    return normalizePreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }
}

export function savePreferences(userId, prefs) {
  const normalized = normalizePreferences(prefs);
  if (typeof window === 'undefined' || !window.localStorage) return normalized;
  try {
    window.localStorage.setItem(getPreferencesStorageKey(userId), JSON.stringify(normalized));
  } catch {
    // Storage unavailable (private mode / quota) — caller keeps in-memory copy.
  }
  return normalized;
}

export function clearPreferences(userId) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(getPreferencesStorageKey(userId));
  } catch {
    // ignore
  }
}

export const minutesToMs = (minutes) => Math.max(0, Number(minutes) || 0) * MINUTE_MS;

/**
 * Is `now` inside the configured quiet window?
 * Handles the overnight case (start = 21, end = 7).
 */
export function isWithinQuietHours(prefs, now = new Date()) {
  if (!prefs?.quietHoursEnabled) return false;
  const hour = now.getHours();
  const start = asHour(prefs.quietHoursStart, 21);
  const end = asHour(prefs.quietHoursEnd, 7);
  if (start === end) return false;
  if (start < end) return hour >= start && hour < end;
  // Overnight window, e.g. 21 → 7
  return hour >= start || hour < end;
}

/** Should audible/vibrate feedback be suppressed right now? */
export function shouldSuppressFeedback(prefs, now = new Date()) {
  return isWithinQuietHours(prefs, now);
}

/** Milliseconds of the next boundary of the quiet window, or null. */
export function msUntilQuietHoursEnd(prefs, now = new Date()) {
  if (!isWithinQuietHours(prefs, now)) return null;
  const end = asHour(prefs.quietHoursEnd, 7);
  const boundary = new Date(now);
  boundary.setHours(end, 0, 0, 0);
  if (boundary.getTime() <= now.getTime()) boundary.setDate(boundary.getDate() + 1);
  return boundary.getTime() - now.getTime();
}

export const getBrowserPermission = () => {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return window.Notification.permission;
};
