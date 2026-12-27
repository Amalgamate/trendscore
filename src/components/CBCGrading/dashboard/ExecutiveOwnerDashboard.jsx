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
  BarChart2,
  Bus,
  CalendarDays,
  ChevronRight,
  CircleDollarSign,
  GraduationCap,
  Lightbulb,
  RefreshCw,
  ShieldQuestion,
  Users,
  Wallet,
} from 'lucide-react';
import { dashboardAPI, transportAPI, approvalAPI } from '../../../services/api';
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

// ── Module card ──────────────────────────────────────────────────────────────

/**
 * A module card is a doorway, not a drawer.
 *
 * Clicking anywhere on the card goes straight to the module page. It used to
 * expand an inline detail panel and put an "Open {module}" button at the
 * bottom, which meant two clicks and a chevron that implied a disclosure
 * triangle. The owner reads this grid to decide where to go next, so the card
 * itself is the link.
 *
 * `Insights` has no page of its own (`path` is null) — it stays a read-only
 * card and is not clickable.
 */
const ModuleCard = ({ module, onNavigate, className = '' }) => {
  const Icon = module.icon;
  const tone = module.tone;
  const isLinkable = Boolean(module.path) && typeof onNavigate === 'function';

  const body = (
    <>
      <div className="flex min-w-0 items-center gap-2.5">
        <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${tone.bg} ${tone.text}`}>
          <Icon size={16} strokeWidth={2} />
        </span>
        <div className="min-w-0">
          <p className="truncate text-body font-medium text-gray-900">{module.title}</p>
          <p className="truncate text-caption text-gray-500">{module.caption}</p>
        </div>
      </div>
      {isLinkable && (
        <ChevronRight size={16} className="flex-shrink-0 text-slate-400" />
      )}
    </>
  );

  const shellClass = `surface-panel flex flex-col ${isLinkable ? 'transition hover:border-slate-300 hover:shadow-sm focus-within:ring-2 focus-within:ring-[var(--brand-primary)]/30' : ''} ${className}`;

  if (!isLinkable) {
    return (
      <div className={shellClass}>
        <div className="flex items-center justify-between gap-3 px-4 py-3">{body}</div>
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
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onNavigate(module.path)}
      className={`${shellClass} w-full cursor-pointer text-left`}
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3">{body}</div>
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
    </button>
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

// ── Approvals card ───────────────────────────────────────────────────────────
// Approval visibility is role-gated, not permission-gated: the fee-adjustment
// permission is the authority the API checks, but on the dashboard it is the
// school's leadership (ADMIN, SUPER_ADMIN, HEAD_TEACHER) who land here.
const APPROVER_ROLES = ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'];

// Mirrors the backend's getCanonicalRoles(): both the scalar `role` and the
// `roles` array count, so a stale role array can never hide the active role.
const isApproverUser = (user) => {
  const roles = [
    ...(Array.isArray(user?.roles) ? user.roles : []),
    user?.role,
  ]
    .map((role) => String(role || '').trim().toUpperCase())
    .filter(Boolean);
  return roles.some((role) => APPROVER_ROLES.includes(role));
};

const ApprovalsCard = ({ stats, loading, onOpen }) => {
  const pending = Number(stats?.pending || 0);

  return (
    <button
      type="button"
      onClick={onOpen}
      className="surface-panel flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:border-slate-300"
    >
      <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
        <ShieldQuestion size={17} strokeWidth={2} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-body font-medium text-gray-900">Approvals</p>
        <p className="mt-0.5 text-caption text-gray-500">
          {loading
            ? 'Checking what needs your decision'
            : pending > 0
              ? `${integer(pending)} request${pending === 1 ? '' : 's'} waiting for you`
              : 'Nothing waits on your decision'}
        </p>
      </div>
      {pending > 0 && (
        <span className="flex-shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-label font-semibold tabular-nums text-amber-800">
          {integer(pending)}
        </span>
      )}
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
  const [approvalStats, setApprovalStats] = useState(null);
  const [approvalsLoading, setApprovalsLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [tutorsPopup, setTutorsPopup] = useState({ open: false, statusFilter: 'PRESENT', title: 'Present Tutors Today' });
  const moduleSectionRef = useRef(null);

  const isMobile = mode === 'mobile';
  const greeting = getGreeting();
  const displayName = getDisplayName(user);
  const showApprovalsCard = useMemo(() => isApproverUser(user), [user]);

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

  // ── Approvals KPI — only fetched for users who can action approvals ──────
  useEffect(() => {
    if (!showApprovalsCard) return undefined;
    let cancelled = false;
    setApprovalsLoading(true);

    (async () => {
      try {
        const res = await approvalAPI.dashboard();
        if (!cancelled) setApprovalStats(res?.data || null);
      } catch {
        // A failed KPI fetch must not take the dashboard down with it — the
        // card still links through to the full Approvals screen.
        if (!cancelled) setApprovalStats(null);
      } finally {
        if (!cancelled) setApprovalsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [showApprovalsCard]);

  // ── Derived data ──────────────────────────────────────────────────────────
  const stats = dashboard?.stats || {};
  const financials = dashboard?.financials || {};
  const expensesSummary = financials.expensesSummary || {};
  const transportFleet = transportReports?.fleetSummary || {};
  const outstandingByGrade = safeArray(financials.streamBreakdown);
  const upcomingEvents = safeArray(dashboard?.upcomingEvents);
  const planner = dashboard?.planner || {};
  const plannerClashes = planner.clashes || { count: 0, items: [] };
  const plannerSchemes = planner.schemes || {};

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
        path: 'presence-dashboard',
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
      attendance: 'presence-dashboard',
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

        {/* ── Approvals (approvers only) ──────────────────────────────── */}
        {showApprovalsCard && (
          <ApprovalsCard
            stats={approvalStats}
            loading={approvalsLoading}
            onOpen={() => onNavigate?.('fees-approvals')}
          />
        )}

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
            note="Pick a module to jump straight in"
          />

          {isMobile ? (
            <div className="space-y-2">
              {modules.map((module) => (
                <MobileModuleRow key={module.id} module={module} onNavigate={onNavigate} />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2 2xl:grid-cols-3">
              {modules.map((module) => (
                <ModuleCard
                  key={module.id}
                  module={module}
                  onNavigate={onNavigate}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default ExecutiveOwnerDashboard;
