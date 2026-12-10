/**
 * PlannerDashboard
 *
 * The Planner landing view: what is happening, what was missed, and the whole
 * year in one column.
 *
 * Layout
 *   ┌─────────────────────────────────────────────────────────────────────┐
 *   │ Planner                                     [year] [refresh] [+ Event]│
 *   ├─────────────────────────────────────────────────────────────────────┤
 *   │ KPI row: this term · this month · this year · missed                │
 *   ├────────────────────┬────────────────────────────────────────────────┤
 *   │ The year at a      │ Welcome — greeting, date, time, term day       │
 *   │ glance             │                                                │
 *   │                    │ You may have missed these (only if any)        │
 *   │ twelve month rows  │                                                │
 *   │ that open into     │ December 2026 — pastel month grid + key        │
 *   │ an accordion       │                                                │
 *   └────────────────────┴────────────────────────────────────────────────┘
 *
 * The KPI row is deliberately the same four-tile pattern as the Inventory
 * page (see pages/inventory/InventoryItems.jsx) so the two landings read as
 * the same product. It is a *summary strip*, not a dashboard: four windows
 * over the same event list, each one clickable into the view that expands it.
 * Everything below stays list-first — a head teacher still gets "what day is
 * it, what is coming, what went past unread" before any chart.
 *
 * Every value comes from `usePlannerDashboard`, which reads endpoints that
 * already exist. Nothing on this page is a placeholder: a figure that cannot be
 * computed renders as an empty state, never as a zero that looks real.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck,
  CalendarDays,
  CalendarRange,
  Clock,
  Plus,
  RefreshCw,
} from 'lucide-react';

import { KpiCard } from '../../../../design-system/components';
import { TOKENS } from '../../../../design-system/tokens';
import { usePermissions } from '../../../../hooks/usePermissions';
import { getDynamicAcademicYears } from '../../utils/academicYear';

import usePlannerDashboard from './usePlannerDashboard';
import PlannerYearRail from './PlannerYearRail';
import PlannerPastelCalendar from './PlannerPastelCalendar';
import {
  formatDayLong,
  formatDayShort,
  relativeDayLabel,
  todayKey,
} from './plannerDashboardDate';
import { TONES, toneKeyForType, typeLabel } from './plannerEventTone';

/* ── Greeting ────────────────────────────────────────────────────────────── */

const greetingFor = (hour) => {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
};

/**
 * A clock that ticks on its own. The dashboard can be left open all day, so a
 * frozen time would quietly become wrong — and so would the greeting.
 */
const useNow = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
};

/* ── Small pieces ────────────────────────────────────────────────────────── */

/** A single row in the "missed" list. */
const EventLine = ({ event, meta, onOpen }) => {
  const tone = TONES[toneKeyForType(event.type)];
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen && onOpen(event)}
        className="group flex w-full items-baseline gap-2 py-1.5 text-left"
      >
        <span className={`h-1.5 w-1.5 shrink-0 translate-y-[-1px] rounded-full ${tone.dot}`} />
        <span className="w-[52px] shrink-0 text-[10px] font-bold tabular-nums text-slate-500">
          {formatDayShort(event.startKey)}
        </span>
        <span className="min-w-0 flex-1 truncate text-[11px] font-bold text-slate-700 group-hover:text-blue-700">
          {event.title || typeLabel(event.type)}
        </span>
        <span className="shrink-0 text-[10px] font-semibold text-amber-700">{meta}</span>
      </button>
    </li>
  );
};

/* ── Page ────────────────────────────────────────────────────────────────── */

