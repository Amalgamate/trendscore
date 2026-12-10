/**
 * plannerDashboardDate
 *
 * Date helpers for the Planner Dashboard.
 *
 * Everything here works on CALENDAR DAYS (YYYY-MM-DD), never on instants.
 * The dashboard answers questions like "how many days are left in this term"
 * and "which day does this event fall on", and both of those must give the
 * same answer for a head teacher in Nairobi and a browser set to UTC.
 *
 * `toDateKey` from `utils/plannerDate` already does the local-timezone
 * conversion; these helpers build on it and add the arithmetic the dashboard
 * needs (day counting, week ranges, month grids, progress).
 */

import { toDateKey } from '../../../../utils/plannerDate';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Parse a YYYY-MM-DD key into a UTC-anchored Date so arithmetic cannot drift. */
const keyToUtc = (key) => {
  if (!key) return null;
  const [y, m, d] = String(key).split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(Date.UTC(y, m - 1, d));
};

/** Today, as the browser's calendar day. */
export const todayKey = () => toDateKey(new Date());

/** Add (or subtract) whole days to a key. Returns '' for an invalid key. */
export const addDays = (key, days) => {
  const base = keyToUtc(key);
  if (!base) return '';
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
};

/** Whole calendar days from `fromKey` to `toKey`. Negative when `toKey` is earlier. */
export const daysBetween = (fromKey, toKey) => {
  const from = keyToUtc(fromKey);
  const to = keyToUtc(toKey);
  if (!from || !to) return null;
  return Math.round((to.getTime() - from.getTime()) / DAY_MS);
};

/** True when the key is a Saturday or Sunday. */
export const isWeekendKey = (key) => {
  const date = keyToUtc(key);
  if (!date) return false;
  const day = date.getUTCDay();
  return day === 0 || day === 6;
};

/** Monday of the week containing `key`. */
export const startOfWeekKey = (key) => {
  const date = keyToUtc(key);
  if (!date) return '';
  const offset = (date.getUTCDay() + 6) % 7; // Monday = 0
  date.setUTCDate(date.getUTCDate() - offset);
  return date.toISOString().slice(0, 10);
};

/**
 * Teaching weekdays between two keys inclusive, skipping weekends and any day
 * covered by a closure event (holiday or mid-term break).
 *
 * `closureKeys` is a Set of YYYY-MM-DD strings.
 */
export const countTeachingDays = (startKey, endKey, closureKeys = new Set()) => {
  if (!startKey || !endKey || startKey > endKey) return 0;
  let total = 0;
  for (let cursor = startKey; cursor <= endKey; cursor = addDays(cursor, 1)) {
    if (!isWeekendKey(cursor) && !closureKeys.has(cursor)) total += 1;
  }
  return total;
};

/** Every calendar day between two keys inclusive. */
export const eachDayKey = (startKey, endKey) => {
  if (!startKey || !endKey || startKey > endKey) return [];
  const out = [];
  for (let cursor = startKey; cursor <= endKey; cursor = addDays(cursor, 1)) out.push(cursor);
  return out;
};

/**
 * A 6×7 month grid (Monday-first) covering `year`/`month` (month is 0-based).
 * Always six weeks so the calendar does not change height between months.
 */
export const buildMonthGrid = (year, month) => {
  const firstKey = toDateKey(new Date(year, month, 1));
  const gridStart = startOfWeekKey(firstKey);
  return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
};

/** "Apr" — short month name. */
export const monthShort = (key) => {
  const date = keyToUtc(key);
  return date ? date.toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC' }) : '';
};

/** "15 Apr" — day and short month. */
export const formatDayShort = (key) => {
  const date = keyToUtc(key);
  return date
    ? date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' })
    : '';
};

/** "15 Apr 2026" — the full form used in tables. */
export const formatDayLong = (key) => {
  const date = keyToUtc(key);
  return date
    ? date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    : '';
};

/** "1 Apr – 24 Apr 2026", collapsing the shared year. */
export const formatRange = (startKey, endKey) => {
  if (!startKey) return '';
  if (!endKey || endKey === startKey) return formatDayLong(startKey);
  const sameYear = startKey.slice(0, 4) === endKey.slice(0, 4);
  return sameYear
    ? `${formatDayShort(startKey)} – ${formatDayLong(endKey)}`
    : `${formatDayLong(startKey)} – ${formatDayLong(endKey)}`;
};

/** "Today", "Tomorrow", "in 5 days", "12 days ago". */
export const relativeDayLabel = (targetKey, fromKey = todayKey()) => {
  const diff = daysBetween(fromKey, targetKey);
  if (diff === null) return '';
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return diff > 0 ? `in ${diff} days` : `${Math.abs(diff)} days ago`;
};

/** Percentage 0–100, rounded, safe against divide-by-zero. */
export const percent = (part, whole) => {
  if (!whole || whole <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((part / whole) * 100)));
};

export { toDateKey };
