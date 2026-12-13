/**
 * Executive Owner Dashboard
 *
 * The owner's landing screen: one read of the school, then a route into the
 * detail. The question this page answers is "is anything wrong today", not
 * "show me every number" — so it leads with a verdict, then the four numbers
 * that justify it, then the modules.
 *
 * Data contract is unchanged: everything here comes from a single
 * `dashboardAPI.getAdminMetrics('term')` call plus the transport summary and
 * reports. No new endpoints were introduced for this redesign.
 *
 * Styling follows the shared design system (`toolbar-card`, `surface-panel`,
 * `text-*` scale, `--brand-*` tokens) rather than the previous ad-hoc
 * palette, so this page sits alongside Fees and the rest of the console.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart2,
  Bus,
  CalendarDays,
  ChevronRight,
  CircleDollarSign,
  GraduationCap,
  Lightbulb,
  RefreshCw,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { dashboardAPI, transportAPI } from '../../../services/api';
import { QuickActions } from '../shared';
import { useModuleAccess } from '../../../contexts/ModuleAccessContext';
import { hasPageAccess } from '../utils/appAccess';
import StaffPopup from './widgets/StaffPopup';
import SchoolPulseCard from './widgets/SchoolPulseCard';

// ── Formatting ───────────────────────────────────────────────────────────────

const currency = (value) => `KES ${Math.round(Number(value || 0)).toLocaleString()}`;
const compact = (value) => {
  const n = Number(value || 0);
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 10_000) return `${Math.round(n / 1_000)}K`;
  return Math.round(n).toLocaleString();
};
const integer = (value) => Math.round(Number(value || 0)).toLocaleString();
const percent = (value) => `${Math.round(Number(value || 0))}%`;
const decimal = (value) => Number(value || 0).toFixed(1);
const safeArray = (value) => (Array.isArray(value) ? value : []);
const clampScore = (value) => Math.max(0, Math.min(100, Math.round(Number(value || 0))));

/**
 * Score tone reads on a light surface, so it returns text colours only.
 * The band thresholds (80 / 60) are the same ones the previous dashboard used —
 * changing them would silently re-grade every school on the platform.
 */
const scoreTone = (score) => {
  if (score >= 80) return { text: 'text-emerald-700', bar: 'bg-emerald-500', label: 'Healthy' };
  if (score >= 60) return { text: 'text-amber-700', bar: 'bg-amber-500', label: 'Watch' };
  return { text: 'text-rose-700', bar: 'bg-rose-500', label: 'Act now' };
};

const getGreeting = () => {
  const h = new Date().getHours();
  if (h >= 5 && h < 9) return 'Rise and shine';
  if (h >= 9 && h < 12) return 'Good morning';
  if (h >= 12 && h < 17) return 'Good afternoon';
  if (h >= 17 && h < 23) return 'Good evening';
  return 'Working late';
};

const getDisplayName = (user, fallback = 'Administrator') => {
  const raw = user?.name || user?.firstName || user?.email?.split('@')[0] || fallback;
  return String(raw).trim().split(' ')[0] || fallback;
};

// ── Small presentational pieces ──────────────────────────────────────────────

const SectionHeading = ({ icon: Icon, title, note, action }) => (
  <div className="mb-3 flex items-end justify-between gap-3">
    <div className="flex min-w-0 items-center gap-2">
      {Icon && (
        <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-600">
          <Icon size={14} strokeWidth={2} />
        </span>
      )}
      <div className="min-w-0">
        <p className="truncate text-body font-medium text-gray-900">{title}</p>
        {note && <p className="text-caption text-gray-500">{note}</p>}
      </div>
    </div>
    {action}
  </div>
);

/**
 * The four headline numbers.
 *
 * These were previously hidden behind `{false && (...)}` and styled as solid
 * brand-coloured slabs. They are the reason an owner opens the dashboard, so
 * they are back — but on a light surface, because four saturated blocks in a
 * row outshout everything below them and make the module cards unreadable by
 * comparison.
 */
const MetricCard = ({ label, value, note, icon: Icon, tone = 'neutral' }) => {
  const accent = {
    neutral: 'text-slate-500',
    good: 'text-emerald-600',
    warn: 'text-amber-600',
    bad: 'text-rose-600',
  }[tone];

  return (
    <div className="surface-panel px-4 py-3.5">
      <div className="flex items-start justify-between gap-2">
        <p className="text-label font-medium uppercase text-gray-500">{label}</p>
        <Icon size={15} strokeWidth={1.9} className={`flex-shrink-0 ${accent}`} />
      </div>
      <p className="mt-1.5 text-heading font-semibold leading-none tabular-nums text-gray-900">
        {value}
      </p>
      {note && <p className="mt-1.5 text-caption leading-snug text-gray-500">{note}</p>}
    </div>
  );
};

const MiniStat = ({ label, value, tone }) => (
  <div className="min-w-0">
    <p className="text-label font-medium uppercase text-gray-500">{label}</p>
    <p className={`mt-0.5 text-body font-medium tabular-nums ${tone || 'text-gray-900'}`}>{value}</p>
  </div>
);

const DetailList = ({ items, emptyText = 'Nothing to show yet.' }) => {
  if (!items.length) {
    return (
      <div className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-body-sm text-gray-500">
        {emptyText}
      </div>
    );
  }

  return (
    <div className="divide-y divide-slate-100">
      {items.map((item) => (
        <div key={item.id || item.label} className="flex items-center justify-between gap-3 py-2.5">
          <div className="min-w-0">
            <p className="truncate text-body-sm font-medium text-gray-900">{item.label}</p>
            {item.note && <p className="truncate text-caption text-gray-500">{item.note}</p>}
          </div>
          <div className="flex-shrink-0 text-right">
            <p className="text-body-sm font-medium tabular-nums text-gray-900">{item.value}</p>
            {item.meta && <p className="text-caption text-gray-500">{item.meta}</p>}
          </div>
        </div>
      ))}
    </div>
  );
};

