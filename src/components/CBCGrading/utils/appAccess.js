import { getEnabledAppsForUser, hasFeeModuleAccess, isStarterPackageApps } from '../../../utils/packageAccess';

const PAGE_APP_REQUIREMENTS = {
  'planner-calendar': 'planner',
  'annual-planner': 'planner',
  'events-calendar': 'planner',
  'timetable': 'timetable',
  'planner-timetable': 'timetable',
  'student-timetable': 'timetable',
  'planner-schemes': 'curriculum',
  'planner-duty-roster': 'planner',

  'learners-list': 'student-registry',
  'learners-overview': 'student-registry',
  'teacher-learner-analysis': 'student-registry',
  'learners-admissions': 'student-registry',
  'learners-reports': 'student-registry',
  'learner-profile-report': 'student-registry',
  'learners-transfers-in': 'student-registry',
  'learners-exited': 'student-registry',
  'learners-promotion': 'student-registry',
  'learners-transfer-out': 'student-registry',
  'learner-profile': 'student-registry',
  'learners-uniform': 'inventory',
  // Registry desk queues — all four now render inside one tabbed screen.
  'learners-queues': 'student-registry',
  'learners-pending-enrollments': 'student-registry',
  'learners-declined-applications': 'student-registry',
  'learners-archived': 'student-registry',
  'learners-graduates': 'student-registry',
  // These three are linked from the Scholars module but had no app
  // requirement, so they bypassed the module gate entirely.
  'learners-id-print': 'student-registry',
  'parents-list': 'student-registry',
  'docs-center': 'student-registry',

  'attendance-daily': 'attendance',
  'attendance-reports': 'attendance',
  'attendance-configuration': 'attendance',

  'assess-mobile-dashboard': 'gradebook',
  'assess-formative': 'gradebook',
  'assess-formative-report': 'gradebook',
  'assess-holistic-summary': 'gradebook',
  'assess-summative-tests': 'gradebook',
  'assess-summative-assessment': 'gradebook',
  'assess-learner-reports': 'exams',
  'assess-values': 'gradebook',
  'assess-cocurricular': 'gradebook',
  'assess-core-competencies': 'gradebook',
  'assess-learning-areas': 'gradebook',
  'assess-performance-scale': 'gradebook',
  'assess-summative-report': 'exams',
  'assess-custom-reports': 'exams',
  'assess-summary-report': 'gradebook',
  'assess-subject-analysis': 'exams',
  'assess-print-center': 'exams',
  'assess-termly-report': 'exams',
  'academic-intelligence': 'exams',
  'academic-section-analysis': 'exams',
  'academic-subject-intelligence': 'exams',
  'academic-gender-analysis': 'exams',
  'academic-stream-analysis': 'exams',
  'academic-competency-analysis': 'exams',
  'academic-learner-risk': 'exams',
  'academic-growth-trends': 'exams',
  'academic-ai-insights': 'exams',
  'academic-top-bottom-performers': 'exams',

  'comm-notices': 'announcements',
  'comm-messages': null,
  'comm-history': 'sms-notifications',

  'learning-hub-materials': 'lms',
  'learning-hub-assignments': 'lms',
  'learning-hub-lesson-plans': 'lms',
  'coding-playground': 'lms',
  'learning-hub-library': 'library',

  'lms-courses': 'lms',
  'lms-content': 'lms',
  'lms-enrollments': 'lms',
  'lms-progress': 'lms',
  'lms-reports': 'lms',
  'student-courses': 'lms',
  'student-diary': 'lms',
  'student-assignments': 'lms',
  'student-progress': 'lms',
  'student-quizzes': 'lms',
  'student-course-view': 'lms',

  'learning-dashboard':   'lms-professional',
  'digital-diary':        'lms-professional',
  'learning-assignments': 'lms-professional',
  'learning-assignment-create': 'lms-professional',
  'learning-assignment-edit': 'lms-professional',
  'learning-assignment-detail': 'lms-professional',
  'learning-marking-interface': 'lms-professional',
  'learning-lessons':     'lms-professional',
  'learning-revision':    'lms-professional',
  'learning-analytics':   'lms-professional',
  'learning-settings':    'lms-professional',
  'learning-marketplace': 'lms-enterprise',

  'hr-portal': 'staff-hr',
  'hr-staff-profiles': 'staff-hr',
  'hr-leave': 'staff-hr',
  'hr-payroll': 'payroll',
  'hr-documents': 'staff-hr',
  'hr-attendance': 'staff-hr',
  'hr-performance': 'staff-hr',

  'accounting-dashboard': 'accounting',
  'accounting-accounts': 'accounting',
  'accounting-entries': 'accounting',
  'accounting-expenses': 'accounting',
  'accounting-vendors': 'accounting',
  'accounting-reconciliation': 'accounting',
  'accounting-reports': 'accounting',
  'accounting-config': 'accounting',

  'inventory-items': 'inventory',
  'inventory-categories': 'inventory',
  'inventory-stores': 'inventory',
  'inventory-movements': 'inventory',
  'inventory-requisitions': 'inventory',
  'inventory-transfers': 'inventory',
  'inventory-adjustments': 'inventory',
  'inventory-assets': 'inventory',
  'inventory-class-assignments': 'inventory',

  'library-catalog': 'library',
  'library-circulation': 'library',
  'library-fees': 'library',
  'library-inventory': 'library',
  'library-members': 'library',

  // Transport — always available to staff with TRANSPORT_MANAGEMENT. The
  // `transport` module toggle is NOT enforced here: it was disabled on a live
  // tenant and removed the whole module from navigation. An inactive module
  // row must not hide pages people are still meant to use.
  'transport-manager': null,
  'transport-vehicles': null,
  'transport-routes': null,
  'transport-tracking': null,
  'transport-drivers': null,
  'transport-runs': null,
  'driver-app-devices': null,
  'transport-students': null,
  'hostel-fees': null,
  'transport-reports': null,

  // Facility Management — classes, streams and hostel allocation. The
  // 'facilities' slug is checked only when the school has a module list;
  // an empty module list means every module is available.
  'facilities-classes': 'facilities',
  'hostel-allocation': 'facilities',

  'biometric-dashboard': 'biometric',
  'biometric-enrollment': 'biometric',
  'biometric-devices': 'biometric',
  'biometric-logs': 'biometric',
  'biometric-reports': 'biometric',
  'biometric-api': 'biometric',

  // Phase 2.0 — Presence, Boarding, Analytics
  'presence-dashboard':  null,   // available to all admin roles
  'presence-timeline':   null,
  'boarding-dashboard':  null,   // gated by boarding feature flag (future)
  'analytics-dashboard': null,
  'knowledge-base':      null,   // available to all roles

  'fees-overview': 'fee-management',
  'fees-collection': 'fee-management',
  'finance-dashboard': 'fee-management',
  'fees-invoice-detail': 'fee-management',
  'fees-invoices': 'fee-management',
  'fees-approvals': 'fee-management',
  'fees-refunds': 'fee-management',
  'fees-assigned': 'fee-management',
  'fees-pledges': 'fee-management',
  'fees-record-payment': 'fee-management',
  'fees-structure': 'fee-management',
  'fees-types': 'fee-management',
  'fees-reports': 'fee-management',
  'fees-statements': 'fee-management',
  'fees-unmatched': 'fee-management',
  // Fee Management menu — balances, tracking and the review queues.
  'fees-balances': 'fee-management',
  'fees-cleared': 'fee-management',
  'fees-overpay-students': 'fee-management',
  'fees-sponsored': 'fee-management',
  'fees-discounted': 'fee-management',
  'fees-all-balances': 'fee-management',
  'fees-track-term': 'fee-management',
  'fees-track-tdate': 'fee-management',
  'fees-track-pdate': 'fee-management',
  'fees-waivers-pending': 'fee-management',
  'fees-overpaid-pending': 'fee-management',
  'fees-reversals-pending': 'fee-management',
  'fees-followup': 'fee-management',
  'fees-insights': 'fee-management',
  'fees-collection-summary': 'fee-management',
  'fees-waivers': 'fee-management',
  'parent-portal-fees': 'fee-management',

  'settings-school': 'school-settings',
  'settings-branding': 'school-settings',
  'settings-modules': 'school-settings',
  'settings-users': 'user-management',
  'settings-approvals': 'approvals',
  'settings-communication': 'sms-notifications',
  'settings-payment': 'fee-management',
  'reports-center': null,
};

