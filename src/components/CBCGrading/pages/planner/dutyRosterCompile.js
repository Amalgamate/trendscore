/**
 * dutyRosterCompile
 *
 * Turns the flat duty-roster API response into the month → week → teacher grid
 * the Roster Sheet tab renders.
 *
 * Why this is not a component concern
 * -----------------------------------
 * The grid is derived data, and deriving it is the part that can be wrong. The
 * API hands back rosters, each with a list of assignments, each assignment
 * being one teacher on one calendar day. The sheet needs the inverse: for a
 * given month, which teacher is on duty in week 1, week 2, week 3, week 4.
 *
 * Keeping that inversion here (pure functions, no React, no axios) means the
 * sheet component only renders what it is given, and the awkward cases —
 * a roster that starts mid-month, two rosters overlapping, a duty date that
 * falls outside its own roster — have one place to be handled instead of being
 * smeared through JSX.
 *
 * Calendar days, not instants
 * ---------------------------
 * `dutyDate` arrives as an ISO instant at UTC midnight. Reading it with
 * `getDate()` would shift the day for anyone west of UTC, so every date here
 * goes through `toDateKey` from `utils/plannerDate` — the same helper the
 * calendar uses. A duty on 1 December must read as 1 December in Nairobi.
 */

import { toDateKey } from '../../../../utils/plannerDate';
import { addDays, daysBetween } from './plannerDashboardDate';

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const WEEKS_PER_MONTH = 4;

