/**
 * plannerEventTone
 *
 * One palette for the whole Planner module.
 *
 * The Planner has eighteen event types, which is too many colours to read at a
 * glance. They collapse into six tones, and the *tone* is what the calendar
 * block, the rail dot, the accordion marker, the detail popover and the legend
 * all use — so an exam looks the same everywhere it appears. The type itself is
 * still shown as text wherever there is room.
 *
 * The colours are not invented. Every accent below is a token the app already
 * ships, so the planner cannot drift from the rest of the product:
 *
 *   TERM     #030b82  --brand-purple      (the school's own identity)
 *   EXAM     #3b82f6  --brand-accent-1    (blue)
 *   BREAK    #f59e0b  --status-warning    (amber)
 *   MEETING  #e11d48  --brand-accent-2    (rose)
 *   ACADEMIC #0D9488  --brand-secondary   (teal)
 *   OTHER    #6b7280  text.tertiary       (neutral)
 *
 * Each tone carries two things:
 *
 *   `accent`  the saturated colour — the 3px left border, the icon tile, the dot
 *   `fill`    a very light tint of the same hue — the block background
 *
 * Plus Tailwind classes for the places that already use them. Class names are
 * written out in full (never interpolated) so the JIT compiler can see them.
 */

export const TONES = {
  TERM: {
    label: 'Term milestone',
    accent: '#030b82',
    fill: '#eef2ff',
    icon: 'Flag',
    dot: 'bg-indigo-900',
    text: 'text-indigo-900',
    chip: 'bg-indigo-50 text-indigo-900 border-indigo-200',
  },
  EXAM: {
    label: 'Examination',
    accent: '#3b82f6',
    fill: '#eff6ff',
    icon: 'ClipboardCheck',
    dot: 'bg-blue-500',
    text: 'text-blue-800',
    chip: 'bg-blue-50 text-blue-800 border-blue-200',
  },
  BREAK: {
    label: 'Holiday & break',
    accent: '#f59e0b',
    fill: '#fffbeb',
    icon: 'Coffee',
    dot: 'bg-amber-500',
    text: 'text-amber-900',
    chip: 'bg-amber-50 text-amber-900 border-amber-200',
  },
  MEETING: {
    label: 'Meeting',
    accent: '#e11d48',
    fill: '#fff1f2',
    icon: 'Users',
    dot: 'bg-rose-600',
    text: 'text-rose-800',
    chip: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  ACADEMIC: {
    label: 'Academic',
    accent: '#0D9488',
    fill: '#f0fdfa',
    icon: 'BookOpen',
    dot: 'bg-teal-600',
    text: 'text-teal-800',
    chip: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  OTHER: {
    label: 'Other',
    accent: '#6b7280',
    fill: '#f8fafc',
    icon: 'Circle',
    dot: 'bg-slate-400',
    text: 'text-slate-600',
    chip: 'bg-slate-50 text-slate-600 border-slate-200',
  },
};

/**
 * Event type → tone. Every type in the backend enum is listed exactly once.
 */
const TYPE_TO_TONE = {
  TERM_OPENING: 'TERM',
  TERM_CLOSING: 'TERM',
  EXAM: 'EXAM',
  EXAM_WEEK: 'EXAM',
  ASSESSMENT: 'EXAM',
  MIDTERM_BREAK: 'BREAK',
  HOLIDAY: 'BREAK',
  NATIONAL_EVENT: 'BREAK',
  SPORTS: 'BREAK',
  MEETING: 'MEETING',
  PARENT_EVENT: 'MEETING',
  STAFF_EVENT: 'MEETING',
  ACADEMIC: 'ACADEMIC',
  TRIP: 'ACADEMIC',
  FINANCE: 'ACADEMIC',
  GENERAL: 'OTHER',
  OTHER: 'OTHER',
};

/** Display order for legends and filters, most specific first. */
export const TONE_ORDER = ['TERM', 'EXAM', 'BREAK', 'MEETING', 'ACADEMIC', 'OTHER'];

export const toneForType = (type) => TONES[TYPE_TO_TONE[type] || 'OTHER'];

/** The tone key (not the object) — handy for Sets and keys. */
export const toneKeyForType = (type) => TYPE_TO_TONE[type] || 'OTHER';

/** Distinct tone keys present in a list of events, in legend order. */
export const toneKeysIn = (events = []) => {
  const found = new Set(events.map((event) => toneKeyForType(event.type)));
  return TONE_ORDER.filter((key) => found.has(key));
};

/** Human label for an event type, e.g. "EXAM_WEEK" → "Exam week". */
const TYPE_LABELS = {
  GENERAL: 'General',
  ACADEMIC: 'Academic',
  ASSESSMENT: 'Assessment',
  EXAM: 'Examination',
  EXAM_WEEK: 'Exam week',
  TERM_OPENING: 'Term opening',
  TERM_CLOSING: 'Term closing',
  MIDTERM_BREAK: 'Mid-term break',
  HOLIDAY: 'Holiday',
  FINANCE: 'Finance',
  SPORTS: 'Sports',
  TRIP: 'Trip',
  MEETING: 'Meeting',
  STAFF_EVENT: 'Staff event',
  PARENT_EVENT: 'Parent event',
  NATIONAL_EVENT: 'National event',
  OTHER: 'Other',
};

export const typeLabel = (type) => TYPE_LABELS[type] || TONES.OTHER.label;

/**
 * CSS custom properties for one tone, for the inline `style` on an event block.
 * Inline because the accent is data (which tone this event is), not a variant
 * the JIT compiler can enumerate ahead of time.
 *
 *   <div style={toneVars(tone)} className="ev-block">
 *   .ev-block { border-left-color: var(--ev-accent); background: var(--ev-fill); }
 */
export const toneVars = (toneKey) => {
  const tone = TONES[toneKey] || TONES.OTHER;
  return { '--ev-accent': tone.accent, '--ev-fill': tone.fill };
};

/**
 * Agenda states — the traffic scale used by the year rail and the agenda list.
 *
 * The six tones above answer "what kind of event is this?". This answers a
 * different question: "where does it sit relative to today?". A rail that only
 * showed the type palette made a finished term and an overdue exam look the
 * same weight, so the year read as one flat list. Splitting the two concerns
 * lets a month be *tinted* by urgency while its dots stay *typed*.
 *
 * Classes, not hex — the values live in `theme.extend.colors.agenda` in
 * tailwind.config.js. Written out in full so the JIT can see them.
 *
 *   emerald  a term or month that has finished
 *   lime     happening now / in progress
 *   amber    coming up
 *   orange   soon, and dense
 *   red      events that went by unread
 *   slate    nothing scheduled
 */
export const AGENDA_STATES = {
  done: {
    label: 'Completed',
    dot: 'bg-agenda-emerald',
    text: 'text-agenda-emerald',
    ring: 'border-agenda-emerald',
    soft: 'bg-agenda-emerald-soft',
    line: 'bg-agenda-emerald-line',
  },
  current: {
    label: 'In progress',
    dot: 'bg-agenda-lime',
    text: 'text-agenda-lime',
    ring: 'border-agenda-lime',
    soft: 'bg-agenda-lime-soft',
    line: 'bg-agenda-lime-line',
  },
  upcoming: {
    label: 'Upcoming',
    dot: 'bg-agenda-amber',
    text: 'text-agenda-amber',
    ring: 'border-agenda-amber',
    soft: 'bg-agenda-amber-soft',
    line: 'bg-agenda-amber-line',
  },
  soon: {
    label: 'Approaching',
    dot: 'bg-agenda-orange',
    text: 'text-agenda-orange',
    ring: 'border-agenda-orange',
    soft: 'bg-agenda-orange-soft',
    line: 'bg-agenda-orange-line',
  },
  overdue: {
    label: 'Missed',
    dot: 'bg-agenda-red',
    text: 'text-agenda-red',
    ring: 'border-agenda-red',
    soft: 'bg-agenda-red-soft',
    line: 'bg-agenda-red-line',
  },
  empty: {
    label: 'Nothing scheduled',
    dot: 'bg-agenda-slate',
    text: 'text-agenda-slate',
    ring: 'border-agenda-slate',
    soft: 'bg-agenda-slate-soft',
    line: 'bg-agenda-slate-line',
  },
};

export const agendaState = (key) => AGENDA_STATES[key] || AGENDA_STATES.empty;

/**
 * Which agenda state a month is in, given today's month key (`YYYY-MM`).
 *
 * Deliberately month-granular: the rail is a year view, and tinting individual
 * days inside it would turn twelve rows into 365 cells. The month containing
 * today is `current` even if it is half over — "you are here" is more useful
 * than a precise completion percentage at this zoom level.
 */
export const agendaStateForMonth = (monthKey, todayMonthKey, eventCount) => {
  if (!eventCount) return 'empty';
  if (monthKey === todayMonthKey) return 'current';
  return monthKey < todayMonthKey ? 'done' : 'upcoming';
};