export default function PlannerDashboard({ onNavigate, user, onOpenEvent }) {
  const { can, isAnyRole } = usePermissions();
  const canManageEvents = isAnyRole(['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER']);

  const now = useNow();
  const today = todayKey();

  const {
    academicYear,
    changeYear,
    loading,
    error,
    refresh,
    termPosition,
    termProgress,
    termEvents,
    nextMajorEvent,
    missedEvents,
    thisMonth,
    eventsByDay,
    eventsByMonth,
    yearSummary,
  } = usePlannerDashboard();

  /* The calendar opens on today, and follows the rail when a month is opened. */
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const date = new Date();
    return { year: date.getFullYear(), month: date.getMonth() };
  });
  const [selectedDay, setSelectedDay] = useState(today);

  const handleMonthChange = useCallback((year, month) => {
    setVisibleMonth({ year, month });
    const first = `${year}-${String(month + 1).padStart(2, '0')}-01`;
    const lastDay = new Date(year, month + 1, 0).getDate();
    const last = `${year}-${String(month + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    // Keep the selected day inside the month on screen, so the day detail can
    // never describe something the user cannot see.
    if (selectedDay < first || selectedDay > last) {
      setSelectedDay(today >= first && today <= last ? today : first);
    }
  }, [selectedDay, today]);

  const handleOpenMonthFromRail = useCallback((monthIndex) => {
    setVisibleMonth({ year: academicYear, month: monthIndex });
  }, [academicYear]);

  const navigate = useCallback((page, params) => {
    if (typeof onNavigate === 'function') onNavigate(page, params);
  }, [onNavigate]);

  const greetingName = user?.firstName || user?.name?.split(' ')[0] || '';
  const greeting = greetingFor(now.getHours());
  const clock = now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

  /* Term line: "Term 1 / Day 52 of 92", or an honest state when there is none. */
  const termLine = useMemo(() => {
    if (termPosition.state === 'in_term' && termProgress) {
      return {
        label: termProgress.label,
        detail: `Day ${termProgress.dayNumber} of ${termProgress.calendarDays}`,
        muted: false,
      };
    }
    if (termPosition.state === 'break' || termPosition.state === 'before') {
      return {
        label: termPosition.state === 'break' ? 'Between terms' : 'Before term',
        detail: termPosition.term
          ? `${termPosition.term.label} starts ${formatDayShort(termPosition.term.startDate)}`
          : '',
        muted: false,
      };
    }
    if (termPosition.state === 'after') {
      return { label: 'Year complete', detail: 'All terms have finished', muted: false };
    }
    return { label: 'No term dates', detail: 'Set them in Term Setup', muted: true };
  }, [termPosition, termProgress]);

  /*
   * The four headline figures, same shape as the Inventory page's KPI row.
   *
   * Each one is a plain count of events in a window — no percentages, no
   * derived scores — because these four windows are the questions a head
   * teacher actually asks ("how busy is this term", "did I miss anything").
   * `subvalue` carries the window itself so the number is never ambiguous.
   */
  const kpis = useMemo(() => {
    const monthName = new Date(thisMonth.year, thisMonth.monthIndex, 1)
      .toLocaleDateString(undefined, { month: 'long' });
    const missed = missedEvents.length;
    return [
      {
        key: 'term',
        label: 'Events This Term',
        value: termEvents.termLabel ? termEvents.events.length : '—',
        subvalue: termEvents.termLabel
          ? (termEvents.inTerm ? termEvents.termLabel : `${termEvents.termLabel} · upcoming`)
          : 'No term dates set',
        icon: <CalendarRange size={20} />,
        tone: 'navy',
        orbPosition: 'top-right',
        onClick: () => navigate('annual-planner', { tab: 'events' }),
      },
      {
        key: 'month',
        label: 'Events This Month',
        value: thisMonth.events.length,
        subvalue: monthName,
        icon: <CalendarDays size={20} />,
        tone: 'teal',
        orbPosition: 'bottom-left',
        onClick: () => handleMonthChange(thisMonth.year, thisMonth.monthIndex),
      },
      {
        key: 'year',
        label: 'Events This Year',
        value: yearSummary.totalEvents,
        subvalue: academicYear,
        icon: <CalendarCheck size={20} />,
        tone: 'forest',
        orbPosition: 'bottom-right',
        onClick: () => navigate('annual-planner', { tab: 'events' }),
      },
      {
        key: 'missed',
        label: 'Missed Events',
        value: missed,
        subvalue: missed === 0 ? 'Nothing outstanding' : 'Past 14 days',
        icon: <AlertTriangle size={20} />,
        tone: missed > 0 ? 'crimson' : 'teal',
        orbPosition: 'top-center',
      },
    ];
  }, [termEvents, thisMonth, yearSummary, missedEvents, academicYear, navigate, handleMonthChange]);

  return (
    <div className="space-y-4" style={{ color: TOKENS.colors.text.primary }}>

      {/* ── Page bar ─────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-heading font-semibold tracking-tight text-slate-900">Planner</h1>
          <p className="mt-1 text-sm text-slate-500">
            Term calendar, events and the shape of the year at a glance.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="planner-dashboard-year" className="sr-only">Academic year</label>
          <select
            id="planner-dashboard-year"
            value={academicYear}
            onChange={(event) => changeYear(event.target.value)}
            className="h-10 rounded-[4px] border border-slate-200 bg-white px-3 text-sm font-semibold tabular-nums text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {getDynamicAcademicYears({
              minPast: 4,
              minFuture: 6,
              extraYears: [academicYear],
              order: 'desc',
            }).map((year) => (
              <option key={year} value={year}>{year}</option>
            ))}
          </select>

          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            aria-label="Refresh the planner"
            className="inline-flex h-10 w-10 items-center justify-center rounded-[4px] border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {canManageEvents && (
            <button
              type="button"
              onClick={() => navigate('annual-planner', { tab: 'events' })}
              className="inline-flex h-10 items-center gap-1.5 rounded-[4px] bg-blue-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              Event
            </button>
          )}
        </div>
      </div>

      {/* ── KPI row — mirrors the Inventory page ─────────────────────────── */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <KpiCard
            key={kpi.key}
            label={kpi.label}
            value={kpi.value}
            subvalue={kpi.subvalue}
            subvaluePlacement="block"
            icon={kpi.icon}
            tone={kpi.tone}
            orbPosition={kpi.orbPosition}
            onClick={kpi.onClick}
          />
        ))}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-[4px] border border-rose-200 bg-rose-50 px-3 py-2">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
          <p className="text-xs font-semibold text-rose-700">
            {error} Showing the last values that loaded.
          </p>
        </div>
      )}

      {/* ── Two columns ──────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[248px_minmax(0,1fr)]">

        <PlannerYearRail
          academicYear={academicYear}
          eventsByMonth={eventsByMonth}
          activeMonth={visibleMonth.month}
          onOpenMonth={handleOpenMonthFromRail}
          onOpenEvent={onOpenEvent}
        />

        <div className="flex min-w-0 flex-col gap-3">

          {/* Welcome */}
          <section
            aria-label="Welcome"
            className="rounded-[4px] border border-slate-200 bg-white px-4 py-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-slate-900">
                  {greetingName ? `${greeting}, ${greetingName}.` : `${greeting}.`}
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] font-semibold text-slate-500">
                  <span>{formatDayLong(today)}</span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Clock className="h-3 w-3 text-slate-400" />
                    {clock}
                  </span>
                </p>
              </div>

              <div className="shrink-0 text-right">
                <p className={`text-[10px] font-bold uppercase tracking-wider ${termLine.muted ? 'text-slate-400' : 'text-blue-600'}`}>
                  {termLine.label}
                </p>
                <p className="mt-0.5 text-[11px] font-bold tabular-nums text-slate-700">
                  {termLine.detail}
                </p>
              </div>
            </div>

            {nextMajorEvent && (
              <div className="mt-2.5 flex items-center gap-1.5 border-t border-slate-100 pt-2">
                <CalendarDays className="h-3 w-3 shrink-0 text-slate-400" />
                <p className="min-w-0 flex-1 truncate text-[11px] font-semibold text-slate-500">
                  <span className="font-extrabold text-slate-700">{nextMajorEvent.title}</span>
                  {' '}
                  {nextMajorEvent.ongoing
                    ? 'is on now'
                    : relativeDayLabel(nextMajorEvent.startKey).toLowerCase()}
                </p>
              </div>
            )}
          </section>

          {/* Missed events — the block disappears entirely when there is nothing */}
          {missedEvents.length > 0 && (
            <section
              aria-label="Events you may have missed"
              className="rounded-[4px] border border-amber-200 bg-amber-50/70 px-4 py-2.5"
            >
              <div className="mb-1 flex items-baseline justify-between gap-2">
                <h2 className="text-[11px] font-extrabold text-amber-900">You may have missed these</h2>
                <span className="text-[10px] font-bold tabular-nums text-amber-700">
                  {missedEvents.length}
                </span>
              </div>
              <ul className="divide-y divide-amber-100">
                {missedEvents.slice(0, 4).map((event) => (
                  <EventLine
                    key={event.id}
                    event={event}
                    meta={relativeDayLabel(event.endKey).replace(' ago', '')}
                    onOpen={onOpenEvent}
                  />
                ))}
              </ul>
              {missedEvents.length > 4 && (
                <button
                  type="button"
                  onClick={() => navigate('annual-planner', { tab: 'events' })}
                  className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 hover:underline"
                >
                  {missedEvents.length - 4} more
                  <ArrowRight className="h-2.5 w-2.5" />
                </button>
              )}
            </section>
          )}

          {/* This month */}
          <PlannerPastelCalendar
            year={visibleMonth.year}
            month={visibleMonth.month}
            onMonthChange={handleMonthChange}
            eventsByDay={eventsByDay}
            selectedKey={selectedDay}
            onSelectDay={setSelectedDay}
            academicYear={academicYear}
            onOpenEvent={onOpenEvent}
          />

          {/* Footer: only what the year summary can actually prove */}
          <p className="px-0.5 text-[10px] font-semibold text-slate-400">
            {yearSummary.configuredTermCount === 0
              ? 'No term dates set for this year — Term Setup has the details.'
              : `${yearSummary.configuredTermCount} of ${yearSummary.totalTerms} terms set · ${yearSummary.totalEvents} event${yearSummary.totalEvents === 1 ? '' : 's'}`}
            {can('ACCESS_TIMETABLE') && (
              <>
                {' · '}
                <button
                  type="button"
                  onClick={() => navigate('planner-timetable')}
                  className="font-bold text-slate-500 hover:text-blue-700 hover:underline"
                >
                  Timetable
                </button>
              </>
            )}
          </p>

        </div>
      </div>
    </div>
  );
}
