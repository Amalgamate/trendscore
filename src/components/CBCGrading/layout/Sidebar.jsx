/**
 * Sidebar Component — Industry-Grade Rewrite
 */

import React, { useCallback, useMemo, useState, useEffect, useRef } from 'react';
import {
  Menu, X,
  Activity,
  BarChart3,
  BookOpen,
  Building2,
  ChevronDown,
  FileText,
  Home,
  Mail,
  Receipt,
  ShieldAlert,
} from 'lucide-react';
import { useNavigation, groupNavigationByCategory, applyOwnerNavigationOrder } from '../hooks/useNavigation';
import { usePermissions } from '../../../hooks/usePermissions';
import { getSchoolDisplayName } from '../../../utils/schoolDisplayName';
import { hasPageAccess } from '../utils/appAccess';

// ─── constants ────────────────────────────────────────────────────────────────
const SIDEBAR_COLLAPSED_W = 64;
const SIDEBAR_EXPANDED_W  = 224;
const HEADER_H            = 72;

/*
 * ─── Sidebar type scale ──────────────────────────────────────────────────────
 *
 * Every size here is a *token name* from the platform scale
 * (src/design-system/typography.css → tailwind.config.js `fontSize`). Nothing
 * in this file picks a pixel value; change the scale and the sidebar follows.
 *
 * The old sidebar ran on `text-[9px]` / `text-[10px]` / `text-[11px]` with
 * `font-extrabold` on almost every row. At 9–10px Outfit's counters close up
 * and the uppercase group headers read as a grey smear, so the rail looked
 * "tiny and irregular" next to the page content it sat beside. Three rules fix
 * that, and they mirror the design system's own note:
 *
 *   1. Nothing below `label` (11px). `micro` is reserved for badges and dense
 *      calendar chips — it is never a navigation label.
 *   2. Row text is `body-sm` (13px) at weight 500. Navigation is a list of
 *      peers; 600 everywhere flattens the hierarchy and adds weight the
 *      letterforms cannot carry at this size.
 *   3. Uppercase eyebrows use `label` + 0.08em tracking, not 0.18em. Wide
 *      tracking on 10px uppercase is the single biggest source of the
 *      "irregular" look — the letters stop reading as words.
 */
const TYPE = {
  // 1st-level section rows ("Scholars", "Tutors")
  section:      'text-body-sm font-medium',
  sectionActive: 'text-body-sm font-semibold',
  // 3rd-level leaves inside an open section
  leaf:         'text-body-sm font-normal',
  leafActive:   'text-body-sm font-medium',
  // Group headers ("FINANCE", "SCHOLARS") and nested group toggles
  eyebrow:      'text-label font-medium uppercase tracking-[0.08em]',
  groupToggle:  'text-body-sm font-medium',
  // Institution name in the header
  brand:        'text-body-sm font-semibold uppercase tracking-[0.04em]',
  // Badges / counters — the one place `micro` is legitimate
  badge:        'text-micro font-medium tracking-[0.02em]',
  // Footer utility row
  footer:       'text-body-sm font-normal',
};

// ─── Branding-driven sidebar palette ─────────────────────────────────────────
const normalizeHexColor = (value) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`;
  }
  return null;
};

const darkenHex = (hex, amount = 0.78) => {
  const color = normalizeHexColor(hex);
  if (!color) return 'var(--brand-secondary-dark)';
  const raw = color.slice(1);
  const darken = (pair) => Math.max(0, Math.floor(parseInt(pair, 16) * amount)).toString(16).padStart(2, '0');
  return `#${darken(raw.slice(0, 2))}${darken(raw.slice(2, 4))}${darken(raw.slice(4, 6))}`;
};

const getSidebarTheme = (brandingSettings) => {
  const primary = normalizeHexColor(
    brandingSettings?.primaryColor
  ) || 'var(--brand-primary)';
  const secondary = normalizeHexColor(brandingSettings?.secondaryColor) || 'var(--brand-secondary)';

  return {
    bg: secondary,
    dark: darkenHex(secondary),
    accent: primary,
  };
};

// ─── helpers ──────────────────────────────────────────────────────────────────
const findDefaultPath = (items = []) => {
  for (const item of items) {
    if (item.type === 'group') {
      const p = findDefaultPath(item.items);
      if (p) return p;
    } else if (!item.greyedOut && item.path) {
      return item.path;
    }
  }
  return null;
};

const sectionContainsPage = (section, currentPage) => {
  if (!section || !currentPage) return false;
  if (section.id === currentPage || section.path === currentPage) return true;
  const checkItems = (items = []) => items.some((item) => (
    item.type === 'group'
      ? checkItems(item.items)
      : item.path === currentPage || item.id === currentPage
  ));
  return checkItems(section.items);
};

