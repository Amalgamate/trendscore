/**
 * PlannerPastelCalendar
 *
 * The month grid on the Planner Dashboard.
 *
 * This is a real calendar, not a heat map. Each event is its own block with an
 * icon chip, a title and a time — so the month answers "what is happening on
 * Thursday" by reading, not by decoding a colour.
 *
 * Rules that keep a busy month legible:
 *
 *   1. Colour identifies the *kind* of event, never the day. A day with three
 *      different events shows three differently coloured blocks. A day is never
 *      flooded with one tone, because that would claim the whole day is closed
 *      when it is not.
 *   2. Every block is a light tint of its accent with a 3px accent edge on the
 *      left, and a 15px icon tile in the full accent. The shape is readable
 *      before the text is.
 *   3. A cell shows at most `MAX_VISIBLE` blocks, then "+N more". Clicking the
 *      overflow expands that week's row so every event is visible at once —
 *      nothing is ever hidden behind a counter with no way to open it.
 *   4. Clicking a block opens a popover with the full detail, anchored beside
 *      the block. There is no permanent side column, so the grid keeps the
 *      full width of the page.
 *
 * Multi-day events (a holiday, an exam week) legitimately appear on every day
 * they cover. That is what a calendar does, and it is why the same title
 * repeats across a week rather than hiding behind a single bar.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Circle,
  ClipboardCheck,
  Coffee,
  Flag,
  Users,
  X,
} from 'lucide-react';

import {
  buildMonthGrid,
  formatDayLong,
  monthShort,
  todayKey,
} from './plannerDashboardDate';
import {
  TONES,
  TONE_ORDER,
  toneKeyForType,
  toneKeysIn,
  typeLabel,
} from './plannerEventTone';

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** How many blocks fit in a cell before the "+N more" overflow. */
const MAX_VISIBLE = 3;

/** Lucide component for a tone's icon. */
const TONE_ICONS = {
  Flag,
  ClipboardCheck,
  Coffee,
  Users,
  BookOpen,
  Circle,
};

const ToneIcon = ({ toneKey, className }) => {
  const Icon = TONE_ICONS[TONES[toneKey]?.icon] || Circle;
  return <Icon className={className} strokeWidth={2.4} />;
};

/** "09:00 – 10:00", or a human label for all-day and multi-day events. */
const timeLabel = (event, dayKey) => {
  if (event.allDay) {
    if (event.endKey && event.endKey !== event.startKey) {
      return dayKey === event.startKey ? 'Starts today' : 'All day';
    }
    return 'All day';
  }
  const start = new Date(event.startDate);
  if (Number.isNaN(start.getTime())) return '';
  const from = start.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const endDate = event.endDate ? new Date(event.endDate) : null;
  if (!endDate || Number.isNaN(endDate.getTime())) return from;
  const to = endDate.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return from === to ? from : `${from} – ${to}`;
};

/* ── One event block ─────────────────────────────────────────────────────── */

const EventBlock = ({ event, dayKey, onOpen, compact = true }) => {
  const toneKey = toneKeyForType(event.type);
  const tone = TONES[toneKey];

  return (
    <button
      type="button"
      onClick={(clickEvent) => {
        clickEvent.stopPropagation();
        onOpen(event, clickEvent.currentTarget);
      }}
      title={event.title || typeLabel(event.type)}
      style={{ borderLeftColor: tone.accent, backgroundColor: tone.fill }}
      className="flex w-full items-start gap-1 rounded-[3px] border-l-[3px] px-1 py-[3px] text-left transition-[filter] hover:brightness-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
    >
      <span
        aria-hidden="true"
        style={{ backgroundColor: tone.accent }}
        className="mt-px flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-[3px] text-white"
      >
        <ToneIcon toneKey={toneKey} className="h-[9px] w-[9px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={`block truncate text-label font-semibold leading-tight text-slate-800 ${compact ? '' : 'whitespace-normal'}`}
        >
          {event.title || typeLabel(event.type)}
        </span>
        {compact && (
          <span className="block truncate text-caption leading-tight text-slate-500">
            {timeLabel(event, dayKey)}
          </span>
        )}
      </span>
    </button>
  );
};

/* ── Detail popover ──────────────────────────────────────────────────────── */

