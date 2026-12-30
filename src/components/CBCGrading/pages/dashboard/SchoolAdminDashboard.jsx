/**
 * SchoolAdminDashboard — one screen, four blocks.
 *
 * Replaces the previous 9-button action menu. The question this screen
 * answers is "where are we in the year, and what needs attention", so it
 * shows exactly that and nothing else:
 *
 *   1. Year strip   — the three terms, today's position, days left
 *   2. Six numbers  — learners, attendance, fees, schemes, unassessed, clashes
 *   3. Terms table  — dates, days left, event count per term
 *   4. Next events  — the next five things on the calendar
 *
 * Every panel uses the design system's flat surface (4px radius, no shadow)
 * so it sits consistently beside the rest of the app.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  CircleDollarSign,
  ClipboardCheck,
  GraduationCap,
  RefreshCw,
  Users,
} from 'lucide-react';
import { dashboardAPI } from '../../../../services/api';
import { AppCard, EmptyState } from '@/design-system/components';
import { useModuleAccess } from '../../../../contexts/ModuleAccessContext';
import { hasPageAccess } from '../../utils/appAccess';

const formatNumber = (value) => Number(value || 0).toLocaleString();
const formatMoneyShort = (value) => {
  const n = Number(value || 0);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(Math.round(n));
};
const formatDay = (value) => {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
const formatDayFull = (value) => {
  if (!value) return 'Not set';
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

const greeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
};
const firstName = (user) => String(
  user?.firstName || user?.name || user?.email?.split('@')[0] || 'there'
).trim().split(/\s+/)[0];

/* ── Year strip ─────────────────────────────────────────────────────────────
   Three stacked bars sized by real term length. A tick marks today. Terms
   without dates render as an outlined placeholder rather than a fake bar.
──────────────────────────────────────────────────────────────────────────── */

const TERM_FILL = {
  closed: 'bg-slate-200',
  current: 'bg-brand-purple',
  upcoming: 'bg-brand-purple/30',
  undated: 'bg-transparent',
};

