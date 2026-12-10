import { describe, it, expect } from 'vitest';
import { normalizeTerm, resolveAcademicPeriod, getCurrentAcademicYear, getCurrentTerm } from './academicYear';

describe('normalizeTerm', () => {
  it('accepts the stored enum and the ways humans write it', () => {
    expect(normalizeTerm('TERM_1')).toBe('TERM_1');
    expect(normalizeTerm('Term 2')).toBe('TERM_2');
    expect(normalizeTerm('term-3')).toBe('TERM_3');
    expect(normalizeTerm('t1')).toBe('TERM_1');
    expect(normalizeTerm('2')).toBe('TERM_2');
  });

  it('returns null for values the API would reject', () => {
    expect(normalizeTerm('')).toBeNull();
    expect(normalizeTerm(null)).toBeNull();
    expect(normalizeTerm(undefined)).toBeNull();
    expect(normalizeTerm('TERM_4')).toBeNull();
    expect(normalizeTerm('all')).toBeNull();
  });
});

describe('resolveAcademicPeriod', () => {
  it('prefers the active term config over the calendar', () => {
    // This is the bug: the calendar says one thing, the school is billing
    // against another. The config must win.
    const period = resolveAcademicPeriod({ term: 'TERM_1', academicYear: 2027 });
    expect(period).toEqual({ term: 'TERM_1', academicYear: 2027, isActive: true });
  });

  it('unwraps a { data } envelope', () => {
    const period = resolveAcademicPeriod({ data: { term: 'TERM_2', academicYear: 2028 } });
    expect(period).toEqual({ term: 'TERM_2', academicYear: 2028, isActive: true });
  });

  it('falls back to the calendar when there is no active config', () => {
    const period = resolveAcademicPeriod(null);
    expect(period.term).toBe(getCurrentTerm());
    expect(period.academicYear).toBe(getCurrentAcademicYear());
    expect(period.isActive).toBe(false);
  });

  it('falls back when the payload is incomplete or nonsense', () => {
    expect(resolveAcademicPeriod({ term: 'TERM_1' }).isActive).toBe(false);
    expect(resolveAcademicPeriod({ academicYear: 2027 }).isActive).toBe(false);
    expect(resolveAcademicPeriod({ term: 'TERM_9', academicYear: 2027 }).isActive).toBe(false);
    expect(resolveAcademicPeriod({ term: 'TERM_1', academicYear: 0 }).isActive).toBe(false);
  });

  it('honours an explicit fallback so a page can pin a period', () => {
    const period = resolveAcademicPeriod(null, { term: 'TERM_3', year: 2029 });
    expect(period).toEqual({ term: 'TERM_3', academicYear: 2029, isActive: false });
  });

  it('ignores an invalid fallback year', () => {
    const period = resolveAcademicPeriod(null, { term: 'TERM_2', year: 'not-a-year' });
    expect(period.term).toBe('TERM_2');
    expect(period.academicYear).toBe(getCurrentAcademicYear());
  });
});
