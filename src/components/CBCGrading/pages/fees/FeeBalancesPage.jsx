/**
 * Fee Balances
 *
 * One screen behind five menu entries. The sidebar lists Fee Balances,
 * Cleared Students, Overpay Students, Sponsored Students, Discounted Students
 * and All Balances separately because a bursar arrives at each of them with a
 * different question in mind — but they are the same table with a different
 * population selected.
 *
 * Rather than six near-identical pages, this one takes a `bucket` and the rail
 * lets you move between them without going back to the sidebar. The counts on
 * the rail come from the server (`bucketCounts`), computed over the whole
 * filtered set — not from the current page — so they never disagree with what
 * the table can actually show.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Wallet, CheckCircle2, ArrowUpCircle, BadgeDollarSign, Percent,
  Layers, Eye, Phone,
} from 'lucide-react';
import api from '../../../../services/api';
import FeeScreenShell, { formatKes, money } from './FeeScreenShell';

const BUCKET_META = {
  owing:     { label: 'Fee Balances',      icon: Wallet,        tone: 'text-rose-700' },
  cleared:   { label: 'Cleared Students',  icon: CheckCircle2,  tone: 'text-emerald-700' },
  overpaid:  { label: 'Overpay Students',  icon: ArrowUpCircle, tone: 'text-blue-700' },
  sponsored: { label: 'Sponsored Students',icon: BadgeDollarSign,     tone: 'text-violet-700' },
  discounted:{ label: 'Discounted Students', icon: Percent,     tone: 'text-amber-700' },
  all:       { label: 'All Balances',      icon: Layers,        tone: 'text-gray-800' },
};

const SUBTITLE = {
  owing: 'Learners with an outstanding balance. Sorted largest debt first.',
  cleared: 'Learners whose invoices are fully settled for the period.',
  overpaid: 'Learners holding a credit — money received beyond what was billed.',
  sponsored: 'Learners with an approved sponsor or scholarship on file.',
  discounted: 'Learners receiving a partial discount rather than a full exemption.',
  all: 'Every learner with an invoice in the selected period.',
};

const FeeBalancesPage = ({ bucket: initialBucket = 'owing', initialAcademicYear }) => {
  const [bucket, setBucket] = useState(initialBucket);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [grade, setGrade] = useState('all');
  const [term, setTerm] = useState('all');
  const [academicYear, setAcademicYear] = useState(initialAcademicYear ? String(initialAcademicYear) : 'all');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, pages: 1, limit: 50 });
  const [counts, setCounts] = useState({});
  const [totals, setTotals] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [detail, setDetail] = useState(null);

  useEffect(() => { setAcademicYear(initialAcademicYear ? String(initialAcademicYear) : 'all'); setPage(1); }, [initialAcademicYear]);

  // The sidebar entry fixes the initial bucket; navigating between the
  // "Cleared Students" and "Fee Balances" menu items must reset it.
  useEffect(() => { setBucket(initialBucket); setPage(1); }, [initialBucket]);

  useEffect(() => {
    const t = setTimeout(() => { setDebounced(search); setPage(1); }, 350);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await api.fees.getFeeBalances({
        bucket,
        page,
        limit: 25,
        search: debounced,
        grade,
        term,
        academicYear,
      });
      if (response?.success) {
        setRows(response.data || []);
        setPagination(response.pagination || { total: 0, page: 1, pages: 1, limit: 25 });
        setCounts(response.bucketCounts || {});
        setTotals(response.totals || {});
      } else {
        setError(response?.error?.message || 'Unable to load balances');
        setRows([]);
      }
    } catch (err) {
      setError(err?.message || 'Unable to load balances');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [bucket, page, debounced, grade, term, academicYear]);

  useEffect(() => { load(); }, [load]);

  const meta = BUCKET_META[bucket] || BUCKET_META.all;

  const rail = useMemo(
    () => ['owing', 'cleared', 'overpaid', 'sponsored', 'discounted', 'all'].map((id) => ({
      id,
      label: BUCKET_META[id].label,
      count: counts[id] ?? 0,
    })),
    [counts],
  );

  const columns = [
    {
      key: 'learnerName',
      header: 'Learner',
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-gray-900">{r.learnerName}</p>
          <p className="text-caption text-gray-500">
            {r.admissionNumber || '—'} · {String(r.grade || '').replace(/_/g, ' ')}
            {r.stream ? ` · ${r.stream}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'parentName',
      header: 'Guardian',
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate text-gray-700">{r.parentName || '—'}</p>
          {r.parentPhone && (
            <p className="flex items-center gap-1 text-caption text-gray-500">
              <Phone size={10} /> {r.parentPhone}
            </p>
          )}
        </div>
      ),
    },
    { key: 'invoices', header: 'Inv.', align: 'right' },
    { key: 'billed', header: 'Billed', align: 'right', render: (r) => money(r.billed) },
    { key: 'paid', header: 'Paid', align: 'right', render: (r) => money(r.paid) },
    {
      key: 'balance',
      header: 'Balance',
      align: 'right',
      render: (r) => (
        <span className={`font-medium tabular-nums ${r.balance > 0 ? 'text-rose-700' : r.balance < 0 ? 'text-emerald-700' : 'text-gray-500'}`}>
          {formatKes(r.balance)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => {
        const map = {
          owing: ['Owing', 'bg-rose-50 text-rose-700 border-rose-200'],
          cleared: ['Cleared', 'bg-emerald-50 text-emerald-700 border-emerald-200'],
          overpaid: ['Overpaid', 'bg-blue-50 text-blue-700 border-blue-200'],
        };
        const [label, cls] = map[r.classification] || ['—', 'bg-gray-50 text-gray-600 border-gray-200'];
        return (
          <span className={`inline-flex items-center rounded border px-1.5 py-[1px] text-caption font-medium ${cls}`}>
            {label}
          </span>
        );
      },
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <button
          type="button"
          onClick={() => setDetail(r)}
          className="inline-flex items-center gap-1 rounded border border-gray-200 px-2 py-1 text-caption font-medium text-gray-600 hover:bg-gray-50"
        >
          <Eye size={12} /> View
        </button>
      ),
    },
  ];

  const exportCsv = () => {
    const headers = ['Admission No', 'Learner', 'Grade', 'Stream', 'Guardian', 'Phone', 'Invoices', 'Billed', 'Paid', 'Balance', 'Waived', 'Sponsor', 'Scholarship'];
    const lines = rows.map((r) => [
      r.admissionNumber, r.learnerName, r.grade, r.stream, r.parentName, r.parentPhone,
      r.invoices, r.billed, r.paid, r.balance, r.waived, r.sponsorName || '', r.scholarshipType,
    ]);
    const csv = [headers.join(','), ...lines.map((l) => l.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
    const url = window.URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${bucket}-balances-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);
  };

  const footer = pagination.pages > 1 && (
    <div className="flex items-center justify-between px-1 text-body-sm text-gray-600">
      <p>
        Showing {rows.length} of {pagination.total} learners
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => setPage((p) => Math.max(1, p - 1))}
          className="rounded border border-gray-200 px-2.5 py-1 disabled:opacity-40"
        >
          Previous
        </button>
        <span className="tabular-nums">Page {pagination.page} of {pagination.pages}</span>
        <button
          type="button"
          disabled={page >= pagination.pages}
          onClick={() => setPage((p) => Math.min(pagination.pages, p + 1))}
          className="rounded border border-gray-200 px-2.5 py-1 disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  );

  return (
    <>
      <FeeScreenShell
        title={meta.label}
        subtitle={SUBTITLE[bucket]}
        icon={meta.icon}
        stats={[
          { label: 'Learners', value: pagination.total ?? 0 },
          { label: 'Billed', value: formatKes(totals.billed) },
          { label: 'Paid', value: formatKes(totals.paid) },
          {
            label: 'Net Balance',
            value: formatKes(totals.balance),
            tone: Number(totals.balance) > 0 ? 'text-rose-700' : 'text-emerald-700',
          },
        ]}
        buckets={rail}
        activeBucket={bucket}
        onBucketChange={(id) => { setBucket(id); setPage(1); }}
        search={search}
        onSearchChange={setSearch}
        filters={
          <>
            <select
              value={academicYear}
              onChange={(e) => { setAcademicYear(e.target.value); setPage(1); }}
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
              onChange={(e) => { setTerm(e.target.value); setPage(1); }}
              className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-body-sm text-gray-700"
            >
              <option value="all">All terms</option>
              <option value="TERM_1">Term 1</option>
              <option value="TERM_2">Term 2</option>
              <option value="TERM_3">Term 3</option>
            </select>
            <select
              value={grade}
              onChange={(e) => { setGrade(e.target.value); setPage(1); }}
              className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-body-sm text-gray-700"
            >
              <option value="all">All grades</option>
              {['PLAYGROUP', 'PP1', 'PP2', 'GRADE_1', 'GRADE_2', 'GRADE_3', 'GRADE_4', 'GRADE_5', 'GRADE_6', 'GRADE_7', 'GRADE_8', 'GRADE_9'].map((g) => (
                <option key={g} value={g}>{g.replace(/_/g, ' ')}</option>
              ))}
            </select>
          </>
        }
        onExport={exportCsv}
        onRefresh={load}
        loading={loading}
        error={error}
        rows={rows}
        columns={columns}
        emptyIcon={meta.icon}
        emptyTitle={`No ${meta.label.toLowerCase()}`}
        emptyMessage="Adjust the term, grade or search to widen the results."
        footer={footer}
      />

      {detail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={() => setDetail(null)}
          role="presentation"
        >
          <div
            className="w-full max-w-lg rounded-xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-title font-medium text-gray-900">{detail.learnerName}</h2>
                <p className="text-body-sm text-gray-500">
                  {detail.admissionNumber} · {String(detail.grade || '').replace(/_/g, ' ')}
                  {detail.stream ? ` · ${detail.stream}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetail(null)}
                className="rounded border border-gray-200 px-2 py-1 text-caption text-gray-600 hover:bg-gray-50"
              >
                Close
              </button>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
              {[
                ['Invoices', detail.invoices],
                ['Billed', formatKes(detail.billed)],
                ['Paid', formatKes(detail.paid)],
                ['Balance', formatKes(detail.balance)],
                ['Waived', formatKes(detail.waived)],
                ['Transport billed', formatKes(detail.transportBilled)],
                ['Sponsor', detail.sponsorName || '—'],
                ['Scholarship', String(detail.scholarshipType || 'NONE').replace(/_/g, ' ')],
                ['Guardian', detail.parentName || '—'],
                ['Phone', detail.parentPhone || '—'],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-label font-medium uppercase text-gray-500">{label}</dt>
                  <dd className="text-body-sm text-gray-800">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </>
  );
};

export default FeeBalancesPage;
