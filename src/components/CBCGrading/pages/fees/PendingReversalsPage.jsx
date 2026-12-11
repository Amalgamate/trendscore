/**
 * Pending Reversals
 *
 * Payments that are still reversible. A receipt stops being reversible once
 * it has been refunded (handled by the refund workflow) or once its accounting
 * entry has been netted off by a reversal entry — so what remains here is the
 * set a bursar can actually act on.
 *
 * The list is capped at the 500 most recent receipts on the server: a reversal
 * is always a recent-money operation, and loading three years of ledger to
 * show a queue nobody scrolls is wasted work on a 2-vCPU box.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RotateCcw, AlertCircle } from 'lucide-react';
import api from '../../../../services/api';
import FeeScreenShell, { formatDate, formatKes, money } from './FeeScreenShell';

const PendingReversalsPage = () => {
  const [rows, setRows] = useState([]);
  const [totals, setTotals] = useState({ amount: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [confirming, setConfirming] = useState(null);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await api.fees.getPendingReversals();
      if (response?.success) {
        setRows(response.data || []);
        setTotals(response.totals || { amount: 0 });
      } else {
        setError(response?.error?.message || 'Unable to load reversals');
        setRows([]);
      }
    } catch (err) {
      setError(err?.message || 'Unable to load reversals');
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
      const l = r.invoice?.learner || {};
      return (
        `${l.firstName} ${l.lastName}`.toLowerCase().includes(term)
        || String(l.admissionNumber || '').toLowerCase().includes(term)
        || String(r.receiptNumber || '').toLowerCase().includes(term)
        || String(r.referenceNumber || '').toLowerCase().includes(term)
      );
    });
  }, [rows, search]);

  const doReverse = async () => {
    if (!confirming) return;
    try {
      setBusyId(confirming.id);
      await api.fees.reversePayment(confirming.id, { reason: reason || 'Reversed from Pending Reversals' });
      setConfirming(null);
      setReason('');
      await load();
    } catch (err) {
      setError(err?.message || 'Unable to reverse payment');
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
      key: 'receiptNumber',
      header: 'Receipt',
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate text-gray-800">{r.receiptNumber}</p>
          <p className="text-caption text-gray-500">
            {r.invoice?.invoiceNumber || '—'} · {String(r.invoice?.term || '').replace('_', ' ')} {r.invoice?.academicYear || ''}
          </p>
        </div>
      ),
    },
    { key: 'amount', header: 'Amount', align: 'right', render: (r) => money(r.amount) },
    { key: 'paymentMethod', header: 'Method' },
    {
      key: 'paymentDate',
      header: 'Received',
      render: (r) => formatDate(r.paymentDate),
    },
    {
      key: 'recorder',
      header: 'Recorded by',
      render: (r) => (r.recorder ? `${r.recorder.firstName} ${r.recorder.lastName}` : '—'),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <button
          type="button"
          disabled={busyId === r.id}
          onClick={() => { setConfirming(r); setReason(''); }}
          className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-caption font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
        >
          <RotateCcw size={12} /> Reverse
        </button>
      ),
    },
  ];

  return (
    <>
      <FeeScreenShell
        title="Pending Reversals"
        subtitle="Receipts that have not been reversed or refunded and can still be corrected."
        icon={RotateCcw}
        stats={[
          { label: 'Receipts', value: rows.length },
          { label: 'Value', value: money(totals.amount) },
        ]}
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search learner, receipt or reference…"
        onRefresh={load}
        loading={loading}
        error={error}
        rows={filtered}
        columns={columns}
        emptyIcon={AlertCircle}
        emptyTitle="Nothing to reverse"
        emptyMessage="Every receipt in scope has already been reversed or refunded."
      />

      {confirming && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={() => setConfirming(null)}
          role="presentation"
        >
          <div
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <h2 className="text-title font-medium text-gray-900">Reverse receipt</h2>
            <p className="mt-1 text-body-sm text-gray-500">
              {formatKes(confirming.amount)} received on {formatDate(confirming.paymentDate)} will be
              reversed and the invoice balance restored. This posts a counter entry to the ledger —
              it does not delete the receipt.
            </p>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              placeholder="Reason for reversal"
              className="mt-3 w-full rounded-lg border border-gray-300 p-2.5 text-body-sm focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirming(null)}
                className="rounded-lg border border-gray-200 px-3 py-1.5 text-body-sm text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === confirming.id}
                onClick={doReverse}
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-body-sm font-medium text-white hover:bg-rose-700 disabled:opacity-50"
              >
                Reverse payment
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default PendingReversalsPage;
