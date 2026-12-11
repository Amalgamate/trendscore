/**
 * Track Payments
 *
 * Three reports over the same ledger, selected by `groupBy`:
 *
 *   by-term   — one row per term × academic year. The reconciliation view: it
 *               answers "how much did Term 2 collect, and by what method".
 *   by-tdate  — one row per day the money arrived. Answers "what came in this
 *               week".
 *   by-pdate  — one row per invoice due date. Answers "how much of what fell
 *               due on this date has actually been paid".
 *
 * by-tdate and by-pdate are genuinely different reports, not relabelled copies:
 * a parent can settle a Term 2 invoice in Term 3, and only the due-date view
 * attributes that money to Term 2. Collapsing them would quietly misstate one
 * of the two questions.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarRange, CalendarCheck, CalendarClock, AlertCircle,
} from 'lucide-react';
import api from '../../../../services/api';
import FeeScreenShell, { formatDate, money } from './FeeScreenShell';

const GROUPS = {
  'by-term': {
    label: 'By Term',
    icon: CalendarRange,
    subtitle: 'Collections grouped by term and academic year — the reconciliation view.',
    header: 'Term',
  },
  'by-tdate': {
    label: 'By Transaction Date',
    icon: CalendarClock,
    subtitle: 'Collections grouped by the day the money was received.',
    header: 'Received On',
  },
  'by-pdate': {
    label: 'By Payment Due Date',
    icon: CalendarCheck,
    subtitle: 'Collections grouped by the due date of the invoice they settled.',
    header: 'Due Date',
  },
};

const METHOD_LABEL = {
  CASH: 'Cash',
  MPESA: 'M-Pesa',
  BANK_TRANSFER: 'Bank',
  CHEQUE: 'Cheque',
  CARD: 'Card',
  OTHER: 'Other',
};

const TrackPaymentsPage = ({ groupBy: initialGroup = 'by-term' }) => {
  const [groupBy, setGroupBy] = useState(initialGroup);
  const [rows, setRows] = useState([]);
  const [totals, setTotals] = useState({ count: 0, amount: 0, transportAmount: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [term, setTerm] = useState('all');
  const [academicYear, setAcademicYear] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  useEffect(() => { setGroupBy(initialGroup); }, [initialGroup]);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await api.fees.trackPayments({
        groupBy, term, academicYear, startDate, endDate,
      });
      if (response?.success) {
        setRows(response.data || []);
        setTotals(response.totals || { count: 0, amount: 0, transportAmount: 0 });
      } else {
        setError(response?.error?.message || 'Unable to load payments');
        setRows([]);
      }
    } catch (err) {
      setError(err?.message || 'Unable to load payments');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [groupBy, term, academicYear, startDate, endDate]);

  useEffect(() => { load(); }, [load]);

  const meta = GROUPS[groupBy] || GROUPS['by-term'];

  const columns = useMemo(() => {
    const cols = [
      {
        key: 'label',
        header: meta.header,
        render: (r) => (
          <div className="min-w-0">
            <p className="font-medium text-gray-900">
              {groupBy === 'by-term' ? r.label : formatDate(r.label)}
            </p>
            {groupBy !== 'by-term' && (
              <p className="text-caption text-gray-500">{r.count} receipt{r.count === 1 ? '' : 's'}</p>
            )}
          </div>
        ),
      },
      ...(groupBy === 'by-term'
        ? [{ key: 'count', header: 'Receipts', align: 'right' }]
        : []),
      { key: 'amount', header: 'Collected', align: 'right', render: (r) => money(r.amount) },
      {
        key: 'transportAmount',
        header: 'Of which transport',
        align: 'right',
        render: (r) => money(r.transportAmount),
      },
      {
        key: 'methods',
        header: 'By method',
        render: (r) => {
          const entries = Object.entries(r.methods || {}).sort((a, b) => b[1] - a[1]);
          if (entries.length === 0) return '—';
          return (
            <div className="flex flex-wrap gap-1">
              {entries.map(([method, amount]) => (
                <span
                  key={method}
                  className="inline-flex items-center gap-1 rounded border border-gray-200 bg-gray-50 px-1.5 py-[1px] text-caption text-gray-700"
                >
                  {METHOD_LABEL[method] || method}
                  <span className="tabular-nums text-gray-500">
                    {Math.round(amount).toLocaleString('en-KE')}
                  </span>
                </span>
              ))}
            </div>
          );
        },
      },
    ];
    return cols;
  }, [groupBy, meta.header]);

  const exportCsv = () => {
    const headers = [meta.header, 'Receipts', 'Collected', 'Transport', 'Methods'];
    const lines = rows.map((r) => [
      r.label,
      r.count,
      r.amount,
      r.transportAmount,
      Object.entries(r.methods || {}).map(([m, a]) => `${METHOD_LABEL[m] || m}:${Math.round(a)}`).join(' | '),
    ]);
    const csv = [headers.join(','), ...lines.map((l) => l.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
    const url = window.URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `payments-${groupBy}-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);
  };

  return (
    <FeeScreenShell
      title={`Track Payments — ${meta.label}`}
      subtitle={meta.subtitle}
      icon={meta.icon}
      stats={[
        { label: 'Receipts', value: totals.count ?? 0 },
        { label: 'Collected', value: money(totals.amount) },
        { label: 'Transport', value: money(totals.transportAmount) },
      ]}
      buckets={Object.entries(GROUPS).map(([id, g]) => ({ id, label: g.label, count: null }))}
      activeBucket={groupBy}
      onBucketChange={setGroupBy}
      filters={
        <>
          <select
            value={academicYear}
            onChange={(e) => setAcademicYear(e.target.value)}
            className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-body-sm text-gray-700"
          >
            <option value="all">All years</option>
            {[0, 1, 2].map((offset) => {
              const y = new Date().getFullYear() - offset;
              return <option key={y} value={y}>{y}</option>;
            })}
          </select>
          <select
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-body-sm text-gray-700"
          >
            <option value="all">All terms</option>
            <option value="TERM_1">Term 1</option>
            <option value="TERM_2">Term 2</option>
            <option value="TERM_3">Term 3</option>
          </select>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-body-sm text-gray-700"
            title="From"
          />
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-body-sm text-gray-700"
            title="To"
          />
        </>
      }
      onExport={exportCsv}
      onRefresh={load}
      loading={loading}
      error={error}
      rows={rows}
      columns={columns}
      emptyIcon={AlertCircle}
      emptyTitle="No payments in this range"
      emptyMessage="Widen the date range, term or academic year to see collections."
      rowKey={(r) => r.key}
    />
  );
};

export default TrackPaymentsPage;