const DetailPopover = ({ event, anchorRect, onClose, onOpenEvent }) => {
  const ref = useRef(null);
  const [position, setPosition] = useState({ top: 0, left: 0 });

  useEffect(() => {
    if (!anchorRect) return;
    const width = 288;
    const margin = 10;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;

    // Prefer the right of the block; flip left when it would overflow.
    let left = anchorRect.right + margin;
    if (left + width > viewportW - margin) left = anchorRect.left - width - margin;
    if (left < margin) left = margin;

    // Keep the card inside the viewport vertically.
    let top = anchorRect.top;
    const estimatedHeight = 260;
    if (top + estimatedHeight > viewportH - margin) top = viewportH - estimatedHeight - margin;
    if (top < margin) top = margin;

    setPosition({ top, left });
  }, [anchorRect]);

  useEffect(() => {
    const onKey = (keyEvent) => { if (keyEvent.key === 'Escape') onClose(); };
    const onPointer = (pointerEvent) => {
      if (ref.current && !ref.current.contains(pointerEvent.target)) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
    };
  }, [onClose]);

  if (!event) return null;

  const toneKey = toneKeyForType(event.type);
  const tone = TONES[toneKey];
  const today = todayKey();
  const isPast = event.endKey < today;
  const isOngoing = event.startKey <= today && today <= event.endKey;

  const status = isPast
    ? { label: 'Past', bg: '#f3f4f6', fg: '#6b7280' }
    : isOngoing
      ? { label: 'Happening now', bg: '#d1fae5', fg: '#047857' }
      : { label: 'Upcoming', bg: '#dbeafe', fg: '#1d4ed8' };

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`${event.title || typeLabel(event.type)} details`}
      style={{ top: position.top, left: position.left, width: 288 }}
      className="fixed z-50 overflow-hidden rounded-[4px] border border-slate-200 bg-white shadow-lg"
    >
      <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2.5">
        <span
          style={{ backgroundColor: tone.accent }}
          className="flex h-6 w-6 items-center justify-center rounded-[4px] text-white"
        >
          <ToneIcon toneKey={toneKey} className="h-3 w-3" />
        </span>
        <span className="min-w-0 flex-1 truncate text-[11px] font-extrabold uppercase tracking-wide text-slate-600">
          {typeLabel(event.type)}
        </span>
        <span
          className="shrink-0 rounded-full px-2 py-0.5 text-caption font-bold"
          style={{ backgroundColor: status.bg, color: status.fg }}
        >
          {status.label}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close details"
          className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="px-3 py-3">
        <p className="text-[13px] font-extrabold leading-snug text-slate-900">
          {event.title || typeLabel(event.type)}
        </p>
        <p className="mt-0.5 text-[11px] font-semibold text-slate-500">
          {formatDayLong(event.startKey)}
          {event.endKey && event.endKey !== event.startKey
            ? ` – ${formatDayLong(event.endKey)}`
            : ''}
          {event.allDay ? ' · All day' : ` · ${timeLabel(event, event.startKey)}`}
        </p>

        {event.description && (
          <p className="mt-2 border-t border-slate-100 pt-2 text-[11px] leading-relaxed text-slate-600">
            {event.description}
          </p>
        )}

        {event.location && (
          <div className="mt-2 flex items-baseline gap-2 border-t border-slate-100 pt-2">
            <span className="w-[62px] shrink-0 text-[10px] font-bold uppercase tracking-wide text-slate-400">Where</span>
            <span className="min-w-0 flex-1 text-[11px] font-semibold text-slate-700">{event.location}</span>
          </div>
        )}

        {onOpenEvent && (
          <button
            type="button"
            onClick={() => { onOpenEvent(event); onClose(); }}
            style={{ backgroundColor: tone.accent }}
            className="mt-3 w-full rounded-[4px] px-3 py-1.5 text-[11px] font-bold text-white transition-[filter] hover:brightness-110"
          >
            Open event
          </button>
        )}
      </div>
    </div>
  );
};

/* ── Calendar ────────────────────────────────────────────────────────────── */

