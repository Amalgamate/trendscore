/**
 * PlannerYearRail
 *
 * The left-hand column of the Planner Dashboard: the whole academic year as a
 * twelve-step vertical timeline.
 *
 * Design intent — this is the "at a glance" column, so it must stay scannable
 * even for a school with a hundred events:
 *
 *   • One continuous connector line runs down the rail, with a node per month.
 *     The line is what makes it read as a year rather than twelve unrelated
 *     rows; it is drawn once behind the list (not per row) so it never breaks
 *     at a row boundary or doubles up under the accordion.
 *   • The node colour is an *agenda state* — finished / now / upcoming /
 *     nothing — so the shape of the year is legible before any text is read.
 *     A month with events also carries up to three *type* dots, which answer a
 *     different question ("what kind of things happen in March?").
 *   • The month containing today is the only filled node. It is the "you are
 *     here" marker, and making it the sole solid shape means it is findable at
 *     a glance in a list of twelve.
 *   • Clicking a row opens it into an accordion listing that month's events.
 *     Only one month is open at a time — opening a second closes the first, so
 *     the column never grows past the viewport and the twelve months remain
 *     reachable without scrolling far.
 *   • A month with no events stays visible but recedes. Hiding empty months
 *     would make the year look shorter than it is.
 *
 * Colours come from `theme.extend.colors.agenda` in tailwind.config.js, via
 * `AGENDA_STATES` in plannerEventTone.js. Nothing here is a hex literal.
 *
 * Everything is driven by calendar-day keys (`YYYY-MM-DD`), never instants, so
 * a term opening on 1 January cannot appear under December for a browser west
 * of UTC.
 */

