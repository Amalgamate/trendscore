import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardListPreview from './DashboardListPreview';
import { attendanceAPI, dashboardAPI, feeAPI } from '../../../services/api';

vi.mock('../../../services/api', () => ({
  attendanceAPI: { getRecords: vi.fn() },
  dashboardAPI: { getAdminMetrics: vi.fn() },
  feeAPI: { getAllInvoices: vi.fn(), trackPayments: vi.fn() },
  schemeOfWorkAPI: {}, userAPI: {}, transportAPI: {}, hrAPI: {},
}));

describe('dashboard list previews', () => {
  beforeEach(() => vi.clearAllMocks());

  it('loads the overdue population directly', async () => {
    feeAPI.getAllInvoices.mockResolvedValue({ data: [{ invoiceNumber: 'INV-1', learner: { firstName: 'Ada', lastName: 'Test' }, balance: 250 }] });
    render(<DashboardListPreview view="overdue" onBack={() => {}} />);
    expect(await screen.findByText('INV-1')).toBeInTheDocument();
    expect(feeAPI.getAllInvoices).toHaveBeenCalledWith({ overdue: 'true', limit: 'all' });
    fireEvent.change(screen.getByLabelText('Search records'), { target: { value: 'missing' } });
    expect(screen.getByText('No matching records.')).toBeInTheDocument();
  });

  it('changes the attendance population when the status changes', async () => {
    attendanceAPI.getRecords.mockResolvedValue({ data: [] });
    render(<DashboardListPreview view="attendance" onBack={() => {}} />);
    await screen.findByText('No matching records.');
    fireEvent.change(screen.getByLabelText('Attendance status'), { target: { value: 'ABSENT' } });
    await screen.findByText('No matching records.');
    expect(attendanceAPI.getRecords).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'ABSENT' }));
  });

  it('requests the same unassessed cohort as the dashboard', async () => {
    dashboardAPI.getAdminMetrics.mockResolvedValue({ data: { unassessedLearners: [{ firstName: 'Sam', lastName: 'Test' }] } });
    render(<DashboardListPreview view="unassessed" onBack={() => {}} />);
    expect(await screen.findByText('Sam Test')).toBeInTheDocument();
    expect(dashboardAPI.getAdminMetrics).toHaveBeenCalledWith('term', { preview: 'unassessed' });
  });
});
