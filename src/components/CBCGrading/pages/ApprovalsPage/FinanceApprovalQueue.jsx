/**
 * FinanceApprovalQueue
 *
 * The "everything awaiting a finance decision" panel that sits above the
 * Approval Engine list on the Finance → Approvals page.
 *
 * The central Approval Engine only receives requests that were submitted as
 * `ApprovalRequest` rows. Scholarships / fee configurations, fee waivers,
 * refunds and mark-paid reviews each have their own screen and their own
 * approve endpoint, so they never appeared on the Approvals page. This panel
 * pulls all four queues from GET /approvals/finance (which normalizes them and
 * delegates approve/reject to the owning handlers) and renders them as one
 * list with inline actions.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GraduationCap,
  Receipt,
  RotateCcw,
  BadgeCheck,
  CheckCircle,
  XCircle,
  Loader2,
  RefreshCw,
  InboxIcon,
  Search,
  AlertCircle,
  User,
  Clock,
} from 'lucide-react';
import { approvalAPI } from '../../../../services/api/approval.api';
import { PERMISSIONS } from '../../../../config/permissions';

// Mirrors server PERMISSIONS.FEE_CONFIGURATION_APPROVERS: only the school
// admin (role ADMIN) may act on scholarship / fee configuration rows.
const scholarshipApproverRoles = PERMISSIONS.FEE_CONFIGURATION_APPROVERS || ['ADMIN'];

// ── Kind metadata ─────────────────────────────────────────────────────────────

const KINDS = [
  { key: '', label: 'All', icon: InboxIcon },
  { key: 'SCHOLARSHIP', label: 'Scholarships', icon: GraduationCap, tone: 'violet', badge: 'bg-violet-50 text-violet-700 border-violet-100' },
  { key: 'FEE_WAIVER', label: 'Fee waivers', icon: Receipt, tone: 'sky', badge: 'bg-sky-50 text-sky-700 border-sky-100' },
  { key: 'REFUND', label: 'Refunds', icon: RotateCcw, tone: 'amber', badge: 'bg-amber-50 text-amber-700 border-amber-100' },
  { key: 'MARK_PAID', label: 'Mark-paid', icon: BadgeCheck, tone: 'emerald', badge: 'bg-emerald-50 text-emerald-700 border-emerald-100' },
];

const META = Object.fromEntries(KINDS.filter((k) => k.key).map((k) => [k.key, k]));

const AMOUNT_LABELS = {
  SCHOLARSHIP: 'Scholarships',
  FEE_WAIVER: 'Waivers',
  REFUND: 'Refunds',
  MARK_PAID: 'Mark-paid',
};

const money = (value) => {
  if (value === null || value === undefined) return '';
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  return `KES ${n.toLocaleString()}`;
};

function timeAgo(dateStr) {
  if (!dateStr) return '';
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60_000);
  const hours = Math.floor(diff / 3_600_000);
  const days = Math.floor(diff / 86_400_000);
  if (days > 0) return `${days}d ago`;
  if (hours > 0) return `${hours}h ago`;
  if (mins > 0) return `${mins}m ago`;
  return 'just now';
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  try {
    return new Date(dateStr).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return '—';
  }
}

const EMPTY_TOTALS = {
  all: 0,
  byKind: { SCHOLARSHIP: 0, FEE_WAIVER: 0, REFUND: 0, MARK_PAID: 0 },
  amountByKind: { SCHOLARSHIP: 0, FEE_WAIVER: 0, REFUND: 0, MARK_PAID: 0 },
};

// ── Component ─────────────────────────────────────────────────────────────────

export function FinanceApprovalQueue({ canApproveScholarship = true }) {
  const [rows, setRows] = useState([]);
  const [totals, setTotals] = useState(EMPTY_TOTALS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [kind, setKind] = useState('');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState('');
  const [rejectingId, setRejectingId] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');

  const requestSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError('');
    try {
      const res = await approvalAPI.financeQueue({ kind, search: search.trim() });
      if (seq !== requestSeq.current) return;
      setRows(Array.isArray(res?.data?.rows) ? res.data.rows : []);
      setTotals({
        ...EMPTY_TOTALS,
        ...(res?.data?.totals || {}),
        byKind: { ...EMPTY_TOTALS.byKind, ...(res?.data?.totals?.byKind || {}) },
        amountByKind: { ...EMPTY_TOTALS.amountByKind, ...(res?.data?.totals?.amountByKind || {}) },
      });
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setError(err?.message || 'Failed to load the finance approval queue');
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [kind, search]);

  // Debounce the search box; kind switches reload immediately.
  useEffect(() => {
    const t = setTimeout(() => { load(); }, 250);
    return () => clearTimeout(t);
  }, [load]);

  const reload = useCallback(() => { setNotice(''); setActionError(''); load(); }, [load]);

  const handleApprove = useCallback(async (row) => {
    if (!row || row.isOwnRequest || busyId) return;
    setBusyId(row.id);
    setActionError('');
    setNotice('');
    try {
      const res = await approvalAPI.approveFinance(row.kind, row.sourceId);
      setNotice(res?.message || `${META[row.kind]?.label || 'Item'} approved`);
      await load();
    } catch (err) {
      setActionError(err?.message || 'Could not approve this item');
    } finally {
      setBusyId('');
    }
  }, [busyId, load]);

  const beginReject = useCallback((row) => {
    setRejectingId(row.id);
    setRejectReason('');
    setActionError('');
    setNotice('');
  }, []);

  const confirmReject = useCallback(async (row) => {
    if (!row || busyId) return;
    setBusyId(row.id);
    setActionError('');
    setNotice('');
    try {
      const res = await approvalAPI.rejectFinance(row.kind, row.sourceId, { reason: rejectReason.trim() });
      setNotice(res?.message || `${META[row.kind]?.label || 'Item'} rejected`);
      setRejectingId('');
      setRejectReason('');
      await load();
    } catch (err) {
      setActionError(err?.message || 'Could not reject this item');
    } finally {
      setBusyId('');
    }
  }, [busyId, rejectReason, load]);

  const amountChips = useMemo(
    () => KINDS.filter((k) => k.key && (totals.amountByKind?.[k.key] || 0) > 0),
    [totals]
  );

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-[#002C60]">Finance approval queue</h2>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Scholarships, fee waivers, refunds and mark-paid reviews waiting on a decision.
          </p>
        </div>
        <button
          onClick={reload}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 transition-all hover:bg-slate-100"
          title="Refresh queue"
        >
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      {/* Kind tabs + search */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {KINDS.map((k) => {
            const count = k.key ? totals.byKind?.[k.key] ?? 0 : totals.all;
            const active = kind === k.key;
            return (
              <button
                key={k.key || 'all'}
                onClick={() => setKind(k.key)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-all ${
                  active
                    ? 'border-[#002C60] bg-[#002C60] text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {k.label}
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                  active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                }`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <label className="ml-auto flex items-center gap-1.5 rounded-lg border border-slate-200 px-2 py-1.5 focus-within:border-[#002C60]/40">
          <Search size={13} className="text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search learner, admission no, amount…"
            className="w-44 bg-transparent text-[11px] text-slate-700 outline-none placeholder:text-slate-400"
          />
        </label>
      </div>

      {/* Amount summary */}
      {amountChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/60 px-4 py-2">
          <span className="text-[10px] font-medium uppercase tracking-wide text-slate-400">Awaiting</span>
          {amountChips.map((k) => (
            <span key={k.key} className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-slate-200">
              {AMOUNT_LABELS[k.key]}: <span className="font-semibold text-slate-800">{money(totals.amountByKind[k.key])}</span>
            </span>
          ))}
        </div>
      )}

      {/* Action feedback */}
      {actionError && (
        <div className="flex items-start gap-2 border-b border-rose-100 bg-rose-50 px-4 py-2 text-[11px] text-rose-700" role="alert">
          <AlertCircle size={14} className="mt-0.5 shrink-0" />
          <span className="flex-1">{actionError}</span>
          <button onClick={() => setActionError('')} className="font-medium underline">Dismiss</button>
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-2 border-b border-emerald-100 bg-emerald-50 px-4 py-2 text-[11px] text-emerald-700">
          <CheckCircle size={14} className="mt-0.5 shrink-0" />
          <span className="flex-1">{notice}</span>
          <button onClick={() => setNotice('')} className="font-medium underline">Dismiss</button>
        </div>
      )}

      {/* List */}
      <div className="divide-y divide-slate-100">
        {loading && rows.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-10 text-slate-400">
            <Loader2 size={20} className="animate-spin" />
            <span className="text-xs">Loading finance approvals…</span>
          </div>
        ) : error ? (
          <div className="px-4 py-8 text-center text-xs text-rose-600">
            {error}
            <div className="mt-2">
              <button onClick={reload} className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-[11px] font-medium text-rose-700 hover:bg-rose-50">
                Try again
              </button>
            </div>
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-slate-400">
            <InboxIcon size={28} className="text-slate-200" />
            <p className="text-xs font-medium">Nothing is waiting for a finance decision.</p>
            <p className="text-[11px] text-slate-400">{search ? 'Try a different search.' : 'New scholarships, waivers, refunds and mark-paid entries will land here.'}</p>
          </div>
        ) : (
          rows.map((row) => {
            const meta = META[row.kind] || {};
            const Icon = meta.icon || InboxIcon;
            const busy = busyId === row.id;
            const isRejecting = rejectingId === row.id;
            const needsReason = row.kind === 'FEE_WAIVER';
            return (
              <div key={row.id} className="px-4 py-3">
                <div className="flex flex-wrap items-start gap-3">
                  {/* Kind icon */}
                  <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${meta.badge || 'bg-slate-50 text-slate-600 border-slate-100'}`}>
                    <Icon size={15} />
                  </span>

                  {/* Main info */}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-semibold text-[#002C60]">{row.title}</span>
                      {row.amount != null && (
                        <span className="rounded-md bg-slate-50 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">
                          {money(row.amount)}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">{row.summary}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                      {row.learnerName && (
                        <span className="inline-flex items-center gap-1">
                          <User size={11} className="text-slate-400" />
                          {row.learnerName}
                          {row.admissionNumber ? <span className="text-slate-400">· {row.admissionNumber}</span> : null}
                          {row.className ? <span className="text-slate-400">· {row.className}</span> : null}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <Clock size={11} className="text-slate-400" />
                        {formatDate(row.createdAt)}
                        <span className="italic text-slate-400">· {timeAgo(row.createdAt)}</span>
                      </span>
                      {row.requestedByName && (
                        <span className="text-slate-400">Raised by {row.requestedByName}</span>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex shrink-0 items-center gap-2">
                    {row.kind === 'SCHOLARSHIP' && !canApproveScholarship ? (
                      <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-400" title="Fee configuration approvals are reserved for the school administrator">
                        School admin only
                      </span>
                    ) : row.isOwnRequest ? (
                      <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-400" title="Another approver must action this">
                        Awaiting another approver
                      </span>
                    ) : (
                      <>
                        <button
                          onClick={() => handleApprove(row)}
                          disabled={busy || isRejecting}
                          className="inline-flex items-center gap-1 rounded-lg border border-green-200 bg-green-50 px-2.5 py-1.5 text-[11px] font-medium text-green-700 transition-all hover:bg-green-100 disabled:opacity-50"
                          title="Approve"
                        >
                          {busy && !isRejecting ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle size={13} />}
                          Approve
                        </button>
                        <button
                          onClick={() => (isRejecting ? setRejectingId('') : beginReject(row))}
                          disabled={busy}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-all disabled:opacity-50 ${
                            isRejecting
                              ? 'border-red-300 bg-red-100 text-red-700'
                              : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                          }`}
                          title={isRejecting ? 'Cancel reject' : 'Reject'}
                        >
                          <XCircle size={13} />
                          {row.kind === 'MARK_PAID' ? 'Decline' : 'Reject'}
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Inline reject reason */}
                {isRejecting && (
                  <div className="mt-2 flex flex-wrap items-start gap-2 rounded-lg border border-red-100 bg-red-50 px-3 py-2">
                    <div className="min-w-[200px] flex-1">
                      <label className="mb-1 block text-[10px] font-medium text-red-600">
                        {needsReason ? 'Rejection reason (required)' : 'Reason (optional)'}
                      </label>
                      <input
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && confirmReject(row)}
                        className="w-full rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-[12px] text-slate-800 outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-red-200"
                        placeholder={needsReason ? 'Why is this waiver being declined?' : 'Add a short note…'}
                        autoFocus
                      />
                    </div>
                    <div className="flex items-center gap-2 pt-4">
                      <button
                        onClick={() => confirmReject(row)}
                        disabled={busy || (needsReason && !rejectReason.trim())}
                        className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1.5 text-[11px] font-medium text-white transition-all hover:bg-red-700 disabled:opacity-50"
                      >
                        {busy ? <Loader2 size={12} className="animate-spin" /> : <XCircle size={12} />}
                        Confirm
                      </button>
                      <button
                        onClick={() => { setRejectingId(''); setRejectReason(''); }}
                        className="rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-slate-500 hover:bg-white"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}

export default FinanceApprovalQueue;