/** First and last calendar day of a month, as keys. `month` is 0-based. */
export const monthBounds = (year, month) => {
  const first = `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return { first, last: `${year}-${String(month + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}` };
};

/**
 * Split a month into four rows.
 *
 * The first row starts on the 1st, not on the Monday of that week, because a
 * roster sheet is read as "what happens in this month" — a row labelled 1 Dec
 * that actually starts on 30 Nov invites someone to think a November duty
 * belongs to December.
 *
 * The last row always runs to the last day of the month. Naive 7-day rows stop
 * at day 28, which silently drops the 29th–31st — duties that exist, are
 * saved, and are simply not on the sheet. A head teacher cannot tell a duty
 * that was never assigned from one the sheet chose not to draw.
 */
export const monthWeekRows = (year, month) => {
  const { first, last } = monthBounds(year, month);
  const rows = [];
  for (let index = 0; index < WEEKS_PER_MONTH; index += 1) {
    const start = addDays(first, index * 7);
    if (start > last) break;
    const isLastRow = index === WEEKS_PER_MONTH - 1;
    const naturalEnd = addDays(start, 6);
    const end = isLastRow || naturalEnd > last ? last : naturalEnd;
    rows.push({
      index: index + 1,
      startKey: start,
      endKey: end,
      label: `Week ${index + 1}`,
      range: rangeLabel(start, end),
    });
  }
  return rows;
};

/** "1 – 7 Dec" / "29 Dec – 4 Jan" — short, and honest across a month edge. */
export function rangeLabel(startKey, endKey) {
  if (!startKey || !endKey) return '';
  const start = keyParts(startKey);
  const end = keyParts(endKey);
  if (!start || !end) return '';
  if (start.month === end.month) return `${start.day} – ${end.day} ${start.short}`;
  return `${start.day} ${start.short} – ${end.day} ${end.short}`;
}

const keyParts = (key) => {
  if (!key) return null;
  const [y, m, d] = String(key).split('-').map(Number);
  if (!y || !m || !d) return null;
  return {
    day: d,
    month: m - 1,
    short: MONTH_NAMES[m - 1].slice(0, 3),
  };
};

/**
 * Normalise one assignment into `{ id, teacherId, name, key, role, notes,
 * rosterId, rosterTitle }`, or `null` when it has no usable date or teacher.
 */
const normaliseAssignment = (assignment, roster) => {
  const key = toDateKey(assignment.dutyDate);
  if (!key) return null;
  const teacher = assignment.teacher || {};
  const name = [teacher.firstName, teacher.lastName].filter(Boolean).join(' ').trim();
  return {
    id: assignment.id,
    teacherId: assignment.teacherId,
    name: name || 'Unnamed teacher',
    key,
    role: assignment.role || '',
    notes: assignment.notes || '',
    rosterId: roster.id,
    rosterTitle: roster.title,
  };
};

/**
 * Every assignment across every roster, sorted by day then teacher.
 * Assignments outside their own roster's date range are kept — the backend
 * already rejects those on write, so seeing one means the data drifted and it
 * is better to show it than to silently drop a duty somebody is relying on.
 */
export const flattenAssignments = (rosters = []) => rosters
  .flatMap((roster) => (roster.assignments || [])
    .map((assignment) => normaliseAssignment(assignment, roster))
    .filter(Boolean))
  .sort((a, b) => (a.key === b.key ? a.name.localeCompare(b.name) : a.key.localeCompare(b.key)));

/** Distinct teachers in the data, alphabetical. */
const teacherList = (assignments) => {
  const byId = new Map();
  assignments.forEach((assignment) => {
    if (!byId.has(assignment.teacherId)) {
      byId.set(assignment.teacherId, { id: assignment.teacherId, name: assignment.name });
    }
  });
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
};

/**
 * Build the sheet for one month.
 *
 * Returns
 *   weeks[]        four rows, each with `teachers[]` of `{ name, role, days }`
 *   teacherCount   distinct teachers on duty this month
 *   dutyCount      total assignment days this month
 *   rosters[]      rosters that contribute at least one day this month
 *   hasData        false when the month is empty, so the caller can say so
 *
 * A teacher appears in a week when they hold at least one duty in it, and
 * `days` lists every day they hold in that week — a teacher on Monday and
 * Thursday shows "Mon 1, Thu 4", not two identical rows.
 */
export const buildRosterSheet = (rosters = [], year, month) => {
  const { first, last } = monthBounds(year, month);
  const inMonth = flattenAssignments(rosters)
    .filter((assignment) => assignment.key >= first && assignment.key <= last);

  const rows = monthWeekRows(year, month).map((week) => {
    const weekAssignments = inMonth.filter(
      (assignment) => assignment.key >= week.startKey && assignment.key <= week.endKey,
    );

    const byTeacher = new Map();
    weekAssignments.forEach((assignment) => {
      if (!byTeacher.has(assignment.teacherId)) {
        byTeacher.set(assignment.teacherId, {
          teacherId: assignment.teacherId,
          name: assignment.name,
          role: assignment.role,
          days: [],
        });
      }
      const entry = byTeacher.get(assignment.teacherId);
      if (!entry.role && assignment.role) entry.role = assignment.role;
      entry.days.push({ key: assignment.key, weekday: weekdayShort(assignment.key) });
    });

    const teachers = [...byTeacher.values()]
      .map((entry) => ({
        ...entry,
        days: entry.days.sort((a, b) => a.key.localeCompare(b.key)),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    return { ...week, teachers };
  });

  const contributingRosters = new Map();
  inMonth.forEach((assignment) => {
    if (!contributingRosters.has(assignment.rosterId)) {
      contributingRosters.set(assignment.rosterId, assignment.rosterTitle);
    }
  });

  return {
    year,
    month,
    weeks: rows,
    teacherCount: teacherList(inMonth).length,
    dutyCount: inMonth.length,
    rosters: [...contributingRosters.entries()].map(([id, title]) => ({ id, title })),
    hasData: inMonth.length > 0,
  };
};

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Mon" for a calendar-day key. UTC-anchored, so it cannot drift. */
export function weekdayShort(key) {
  const parts = keyParts(key);
  if (!parts) return '';
  const date = new Date(Date.UTC(Number(String(key).slice(0, 4)), parts.month, parts.day));
  return WEEKDAY_SHORT[date.getUTCDay()];
}

/**
 * Months worth offering in the sheet picker.
 *
 * Derived from the data rather than from a fixed 12-month list: a school that
 * only ever created rosters for one term should not scroll past ten empty
 * months to find them. Always includes the current month so an empty state is
 * still reachable and can explain itself.
 */
export const monthsWithData = (rosters = []) => {
  const seen = new Set();
  flattenAssignments(rosters).forEach((assignment) => seen.add(assignment.key.slice(0, 7)));

  const today = new Date();
  seen.add(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`);

  return [...seen]
    .sort()
    .map((prefix) => {
      const [y, m] = prefix.split('-').map(Number);
      return { year: y, month: m - 1, key: prefix, label: `${MONTH_NAMES[m - 1]} ${y}` };
    });
};

/** Days between a roster's start and end, for the roster list's meta line. */
export const rosterSpanDays = (roster) => {
  const start = toDateKey(roster.startDate);
  const end = toDateKey(roster.endDate) || start;
  const span = daysBetween(start, end);
  return span === null ? 0 : span + 1;
};