const ROLE_PAGE_ALLOWLIST = {
  STUDENT: new Set([
    'dashboard',
    'student-courses',
    'student-diary',
    'student-assignments',
    'learning-assignment-detail',
    'student-progress',
    'student-quizzes',
    'student-course-view',
    'student-profile',
    'student-attendance',
    'student-timetable',
    'student-pathway-planner',
    'comm-messages',
    'student-career-explorer',
    'pathway-guide',
    'learning-leaderboard',
    'settings-profile'
  ]),
  PARENT: new Set([
    'dashboard',
    'parent-portal-home',
    'parent-portal-children',
    'parent-portal-fees',
    'parent-portal-messages',
    'comm-messages',
    'parent-portal-more',
    'parent-portal-results',
    'parent-portal-attendance',
    'parent-portal-transport',
    'parent-portal-homework',
    'parent-portal-documents',
    'parent-portal-support',
    'parent-portal-pathway',
    'parent-portal-schools',
    'parent-portal-academics',
    'parent-portal-communication',
    'parent-portal-school-today',
    'parent-portal-suggestion',
    'fees-statements',
    'events-calendar',
    'learner-profile',
    'pathway-guide',
    'settings-profile'
  ])
};

const PARENT_PORTAL_PAGES = new Set([
  'parent-portal-home',
  'parent-portal-children',
  'parent-portal-fees',
  'parent-portal-messages',
  'parent-portal-more',
  'parent-portal-results',
  'parent-portal-attendance',
  'parent-portal-transport',
  'parent-portal-homework',
  'parent-portal-documents',
  'parent-portal-support',
  'parent-portal-pathway',
  'parent-portal-schools',
  'parent-portal-academics',
  'parent-portal-communication',
  'parent-portal-school-today',
  'parent-portal-suggestion',
  'events-calendar',
]);

