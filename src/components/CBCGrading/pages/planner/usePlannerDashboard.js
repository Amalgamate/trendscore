/**
 * usePlannerDashboard
 *
 * Data layer for the Planner Dashboard. Reads only from endpoints that
 * already exist — no new tables, no new columns, no duplicated records:
 *
 *   GET /config/term/active          current academic year + active term
 *   GET /config/term                 every TermConfig row (term dates)
 *   GET /planner/events?academicYear every event for the year, already
 *                                    filtered by the caller's visibility
 *   GET /duty-rosters                rosters with their assignments
 *
 * Everything derived (term progress, teaching days, next major event, pending
 * duties, calendar buckets) is computed here from those four responses so the
 * dashboard and the rest of the Planner cannot disagree about the same numbers.
 *
 * The active term is resolved from the term dates themselves rather than from
 * `TermConfig.isActive` alone: imported and demo schools frequently leave an
 * old row flagged active, and a dashboard that says "Term 2" in December is
 * worse than one that says "Between terms".
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../../../../services/api';
import {
  addDays,
  countTeachingDays,
  daysBetween,
  eachDayKey,
  percent,
  todayKey,
  toDateKey,
} from './plannerDashboardDate';

/** Event types that close the school, so their days are not teaching days. */
const CLOSURE_TYPES = ['HOLIDAY', 'MIDTERM_BREAK'];

/** Event types that count as a "major" school event for the overview card. */
const MAJOR_TYPES = [
  'TERM_OPENING',
  'TERM_CLOSING',
  'MIDTERM_BREAK',
  'EXAM_WEEK',
  'EXAM',
  'HOLIDAY',
  'NATIONAL_EVENT',
  'PARENT_EVENT',
];

const TERM_ORDER = ['TERM_1', 'TERM_2', 'TERM_3'];

/**
 * How far back the "you may have missed these" list looks, in days.
 * Two weeks: long enough to cover a leave period, short enough that the list
 * stays a nudge rather than a history.
 */
const MISSED_WINDOW_DAYS = 14;

/** "Term 2" from "TERM_2". */
export const termLabel = (term) => (term ? `Term ${String(term).replace('TERM_', '')}` : 'No term');

/**
 * Group TermConfig rows into `{ TERM_1: {...}, TERM_2: {...}, TERM_3: {...} }`
 * for one academic year, keeping the most recently updated row per term.
 */
const groupTermsForYear = (configs, academicYear) => {
  const byTerm = {};
  (configs || [])
    .filter((row) => Number(row.academicYear) === Number(academicYear) && !row.archived)
    .forEach((row) => {
      const existing = byTerm[row.term];
      const rowStamp = new Date(row.updatedAt || row.createdAt || 0).getTime();
      const existingStamp = existing ? new Date(existing.updatedAt || existing.createdAt || 0).getTime() : -1;
      if (!existing || rowStamp >= existingStamp) byTerm[row.term] = row;
    });

  return TERM_ORDER.map((term) => {
    const row = byTerm[term] || null;
    return {
      term,
      label: termLabel(term),
      id: row?.id || null,
      startDate: row ? toDateKey(row.startDate) : '',
      endDate: row ? toDateKey(row.endDate) : '',
      isActive: Boolean(row?.isActive),
      configured: Boolean(row),
    };
  });
};

/**
 * Which term are we actually in?
 *   in_term   — today falls inside a configured term
 *   break     — a term has finished and the next one has not started
 *   before    — nothing has started yet this year
 *   after     — every configured term has finished
 *   unknown   — no term dates configured at all
 */
const resolveTermPosition = (terms, today) => {
  const dated = terms.filter((t) => t.startDate && t.endDate);
  if (!dated.length) return { state: 'unknown', term: null };

  const current = dated.find((t) => t.startDate <= today && today <= t.endDate);
  if (current) return { state: 'in_term', term: current };

  const upcoming = dated.filter((t) => t.startDate > today).sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
  if (upcoming) {
    const finished = dated.filter((t) => t.endDate < today);
    return { state: finished.length ? 'break' : 'before', term: upcoming, previous: finished.at(-1) || null };
  }

  const last = [...dated].sort((a, b) => b.endDate.localeCompare(a.endDate))[0];
  return { state: 'after', term: last };
};

/** Merge two overlapping events into one calendar entry. */
const overlaps = (a, b) => a.startKey <= b.endKey && b.startKey <= a.endKey;

