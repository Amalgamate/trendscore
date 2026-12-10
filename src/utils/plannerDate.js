/**
 * plannerDate
 *
 * The planner mixes two kinds of dates, and they must not be confused:
 *
 *   1. An INSTANT - "the meeting starts at 09:00 on 15 Jan". Stored as a real
 *      timestamp and rendered in the reader's own timezone. The user picks a
 *      wall-clock time, so it is stored as the local instant for that
 *      wall-clock reading.
 *
 *   2. A CALENDAR DAY - "the exam week runs 1 Apr to 24 Apr". There is no
 *      meaningful instant here; the day is the same day for everybody.
 *
 * The bug this module exists to stop: the two were being converted with
 * toISOString() on the way in and out. For an all-day event stored at UTC
 * midnight (2026-04-01T00:00:00Z), a browser west of UTC read it back as
 * 31 March, so the event landed in the wrong month - and the wrong year when
 * it was 1 January. Events created in one timezone were read in another.
 *
 * Rule used throughout the planner:
 *   - allDay events are read and written as plain calendar days (YYYY-MM-DD),
 *     never as instants.
 *   - timed events are read and written as local wall-clock, converted to a
 *     real instant only at the storage boundary.
 */

/** "2026-04-01" -> the calendar day, with no timezone attached. */
export const toDateKey = (value) => {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const pad2 = (n) => String(n).padStart(2, '0');

/**
 * A Date -> "YYYY-MM-DDTHH:mm" in the browser's own wall-clock time.
 * This is the exact string a <input type="datetime-local"> expects.
 */
export const toLocalDateTimeInput = (value) => {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

/**
 * The value to store for an event that starts on a calendar day.
 * Midnight LOCAL is the right instant: it is the start of that day for the
 * person who entered it, and it still lands on the same day for anyone
 * reading it in a nearby timezone.
 */
export const calendarDayToInstant = (dateKey) => {
  if (!dateKey) return null;
  const [y, m, d] = String(dateKey).split('-').map(Number);
  if (!y || !m || !d) return null;
  const local = new Date(y, m - 1, d, 0, 0, 0, 0);
  return Number.isNaN(local.getTime()) ? null : local.toISOString();
};

/**
 * A stored instant -> the calendar day it represents, read in local time.
 * Used when an all-day event is opened for editing, so the day the user sees
 * is the day that is stored - no shift.
 */
export const instantToCalendarDay = (value) => {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return toDateKey(d);
};