import React, { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';

import {
  formatDayShort,
  monthShort,
} from './plannerDashboardDate';
import {
  AGENDA_STATES,
  TONES,
  agendaState,
  agendaStateForMonth,
  toneKeyForType,
  typeLabel,
} from './plannerEventTone';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Distinct tone keys in a month, most specific first, capped at three. */
const TONE_PRIORITY = ['TERM', 'EXAM', 'BREAK', 'MEETING', 'ACADEMIC', 'OTHER'];

const tonesIn = (events) => {
  const found = new Set(events.map((event) => toneKeyForType(event.type)));
  return TONE_PRIORITY.filter((key) => found.has(key)).slice(0, 3);
};

/** "Term 1 opens" / "Term 1 opens, Mid-term exam +2". */
const summarise = (events) => {
  if (!events.length) return 'Nothing scheduled';
  const first = events[0].title || typeLabel(events[0].type);
  if (events.length === 1) return first;
  return `${first} +${events.length - 1}`;
};

/** "15 – 18 Feb" or "2 Dec" for the accordion line. */
const eventDates = (event) => {
  if (!event.endKey || event.endKey === event.startKey) return formatDayShort(event.startKey);
  return `${formatDayShort(event.startKey)} – ${formatDayShort(event.endKey)}`;
};

/** Stable id for a month's accordion panel. */
const panelIdFor = (index) => `planner-year-month-${index}`;

/** Today as `YYYY-MM`, compared against each month's key. */
const todayMonthKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

/**
 * The list of one month's events.
 *
 * Each entry is its own small timeline node: a dot on the connector, then the
 * title and dates. `onOpenEvent` is optional — the rail still reads correctly
 * without it, it just is not clickable.
 */
const EventAccordion = ({ events, onOpenEvent }) => (
  <ul className="space-y-1.5">
    {events.map((event) => {
      const tone = TONES[toneKeyForType(event.type)];
      return (
        <li key={event.id} className="relative pl-4">
          {/* Branch line from the month node to this event. */}
          <span
            aria-hidden="true"
            className="absolute left-0 top-2.5 h-1.5 w-1.5 rounded-full bg-agenda-slate"
          />
          <button
            type="button"
            onClick={() => onOpenEvent && onOpenEvent(event)}
            className="group flex w-full items-start gap-2 rounded-[4px] px-1 py-0.5 text-left transition-colors hover:bg-white"
          >
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${tone.dot}`} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold leading-snug text-slate-700 group-hover:text-blue-700">
                {event.title || typeLabel(event.type)}
              </span>
              <span className="mt-0.5 block truncate text-[11px] font-medium leading-snug text-slate-400">
                {eventDates(event)}
                {' · '}
                {typeLabel(event.type)}
              </span>
            </span>
          </button>
        </li>
      );
    })}
  </ul>
);

export default function PlannerYearRail({
  academicYear,
  eventsByMonth,
  activeMonth,
  onOpenMonth,
  onOpenEvent,
}) {
  const [openMonth, setOpenMonth] = useState(() => (activeMonth >= 0 ? activeMonth : null));
  const currentMonthKey = useMemo(todayMonthKey, []);

  const months = useMemo(() => Array.from({ length: 12 }, (_, index) => {
    const events = (eventsByMonth.get(index) || [])
      .slice()
      .sort((a, b) => a.startKey.localeCompare(b.startKey));
    const monthKey = `${academicYear}-${String(index + 1).padStart(2, '0')}`;
    const stateKey = agendaStateForMonth(monthKey, currentMonthKey, events.length);
    return {
      index,
      monthKey,
      name: MONTH_NAMES[index],
      short: monthShort(`${monthKey}-01`),
      events,
      tones: tonesIn(events),
      summary: summarise(events),
      state: stateKey,
      stateClasses: agendaState(stateKey),
      isNow: monthKey === currentMonthKey,
    };
  }), [eventsByMonth, academicYear, currentMonthKey]);

  const totalEvents = months.reduce((sum, month) => sum + month.events.length, 0);
  const busyMonths = months.filter((month) => month.events.length > 0).length;

  const toggle = (index) => {
    const next = openMonth === index ? null : index;
    setOpenMonth(next);
    if (next !== null && onOpenMonth) onOpenMonth(next);
  };

  return (
    <section
      aria-label={`Academic year ${academicYear} at a glance`}
      className="flex flex-col overflow-hidden rounded-[4px] border border-slate-200 bg-white lg:max-h-[calc(100vh-9rem)] lg:overflow-y-auto"
    >
      <header className="flex items-baseline justify-between border-b border-slate-100 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-900">The year at a glance</h2>
        <span className="text-[11px] font-semibold tabular-nums text-slate-400">{academicYear}</span>
      </header>

      {/* On a narrow screen the rail would push the calendar a whole screen
          down, so below `lg` the twelve months become a horizontal strip of
          nodes on a single connector. The accordion below it still lists the
          open month's events. */}
      <div className="relative flex gap-1 overflow-x-auto border-b border-slate-100 px-3 py-3 lg:hidden">
        {/* Horizontal connector behind the strip. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-4 right-4 top-[1.55rem] h-px bg-agenda-slate-line"
        />
        {months.map((month) => {
          const isOpen = openMonth === month.index;
          return (
            <button
              key={month.index}
              type="button"
              onClick={() => toggle(month.index)}
              aria-expanded={isOpen}
              aria-controls={panelIdFor(month.index)}
              aria-label={`${month.name}, ${month.events.length} event${month.events.length === 1 ? '' : 's'}`}
              className="relative z-10 flex shrink-0 flex-col items-center gap-1 px-1"
            >
              <span
                className={[
                  'flex h-7 w-7 items-center justify-center rounded-full border-2 text-[10px] font-semibold tabular-nums transition-colors',
                  month.isNow ? `${month.stateClasses.soft} ${month.stateClasses.ring} ${month.stateClasses.text}` : 'bg-white',
                  month.isNow
                    ? ''
                    : isOpen
                      ? 'border-slate-400 text-slate-700'
                      : `${month.stateClasses.ring} ${month.state === 'empty' ? 'text-slate-300' : month.stateClasses.text}`,
                ].join(' ')}
              >
                {String(month.index + 1).padStart(2, '0')}
              </span>
              {month.tones.length > 0 && (
                <span className="flex items-center justify-center gap-0.5">
                  {month.tones.slice(0, 2).map((key) => (
                    <span key={key} className={`h-1 w-1 rounded-full ${TONES[key].dot}`} />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* The timeline. The connector is one absolutely-positioned line behind
          the list rather than a border on each row, so it stays continuous
          across the open accordion and never restarts between months. */}
      <ol className="relative hidden lg:block">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-6 left-[1.7rem] top-6 w-px bg-agenda-slate-line"
        />
        {months.map((month) => {
          const isOpen = openMonth === month.index;
          const isEmpty = month.events.length === 0;
          const panelId = panelIdFor(month.index);
          const state = month.stateClasses;

          return (
            <li key={month.index} className="relative">
              <button
                type="button"
                onClick={() => toggle(month.index)}
                aria-expanded={isOpen}
                aria-controls={panelId}
                className={[
                  'group flex w-full items-start gap-3 px-3 py-2 text-left transition-colors',
                  isOpen ? state.soft : 'hover:bg-slate-50',
                  isEmpty ? 'opacity-60' : '',
                ].join(' ')}
              >
                {/* Node — filled only for the current month. */}
                <span className="relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center">
                  <span
                    className={[
                      'flex h-3 w-3 items-center justify-center rounded-full border-2 bg-white transition-transform group-hover:scale-110',
                      state.ring,
                    ].join(' ')}
                  >
                    {month.isNow && <span className={`h-1.5 w-1.5 rounded-full ${state.dot}`} />}
                  </span>
                </span>

                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-1.5">
                    <span
                      className={[
                        'text-xs font-semibold leading-tight',
                        isEmpty ? 'text-slate-400' : 'text-slate-800',
                      ].join(' ')}
                    >
                      {month.name}
                    </span>
                    {month.isNow && (
                      <span className={`text-[10px] font-semibold uppercase tracking-wider ${state.text}`}>
                        now
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] font-medium leading-snug text-slate-400">
                    {month.summary}
                  </span>
                </span>

                <span className="flex shrink-0 items-center gap-2">
                  {month.tones.length > 0 && (
                    <span className="flex items-center gap-0.5">
                      {month.tones.map((key) => (
                        <span key={key} className={`h-1.5 w-1.5 rounded-full ${TONES[key].dot}`} />
                      ))}
                    </span>
                  )}
                  {!isEmpty && (
                    <span className="flex items-center gap-1.5">
                      <span className="text-[10px] font-semibold tabular-nums text-slate-400">
                        {month.events.length}
                      </span>
                      <ChevronDown
                        className={`h-3 w-3 text-slate-300 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                      />
                    </span>
                  )}
                </span>
              </button>

              {isOpen && !isEmpty && (
                <div id={panelId} className={`border-t border-slate-200/70 px-3 pb-2.5 pl-[3.25rem] pt-2 ${state.soft}`}>
                  <EventAccordion events={month.events} onOpenEvent={onOpenEvent} />
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {/* Narrow screens: only the open month shows its events, below the strip. */}
      {openMonth !== null && months[openMonth] && months[openMonth].events.length > 0 && (
        <div className={`border-b border-slate-100 px-3 py-2.5 lg:hidden ${months[openMonth].stateClasses.soft}`}>
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            {months[openMonth].name}
          </p>
          <EventAccordion events={months[openMonth].events} onOpenEvent={onOpenEvent} />
        </div>
      )}

      <footer className="mt-auto flex items-center justify-between gap-2 border-t border-slate-100 px-4 py-2.5">
        <p className="text-[11px] font-medium text-slate-400">
          {totalEvents === 0
            ? 'No events recorded for this year yet.'
            : `${totalEvents} event${totalEvents === 1 ? '' : 's'} across ${busyMonths} month${busyMonths === 1 ? '' : 's'}`}
        </p>
        {/* Legend — three swatches are enough to explain the whole scale. */}
        {totalEvents > 0 && (
          <div className="flex shrink-0 items-center gap-2">
            {['done', 'current', 'upcoming'].map((key) => (
              <span key={key} className="flex items-center gap-1" title={AGENDA_STATES[key].label}>
                <span className={`h-1.5 w-1.5 rounded-full ${AGENDA_STATES[key].dot}`} />
              </span>
            ))}
          </div>
        )}
      </footer>
    </section>
  );
}