const FINANCE_ROLES = new Set(['ACCOUNTANT']);
const STUDENT_ROLES = new Set(['STUDENT']);
const PARENT_PORTAL_PERMISSIONS = new Set([
  'VIEW_OWN_CHILDREN',
  'VIEW_CHILDREN_REPORTS',
  'VIEW_CHILDREN_ATTENDANCE',
  'VIEW_OWN_BALANCE',
]);

export const normalizeRole = (role) => String(role || '').trim().toUpperCase();

const isSuperAdmin = (user) => {
  const roles = Array.isArray(user?.roles) ? user.roles.map(normalizeRole) : [];
  return normalizeRole(user?.role) === 'SUPER_ADMIN' || roles.includes('SUPER_ADMIN');
};

const SETTINGS_PAGES = new Set([
  'settings-school',
  'settings-branding',
  'settings-modules',
  'settings-academic',
  'settings-users',
  'settings-approvals',
  'settings-system-logs',
  'settings-system-control',
  'operations-insights',
  'settings-communication',
  'settings-payment',
  'settings-profile',
  'reports-center',
  'system-maintenance',
]);

export const userHasParentPortalAccess = (user) => {
  if (normalizeRole(user?.role) === 'PARENT') return true;
  const roles = Array.isArray(user?.roles) ? user.roles.map(normalizeRole) : [];
  if (roles.includes('PARENT')) return true;
  const permissions = Array.isArray(user?.permissions) ? user.permissions : [];
  return permissions.some(permission => PARENT_PORTAL_PERMISSIONS.has(String(permission || '').trim().toUpperCase()));
};

export const isParentPortalPage = (page) => {
  const normalizedPage = page?.split('?')[0];
  return PARENT_PORTAL_PAGES.has(normalizedPage);
};

export const resolveDashboardPage = (user) => {
  const role = normalizeRole(user?.role);
  if (userHasParentPortalAccess(user)) return 'parent-portal-home';
  if (STUDENT_ROLES.has(role)) return 'dashboard';
  if (FINANCE_ROLES.has(role)) return 'finance-dashboard';
  if (role === 'TEACHER') {
    const enabledApps = getEnabledAppsForUser(user);
    if (!enabledApps.length || enabledApps.includes('lms-professional') || enabledApps.includes('lms')) {
      return 'digital-diary';
    }
  }
  return 'dashboard';
};