const ChartFrame = ({ title, subtitle, height = 'h-56', children }) => (
  <div className="surface-panel p-4">
    <p className="text-body-sm font-medium text-gray-900">{title}</p>
    {subtitle && <p className="mt-0.5 text-caption text-gray-500">{subtitle}</p>}
    <div className={`mt-3 ${height}`}>{children}</div>
  </div>
);

/**
 * The year strip.
 *
 * Carried over from SchoolAdminDashboard because it answers the question the
 * headline numbers cannot: "where are we in the year". Three stacked bars
 * sized by real term length, a tick for today. Terms without dates render as
 * an outlined placeholder rather than a fake bar.
 */
const TERM_FILL = {
  closed: 'bg-slate-200',
  current: 'bg-brand-purple',
  upcoming: 'bg-brand-purple/30',
  undated: 'bg-transparent',
};

const formatDayFull = (value) => {
  if (!value) return 'Not set';
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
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
        <p className="text-body font-semibold text-gray-900">
          {currentWeek && totalWeeks ? `Week ${currentWeek} of ${totalWeeks}` : 'Term dates not set'}
        </p>
        <p className="text-body-sm text-gray-500">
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
                <span className="w-12 shrink-0 text-label font-semibold uppercase tracking-wider text-gray-500">
                  {term.label}
                </span>
                <div className="relative h-7 flex-1 overflow-hidden rounded bg-slate-100">
                  {term.state === 'undated' ? (
                    <div className="flex h-full items-center justify-center rounded border border-dashed border-slate-300">
                      <span className="text-micro font-semibold uppercase tracking-wider text-slate-400">No dates</span>
                    </div>
                  ) : (
                    <div
                      className={`absolute inset-y-0 rounded ${TERM_FILL[term.state] || TERM_FILL.upcoming}`}
                      style={{ left: `${left}%`, width: `${width}%` }}
                    />
                  )}
                  {term.state === 'current' && (
                    <span className="relative z-20 flex h-full items-center px-2 text-micro font-semibold uppercase tracking-wider text-white">
                      {term.daysLeft} days left
                    </span>
                  )}
                </div>
                <span className="w-16 shrink-0 text-right text-body-sm text-gray-500">
                  {term.state === 'undated' ? '—' : `${term.eventCount} ev`}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {todayPct !== null && (
        <p className="text-body-sm text-gray-400">Today · {formatDayFull(now)}</p>
      )}
    </div>
  );
};

// ── Module card ──────────────────────────────────────────────────────────────

/**
 * A module card is a summary you can open, not a card that navigates away.
 * Opening floats it to full width so the charts have room; the "Open module"
 * button in the expanded body is the navigation.
 */
const ModuleCard = ({ module, open, onToggle, onNavigate, expandedContent, className = '' }) => {
  const Icon = module.icon;
  const tone = module.tone;

  return (
    <div className={`surface-panel flex flex-col overflow-hidden ${className}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-slate-50/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-primary)]/30"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${tone.bg} ${tone.text}`}>
            <Icon size={16} strokeWidth={2} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-body font-medium text-gray-900">{module.title}</p>
            <p className="truncate text-caption text-gray-500">{module.caption}</p>
          </div>
        </div>
        <ChevronRight
          size={16}
          className={`flex-shrink-0 text-slate-400 transition-transform duration-300 ${open ? 'rotate-90' : ''}`}
        />
      </button>

      <div className="flex-1 border-t border-slate-100 px-4 py-3">
        {module.insight ? (
          <p className="text-body-sm leading-relaxed text-gray-600">{module.insight}</p>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {module.summary.map((item) => (
              <MiniStat key={item.label} label={item.label} value={item.value} tone={item.tone} />
            ))}
          </div>
        )}
      </div>

      {open && (
        <div className="border-t border-slate-200 bg-slate-50/60 px-4 py-4">
          {expandedContent}
          {module.path && onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate(module.path)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-body-sm font-medium text-gray-700 transition hover:bg-gray-50"
            >
              Open {module.title}
              <ArrowRight size={14} />
            </button>
          )}
        </div>
      )}
    </div>
  );
};

