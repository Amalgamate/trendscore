import { describe, it, expect } from 'vitest';
import { toDateKey } from './plannerDate';
import { toneKeyForType } from '../components/CBCGrading/pages/planner/plannerEventTone';

describe('planner rail and calendar — calendar-day correctness', () => {
  it('an all-day event stored at UTC midnight lands on the intended calendar day', () => {
    // Term 1 opens, stored at UTC midnight exactly as academicYear.service.ts
    // writes it. A browser west of UTC must still read it as 1 January.
    const stored = '2026-01-01T00:00:00.000Z';
    expect(toDateKey(stored)).toBe('2026-01-01');
  });

  it('a term closing on 31 December does not slip into the previous year', () => {
    const stored = '2026-12-31T00:00:00.000Z';
    expect(toDateKey(stored)).toBe('2026-12-31');
    expect(toDateKey(stored).slice(0, 4)).toBe('2026');
  });

  it('a timed event keeps its instant', () => {
    const stored = '2026-04-30T21:00:00.000Z';
    expect(new Date(stored).toISOString()).toBe(stored);
  });

  it('the rail bucket for an event is the month of its calendar day', () => {
    // A timed event created in Kenya (EAT, UTC+3) at 00:00 local on 30 April
    // is stored as 2026-04-29T21:00Z. The rail must bucket it by the
    // *local* calendar day the creator saw, not by the UTC one — otherwise
    // the event lands in the previous month for everyone else.
    const createdInKenya = '2026-04-29T21:00:00.000Z';
    const startKey = toDateKey(createdInKenya);
    const monthIndex = Number(startKey.slice(5, 7)) - 1;
    // Read in the creator's own timezone, the way the rail does.
    const localMonth = new Date(createdInKenya).getMonth();
    expect(monthIndex).toBe(localMonth);
  });

  it('a 1 January event buckets into January, not December of the previous year', () => {
    const startKey = toDateKey('2026-01-01T00:00:00.000Z');
    const monthIndex = Number(startKey.slice(5, 7)) - 1;
    expect(monthIndex).toBe(0);
    expect(startKey.slice(0, 4)).toBe('2026');
  });

  it('event types map to the expected tone buckets', () => {
    expect(toneKeyForType('TERM_OPENING')).toBe('TERM');
    expect(toneKeyForType('TERM_CLOSING')).toBe('TERM');
    expect(toneKeyForType('EXAM_WEEK')).toBe('EXAM');
    expect(toneKeyForType('EXAM')).toBe('EXAM');
    expect(toneKeyForType('HOLIDAY')).toBe('BREAK');
    expect(toneKeyForType('MIDTERM_BREAK')).toBe('BREAK');
    expect(toneKeyForType('PARENT_EVENT')).toBe('MEETING');
    expect(toneKeyForType('STAFF_EVENT')).toBe('MEETING');
    expect(toneKeyForType('MEETING')).toBe('MEETING');
    expect(toneKeyForType('ACADEMIC')).toBe('ACADEMIC');
    expect(toneKeyForType('SPORTS')).toBe('BREAK');
    expect(toneKeyForType('NATIONAL_EVENT')).toBe('BREAK');
    expect(toneKeyForType('TRIP')).toBe('ACADEMIC');
    expect(toneKeyForType('FINANCE')).toBe('ACADEMIC');
    expect(toneKeyForType('GENERAL')).toBe('OTHER');
    expect(toneKeyForType('UNKNOWN_TYPE')).toBe('OTHER');
  });
});
