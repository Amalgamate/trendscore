import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const getActiveTermConfig = vi.fn();

vi.mock('../../../services/api', () => ({
  default: {
    config: {
      getActiveTermConfig: (...args) => getActiveTermConfig(...args),
    },
  },
}));

import useAcademicPeriod from './useAcademicPeriod';
import { getCurrentAcademicYear, getCurrentTerm } from '../utils/academicYear';

describe('useAcademicPeriod', () => {
  beforeEach(() => {
    getActiveTermConfig.mockReset();
  });

  it('starts on the calendar fallback so the page can render immediately', () => {
    getActiveTermConfig.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useAcademicPeriod());

    expect(result.current.term).toBe(getCurrentTerm());
    expect(result.current.academicYear).toBe(getCurrentAcademicYear());
    expect(result.current.ready).toBe(false);
  });

  it('adopts the active term once the config resolves', async () => {
    getActiveTermConfig.mockResolvedValue({
      success: true,
      data: { term: 'TERM_1', academicYear: 2027, isActive: true },
    });

    const { result } = renderHook(() => useAcademicPeriod());

    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.term).toBe('TERM_1');
    expect(result.current.academicYear).toBe(2027);
    expect(result.current.isActive).toBe(true);
  });

  it('keeps a manual selection when the config arrives later', async () => {
    let resolve;
    getActiveTermConfig.mockReturnValue(new Promise((r) => { resolve = r; }));

    const { result } = renderHook(() => useAcademicPeriod());

    // Operator picks Term 2 2029 before the request returns.
    result.current.setTerm('TERM_2');
    result.current.setAcademicYear(2029);

    resolve({ data: { term: 'TERM_1', academicYear: 2027 } });
    await waitFor(() => expect(result.current.ready).toBe(true));

    expect(result.current.term).toBe('TERM_2');
    expect(result.current.academicYear).toBe(2029);
  });

  it('falls back to the calendar when the request fails', async () => {
    getActiveTermConfig.mockRejectedValue(new Error('offline'));

    const { result } = renderHook(() => useAcademicPeriod());

    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.term).toBe(getCurrentTerm());
    expect(result.current.academicYear).toBe(getCurrentAcademicYear());
  });

  it('normalises a term value the operator passes in', async () => {
    getActiveTermConfig.mockResolvedValue({ data: null });

    const { result } = renderHook(() => useAcademicPeriod());
    await waitFor(() => expect(result.current.ready).toBe(true));

    result.current.setTerm('term 3');
    expect(result.current.term).toBe('TERM_3');
  });

  it('ignores a non-numeric academic year', async () => {
    getActiveTermConfig.mockResolvedValue({ data: null });

    const { result } = renderHook(() => useAcademicPeriod());
    await waitFor(() => expect(result.current.ready).toBe(true));

    const before = result.current.academicYear;
    result.current.setAcademicYear('not-a-year');
    expect(result.current.academicYear).toBe(before);
  });
});