export default function PlannerPastelCalendar({
  year,
  month,
  onMonthChange,
  eventsByDay,
  selectedKey,
  onSelectDay,
  academicYear,
  onOpenEvent,
}) {
  const today = todayKey();
  const grid = useMemo(() => buildMonthGrid(year, month), [year, month]);
  const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;

  const [activeTones, setActiveTones] = useState(() => new Set(TONE_ORDER));
  const [expandedWeek, setExpandedWeek] = useState(null);
  const [popover, setPopover] = useState(null);

  const monthLabel = useMemo(
    () => new Date(year, month, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
    [year, month],
  );

  /** Filter the month's events down to the tones the user has switched on. */
  const filterFor = useCallback((events) => events
    .filter((event) => activeTones.has(toneKeyForType(event.type)))
    .sort((a, b) => {
      // All-day and multi-day events sit above timed ones, then by title.
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return String(a.title || '').localeCompare(String(b.title || ''));
    }), [activeTones]);

  const monthEvents = useMemo(() => {
    const seen = new Set();
    const list = [];
    grid.forEach((key) => {
      if (!key.startsWith(monthPrefix)) return;
      (eventsByDay.get(key) || []).forEach((event) => {
        if (seen.has(event.id)) return;
        seen.add(event.id);
        list.push(event);
      });
    });
    return list;
  }, [grid, eventsByDay, monthPrefix]);

  const availableTones = useMemo(() => toneKeysIn(monthEvents), [monthEvents]);

  /** Tone counts for the month, used to keep the filter pills honest. */
  const toneCounts = useMemo(() => {
    const counts = {};
    monthEvents.forEach((event) => {
      const key = toneKeyForType(event.type);
      counts[key] = (counts[key] || 0) + 1;
    });
    return counts;
  }, [monthEvents]);

  // When the month changes, keep only the filters that still apply, and never
  // leave the set empty — an empty filter set renders a blank grid, which reads
  // as "nothing is scheduled" when the truth is "everything is hidden".
  useEffect(() => {
    setExpandedWeek(null);
    setActiveTones((previous) => {
      const kept = [...previous].filter((key) => availableTones.includes(key));
      if (kept.length === 0) return new Set(availableTones);
      if (kept.length === previous.size) return previous;
      return new Set(kept);
    });
  }, [availableTones]);

  const toggleTone = (toneKey) => {
    setActiveTones((previous) => {
      const next = new Set(previous);
      if (next.has(toneKey)) {
        // Never let the last filter be switched off — an empty grid reads as
        // "nothing is scheduled" when the truth is "everything is hidden".
        if (next.size === 1) return previous;
        next.delete(toneKey);
      } else {
        next.add(toneKey);
      }
      return next;
    });
  };

  const step = (delta) => {
    const next = new Date(year, month + delta, 1);
    onMonthChange(next.getFullYear(), next.getMonth());
  };

  const goToToday = () => {
    const now = new Date();
    onMonthChange(now.getFullYear(), now.getMonth());
    if (onSelectDay) onSelectDay(today);
  };

  const handleOpen = useCallback((event, element) => {
    setPopover({ event, rect: element ? element.getBoundingClientRect() : null });
  }, []);

  // Group the grid into weeks so an expanded row can span all seven columns.
  const weeks = useMemo(() => {
    const rows = [];
    for (let i = 0; i < grid.length; i += 7) rows.push(grid.slice(i, i + 7));
    return rows;
  }, [grid]);

  return (
    <section
      aria-label={`${monthLabel} calendar`}
      className="flex flex-col rounded-[4px] border border-slate-200 bg-white"
    >
      <header className="flex items-center gap-2 border-b border-slate-100 px-3.5 py-2.5">
        <h2 className="truncate text-xs font-extrabold text-slate-800">{monthLabel}</h2>
        <span className="shrink-0 rounded-[3px] bg-slate-100 px-1.5 py-px text-[10px] font-bold tabular-nums text-slate-500">
          {academicYear}
        </span>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => step(-1)}
            aria-label="Previous month"
            className="flex h-6 w-6 items-center justify-center rounded-[4px] border border-slate-200 text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-800"
          >
            <ChevronLeft className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => step(1)}
            aria-label="Next month"
            className="flex h-6 w-6 items-center justify-center rounded-[4px] border border-slate-200 text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-800"
          >
            <ChevronRight className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={goToToday}
            className="ml-1 rounded-[4px] border border-slate-200 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-600 transition-colors hover:bg-slate-50"
          >
            Today
          </button>
        </div>
      </header>

      {/* Filter pills — only the tones present this month */}
      {availableTones.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 px-3.5 py-2">
          <span className="mr-0.5 text-caption font-bold uppercase tracking-wider text-slate-400">Show</span>
          {availableTones.map((toneKey) => {
            const tone = TONES[toneKey];
            const on = activeTones.has(toneKey);
            return (
              <button
                key={toneKey}
                type="button"
                onClick={() => toggleTone(toneKey)}
                aria-pressed={on}
                style={on ? { backgroundColor: tone.fill, borderColor: tone.accent, color: tone.accent } : undefined}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                  on ? '' : 'border-slate-200 bg-white text-slate-400'
                }`}
              >
                <span
                  aria-hidden="true"
                  style={{ backgroundColor: on ? tone.accent : '#cbd5e1' }}
                  className="h-1.5 w-1.5 rounded-full"
                />
                {tone.label}
                <span className="tabular-nums opacity-70">{toneCounts[toneKey] || 0}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="p-2">
        <div className="grid grid-cols-7 gap-px border border-slate-200 bg-slate-200">
          {WEEKDAY_LABELS.map((label) => (
            <div
              key={label}
              className="bg-slate-50 px-1.5 py-1.5 text-caption font-bold uppercase tracking-wider text-slate-400"
            >
              {label}
            </div>
          ))}

          {weeks.map((week, weekIndex) => {
            const isExpanded = expandedWeek === weekIndex;
            const weekKey = week[0];

            return (
              <React.Fragment key={weekKey}>
                {week.map((key) => {
                  const allEvents = eventsByDay.get(key) || [];
                  const dayEvents = filterFor(allEvents);
                  const inMonth = key.startsWith(monthPrefix);
                  const isToday = key === today;
                  const isSelected = selectedKey === key;
                  const overflow = dayEvents.length > MAX_VISIBLE;
                  const visible = overflow ? dayEvents.slice(0, MAX_VISIBLE) : dayEvents;
                  const hiddenCount = dayEvents.length - visible.length;

                  return (
                    <div
                      key={key}
                      onClick={() => onSelectDay && onSelectDay(key)}
                      className={`flex min-h-[84px] flex-col gap-[3px] bg-white p-1 ${
                        inMonth ? '' : 'bg-slate-50/60'
                      } ${isSelected ? 'ring-2 ring-inset ring-blue-500' : ''} ${
                        isToday ? 'bg-blue-50/70' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums ${
                            isToday
                              ? 'bg-blue-600 text-white'
                              : inMonth
                                ? 'text-slate-700'
                                : 'text-slate-300'
                          }`}
                        >
                          {Number(key.slice(-2))}
                        </span>
                        {allEvents.length > dayEvents.length && (
                          <span
                            className="text-[9px] font-bold text-slate-300"
                            title={`${allEvents.length - dayEvents.length} hidden by the filter`}
                          >
                            {allEvents.length - dayEvents.length} hidden
                          </span>
                        )}
                      </div>

                      {inMonth && visible.map((event) => (
                        <EventBlock
                          key={event.id}
                          event={event}
                          dayKey={key}
                          onOpen={handleOpen}
                        />
                      ))}

                      {inMonth && hiddenCount > 0 && (
                        <button
                          type="button"
                          onClick={(clickEvent) => {
                            clickEvent.stopPropagation();
                            setExpandedWeek(weekIndex);
                          }}
                          className="rounded-[3px] px-1 text-left text-caption font-bold text-slate-500 hover:bg-slate-100 hover:text-blue-700"
                        >
                          +{hiddenCount} more
                        </button>
                      )}
                    </div>
                  );
                })}

                {/* Expanded week — every event in the row, in full */}
                {isExpanded && (
                  <div className="col-span-7 border-t-2 border-blue-600 bg-slate-50 px-3 py-2.5">
                    <div className="mb-1.5 flex items-center justify-between">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                        Week of {formatDayLong(week[0])}
                      </p>
                      <button
                        type="button"
                        onClick={() => setExpandedWeek(null)}
                        className="inline-flex items-center gap-1 rounded-[3px] px-1.5 py-0.5 text-[10px] font-bold text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                      >
                        <X className="h-2.5 w-2.5" /> Close
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {week.flatMap((key) => filterFor(eventsByDay.get(key) || [])
                        .map((event) => (
                          <div key={`${key}-${event.id}`} className="w-[196px]">
                            <p className="mb-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-400">
                              {formatDayLong(key)}
                            </p>
                            <EventBlock event={event} dayKey={key} onOpen={handleOpen} compact={false} />
                          </div>
                        )))}
                      {week.every((key) => filterFor(eventsByDay.get(key) || []).length === 0) && (
                        <p className="text-[11px] font-semibold text-slate-400">Nothing scheduled this week.</p>
                      )}
                    </div>
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* Key — only the tones actually on screen */}
      <div className="border-t border-slate-100 px-3.5 py-2">
        {availableTones.length > 0 ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {availableTones.map((toneKey) => {
              const tone = TONES[toneKey];
              return (
                <span key={toneKey} className="inline-flex items-center gap-1.5">
                  <span
                    style={{ backgroundColor: tone.accent }}
                    className="flex h-3 w-3 items-center justify-center rounded-[2px] text-white"
                  >
                    <ToneIcon toneKey={toneKey} className="h-[7px] w-[7px]" />
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500">{tone.label}</span>
                </span>
              );
            })}
          </div>
        ) : (
          <p className="text-[10px] font-semibold text-slate-400">
            Nothing scheduled in {monthShort(`${monthPrefix}-01`)}.
          </p>
        )}
      </div>

      {popover && (
        <DetailPopover
          event={popover.event}
          anchorRect={popover.rect}
          onClose={() => setPopover(null)}
          onOpenEvent={onOpenEvent}
        />
      )}
    </section>
  );
}
