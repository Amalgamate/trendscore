import { fetchWithAuth } from './core';

export const schemeOfWorkAPI = {
  getAll: async (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return fetchWithAuth(`/schemes${queryString ? `?${queryString}` : ''}`);
  },
  getById: async (id) => fetchWithAuth(`/schemes/${id}`),
  create: async (data) =>
    fetchWithAuth('/schemes', { method: 'POST', body: JSON.stringify(data) }),
  update: async (id, data) =>
    fetchWithAuth(`/schemes/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  updateStatus: async (id, status) =>
    fetchWithAuth(`/schemes/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) }),
  review: async (id, data) =>
    fetchWithAuth(`/schemes/${id}/review`, { method: 'POST', body: JSON.stringify(data) }),
  delete: async (id) =>
    fetchWithAuth(`/schemes/${id}`, { method: 'DELETE' }),
  /**
   * Week rows pre-filled from the KICD catalogue, spread across the real term
   * dates.
   *
   * Pass either `learningAreaId` (the KICD curriculum id), or `learningArea`
   * (the school's name) plus `grade` — the server resolves the name to the
   * catalogue row, since the scheme form stores names, not ids.
   */
  getCatalogueWeeks: async ({ learningAreaId, learningArea, grade, term, academicYear }) => {
    const params = { term, academicYear: String(academicYear) };
    if (learningAreaId) params.learningAreaId = learningAreaId;
    else { params.learningArea = learningArea; params.grade = grade; }
    return fetchWithAuth(`/schemes/catalogue?${new URLSearchParams(params).toString()}`);
  },
  /** Planned-vs-taught rollup for the dashboard and scheme list. */
  getProgress: async (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return fetchWithAuth(`/schemes/progress${queryString ? `?${queryString}` : ''}`);
  },
};
