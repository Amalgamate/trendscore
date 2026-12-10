/**
 * useAcademicPeriod
 *
 * Single source of truth for "which term/year is this page about?".
 *
 * Every date-sensitive page must open on the school's active TermConfig, not on
 * the browser's calendar year. The header, the invoice run and the reports all
 * mean the same thing by "this term" — the value stored in `TermConfig` with
 * `isActive: true`. Deriving it from `new Date()` produced pages that opened on
 * 2026 while the app header said 2027, so users saw empty or wrong rosters.
 *
 * Behaviour contract:
 *   - Returns a usable period immediately (calendar fallback) so a page can
 *     render without waiting on the network.
 *   - Once the active config resolves, adopts it — but only if the user has not
 *     already chosen a period themselves (a manual selection always wins).
 *   - Re-resolves when the term config changes elsewhere in the app
 *     (`refreshBus.emit('term-config')`, e.g. after saving in Academic
 *     Settings) so an open page follows the school's new active term.
 *
 * @param {Object}  [options]
 * @param {string}  [options.term]      Explicit initial term override.
 * @param {number}  [options.year]      Explicit initial year override.
 * @returns {{
 *   term: string,
 *   academicYear: number,
 *   isActive: boolean,
 *   ready: boolean,
 *   setPeriod: (period: { term?: string, academicYear?: number }) => void,
 *   setTerm: (term: string) => void,
 *   setAcademicYear: (year: number) => void,
 * }}
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../../../services/api';
import { refreshBus } from '../../../utils/refreshBus';
import { resolveAcademicPeriod, normalizeTerm } from '../utils/academicYear';

export default function useAcademicPeriod(options = {}) {
  const { term: initialTerm, year: initialYear } = options;

  const [period, setPeriodState] = useState(() =>
    resolveAcademicPeriod(null, { term: initialTerm, year: initialYear })
  );
  const [ready, setReady] = useState(false);

  // Once the operator picks a term/year by hand we stop overwriting it — their
  // choice is intentional and must survive a background config refresh.
  const userPinned = useRef(Boolean(initialTerm || initialYear));

  const applyActive = useCallback(
    (payload) => {
      const resolved = resolveAcademicPeriod(payload, { term: initialTerm, year: initialYear });
      setPeriodState((previous) => {
        if (userPinned.current) return previous;
        if (previous.term === resolved.term && previous.academicYear === resolved.academicYear) {
          return previous;
        }
        return resolved;
      });
    },
    [initialTerm, initialYear]
  );

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const response = await api.config.getActiveTermConfig();
        if (cancelled) return;
        applyActive(response);
      } catch {
        // No active config, or the request failed: the calendar fallback that
        // is already in state keeps the page usable.
      } finally {
        if (!cancelled) setReady(true);
      }
    };

    const unsubscribe = refreshBus.on('term-config', load);
    load();

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [applyActive]);

  const setTerm = useCallback((nextTerm) => {
    // Only a recognised term is accepted; anything else leaves the state alone
    // rather than silently snapping back to the calendar default.
    const term = normalizeTerm(nextTerm);
    if (!term) return;
    userPinned.current = true;
    setPeriodState((previous) => (previous.term === term ? previous : { ...previous, term }));
  }, []);

  const setAcademicYear = useCallback((nextYear) => {
    const year = Number(nextYear);
    if (!Number.isFinite(year) || year <= 2000) return;
    userPinned.current = true;
    setPeriodState((previous) =>
      previous.academicYear === year ? previous : { ...previous, academicYear: year }
    );
  }, []);

  const setPeriod = useCallback((next) => {
    const term = normalizeTerm(next?.term);
    const year = Number(next?.academicYear);
    if (!term && !Number.isFinite(year)) return;
    userPinned.current = true;
    setPeriodState((previous) => {
      const nextTerm = term || previous.term;
      const nextYear = Number.isFinite(year) && year > 2000 ? year : previous.academicYear;
      if (nextTerm === previous.term && nextYear === previous.academicYear) return previous;
      return { term: nextTerm, academicYear: nextYear, isActive: previous.isActive };
    });
  }, []);

  // Stable identity so pages can safely put this in dependency arrays.
  return useMemo(
    () => ({
      term: period.term,
      academicYear: period.academicYear,
      isActive: period.isActive,
      ready,
      setTerm,
      setAcademicYear,
      setPeriod,
    }),
    [period.term, period.academicYear, period.isActive, ready, setTerm, setAcademicYear, setPeriod]
  );
}