const getCollapsedIconColor = (id, isActive) => {
  if (isActive) return 'text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.7)]';
  switch (id) {
    case 'finance':         return 'text-red-500    drop-shadow-[0_0_6px_rgba(239,68,68,0.7)]   group-hover:text-red-400    group-hover:drop-shadow-[0_0_10px_rgba(239,68,68,0.9)]';
    case 'parent-portal-finance': return 'text-rose-500  drop-shadow-[0_0_6px_rgba(244,63,94,0.7)]   group-hover:text-rose-400   group-hover:drop-shadow-[0_0_10px_rgba(244,63,94,0.9)]';
    case 'parent-portal-academics': return 'text-amber-400 drop-shadow-[0_0_6px_rgba(245,158,11,0.7)] group-hover:text-amber-300  group-hover:drop-shadow-[0_0_10px_rgba(245,158,11,0.9)]';
    case 'learners':        return 'text-blue-500   drop-shadow-[0_0_6px_rgba(59,130,246,0.7)]  group-hover:text-blue-400   group-hover:drop-shadow-[0_0_10px_rgba(59,130,246,0.9)]';
    case 'teachers':        return 'text-emerald-500 drop-shadow-[0_0_6px_rgba(16,185,129,0.7)] group-hover:text-emerald-400 group-hover:drop-shadow-[0_0_10px_rgba(16,185,129,0.9)]';
    case 'parents':         return 'text-fuchsia-500 drop-shadow-[0_0_6px_rgba(217,70,239,0.7)] group-hover:text-fuchsia-400 group-hover:drop-shadow-[0_0_10px_rgba(217,70,239,0.9)]';
    case 'assessment':      return 'text-amber-500  drop-shadow-[0_0_6px_rgba(245,158,11,0.7)]  group-hover:text-amber-400  group-hover:drop-shadow-[0_0_10px_rgba(245,158,11,0.9)]';
    case 'digital-learning': return 'text-teal-400   drop-shadow-[0_0_6px_rgba(45,212,191,0.7)]  group-hover:text-teal-300   group-hover:drop-shadow-[0_0_10px_rgba(45,212,191,0.9)]';
    case 'academic-intelligence': return 'text-indigo-400 drop-shadow-[0_0_6px_rgba(129,140,248,0.7)] group-hover:text-indigo-300 group-hover:drop-shadow-[0_0_10px_rgba(129,140,248,0.9)]';
    case 'communications':  return 'text-cyan-500   drop-shadow-[0_0_6px_rgba(6,182,212,0.7)]   group-hover:text-cyan-400   group-hover:drop-shadow-[0_0_10px_rgba(6,182,212,0.9)]';
    case 'planner':         return 'text-orange-500 drop-shadow-[0_0_6px_rgba(249,115,22,0.7)]  group-hover:text-orange-400 group-hover:drop-shadow-[0_0_10px_rgba(249,115,22,0.9)]';
    case 'learning-hub':    return 'text-indigo-500 drop-shadow-[0_0_6px_rgba(99,102,241,0.7)]  group-hover:text-indigo-400 group-hover:drop-shadow-[0_0_10px_rgba(99,102,241,0.9)]';
    case 'lms':             return 'text-pink-500   drop-shadow-[0_0_6px_rgba(236,72,153,0.7)]  group-hover:text-pink-400   group-hover:drop-shadow-[0_0_10px_rgba(236,72,153,0.9)]';
    case 'attendance':      return 'text-lime-500   drop-shadow-[0_0_6px_rgba(132,204,22,0.7)]  group-hover:text-lime-400   group-hover:drop-shadow-[0_0_10px_rgba(132,204,22,0.9)]';
    case 'docs-center':     return 'text-sky-500    drop-shadow-[0_0_6px_rgba(14,165,233,0.7)]  group-hover:text-sky-400    group-hover:drop-shadow-[0_0_10px_rgba(14,165,233,0.9)]';
    case 'hr':              return 'text-teal-500   drop-shadow-[0_0_6px_rgba(20,184,166,0.7)]  group-hover:text-teal-400   group-hover:drop-shadow-[0_0_10px_rgba(20,184,166,0.9)]';
    case 'library':         return 'text-violet-500 drop-shadow-[0_0_6px_rgba(139,92,246,0.7)]  group-hover:text-violet-400 group-hover:drop-shadow-[0_0_10px_rgba(139,92,246,0.9)]';
    case 'transport':       return 'text-rose-500   drop-shadow-[0_0_6px_rgba(244,63,94,0.7)]   group-hover:text-rose-400   group-hover:drop-shadow-[0_0_10px_rgba(244,63,94,0.9)]';
    case 'inventory':       return 'text-yellow-500 drop-shadow-[0_0_6px_rgba(234,179,8,0.7)]   group-hover:text-yellow-400 group-hover:drop-shadow-[0_0_10px_rgba(234,179,8,0.9)]';
    case 'reports-center':  return 'text-violet-400 drop-shadow-[0_0_6px_rgba(167,139,250,0.7)] group-hover:text-violet-300 group-hover:drop-shadow-[0_0_10px_rgba(167,139,250,0.9)]';
    case 'settings':
    case 'dashboard':       return 'text-white drop-shadow-[0_0_6px_rgba(255,255,255,0.7)] group-hover:text-white group-hover:drop-shadow-[0_0_10px_rgba(255,255,255,0.9)]';
    default:                return 'text-white/60 group-hover:text-white group-hover:drop-shadow-md';
  }
};

const getInitials = (name) => {
  const words = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'SP';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return words.slice(0, 2).map((word) => word[0]).join('').toUpperCase();
};

const getSectionBadgeClass = (section, collapsed = false) => {
  const tone = section.badgeTone === 'green'
    ? 'bg-emerald-500 text-white shadow-[0_0_8px_rgba(16,185,129,0.5)]'
    : 'bg-red-500 text-white shadow-sm';
  const size = collapsed
    ? 'px-1.5 py-[1px]'
    : 'px-1.5 py-[1px]';

  return `rounded ${tone} ${size} ${TYPE.badge}`;
};