const MobileModuleRow = ({ module, onNavigate }) => {
  const Icon = module.icon;
  const tone = module.tone;

  return (
    <button
      type="button"
      onClick={() => module.path && onNavigate?.(module.path)}
      className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-3 text-left shadow-sm transition active:scale-[0.99]"
    >
      <span className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg ${tone.bg} ${tone.text}`}>
        <Icon size={17} strokeWidth={2} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-body-sm font-medium text-gray-900">{module.title}</p>
        <p className="truncate text-caption text-gray-500">
          {module.insight || module.summary?.[0]?.value || ''}
        </p>
      </div>
      <ChevronRight size={16} className="flex-shrink-0 text-slate-400" />
    </button>
  );
};

// ── Dashboard ────────────────────────────────────────────────────────────────

const TONE = {
  fees: { bg: 'bg-emerald-50', text: 'text-emerald-700' },
  assessment: { bg: 'bg-blue-50', text: 'text-blue-700' },
  attendance: { bg: 'bg-violet-50', text: 'text-violet-700' },
  expenses: { bg: 'bg-rose-50', text: 'text-rose-700' },
  transport: { bg: 'bg-orange-50', text: 'text-orange-700' },
  planner: { bg: 'bg-indigo-50', text: 'text-indigo-700' },
  health: { bg: 'bg-teal-50', text: 'text-teal-700' },
};

const ExecutiveOwnerDashboard = ({ user, onNavigate, brandingSettings, mode = 'desktop' }) => {
  const { activeSlugs } = useModuleAccess();
  const accessUser = useMemo(() => ({ ...(user || {}), enabledApps: activeSlugs }), [activeSlugs, user]);

  const [dashboard, setDashboard] = useState(null);
  const [transportSummary, setTransportSummary] = useState(null);
  const [transportReports, setTransportReports] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeModule, setActiveModule] = useState('');
  const [tutorsPopup, setTutorsPopup] = useState({ open: false, statusFilter: 'PRESENT', title: 'Present Tutors Today' });
  const moduleSectionRef = useRef(null);

  const isMobile = mode === 'mobile';
  const greeting = getGreeting();
  const displayName = getDisplayName(user);

  useEffect(() => {
    let cancelled = false;

    const loadDashboard = async () => {
      setLoading(true);
      setError(null);

      const [dashboardResult, transportSummaryResult, transportReportsResult] = await Promise.allSettled([
        dashboardAPI.getAdminMetrics('term'),
        transportAPI.getSummary(),
        transportAPI.getReports(),
      ]);

      if (cancelled) return;

      if (dashboardResult.status === 'fulfilled' && dashboardResult.value?.success) {
        setDashboard(dashboardResult.value.data);
      } else {
        setError('Unable to load the executive dashboard right now.');
      }

      if (transportSummaryResult.status === 'fulfilled' && transportSummaryResult.value?.success) {
        setTransportSummary(transportSummaryResult.value.data);
      }

      if (transportReportsResult.status === 'fulfilled' && transportReportsResult.value?.success) {
        setTransportReports(transportReportsResult.value.data);
      }

      setLoading(false);
    };

    loadDashboard();

    return () => {
      cancelled = true;
    };
  }, []);

  // ── Derived data ──────────────────────────────────────────────────────────
  const stats = dashboard?.stats || {};
  const financials = dashboard?.financials || {};
  const expensesSummary = financials.expensesSummary || {};
  const transportFleet = transportReports?.fleetSummary || {};
  const transportBilling = transportReports?.billingTotals || {};
  const routeUtilisation = safeArray(transportReports?.routeUtilisation);
  const attendanceTrend = safeArray(dashboard?.attendanceTrend);
  const topClasses = safeArray(dashboard?.topPerformingClasses);
  const subjectProficiency = safeArray(dashboard?.distributions?.subjectProficiency);
  const outstandingByGrade = safeArray(financials.streamBreakdown);
  const recentExpenses = safeArray(expensesSummary.recent);
  const expenseCategories = safeArray(expensesSummary.byCategory);
  const teacherAttendanceByDept = safeArray(dashboard?.teacherAttendanceByDept);
  const upcomingEvents = safeArray(dashboard?.upcomingEvents);
  const planner = dashboard?.planner || {};
  const plannerTerms = safeArray(planner.terms);
  const plannerClashes = planner.clashes || { count: 0, items: [] };
  const plannerSchemes = planner.schemes || {};
  const plannerCurrentTerm = planner.currentTerm || {};

  const totalExpenses = Number(financials.totalExpenses || 0);
  const feeCollected = Number(stats.feeCollected || 0);
  const feePending = Number(stats.feePending || 0);
  const budgetUsagePct = feeCollected > 0 ? (totalExpenses / feeCollected) * 100 : 0;

  const collectionRate = useMemo(() => {
    const total = feeCollected + feePending;
    return total > 0 ? (feeCollected / total) * 100 : 0;
  }, [feeCollected, feePending]);

  const assessmentCoverage = useMemo(() => {
    const breakdown = safeArray(dashboard?.unAssessedBreakdown);
    const total = breakdown.reduce((sum, row) => sum + Number(row.total || 0), 0);
    const assessed = breakdown.reduce((sum, row) => sum + Number(row.assessed || 0), 0);
    return total > 0 ? (assessed / total) * 100 : 0;
  }, [dashboard?.unAssessedBreakdown]);

  const attendanceRate = Number(stats.avgAttendance || 0);
  const averageAssessmentScore = Number(stats.averageAssessmentScore || 0);
  const profitPosition = Number(financials.profitPosition ?? (feeCollected - totalExpenses));
  const profitMargin = feeCollected > 0 ? (profitPosition / feeCollected) * 100 : 0;
  const operationsScore = clampScore(((Number(stats.teacherAttendanceRate || 0) + Number(stats.staffAttendanceRate || 0)) / 2) || 0);

  const financeScore = clampScore((collectionRate * 0.65) + (profitMargin > 0 ? 25 : 10) + (Number(expensesSummary.pendingBills?.count || 0) === 0 ? 10 : 0));
  const academicsScore = clampScore((averageAssessmentScore * 0.75) + (assessmentCoverage * 0.25));
  const attendanceScore = clampScore((attendanceRate * 0.7) + (Number(stats.teacherAttendanceRate || 0) * 0.3));
  const schoolHealthScore = clampScore((financeScore * 0.35) + (academicsScore * 0.25) + (attendanceScore * 0.2) + (operationsScore * 0.2));

  const assessmentTrendDir = String(stats.assessmentTrend || '').startsWith('+')
    ? 'up'
    : String(stats.assessmentTrend || '').startsWith('-')
      ? 'down'
      : 'neutral';

  const totalTransportStudents = Number(transportFleet.totalStudents || transportSummary?.transportStudentCount || 0);
  const totalRoutes = Number(transportFleet.totalRoutes || transportSummary?.routeCount || 0);

  const riskAlerts = useMemo(() => [
    feePending > 0 ? { label: 'Outstanding fees need follow-up', value: currency(feePending) } : null,
    Number(stats.atRiskStudents || 0) > 0 ? { label: 'At-risk learners flagged', value: integer(stats.atRiskStudents) } : null,
    Number(expensesSummary.pendingBills?.count || 0) > 0 ? { label: 'Pending bills awaiting settlement', value: integer(expensesSummary.pendingBills?.count) } : null,
    Number(transportSummary?.overCapacityRoutes?.length || 0) > 0 ? { label: 'Transport capacity alerts', value: integer(transportSummary.overCapacityRoutes.length) } : null,
  ].filter(Boolean), [
    feePending,
    stats.atRiskStudents,
    expensesSummary.pendingBills?.count,
    transportSummary?.overCapacityRoutes?.length,
  ]);

  const weakestSubjects = useMemo(
    () => [...subjectProficiency].sort((a, b) => Number(b.be || 0) - Number(a.be || 0)).slice(0, 4),
    [subjectProficiency],
  );

  const topRoutes = useMemo(
    () => [...routeUtilisation].sort((a, b) => Number(b.fillPct || 0) - Number(a.fillPct || 0)).slice(0, 5),
    [routeUtilisation],
  );

  /**
   * The verdict line.
   *
   * An owner opening this page wants one sentence before any number. It is
   * derived entirely from the health score plus the two things that most often
   * go wrong (collection and attendance), so it never disagrees with the tiles
   * directly beneath it.
   */
  const verdict = useMemo(() => {
    const bits = [];
    if (collectionRate < 75 && feePending > 0) {
      bits.push(`collection is at ${Math.round(collectionRate)}% with ${currency(feePending)} still out`);
    }
    if (attendanceRate > 0 && attendanceRate < 85) {
      bits.push(`attendance slipped to ${Math.round(attendanceRate)}%`);
    }
    if (Number(expensesSummary.pendingBills?.count || 0) > 0) {
      bits.push(`${integer(expensesSummary.pendingBills.count)} bills are unpaid`);
    }

    if (!bits.length) {
      return {
        tone: 'good',
        headline: 'Nothing needs you right now',
        detail: `Collection is at ${Math.round(collectionRate)}%, attendance at ${Math.round(attendanceRate)}%, and no bills are outstanding.`,
      };
    }

    return {
      tone: bits.length >= 2 ? 'bad' : 'warn',
      headline: bits.length >= 2 ? 'Two or three things need a decision' : 'One thing needs a decision',
      detail: `${bits.join('; ')}.`,
    };
  }, [collectionRate, feePending, attendanceRate, expensesSummary.pendingBills?.count]);

  const verdictTone = {
    good: { box: 'border-emerald-200 bg-emerald-50/70', icon: 'text-emerald-600', head: 'text-emerald-900', body: 'text-emerald-800' },
    warn: { box: 'border-amber-200 bg-amber-50/70', icon: 'text-amber-600', head: 'text-amber-900', body: 'text-amber-800' },
    bad: { box: 'border-rose-200 bg-rose-50/70', icon: 'text-rose-600', head: 'text-rose-900', body: 'text-rose-800' },
  }[verdict.tone];

  // ── Modules ───────────────────────────────────────────────────────────────
  const modules = useMemo(() => {
    const all = [
      {
        id: 'fees',
        app: 'fee-management',
        path: 'fees-overview',
        title: 'Fees',
        caption: `${Math.round(collectionRate)}% collected this term`,
        icon: CircleDollarSign,
        tone: TONE.fees,
        summary: [
          { label: 'Collected', value: compact(feeCollected) },
          { label: 'Outstanding', value: compact(feePending), tone: feePending > 0 ? 'text-rose-700' : undefined },
          { label: 'Rate', value: percent(collectionRate) },
        ],
      },
      {
        id: 'assessment',
        app: 'gradebook',
        path: 'assess-mobile-dashboard',
        title: 'Assessment',
        caption: `${decimal(averageAssessmentScore)}% average · ${percent(assessmentCoverage)} coverage`,
        icon: BarChart2,
        tone: TONE.assessment,
        summary: [
          { label: 'Average', value: `${decimal(averageAssessmentScore)}%` },
          { label: 'Coverage', value: percent(assessmentCoverage) },
          { label: 'Classes', value: integer(stats.totalAssessedClasses) },
        ],
      },
      {
        id: 'attendance',
        app: 'attendance',
        path: 'attendance-daily',
        title: 'Attendance',
        caption: `${percent(attendanceRate)} of learners present today`,
        icon: Users,
        tone: TONE.attendance,
        summary: [
          { label: 'Rate', value: percent(attendanceRate), tone: attendanceRate >= 85 ? undefined : 'text-amber-700' },
          { label: 'Present', value: integer(stats.presentToday) },
          { label: 'Absent', value: integer(stats.absentToday) },
        ],
      },
      {
        id: 'expenses',
        app: 'accounting',
        path: 'accounting-expenses',
        title: 'Expenses',
        caption: `${compact(totalExpenses)} this term · ${percent(budgetUsagePct)} of revenue`,
        icon: Wallet,
        tone: TONE.expenses,
        summary: [
          { label: 'Term', value: compact(totalExpenses) },
          { label: 'Budget load', value: percent(budgetUsagePct) },
          { label: 'Profit', value: compact(profitPosition), tone: profitPosition >= 0 ? undefined : 'text-rose-700' },
        ],
      },
      {
        id: 'transport',
        app: 'transport',
        path: 'hostel-fees',
        title: 'Transport',
        caption: `${integer(totalRoutes)} routes · ${integer(totalTransportStudents)} riders`,
        icon: Bus,
        tone: TONE.transport,
        summary: [
          { label: 'Routes', value: integer(totalRoutes) },
          { label: 'Riders', value: integer(totalTransportStudents) },
          { label: 'Vehicles', value: integer(transportFleet.totalVehicles || transportSummary?.vehicleCount) },
        ],
      },
      {
        id: 'planner',
        app: 'planner',
        path: 'annual-planner',
        title: 'Planner',
        caption: `${plannerSchemes.approved ?? 0}/${plannerSchemes.total ?? 0} schemes approved · ${plannerClashes.count ?? 0} clashes`,
        icon: CalendarDays,
        tone: TONE.planner,
        summary: [
          { label: 'Approved', value: `${plannerSchemes.approved ?? 0}/${plannerSchemes.total ?? 0}` },
          { label: 'Awaiting', value: integer(plannerSchemes.submitted) },
          { label: 'Clashes', value: integer(plannerClashes.count), tone: plannerClashes.count > 0 ? 'text-rose-700' : undefined },
        ],
      },
      {
        id: 'health',
        app: null,
        title: 'Insights',
        caption: `Health score ${schoolHealthScore}/100`,
        icon: Lightbulb,
        tone: TONE.health,
        insight: `Fee collection is ${collectionRate >= 80 ? 'on track' : 'below target'} at ${Math.round(collectionRate)}%. Assessment average is ${decimal(averageAssessmentScore)}%, ${assessmentTrendDir === 'up' ? 'trending up' : assessmentTrendDir === 'down' ? 'trending down' : 'holding steady'}. Attendance today is ${Math.round(attendanceRate)}%.`,
        summary: [],
      },
    ];

    const pathFor = {
      fees: 'fees-overview',
      assessment: 'assess-mobile-dashboard',
      attendance: 'attendance-daily',
      expenses: 'accounting-expenses',
      transport: 'hostel-fees',
      planner: 'annual-planner',
      health: 'dashboard',
    };

    return all.filter((module) => !module.app || hasPageAccess(accessUser, pathFor[module.id]));
  }, [
    accessUser,
    feeCollected,
    feePending,
    collectionRate,
    averageAssessmentScore,
    assessmentTrendDir,
    assessmentCoverage,
    stats.totalAssessedClasses,
    attendanceRate,
    stats.presentToday,
    stats.absentToday,
    totalExpenses,
    budgetUsagePct,
    profitPosition,
    totalRoutes,
    totalTransportStudents,
    transportFleet.totalVehicles,
    transportSummary?.vehicleCount,
    schoolHealthScore,
    plannerSchemes.approved,
    plannerSchemes.total,
    plannerSchemes.submitted,
    plannerClashes.count,
  ]);

  const sortedModules = useMemo(() => {
    if (!activeModule) return modules;
    const active = modules.find((m) => m.id === activeModule);
    const rest = modules.filter((m) => m.id !== activeModule);
    return active ? [active, ...rest] : modules;
  }, [activeModule, modules]);

  // ── Expanded bodies ───────────────────────────────────────────────────────
  const feesExpanded = (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50 text-label font-medium uppercase text-gray-500">
              <th className="px-4 py-2">Grade</th>
              <th className="px-4 py-2 text-right">Target</th>
              <th className="px-4 py-2 text-right">Collected</th>
              <th className="px-4 py-2 text-right">Balance</th>
              <th className="px-4 py-2">Rate</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {outstandingByGrade.length > 0 ? outstandingByGrade.map((row) => {
              const total = Number(row.collected || 0) + Number(row.bal || 0);
              const rate = total > 0 ? (Number(row.collected || 0) / total) * 100 : 0;
              return (
                <tr key={row.grade || row.name} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 text-body-sm font-medium text-gray-900">{row.name || row.grade}</td>
                  <td className="px-4 py-2.5 text-right text-body-sm tabular-nums text-gray-600">{currency(row.target || total)}</td>
                  <td className="px-4 py-2.5 text-right text-body-sm font-medium tabular-nums text-emerald-700">{currency(row.collected)}</td>
                  <td className={`px-4 py-2.5 text-right text-body-sm font-medium tabular-nums ${Number(row.bal || 0) > 0 ? 'text-rose-700' : 'text-gray-400'}`}>
                    {currency(row.bal)}
                  </td>
                  <td className="min-w-[110px] px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full ${rate >= 80 ? 'bg-emerald-500' : rate >= 50 ? 'bg-amber-400' : 'bg-rose-400'}`}
                          style={{ width: `${Math.max(3, Math.min(100, rate))}%` }}
                        />
                      </div>
                      <span className="w-8 flex-shrink-0 text-caption font-medium tabular-nums text-gray-500">{Math.round(rate)}%</span>
                    </div>
                  </td>
                </tr>
              );
            }) : (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-body-sm text-gray-400">
                  No grade-level fee breakdown available yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  const assessmentExpanded = (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {[
          ['Average', `${decimal(averageAssessmentScore)}%`],
          ['Trend', stats.assessmentTrend || '—'],
          ['Coverage', percent(assessmentCoverage)],
          ['Assessed', integer(stats.totalAssessedClasses)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <p className="text-label font-medium uppercase text-gray-500">{label}</p>
            <p className="mt-0.5 text-body font-medium tabular-nums text-gray-900">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <ChartFrame title="Average by grade" subtitle="Current reporting window">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={topClasses}>
              <CartesianGrid stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="grade" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={38} />
              <Tooltip formatter={(value) => `${decimal(value)}%`} />
              <Bar dataKey="avg" fill="#2563eb" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartFrame>

        <div className="surface-panel p-4">
          <p className="text-body-sm font-medium text-gray-900">Subject proficiency</p>
          <div className="mt-3 space-y-2.5">
            {subjectProficiency.length === 0 && (
              <p className="text-body-sm text-gray-500">No assessment data for this term yet.</p>
            )}
            {subjectProficiency.map((subject) => (
              <div key={subject.area}>
                <div className="flex items-center justify-between gap-3">
                  <span className="truncate text-body-sm text-gray-700">{subject.area}</span>
                  <span className="flex-shrink-0 text-caption tabular-nums text-gray-500">{subject.ee}% strong</span>
                </div>
                <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="bg-emerald-500" style={{ width: `${subject.ee}%` }} />
                  <div className="bg-amber-400" style={{ width: `${subject.me}%` }} />
                  <div className="bg-rose-400" style={{ width: `${subject.be}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="surface-panel p-4">
        <p className="text-body-sm font-medium text-gray-900">Weakest subjects</p>
        <div className="mt-2">
          <DetailList
            items={weakestSubjects.map((item) => ({
              id: item.area,
              label: item.area,
              value: `${item.be}% below`,
              meta: `${item.ee}% exceeding`,
            }))}
            emptyText="No weak-subject pattern detected yet."
          />
        </div>
      </div>
    </div>
  );

  const attendanceExpanded = (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {[
          ['Present', integer(stats.presentToday)],
          ['Absent', integer(stats.absentToday)],
          ['Tutors', percent(stats.teacherAttendanceRate)],
          ['Support staff', percent(stats.staffAttendanceRate)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <p className="text-label font-medium uppercase text-gray-500">{label}</p>
            <p className="mt-0.5 text-body font-medium tabular-nums text-gray-900">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[1.15fr_0.85fr]">
        <ChartFrame title="Attendance trend" subtitle="Learner attendance across recent sessions">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={attendanceTrend}>
              <defs>
                <linearGradient id="attendanceTrendFill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="5%" stopColor="#7c3aed" stopOpacity={0.24} />
                  <stop offset="95%" stopColor="#7c3aed" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={38} />
              <Tooltip formatter={(value) => `${decimal(value)}%`} />
              <Area type="monotone" dataKey="attendanceRate" stroke="#7c3aed" strokeWidth={2} fill="url(#attendanceTrendFill)" />
            </AreaChart>
          </ResponsiveContainer>
        </ChartFrame>

        <div className="surface-panel p-4">
          <p className="text-body-sm font-medium text-gray-900">Staff attendance by department</p>
          <div className="mt-2">
            <DetailList
              items={teacherAttendanceByDept.map((item) => ({
                id: item.department || item.label,
                label: item.department || item.label || 'Department',
                value: percent(item.attendanceRate || item.rate || 0),
                meta: `${integer(item.present || 0)} present`,
              }))}
              emptyText="Department attendance is not available yet."
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
        {[
          ['Late arrivals', integer(stats.lateToday)],
          ['Chronic absenteeism signal', integer(stats.atRiskStudents)],
          ['Upcoming events', integer(upcomingEvents.length)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <p className="text-label font-medium uppercase text-gray-500">{label}</p>
            <p className="mt-0.5 text-body font-medium tabular-nums text-gray-900">{value}</p>
          </div>
        ))}
      </div>
    </div>
  );

  const expensesExpanded = (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {[
          ['Today', currency(expensesSummary.today)],
          ['This month', currency(expensesSummary.thisMonth)],
          ['This term', currency(expensesSummary.thisTerm)],
          ['Pending bills', integer(expensesSummary.pendingBills?.count)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <p className="text-label font-medium uppercase text-gray-500">{label}</p>
            <p className="mt-0.5 text-body font-medium tabular-nums text-gray-900">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <ChartFrame title="Spend by category" subtitle="Current term">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={expenseCategories}>
              <CartesianGrid stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={54} />
              <Tooltip formatter={(value) => currency(value)} />
              <Bar dataKey="amount" fill="#e11d48" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartFrame>

        <div className="surface-panel p-4">
          <p className="text-body-sm font-medium text-gray-900">Revenue vs expense load</p>
          <p className="mt-0.5 text-caption text-gray-500">Collected revenue used as the operating benchmark</p>
          <div className="mt-4">
            <div className="flex items-center justify-between text-body-sm">
              <span className="text-gray-600">Expense load</span>
              <span className="font-medium tabular-nums text-gray-900">{percent(budgetUsagePct)}</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full ${budgetUsagePct > 90 ? 'bg-rose-500' : 'bg-amber-500'}`}
                style={{ width: `${Math.min(100, Math.max(4, budgetUsagePct))}%` }}
              />
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3">
            <MiniStat label="Profit position" value={currency(profitPosition)} tone={profitPosition >= 0 ? 'text-emerald-700' : 'text-rose-700'} />
            <MiniStat label="Pending bills" value={currency(expensesSummary.pendingBills?.amount)} />
          </div>
        </div>
      </div>

      <div className="surface-panel p-4">
        <p className="text-body-sm font-medium text-gray-900">Recent expenditures</p>
        <div className="mt-2">
          <DetailList
            items={recentExpenses.slice(0, 5).map((item) => ({
              id: item.id,
              label: item.description,
              note: `${item.category} · ${item.account}`,
              value: currency(item.amount),
              meta: new Date(item.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
            }))}
            emptyText="No recent expenses were found."
          />
        </div>
      </div>
    </div>
  );

  const transportExpanded = (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {[
          ['Vehicles', integer(transportFleet.totalVehicles || transportSummary?.vehicleCount)],
          ['Capacity', integer(transportFleet.totalCapacity)],
          ['Assigned', integer(transportFleet.totalAssigned || transportSummary?.assignmentCount)],
          ['Collection', percent(transportBilling.collectionRate)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <p className="text-label font-medium uppercase text-gray-500">{label}</p>
            <p className="mt-0.5 text-body font-medium tabular-nums text-gray-900">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <ChartFrame title="Route occupancy" subtitle="Fill rate across active routes">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={topRoutes}>
              <CartesianGrid stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={38} />
              <Tooltip formatter={(value) => `${value}% full`} />
              <Bar dataKey="fillPct" fill="#ea580c" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartFrame>

        <div className="surface-panel p-4">
          <p className="text-body-sm font-medium text-gray-900">Route detail</p>
          <div className="mt-2">
            <DetailList
              items={topRoutes.map((route) => ({
                id: route.id,
                label: route.name,
                note: route.vehicle?.registrationNumber || 'Vehicle pending assignment',
                value: `${route.assigned}/${route.capacity || '-'}`,
                meta: `${route.fillPct || 0}% occupied`,
              }))}
              emptyText="No transport routes are configured yet."
            />
          </div>
        </div>
      </div>

      <div className="surface-panel p-4">
        <p className="text-body-sm font-medium text-gray-900">Driver coverage</p>
        <div className="mt-2">
          <DetailList
            items={topRoutes.map((route) => ({
              id: `${route.id}-driver`,
              label: route.vehicle?.driverName || 'Driver not assigned',
              note: route.name,
              value: route.vehicle?.driverPhone || 'No phone',
              meta: route.vehicle?.status || 'UNASSIGNED',
            }))}
            emptyText="Driver activity appears once routes and drivers are assigned."
          />
        </div>
      </div>
    </div>
  );

  const healthExpanded = (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {[
          ['Finance', financeScore],
          ['Academics', academicsScore],
          ['Attendance', attendanceScore],
          ['Operations', operationsScore],
        ].map(([label, value]) => {
          const tone = scoreTone(value);
          return (
            <div key={label} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <p className="text-label font-medium uppercase text-gray-500">{label}</p>
              <p className={`mt-0.5 text-body font-medium tabular-nums ${tone.text}`}>{value}/100</p>
              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-slate-100">
                <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${value}%` }} />
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <div className="surface-panel p-4">
          <div className="flex items-center gap-4">
            <div className={`flex h-20 w-20 flex-shrink-0 flex-col items-center justify-center rounded-full ${scoreTone(schoolHealthScore).bar} text-white`}>
              <span className="text-heading font-semibold leading-none tabular-nums">{schoolHealthScore}</span>
              <span className="text-micro font-medium uppercase tracking-wider text-white/80">Health</span>
            </div>
            <div className="min-w-0">
              <p className="text-body font-medium text-gray-900">School health</p>
              <p className="mt-0.5 text-body-sm text-gray-600">
                A blend of finance, academics, attendance and operations.
              </p>
              <p className={`mt-1.5 text-body-sm font-medium ${scoreTone(schoolHealthScore).text}`}>
                {schoolHealthScore >= 80
                  ? 'Stable and healthy.'
                  : schoolHealthScore >= 60
                    ? 'Stable, but a few areas need attention.'
                    : 'Needs executive intervention.'}
              </p>
            </div>
          </div>
        </div>

        <div className="surface-panel p-4">
          <p className="text-body-sm font-medium text-gray-900">Risk alerts</p>
          <div className="mt-2">
            <DetailList
              items={riskAlerts.map((item, index) => ({
                id: `${item.label}-${index}`,
                label: item.label,
                value: item.value,
              }))}
              emptyText="No active risk alerts right now."
            />
          </div>
        </div>
      </div>
    </div>
  );

  const plannerExpanded = (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {[
          ['Schemes approved', `${plannerSchemes.approved ?? 0}/${plannerSchemes.total ?? 0}`],
          ['Awaiting review', integer(plannerSchemes.submitted)],
          ['Clashes', integer(plannerClashes.count)],
          ['Current term', plannerCurrentTerm.label || '—'],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <p className="text-label font-medium uppercase text-gray-500">{label}</p>
            <p className="mt-0.5 text-body font-medium tabular-nums text-gray-900">{value}</p>
          </div>
        ))}
      </div>

      {plannerSchemes.total > 0 && (
        <div className="surface-panel p-4">
          <p className="text-body-sm font-medium text-gray-900">Scheme coverage</p>
          <p className="mt-0.5 text-caption text-gray-500">Weeks tied to the KICD catalogue</p>
          <div className="mt-3">
            <div className="flex items-baseline justify-between">
              <span className="text-body-sm font-medium text-gray-900">
                {plannerSchemes.linkedWeeks ?? 0} of {plannerSchemes.totalWeeks ?? 0} weeks linked
              </span>
              <span className="text-body-sm font-medium tabular-nums text-gray-500">
                {plannerSchemes.coveragePercent ?? 0}%
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-brand-purple"
                style={{ width: `${Math.max(0, Math.min(100, plannerSchemes.coveragePercent || 0))}%` }}
              />
            </div>
            <p className="mt-1.5 text-caption text-gray-500">
              {plannerSchemes.taughtWeeks ?? 0} taught · {plannerSchemes.overdueWeeks ?? 0} overdue · {plannerSchemes.draft ?? 0} draft
            </p>
          </div>
        </div>
      )}

      <div className="surface-panel p-4">
        <p className="text-body-sm font-medium text-gray-900">Terms</p>
        <div className="mt-2">
          <DetailList
            items={plannerTerms.map((term) => ({
              id: term.term,
              label: term.label,
              note: term.startDate && term.endDate
                ? `${new Date(term.startDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} – ${new Date(term.endDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`
                : 'Dates not set',
              value: term.state === 'undated' ? '—' : `${term.daysLeft} days`,
              meta: `${term.eventCount ?? 0} events`,
            }))}
            emptyText="No term dates recorded for this year."
          />
        </div>
      </div>

      {plannerClashes.count > 0 && (
        <div className="surface-panel p-4">
          <p className="text-body-sm font-medium text-gray-900">Overlapping events</p>
          <div className="mt-2">
            <DetailList
              items={safeArray(plannerClashes.items).map((item, index) => ({
                id: item.id || `${item.title}-${index}`,
                label: item.title || 'Untitled event',
                note: item.date ? new Date(item.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '',
                value: item.responsible || '',
              }))}
              emptyText="Clash details are unavailable."
            />
          </div>
        </div>
      )}
    </div>
  );

  const expandedModules = {
    fees: feesExpanded,
    assessment: assessmentExpanded,
    attendance: attendanceExpanded,
    expenses: expensesExpanded,
    transport: transportExpanded,
    planner: plannerExpanded,
    health: healthExpanded,
  };

  // ── Loading / error ───────────────────────────────────────────────────────
  if (loading && !dashboard) {
    return (
      <div className={isMobile ? 'px-4 pt-4 pb-24' : 'px-6 py-6'}>
        <div className="surface-panel flex items-center gap-3 px-4 py-6 text-body-sm text-gray-500">
          <RefreshCw size={15} className="animate-spin" />
          Loading the school dashboard…
        </div>
      </div>
    );
  }

  if (error && !dashboard) {
    return (
      <div className={isMobile ? 'px-4 pt-4 pb-24' : 'px-6 py-6'}>
        <div className="flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-rose-800">
          <AlertTriangle size={18} className="mt-0.5 flex-shrink-0" />
          <div>
            <p className="text-body font-medium">Dashboard unavailable</p>
            <p className="mt-0.5 text-body-sm">{error}</p>
          </div>
        </div>
      </div>
    );
  }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[var(--app-page-bg)] pb-24">
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div className={`${isMobile ? 'px-4 pt-4 pb-3' : 'px-6 pt-5 pb-3 lg:px-10'} border-b border-slate-200 bg-white`}>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-label font-medium uppercase text-[var(--brand-secondary)]">School dashboard</p>
            <h1 className="mt-1 truncate text-heading font-semibold text-gray-900">
              {greeting}, {displayName}
            </h1>
            <p className="mt-0.5 text-body-sm text-gray-500">
              {new Intl.DateTimeFormat('en-GB', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              }).format(new Date())}
              {dashboard?.context?.term ? ` · ${String(dashboard.context.term).replace('_', ' ')}` : ''}
            </p>
          </div>
          {loading && (
            <span className="flex flex-shrink-0 items-center gap-1.5 text-caption font-medium text-gray-400">
              <RefreshCw size={12} className="animate-spin" />
              Refreshing
            </span>
          )}
        </div>
      </div>

      <QuickActions onNavigate={onNavigate} currentPage="dashboard" user={accessUser} />

      <div className={`${isMobile ? 'px-4 pt-4' : 'px-6 pt-5 lg:px-10'} space-y-5`}>
        {/* ── Verdict ──────────────────────────────────────────────────── */}
        <div className={`flex items-start gap-3 rounded-lg border px-4 py-3.5 ${verdictTone.box}`}>
          <Activity size={17} className={`mt-0.5 flex-shrink-0 ${verdictTone.icon}`} />
          <div className="min-w-0">
            <p className={`text-body font-medium ${verdictTone.head}`}>{verdict.headline}</p>
            <p className={`mt-0.5 text-body-sm ${verdictTone.body}`}>{verdict.detail}</p>
          </div>
        </div>

        {/* ── The year ────────────────────────────────────────────────── */}
        {plannerTerms.length > 0 && (
          <div className="surface-panel p-4">
            <div className="mb-3 flex items-center gap-2">
              <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-600">
                <CalendarDays size={14} strokeWidth={2} />
              </span>
              <div className="min-w-0">
                <p className="text-body font-medium text-gray-900">The year</p>
                <p className="text-caption text-gray-500">Where today sits between term dates</p>
              </div>
              {plannerCurrentTerm.daysLeft > 0 && (
                <span className="ml-auto flex-shrink-0 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-caption font-medium text-gray-600">
                  {plannerCurrentTerm.daysLeft} teaching days left
                </span>
              )}
            </div>
            <YearStrip
              terms={plannerTerms}
              currentWeek={planner.currentWeek}
              totalWeeks={planner.totalWeeks}
            />
          </div>
        )}

        {/* ── Four headline numbers ────────────────────────────────────── */}
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <MetricCard
            label="Learners"
            value={integer(stats.activeStudents ?? stats.totalStudents)}
            note={`${integer(stats.males || stats.totalBoys)} male · ${integer(stats.females || stats.totalGirls)} female`}
            icon={Users}
          />
          <MetricCard
            label="Collected"
            value={currency(feeCollected)}
            note={`${percent(collectionRate)} of billing this term`}
            icon={CircleDollarSign}
            tone={collectionRate >= 80 ? 'good' : collectionRate >= 50 ? 'warn' : 'bad'}
          />          <MetricCard
            label="Outstanding"
            value={currency(feePending)}
            note={`${integer(outstandingByGrade.length)} grade streams carrying a balance`}
            icon={AlertTriangle}
            tone={feePending > 0 ? 'bad' : 'good'}
          />
          <MetricCard
            label="Expenses"
            value={currency(totalExpenses)}
            note={`${percent(budgetUsagePct)} of collected revenue`}
            icon={Wallet}
            tone={budgetUsagePct > 90 ? 'bad' : 'neutral'}
          />
        </div>

        {/* ── Tutors row (desktop only) ────────────────────────────────── */}
        {!isMobile && (
          <div className="surface-panel px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
              <div className="flex items-center gap-2">
                <GraduationCap size={16} className="text-slate-400" />
                <MiniStat label="Tutors" value={integer(stats.activeTeachers ?? 0)} />
              </div>
              <MiniStat label="Present today" value={integer(stats.presentTeachers ?? 0)} />
              <button
                type="button"
                onClick={() => setTutorsPopup({ open: true, statusFilter: 'ABSENT', title: 'Absent Tutors Today' })}
                className="text-left transition hover:opacity-70"
              >
                <MiniStat
                  label="Absent today"
                  value={integer(stats.absentTeachers ?? 0)}
                  tone={Number(stats.absentTeachers || 0) > 0 ? 'text-rose-700' : undefined}
                />
              </button>
              <MiniStat label="Attendance rate" value={percent(stats.teacherAttendanceRate ?? 0)} />
              <div className="ml-auto flex items-center gap-1.5 text-caption text-gray-400">
                <CalendarDays size={13} />
                {integer(upcomingEvents.length)} upcoming events
              </div>
            </div>
          </div>
        )}

        <StaffPopup
          open={tutorsPopup.open}
          onClose={() => setTutorsPopup((p) => ({ ...p, open: false }))}
          mode="attendance"
          title={tutorsPopup.title}
          statusFilter={tutorsPopup.statusFilter}
        />

        {/* ── School pulse ─────────────────────────────────────────────── */}
        {!isMobile && (
          <div>
            <SectionHeading icon={Activity} title="School pulse" note="Live activity across the school today" />
            <SchoolPulseCard onNavigate={onNavigate} />
          </div>
        )}

        {/* ── Modules ──────────────────────────────────────────────────── */}
        <section ref={moduleSectionRef}>
          <SectionHeading
            icon={BarChart2}
            title="Modules"
            note="Open a card for detail, or jump straight in"
          />

          {isMobile ? (
            <div className="space-y-2">
              {sortedModules.map((module) => (
                <MobileModuleRow key={module.id} module={module} onNavigate={onNavigate} />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2 2xl:grid-cols-3">
              {sortedModules.map((module) => {
                const isActive = activeModule === module.id;
                return (
                  <ModuleCard
                    key={module.id}
                    module={module}
                    open={isActive}
                    onToggle={() => setActiveModule((current) => (current === module.id ? '' : module.id))}
                    onNavigate={onNavigate}
                    expandedContent={expandedModules[module.id]}
                    className={isActive ? 'col-span-1 xl:col-span-2 2xl:col-span-3' : ''}
                  />
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default ExecutiveOwnerDashboard;
