import { describe, it, expect } from 'vitest';
import {
  buildRosterSheet,
  flattenAssignments,
  monthBounds,
  monthWeekRows,
  monthsWithData,
  rangeLabel,
  weekdayShort,
} from '../components/CBCGrading/pages/planner/dutyRosterCompile';

/** One assignment, shaped like the API returns it (dutyDate as UTC midnight). */
const assignment = (id, teacherId, day, extra = {}) => ({
  id,
  teacherId,
  dutyDate: `${day}T00:00:00.000Z`,
  role: extra.role ?? null,
  notes: null,
  teacher: {
    id: teacherId,
    firstName: extra.firstName ?? teacherId,
    lastName: extra.lastName ?? 'Teacher',
  },
});

const roster = (id, title, assignments, extra = {}) => ({
  id,
  title,
  frequency: 'DAILY',
  startDate: `${extra.startDate ?? '2026-12-01'}T00:00:00.000Z`,
  endDate: extra.endDate === null ? null : `${extra.endDate ?? '2026-12-31'}T00:00:00.000Z`,
  isActive: true,
  reminderEnabled: true,
  createdById: 'admin',
  assignments,
});

describe('duty roster sheet — month arithmetic', () => {
  it('a month is split into four rows that cover every day exactly once', () => {
    const rows = monthWeekRows(2026, 11); // December 2026
    expect(rows).toHaveLength(4);
    expect(rows[0].startKey).toBe('2026-12-01');
    expect(rows[0].endKey).toBe('2026-12-07');
    expect(rows[3].endKey).toBe('2026-12-31');
    // No gaps, no overlaps.
    for (let i = 1; i < rows.length; i += 1) {
      const previous = new Date(`${rows[i - 1].endKey}T00:00:00Z`).getUTCDate();
      expect(new Date(`${rows[i].startKey}T00:00:00Z`).getUTCDate()).toBe(previous + 1);
    }
  });

  it('the fourth row stops at the last day of a short month', () => {
    const rows = monthWeekRows(2026, 1); // February 2026, 28 days
    expect(rows[3].endKey).toBe('2026-02-28');
  });

  it('February in a leap year ends on the 29th', () => {
    const rows = monthWeekRows(2028, 1);
    expect(rows[3].endKey).toBe('2028-02-29');
  });

  it('the first row starts on the 1st, not on the Monday of that week', () => {
    // 1 December 2026 is a Tuesday. A Monday-anchored row would start on 30 Nov
    // and quietly pull a November duty into the December sheet.
    const rows = monthWeekRows(2026, 11);
    expect(rows[0].startKey).toBe('2026-12-01');
  });

  it('monthBounds handles a 31-day month', () => {
    expect(monthBounds(2026, 0)).toEqual({ first: '2026-01-01', last: '2026-01-31' });
  });
});

describe('duty roster sheet — label formatting', () => {
  it('a range inside one month is short', () => {
    expect(rangeLabel('2026-12-01', '2026-12-07')).toBe('1 – 7 Dec');
  });

  it('a range that crosses a month edge names both months', () => {
    expect(rangeLabel('2026-12-29', '2027-01-04')).toBe('29 Dec – 4 Jan');
  });

  it('weekday names come from the calendar day, not the instant', () => {
    // 2026-12-01 is a Tuesday.
    expect(weekdayShort('2026-12-01')).toBe('Tue');
    expect(weekdayShort('2026-12-06')).toBe('Sun');
  });
});

