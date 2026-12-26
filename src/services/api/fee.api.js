import { fetchWithAuth, API_BASE_URL } from './core';
import axiosInstance from './axiosConfig';
import { getAuthItem } from '../../utils/authStorage';

export const feeAPI = {
  getAllFeeStructures: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    return fetchWithAuth(`/fees/structures${query ? `?${query}` : ''}`);
  },
  createFeeStructure: async (data) =>
    fetchWithAuth('/fees/structures', { method: 'POST', body: JSON.stringify(data) }),
  updateFeeStructure: async (id, data) =>
    fetchWithAuth(`/fees/structures/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteFeeStructure: async (id) =>
    fetchWithAuth(`/fees/structures/${id}`, { method: 'DELETE' }),
  cloneFeeStructures: async (data) =>
    fetchWithAuth('/fees/structures/clone', { method: 'POST', body: JSON.stringify(data) }),
  getAllInvoices: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    return fetchWithAuth(`/fees/invoices${query ? `?${query}` : ''}`);
  },
  getInvoiceAggregates: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    return fetchWithAuth(`/fees/invoices/aggregates${query ? `?${query}` : ''}`);
  },
  getLearnerInvoices: async (learnerId) => fetchWithAuth(`/fees/invoices/learner/${learnerId}`),
  getParentFeeCredits: async () => fetchWithAuth('/fees/parent-credits'),
  applyParentFeeCredit: async (invoiceId, scope) => fetchWithAuth('/fees/parent-credits/apply', {
    method: 'POST',
    body: JSON.stringify({ invoiceId, scope }),
  }),
  searchCashierLearners: async (search) => {
    const query = new URLSearchParams({ search }).toString();
    return fetchWithAuth(`/fees/cashier/learners?${query}`);
  },
  getAssignedLearnerFeeSummaries: async () => fetchWithAuth('/fees/assigned-learners'),
  getCashierLearnerInvoices: async (learnerId) => fetchWithAuth(`/fees/cashier/learners/${learnerId}/invoices`),
  getInvoiceById: async (id) => fetchWithAuth(`/fees/invoices/${id}`),
  getLearnerFeeConfigurations: async (learnerId) =>
    fetchWithAuth(`/fees/configurations/learner/${learnerId}`),
  createLearnerFeeConfiguration: async (data) =>
    fetchWithAuth('/fees/configurations', { method: 'POST', body: JSON.stringify(data) }),
  updateLearnerFeeConfiguration: async (id, data) =>
    fetchWithAuth(`/fees/configurations/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  approveLearnerFeeConfiguration: async (id) =>
    fetchWithAuth(`/fees/configurations/${id}/approve`, { method: 'PATCH', body: JSON.stringify({}) }),
  revokeLearnerFeeConfiguration: async (id) =>
    fetchWithAuth(`/fees/configurations/${id}/revoke`, { method: 'PATCH', body: JSON.stringify({}) }),
  deleteLearnerFeeConfiguration: async (id) =>
    fetchWithAuth(`/fees/configurations/${id}`, { method: 'DELETE' }),
  previewLearnerFeeConfiguration: async (data) =>
    fetchWithAuth('/fees/configurations/preview', { method: 'POST', body: JSON.stringify(data) }),
  reviseInvoiceFromConfiguration: async (id, reason) =>
    fetchWithAuth(`/fees/invoices/${id}/revise-configuration`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  createInvoice: async (data) =>
    fetchWithAuth('/fees/invoices', { method: 'POST', body: JSON.stringify(data) }),
  bulkGenerateInvoices: async (data) =>
    fetchWithAuth('/fees/invoices/bulk', { method: 'POST', body: JSON.stringify(data) }),
  markInvoicePaid: async (id, data) =>
    fetchWithAuth(`/fees/invoices/${id}/mark-paid`, { method: 'POST', body: JSON.stringify(data) }),
  bulkMarkInvoicesPaid: async (data) =>
    fetchWithAuth('/fees/invoices/mark-paid/bulk', { method: 'POST', body: JSON.stringify(data) }),
  cancelInvoice: async (id, data = {}) =>
    fetchWithAuth(`/fees/invoices/${id}/cancel`, { method: 'PATCH', body: JSON.stringify(data) }),
  recordPayment: async (data) =>
    fetchWithAuth('/fees/payments', { method: 'POST', body: JSON.stringify(data) }),
  reversePayment: async (id, data = {}) =>
    fetchWithAuth(`/fees/payments/${id}/reverse`, { method: 'PATCH', body: JSON.stringify(data) }),
  getAllFeeTypes: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    return fetchWithAuth(`/fees/types${query ? `?${query}` : ''}`);
  },
  createFeeType: async (data) =>
    fetchWithAuth('/fees/types', { method: 'POST', body: JSON.stringify(data) }),
  updateFeeType: async (id, data) =>
    fetchWithAuth(`/fees/types/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteFeeType: async (id) =>
    fetchWithAuth(`/fees/types/${id}`, { method: 'DELETE' }),
  seedDefaultFeeTypes: async () =>
    fetchWithAuth('/fees/types/seed/defaults', { method: 'POST' }),
  seedDefaultFeeStructures: async (academicYear) =>
    fetchWithAuth('/fees/types/seed/structures', {
      method: 'POST',
      body: JSON.stringify(academicYear ? { academicYear } : {}),
    }),
  getPaymentStats: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    return fetchWithAuth(`/fees/stats${query ? `?${query}` : ''}`);
  },
  /**
   * Carry-forward balances owed by learners who have left the active roll
   * (graduated / dropped out / transferred out). Deliberately excluded from
   * every active fee report — this is the one place they surface.
   */
  getInactiveBalances: async (params = {}) => {
    const query = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''),
    ).toString();
    return fetchWithAuth(`/fees/inactive-balances${query ? `?${query}` : ''}`);
  },
  exportInvoices: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
      const token = getAuthItem('token');
    if (!token) throw new Error('No authentication token found');
    const response = await fetch(`${API_BASE_URL}/fees/invoices/export${query ? `?${query}` : ''}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error('Failed to export invoices');
    return response.blob();
  },
  resetInvoices: async ({ academicYear, term, confirmToken } = {}) =>
    fetchWithAuth('/fees/invoices/reset', {
      method: 'POST',
      body: JSON.stringify({ academicYear, term, confirmToken })
    }),
  sendReminder: async (id, data) =>
    fetchWithAuth(`/fees/invoices/${id}/remind`, { method: 'POST', body: JSON.stringify(data) }),
  bulkSendReminders: async (data) =>
    fetchWithAuth('/fees/invoices/remind/bulk', { method: 'POST', body: JSON.stringify(data) }),
  emailStatement: async (learnerId, data) =>
    fetchWithAuth(`/fees/invoices/learner/${learnerId}/email`, { method: 'POST', body: JSON.stringify(data) }),

  // --- Comments & Pledges ---

  listPledges: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    return fetchWithAuth(`/fees/pledges${query ? `?${query}` : ''}`);
  },

  runPledgeReminders: async () =>
    fetchWithAuth('/fees/pledges/reminders/run', {
      method: 'POST',
      body: JSON.stringify({})
    }),

  getInvoiceComments: async (invoiceId) =>
    fetchWithAuth(`/fees/invoices/${invoiceId}/comments`),

  addComment: async (invoiceId, data) =>
    fetchWithAuth(`/fees/invoices/${invoiceId}/comments`, {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  addPledge: async (invoiceId, data) =>
    fetchWithAuth(`/fees/invoices/${invoiceId}/pledges`, {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  cancelPledge: async (pledgeId, data = {}) =>
    fetchWithAuth(`/fees/pledges/${pledgeId}/cancel`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    }),

  fulfilPledge: async (pledgeId) =>
    fetchWithAuth(`/fees/pledges/${pledgeId}/fulfil`, {
      method: 'PATCH',
      body: JSON.stringify({})
    }),

  // --- Fee Waivers ---

  createWaiver: async (data) =>
    fetchWithAuth('/fees/waivers', { method: 'POST', body: JSON.stringify(data) }),

  listWaivers: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    return fetchWithAuth(`/fees/waivers${query ? `?${query}` : ''}`);
  },

  getWaiverById: async (id) =>
    fetchWithAuth(`/fees/waivers/${id}`),

  approveWaiver: async (id) =>
    fetchWithAuth(`/fees/waivers/${id}/approve`, {
      method: 'PATCH',
      body: JSON.stringify({})
    }),

  rejectWaiver: async (id, data) =>
    fetchWithAuth(`/fees/waivers/${id}/reject`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    }),

  deleteWaiver: async (id) =>
    fetchWithAuth(`/fees/waivers/${id}`, { method: 'DELETE' }),

  resetAllAccounting: async (data) =>
    fetchWithAuth('/fees/maintenance/reset-all', { method: 'POST', body: JSON.stringify(data) }),

  // --- Balances & tracking (Fee Management menu) ---

  /**
   * Per-learner balances. `bucket` ∈ all | owing | cleared | overpaid |
   * sponsored | discounted — applied server-side so the sidebar counts and the
   * table rows always agree.
   */
  getFeeBalances: async (params = {}) => {
    const query = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''),
    ).toString();
    return fetchWithAuth(`/fees/balances${query ? `?${query}` : ''}`);
  },

  getPendingWaivers: async () => fetchWithAuth('/fees/waivers/pending'),

  /**
   * Granted waivers and their effect on collections — the owner's view.
   * The pending queue answers "what needs a decision"; this answers "what did
   * it cost us".
   */
  getWaiverSummary: async (params = {}) => {
    const query = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''),
    ).toString();
    return fetchWithAuth(`/fees/waivers/summary${query ? `?${query}` : ''}`);
  },

  getPendingOverpayments: async () => fetchWithAuth('/fees/overpayments/pending'),

  getPendingReversals: async () => fetchWithAuth('/fees/payments/pending-reversals'),

  /** `groupBy` ∈ by-term | by-tdate | by-pdate */
  trackPayments: async (params = {}) => {
    const query = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''),
    ).toString();
    return fetchWithAuth(`/fees/payments/track${query ? `?${query}` : ''}`);
  },
};