const SECONDARY_ONLY_PAGES = new Set([
  'sec-form-groups',
  'sec-schemes',
  'sec-mark-entry',
  'sec-cats',
  'sec-mid-term',
  'sec-end-term',
  'sec-kcse-mock',
  'sec-mean-grades',
  'sec-rankings',
  'sec-subject-analysis',
  'sec-report-cards',
  'sec-kcse-prediction',
  // sec-pathways is available in transition planning; sec-subjects remains secondary-only.
  'sec-subjects',
]);

const TERTIARY_ONLY_PAGES = new Set([
  'tert-departments',
  'tert-programs',
  'tert-units',
  'tert-enrollment',
  'tert-cats',
  'tert-exams',
  'tert-mark-entry',
  'tert-grade-sheet',
  'tert-unit-results',
  'tert-gpa',
  'tert-semester-report',
  'tert-transcripts',
  'tert-classifications',
  'tert-clubs',
  'tert-clearance',
]);

const INSTITUTION_AGNOSTIC_PAGES = new Set([
  'dashboard',
  'help',
  'settings-academic',
  'settings-school',
  'settings-modules',
  'settings-users',
  'settings-system-logs',
  'settings-system-control',
  'operations-insights',
  'settings-communication',
  'settings-payment',
  'settings-profile',
  'system-maintenance',
  'comm-notices',
  'comm-messages',
  'comm-history',
  // ── Pathway Planner — available in ALL institution types ──────────────────
  // Grade 7-9 (PRIMARY_CBC) → pathway planning and school selection
  // Grade 10-12 (SECONDARY) → subject combination execution
  'sec-pathway-counsellor',
  'sec-pathway-overview',
  'sec-pathways',
  'sec-school-catalogue',
  'pathways-admin',
  'pathway-guide',
  'parent-portal-pathway',
  'parent-portal-schools',
  'student-pathway-planner',
  'student-career-explorer',
]);

const isInstitutionPageAllowed = (institutionTypeRaw, page) => {
  const institutionType = String(institutionTypeRaw || 'PRIMARY_CBC').toUpperCase();
  if (INSTITUTION_AGNOSTIC_PAGES.has(page)) return true;
  if (SECONDARY_ONLY_PAGES.has(page)) return institutionType === 'SECONDARY';
  if (TERTIARY_ONLY_PAGES.has(page)) return institutionType === 'TERTIARY';
  return institutionType === 'PRIMARY_CBC' || institutionType === 'SECONDARY' || institutionType === 'TERTIARY';
};

export const getRequiredAppForPage = (page) => {
  const normalizedPage = page?.split('?')[0];
  return PAGE_APP_REQUIREMENTS[normalizedPage] || null;
};

export const hasAppAccess = (user, slug) => {
  if (!slug) return true;

  const enabledApps = getEnabledAppsForUser(user);
  if (!Array.isArray(enabledApps) || enabledApps.length === 0) return true;
  if (enabledApps.includes(slug)) return true;
  if (slug === 'lms-professional') return enabledApps.includes('lms');
  return false;
};

export const hasPageAccess = (user, page) => {
  const normalizedPage = page?.split('?')[0];
  const role = user?.role;
  const allowlist = role ? ROLE_PAGE_ALLOWLIST[role] : null;
  const requiredApp = getRequiredAppForPage(normalizedPage);

  const enabledApps = getEnabledAppsForUser(user);
  if (
    requiredApp === 'fee-management' &&
    enabledApps.length > 0 &&
    (!hasFeeModuleAccess(enabledApps) || isStarterPackageApps(enabledApps))
  ) {
    return false;
  }

  if (isParentPortalPage(normalizedPage) && !userHasParentPortalAccess(user)) {
    return false;
  }

  if (allowlist && !allowlist.has(normalizedPage)) {
    return false;
  }

  if (!isInstitutionPageAllowed(user?.institutionType, normalizedPage)) {
    return false;
  }

  if (isSuperAdmin(user) && SETTINGS_PAGES.has(normalizedPage)) {
    return true;
  }

  return hasAppAccess(user, requiredApp);
};

export { PAGE_APP_REQUIREMENTS };