// ─── Route → chunk prefetch map ──────────────────────────────────────────────
const PREFETCH_MAP = {
  'learners-list':        () => import('../pages/LearnersList'),
  'teachers-list':        () => import('../pages/TeachersList'),
  'parents-list':         () => import('../pages/ParentsList'),
  'attendance-daily':     () => import('../pages/attendance/AttendanceModule'),
  'attendance-reports':   () => import('../pages/attendance/AttendanceReportsV2'),
  'attendance-configuration': () => import('../pages/attendance/AttendanceSettingsPage'),
  'presence-dashboard':   () => import('../pages/presence/PresenceDashboard'),
  'presence-timeline':    () => import('../pages/presence/PresenceTimeline'),
  'assess-formative':     () => import('../pages/FormativeAssessment'),
  'assess-summative-tests':() => import('../pages/SummativeTestsRouter'),
  'fees-overview':        () => import('../pages/FeeCollectionPage'),
  'fees-invoices':        () => import('../pages/FeeCollectionPage'),
  'fees-collection':      () => import('../pages/FeeCollectionPage'),
  'fees-collection-summary': () => import('../pages/FeeCollectionPage'),
  'fees-followup':        () => import('../pages/FeeCollectionPage'),
  'fees-insights':        () => import('../pages/FeeCollectionPage'),
  'fees-pledges':         () => import('../pages/FeeCollectionPage'),
  'fees-unmatched':       () => import('../pages/FeeCollectionPage'),
  'fees-waivers':         () => import('../pages/fees/WaiverSummaryPage'),
  'fees-approvals':       () => import('../pages/ApprovalsPage/FeeApprovalsPage'),
  'fees-statements':      () => import('../pages/FeeCollectionPage'),
  'fees-types':           () => import('../pages/FeeCollectionPage'),
  'fees-structure':       () => import('../pages/FeeCollectionPage'),
  'fees-balances':        () => import('../pages/fees/FeeBalancesPage'),
  'fees-cleared':         () => import('../pages/fees/FeeBalancesPage'),
  'fees-overpay-students':() => import('../pages/fees/FeeBalancesPage'),
  'fees-sponsored':       () => import('../pages/fees/FeeBalancesPage'),
  'fees-discounted':      () => import('../pages/fees/FeeBalancesPage'),
  'fees-all-balances':    () => import('../pages/fees/FeeBalancesPage'),
  'fees-track-term':      () => import('../pages/fees/TrackPaymentsPage'),
  'fees-track-tdate':     () => import('../pages/fees/TrackPaymentsPage'),
  'fees-track-pdate':     () => import('../pages/fees/TrackPaymentsPage'),
  'fees-waivers-pending': () => import('../pages/fees/PendingWaiversPage'),
  'fees-overpaid-pending':() => import('../pages/fees/PendingOverpaymentsPage'),
  'fees-reversals-pending':() => import('../pages/fees/PendingReversalsPage'),
  'fees-reports':         () => import('../pages/FeeReportsPage'),
  'reports-center':       () => import('../pages/ReportsCenterPage'),
  'comm-notices':         () => import('../pages/NoticesPage'),
  'hr-portal':            () => import('../pages/hr/HRManager'),
  'hr-payroll':           () => import('../pages/hr/PayrollManager'),
  'accounting-dashboard': () => import('../pages/accounting/AccountingManager'),
  'inventory-items':      () => import('../pages/inventory/InventoryItems'),
  'library-catalog':      () => import('../pages/library/LibraryManager'),
  'transport-manager':    () => import('../pages/transport/TransportManager'),
  'transport-vehicles':   () => import('../pages/transport/TransportManager'),
  'transport-routes':     () => import('../pages/transport/TransportManager'),
  'facilities-classes':   () => import('../pages/FacilityManager'),
  'hostel-allocation':    () => import('../pages/transport/HostelAllocation'),
  'settings-school':      () => import('../pages/settings/SchoolSettings'),
  'settings-users':       () => import('../pages/settings/UserManagement'),
  'planner-duty-roster':  () => import('../pages/planner/DutyRosterPage'),
  'learning-dashboard':   () => import('../pages/lms/analytics/LearningAnalyticsPage'),
  'digital-diary':        () => import('../pages/lms/DigitalDiaryTeacherPage'),
  'learning-assignments': () => import('../pages/lms/assignments/AssignmentsPage'),
  'learning-lessons':     () => import('../pages/lms/lessons/LessonList'),
  'learning-lesson-builder': () => import('../pages/lms/lessons/LessonBuilderPage'),
  'learning-interactive': () => import('../pages/lms/QuizzesActivitiesPage'),
  'learning-revision':    () => import('../pages/lms/revision/RevisionLibraryPage'),
  'learning-analytics':   () => import('../pages/lms/analytics/LearningAnalyticsPage'),
  'learning-settings':    () => import('../pages/lms/settings/LMSSettingsPage'),
  'learning-marketplace': () => import('../pages/lms/MarketplacePage'),
};

const prefetch = (path) => {
  if (!path || !PREFETCH_MAP[path]) return;
  PREFETCH_MAP[path]().catch(() => {});
};

const ACCOUNTANT_NAV_GROUPS = [
  {
    label: 'Finance',
    items: [
      { label: 'Dashboard', path: 'finance-dashboard', icon: Home },
      { label: 'Fee Invoices', path: 'fees-invoices', icon: Receipt },
      { label: 'Expenses', path: 'accounting-expenses', icon: Receipt },
      { label: 'Banking', path: 'accounting-reconciliation', icon: Building2 },
      { label: 'Chart of Accounts', path: 'accounting-accounts', icon: BookOpen },
      { label: 'Budgets', path: 'accounting-dashboard', icon: Activity },
      { label: 'Reports', path: 'accounting-reports', icon: BarChart3 },
      { label: 'Audit Trail', path: 'settings-system-logs', icon: Activity },
    ],
  },
  {
    label: 'Communication',
    items: [
      { label: 'Inbox', path: 'comm-messages', icon: Mail },
      { label: 'Notices & Announcements', path: 'comm-notices', icon: Mail },
      { label: 'Message History', path: 'comm-history', icon: FileText },
    ],
  },
  {
    label: 'Documents',
    items: [
      { label: 'Document Center', path: 'docs-center', icon: FileText },
    ],
  },
  {
    label: 'Administration',
    items: [
      { label: 'Users & Roles',   path: 'settings-users',          icon: BookOpen  },
      { label: 'System Logs',     path: 'settings-system-logs',    icon: FileText  },
      { label: 'System Control',  path: 'settings-system-control', icon: ShieldAlert },
    ],
  },
];