describe('duty roster sheet — compilation', () => {
  it('groups duties into the week that contains them', () => {
    const sheet = buildRosterSheet([
      roster('r1', 'Weeknight duty', [
        assignment('a1', 't1', '2026-12-01', { firstName: 'Amina' }),
        assignment('a2', 't2', '2026-12-05', { firstName: 'Baraka' }),
        assignment('a3', 't1', '2026-12-15', { firstName: 'Amina' }),
      ]),
    ], 2026, 11);

    expect(sheet.hasData).toBe(true);
    expect(sheet.weeks[0].teachers.map((t) => t.name)).toEqual(['Amina Teacher', 'Baraka Teacher']);
    expect(sheet.weeks[1].teachers).toHaveLength(0);
    expect(sheet.weeks[2].teachers.map((t) => t.name)).toEqual(['Amina Teacher']);
  });

  it('one teacher on two days in a week is one row listing both days', () => {
    const sheet = buildRosterSheet([
      roster('r1', 'Duty', [
        assignment('a1', 't1', '2026-12-01', { firstName: 'Amina' }),
        assignment('a2', 't1', '2026-12-04', { firstName: 'Amina' }),
      ]),
    ], 2026, 11);

    expect(sheet.weeks[0].teachers).toHaveLength(1);
    expect(sheet.weeks[0].teachers[0].days.map((d) => d.weekday)).toEqual(['Tue', 'Fri']);
  });

  it('counts distinct teachers, not distinct duties', () => {
    const sheet = buildRosterSheet([
      roster('r1', 'Duty', [
        assignment('a1', 't1', '2026-12-01'),
        assignment('a2', 't1', '2026-12-02'),
        assignment('a3', 't2', '2026-12-03'),
      ]),
    ], 2026, 11);

    expect(sheet.dutyCount).toBe(3);
    expect(sheet.teacherCount).toBe(2);
  });

  it('ignores duties outside the month on screen', () => {
    const sheet = buildRosterSheet([
      roster('r1', 'Duty', [
        assignment('a1', 't1', '2026-11-30'),
        assignment('a2', 't2', '2026-12-02'),
        assignment('a3', 't3', '2027-01-01'),
      ]),
    ], 2026, 11);

    expect(sheet.dutyCount).toBe(1);
    expect(sheet.weeks.flatMap((w) => w.teachers).map((t) => t.name)).toEqual(['t2 Teacher']);
  });

  it('reports which rosters contributed, so the header can name them', () => {
    const sheet = buildRosterSheet([
      roster('r1', 'Weeknight duty', [assignment('a1', 't1', '2026-12-02')]),
      roster('r2', 'Weekend duty', [assignment('a2', 't2', '2026-12-05')]),
      roster('r3', 'March only', [assignment('a3', 't3', '2026-03-05')]),
    ], 2026, 11);

    expect(sheet.rosters.map((r) => r.title).sort()).toEqual(['Weekend duty', 'Weeknight duty']);
  });

  it('an empty month says so instead of rendering a broken grid', () => {
    const sheet = buildRosterSheet([], 2026, 11);
    expect(sheet.hasData).toBe(false);
    expect(sheet.weeks).toHaveLength(4);
    expect(sheet.weeks.every((w) => w.teachers.length === 0)).toBe(true);
  });

  it('a teacher without a name is labelled, not rendered blank', () => {
    const sheet = buildRosterSheet([
      roster('r1', 'Duty', [{
        id: 'a1',
        teacherId: 't1',
        dutyDate: '2026-12-02T00:00:00.000Z',
        role: null,
        teacher: null,
      }]),
    ], 2026, 11);

    expect(sheet.weeks[0].teachers[0].name).toBe('Unnamed teacher');
  });

  it('carries the role through to the sheet', () => {
    const sheet = buildRosterSheet([
      roster('r1', 'Duty', [assignment('a1', 't1', '2026-12-02', { role: 'Gate' })]),
    ], 2026, 11);

    expect(sheet.weeks[0].teachers[0].role).toBe('Gate');
  });

  it('an all-day duty stored at UTC midnight stays on its calendar day', () => {
    // The exact bug class the planner had: reading this with getDate() shifts
    // it to the 30th for any browser west of UTC.
    const sheet = buildRosterSheet([
      roster('r1', 'Duty', [assignment('a1', 't1', '2026-12-01')]),
    ], 2026, 11);

    expect(sheet.weeks[0].teachers[0].days[0].key).toBe('2026-12-01');
    expect(sheet.weeks[0].teachers[0].days[0].weekday).toBe('Tue');
  });
});

describe('duty roster sheet — month picker', () => {
  it('offers only months that hold duties, plus the current month', () => {
    const months = monthsWithData([
      roster('r1', 'Duty', [
        assignment('a1', 't1', '2026-03-05'),
        assignment('a2', 't2', '2026-03-06'),
      ]),
    ]);

    const keys = months.map((m) => m.key);
    expect(keys).toContain('2026-03');
    const now = new Date();
    const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    expect(keys).toContain(thisMonth);
    // A month with nothing in it is not offered.
    expect(keys).not.toContain('2026-07');
  });

  it('lists months in calendar order', () => {
    const months = monthsWithData([
      roster('r1', 'Duty', [
        assignment('a1', 't1', '2026-11-05'),
        assignment('a2', 't2', '2026-03-05'),
      ]),
    ]);
    const keys = months.map((m) => m.key);
    expect([...keys].sort()).toEqual(keys);
  });
});

describe('duty roster sheet — flattening', () => {
  it('drops assignments with an unusable date instead of inventing one', () => {
    const flat = flattenAssignments([
      roster('r1', 'Duty', [
        { id: 'a1', teacherId: 't1', dutyDate: 'not-a-date', teacher: { firstName: 'X', lastName: 'Y' } },
        assignment('a2', 't2', '2026-12-02'),
      ]),
    ]);
    expect(flat).toHaveLength(1);
    expect(flat[0].id).toBe('a2');
  });

  it('sorts by day, then by teacher name', () => {
    const flat = flattenAssignments([
      roster('r1', 'Duty', [
        assignment('a1', 't2', '2026-12-05', { firstName: 'Zawadi' }),
        assignment('a2', 't1', '2026-12-05', { firstName: 'Amina' }),
        assignment('a3', 't3', '2026-12-01', { firstName: 'Moses' }),
      ]),
    ]);
    expect(flat.map((a) => a.name)).toEqual(['Moses Teacher', 'Amina Teacher', 'Zawadi Teacher']);
  });
});
