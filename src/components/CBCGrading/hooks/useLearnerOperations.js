/**
 * useLearnerOperations
 *
 * Shared data plumbing for the Student Operations views:
 * Pending Enrollments, Declined Applications and Archived Students.
 *
 * Each view hits its own dedicated backend endpoint (they read different
 * slices of the learner table — unplaced, refused, archived), so this hook
 * keeps the fetch/pagination/refresh bookkeeping in one place instead of
 * repeating it three times.
 */

import { useState, useCallback, useEffect } from 'react';

const useLearnerOperations = (fetcher, { enabled = true, params = {} } = {}) => {
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 50, total: 0, pages: 1 });
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState(null);

  const fetchRows = useCallback(async (query = {}) => {
    if (!enabled) return;
    try {
      setLoading(true);
      setError(null);
      const response = await fetcher({ ...params, ...query });
      if (response?.success) {
        setRows(Array.isArray(response.data) ? response.data : []);
        if (response.pagination) setPagination(response.pagination);
        // Endpoints may return extra collections alongside the rows (the
        // graduates endpoint returns its cohort rail). Keep them available.
        const { success, data, pagination: _pagination, ...rest } = response;
        setMeta(Object.keys(rest).length ? rest : null);
      } else {
        setError(response?.error?.message || 'Unable to load records');
        setRows([]);
      }
    } catch (err) {
      setError(err?.message || 'Unable to load records');
      setRows([]);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, fetcher, JSON.stringify(params)]);

  useEffect(() => {
    fetchRows();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchRows]);

  return { rows, pagination, meta, loading, error, refresh: fetchRows };
};

export default useLearnerOperations;