export default function usePlannerDashboard() {
  const [academicYear, setAcademicYear] = useState(() => new Date().getFullYear());
  const [yearPinned, setYearPinned] = useState(false);
  const [terms, setTerms] = useState([]);
  const [events, setEvents] = useState([]);
  const [rosters, setRosters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastLoadedAt, setLastLoadedAt] = useState(null);
  const [today, setToday] = useState(todayKey);
  const requestSequence = useRef(0);

  /** The active term config decides which year the dashboard opens on. */
  const loadActiveTerm = useCallback(async () => {
    try {
      const response = await api.config.getActiveTermConfig();
      const active = response?.data ?? response ?? null;
      if (active?.academicYear) {
        setAcademicYear((previous) => (yearPinned ? previous : Number(active.academicYear)));
      }
    } catch {
      // A school with no term config still gets a working dashboard on the
      // current calendar year; the empty states explain what is missing.
    }
  }, [yearPinned]);

  const load = useCallback(async () => {
    const requestId = ++requestSequence.current;
    setLoading(true);
    setError(null);
    try {
      const [termConfigs, eventResponse, rosterResponse] = await Promise.all([
        api.config.getTermConfigs().catch(() => null),
        api.planner.getEvents({ academicYear }),
        // Duty rosters need the planner app; a school without it must not
        // break the whole dashboard, so this one is allowed to fail quietly.
        api.get('/duty-rosters').catch(() => null),
      ]);
      if (requestId !== requestSequence.current) return;

      const configRows = termConfigs?.data ?? termConfigs ?? [];
      setTerms(groupTermsForYear(configRows, academicYear));
      setEvents(eventResponse?.data ?? eventResponse ?? []);
      setRosters(rosterResponse?.data?.data ?? rosterResponse?.data ?? []);
      setLastLoadedAt(new Date());
    } catch (err) {
      if (requestId !== requestSequence.current) return;
      setError(err?.response?.data?.error?.message || err?.message || 'Could not load the planner.');
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
  }, [academicYear]);

  useEffect(() => {
    loadActiveTerm();
  }, [loadActiveTerm]);

  useEffect(() => {
    load();
  }, [load]);

  // A dashboard left open overnight must roll over to the new day.
  useEffect(() => {
    const tick = () => setToday((previous) => {
      const next = todayKey();
      return next === previous ? previous : next;
    });
    const timer = setInterval(tick, 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const changeYear = useCallback((year) => {
    setYearPinned(true);
    setAcademicYear(Number(year));
  }, []);

  /* ── Calendar-day form of every event ─────────────────────────────────── */

  const calendarEvents = useMemo(() => events
    .map((event) => {
      const startKey = toDateKey(event.startDate);
      const endKey = toDateKey(event.endDate) || startKey;
      if (!startKey) return null;
      return {
        ...event,
        startKey,
        endKey: endKey < startKey ? startKey : endKey,
        allDay: Boolean(event.allDay),
      };
    })
    .filter(Boolean), [events]);

  /* ── Term position and progress ───────────────────────────────────────── */

  const closureKeys = useMemo(() => {
    const keys = new Set();
    calendarEvents
      .filter((event) => CLOSURE_TYPES.includes(event.type))
      .forEach((event) => eachDayKey(event.startKey, event.endKey).forEach((key) => keys.add(key)));
    return keys;
  }, [calendarEvents]);

  /**
   * Teaching days per term, counted the same way as the progress card so the
   * table and the KPI can never disagree. Closure days come from holiday and
   * mid-term-break events, which is where the Planner already stores them.
   */
  const termsWithDays = useMemo(() => terms.map((term) => ({
    ...term,
    teachingDays: term.startDate && term.endDate
      ? countTeachingDays(term.startDate, term.endDate, closureKeys)
      : null,
  })), [terms, closureKeys]);

  const termPosition = useMemo(() => resolveTermPosition(termsWithDays, today), [termsWithDays, today]);

  const termProgress = useMemo(() => {
    const current = termPosition.state === 'in_term' ? termPosition.term : null;
    if (!current) return null;

    const totalTeachingDays = countTeachingDays(current.startDate, current.endDate, closureKeys);
    const elapsedTeachingDays = countTeachingDays(current.startDate, today, closureKeys);
    const calendarDays = (daysBetween(current.startDate, current.endDate) ?? 0) + 1;
    const dayNumber = Math.min(calendarDays, Math.max(1, (daysBetween(current.startDate, today) ?? 0) + 1));

    return {
      ...current,
      totalTeachingDays,
      elapsedTeachingDays,
      calendarDays,
      dayNumber,
      daysLeft: Math.max(0, daysBetween(today, current.endDate) ?? 0),
      teachingProgress: percent(elapsedTeachingDays, totalTeachingDays),
      calendarProgress: percent(dayNumber, calendarDays),
    };
  }, [termPosition, closureKeys, today]);

  /* ── Next major school event ──────────────────────────────────────────── */

  const nextMajorEvent = useMemo(() => {
    const candidates = calendarEvents
      .filter((event) => MAJOR_TYPES.includes(event.type) && event.endKey >= today)
      .sort((a, b) => a.startKey.localeCompare(b.startKey));
    if (!candidates.length) return null;
    const event = candidates[0];
    const ongoing = event.startKey <= today && today <= event.endKey;
    return {
      ...event,
      daysUntil: daysBetween(today, event.startKey) ?? 0,
      ongoing,
    };
  }, [calendarEvents, today]);

  const upcomingEvents = useMemo(() => calendarEvents
    .filter((event) => event.endKey >= today)
    .sort((a, b) => a.startKey.localeCompare(b.startKey))
    .map((event) => ({ ...event, daysUntil: daysBetween(today, event.startKey) ?? 0 })),
  [calendarEvents, today]);

  /* ── What the head teacher may have missed ────────────────────────────── */

  /**
   * Events that have finished recently and are worth a second look.
   *
   * "Missed" is defined narrowly on purpose. A dashboard that lists every past
   * event is an archive, not a nudge, and a head teacher who opens the planner
   * after a week away does not need to be told about a meeting in April. The
   * window is the last `MISSED_WINDOW_DAYS` days, and term milestones and
   * holidays are excluded: nobody "misses" the end of term, it happens to the
   * whole school, and it is already visible in the year rail.
   */
  const missedEvents = useMemo(() => {
    const ignored = new Set(['TERM_OPENING', 'TERM_CLOSING', 'HOLIDAY', 'MIDTERM_BREAK']);
    return calendarEvents
      .filter((event) => event.endKey < today)
      .filter((event) => !ignored.has(event.type))
      .filter((event) => (daysBetween(event.endKey, today) ?? Infinity) <= MISSED_WINDOW_DAYS)
      .sort((a, b) => b.endKey.localeCompare(a.endKey))
      .map((event) => ({ ...event, daysAgo: daysBetween(event.endKey, today) ?? 0 }));
  }, [calendarEvents, today]);

  /* ── This month, for the calendar block ───────────────────────────────── */

  const thisMonth = useMemo(() => {
    const prefix = today.slice(0, 7);
    const monthEvents = calendarEvents
      .filter((event) => event.startKey.startsWith(prefix) || event.endKey.startsWith(prefix))
      .sort((a, b) => a.startKey.localeCompare(b.startKey));
    return {
      monthIndex: Number(today.slice(5, 7)) - 1,
      year: Number(today.slice(0, 4)),
      events: monthEvents,
    };
  }, [calendarEvents, today]);

  /*
   * Events falling inside the *current* term.
   *
   * An event counts if it overlaps the term window at all — a two-week exam
   * block that starts the day before a term ends still belongs to that term,
   * so a plain `startKey >= termStart` test undercounts. During a break there
   * is no current term, so the count is the upcoming term's (matching what the
   * header already reports as "next term") and `termLabel` says which.
   */
  const termEvents = useMemo(() => {
    // `termPosition.term` is the current term in_term, and otherwise the next
    // (break/before) or last (after) term — so one lookup covers every state.
    const term = termPosition.term;
    if (!term?.startDate || !term?.endDate) return { events: [], termLabel: '', inTerm: false };
    const events = calendarEvents.filter(
      (event) => event.startKey <= term.endDate && event.endKey >= term.startDate,
    );
    return {
      events,
      termLabel: term.label || '',
      inTerm: termPosition.state === 'in_term',
    };
  }, [calendarEvents, termPosition]);

  /* ── Pending staff duties ─────────────────────────────────────────────── */

  const dutySummary = useMemo(() => {
    const weekStart = (() => {
      const date = new Date(`${today}T00:00:00Z`);
      const offset = (date.getUTCDay() + 6) % 7;
      date.setUTCDate(date.getUTCDate() - offset);
      return date.toISOString().slice(0, 10);
    })();
    const weekEnd = addDays(weekStart, 6);

    const activeRosters = rosters.filter((roster) => roster.isActive !== false);
    const assignments = activeRosters
      .flatMap((roster) => (roster.assignments || []).map((assignment) => ({
        ...assignment,
        rosterId: roster.id,
        rosterTitle: roster.title,
        dutyKey: toDateKey(assignment.dutyDate),
        teacherName: [assignment.teacher?.firstName, assignment.teacher?.lastName].filter(Boolean).join(' '),
      })))
      .filter((assignment) => assignment.dutyKey);

    const pending = assignments
      .filter((assignment) => assignment.dutyKey >= today)
      .sort((a, b) => a.dutyKey.localeCompare(b.dutyKey));

    const dueToday = assignments.filter((assignment) => assignment.dutyKey === today);
    const thisWeek = assignments.filter((assignment) => assignment.dutyKey >= weekStart && assignment.dutyKey <= weekEnd);

    return {
      rosterCount: rosters.length,
      activeRosterCount: activeRosters.length,
      pendingCount: pending.length,
      dueTodayCount: dueToday.length,
      thisWeekCount: thisWeek.length,
      unassignedToday: activeRosters.length > 0 && dueToday.length === 0,
      next: pending.slice(0, 5),
      weekStart,
      weekEnd,
    };
  }, [rosters, today]);

  /* ── Calendar buckets for the monthly view ────────────────────────────── */

  const eventsByDay = useMemo(() => {
    const map = new Map();
    calendarEvents.forEach((event) => {
      eachDayKey(event.startKey, event.endKey).forEach((key) => {
        const bucket = map.get(key) || [];
        if (!bucket.some((existing) => existing.id === event.id)) bucket.push(event);
        map.set(key, bucket);
      });
    });
    return map;
  }, [calendarEvents]);

  /** Events grouped by month for the academic year overview. */
  const eventsByMonth = useMemo(() => {
    const map = new Map();
    calendarEvents.forEach((event) => {
      const monthIndex = Number(event.startKey.slice(5, 7)) - 1;
      if (Number.isNaN(monthIndex)) return;
      const bucket = map.get(monthIndex) || [];
      bucket.push(event);
      map.set(monthIndex, bucket);
    });
    return map;
  }, [calendarEvents]);

  /* ── Academic milestones ──────────────────────────────────────────────── */
  const milestones = useMemo(() => {
    const items = [];

    terms.forEach((term) => {
      if (term.startDate) {
        items.push({
          id: `${term.term}-open`,
          label: `${term.label} opens`,
          dateKey: term.startDate,
          kind: 'TERM_OPENING',
        });
      }
      if (term.endDate) {
        items.push({
          id: `${term.term}-close`,
          label: `${term.label} closes`,
          dateKey: term.endDate,
          kind: 'TERM_CLOSING',
        });
      }
    });

    calendarEvents
      .filter((event) => ['MIDTERM_BREAK', 'EXAM_WEEK'].includes(event.type))
      .forEach((event) => {
        items.push({
          id: event.id,
          label: event.title || (event.type === 'EXAM_WEEK' ? 'Exam week' : 'Mid-term break'),
          dateKey: event.startKey,
          endKey: event.endKey,
          kind: event.type,
        });
      });

    return items
      .filter((item) => item.dateKey)
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
      .map((item) => ({
        ...item,
        past: item.dateKey < today,
        current: item.dateKey <= today && today <= (item.endKey || item.dateKey),
        daysUntil: daysBetween(today, item.dateKey) ?? 0,
      }));
  }, [terms, calendarEvents, today]);

  /* ── Year-level roll-up ───────────────────────────────────────────────── */

  const yearSummary = useMemo(() => {
    const configuredTerms = terms.filter((term) => term.startDate && term.endDate);
    const firstStart = configuredTerms.map((t) => t.startDate).sort()[0] || '';
    const lastEnd = configuredTerms.map((t) => t.endDate).sort().at(-1) || '';
    return {
      academicYear,
      configuredTermCount: configuredTerms.length,
      totalTerms: terms.length,
      firstStart,
      lastEnd,
      totalEvents: calendarEvents.length,
      totalTeachingDays: configuredTerms.length
        ? configuredTerms.reduce((sum, term) => sum + countTeachingDays(term.startDate, term.endDate, closureKeys), 0)
        : 0,
      fullyConfigured: configuredTerms.length === TERM_ORDER.length,
    };
  }, [terms, calendarEvents, closureKeys, academicYear]);

  /** Overlapping events that the Planner would flag on the All Events tab. */
  const overlapCount = useMemo(() => {
    let count = 0;
    const sorted = [...calendarEvents]
      .filter((event) => !['TERM_OPENING', 'TERM_CLOSING'].includes(event.type))
      .sort((a, b) => a.startKey.localeCompare(b.startKey));
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        if (sorted[j].startKey > sorted[i].endKey) break;
        if (overlaps(sorted[i], sorted[j])) count += 1;
      }
    }
    return count;
  }, [calendarEvents]);

  return {
    academicYear,
    changeYear,
    today,
    loading,
    error,
    lastLoadedAt,
    refresh: load,

    terms,
    termPosition,
    termProgress,
    nextMajorEvent,
    upcomingEvents,
    missedEvents,
    thisMonth,
    termEvents,
    dutySummary,
    eventsByDay,
    eventsByMonth,
    milestones,
    yearSummary,
    overlapCount,
    calendarEvents,
  };
}
