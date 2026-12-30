/**
 * secondaryNav.js
 * Navigation structure for Secondary Schools (8-4-4 / KCSE curriculum)
 */

import {
  Home, Mail, Calendar, Users, GraduationCap,
  TrendingUp, Settings, BookOpen, Users2, Truck,
  CreditCard, PieChart, Package, Receipt, FileText,
  ClipboardList, BarChart3, Award, BookMarked, Activity, Wrench, Brain,
  UserPlus, Building2
} from 'lucide-react';

export const secondaryNavSections = [
  {
    id: 'dashboard',
    label: 'Overview',
    icon: Home,
    items: [],
    permission: null,
  },
  {
    id: 'communications',
    label: 'Inbox',
    icon: Mail,
    permission: null,
    items: [
      { id: 'comm-notices',  label: 'Notices & Announcements', path: 'comm-notices',  permission: null },
      { id: 'comm-messages', label: 'Messages',                path: 'comm-messages', permission: 'VIEW_INBOX' },
      { id: 'comm-history',  label: 'Message History',         path: 'comm-history',  permission: null },
    ],
  },

  // ── School ────────────────────────────────────────────────────────────────
  {
    id: 'students',
    label: 'Students',
    icon: Users,
    permission: null,
    items: [
      {
        id: 'students-registry', label: 'Registry', type: 'group', items: [
          { id: 'students-list',    label: 'Students List',       path: 'learners-list',     permission: 'VIEW_ALL_LEARNERS', icon: Users },
          { id: 'students-register', label: 'Register Student',    path: 'learners-admissions', permission: 'CREATE_LEARNER', icon: UserPlus },
          { id: 'parents-list',     label: 'Parents & Guardians', path: 'parents-list',      permission: 'VIEW_ALL_USERS', icon: Users2 },
          { id: 'students-reports', label: 'Reports',             path: 'learners-reports',  permission: 'VIEW_ALL_LEARNERS', icon: BarChart3 },
        ],
      },
      {
        // The four registry desk queues collapsed into one screen with a tab
        // rail (StudentQueuesPage). One sidebar row, four tabs.
        id: 'students-queues', label: 'Queues', type: 'group', items: [
          { id: 'students-queues-list', label: 'Student Queues', path: 'learners-queues', permission: 'VIEW_ALL_LEARNERS', icon: ClipboardList },
        ],
      },
      {
        id: 'students-services', label: 'Services', type: 'group', items: [
          { id: 'students-promotion',  label: 'Promotion',          path: 'learners-promotion',  permission: 'PROMOTE_LEARNER', app: 'planner' },
          { id: 'students-uniform',    label: 'Uniform Allocation', path: 'learners-uniform',    permission: 'VIEW_ALL_LEARNERS', app: 'inventory' },
          { id: 'students-id-print',   label: 'ID Card Printing',   path: 'learners-id-print',   permission: 'VIEW_ALL_LEARNERS', icon: CreditCard },
          { id: 'students-documents',  label: 'Student Documents',  path: 'docs-center', params: { category: 'students' }, permission: 'VIEW_ALL_LEARNERS', icon: FileText },
        ],
      },
    ],
  },
  {
    id: 'teachers',
    label: 'Teachers',
    icon: GraduationCap,
    permission: 'MANAGE_TEACHERS',
    items: [
      { id: 'teachers-list', label: 'Teachers List', path: 'teachers-list', permission: 'MANAGE_TEACHERS', icon: GraduationCap },
      { id: 'sec-teachers-directory', label: 'Staff Directory', path: 'hr-staff-profiles', params: { from: 'teachers' }, permission: 'MANAGE_TEACHERS', icon: Users2 },
      { id: 'sec-teachers-duty-roster', label: 'Duty Roster', path: 'planner-duty-roster', params: { from: 'teachers' }, permission: 'MANAGE_TEACHERS', icon: ClipboardList },
      { id: 'sec-teachers-timetable', label: 'Timetable', path: 'planner-timetable', params: { from: 'teachers' }, permission: 'ACCESS_TIMETABLE', icon: Calendar },
      { id: 'sec-teachers-schemes', label: 'Schemes of Work', path: 'planner-schemes', params: { from: 'teachers' }, permission: 'MANAGE_TEACHERS', icon: BookOpen },
    ],
  },
  // Parents is no longer a standalone menu — Parents List is nested under Students
  // {
  //   id: 'parents',
  //   label: 'Parents',
  //   icon: UserCheck,
  //   permission: 'VIEW_ALL_USERS',
  //   items: [
  //     { id: 'parents-list', label: 'Parents List', path: 'parents-list', permission: 'VIEW_ALL_USERS' },
  //   ],
  // },

  // ── Academics ─────────────────────────────────────────────────────────────
  {
    id: 'secondary-academics',
    label: 'Academics',
    icon: BookMarked,
    permission: null,
    items: [
      { id: 'sec-form-groups', label: 'Grade Streams',   path: 'sec-form-groups',   permission: 'MANAGE_FACILITIES' },
      { id: 'sec-timetable',   label: 'Timetable',       path: 'planner-timetable', permission: 'ACCESS_TIMETABLE' },
      { id: 'sec-schemes',     label: 'Schemes of Work', path: 'planner-schemes',   permission: null, icon: ClipboardList },
    ],
  },

  // ── Pathway Planner ───────────────────────────────────────────────────────
  {
    id: 'pathway-planner',
    label: 'Senior Pathway Progress Centre',
    icon: Award,
    permission: null,
    items: [
      { id: 'pathways-admin-overview', label: 'Overview',             path: 'pathways-admin',         params: { tab: 'dashboard' }, permission: 'MANAGE_PATHWAY_CATALOG' },
      { id: 'sec-pathway-counsellor', label: 'Counsellor Workbench', path: 'sec-pathway-counsellor', permission: 'VIEW_ALL_LEARNERS'      },
      {
        id: 'pathway-catalogues',
        label: 'Catalogues',
        type: 'group',
        items: [
          { id: 'sec-pathways',         label: 'Pathway Catalogue', path: 'sec-pathways',         permission: 'VIEW_ACADEMIC_SETTINGS' },
          { id: 'sec-school-catalogue', label: 'School Catalogue',  path: 'sec-school-catalogue', permission: 'VIEW_ACADEMIC_SETTINGS' },
          { id: 'sec-subjects',         label: 'Subject Catalog',   path: 'sec-subjects',         permission: 'ACADEMIC_SETTINGS'      },
        ],
      },
      {
        id: 'pathway-administration',
        label: 'Configurations',
        type: 'group',
        items: [
          { id: 'sec-school-offerings',      label: 'School Offerings', path: 'sec-school-offerings',                          permission: 'MANAGE_PATHWAY_OFFERINGS' },
          { id: 'pathways-admin-content',     label: 'Content',        path: 'pathways-admin', params: { tab: 'content' },     permission: 'MANAGE_PATHWAY_CATALOG' },
          { id: 'pathways-admin-schools',     label: 'Senior Schools', path: 'pathways-admin', params: { tab: 'schools' },     permission: 'MANAGE_PATHWAY_CATALOG' },
          { id: 'pathways-admin-corrections', label: 'Corrections',    path: 'pathways-admin', params: { tab: 'corrections' }, permission: 'MANAGE_PATHWAY_CATALOG' },
          { id: 'pathways-admin-rules',       label: 'Rules',          path: 'pathways-admin', params: { tab: 'rules' },       permission: 'MANAGE_PATHWAY_CATALOG' },
          { id: 'pathways-admin-imports',     label: 'Imports',        path: 'pathways-admin', params: { tab: 'imports' },     permission: 'MANAGE_PATHWAY_CATALOG' },
          { id: 'pathways-admin-quality',     label: 'Data Quality',   path: 'pathways-admin', params: { tab: 'quality' },     permission: 'MANAGE_PATHWAY_CATALOG' },
          { id: 'pathways-admin-analytics',   label: 'Analytics',      path: 'pathways-admin', params: { tab: 'analytics' },   permission: 'MANAGE_PATHWAY_CATALOG' },
          { id: 'pathways-admin-history',     label: 'History',        path: 'pathways-admin', params: { tab: 'history' },     permission: 'MANAGE_PATHWAY_CATALOG' },
          { id: 'pathways-admin-audit',       label: 'Audit',          path: 'pathways-admin', params: { tab: 'audit' },       permission: 'MANAGE_PATHWAY_CATALOG' },
        ],
      },
    ],
  },

  // ── Assessment ────────────────────────────────────────────────────────────
  {
    id: 'secondary-assessment',
    label: 'Assessments',
    icon: TrendingUp,
    permission: 'ACCESS_ASSESSMENT_MODULE',
    items: [
      { id: 'sec-mark-entry',  label: 'Mark Entry',     path: 'sec-mark-entry',  permission: 'ACCESS_ASSESSMENT_MODULE' },
      { id: 'sec-cats',        label: 'CATs',           path: 'sec-mark-entry',  params: { defaultTestType: 'CAT' },      permission: 'ACCESS_ASSESSMENT_MODULE' },
      { id: 'sec-mid-term',    label: 'Mid-term Exams', path: 'sec-mark-entry',  params: { defaultTestType: 'MID_TERM' }, permission: 'ACCESS_ASSESSMENT_MODULE' },
      { id: 'sec-end-term',    label: 'End-term Exams', path: 'sec-mark-entry',  params: { defaultTestType: 'END_TERM' }, permission: 'ACCESS_ASSESSMENT_MODULE' },
      { id: 'sec-kcse-mock',   label: 'Mock Exams',     path: 'sec-mark-entry',  params: { defaultTestType: 'MOCK' },     permission: 'ACCESS_ASSESSMENT_MODULE' },
      {
        id: 'group-reports',
        label: 'Reports',
        type: 'group',
        icon: FileText,
        items: [
          { id: 'sec-assessment-learner-reports', label: 'Learner Reports', path: 'assess-learner-reports', permission: 'ACCESS_ASSESSMENT_MODULE' },
          { id: 'sec-assessment-stream-sheet',        label: 'Stream Sheet',          path: 'assess-summative-report', params: { reportType: 'STREAM_REPORT' }, permission: 'ACCESS_ASSESSMENT_MODULE' },
          { id: 'sec-assessment-grade-sheet',         label: 'Grade Sheet',           path: 'assess-summative-report', params: { reportType: 'GRADE_REPORT' },  permission: 'ACCESS_ASSESSMENT_MODULE' },
          { id: 'sec-assessment-performance-analysis', label: 'Performance Analysis', path: 'academic-section-analysis', permission: 'VIEW_ALL_REPORTS' },
          { id: 'sec-assessment-learner-insights',    label: 'Learner Insights',      path: 'academic-learner-risk', permission: 'VIEW_ALL_REPORTS' },
        ],
      },
    ],
  },

  // ── Results ───────────────────────────────────────────────────────────────
  {
    id: 'secondary-results',
    label: 'Reports & Growth',
    icon: BarChart3,
    permission: 'VIEW_ALL_REPORTS',
    items: [
      { id: 'sec-mean-grades',      label: 'Mean Grades',       path: 'sec-mean-grades',      permission: 'VIEW_ALL_REPORTS' },
      { id: 'sec-rankings',         label: 'Class Rankings',    path: 'sec-rankings',          permission: 'VIEW_ALL_REPORTS' },
      { id: 'sec-subject-analysis', label: 'Subject Intelligence', path: 'sec-subject-analysis', permission: 'VIEW_ALL_REPORTS' },
      { id: 'sec-report-cards',     label: 'Report Card Hub',   path: 'sec-report-cards',     permission: 'DOWNLOAD_REPORTS' },
      { id: 'sec-kcse-prediction',  label: 'Performance Forecast', path: 'sec-kcse-prediction',  permission: 'VIEW_ALL_REPORTS' },
    ],
  },

  // ── Presence & Attendance ─────────────────────────────────────────────────
  // Admin-facing viewing surface. Landing page is Presence & Movement Overview.
  {
    id: 'presence-attendance',
    label: 'Attendance',
    icon: Activity,
    permission: null,
    items: [
      {
        id: 'group-attendance-presence',
        label: 'Presence & Movement',
        type: 'group',
        items: [
          { id: 'presence-dashboard', label: 'Overview',         path: 'presence-dashboard', permission: 'VIEW_ALL_PRESENCE'      },
          { id: 'presence-timeline',  label: 'Learner Timeline', path: 'presence-timeline',  permission: 'VIEW_PRESENCE_TIMELINE' },
        ],
      },
      {
        id: 'group-attendance-boarding',
        label: 'Boarding',
        type: 'group',
        items: [
          { id: 'boarding-dashboard', label: 'Boarding Operations', path: 'boarding-dashboard', permission: 'VIEW_BOARDING' },
        ],
      },
      {
        id: 'group-attendance-biometric',
        label: 'Identity & Biometrics',
        type: 'group',
        items: [
          { id: 'biometric-dashboard', label: 'Devices & Biometrics', path: 'biometric-dashboard', permission: 'BIOMETRIC_ATTENDANCE' },
        ],
      },
      {
        id: 'group-attendance-reports',
        label: 'Reports & Analytics',
        type: 'group',
        items: [
          { id: 'attendance-reports',  label: 'Attendance Reports', path: 'attendance-reports',  permission: 'GENERATE_ATTENDANCE_REPORTS' },
          { id: 'analytics-dashboard', label: 'Insights & Alerts',  path: 'analytics-dashboard', permission: null                         },
        ],
      },
      {
        id: 'group-attendance-config',
        label: 'Configuration',
        type: 'group',
        items: [
          { id: 'attendance-configuration', label: 'Attendance Settings', path: 'attendance-configuration', permission: 'VIEW_ALL_ATTENDANCE' },
        ],
      },
    ],
  },

  // ── Digital Learning (Professional LMS) ───────────────────────────────────
  {
    id: 'digital-learning',
    label: 'Digital Diary',
    icon: BookOpen,
    permission: 'ACCESS_LMS',
    items: [
      { id: 'learning-dashboard',    label: 'Dashboard',        path: 'learning-dashboard',    permission: 'ACCESS_LMS' },
      { id: 'digital-diary',          label: 'Digital Diary',     path: 'digital-diary',          permission: 'ACCESS_LMS' },
      { id: 'learning-assignments',  label: 'Assignments',      path: 'learning-assignments',  permission: 'ACCESS_LMS' },
      { id: 'learning-lessons',      label: 'Lessons',          path: 'learning-lessons',      permission: 'ACCESS_LMS' },
      { id: 'learning-revision',     label: 'Revision Library', path: 'learning-revision',     permission: 'ACCESS_LMS' },
      { id: 'learning-analytics',    label: 'Analytics',        path: 'learning-analytics',    permission: 'ANALYTICS_LEARNING' },
      { id: 'learning-settings',     label: 'Settings',         path: 'learning-settings',     permission: 'SCHOOL_SETTINGS' },
      { id: 'learning-marketplace',  label: 'Marketplace',      path: 'learning-marketplace',  permission: 'MARKETPLACE_PURCHASE' },
    ],
  },

  // ── LMS ───────────────────────────────────────────────────────────────────
  {
    id: 'lms',
    label: 'Learning Management',
    icon: BookOpen,
    permission: 'ACCESS_LMS',
    items: [
      { id: 'lms-courses',     label: 'Courses',           path: 'lms-courses',     permission: 'ACCESS_LMS' },
      { id: 'lms-content',     label: 'Content Library',   path: 'lms-content',     permission: 'ACCESS_LMS' },
      { id: 'lms-enrollments', label: 'Enrollments',       path: 'lms-enrollments', permission: 'ACCESS_LMS' },
      { id: 'lms-progress',    label: 'Progress Tracking', path: 'lms-progress',    permission: 'ACCESS_LMS' },
    ],
  },

  // ── Back Office ───────────────────────────────────────────────────────────
  {
    id: 'finance',
    label: 'Finance',
    icon: CreditCard,
    permission: null,
    items: [
      {
        id: 'group-fees',
        label: 'Fee Management',
        type: 'group',
        icon: Receipt,
        permission: null,
        items: [
          { id: 'fees-assigned',            label: 'My Learners’ Fee Info',path: 'fees-assigned',            permission: 'VIEW_ASSIGNED_FEE_INFO' },
          { id: 'fees-approvals',           label: 'Approvals',           path: 'fees-approvals',          permission: 'APPROVE_FEE_ADJUSTMENT' },
          { id: 'fees-invoices',           label: 'Fee Invoices',        path: 'fees-invoices',           permission: 'VIEW_ALL_BALANCES' },
          { id: 'fees-collection-summary', label: 'Collection Summary',  path: 'fees-collection-summary', permission: 'VIEW_ALL_BALANCES' },
          { id: 'fees-balances',           label: 'Balances & Reminders',path: 'fees-balances',           permission: 'VIEW_ALL_BALANCES' },
          { id: 'fees-followup',           label: 'Follow-up Actions',   path: 'fees-followup',           permission: 'VIEW_ALL_BALANCES' },
          { id: 'fees-insights',           label: 'Performance Insights',path: 'fees-insights',           permission: 'FINANCIAL_REPORTS' },
          { id: 'fees-pledges',            label: 'Pledges',             path: 'fees-pledges',            permission: 'FEE_MANAGEMENT' },
          { id: 'fees-statements',         label: 'Student Statements',  path: 'fees-statements',         permission: 'VIEW_ALL_BALANCES' },
          { id: 'fees-types',              label: 'Fee Types',           path: 'fees-types',              permission: 'MANAGE_FEE_STRUCTURE' },
          { id: 'fees-structure',          label: 'Fee Structure',       path: 'fees-structure',          permission: 'MANAGE_FEE_STRUCTURE' },
          { id: 'fees-unmatched',          label: 'Unmatched Payments',  path: 'fees-unmatched',          permission: 'VIEW_UNMATCHED_PAYMENTS' },
          { id: 'fees-refunds',            label: 'Refund Requests',     path: 'fees-refunds',            permission: 'APPROVE_REFUND' },
        ],
      },
      {
        id: 'group-accounting',
        label: 'Accounting',
        type: 'group',
        icon: PieChart,
        permission: 'ACCOUNTING_MANAGEMENT',
        items: [
          { id: 'accounting-dashboard',      label: 'Accounting Dashboard', path: 'accounting-dashboard',      permission: 'ACCOUNTING_MANAGEMENT' },
          { id: 'accounting-accounts',       label: 'Chart of Accounts',    path: 'accounting-accounts',       permission: 'ACCOUNTING_MANAGEMENT' },
          { id: 'accounting-entries',        label: 'Journal Entries',      path: 'accounting-entries',        permission: 'ACCOUNTING_MANAGEMENT' },
          { id: 'accounting-expenses',       label: 'Expenses',             path: 'accounting-expenses',       permission: 'ACCOUNTING_MANAGEMENT' },
          { id: 'accounting-vendors',        label: 'Vendors',              path: 'accounting-vendors',        permission: 'ACCOUNTING_MANAGEMENT' },
          { id: 'accounting-reconciliation', label: 'Reconciliation',       path: 'accounting-reconciliation', permission: 'ACCOUNTING_MANAGEMENT' },
          { id: 'accounting-reports',        label: 'Financial Reports',    path: 'accounting-reports',        permission: 'ACCOUNTING_MANAGEMENT' },
        ],
      },
    ],
  },
  {
    id: 'hr',
    label: 'HR',
    icon: Users2,
    permission: 'HR_MANAGEMENT',
    items: [
      { id: 'hr-portal',         label: 'HR Dashboard',       path: 'hr-portal',         permission: 'HR_MANAGEMENT' },
      { id: 'hr-staff-profiles', label: 'Staff Directory',    path: 'hr-staff-profiles', permission: 'HR_MANAGEMENT' },
      { id: 'hr-payroll',        label: 'Payroll Processing', path: 'hr-payroll',         permission: 'HR_MANAGEMENT' },
      { id: 'hr-leave',          label: 'Leave Management',   path: 'hr-leave',           permission: 'HR_MANAGEMENT' },
    ],
  },
  {
    id: 'transport',
    label: 'Transport',
    icon: Truck,
    permission: 'TRANSPORT_MANAGEMENT',
    items: [
      {
        id: 'transport-finance', label: 'Transport Manager', type: 'group', icon: Truck, items: [
          { id: 'hostel-fees', label: 'Transport Fee Manager', path: 'hostel-fees', permission: 'TRANSPORT_MANAGEMENT' },
          { id: 'transport-reports', label: 'Transport Reports', path: 'transport-reports', permission: 'TRANSPORT_MANAGEMENT' },
        ],
      },
      {
        id: 'transport-driver-ops', label: 'Drivers & Runs', type: 'group', icon: Truck, items: [
          { id: 'transport-drivers', label: 'Driver Management', path: 'transport-drivers', permission: 'TRANSPORT_MANAGEMENT' },
          { id: 'transport-runs', label: 'Driver Run Planner', path: 'transport-runs', permission: 'TRANSPORT_MANAGEMENT' },
          { id: 'driver-app-devices', label: 'Driver App Devices', path: 'driver-app-devices', permission: 'TRANSPORT_MANAGEMENT' },
        ],
      },
      {
        id: 'transport-fleet', label: 'Routes & Fleet', type: 'group', icon: Truck, items: [
          { id: 'transport-vehicles', label: 'Fleet Vehicles', path: 'transport-vehicles', permission: 'TRANSPORT_MANAGEMENT' },
          { id: 'transport-routes', label: 'Bus Routes & Roster', path: 'transport-routes', permission: 'TRANSPORT_MANAGEMENT' },
          { id: 'transport-tracking', label: 'GPS Tracking', path: 'transport-tracking', permission: 'TRANSPORT_MANAGEMENT' },
          { id: 'transport-students', label: 'Transport Students', path: 'transport-students', permission: 'TRANSPORT_MANAGEMENT' },
        ],
      },
    ],
  },

  // Facility Management — campus, classes/streams and hostel allocation.
  // Hostel Allocation moved here from Transport: a residence is a facility.
  {
    id: 'facilities',
    label: 'Facilities',
    icon: Building2,
    permission: 'MANAGE_FACILITIES',
    items: [
      {
        id: 'facilities-campus', label: 'Campus & Hostels', type: 'group', icon: Building2, items: [
          { id: 'facilities-classes', label: 'Classes & Streams', path: 'facilities-classes', permission: 'MANAGE_FACILITIES' },
          { id: 'hostel-allocation', label: 'Hostel Allocation', path: 'hostel-allocation', permission: 'MANAGE_FACILITIES' },
        ],
      },
    ],
  },

  {
    id: 'inventory',
    label: 'Inventory',
    icon: Package,
    permission: 'SCHOOL_SETTINGS',
    items: [
      { id: 'inventory-items',       label: 'Items',           path: 'inventory-items',       permission: 'SCHOOL_SETTINGS' },
      { id: 'inventory-stores',      label: 'Stores',          path: 'inventory-stores',      permission: 'SCHOOL_SETTINGS' },
      { id: 'inventory-movements',   label: 'Stock Movements', path: 'inventory-movements',   permission: 'SCHOOL_SETTINGS' },
      { id: 'inventory-assets',      label: 'Asset Register',  path: 'inventory-assets',      permission: 'SCHOOL_SETTINGS' },
    ],
  },
  {
    id: 'docs-center',
    label: 'Document Center',
    icon: FileText,
    permission: null,
    items: [
      { id: 'docs-all',      label: 'All Records',      path: 'docs-center', params: { category: 'all' },      permission: null },
      { id: 'docs-students', label: 'Student Files',    path: 'docs-center', params: { category: 'students' }, permission: null },
      { id: 'docs-staff',    label: 'Staff Records',    path: 'docs-center', params: { category: 'staff' },    permission: null },
      { id: 'docs-finance',  label: 'Financial Docs',   path: 'docs-center', params: { category: 'finance' },  permission: null },
      { id: 'docs-reports',  label: 'Academic Reports', path: 'docs-center', params: { category: 'reports' },  permission: null },
    ],
  },

  // ── System ────────────────────────────────────────────────────────────────
  {
    id: 'settings',
    label: 'Settings',
    icon: Settings,
    permission: 'SCHOOL_SETTINGS',
    items: [
      { id: 'settings-school-group', label: 'School', type: 'group', items: [
        { id: 'settings-school', label: 'School Settings', path: 'settings-school', permission: 'SCHOOL_SETTINGS' },
        { id: 'settings-modules', label: 'Modules & Package', path: 'settings-modules', permission: 'SCHOOL_SETTINGS' },
      ]},
      { id: 'settings-academics-group', label: 'Academics', type: 'group', items: [
        { id: 'settings-academic', label: 'Academic Settings', path: 'settings-academic', permission: 'ACADEMIC_SETTINGS' },
      ]},
      { id: 'settings-operations-group', label: 'Operations', type: 'group', items: [
        { id: 'settings-communication', label: 'Communication Settings', path: 'settings-communication', permission: 'SCHOOL_SETTINGS' },
      ]},
      { id: 'settings-users-group', label: 'Users', type: 'group', items: [
        { id: 'settings-users-list',     label: 'Users',         path: 'settings-users', params: { tab: 'list' },   permission: 'EDIT_USER' },
        { id: 'settings-users-roles',    label: 'Roles',         path: 'settings-users', params: { tab: 'config' }, permission: 'EDIT_USER' },
        { id: 'settings-users-activity', label: 'Activity Log',  path: 'settings-users', params: { tab: 'logs' },   permission: 'EDIT_USER' },
      ]},
      { id: 'settings-approvals', label: 'Approvals', path: 'settings-approvals', permission: 'SCHOOL_SETTINGS' },
      { id: 'settings-system-group', label: 'System', type: 'group', items: [
        { id: 'settings-system-logs', label: 'System Logs', path: 'settings-system-logs', permission: 'SYSTEM_SETTINGS', icon: Activity },
        { id: 'settings-system-control', label: 'System Control', path: 'settings-system-control', permission: 'SYSTEM_SETTINGS', icon: Wrench },
        { id: 'system-maintenance', label: 'Backup, Restore & Reset', path: 'system-maintenance', permission: 'SYSTEM_SETTINGS', icon: Wrench },
      ]},
    ],
  },
  // {
  //   id: 'help',
  //   label: 'Help & Support',
  //   icon: HelpCircle,
  //   permission: null,
  //   items: [],
  // },
];

// ── Secondary-specific category groupings ─────────────────────────────────────
export const SECONDARY_SCHOOL_SECTIONS     = ['students', 'teachers', 'presence-attendance', 'secondary-assessment', 'secondary-academics', 'pathway-planner'];
export const SECONDARY_PATHWAY_SECTIONS    = ['pathway-planner'];  // kept for reference
export const SECONDARY_RESULTS_SECTIONS    = ['secondary-results'];
export const SECONDARY_BACKOFFICE_SECTIONS = ['finance', 'hr', 'transport', 'facilities', 'inventory'];
export const SECONDARY_SYSTEM_SECTIONS     = ['settings'];
