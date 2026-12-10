import { describe, expect, it } from 'vitest';
import {
  toDateKey,
  toLocalDateTimeInput,
  calendarDayToInstant,
} from './plannerDate';

/**
 * Timezone safety for the planner's calendar days.
 *
 * The rule: an all-day event is a CALENDAR DAY, not an instant. It must be
 * stored and read back as the same day for every reader, whatever timezone
 * they are in.
 *
 * Before the fix, term dates were stored at UTC midnight (2026-04-01T00:00Z)
 * and read with toISOString(), so a browser west of UTC read 31 March. The
 * event landed in the wrong month, and in the wrong year on 1 January.
 */
describe('plannerDate', () => {
  describe('toDateKey', () => {
    it('reads an all-day event stored at UTC midnight as the same day', () => {
      // 1 April, stored at the start of that day in UTC.
      expect(toDateKey('2026-04-01T00:00:00.000Z')).toBe('2026-04-01');
    });

    it('never returns an empty string for a valid date', () => {
      expect(toDateKey('2026-12-31T23:59:59.999Z')).not.toBe('');
    });

    it('returns empty for junk rather than "Invalid Date"', () => {
      expect(toDateKey('')).toBe('');
      expect(toDateKey(null)).toBe('');
      expect(toDateKey('not-a-date')).toBe('');
    });
  });

  describe('toLocalDateTimeInput', () => {
    it('produces a string a datetime-local input accepts', () => {
      const value = toLocalDateTimeInput('2026-04-01T08:00:00.000Z');
      expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    });

    it('round-trips a local wall-clock value without changing the instant', () => {
      const instant = '2026-01-15T08:00:00.000Z';
      const input = toLocalDateTimeInput(instant);
      // The input is local wall-clock, so saving it back must give the same
      // instant - not the same string.
      expect(new Date(input).toISOString()).toBe(instant);
    });
  });

  describe('calendarDayToInstant', () => {
    it('stores a calendar day at the start of the local day', () => {
      const instant = calendarDayToInstant('2026-04-01');
      expect(instant).not.toBeNull();
      // Whatever the timezone, reading it back must give the same day.
      expect(toDateKey(instant)).toBe('2026-04-01');
    });

    it('keeps 1 January in 1 January, not the previous year', () => {
      const instant = calendarDayToInstant('2026-01-01');
      expect(toDateKey(instant)).toBe('2026-01-01');
    });

    it('keeps 1 March in 1 March', () => {
      const instant = calendarDayToInstant('2026-03-01');
      expect(toDateKey(instant)).toBe('2026-03-01');
    });

    it('returns null for a malformed day', () => {
      expect(calendarDayToInstant('')).toBeNull();
      expect(calendarDayToInstant('nonsense')).toBeNull();
    });
  });

  describe('round trip', () => {
    it('a day survives save and reopen', () => {
      const days = ['2026-01-01', '2026-03-01', '2026-04-01', '2026-12-31'];
      days.forEach((day) => {
        const stored = calendarDayToInstant(day);
        expect(toDateKey(stored)).toBe(day);
      });
    });
  });
});