const YearStrip = ({ terms = [], currentWeek, totalWeeks }) => {
  const dated = terms.filter((t) => t.startDate && t.endDate);
  const yearStart = dated.length
    ? Math.min(...dated.map((t) => new Date(t.startDate).getTime()))
    : null;
  const yearEnd = dated.length
    ? Math.max(...dated.map((t) => new Date(t.endDate).getTime()))
    : null;
  const span = yearStart && yearEnd ? Math.max(1, yearEnd - yearStart) : 1;
  const now = Date.now();
  const todayPct = yearStart ? Math.max(0, Math.min(100, ((now - yearStart) / span) * 100)) : null;

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-extrabold text-slate-950">
          {currentWeek && totalWeeks ? `Week ${currentWeek} of ${totalWeeks}` : 'Term dates not set'}
        </p>
        <p className="text-xs font-semibold text-slate-500">
          {dated.length ? `${formatDayFull(yearStart)} – ${formatDayFull(yearEnd)}` : 'Open Term Setup to add dates'}
        </p>
      </div>

      <div className="relative">
        {todayPct !== null && (
          <div
            className="pointer-events-none absolute -top-1 bottom-0 z-10 w-px bg-brand-purple"
            style={{ left: `${todayPct}%` }}
            aria-hidden="true"
          />
        )}
        <div className="space-y-1.5">
          {terms.map((term) => {
            const left = yearStart && term.startDate
              ? Math.max(0, Math.min(100, ((new Date(term.startDate).getTime() - yearStart) / span) * 100))
              : 0;
            const width = yearStart && term.startDate && term.endDate
              ? Math.max(1.5, ((new Date(term.endDate).getTime() - new Date(term.startDate).getTime()) / span) * 100)
              : 100;

            return (
              <div key={term.term} className="flex items-center gap-3">
                <span className="w-12 shrink-0 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {term.label}
                </span>
                <div className="relative h-7 flex-1 overflow-hidden rounded-[4px] bg-slate-100">
                  {term.state === 'undated' ? (
                    <div className="flex h-full items-center justify-center rounded-[4px] border border-dashed border-slate-300">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">No dates</span>
                    </div>
                  ) : (
                    <div
                      className={`absolute inset-y-0 rounded-[4px] ${TERM_FILL[term.state] || TERM_FILL.upcoming}`}
                      style={{ left: `${left}%`, width: `${width}%` }}
                    />
                  )}
                  {term.state === 'current' && (
                    <span className="relative z-20 flex h-full items-center px-2 text-[10px] font-black uppercase tracking-wider text-white">
                      {term.daysLeft} days left
                    </span>
                  )}
                </div>
                <span className="w-16 shrink-0 text-right text-[11px] font-semibold text-slate-500">
                  {term.state === 'undated' ? '—' : `${term.eventCount} ev`}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {todayPct !== null && (
        <p className="text-[11px] font-semibold text-slate-400">Today · {formatDayFull(now)}</p>
      )}
    </div>
  );
};

/* ── Metric tile ──────────────────────────────────────────────────────────── */

const MetricTile = ({ label, value, note, icon: Icon, onClick, tone = 'default' }) => {
  const valueTone = tone === 'alert' ? 'text-rose-700' : 'text-slate-950';
  const Wrapper = onClick ? 'button' : 'div';

  return (
    <Wrapper
      {...(onClick ? { type: 'button', onClick } : {})}
      className={`flex flex-col justify-between rounded-[4px] border border-slate-200 bg-white p-3 text-left transition-colors ${
        onClick ? 'hover:border-brand-purple/40 hover:bg-brand-purple/[0.03]' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[10px] font-black uppercase tracking-[0.12em] text-slate-500">{label}</span>
        {Icon && <Icon size={14} className="shrink-0 text-slate-400" />}
      </div>
      <div className="mt-2">
        <p className={`text-2xl font-black leading-none tracking-tight ${valueTone}`}>{value}</p>
        {note && <p className="mt-1 truncate text-[11px] font-semibold text-slate-500">{note}</p>}
      </div>
    </Wrapper>
  );
};

/* ── Terms table ──────────────────────────────────────────────────────────── */

const STATE_LABEL = {
  current: 'Current',
  closed: 'Closed',
  upcoming: 'Upcoming',
  undated: 'Not set',
};

const TermsTable = ({ terms = [], onNavigate }) => (
  <table className="w-full border-collapse text-sm">
    <thead>
      <tr className="border-b border-slate-200 text-left">
        <th className="py-2 pr-3 text-[10px] font-black uppercase tracking-[0.12em] text-slate-500">Term</th>
        <th className="py-2 pr-3 text-[10px] font-black uppercase tracking-[0.12em] text-slate-500">Dates</th>
        <th className="py-2 pr-3 text-[10px] font-black uppercase tracking-[0.12em] text-slate-500">Days left</th>
        <th className="py-2 pr-3 text-[10px] font-black uppercase tracking-[0.12em] text-slate-500">Events</th>
        <th className="py-2 text-[10px] font-black uppercase tracking-[0.12em] text-slate-500">State</th>
      </tr>
    </thead>
    <tbody>
      {terms.map((term) => (
        <tr key={term.term} className="border-b border-slate-100 last:border-0">
          <td className="py-2.5 pr-3 font-extrabold text-slate-950">{term.label}</td>
          <td className="py-2.5 pr-3 font-medium text-slate-600">
            {term.startDate && term.endDate
              ? `${formatDay(term.startDate)} – ${formatDay(term.endDate)}`
              : <span className="text-slate-400">Not set</span>}
          </td>
          <td className={`py-2.5 pr-3 font-bold ${term.state === 'current' ? 'text-slate-950' : 'text-slate-500'}`}>
            {term.state === 'undated' ? '—' : term.daysLeft}
          </td>
          <td className="py-2.5 pr-3 font-semibold text-slate-600">{term.eventCount}</td>
          <td className="py-2.5">
            <span
              className={`inline-flex rounded-[4px] border px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider ${
                term.state === 'current'
                  ? 'border-brand-purple/25 bg-brand-purple/5 text-brand-purple'
                  : term.state === 'undated'
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-slate-200 bg-slate-50 text-slate-600'
              }`}
            >
              {STATE_LABEL[term.state]}
            </span>
          </td>
        </tr>
      ))}
      {!terms.length && (
        <tr>
          <td colSpan={5} className="py-6 text-center text-sm font-semibold text-slate-500">
            No term dates recorded for this year.
          </td>
        </tr>
      )}
    </tbody>
    {onNavigate && (
      <tfoot>
        <tr>
          <td colSpan={5} className="pt-3">
            <button
              type="button"
              onClick={() => onNavigate('annual-planner', { tab: 'terms' })}
              className="inline-flex items-center gap-1 text-xs font-black uppercase tracking-wider text-brand-purple hover:underline"
            >
              Open Term Setup <ArrowRight size={12} />
            </button>
          </td>
        </tr>
      </tfoot>
    )}
  </table>
);

/* ── Next events ──────────────────────────────────────────────────────────── */

const NextEvents = ({ events = [], onNavigate }) => {
  if (!events.length) {
    return (
      <p className="py-6 text-center text-sm font-semibold text-slate-500">
        Nothing scheduled ahead.
      </p>
    );
  }

  return (
    <ul className="divide-y divide-slate-100">
      {events.map((event) => (
        <li key={event.id} className="flex items-center gap-3 py-2.5">
          <span className="w-14 shrink-0 text-[11px] font-black uppercase tracking-wider text-slate-500">
            {formatDay(event.date)}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-800">{event.title}</span>
          <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            {String(event.type || '').replace(/_/g, ' ')}
          </span>
        </li>
      ))}
      {onNavigate && (
        <li className="pt-3">
          <button
            type="button"
            onClick={() => onNavigate('annual-planner')}
            className="inline-flex items-center gap-1 text-xs font-black uppercase tracking-wider text-brand-purple hover:underline"
          >
            Open Year Planner <ArrowRight size={12} />
          </button>
        </li>
      )}
    </ul>
  );
};

/* ── Screen ───────────────────────────────────────────────────────────────── */

export default function SchoolAdminDashboard({ user, onNavigate }) {
  const { activeSlugs } = useModuleAccess();
  const accessUser = useMemo(() => ({ ...(user || {}), enabledApps: activeSlugs }), [activeSlugs, user]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await dashboardAPI.getAdminMetrics('term');
      if (!response?.success) throw new Error(response?.message || 'School overview is unavailable.');
      setData(response.data || {});
    } catch (loadError) {
      setError(loadError?.message || 'Could not load the school overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const stats = data?.stats || {};
  const planner = data?.planner || {};
  const terms = planner.terms || [];
  const schemes = planner.schemes || {};
  const clashes = planner.clashes || { count: 0, items: [] };
  const nextEvents = planner.upcomingEvents || [];
  const currentTerm = planner.currentTerm || {};

  const canOpen = (page) => hasPageAccess(accessUser, page);

  const attendanceRate = (stats.presentToday + stats.absentToday) > 0
    ? Math.round((stats.presentToday / (stats.presentToday + stats.absentToday)) * 100)
    : Math.round(stats.avgAttendance || 0);

  if (error && !data) {
    return (
      <EmptyState
        icon={<AlertCircle size={44} />}
        title="School overview unavailable"
        description={error}
        action={{ label: 'Retry', onClick: load }}
      />
    );
  }

  if (loading && !data) {
    return (
      <div className="mx-auto max-w-6xl space-y-4 px-4 py-6">
        <div className="h-10 w-64 animate-pulse rounded-[4px] bg-slate-200" />
        <div className="h-48 animate-pulse rounded-[4px] bg-slate-100" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-[4px] bg-slate-100" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <main className="min-h-[calc(100vh-80px)] bg-[#f6f8fc] px-3 py-4 pb-24 sm:px-5 lg:px-8 lg:pb-8">
      <div className="mx-auto max-w-6xl space-y-4">

        {/* Header */}
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-black tracking-tight text-slate-950 sm:text-xl">
              {greeting()}, {firstName(user)}
            </h1>
            <p className="mt-1 text-xs font-semibold text-slate-600 sm:text-sm">
              {currentTerm.state === 'undated'
                ? `${currentTerm.label || 'This term'} has no dates yet`
                : `${currentTerm.label || 'Current term'}${planner.currentWeek ? ` · week ${planner.currentWeek} of ${planner.totalWeeks}` : ''}${currentTerm.daysLeft ? ` · ${currentTerm.daysLeft} teaching days left` : ''}`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
            </span>
            <button
              type="button"
              onClick={load}
              disabled={loading}
              aria-label="Refresh overview"
              className="flex h-8 w-8 items-center justify-center rounded-[4px] border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </header>

        {error && (
          <div className="flex items-center gap-2 rounded-[4px] border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
            <AlertCircle size={14} className="shrink-0" />
            <span className="flex-1">Showing the last loaded figures. {error}</span>
          </div>
        )}

        {/* 1 — Year strip */}
        <AppCard
          title="The year"
          subtitle="Where today sits between term dates"
          className="!rounded-[4px]"
        >
          <YearStrip
            terms={terms}
            currentWeek={planner.currentWeek}
            totalWeeks={planner.totalWeeks}
          />
        </AppCard>

        {/* 2 — Six numbers */}
        <section aria-label="Key figures" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <MetricTile
            label="Learners"
            value={formatNumber(stats.activeStudents)}
            note="Active enrolment"
            icon={Users}
            onClick={canOpen('learners-list') ? () => onNavigate('learners-list') : undefined}
          />
          <MetricTile
            label="Present today"
            value={`${attendanceRate}%`}
            note={`${formatNumber(stats.presentToday)} present · ${formatNumber(stats.absentToday)} absent`}
            icon={ClipboardCheck}
            onClick={canOpen('presence-dashboard') ? () => onNavigate('presence-dashboard', { dashboardPreview: 'attendance' }) : undefined}
          />
          <MetricTile
            label="Fees due"
            value={`KES ${formatMoneyShort(stats.feePending)}`}
            note={`KES ${formatMoneyShort(stats.feeCollected)} collected`}
            icon={CircleDollarSign}
            onClick={canOpen('fees-balances') ? () => onNavigate('fees-balances', { academicYear: data?.context?.academicYear }) : undefined}
          />
          <MetricTile
            label="Schemes awaiting review"
            value={formatNumber(schemes.submitted)}
            note={`${schemes.approved ?? 0} of ${schemes.total ?? 0} approved`}
            icon={GraduationCap}
            onClick={canOpen('planner-schemes') ? () => onNavigate('planner-schemes', { dashboardPreview: 'schemes' }) : undefined}
          />
          <MetricTile
            label="Unassessed"
            value={formatNumber(stats.totalMissedExams)}
            note={stats.currentTestSeries ? String(stats.currentTestSeries).toLowerCase() : 'Current series'}
            icon={CalendarDays}
            onClick={canOpen('assess-summary-report') ? () => onNavigate('assess-summary-report', { dashboardPreview: 'unassessed' }) : undefined}
          />
          <MetricTile
            label="Clashes"
            value={formatNumber(clashes.count)}
            note={clashes.count > 0 ? 'Overlapping events' : 'No overlapping events'}
            icon={AlertCircle}
            tone={clashes.count > 0 ? 'alert' : 'default'}
            onClick={canOpen('planner-calendar') ? () => onNavigate('planner-calendar', { dashboardPreview: 'clashes' }) : undefined}
          />
        </section>

        {/* 3 + 4 — Terms and next events */}
        <div className="grid gap-4 lg:grid-cols-2">
          <AppCard
            title="Terms"
            subtitle="Dates, days left, and event count"
            className="!rounded-[4px]"
          >
            <TermsTable terms={terms} onNavigate={onNavigate} />
          </AppCard>

          <AppCard
            title="Next events"
            subtitle="The next five on the calendar"
            className="!rounded-[4px]"
          >
            <NextEvents events={nextEvents} onNavigate={onNavigate} />
          </AppCard>
        </div>

        {/* Scheme coverage — only when there is something to report */}
        {schemes.total > 0 && (
          <AppCard
            title="Scheme coverage"
            subtitle="Weeks tied to the KICD catalogue"
            className="!rounded-[4px]"
          >
            <div className="space-y-2">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-extrabold text-slate-950">
                  {schemes.linkedWeeks} of {schemes.totalWeeks} weeks linked
                </span>
                <span className="text-xs font-bold text-slate-500">{schemes.coveragePercent}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-[4px] bg-slate-100">
                <div
                  className="h-full rounded-[4px] bg-brand-purple"
                  style={{ width: `${Math.max(0, Math.min(100, schemes.coveragePercent))}%` }}
                />
              </div>
              <p className="text-[11px] font-semibold text-slate-500">
                {schemes.taughtWeeks} taught · {schemes.overdueWeeks} overdue · {schemes.draft} draft
              </p>
            </div>
          </AppCard>
        )}
      </div>
    </main>
  );
}
