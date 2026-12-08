import { describe, it, expect, beforeEach } from 'vitest';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  normalizePreferences,
  isWithinQuietHours,
  msUntilQuietHoursEnd,
  loadPreferences,
  savePreferences,
  getPreferencesStorageKey,
} from '../utils/notificationPreferences';
import {
  canPlayChime,
  resetChimeThrottle,
  NOTIFICATION_SOUND_TUNING,
  __recordChimeForTest,
} from '../services/notification-sound';

describe('notification preferences', () => {
  it('falls back to defaults for garbage input', () => {
    expect(normalizePreferences(null)).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
    expect(normalizePreferences('nope')).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
  });

  it('clamps out-of-range values instead of trusting storage', () => {
    const prefs = normalizePreferences({
      soundVolume: 4,
      reminderDelayMinutes: -30,
      reminderRepeatMinutes: 99999,
      reminderMaxPerSession: 0,
      quietHoursStart: 44,
    });
    expect(prefs.soundVolume).toBe(1);
    expect(prefs.reminderDelayMinutes).toBe(1);
    expect(prefs.reminderRepeatMinutes).toBe(480);
    expect(prefs.reminderMaxPerSession).toBe(1);
    expect(prefs.quietHoursStart).toBe(23);
  });

  it('defaults the reminder delay to 10 minutes', () => {
    expect(DEFAULT_NOTIFICATION_PREFERENCES.reminderDelayMinutes).toBe(10);
  });

  it('parses numeric strings coming from form inputs', () => {
    const prefs = normalizePreferences({ reminderDelayMinutes: '25', soundVolume: '0.25' });
    expect(prefs.reminderDelayMinutes).toBe(25);
    expect(prefs.soundVolume).toBe(0.25);
  });

  describe('quiet hours', () => {
    const at = (hour) => new Date(2026, 0, 5, hour, 30, 0);

    it('is disabled by default', () => {
      expect(isWithinQuietHours({ ...DEFAULT_NOTIFICATION_PREFERENCES }, at(23))).toBe(false);
    });

    it('handles an overnight window', () => {
      const prefs = { quietHoursEnabled: true, quietHoursStart: 21, quietHoursEnd: 7 };
      expect(isWithinQuietHours(prefs, at(22))).toBe(true);
      expect(isWithinQuietHours(prefs, at(2))).toBe(true);
      expect(isWithinQuietHours(prefs, at(12))).toBe(false);
    });

    it('handles a same-day window', () => {
      const prefs = { quietHoursEnabled: true, quietHoursStart: 9, quietHoursEnd: 17 };
      expect(isWithinQuietHours(prefs, at(10))).toBe(true);
      expect(isWithinQuietHours(prefs, at(8))).toBe(false);
    });

    it('reports the time remaining until the window closes', () => {
      const prefs = { quietHoursEnabled: true, quietHoursStart: 21, quietHoursEnd: 7 };
      expect(msUntilQuietHoursEnd(prefs, at(23))).toBeGreaterThan(0);
      expect(msUntilQuietHoursEnd(prefs, at(12))).toBeNull();
    });
  });

  describe('persistence', () => {
    beforeEach(() => {
      window.localStorage.clear();
    });

    it('round-trips through localStorage per user', () => {
      savePreferences('u1', { soundEnabled: false, reminderDelayMinutes: 15 });
      expect(loadPreferences('u1').soundEnabled).toBe(false);
      expect(loadPreferences('u1').reminderDelayMinutes).toBe(15);
      // A different user must not inherit u1's settings.
      expect(loadPreferences('u2')).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
    });

    it('survives corrupted JSON', () => {
      window.localStorage.setItem(getPreferencesStorageKey('u3'), '{not json');
      expect(loadPreferences('u3')).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
    });
  });
});

describe('chime throttling', () => {
  const { minGapMs, burstWindowMs, burstMax } = NOTIFICATION_SOUND_TUNING;
  const T0 = 1_000_000;

  beforeEach(() => {
    resetChimeThrottle();
  });

  it('blocks a second chime inside the minimum gap', () => {
    __recordChimeForTest(T0);
    expect(canPlayChime(T0 + 100)).toBe(false);
    expect(canPlayChime(T0 + minGapMs - 1)).toBe(false);
  });

  it('allows a chime again after the gap has passed', () => {
    __recordChimeForTest(T0);
    expect(canPlayChime(T0 + minGapMs)).toBe(true);
  });

  it('caps a burst inside the rolling window', () => {
    for (let i = 0; i < burstMax; i += 1) {
      __recordChimeForTest(T0 + i * (minGapMs + 1));
    }
    expect(canPlayChime(T0 + burstMax * (minGapMs + 1))).toBe(false);
  });

  it('releases the burst budget once the window has slid past', () => {
    for (let i = 0; i < burstMax; i += 1) {
      __recordChimeForTest(T0 + i * (minGapMs + 1));
    }
    expect(canPlayChime(T0 + burstWindowMs + burstMax * minGapMs)).toBe(true);
  });

  it('exposes sane tuning defaults', () => {
    expect(minGapMs).toBeGreaterThanOrEqual(1000);
    expect(burstMax).toBeLessThanOrEqual(5);
    expect(burstWindowMs).toBeGreaterThan(minGapMs);
  });
});
