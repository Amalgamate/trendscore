import { describe, expect, it } from 'vitest';
import {
  classKeyOf,
  classLabelOf,
  buildClassOptions,
  filterByClass,
} from './transportClassFilter';

const row = (grade, stream = '') => ({ learner: { grade, stream } });

describe('transport class filter', () => {
  it('keys by grade, and grade+stream when a stream is present', () => {
    expect(classKeyOf(row('GRADE_1'))).toBe('GRADE_1');
    expect(classKeyOf(row('GRADE_1', 'A'))).toBe('GRADE_1::A');
    expect(classKeyOf(row('', 'A'))).toBe('');
    expect(classKeyOf({})).toBe('');
  });

  it('renders human labels', () => {
    expect(classLabelOf('GRADE_1')).toBe('Grade 1');
    expect(classLabelOf('GRADE_1::A')).toBe('Grade 1 A');
  });

  it('counts students per class and sorts naturally (Grade 2 before Grade 10)', () => {
    const rows = [
      row('GRADE_1'), row('GRADE_1'), row('GRADE_2'),
      row('GRADE_10'), row('GRADE_1', 'A'),
    ];
    expect(buildClassOptions(rows)).toEqual([
      { key: 'GRADE_1', label: 'Grade 1', count: 2 },
      { key: 'GRADE_1::A', label: 'Grade 1 A', count: 1 },
      { key: 'GRADE_2', label: 'Grade 2', count: 1 },
      { key: 'GRADE_10', label: 'Grade 10', count: 1 },
    ]);
  });

  it('skips rows without a grade', () => {
    expect(buildClassOptions([row(''), row('GRADE_1')])).toHaveLength(1);
  });

  it('filters to one class and returns everything for "all"', () => {
    const rows = [row('GRADE_1'), row('GRADE_2'), row('GRADE_1', 'A')];
    expect(filterByClass(rows, 'all')).toHaveLength(3);
    expect(filterByClass(rows, 'GRADE_1')).toEqual([row('GRADE_1')]);
    expect(filterByClass(rows, 'GRADE_1::A')).toEqual([row('GRADE_1', 'A')]);
  });
});
