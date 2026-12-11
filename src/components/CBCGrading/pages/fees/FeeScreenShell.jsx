/**
 * FeeScreenShell
 *
 * Layout + data plumbing shared by the Fee Management screens that live under
 * "Fee Balances" and "Track Payments" in the sidebar.
 *
 * These screens are all variations on one shape: a header strip with a few
 * counts, an optional rail of buckets, a filter bar, and a table. Rather than
 * repeat that scaffolding five times (and let the five drift apart), the shell
 * owns it. Each screen supplies:
 *
 *   - `buckets`   — the rail (or null to hide it)
 *   - `columns`   — column definitions; each may render its own cell
 *   - `fetcher`   — the API call, already bound by the screen
 *   - `stats`     — the figures shown top-right
 *
 * All typography comes from the platform scale (tailwind.config.js `fontSize`
 * → src/design-system/typography.css). Nothing here picks a pixel value.
 */

import React from 'react';
import { RefreshCw, Download, Search, AlertCircle } from 'lucide-react';
import EmptyState from '../../shared/EmptyState';
import LoadingSpinner from '../../shared/LoadingSpinner';

const fmtKes = (value) => {
  const n = Number(value || 0);
  return `${n < 0 ? '-' : ''}${Math.abs(Math.round(n)).toLocaleString('en-KE')}`;
};

export const formatKes = fmtKes;

export const formatDate = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const money = (value, tone = 'neutral') => {
  const n = Number(value || 0);
  const cls = n > 0 && tone === 'signed'
    ? 'text-rose-700'
    : n < 0 && tone === 'signed'
      ? 'text-emerald-700'
      : 'text-gray-800';
  return <span className={`tabular-nums ${cls}`}>{fmtKes(n)}</span>;
};

const FeeScreenShell = ({
  title,
  subtitle,
  icon: Icon,
  stats = [],
  buckets = null,
  activeBucket,
  onBucketChange,
  search,
  onSearchChange,
  searchPlaceholder = 'Search by name or admission number…',
  filters = null,
  onExport,
  onRefresh,
  loading,
  error,
  rows,
  columns,
  emptyIcon,
  emptyTitle,
  emptyMessage,
  footer = null,
  rowKey = (row, index) => row.id || row.learnerId || index,
}) => {
  const showEmpty = !loading && !error && rows.length === 0;

  return (
    <div className="space-y-4">
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div className="toolbar-card">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            {Icon && (
              <span className="mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                <Icon size={17} strokeWidth={1.9} />
              </span>
            )}
            <div className="min-w-0">
              <h1 className="truncate text-title font-medium text-gray-900">{title}</h1>
              {subtitle && (
                <p className="mt-0.5 text-body-sm text-gray-500">{subtitle}</p>
              )}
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
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                title="Refresh"
                className="rounded-lg border border-gray-200 bg-gray-50 p-2 text-gray-600 transition hover:bg-gray-100"
              >
                <RefreshCw size={16} />
              </button>
            )}
            {onExport && (
              <button
                type="button"
                onClick={onExport}
                disabled={!rows.length}
                className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-body-sm font-medium text-gray-700 transition hover:bg-gray-100 disabled:opacity-50"
              >
                <Download size={15} /> Export
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── Bucket rail ────────────────────────────────────────────────── */}
      {buckets && buckets.length > 0 && (
        <div className="surface-panel px-3 py-3">
          <div className="flex flex-wrap gap-2">
            {buckets.map((bucket) => {
              const active = activeBucket === bucket.id;
              return (
                <button
                  key={bucket.id}
                  type="button"
                  onClick={() => onBucketChange?.(bucket.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-body-sm font-medium transition ${
                    active
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  {bucket.label}
                  <span className={`text-caption tabular-nums ${active ? 'text-white/80' : 'text-gray-500'}`}>
                    {bucket.count ?? 0}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Filter bar ─────────────────────────────────────────────────── */}
      {(onSearchChange || filters) && (
        <div className="surface-panel flex flex-col gap-3 px-3 py-3 md:flex-row md:items-center">
          {onSearchChange && (
            <div className="relative grow md:max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
              <input
                type="text"
                value={search || ''}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full rounded-lg border border-gray-300 py-1.5 pl-9 pr-3 text-body-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
          )}
          {filters && <div className="flex flex-wrap items-center gap-2">{filters}</div>}
        </div>
      )}

      {/* ── Table ──────────────────────────────────────────────────────── */}
      <div className="overflow-hidden rounded-xl bg-white shadow-md">
        {loading ? (
          <div className="py-16">
            <LoadingSpinner />
          </div>
        ) : error ? (
          <div className="flex items-center gap-3 px-5 py-10 text-body-sm text-rose-700">
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
        ) : showEmpty ? (
          <EmptyState
            icon={emptyIcon || Icon}
            title={emptyTitle || 'Nothing to show'}
            message={emptyMessage || 'No records match the current filters.'}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-[color:var(--table-border)]">
                <tr>
                  {columns.map((col) => (
                    <th
                      key={col.key}
                      className={`whitespace-nowrap px-3 py-2.5 text-label font-medium uppercase text-[color:var(--table-header-fg)] ${
                        col.align === 'right' ? 'text-right' : 'text-left'
                      } ${col.headerClass || ''}`}
                    >
                      {col.header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr
                    key={rowKey(row, index)}
                    className="border-b border-[color:var(--table-border)] last:border-0 hover:bg-slate-50/70"
                  >
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className={`px-3 py-2 text-body-sm text-gray-700 ${
                          col.align === 'right' ? 'text-right' : 'text-left'
                        } ${col.cellClass || ''}`}
                      >
                        {col.render ? col.render(row, index) : (row[col.key] ?? '—')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {footer}
    </div>
  );
};

export { money };
export default FeeScreenShell;
