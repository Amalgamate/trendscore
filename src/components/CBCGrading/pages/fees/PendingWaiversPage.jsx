/**
 * Pending Waivers
 *
 * The approval queue for fee waiver requests. Deliberately shows the invoice
 * context (billed / paid / balance) next to the requested amount, because a
 * waiver is a decision about a specific debt — approving KES 12,000 off an
 * invoice with KES 2,000 left on it is a different act from approving it off
 * a fully-unpaid one, and a reviewer should not have to open another page to
 * see which they are doing.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { BadgeCheck, XCircle, ShieldQuestion } from 'lucide-react';
import api from '../../../../services/api';
import FeeScreenShell, { formatDate, formatKes, money } from './FeeScreenShell';

const PendingWaiversPage = () => {
  const [rows, setRows] = useState([]);
  const [totals, setTotals] = useState({ requested: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [rejectReason, setRejectReason] = useState('');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await api.fees.getPendingWaivers();
      if (response?.success) {
        setRows(response.data || []);
        setTotals(response.totals || { requested: 0 });
      } else {
        setError(response?.error?.message || 'Unable to load waivers');
        setRows([]);
      }
    } catch (err) {
      setError(err?.message || 'Unable to load waivers');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const approve = async (row) => {
    try {
      setBusyId(row.id);
      await api.fees.approveWaiver(row.id);
      await load();
    } catch (err) {
      setError(err?.message || 'Unable to approve waiver');
    } finally {
      setBusyId(null);
    }
  };

  const reject = async () => {
    if (!rejecting) return;
    try {
      setBusyId(rejecting.id);
      await api.fees.rejectWaiver(rejecting.id, { rejectionReason: rejectReason || 'Not specified' });
      setRejecting(null);
      setRejectReason('');
      await load();
    } catch (err) {
      setError(err?.message || 'Unable to reject waiver');
    } finally {
      setBusyId(null);
    }
  };

  const columns = [
    {
      key: 'learner',
      header: 'Learner',
      render: (r) => {
        const l = r.invoice?.learner;
        return (
          <div className="min-w-0">
            <p className="truncate font-medium text-gray-900">
              {l ? `${l.firstName} ${l.lastName}` : '—'}
            </p>
            <p className="text-caption text-gray-500">
              {l?.admissionNumber || '—'} · {String(l?.grade || '').replace(/_/g, ' ')}
            </p>
          </div>
        );
      },
    },
    {
      key: 'invoice',
      header: 'Invoice',
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate text-gray-800">{r.invoice?.invoiceNumber || '—'}</p>
          <p className="text-caption text-gray-500">
            {String(r.invoice?.term || '').replace('_', ' ')} {r.invoice?.academicYear || ''}
          </p>
        </div>
      ),
    },
    {
      key: 'context',
      header: 'Billed / Paid / Balance',
      align: 'right',
      render: (r) => (
        <span className="tabular-nums text-caption text-gray-600">
          {formatKes(r.invoice?.totalAmount)} / {formatKes(r.invoice?.paidAmount)} /{' '}
          <span className="text-gray-900">{formatKes(r.invoice?.balance)}</span>
        </span>
      ),
    },
    {
      key: 'amountWaived',
      header: 'Amount Requested',
      align: 'right',
      render: (r) => (
        <span className="font-medium tabular-nums text-amber-700">{formatKes(r.amountWaived)}</span>
      ),
    },
    {
      key: 'reason',
      header: 'Reason',
      render: (r) => (
        <div className="max-w-[220px] min-w-0">
          <p className="truncate text-gray-700">{r.reason || '—'}</p>
          <p className="text-caption text-gray-500">{r.waiverCategory || 'OTHER'}</p>
        </div>
      ),
    },
    {
      key: 'requested',
      header: 'Requested By',
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate text-gray-700">
            {r.createdBy ? `${r.createdBy.firstName} ${r.createdBy.lastName}` : '—'}
          </p>
          <p className="text-caption text-gray-500">{formatDate(r.createdAt)}</p>
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-1.5">
          <button
            type="button"
            disabled={busyId === r.id}
            onClick={() => approve(r)}
            className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-caption font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
          >
            <BadgeCheck size={12} /> Approve
          </button>
          <button
            type="button"
            disabled={busyId === r.id}
            onClick={() => { setRejecting(r); setRejectReason(''); }}
            className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-caption font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
          >
            <XCircle size={12} /> Reject
          </button>
        </div>
      ),
    },
  ];

  return (
    <>
      <FeeScreenShell
        title="Pending Waivers"
        subtitle="Waiver requests awaiting approval. Amounts are shown against the invoice they would reduce."
        icon={ShieldQuestion}
        stats={[
          { label: 'Requests', value: rows.length },
          { label: 'Requested', value: money(totals.requested), tone: 'text-amber-700' },
        ]}
        onRefresh={load}
        loading={loading}
        error={error}
        rows={rows}
        columns={columns}
        emptyIcon={ShieldQuestion}
        emptyTitle="No waivers awaiting approval"
        emptyMessage="New waiver requests appear here as soon as they are submitted."
      />

      {rejecting && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={() => setRejecting(null)}
          role="presentation"
        >
          <div
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <h2 className="text-title font-medium text-gray-900">Reject waiver</h2>
            <p className="mt-1 text-body-sm text-gray-500">
              {formatKes(rejecting.amountWaived)} requested on invoice{' '}
              {rejecting.invoice?.invoiceNumber}. The reason is recorded on the request.
            </p>
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={3}
              placeholder="Why is this being rejected?"
              className="mt-3 w-full rounded-lg border border-gray-300 p-2.5 text-body-sm focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejecting(null)}
                className="rounded-lg border border-gray-200 px-3 py-1.5 text-body-sm text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === rejecting.id}
                onClick={reject}
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-body-sm font-medium text-white hover:bg-rose-700 disabled:opacity-50"
              >
                Reject waiver
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default PendingWaiversPage;
