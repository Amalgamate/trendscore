import { fetchWithAuth } from './core';

const buildQuery = (params = {}) => {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '' || value === 'all') return;
    query.set(key, value);
  });
  const text = query.toString();
  return text ? `?${text}` : '';
};

export const dashboardAPI = {
  getSetupStatus: async () =>
    fetchWithAuth('/dashboard/setup-status'),
  getKeyDates: async () =>
    fetchWithAuth('/dashboard/key-dates'),
  getStarterMetrics: async () =>
    fetchWithAuth('/dashboard/starter'),
  getSecondaryMetrics: async () =>
    fetchWithAuth('/dashboard/secondary'),
  getAdminMetrics: async (filter = 'today', options = {}) => {
    const query = new URLSearchParams({ filter });
    if (options.fresh) query.set('fresh', '1');
    if (options.preview) query.set('preview', options.preview);
    return fetchWithAuth(`/dashboard/admin?${query.toString()}`);
  },
  getPulse: async (limit = 100) =>
    fetchWithAuth(`/pulse/today?limit=${limit}`),
  getTeacherMetrics: async (filter = 'today') =>
    fetchWithAuth(`/dashboard/teacher?filter=${filter}`),
  getStudentMetrics: async () =>
    fetchWithAuth('/dashboard/student'),
  getParentMetrics: async () =>
    fetchWithAuth('/dashboard/parent'),
  getAccountantMetrics: async (filter = 'term') =>
    fetchWithAuth(`/dashboard/admin?filter=${filter}`),
  getInsights: async (fresh = false) =>
    fetchWithAuth(`/dashboard/insights${fresh ? '?fresh=1' : ''}`),
  getOperationsInsights: async () =>
    fetchWithAuth('/dashboard/operations-insights'),
  getIntelligenceSummary: async () =>
    fetchWithAuth('/dashboard/intelligence-summary'),
  getAssessmentOperations: async (filters = {}) =>
    fetchWithAuth(`/dashboard/assessment-operations${buildQuery(filters)}`),
  getAcademicIntelligence: async (filters = {}) =>
    fetchWithAuth(`/dashboard/academic-intelligence${buildQuery(filters)}`),
};
