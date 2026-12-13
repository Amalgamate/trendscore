/**
 * Waiver Summary
 *
 * The owner's answer to "what did waivers cost us this term". Deliberately not
 * the approval queue: PendingWaiversPage is the bursar's screen and asks a
 * different question. This one leads with granted value, then shows where it
 * went (category, term) and what it does to the collection rate — because a
 * school that waived 12% of its billing has not failed to collect that 12%.
 *
 * The pending queue is one click away in the header, not buried.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ShieldQuestion,
  RefreshCw,
  ArrowRight,
  BadgeCheck,
  Scale,
  TrendingDown,
  Wallet,
} from 'lucide-react';
import api from '../../../../services/api';
import { formatKes } from './FeeScreenShell';

const CATEGORY_LABEL = {
  HARDSHIP: 'Hardship',
  DISABILITY: 'Disability',
  SCHOLARSHIP: 'Scholarship',
  OTHER: 'Other',
};

const TERM_LABEL = {
  TERM_1: 'Term 1',
  TERM_2: 'Term 2',
  TERM_3: 'Term 3',
};

const pct = (value) => `${Number(value || 0).toFixed(1)}%`;

const WaiverSummaryPage = ({ onNavigate }) => {
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await api.fees.getWaiverSummary();
      if (response?.success) {
        setSummary(response.data);
      } else {
        setError(response?.error?.message || 'Unable to load waiver summary');
        setSummary(null);
      }
    } catch (err) {
      setError(err?.message || 'Unable to load waiver summary');
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const collections = summary?.collections;
  const granted = summary?.granted;
  const pending = summary?.pending;

  // Share of billed revenue that waivers removed — the headline number.
  const waiverShare = useMemo(() => {
    if (!collections || !collections.billed) return 0;
    return (Number(collections.waived || 0) / Number(collections.billed)) * 100;
  }, [collections]);

  const maxCategory = useMemo(
    () => Math.max(1, ...(summary?.byCategory || []).map((c) => Number(c.amount || 0))),
    [summary],
  );

  const stats = summary
    ? [
        { label: 'Granted', value: `KES ${formatKes(granted?.amount)}` },
        { label: 'Requests', value: granted?.count ?? 0 },
        {
          label: 'Pending',
          value: `KES ${formatKes(pending?.amount)}`,
          tone: pending?.count ? 'text-amber-700' : 'text-gray-800',
        },
      ]
    : [];

  return (
    <div className="space-y-4">
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div className="toolbar-card">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
              <ShieldQuestion size={17} strokeWidth={1.9} />
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-title font-medium text-gray-900">Fee waivers</h1>
              <p className="mt-0.5 text-body-sm text-gray-500">
                What waivers have cost the school, and what they do to the collection rate.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {stats.map((stat) => (
              <div key={stat.label} className="text-right">
                <p className="text-label font-medium uppercase text-gray-500">{stat.label}</p>
                <p className={`text-title font-medium leading-tight ${stat.tone || 'text-gray-800'}`}>
                  {stat.value}
                </p>
              </div>
            ))}
            <button
              type="button"
              onClick={() => onNavigate?.('fees-waivers-pending')}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-body-sm font-medium text-gray-700 transition hover:bg-gray-100"
            >
              Pending queue
              {pending?.count > 0 && (
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-caption font-medium text-amber-800">
                  {pending.count}
                </span>
              )}
              <ArrowRight size={14} />
            </button>
            <button
              type="button"
              onClick={load}
              title="Refresh"
              className="rounded-lg border border-gray-200 bg-gray-50 p-2 text-gray-600 transition hover:bg-gray-100"
            >
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="surface-panel flex items-start gap-2 p-4 text-body-sm text-rose-700">
          <span className="mt-0.5">•</span>
          <span>{error}</span>
        </div>
      )}

      {/* ── Money cards ────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MoneyCard
          icon={BadgeCheck}
          label="Granted this period"
          value={`KES ${formatKes(granted?.amount)}`}
          sub={`${granted?.count ?? 0} approved request${granted?.count === 1 ? '' : 's'}`}
          tone="text-emerald-700"
        />
        <MoneyCard
          icon={TrendingDown}
          label="Share of billing"
          value={pct(waiverShare)}
          sub="Of everything invoiced"
          tone="text-amber-700"
        />
        <MoneyCard
          icon={Wallet}
          label="Collection rate"
          value={pct(collections?.collectionRateNet)}
          sub={`Gross ${pct(collections?.collectionRateGross)}`}
          tone="text-gray-900"
        />
        <MoneyCard
          icon={Scale}
          label="Collectable"
          value={`KES ${formatKes(collections?.collectable)}`}
          sub="Billed less waivers"
          tone="text-gray-900"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        {/* ── By category ─────────────────────────────────────────────── */}
        <div className="surface-panel p-4">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-body font-medium text-gray-900">Where it went</h2>
            <span className="text-caption text-gray-500">Approved waivers by category</span>
          </div>

          {loading && !summary ? (
            <SkeletonRows />
          ) : !summary?.byCategory?.length ? (
            <EmptyLine text="No approved waivers yet." />
          ) : (
            <div className="space-y-3">
              {summary.byCategory.map((row) => {
                const width = Math.max(2, (Number(row.amount) / maxCategory) * 100);
                return (
                  <div key={row.category}>
                    <div className="mb-1 flex items-baseline justify-between gap-3">
                      <span className="text-body-sm text-gray-700">
                        {CATEGORY_LABEL[row.category] || row.category}
                        <span className="ml-1.5 text-caption text-gray-400">
                          {row.count} request{row.count === 1 ? '' : 's'}
                        </span>
                      </span>
                      <span className="text-body-sm font-medium tabular-nums text-gray-900">
                        KES {formatKes(row.amount)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
                      <div
                        className="h-full rounded-full bg-[color:var(--brand-secondary)]"
                        style={{ width: `${width}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ── By term ─────────────────────────────────────────────────── */}
        <div className="surface-panel p-4">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-body font-medium text-gray-900">By term</h2>
            <span className="text-caption text-gray-500">Newest first</span>
          </div>

          {loading && !summary ? (
            <SkeletonRows />
          ) : !summary?.byTerm?.length ? (
            <EmptyLine text="No approved waivers yet." />
          ) : (
            <table className="w-full text-left text-body-sm" style={{ tableLayout: 'fixed' }}>
              <thead>
                <tr className="border-b border-gray-200">
                  <th className="pb-2 text-label font-medium uppercase text-gray-500">Term</th>
                  <th className="pb-2 text-right text-label font-medium uppercase text-gray-500">Requests</th>
                  <th className="pb-2 text-right text-label font-medium uppercase text-gray-500">Waived</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {summary.byTerm.map((row) => (
                  <tr key={`${row.academicYear}-${row.term}`}>
                    <td className="py-2 text-gray-800">
                      {TERM_LABEL[row.term] || row.term}
                      <span className="ml-1.5 text-caption text-gray-400">{row.academicYear}</span>
                    </td>
                    <td className="py-2 text-right tabular-nums text-gray-600">{row.count}</td>
                    <td className="py-2 text-right font-medium tabular-nums text-gray-900">
                      KES {formatKes(row.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* ── Reading the collection rate ─────────────────────────────────── */}
      {collections && (
        <div className="surface-panel p-4">
          <h2 className="mb-1 text-body font-medium text-gray-900">Reading the collection rate</h2>
          <p className="mb-3 text-body-sm text-gray-500">
            Gross counts waivers as unpaid debt. Net removes them from the denominator, which is
            the fairer comparison term on term.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-label font-medium uppercase text-gray-500">Billed</p>
              <p className="text-body font-medium tabular-nums text-gray-900">
                KES {formatKes(collections.billed)}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-label font-medium uppercase text-gray-500">Waived</p>
              <p className="text-body font-medium tabular-nums text-amber-700">
                KES {formatKes(collections.waived)}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-label font-medium uppercase text-gray-500">Outstanding</p>
              <p className="text-body font-medium tabular-nums text-gray-900">
                KES {formatKes(collections.outstanding)}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function MoneyCard({ icon: Icon, label, value, sub, tone = 'text-gray-900' }) {
  return (
    <div className="surface-panel p-4">
      <div className="mb-2 flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
          <Icon size={14} strokeWidth={1.9} />
        </span>
        <span className="text-label font-medium uppercase text-gray-500">{label}</span>
      </div>
      <p className={`text-title font-medium leading-tight tabular-nums ${tone}`}>{value}</p>
      {sub && <p className="mt-0.5 text-caption text-gray-500">{sub}</p>}
    </div>
  );
}

function SkeletonRows() {
  return (
    <div className="space-y-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className="space-y-1.5">
          <div className="h-3 w-1/2 animate-pulse rounded bg-gray-100" />
          <div className="h-1.5 w-full animate-pulse rounded-full bg-gray-100" />
        </div>
      ))}
    </div>
  );
}

function EmptyLine({ text }) {
  return <p className="py-6 text-center text-body-sm text-gray-500">{text}</p>;
}

export default WaiverSummaryPage;