// ─── Sidebar (root) ───────────────────────────────────────────────────────────
const Sidebar = React.memo(({
  sidebarOpen,
  setSidebarOpen,
  currentPage,
  onNavigate,
  brandingSettings,
  user,
  onOpenGitDialog,
}) => {
  const { role } = usePermissions();

  const theme = useMemo(() => getSidebarTheme(brandingSettings), [brandingSettings]);
  const [logoLoadFailed, setLogoLoadFailed] = useState(false);
  const navScrollRef = useRef(null);
  const sectionRefs = useRef({});

  const navData = useNavigation();

  // The owner reads the school end to end, not module by module, so their
  // sidebar follows the questions an owner asks rather than the shared
  // staff ordering. Everything else gets the module order.
  const isOwnerView = role === 'OWNER' || role === 'ADMIN';

  // Group navigation into simplified categories
  const groupedNav = useMemo(() => {
    // I will come back to that later. Sidebar-only visibility; routes and report form access remain available.
    const grouped = groupNavigationByCategory(navData)
      .map((group) => ({
        ...group,
        items: group.items.filter((section) => !section.hideFromSidebar),
      }))
      .filter((group) => group.items.length > 0);
    return isOwnerView ? applyOwnerNavigationOrder(grouped) : grouped;
  }, [navData, isOwnerView]);

  // ── Accordion state ──────────────────────────────────────────────────────
  // Only one section (1st-level menu, e.g. "Scholars") may be open at a time.
  // Everything starts collapsed so the sidebar opens showing just the
  // top-level rows. Clicking a header opens it and closes the rest.
  const [openSectionId, setOpenSectionId] = useState(null);

  // When the sidebar opens on a page, reveal that page's section once. This
  // is deliberately keyed on the open/close transition rather than on every
  // page change, so navigating between two pages inside the same section
  // does not fight the user's own collapse.
  const wasOpenRef = useRef(sidebarOpen);
  useEffect(() => {
    if (sidebarOpen && !wasOpenRef.current) {
      const group = groupedNav.find((g) =>
        g.items.some((section) => sectionContainsPage(section, currentPage))
      );
      const activeSection = group?.items.find((section) => sectionContainsPage(section, currentPage));
      setOpenSectionId(activeSection?.id ?? null);
    }
    wasOpenRef.current = sidebarOpen;
  }, [sidebarOpen, groupedNav, currentPage]);

  const toggleSection = useCallback((sectionId) => {
    setOpenSectionId((current) => (current === sectionId ? null : sectionId));
  }, []);

  /**
   * A section header does two things at once:
   *   1. opens the section (closing any other one) — the accordion behaviour
   *   2. navigates straight to the section's first menu item, so clicking
   *      "Scholars" lands you on Register Student / Students List without a
   *      second click.
   * Clicking the already-open section's header just collapses it.
   */
  const handleSectionHeaderClick = useCallback((section) => {
    toggleSection(section.id);
    if (openSectionId === section.id) return;
    const path = findDefaultPath(section.items);
    if (path) onNavigate(path);
  }, [openSectionId, onNavigate, toggleSection]);

  const handleSectionClick = useCallback((section) => {
    const path = findDefaultPath(section.items);
    if (path) onNavigate(path);
    else if (!sidebarOpen) setSidebarOpen(true);
  }, [onNavigate, setSidebarOpen, sidebarOpen]);

  const activeSectionId = useMemo(() => {
    for (const group of groupedNav) {
      const activeSection = group.items.find((section) => sectionContainsPage(section, currentPage));
      if (activeSection) return activeSection.id;
    }
    return null;
  }, [currentPage, groupedNav]);

  useEffect(() => {
    if (!sidebarOpen || !activeSectionId) return;
    const timer = window.setTimeout(() => {
      const sectionNode = sectionRefs.current[activeSectionId];
      const scrollNode = navScrollRef.current;
      if (!sectionNode || !scrollNode) return;

      const sectionTop = sectionNode.offsetTop;
      const sectionBottom = sectionTop + sectionNode.offsetHeight;
      const visibleTop = scrollNode.scrollTop;
      const visibleBottom = visibleTop + scrollNode.clientHeight;

      if (sectionTop < visibleTop || sectionBottom > visibleBottom) {
        scrollNode.scrollTo({
          top: Math.max(sectionTop - 24, 0),
          behavior: 'smooth',
        });
      }
    }, 320);

    return () => window.clearTimeout(timer);
  }, [activeSectionId, sidebarOpen]);

  const sidebarW = sidebarOpen ? SIDEBAR_EXPANDED_W : SIDEBAR_COLLAPSED_W;
  const schoolDisplayName = getSchoolDisplayName(
    brandingSettings?.schoolName,
    brandingSettings?.name,
    user?.school?.name,
    user?.schoolName,
    { fallback: 'School Portal' }
  );
  const schoolInitials = getInitials(schoolDisplayName);
  const schoolLogo =
    brandingSettings?.logoUrl ||
    user?.school?.logoUrl ||
    user?.school?.logo ||
    user?.logoUrl ||
    null;
  const showSchoolLogo = schoolLogo && !logoLoadFailed;

  useEffect(() => {
    setLogoLoadFailed(false);
  }, [schoolLogo]);

  if (role === 'ACCOUNTANT' && !navData?.isSidebarRestricted) {
    const financeBg = '#080083';
    const financeDark = '#05005f';
    const accountantNavGroups = ACCOUNTANT_NAV_GROUPS
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => hasPageAccess(user, item.path)),
      }))
      .filter((group) => group.items.length > 0);
    return (
      <aside
        style={{ width: sidebarW, backgroundColor: financeBg }}
        className="relative flex h-full flex-shrink-0 flex-col overflow-hidden border-r border-white/10 text-white transition-[width] duration-300 ease-in-out z-30"
      >
        <div
          style={{ height: HEADER_H, backgroundColor: financeDark }}
          className="flex flex-shrink-0 items-center border-b border-white/10 px-3"
        >
          {sidebarOpen ? (
            <div className="min-w-0 text-left">
              <p className={`truncate leading-tight text-white ${TYPE.brand}`}>
                {schoolDisplayName}
              </p>
            </div>
          ) : (
            <div className={`flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white shadow-inner ${TYPE.brand}`}>
              {showSchoolLogo ? (
                <img
                  src={schoolLogo}
                  alt={schoolDisplayName}
                  className="h-8 w-8 object-contain"
                  onError={() => setLogoLoadFailed(true)}
                />
              ) : (
                schoolInitials
              )}
            </div>
          )}
        </div>

        <nav className={`flex-1 overflow-y-auto overflow-x-hidden px-3 py-4 ${sidebarOpen ? 'custom-scrollbar' : 'hide-scrollbar-completely'}`}>
          {accountantNavGroups.map((group) => (
            <div key={group.label} className="mb-4 last:mb-0">
              {sidebarOpen && (
                <div className={`px-3 pb-1.5 pt-1 text-white/50 ${TYPE.eyebrow}`}>
                  {group.label}
                </div>
              )}
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = currentPage === item.path || (item.path === 'finance-dashboard' && currentPage === 'dashboard');
                  return (
                    <button
                      key={`${group.label}-${item.label}`}
                      type="button"
                      title={!sidebarOpen ? item.label : undefined}
                      onClick={() => onNavigate(item.path)}
                      onMouseEnter={() => prefetch(item.path)}
                      className={`
                        relative flex h-11 w-full items-center gap-3 rounded-[10px] px-3 text-left transition-all duration-200
                        ${isActive
                          ? 'bg-white/15 text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14)]'
                          : 'text-white/70 hover:bg-white/10 hover:text-white'}
                      `}
                    >
                      <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center">
                        <Icon size={17} strokeWidth={1.9} />
                      </span>
                      {sidebarOpen && (
                        <span className={`min-w-0 truncate ${isActive ? TYPE.sectionActive : TYPE.section}`}>
                          {item.label}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <footer style={{ backgroundColor: financeDark }} className="flex-shrink-0 border-t border-white/10 p-3">
          {/* <button
            type="button"
            onClick={() => onNavigate('help')}
            className="mb-2 flex h-11 w-full items-center gap-3 rounded-[10px] border border-white/10 px-3 text-white/80 transition-colors hover:bg-white/10 hover:text-white"
          >
            <HelpCircle size={17} />
            {sidebarOpen && <span className={`${TYPE.footer} font-medium`}>Help & Support</span>}
          </button> */}
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="flex h-10 w-full items-center gap-3 rounded-[10px] px-3 text-white/55 transition-colors hover:bg-white/10 hover:text-white"
            title={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
          >
            {sidebarOpen ? <X size={17} /> : <Menu size={17} />}
            {sidebarOpen && <span className={TYPE.footer}>Collapse</span>}
          </button>
        </footer>
      </aside>
    );
  }

  return (
    <aside
      style={{ width: sidebarW, backgroundColor: theme.bg }}
      className="relative flex flex-col h-full text-white transition-[width] duration-300 ease-in-out border-r border-white/10 shadow-xl flex-shrink-0 z-30"
    >
      {/* ── Institution identity ─────────────────────────────────────────── */}
      <div
        style={{ height: HEADER_H, backgroundColor: theme.dark }}
        className="flex items-center px-3 border-b border-white/10 overflow-hidden flex-shrink-0"
      >
        {sidebarOpen ? (
          <div className="min-w-0 text-left">
            <p className={`truncate leading-tight text-white ${TYPE.brand}`}>
              {schoolDisplayName}
            </p>
          </div>
        ) : (
          <div className={`flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white shadow-inner ${TYPE.brand}`}>
            {showSchoolLogo ? (
              <img
                src={schoolLogo}
                alt={schoolDisplayName}
                className="h-8 w-8 object-contain"
                onError={() => setLogoLoadFailed(true)}
              />
            ) : (
              schoolInitials
            )}
          </div>
        )}
      </div>

      {/* ── Nav scroll area ──────────────────────────────────────────────── */}
      <nav ref={navScrollRef} className={`flex-1 overflow-y-auto overflow-x-hidden py-3 px-2 space-y-0.5 ${sidebarOpen ? 'custom-scrollbar' : 'hide-scrollbar-completely'}`}>
        {groupedNav.map((group) => (
          <div key={group.id}>
            {/* ── Category band ──────────────────────────────────────────────
                The bands (ACADEMICS / LEARNER PRESENCE & MOVEMENT / FINANCE /
                OPERATIONS / COMMUNICATION) were removed by request: the
                sections underneath already name themselves, and "FINANCE"
                sitting directly above a "Finance" row read as clutter rather
                than as hierarchy. The band element is kept for `more` only,
                because that one is a genuine catch-all with no self-naming
                section beneath it.

                The rule below still runs for every group, so sections keep
                their visual separation — it is the *label* that goes, not the
                grouping. */}
            {sidebarOpen && group.items.length > 0 && group.id === 'more' && (
              <div className={`px-3 pb-1.5 pt-3 flex items-center gap-2 text-white/50 ${TYPE.eyebrow}`}>
                {group.icon && <group.icon size={13} strokeWidth={1.8} className="flex-shrink-0" />}
                <span>{group.label}</span>
              </div>
            )}
            <div className="space-y-0.5">
              {group.items.map((section) => (
                <div
                  key={section.id}
                  ref={(node) => {
                    if (node) sectionRefs.current[section.id] = node;
                    else delete sectionRefs.current[section.id];
                  }}
                >
                  <NavSection
                    section={section}
                    handleSectionClick={handleSectionClick}
                    onSectionHeaderClick={handleSectionHeaderClick}
                    isOpen={openSectionId === section.id}
                    sidebarOpen={sidebarOpen}
                    currentPage={currentPage}
                    onNavigate={onNavigate}
                    accentColor={theme.accent}
                  />
                </div>
              ))}
            </div>
            {sidebarOpen && group.id !== groupedNav[groupedNav.length - 1].id && (
              <div className="mt-3 mb-1 border-t border-white/10 -mx-2" />
            )}
          </div>
        ))}
      </nav>

      {/* ── Footer ───────────────────────────────────────────────────────── */}
      <footer
        style={{ backgroundColor: theme.dark }}
        className="flex-shrink-0 border-t border-white/10 px-2 py-2 space-y-0.5"
      >


        <button
          onClick={() => setSidebarOpen(!sidebarOpen)}
          className="w-full flex items-center gap-3 px-3 rounded-lg transition-all duration-200 text-white/50 hover:text-white hover:bg-white/10"
          style={{ height: 40 }}
          title={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
        >
          <span className="flex-shrink-0 flex items-center justify-center" style={{ width: 20 }}>
            {sidebarOpen ? <X size={17} /> : <Menu size={17} />}
          </span>
          {sidebarOpen && <span className={`${TYPE.footer} text-white/60`}>Collapse</span>}
        </button>
      </footer>
    </aside>
  );
});

// ─── SingleItem ───────────────────────────────────────────────────────────────
const SingleItem = ({ section, currentPage, onNavigate, sidebarOpen, accentColor }) => {
  const isActive = currentPage === section.id;
  return (
    <button
      onClick={() => !section.greyedOut && onNavigate(section.id)}
      onMouseEnter={() => prefetch(section.id)}
      disabled={!!section.greyedOut}
      title={!sidebarOpen ? section.label : undefined}
      className={`
        relative w-full flex items-center gap-3 px-3 rounded-lg transition-all duration-300 group
        ${isActive && sidebarOpen  ? `bg-white/15 text-white ${TYPE.sectionActive} shadow-sm ring-1 ring-white/20`
        : isActive && !sidebarOpen ? 'bg-white/10'
        : 'text-white/65 hover:text-white hover:bg-white/8'}
        ${section.greyedOut ? 'opacity-40 cursor-not-allowed' : ''}
      `}
      style={{ height: 44 }}
    >
      {isActive && (
        <span
          className="absolute left-0 top-3 bottom-3 w-0.5 rounded-r-full"
          style={{ backgroundColor: accentColor }}
        />
      )}
      <span className="flex-shrink-0 flex items-center justify-center" style={{ width: 20 }}>
        <section.icon size={18} strokeWidth={1.9} className={!sidebarOpen ? `${getCollapsedIconColor(section.id, isActive)} transition-all duration-300` : ''} />
      </span>
      {sidebarOpen && <span className={`truncate ${TYPE.section}`}>{section.label}</span>}
      {section.badge && (
        <span className={sidebarOpen
          ? `ml-auto ${getSectionBadgeClass(section)}`
          : `absolute right-1 top-1 ${getSectionBadgeClass(section, true)}`}
        >
          {section.badge}
        </span>
      )}
    </button>
  );
};

// ─── NavGroup ─────────────────────────────────────────────────────────────────
// Collapsible 3rd-level group (e.g. "Student Services", "Fee Management").
// Expansion is controlled by NavSection so only one sub-group is open at a
// time — the same space-saving rule the 1st-level menus follow.
//
// A group may itself contain sub-groups (the fee module groups five workflow
// buckets under "Fee Management"). Those nest one level deeper and follow the
// same one-open-at-a-time rule *within* their parent, so opening "Balances"
// inside "Fee Management" closes "Collect" but leaves "Fee Management" open
// inside the Finance section.
const NavGroup = ({
  item,
  isPrimaryGroup = false,
  isOpen = false,
  onToggle,
  currentPage,
  onNavigate,
  accentColor,
}) => {
  const expanded = isOpen;
  // Nested group toggles read as body text, not as eyebrows: they sit *inside*
  // a section, and the section header above already carries the uppercase
  // weight of the hierarchy. Only the amber assessment groups keep the label
  // treatment, because they are the one case where a group outranks a row.
  const labelClass = isPrimaryGroup
    ? `${TYPE.eyebrow} text-amber-400`
    : `${TYPE.groupToggle} text-white/55`;

  const children = item.items || [];
  const hasSubGroups = children.some((sub) => sub.type === 'group');

  // Sub-groups inside this group keep their own one-open-at-a-time state.
  const [openSubGroupId, setOpenSubGroupId] = React.useState(null);

  // When the group opens, reveal whichever sub-group holds the current page,
  // so the active item is never hidden behind a closed sub-group.
  React.useEffect(() => {
    if (!expanded) return;
    const holder = children.find(
      (sub) => sub.type === 'group'
        && (sub.items || []).some((leaf) => leaf.path === currentPage),
    );
    if (holder) setOpenSubGroupId(holder.id);
  }, [expanded, currentPage, children]);

  const toggleSubGroup = React.useCallback((groupId) => {
    setOpenSubGroupId((current) => (current === groupId ? null : groupId));
  }, []);

  return (
    <div className="mb-1.5 last:mb-0">
      <button
        type="button"
        onClick={() => onToggle?.(item.id)}
        aria-expanded={expanded}
        className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md transition-colors duration-150 hover:bg-white/5 hover:text-white ${labelClass}`}
      >
        {item.icon && (
          <item.icon size={12} strokeWidth={1.9} className={`${isPrimaryGroup ? 'text-amber-400' : 'opacity-70'} flex-shrink-0`} />
        )}
        <span className="truncate flex-1 text-left">{item.label}</span>
        <ChevronDown
          size={13}
          className={`flex-shrink-0 opacity-50 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
        />
      </button>
      {expanded && (
        <div className="ml-[9px] border-l border-white/10 pl-2.5 space-y-0.5 pt-0.5">
          {children.map(sub => {
            // A sub-group inside a group: render it as another collapsible
            // row so the fee module's five workflow buckets nest cleanly.
            if (sub.type === 'group') {
              const subExpanded = openSubGroupId === sub.id;
              return (
                <div key={sub.id} className="mb-1 last:mb-0">
                  <button
                    type="button"
                    onClick={() => toggleSubGroup(sub.id)}
                    aria-expanded={subExpanded}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md transition-colors duration-150 hover:bg-white/5 hover:text-white text-body-sm font-medium text-white/75"
                  >
                    {sub.icon && <sub.icon size={12} strokeWidth={1.9} className="opacity-70 flex-shrink-0" />}
                    <span className="truncate flex-1 text-left">{sub.label}</span>
                    <ChevronDown
                      size={13}
                      className={`flex-shrink-0 opacity-50 transition-transform duration-200 ${subExpanded ? 'rotate-180' : ''}`}
                    />
                  </button>
                  {subExpanded && (
                    <div className="ml-[9px] border-l border-white/10 pl-2.5 space-y-0.5 pt-0.5">
                      {(sub.items || []).map(leaf => (
                        <LeafItem key={leaf.id} item={leaf} currentPage={currentPage} onNavigate={onNavigate} accentColor={accentColor} />
                      ))}
                    </div>
                  )}
                </div>
              );
            }
            return <LeafItem key={sub.id} item={sub} currentPage={currentPage} onNavigate={onNavigate} accentColor={accentColor} />;
          })}
        </div>
      )}
    </div>
  );
};

// ─── NavSection ───────────────────────────────────────────────────────────────
// A 1st-level menu ("Scholars", "Tutors", …). Expansion is fully controlled by
// the parent so the sidebar can enforce "only one open at a time".
const NavSection = React.memo(({
  section,
  handleSectionClick,
  onSectionHeaderClick,
  isOpen = false,
  sidebarOpen,
  currentPage,
  onNavigate,
  accentColor,
  isBottom = false,
}) => {
  const hasChildren = (section.items?.length || 0) > 0;
  const hideChildrenInSidebar = hasChildren && section.hideChildrenInSidebar;
  const showChildrenWhenCollapsed = hasChildren && section.showChildrenWhenCollapsed;

  const isChildActive = useMemo(() => {
    if (!hasChildren) return false;
    const check = (items) => (items || []).some(i =>
      i.type === 'group' ? check(i.items) : i.path === currentPage
    );
    return check(section.items);
  }, [section.items, currentPage, hasChildren]);

  const isActive     = currentPage === section.id || isChildActive;
  const isAssessment = section.id === 'assessment';

  // `isOpen` drives rendering; `isActive` only drives highlighting, so a
  // collapsed section containing the current page still shows an accent bar.
  const isExpanded = isOpen;

  // Sub-groups inside this section follow the same one-open-at-a-time rule.
  // They start closed, except the one holding the current page.
  const [openGroupId, setOpenGroupId] = useState(null);

  useEffect(() => {
    if (!isExpanded) return;
    const groupHoldingPage = (section.items || []).find(
      (item) => item.type === 'group'
        && (item.items || []).some((sub) => sub.path === currentPage),
    );
    if (groupHoldingPage) setOpenGroupId(groupHoldingPage.id);
  }, [isExpanded, currentPage, section.items]);

  const toggleGroup = useCallback((groupId) => {
    setOpenGroupId((current) => (current === groupId ? null : groupId));
  }, []);

  if (!hasChildren || hideChildrenInSidebar) {
    return (
      <SingleItem
        section={section}
        currentPage={currentPage}
        onNavigate={hideChildrenInSidebar ? () => handleSectionClick(section) : onNavigate}
        sidebarOpen={sidebarOpen}
        accentColor={accentColor}
      />
    );
  }

  const headerClass = `
    relative w-full flex items-center px-3 rounded-lg transition-all duration-200
    ${isAssessment
      ? (isActive ? 'text-amber-300 bg-amber-500/10' : 'text-amber-400/70')
      : (isActive ? 'text-white bg-white/8' : 'text-white/60')}
    ${section.greyedOut ? 'opacity-40' : ''}
  `;

  const sectionItemsBlock = (
    <div className={`ml-[11px] mt-1 border-l border-white/10 pl-3 space-y-0.5 ${isBottom ? 'mb-2' : 'mb-1'}`}>
      {section.items.map(item => {
        if (item.hidden) return null;
        if (item.type === 'group') {
          const isPrimaryGroup =
            section.id === 'assessment' && (item.id === 'group-summative' || item.id === 'group-formative');
          return (
            <NavGroup
              key={item.id}
              item={item}
              isPrimaryGroup={isPrimaryGroup}
              isOpen={openGroupId === item.id}
              onToggle={toggleGroup}
              currentPage={currentPage}
              onNavigate={onNavigate}
              accentColor={accentColor}
            />
          );
        }
        return <LeafItem key={item.id} item={item} currentPage={currentPage} onNavigate={onNavigate} accentColor={accentColor} />;
      })}
    </div>
  );

  if (!sidebarOpen && showChildrenWhenCollapsed) {
    return (
      <div className="space-y-0.5" aria-label={section.label}>
        {section.items.filter((item) => item.type !== 'group').map((item) => {
          const Icon = item.icon || section.icon;
          const itemActive = currentPage === item.path || currentPage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              title={item.label}
              aria-label={item.label}
              aria-current={itemActive ? 'page' : undefined}
              onClick={() => !item.greyedOut && !item.comingSoon && onNavigate(item.path, item.params)}
              onMouseEnter={() => prefetch(item.path)}
              disabled={!!(item.greyedOut || item.comingSoon)}
              className={`group relative flex h-11 w-full items-center justify-center rounded-lg transition-all duration-200 ${itemActive ? 'bg-white/10' : 'hover:bg-white/8'} ${item.greyedOut || item.comingSoon ? 'cursor-not-allowed opacity-40' : ''}`}
            >
              {itemActive && <span className="absolute bottom-3 left-0 top-3 w-0.5 rounded-r-full" style={{ backgroundColor: accentColor }} />}
              <Icon size={18} className={`${getCollapsedIconColor(item.id, itemActive)} transition-all duration-300`} />
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div>
      {sidebarOpen ? (
        <>
          <div
            className={`${headerClass} ${section.greyedOut ? 'pointer-events-none' : 'cursor-pointer'}`}
            style={{ height: 40 }}
            onClick={() => onSectionHeaderClick?.(section)}
            role="button"
            aria-expanded={isExpanded}
            tabIndex={section.greyedOut ? -1 : 0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSectionHeaderClick?.(section);
              }
            }}
          >
            {isActive && (
              <span
                className="absolute left-0 top-3 bottom-3 w-0.5 rounded-r-full"
                style={{ backgroundColor: accentColor }}
              />
            )}
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <span className="flex-shrink-0 flex items-center justify-center" style={{ width: 20 }}>
                <section.icon size={18} className={isAssessment ? 'text-amber-400' : undefined} />
              </span>
              <span className={`truncate text-left flex-1 ${TYPE.section}`}>{section.label}</span>
              {section.badge && (
                <span className={getSectionBadgeClass(section)}>
                  {section.badge}
                </span>
              )}
              <ChevronDown
                size={15}
                className={`transition-transform duration-200 text-white/40 ${isExpanded ? 'rotate-180' : ''}`}
              />
            </div>
          </div>
          {isExpanded && sectionItemsBlock}
        </>
      ) : (
        <button
          type="button"
          onClick={() => !section.greyedOut && handleSectionClick(section)}
          disabled={!!section.greyedOut}
          title={section.label}
          className={`
            relative w-full flex items-center px-3 rounded-lg transition-all duration-300 group
            ${isActive ? 'bg-white/10' : 'hover:bg-white/8'}
            ${section.greyedOut ? 'opacity-40 cursor-not-allowed' : ''}
          `}
          style={{ height: 44 }}
        >
          {isActive && (
            <span
              className="absolute left-0 top-3 bottom-3 w-0.5 rounded-r-full"
              style={{ backgroundColor: accentColor }}
            />
          )}
          <div className="flex items-center gap-3 flex-1 min-w-0 justify-center">
            <span className="flex-shrink-0 flex items-center justify-center" style={{ width: 20 }}>
              <section.icon size={18} className={`${getCollapsedIconColor(section.id, isActive)} transition-all duration-300`} />
            </span>
          </div>
          {section.badge && (
            <span className={`absolute right-1 top-1 ${getSectionBadgeClass(section, true)}`}>
              {section.badge}
            </span>
          )}
        </button>
      )}
    </div>
  );
});

// ─── LeafItem ─────────────────────────────────────────────────────────────────
const LeafItem = ({ item, currentPage, onNavigate }) => {
  const isActive = currentPage === item.path;
  return (
    <button
      onClick={() => !item.greyedOut && !item.comingSoon && onNavigate(item.path, item.params)}
      onMouseEnter={() => prefetch(item.path)}
      disabled={!!(item.greyedOut || item.comingSoon)}
      className={`
        w-full text-left flex items-center justify-between px-2 py-[5px] rounded-md transition-all duration-150
        ${item.greyedOut || item.comingSoon
          ? 'text-white/25 cursor-not-allowed'
          : isActive
            ? `text-white ${TYPE.leafActive} bg-white/10`
            : `text-white/60 hover:text-white hover:bg-white/5 ${TYPE.leaf}`}
      `}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2">
        {item.icon && <item.icon size={13} strokeWidth={1.9} className="shrink-0 opacity-75" />}
        <span className="truncate">{item.label}</span>
      </span>
      {item.comingSoon && (
        <span className={`ml-2 flex-shrink-0 rounded border border-amber-400/25 bg-amber-400/15 px-1.5 py-[1px] uppercase text-amber-400 ${TYPE.badge}`}>
          Soon
        </span>
      )}
    </button>
  );
};

// ─── display names ────────────────────────────────────────────────────────────
Sidebar.displayName    = 'Sidebar';
NavSection.displayName = 'NavSection';
NavGroup.displayName   = 'NavGroup';

export default Sidebar;
