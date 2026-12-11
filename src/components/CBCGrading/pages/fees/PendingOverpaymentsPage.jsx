/**
 * Pending Overpayments
 *
 * Invoices holding a credit nobody has allocated yet. The money is already
 * banked and sitting in Tuition Deposits — it is not a receivable, and it is
 * not revenue either, which is exactly why it needs a queue: an unallocated
 * credit is a liability that grows stale and eventually gets refunded in
 * cash when it could have settled a sibling's invoice.
 *
 * Age is shown rather than date, because "38 days old" is the number that
 * drives the decision.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowUpCircle, Search } from 'lucide-react';
import api from '../../../../services/api';
import FeeScreenShell, { formatDate, formatKes, money } from './FeeScreenShell';

const daysSince = (value) => {
  if (!value) return null;
  const ms = Date.now() - new Date(value).getTime();
  return Number.isNaN(ms) ? null : Math.max(0, Math.floor(ms / 86_400_000));
};

const PendingOverpaymentsPage = () => {
  const [rows, setRows] = useState([]);
  const [totals, setTotals] = useState({ credit: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await api.fees.getPendingOverpayments();
      if (response?.success) {
        setRows(response.data || []);
        setTotals(response.totals || { credit: 0 });
      } else {
        setError(response?.error?.message || 'Unable to load overpayments');
        setRows([]);
      }
    } catch (err) {
      setError(err?.message || 'Unable to load overpayments');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((r) => {
      const l = r.learner || {};
      return (
        `${l.firstName} ${l.lastName}`.toLowerCase().includes(term)
        || String(l.admissionNumber || '').toLowerCase().includes(term)
        || String(r.invoiceNumber || '').toLowerCase().includes(term)
      );
    });
  }, [rows, search]);

  const columns = [
    {
      key: 'learner',
      header: 'Learner',
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-gray-900">
            {r.learner ? `${r.learner.firstName} ${r.learner.lastName}` : '—'}
          </p>
          <p className="text-caption text-gray-500">
            {r.learner?.admissionNumber || '—'} · {String(r.learner?.grade || '').replace(/_/g, ' ')}
          </p>
        </div>
      ),
    },
    {
      key: 'invoiceNumber',
      header: 'Invoice',
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate text-gray-800">{r.invoiceNumber}</p>
          <p className="text-caption text-gray-500">
            {String(r.term || '').replace('_', ' ')} {r.academicYear}
          </p>
        </div>
      ),
    },
    { key: 'totalAmount', header: 'Billed', align: 'right', render: (r) => money(r.totalAmount) },
    { key: 'paidAmount', header: 'Received', align: 'right', render: (r) => money(r.paidAmount) },
    {
      key: 'credit',
      header: 'Credit held',
      align: 'right',
      render: (r) => (
        <span className="font-medium tabular-nums text-blue-700">{formatKes(r.credit)}</span>
      ),
    },
    {
      key: 'age',
      header: 'Age',
      align: 'right',
      render: (r) => {
        const days = daysSince(r.payments?.[0]?.paymentDate || r.updatedAt);
        if (days === null) return '—';
        return (
          <span className={`tabular-nums ${days > 90 ? 'text-rose-700' : days > 30 ? 'text-amber-700' : 'text-gray-700'}`}>
            {days}d
          </span>
        );
      },
    },
    {
      key: 'last',
      header: 'Last payment',
      render: (r) => {
        const p = r.payments?.[0];
        if (!p) return '—';
        return (
          <div className="min-w-0">
            <p className="text-gray-700">{formatDate(p.paymentDate)}</p>
            <p className="text-caption text-gray-500">
              {p.paymentMethod}{p.referenceNumber ? ` · ${p.referenceNumber}` : ''}
            </p>
          </div>
        );
      },
    },
  ];

  const exportCsv = () => {
    const headers = ['Admission No', 'Learner', 'Invoice', 'Term', 'Year', 'Billed', 'Received', 'Credit', 'Last payment'];
    const lines = filtered.map((r) => [
      r.learner?.admissionNumber, `${r.learner?.firstName || ''} ${r.learner?.lastName || ''}`.trim(),
      r.invoiceNumber, r.term, r.academicYear, r.totalAmount, r.paidAmount, r.credit,
      r.payments?.[0]?.paymentDate || '',
    ]);
    const csv = [headers.join(','), ...lines.map((l) => l.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
    const url = window.URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `pending-overpayments-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);
  };

  return (
    <FeeScreenShell
      title="Pending Overpaid"
      subtitle="Credits held on invoices that have not been allocated to another invoice or refunded."
      icon={ArrowUpCircle}
      stats={[
        { label: 'Invoices', value: rows.length },
        { label: 'Credit held', value: money(totals.credit), tone: 'text-blue-700' },
      ]}
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search learner or invoice number…"
      onExport={exportCsv}
      onRefresh={load}
      loading={loading}
      error={error}
      rows={filtered}
      columns={columns}
      emptyIcon={Search}
      emptyTitle="No unallocated credits"
      emptyMessage="Every overpayment has been allocated or refunded."
    />
  );
};

export default PendingOverpaymentsPage;
