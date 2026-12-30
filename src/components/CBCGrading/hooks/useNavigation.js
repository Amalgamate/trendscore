import { useMemo } from 'react';
import { usePermissions } from '../../../hooks/usePermissions';
import { useAuth } from '../../../hooks/useAuth';
import { useInstitutionLabels } from '../../../hooks/useInstitutionLabels';
import { useModuleAccess } from '../../../contexts/ModuleAccessContext';
import { hasPageAccess } from '../utils/appAccess';
import {
  secondaryNavSections,
  SECONDARY_SCHOOL_SECTIONS,
  SECONDARY_RESULTS_SECTIONS,
  SECONDARY_BACKOFFICE_SECTIONS,
  SECONDARY_SYSTEM_SECTIONS,
} from '../../../config/secondaryNav';
import {
  tertiaryNavSections,
  TERTIARY_SCHOOL_SECTIONS,
  TERTIARY_RESULTS_SECTIONS,
  TERTIARY_BACKOFFICE_SECTIONS,
  TERTIARY_SYSTEM_SECTIONS,
} from '../../../config/tertiaryNav';
import {
    Home, Mail, Calendar, Users, GraduationCap, UserCheck,
    TrendingUp, Zap, CheckSquare, Settings, BookOpen,
    Users2, Truck, Fingerprint, CreditCard, PieChart, BarChart3, AlertCircle,
    Package, Building2, HelpCircle, Receipt, FileText,
    Shirt, ClipboardList, Video, PlayCircle, Gift, Wrench, Activity, Brain, MoreHorizontal, Award,
    Heart, Star, Sparkles, Rocket, Wallet, UserPlus,
    ShieldQuestion, ArrowUpCircle, RotateCcw, Scale,
    Layers, CalendarRange, Banknote,
} from 'lucide-react';

const focusModules = ['dashboard', 'learners', 'teachers', 'attendance', 'assessment', 'finance', 'communications', 'planner', 'digital-learning', 'learning-hub', 'docs-center', 'settings', 'hr', 'inventory', 'transport', 'facilities', 'pathway-planner', 'reports-center'];
const SCHOOL_SECTION_ORDER = ['learners', 'students', 'teachers', 'lecturers', 'attendance', 'assessment', 'secondary-assessment', 'tertiary-assessment'];

const STUDENT_PORTAL_ITEMS = [
    { id: 'student-diary', label: 'My Diary', path: 'student-diary', icon: BookOpen, permission: null },
    { id: 'student-courses', label: 'My Courses', path: 'student-courses', icon: BookOpen, permission: null },
    { id: 'student-assignments', label: 'My Assignments', path: 'student-assignments', icon: ClipboardList, permission: null },
    { id: 'student-quizzes', label: 'Quizzes & Progress', path: 'student-quizzes', icon: BarChart3, permission: null },
    { id: 'student-pathway-planner', label: 'My Pathway', path: 'student-pathway-planner', icon: Zap, permission: null },
    { id: 'student-career-explorer', label: 'Career Explorer', path: 'student-career-explorer', icon: Rocket, permission: null },
];

const createStudentPortalSection = () => ({
    id: 'student-portal',
    label: 'Student Portal',
    icon: PlayCircle,
    showChildrenWhenCollapsed: true,
    items: STUDENT_PORTAL_ITEMS,
});

const orderSectionsById = (sections = [], preferredOrder = SCHOOL_SECTION_ORDER) => {
    const orderIndex = new Map(preferredOrder.map((id, index) => [id, index]));
    return [...sections].sort((a, b) => {
        const aIndex = orderIndex.has(a.id) ? orderIndex.get(a.id) : Number.MAX_SAFE_INTEGER;
        const bIndex = orderIndex.has(b.id) ? orderIndex.get(b.id) : Number.MAX_SAFE_INTEGER;
        return aIndex - bIndex;
    });
};

const RESTRICTED_SIDEBAR_HOSTS = new Set([
    'kambigarba-cs.trendscore.co.ke',
    'merti-cs.trendscore.co.ke'
]);
const RESTRICTED_SIDEBAR_SECTION_IDS = new Set(['dashboard', 'learners', 'teachers', 'assessment', 'planner', 'communications', 'settings']);
const RESTRICTED_SIDEBAR_SECTION_LABELS = {
    learners: 'Students',
    teachers: 'Tutors',
    assessment: 'Assessments',
    planner: 'Planner',
    communications: 'Communications',
    settings: 'Settings'
};

const isRestrictedSidebarHost = () => (
    typeof window !== 'undefined' &&
    RESTRICTED_SIDEBAR_HOSTS.has(window.location.hostname.toLowerCase())
);

const restrictNavSections = (nav, allowedIds, labelsById = {}) => {
    const withRestrictedLabel = (section) => (
        section ? { ...section, label: labelsById[section.id] || section.label } : section
    );
    const isAllowed = (section) => section && allowedIds.has(section.id);
    const filterSections = (sections = []) => sections.filter(isAllowed).map(withRestrictedLabel);

    return {
        ...nav,
        isSidebarRestricted: true,
        navSections: filterSections(nav.navSections),
        dashboardSection: isAllowed(nav.dashboardSection) ? withRestrictedLabel(nav.dashboardSection) : null,
        communicationSection: isAllowed(nav.communicationSection) ? withRestrictedLabel(nav.communicationSection) : null,
        schoolSections: filterSections(nav.schoolSections),
        lmsSection: isAllowed(nav.lmsSection) ? withRestrictedLabel(nav.lmsSection) : null,
        studentLmsSection: isAllowed(nav.studentLmsSection) ? withRestrictedLabel(nav.studentLmsSection) : null,
        backOfficeSections: filterSections(nav.backOfficeSections),
        docsCenterSection: isAllowed(nav.docsCenterSection) ? withRestrictedLabel(nav.docsCenterSection) : null,
        reportsSection: isAllowed(nav.reportsSection) ? withRestrictedLabel(nav.reportsSection) : null,
        systemAdminSections: filterSections(nav.systemAdminSections)
    };
};

const filterItemsByModule = (items = [], accessUser, isModuleEnabled) => items.reduce((acc, item) => {
    if (item.app && !isModuleEnabled(item.app)) return acc;
    if (item.path && !hasPageAccess(accessUser, item.path)) return acc;

    if (item.type === 'group') {
        const children = filterItemsByModule(item.items || [], accessUser, isModuleEnabled);
        if (children.length) acc.push({ ...item, items: children });
        return acc;
    }

    acc.push(item);
    return acc;
}, []);

const filterSectionsByModule = (sections = [], accessUser, isModuleEnabled) => sections.reduce((acc, section) => {
    if (!section) return acc;
    if (section.app && !isModuleEnabled(section.app)) return acc;
    if (section.path && !hasPageAccess(accessUser, section.path)) return acc;

    const items = filterItemsByModule(section.items || [], accessUser, isModuleEnabled);
    if ((section.items || []).length > 0 && items.length === 0 && !['dashboard', 'settings', 'docs-center'].includes(section.id)) {
        return acc;
    }

    acc.push({ ...section, items });
    return acc;
}, []);

const filterNavByModules = (nav, accessUser, isModuleEnabled) => {
    const filterOne = (section) => filterSectionsByModule(section ? [section] : [], accessUser, isModuleEnabled)[0] || null;
    return {
        ...nav,
        navSections: filterSectionsByModule(nav.navSections || [], accessUser, isModuleEnabled),
        dashboardSection: filterOne(nav.dashboardSection),
        communicationSection: filterOne(nav.communicationSection),
        schoolSections: filterSectionsByModule(nav.schoolSections || [], accessUser, isModuleEnabled),
        lmsSection: filterOne(nav.lmsSection),
        studentLmsSection: filterOne(nav.studentLmsSection),
        backOfficeSections: filterSectionsByModule(nav.backOfficeSections || [], accessUser, isModuleEnabled),
        docsCenterSection: filterOne(nav.docsCenterSection),
        reportsSection: filterOne(nav.reportsSection),
        systemAdminSections: filterSectionsByModule(nav.systemAdminSections || [], accessUser, isModuleEnabled),
    };
};

export const allNavSections = [
    {
        id: 'dashboard',
        label: 'Overview',
        icon: Home,
        items: [],
        permission: null
    },
    {
        id: 'communications',
        label: 'Inbox',
        icon: Mail,
        permission: null,
        items: [
            { id: 'comm-messages', label: 'Inbox', path: 'comm-messages', permission: 'VIEW_INBOX' },
            { id: 'comm-notices', label: 'Notices & Announcements', path: 'comm-notices', permission: null, app: 'announcements' },
            { id: 'comm-history', label: 'Message History', path: 'comm-history', permission: null, app: 'sms-notifications' }
        ]
    },
    {
        id: 'planner',
        label: 'Planner',
        icon: Calendar,
        app: 'planner',
        permission: null,
        items: [
            { id: 'annual-planner', label: 'Year Planner', path: 'annual-planner', params: { tab: 'dashboard' }, permission: null, app: 'planner' },
            { id: 'planner-calendar', label: 'Calendar', path: 'planner-calendar', permission: null, app: 'planner' },
            { id: 'planner-term-setup', label: 'Term Setup', path: 'annual-planner', params: { tab: 'terms' }, permission: null, app: 'planner' },
            { id: 'planner-events', label: 'All Events', path: 'annual-planner', params: { tab: 'events' }, permission: null, app: 'planner' },
            { id: 'planner-duty-roster', label: 'Duty Roster', path: 'planner-duty-roster', permission: null, app: 'planner' },
            { id: 'planner-timetable', label: 'Timetable', path: 'planner-timetable', permission: 'ACCESS_TIMETABLE', app: 'timetable' },
        ]
    },
    {
        id: 'learners',
        label: 'Scholars',
        icon: Users,
        app: 'student-registry',
        permission: null,
        /*
         * ── Scholars module grouping ───────────────────────────────────────────
         * Nine flat rows used to sit directly under "Scholars", so the sidebar
         * read as a pile of unrelated pages: Register Student, Students List,
         * Parents & Guardians, Student Services (with 4 children), Reports, and
         * then four registry desk queues stacked underneath like an appendix.
         *
         * They are now grouped by what the registrar is actually doing:
         * maintaining the register, clearing the desk queues, and serving
         * students.
         *
         * The four queues collapse into ONE sidebar row. They were four
         * separate pages wearing the same outfit — same toolbar, same search,
         * same table, same pagination, ~1,670 lines of it — differing only in
         * endpoint and recovery action. StudentQueuesPage now renders them as
         * four tabs over one shared table shell.
         */
        items: [
            {
                id: 'group-scholars-registry',
                label: 'Registry',
                type: 'group',
                icon: UserCheck,
                items: [
                    { id: 'learners-list',    label: 'Students List',       path: 'learners-list',       permission: 'VIEW_ALL_LEARNERS', icon: Users },
                    { id: 'learners-register', label: 'Register Student',    path: 'learners-admissions', permission: 'CREATE_LEARNER', icon: UserPlus },
                    { id: 'parents-list',     label: 'Parents & Guardians', path: 'parents-list',        permission: 'VIEW_ALL_USERS', icon: Users2 },
                    { id: 'learners-reports', label: 'Reports',             path: 'learners-reports',    permission: 'VIEW_ALL_LEARNERS', icon: BarChart3 },
                ],
            },
            {
                id: 'group-scholars-queues',
                label: 'Queues',
                type: 'group',
                icon: ClipboardList,
                items: [
                    // One screen, four tabs. The tab rail inside StudentQueuesPage
                    // switches the queue; the sidebar row just opens the first.
                    { id: 'learners-queues', label: 'Student Queues', path: 'learners-queues', permission: 'VIEW_ALL_LEARNERS', icon: ClipboardList },
                ],
            },
            {
                id: 'group-scholars-services',
                label: 'Services',
                type: 'group',
                icon: Wrench,
                items: [
                    { id: 'learners-promotion',  label: 'Promotion',          path: 'learners-promotion',  permission: 'PROMOTE_LEARNER', app: 'planner' },
                    { id: 'learners-uniform',    label: 'Uniform Allocation', path: 'learners-uniform',    permission: 'VIEW_ALL_LEARNERS', icon: Shirt, app: 'inventory' },
                    { id: 'learners-id-print',   label: 'ID Card Printing',   path: 'learners-id-print',   permission: 'VIEW_ALL_LEARNERS', icon: CreditCard },
                    { id: 'learners-documents',  label: 'Student Documents',  path: 'docs-center', params: { category: 'students' }, permission: 'VIEW_ALL_LEARNERS', icon: FileText },
                ],
            },
        ]
    },
    {
        id: 'teachers',
        label: 'Tutors',
        icon: GraduationCap,
        permission: 'MANAGE_TEACHERS',
        items: [
            { id: 'teachers-list', label: 'Tutors List', path: 'teachers-list', permission: 'MANAGE_TEACHERS', icon: GraduationCap },
            { id: 'tutors-directory', label: 'Staff Directory', path: 'hr-staff-profiles', params: { from: 'tutors' }, permission: 'MANAGE_TEACHERS', icon: Users2 },
            { id: 'tutors-duty-roster', label: 'Duty Roster', path: 'planner-duty-roster', params: { from: 'tutors' }, permission: 'MANAGE_TEACHERS', icon: ClipboardList },
            { id: 'tutors-timetable', label: 'Timetable', path: 'planner-timetable', params: { from: 'tutors' }, permission: 'ACCESS_TIMETABLE', icon: Calendar },
            { id: 'tutors-schemes', label: 'Schemes of Work', path: 'planner-schemes', params: { from: 'tutors' }, permission: 'MANAGE_TEACHERS', icon: BookOpen },
        ]
    },
    // Parents is no longer a standalone menu — Parents List is nested under Learners
    // {
    //     id: 'parents',
    //     label: 'Guardians',
    //     icon: UserCheck,
    //     permission: 'VIEW_ALL_USERS',
    //     items: [
    //         { id: 'parents-list', label: 'Parents List', path: 'parents-list', permission: 'VIEW_ALL_USERS' }
    //     ]
    // },
    // I will come back to that later.
    /* {
        id: 'assessment',
        label: 'Assessments',
        icon: TrendingUp,
        app: 'gradebook',
        permission: 'ACCESS_ASSESSMENT_MODULE',
        items: [
            // Assessment Overview at the root — spans all assessment types
            { id: 'assess-mobile-dashboard', label: 'Assessment Overview', path: 'assess-mobile-dashboard', permission: 'ACCESS_ASSESSMENT_MODULE', icon: Activity },
            { id: 'assess-summative-assessment', label: 'Record Scores', path: 'assess-summative-assessment', permission: 'ACCESS_ASSESSMENT_MODULE' },
            {
                id: 'group-formative',
                label: 'Formative',
                type: 'group',
                icon: Sparkles,
                items: [
                    { id: 'assess-formative',        label: 'Record Assessment',  path: 'assess-formative',        permission: 'ACCESS_ASSESSMENT_MODULE', icon: Sparkles },
                    { id: 'assess-formative-report', label: 'Formative Progress', path: 'assess-formative-report', permission: 'ACCESS_ASSESSMENT_MODULE', icon: TrendingUp },
                ]
            },
            {
                id: 'group-holistic',
                label: 'Holistic Development',
                type: 'group',
                icon: Star,
                items: [
                    { id: 'assess-holistic-summary',  label: 'Development Summary', path: 'assess-holistic-summary',  permission: 'ACCESS_ASSESSMENT_MODULE', icon: Activity },
                    { id: 'assess-core-competencies', label: 'Core Competencies', path: 'assess-core-competencies', permission: 'ACCESS_ASSESSMENT_MODULE', icon: Star },
                    { id: 'assess-values',            label: 'National Values',   path: 'assess-values',            permission: 'ACCESS_ASSESSMENT_MODULE', icon: Heart },
                    { id: 'assess-cocurricular',      label: 'Co-Curricular',     path: 'assess-cocurricular',      permission: 'ACCESS_ASSESSMENT_MODULE', icon: Award },
                ]
            },
            {
                id: 'group-reports',
                label: 'Reports',
                type: 'group',
                icon: FileText,
                items: [
                    { id: 'assessment-learner-reports', label: 'Learner Reports', path: 'assess-learner-reports', permission: 'ACCESS_ASSESSMENT_MODULE' },
                    { id: 'assessment-stream-sheet',        label: 'Stream Sheet',          path: 'assess-summative-report', params: { reportType: 'STREAM_REPORT' }, permission: 'ACCESS_ASSESSMENT_MODULE' },
                    { id: 'assessment-grade-sheet',         label: 'Grade Sheet',           path: 'assess-summative-report', params: { reportType: 'GRADE_REPORT' },  permission: 'ACCESS_ASSESSMENT_MODULE' },
                    { id: 'assessment-performance-analysis', label: 'Performance Analysis', path: 'academic-section-analysis', permission: 'VIEW_ALL_REPORTS' },
                    { id: 'assessment-learner-insights',    label: 'Learner Insights',      path: 'academic-learner-risk', permission: 'VIEW_ALL_REPORTS' },
                ]
            },
            {
                id: 'group-general',
                label: 'Configuration',
                type: 'group',
                icon: Settings,
                items: [
                    { id: 'assess-learning-areas',    label: 'Learning Areas', path: 'assess-learning-areas',   permission: 'MANAGE_LEARNING_AREAS'    },
                    { id: 'assess-summative-tests',   label: 'Tests',          path: 'assess-summative-tests',  permission: 'ACCESS_ASSESSMENT_MODULE' },
                    { id: 'assess-performance-scale', label: 'Performance Scale', path: 'assess-performance-scale', permission: 'MANAGE_LEARNING_AREAS' }
                ]
            }
        ]
    } */
    {
        id: 'digital-learning',
        label: 'Digital Diary',
        icon: BookOpen,
        app: 'lms-professional',
        permission: 'ACCESS_LMS',
        items: [
            { id: 'learning-dashboard',    label: 'Dashboard',         path: 'learning-dashboard',    permission: 'ACCESS_LMS'             },
            { id: 'digital-diary',          label: 'Digital Diary',      path: 'digital-diary',          permission: 'ACCESS_LMS'             },
            { id: 'learning-assignments',  label: 'Assignments',       path: 'learning-assignments',  permission: 'ACCESS_LMS'             },
            { id: 'learning-lessons',      label: 'Lessons',           path: 'learning-lessons',      permission: 'ACCESS_LMS'             },
            { id: 'learning-interactive',  label: 'Quizzes & Activities', path: 'learning-interactive',  permission: 'ACCESS_LMS'             },
            { id: 'learning-revision',     label: 'Revision Library',  path: 'learning-revision',     permission: 'ACCESS_LMS'             },
            { id: 'learning-settings',     label: 'Settings',          path: 'learning-settings',     permission: 'SCHOOL_SETTINGS'        },
            { id: 'learning-marketplace',  label: 'Marketplace',       path: 'learning-marketplace',  permission: 'MARKETPLACE_PURCHASE', app: 'lms-enterprise' },
        ]
    },
    {
        id: 'academic-intelligence',
        label: 'Reports & Growth',
        icon: BarChart3,
        app: 'exams',
        permission: 'VIEW_ALL_REPORTS',
        items: [
            { id: 'academic-executive-dashboard',  label: 'Analytics Dashboards', path: 'academic-intelligence',          permission: 'VIEW_ALL_REPORTS' },
            {
                id: 'group-academic-analysis',
                label: 'Performance Analysis',
                type: 'group',
                icon: BarChart3,
                items: [
                    { id: 'academic-section-analysis',     label: 'Section Analysis',     path: 'academic-section-analysis',      permission: 'VIEW_ALL_REPORTS' },
                    { id: 'academic-subject-intelligence', label: 'Subject Analysis', path: 'academic-subject-intelligence',  permission: 'VIEW_ALL_REPORTS' },
                    { id: 'academic-gender-analysis',      label: 'Gender Analysis',      path: 'academic-gender-analysis',       permission: 'VIEW_ALL_REPORTS' },
                    { id: 'academic-stream-analysis',      label: 'Stream Analysis',      path: 'academic-stream-analysis',       permission: 'VIEW_ALL_REPORTS' },
                    { id: 'academic-competency-analysis',  label: 'Competency Analysis',  path: 'academic-competency-analysis',   permission: 'VIEW_ALL_REPORTS' },
                ]
            },
            {
                id: 'group-academic-insights',
                label: 'Learner Insights',
                type: 'group',
                icon: Brain,
                items: [
                    { id: 'academic-learner-risk',         label: 'Learner Risk',         path: 'academic-learner-risk',          permission: 'VIEW_ALL_REPORTS' },
                    { id: 'academic-growth-trends',        label: 'Growth Trends',        path: 'academic-growth-trends',         permission: 'VIEW_ALL_REPORTS' },
                    { id: 'academic-ai-insights',          label: 'AI Insights',          path: 'academic-ai-insights',           permission: 'VIEW_ALL_REPORTS' },
                    { id: 'academic-top-bottom-performers', label: 'Top / Bottom Performers', path: 'academic-top-bottom-performers', permission: 'VIEW_ALL_REPORTS' },
                ]
            },
            {
                id: 'group-academic-reports',
                label: 'Reports & Printing',
                type: 'group',
                icon: FileText,
                items: [
                    { id: 'academic-grade-sheet',         label: 'Grade Sheet',       path: 'assess-summative-report',     params: { reportType: 'GRADE_REPORT' },   permission: 'ACCESS_ASSESSMENT_MODULE' },
                    { id: 'academic-stream-sheet',        label: 'Stream Sheet',      path: 'assess-summative-report',     params: { reportType: 'STREAM_REPORT' },  permission: 'ACCESS_ASSESSMENT_MODULE' },
                    { id: 'academic-learner-reports',       label: 'Learner Reports', path: 'assess-learner-reports', permission: 'ACCESS_ASSESSMENT_MODULE' },
                    { id: 'academic-print-center',         label: 'Print Center',         path: 'assess-print-center',            permission: 'ACCESS_ASSESSMENT_MODULE' },
                ]
            },
        ]
    },
    {
        id: 'reports-center',
        label: 'Reports',
        icon: BarChart3,
        permission: null,
        items: [
            { id: 'reports-center-home', label: 'Reports Center', path: 'reports-center', permission: null, icon: BarChart3 },
            {
                id: 'group-reports-academic',
                label: 'Academic Reports',
                type: 'group',
                icon: GraduationCap,
                items: [
                    { id: 'reports-academic-dashboard', label: 'Analytics Dashboards', path: 'academic-intelligence', permission: 'VIEW_ALL_REPORTS' },
                    { id: 'reports-report-cards', label: 'Report Card Hub', path: 'sec-report-cards', permission: 'DOWNLOAD_REPORTS' },
                    { id: 'reports-termly', label: 'Learner Reports', path: 'assess-learner-reports', permission: 'ACCESS_ASSESSMENT_MODULE' },
                    { id: 'reports-summative', label: 'Summative Sheets', path: 'assess-summative-report', permission: 'ACCESS_ASSESSMENT_MODULE' },
                    { id: 'reports-formative', label: 'Formative Reports', path: 'assess-formative-report', permission: 'ACCESS_ASSESSMENT_MODULE' },
                    { id: 'reports-custom', label: 'Custom Reports', path: 'assess-custom-reports', permission: 'ACCESS_ASSESSMENT_MODULE' },
                ],
            },
            {
                id: 'group-reports-operations',
                label: 'Operations Reports',
                type: 'group',
                icon: Activity,
                items: [
                    { id: 'reports-attendance', label: 'Attendance Reports', path: 'attendance-reports', permission: 'GENERATE_ATTENDANCE_REPORTS' },
                    { id: 'reports-transport', label: 'Transport Reports', path: 'transport-reports', permission: 'TRANSPORT_MANAGEMENT' },
                    { id: 'reports-biometric', label: 'Biometric Reports', path: 'biometric-reports', permission: 'BIOMETRIC_MANAGEMENT' },
                    { id: 'reports-learning', label: 'Learning Reports', path: 'lms-reports', permission: 'ACCESS_LMS' },
                ],
            },
            {
                id: 'group-reports-finance',
                label: 'Finance Reports',
                type: 'group',
                icon: CreditCard,
                items: [
                    { id: 'reports-fees', label: 'Fee Reports', path: 'fees-reports', permission: 'FEE_MANAGEMENT' },
                    { id: 'reports-accounting', label: 'Accounting Reports', path: 'accounting-reports', permission: 'ACCOUNTING_MANAGEMENT' },
                    { id: 'reports-statements', label: 'Student Statements', path: 'fees-statements', permission: 'FEE_MANAGEMENT' },
                    { id: 'reports-fee-overview', label: 'Collection Summary', path: 'fees-collection-summary', permission: 'FEE_MANAGEMENT' },
                ],
            },
        ]
    },
    {
        id: 'learning-hub',
        label: 'Resource Center',
        icon: BookOpen,
        app: 'lms',
        permission: 'ACCESS_LEARNING_HUB',
        items: [
            { id: 'learning-hub-materials',    label: 'Class Materials',  path: 'learning-hub-materials',    permission: null },
            { id: 'learning-hub-assignments',  label: 'Assignments',      path: 'learning-assignments',  permission: null },
            { id: 'learning-hub-lesson-plans', label: 'Lesson Plans',     path: 'learning-hub-lesson-plans', permission: 'ACCESS_LEARNING_HUB' },
            { id: 'coding-playground',         label: 'Coding Playground',path: 'coding-playground',         permission: null },
            { id: 'learning-hub-library',      label: 'Resource Library', path: 'learning-hub-library',      permission: null, app: 'library' }
        ]
    },
    {
        id: 'lms',
        label: 'Learning Management',
        icon: BookOpen,
        app: 'lms',
        permission: 'ACCESS_LMS',
        items: [
            { id: 'lms-courses',      label: 'Courses',           path: 'lms-courses',      permission: 'ACCESS_LMS' },
            { id: 'lms-content',      label: 'Content Library',   path: 'lms-content',      permission: 'ACCESS_LMS' },
            { id: 'lms-enrollments',  label: 'Enrollments',       path: 'lms-enrollments',  permission: 'ACCESS_LMS' },
            { id: 'lms-progress',     label: 'Progress Tracking', path: 'lms-progress',     permission: 'ACCESS_LMS' },
            { id: 'lms-reports',      label: 'Learning Reports',  path: 'lms-reports',      permission: 'ACCESS_LMS' }
        ]
    },

    // ── Unified Attendance Module ───────────────────────────────────────────
    // Admin-facing viewing surface. The landing page is Presence & Movement
    // Overview (presence-dashboard). Daily/class register marking is a teacher
    // workflow and is not exposed in this module's navigation.
    {
        id: 'attendance',
        label: 'Attendance',
        icon: CheckSquare,
        app: 'attendance',
        permission: null,
        items: [
            {
                id: 'group-attendance-presence',
                label: 'Presence & Movement',
                type: 'group',
                icon: Activity,
                items: [
                    { id: 'presence-dashboard', label: 'Overview',         path: 'presence-dashboard', permission: 'VIEW_ALL_PRESENCE'      },
                    { id: 'presence-timeline',  label: 'Learner Timeline', path: 'presence-timeline',  permission: 'VIEW_PRESENCE_TIMELINE' },
                ]
            },
            {
                id: 'group-attendance-boarding',
                label: 'Boarding',
                type: 'group',
                icon: Building2,
                items: [
                    { id: 'boarding-dashboard', label: 'Boarding Operations', path: 'boarding-dashboard', permission: 'VIEW_BOARDING' },
                ]
            },
            {
                id: 'group-attendance-biometric',
                label: 'Identity & Biometrics',
                type: 'group',
                icon: Fingerprint,
                app: 'biometric',
                items: [
                    { id: 'biometric-dashboard',  label: 'Biometric Authority',  path: 'biometric-dashboard',                permission: 'BIOMETRIC_ATTENDANCE'      },
                    { id: 'biometric-enrollment', label: 'Face Enrollment',       path: 'biometric-dashboard?tab=enrollment', permission: 'ENROLL_FINGERPRINTS'       },
                    { id: 'biometric-devices',    label: 'Terminal Management',   path: 'biometric-dashboard?tab=devices',    permission: 'MANAGE_BIOMETRIC_DEVICES'  },
                    { id: 'biometric-logs',       label: 'Attendance Data Feed',  path: 'biometric-dashboard?tab=logs',       permission: 'VIEW_BIOMETRIC_LOGS'       },
                    { id: 'biometric-api',        label: 'API & Bridge Info',     path: 'biometric-dashboard?tab=config',     permission: 'CONFIGURE_BIOMETRIC_API'   },
                ]
            },
            {
                id: 'group-attendance-reports',
                label: 'Reports & Analytics',
                type: 'group',
                icon: BarChart3,
                items: [
                    { id: 'attendance-reports',  label: 'Attendance Reports',   path: 'attendance-reports',  permission: 'GENERATE_ATTENDANCE_REPORTS' },
                    { id: 'analytics-dashboard', label: 'Signals & Exceptions', path: 'analytics-dashboard', permission: 'VIEW_ALL_ATTENDANCE'         },
                ]
            },
            {
                id: 'group-attendance-config',
                label: 'Configuration',
                type: 'group',
                icon: Settings,
                items: [
                    { id: 'attendance-configuration', label: 'Attendance Configuration', path: 'attendance-configuration', permission: 'VIEW_ALL_ATTENDANCE' },
                ]
            },
        ]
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
            { id: 'knowledge-base', label: 'Help & Guides',   path: 'knowledge-base',                                permission: null },
        ]
    },
    {
        id: 'hr',
        label: 'HR',
        icon: Users2,
        app: 'staff-hr',
        permission: 'HR_MANAGEMENT',
        items: [
            { id: 'hr-portal',         label: 'HR Dashboard',      path: 'hr-portal',         permission: 'HR_MANAGEMENT' },
            { id: 'hr-staff-profiles', label: 'Staff Directory',   path: 'hr-staff-profiles', permission: 'HR_MANAGEMENT' },
            { id: 'hr-payroll',        label: 'Payroll Processing', path: 'hr-payroll',       permission: 'HR_MANAGEMENT', app: 'payroll' },
            { id: 'hr-leave',          label: 'Leave Management',  path: 'hr-leave',          permission: 'HR_MANAGEMENT' },
            { id: 'hr-documents',      label: 'Staff Documents',   path: 'hr-documents',      permission: 'HR_MANAGEMENT' },
            { id: 'hr-performance',    label: 'Performance',       path: 'hr-performance',    permission: 'HR_MANAGEMENT' }
        ]
    },
    {
        id: 'library',
        label: 'Library Management',
        icon: BookOpen,
        app: 'library',
        permission: null,
        items: [
            { id: 'library-catalog',     label: 'Book Catalog',           path: 'library-catalog',     permission: 'LIBRARY_MANAGEMENT' },
            { id: 'library-circulation', label: 'Borrow/Return Tracking', path: 'library-circulation', permission: 'LIBRARY_MANAGEMENT' },
            { id: 'library-fees',        label: 'Late Fee Automation',    path: 'library-fees',        permission: 'LIBRARY_MANAGEMENT' },
            { id: 'library-inventory',   label: 'Inventory Reports',      path: 'library-inventory',   permission: 'LIBRARY_MANAGEMENT' },
            { id: 'library-members',     label: 'Member Management',      path: 'library-members',     permission: 'LIBRARY_MANAGEMENT' }
        ]
    },
    {
        id: 'transport',
        label: 'Transport',
        icon: Truck,
        // Transport is always exposed in the sidebar for staff with the
        // TRANSPORT_MANAGEMENT permission. It is intentionally NOT gated by
        // the `transport` school_app_config row: the module toggle was flipped
        // off on Zawadi and that silently removed the entire module from the
        // sidebar even though its pages/routes still exist.
        permission: null,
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
        ]
    },
    {
        id: 'finance',
        label: 'Finance',
        icon: CreditCard,
        app: 'fee-management',
        permission: null,
        items: [
            {
                id: 'group-fees',
                label: 'Fee Management',
                type: 'group',
                icon: Receipt,
                permission: null,
                /*
                 * ── Fee module grouping ────────────────────────────────────────
                 * Twenty-six flat rows used to sit under "Fee Management", with
                 * no way to reach a sibling screen once inside one of them.
                 * They are now grouped by what a bursar is actually doing:
                 * collecting, reviewing, balancing, analysing, configuring.
                 *
                 * Screens that have in-page navigation of their own (the six
                 * balance buckets, the three tracking modes, the nine
                 * FeeCollectionPage tabs) appear ONCE here — the tabs inside
                 * the page do the switching, so a second sidebar row for each
                 * would be a second route to the same table.
                 */
                items: [
                    {
                        id: 'group-fees-collect',
                        label: 'Collect',
                        type: 'group',
                        icon: Banknote,
                        items: [
                            { id: 'fees-collection',          label: 'Fee Collection',      path: 'fees-collection',          permission: 'VIEW_ALL_BALANCES', icon: Receipt },
                            { id: 'fees-approvals',           label: 'Approvals',           path: 'fees-approvals',           permission: 'APPROVE_FEE_ADJUSTMENT', icon: ShieldQuestion },
                            { id: 'fees-unmatched',           label: 'Unmatched Payments',  path: 'fees-unmatched',           permission: 'VIEW_UNMATCHED_PAYMENTS', icon: AlertCircle },
                            { id: 'fees-refunds',             label: 'Refund Requests',     path: 'fees-refunds',             permission: 'VIEW_REFUND_REQUESTS', icon: RotateCcw },
                            { id: 'fees-assigned',            label: 'My Learners’ Fee Info',path: 'fees-assigned',            permission: 'VIEW_ASSIGNED_FEE_INFO', icon: Wallet },
                        ],
                    },
                    {
                        id: 'group-fees-review',
                        label: 'Review',
                        type: 'group',
                        icon: ShieldQuestion,
                        items: [
                            // Summary first: "what did waivers cost us" is the
                            // question asked more often than "approve this one",
                            // and the queue is one click from the summary header.
                            { id: 'fees-waivers',             label: 'Waivers',             path: 'fees-waivers',             permission: 'FEE_MANAGEMENT', icon: Scale },
                            { id: 'fees-waivers-pending',     label: 'Pending Waivers',     path: 'fees-waivers-pending',     permission: 'FEE_MANAGEMENT', icon: ShieldQuestion },
                            { id: 'fees-overpaid-pending',    label: 'Pending Overpaid',    path: 'fees-overpaid-pending',    permission: 'VIEW_ALL_BALANCES', icon: ArrowUpCircle },
                            { id: 'fees-reversals-pending',   label: 'Pending Reversals',   path: 'fees-reversals-pending',   permission: 'FEE_MANAGEMENT', icon: RotateCcw },
                            { id: 'fees-followup',            label: 'Follow-up Actions',   path: 'fees-followup',            permission: 'VIEW_ALL_BALANCES', icon: ClipboardList},
                        ],
                    },
                    {
                        id: 'group-fees-balances',
                        label: 'Balances',
                        type: 'group',
                        icon: Layers,
                        items: [
                            // One screen, six populations — the rail inside
                            // FeeBalancesPage switches between them.
                            { id: 'fees-balances',            label: 'Fee Balances',        path: 'fees-balances',            permission: 'VIEW_ALL_BALANCES', icon: AlertCircle, params: { bucket: 'owing' } },
                            // One ledger, three views — the rail inside
                            // TrackPaymentsPage switches between them.
                            { id: 'fees-track-term',          label: 'Track Payments By Term',   path: 'fees-track-term',   permission: 'VIEW_ALL_BALANCES', icon: CalendarRange },
                        ],
                    },
                    {
                        id: 'group-fees-analyse',
                        label: 'Analyse',
                        type: 'group',
                        icon: BarChart3,
                        items: [
                            { id: 'fees-collection-summary',  label: 'Collection Summary',  path: 'fees-collection-summary',  permission: 'VIEW_ALL_BALANCES', icon: BarChart3  },
                            { id: 'fees-insights',            label: 'Performance Insights',path: 'fees-insights',            permission: 'FINANCIAL_REPORTS', icon: TrendingUp },
                            { id: 'fees-invoices',            label: 'Fee Invoices',        path: 'fees-invoices',            permission: 'VIEW_ALL_BALANCES', icon: FileText   },
                        ],
                    },
                    {
                        id: 'group-fees-configure',
                        label: 'Configure',
                        type: 'group',
                        icon: Settings,
                        items: [
                            { id: 'fees-structure',           label: 'Fee Structure',       path: 'fees-structure',           permission: 'MANAGE_FEE_STRUCTURE', icon: Building2 },
                            { id: 'fees-types',               label: 'Fee Types',           path: 'fees-types',               permission: 'MANAGE_FEE_STRUCTURE', icon: Receipt     },
                            { id: 'fees-pledges',             label: 'Pledges',             path: 'fees-pledges',             permission: 'FEE_MANAGEMENT', icon: Gift        },
                        ],
                    },
                ],
            },
            {
                id: 'group-accounting',
                label: 'Accounting',
                type: 'group',
                icon: PieChart,
                app: 'accounting',
                permission: 'ACCOUNTING_MANAGEMENT',
                items: [
                    { id: 'accounting-dashboard',      label: 'Accounting Dashboard', path: 'accounting-dashboard',      permission: 'ACCOUNTING_MANAGEMENT' },
                    { id: 'accounting-accounts',       label: 'Chart of Accounts',    path: 'accounting-accounts',       permission: 'ACCOUNTING_MANAGEMENT' },
                    { id: 'accounting-entries',        label: 'Journal Entries',      path: 'accounting-entries',        permission: 'ACCOUNTING_MANAGEMENT' },
                    { id: 'accounting-expenses',       label: 'Expenses',             path: 'accounting-expenses',       permission: 'ACCOUNTING_MANAGEMENT' },
                    { id: 'accounting-vendors',        label: 'Vendors',              path: 'accounting-vendors',        permission: 'ACCOUNTING_MANAGEMENT' },
                    { id: 'accounting-reconciliation', label: 'Reconciliation',       path: 'accounting-reconciliation', permission: 'ACCOUNTING_MANAGEMENT' },
                    { id: 'accounting-reports',        label: 'Financial Reports',    path: 'accounting-reports',        permission: 'ACCOUNTING_MANAGEMENT' }
                ]
            },
            {
                id: 'group-accounting-config',
                label: 'Configuration',
                type: 'group',
                icon: Settings,
                permission: 'ACCOUNTING_MANAGEMENT',
                items: [
                    { id: 'accounting-config', label: 'Accounts & Categories', path: 'accounting-config', permission: 'ACCOUNTING_MANAGEMENT' }
                ]
            }
        ]
    },
    {
        id: 'inventory',
        label: 'Inventory',
        icon: Package,
        app: 'inventory',
        permission: 'SCHOOL_SETTINGS',
        items: [
            { id: 'inventory-items',            label: 'Items',             path: 'inventory-items',            permission: 'SCHOOL_SETTINGS' },
            { id: 'inventory-categories',       label: 'Categories',        path: 'inventory-categories',       permission: 'SCHOOL_SETTINGS' },
            { id: 'inventory-stores',           label: 'Stores',            path: 'inventory-stores',           permission: 'SCHOOL_SETTINGS' },
            { id: 'inventory-movements',        label: 'Stock Movements',   path: 'inventory-movements',        permission: 'SCHOOL_SETTINGS' },
            { id: 'inventory-requisitions',     label: 'Requisitions',      path: 'inventory-requisitions',     permission: 'SCHOOL_SETTINGS' },
            { id: 'inventory-transfers',        label: 'Transfers',         path: 'inventory-transfers',        permission: 'SCHOOL_SETTINGS' },
            { id: 'inventory-adjustments',      label: 'Adjustments',       path: 'inventory-adjustments',      permission: 'SCHOOL_SETTINGS' },
            { id: 'inventory-assets',           label: 'Asset Register',    path: 'inventory-assets',           permission: 'SCHOOL_SETTINGS' },
            { id: 'inventory-class-assignments',label: 'Class Assignments', path: 'inventory-class-assignments',permission: 'SCHOOL_SETTINGS' }
        ]
    },
    // ── Pathway Planner — available to all institution types ─────────────────
    {
        id: 'pathway-planner',
        label: 'Junior Transition Centre',
        icon: Award,
        permission: null,
        // Hidden from the sidebar only — the section, its routes, page access
        // and search entries stay intact. Remove this flag to show it again.
        hideFromSidebar: true,
        items: [
            { id: 'pathways-admin-overview', label: 'Overview',             path: 'pathways-admin',         params: { tab: 'dashboard' }, permission: 'MANAGE_PATHWAY_CATALOG' },
            { id: 'sec-pathway-counsellor',  label: 'Workbench',            path: 'sec-pathway-counsellor', permission: 'VIEW_ALL_LEARNERS' },
            {
                id: 'pathway-catalogues',
                label: 'Catalogues',
                type: 'group',
                items: [
                    { id: 'sec-pathways',         label: 'Pathway Catalogue', path: 'sec-pathways',         permission: 'VIEW_ACADEMIC_SETTINGS' },
                    { id: 'sec-school-catalogue', label: 'School Catalogue',  path: 'sec-school-catalogue', permission: 'VIEW_ACADEMIC_SETTINGS' },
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

    {
        id: 'facilities',
        label: 'Facilities',
        icon: Building2,
        app: 'facilities',
        permission: 'MANAGE_FACILITIES',
        items: [
            {
                id: 'facilities-campus', label: 'Campus & Hostels', type: 'group', icon: Building2, items: [
                    { id: 'facilities-classes',  label: 'Classes & Streams', path: 'facilities-classes', permission: 'MANAGE_FACILITIES' },
                    // Hostel allocation is a campus/residence concern, not a
                    // transport one — it moved here from the Transport module.
                    { id: 'hostel-allocation',   label: 'Hostel Allocation', path: 'hostel-allocation', permission: 'MANAGE_FACILITIES' },
                ],
            },
        ]
    },

    // ── Boarding Module (Phase 2.0) — surfaced inside the Attendance section ──
    // The boarding-dashboard path is accessible via Attendance → Boarding.
    // The standalone 'boarding' section is intentionally removed to avoid
    // showing the same page twice in the sidebar.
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
                { id: 'settings-payment', label: 'Payment Settings', path: 'settings-payment', permission: 'SCHOOL_SETTINGS' },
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
        ]
    }
];

const PARENT_PORTAL_KEEP_EMPTY_SECTION_IDS = new Set(['dashboard', 'communications', 'docs-center', 'help']);

const accountantFinanceNavigation = [
    { id: 'finance-dashboard', label: 'Dashboard', path: 'finance-dashboard', permission: null, icon: Home },
    { id: 'fees-invoices', label: 'Fee Invoices', path: 'fees-invoices', permission: 'FEE_MANAGEMENT', icon: Receipt },
    { id: 'fees-collection-summary', label: 'Collection Summary', path: 'fees-collection-summary', permission: 'FEE_MANAGEMENT', icon: BarChart3 },
    { id: 'accounting-expenses', label: 'Expenses', path: 'accounting-expenses', permission: 'ACCOUNTING_MANAGEMENT', icon: ClipboardList },
    { id: 'accounting-reconciliation', label: 'Banking', path: 'accounting-reconciliation', permission: 'ACCOUNTING_MANAGEMENT', icon: Building2 },
    { id: 'accounting-accounts', label: 'Chart of Accounts', path: 'accounting-accounts', permission: 'ACCOUNTING_MANAGEMENT', icon: BookOpen },
    { id: 'accounting-budgets', label: 'Budgets', path: 'accounting-dashboard', permission: 'ACCOUNTING_MANAGEMENT', icon: Activity },
    { id: 'accounting-reports', label: 'Reports', path: 'accounting-reports', permission: 'FINANCIAL_REPORTS', icon: TrendingUp },
    { id: 'audit-trail', label: 'Audit Trail', path: 'settings-system-logs', permission: null, icon: Wrench },
];

const accountantConfigurationNavigation = [
    { id: 'settings-users', label: 'Users & Roles', path: 'settings-users', permission: null, icon: Users2 },
    { id: 'settings-system-logs', label: 'System Logs', path: 'settings-system-logs', permission: null, icon: Activity },
];

const accountantCommunicationNavigation = [
    { id: 'comm-messages', label: 'Inbox', path: 'comm-messages', permission: 'VIEW_INBOX', icon: Mail },
    { id: 'comm-notices', label: 'Notices & Announcements', path: 'comm-notices', permission: null, icon: Mail },
    { id: 'comm-history', label: 'Message History', path: 'comm-history', permission: null, icon: ClipboardList },
];

/** Remove Schemes of Work and full Timetable from nav; drop sections with no visible items. */
function transformNavForParentRole(sections) {
  const stripItems = (items, sectionId = null) => {
    if (!items?.length) return [];
    if (sectionId === 'planner') {
      return [
        { id: 'events-calendar', label: 'Upcoming Events', path: 'events-calendar', permission: null }
      ];
    }
    if (sectionId === 'communications') {
      return items
        .filter((item) => item.id === 'comm-messages')
        .map((item) => ({ ...item, label: 'Inbox' }));
    }
    return items.reduce((acc, item) => {
      if (item.type === 'group') {
        const children = stripItems(item.items, sectionId);
        if (children.length) acc.push({ ...item, items: children });
      } else if (item.path !== 'planner-schemes' && item.path !== 'planner-timetable') {
        acc.push(item);
      }
      return acc;
    }, []);
  };

  return sections
    .map((s) => ({
      ...s,
      label: s.id === 'communications' ? 'Inbox' : s.id === 'planner' ? 'Events' : s.label,
      items: stripItems(s.items || [], s.id),
    }))
    .filter(
      (s) =>
        PARENT_PORTAL_KEEP_EMPTY_SECTION_IDS.has(s.id) ||
        (s.items && s.items.length > 0)
    );
}

function parentSchoolSectionsFromNav(nav) {
  return nav.filter(
    (s) =>
      (s.items?.length > 0 && !['dashboard', 'communications', 'help', 'docs-center'].includes(s.id))
  );
}

export const useNavigation = () => {
    const { can, role, isRole } = usePermissions();
    const { user, institutionType } = useAuth();
    const { activeSlugs, isModuleEnabled } = useModuleAccess();
    const labels = useInstitutionLabels();
    const restrictSidebarForSchool = isRestrictedSidebarHost();
    const accessUser = useMemo(() => ({ ...(user || {}), enabledApps: activeSlugs }), [activeSlugs, user]);
    const accountantNav = useMemo(() => {
        const financeItems = accountantFinanceNavigation.filter(item => !item.permission || can(item.permission));
        const communicationItems = accountantCommunicationNavigation.filter(item => !item.permission || can(item.permission));
        const configItems = accountantConfigurationNavigation;
        return {
            navSections: [],
            dashboardSection: {
                id: 'finance-dashboard',
                label: 'Dashboard',
                icon: Home,
                items: [],
                permission: null
            },
            communicationSection: {
                id: 'communications',
                label: 'Communication',
                icon: Mail,
                items: communicationItems
            },
            schoolSections: [],
            lmsSection: null,
            studentLmsSection: null,
            backOfficeSections: [
                {
                    id: 'finance',
                    label: 'Finance',
                    icon: CreditCard,
                    items: financeItems.filter(item => item.id !== 'finance-dashboard')
                }
            ],
            docsCenterSection: {
                id: 'docs-center',
                label: 'Document Center',
                icon: FileText,
                items: []
            },
            systemAdminSections: [
                {
                    id: 'administration',
                    label: 'Administration',
                    icon: Users2,
                    items: configItems
                },
                // {
                //     id: 'help',
                //     label: 'Help & Support',
                //     icon: HelpCircle,
                //     items: []
                // }
            ],
        };
    }, [can]);

    // ── Institution type branching ───────────────────────────────────────────
    // Each type gets its own filtered nav — CBC users NEVER see secondary/tertiary
    // items and vice versa. The filtering logic is identical; only the source
    // nav array and category groupings differ.

    const buildNav = (sourceSections) => {
        const isItemVisible = (item) => {
            if (item.id === 'digital-diary' && !['TEACHER', 'ADMIN', 'SUPER_ADMIN', 'HEAD_TEACHER', 'DEPUTY_HEAD_TEACHER', 'HEAD_OF_CURRICULUM'].some(isRole)) return false;
            // Keep the teacher's learning actions together in one Diary workspace.
            if (isRole('TEACHER') && [
                'learning-dashboard', 'learning-assignments', 'learning-lessons',
                'learning-interactive', 'learning-revision', 'learning-analytics',
                'learning-settings', 'learning-marketplace', 'learning-hub-assignments',
            ].includes(item.id)) return false;
            if (item.id === 'planner-term-setup' && !['ADMIN', 'SUPER_ADMIN'].some((allowedRole) => isRole(allowedRole))) return false;
            // Teachers may access their own class admissions only (special override).
            if (item.path === 'learners-admissions' && isRole('TEACHER')) return true;

            // Teachers must NOT see admin-only learner management tabs.
            // These items are only relevant to staff who run the registry.
            if (isRole('TEACHER') && [
                'learners-promotion',
                'learners-uniform',
                'learners-id-print',
                'parents-list',
                // The registry desk queues — placing learners,
                // clearing refused applications and restoring archived records.
                // All four now live behind one "learners-queues" row.
                'learners-queues',
            ].includes(item.id)) return false;

            if (item.app && !isModuleEnabled(item.app)) return false;
            if (item.path && !hasPageAccess(accessUser, item.path)) return false;
            if (item.permission && !can(item.permission)) return false;
            // Optional explicit role allow-list. Used where a permission alone
            // is too broad — e.g. the class register is a TEACHER tool, but
            // MARK_ATTENDANCE also covers ADMIN and SUPER_ADMIN, who read the
            // outcome rather than mark the roll.
            if (item.roles && !item.roles.some((allowedRole) => isRole(allowedRole))) return false;

            return true;
        };

        // Recursive on purpose: the fee module nests workflow groups inside
        // "Fee Management", so a group can hold groups. Filtering only one
        // level deep would leave a sub-group visible whose own children were
        // all filtered out — an empty, un-clickable row in the sidebar.
        const processItems = (items) => items.reduce((acc, item) => {
            if (item.type === 'group') {
                const visible = processItems(item.items || []);
                if (visible.length > 0) acc.push({ ...item, items: visible });
            } else if (isItemVisible(item)) {
                acc.push(item);
            }
            return acc;
        }, []);

        return sourceSections.filter(section => {
            if (section.permission && !can(section.permission)) return false;

            if (section.items.length > 0) {
                return processItems(section.items).length > 0;
            }
            return true;
        }).map(section => ({ ...section, items: processItems(section.items) }));
    };

    // ── Secondary ────────────────────────────────────────────────────────────
    const secondaryNav = useMemo(() => {
        if (institutionType !== 'SECONDARY') return null;
        let nav = buildNav(secondaryNavSections);
        if (role === 'PARENT') nav = transformNavForParentRole(nav);
        const find = (id) => nav.find(s => s.id === id);
        if (role === 'STUDENT') {
            const dashboard = find('dashboard');
            return {
                navSections: dashboard ? [dashboard] : [],
                dashboardSection: dashboard,
                communicationSection: null,
                schoolSections: [],
                lmsSection: null,
                studentLmsSection: createStudentPortalSection(),
                backOfficeSections: [],
                docsCenterSection: null,
                systemAdminSections: [],
            };
        }
        return {
            navSections: nav,
            dashboardSection:    find('dashboard'),
            communicationSection: find('communications'),
            schoolSections: role === 'PARENT'
                ? parentSchoolSectionsFromNav(nav)
                : orderSectionsById(nav.filter(s => SECONDARY_SCHOOL_SECTIONS.includes(s.id)), SECONDARY_SCHOOL_SECTIONS),
            lmsSection:          find('digital-learning'),
            studentLmsSection:   null,
            backOfficeSections:  nav.filter(s => SECONDARY_BACKOFFICE_SECTIONS.includes(s.id)),
            docsCenterSection:   find('docs-center'),
            systemAdminSections: nav.filter(s => SECONDARY_SYSTEM_SECTIONS.includes(s.id)),
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [institutionType, can, role, accessUser, isModuleEnabled]);

    // ── Tertiary ─────────────────────────────────────────────────────────────
    const tertiaryNav = useMemo(() => {
        if (institutionType !== 'TERTIARY') return null;
        let nav = buildNav(tertiaryNavSections);
        if (role === 'PARENT') nav = transformNavForParentRole(nav);
        const find = (id) => nav.find(s => s.id === id);
        if (role === 'STUDENT') {
            const dashboard = find('dashboard');
            return {
                navSections: dashboard ? [dashboard] : [],
                dashboardSection: dashboard,
                communicationSection: null,
                schoolSections: [],
                lmsSection: null,
                studentLmsSection: createStudentPortalSection(),
                backOfficeSections: [],
                docsCenterSection: null,
                systemAdminSections: [],
            };
        }
        return {
            navSections: nav,
            dashboardSection:    find('dashboard'),
            communicationSection: find('communications'),
            schoolSections: role === 'PARENT'
                ? parentSchoolSectionsFromNav(nav)
                : orderSectionsById(nav.filter(s => TERTIARY_SCHOOL_SECTIONS.includes(s.id)), TERTIARY_SCHOOL_SECTIONS),
            lmsSection:          find('digital-learning'),
            studentLmsSection:   null,
            backOfficeSections:  nav.filter(s => TERTIARY_BACKOFFICE_SECTIONS.includes(s.id)),
            docsCenterSection:   find('docs-center'),
            systemAdminSections: nav.filter(s => TERTIARY_SYSTEM_SECTIONS.includes(s.id)),
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [institutionType, can, role, accessUser, isModuleEnabled]);

    // ── CBC (default) ─────────────────────────────────────────────────────────

    const navSections = useMemo(() => {
        const isItemVisible = (item) => {
            if (item.id === 'digital-diary' && !['TEACHER', 'ADMIN', 'SUPER_ADMIN', 'HEAD_TEACHER', 'DEPUTY_HEAD_TEACHER', 'HEAD_OF_CURRICULUM'].some(isRole)) return false;
            if (isRole('TEACHER') && [
                'learning-dashboard', 'learning-assignments', 'learning-lessons',
                'learning-interactive', 'learning-revision', 'learning-analytics',
                'learning-settings', 'learning-marketplace', 'learning-hub-assignments',
            ].includes(item.id)) return false;
            if (item.id === 'planner-term-setup' && !['ADMIN', 'SUPER_ADMIN'].some((allowedRole) => isRole(allowedRole))) return false;
            // A junior school guides transition decisions; it does not deliver
            // Grade 10–12 subjects. School Offerings is therefore a senior-only
            // setting and must not appear in the Junior Transition Centre.
            if (institutionType !== 'SECONDARY' && item.id === 'sec-school-offerings') return false;

            if (item.path === 'learners-admissions' && isRole('TEACHER')) return true;

            // Teachers must NOT see admin-only learner management tabs.
            // Matched on path, not id — the secondary nav uses "students-*"
            // ids while the CBC and tertiary navs use "learners-*".
            if (isRole('TEACHER') && [
                'learners-promotion',
                'learners-uniform',
                'learners-id-print',
                'parents-list',
                // The registry desk queues — placing learners,
                // clearing refused applications and restoring archived records.
                // All four now live behind one "learners-queues" row.
                'learners-queues',
            ].includes(item.path)) return false;

            if (item.app && !isModuleEnabled(item.app)) return false;
            if (item.path && !hasPageAccess(accessUser, item.path)) return false;
            if (item.permission && !can(item.permission)) return false;
            // Optional explicit role allow-list — see the note in buildNav above.
            if (item.roles && !item.roles.some((allowedRole) => isRole(allowedRole))) return false;
            return true;
        };

        const processItems = (items) => {
            // Recursive for the same reason as the school nav builder: a group
            // can contain groups, and permission filtering must reach every
            // leaf or the sidebar shows rows that lead nowhere.
            return items.reduce((acc, item) => {
                if (item.id === 'group-holistic') return acc;
                if (item.type === 'group') {
                    const visibleChildren = processItems(item.items || []);
                    if (visibleChildren.length > 0) {
                        acc.push({ ...item, items: visibleChildren });
                    }
                } else {
                    if (isItemVisible(item)) {
                        acc.push(item);
                    }
                }
                return acc;
            }, []);
        };

        if (role === 'STUDENT') {
            return allNavSections
                .filter(section => section.id === 'dashboard')
                .map(section => ({ ...section, items: [] }));
        }

        let built = allNavSections.filter(section => {
            if (!focusModules.includes(section.id)) return false;
            if (role === 'STUDENT' && section.id === 'lms') return false;
            if (section.permission && !can(section.permission)) return false;
            if (section.items.length > 0) {
                const visibleItems = processItems(section.items);
                return visibleItems.length > 0;
            }
            return true;
        }).map(section => {
            // Apply dynamic labels
            let label = section.label;
            if (section.id === 'learners') label = labels.students;
            if (section.id === 'teachers') label = labels.teachers;
            if (section.id === 'assessment') label = 'Assessments';

            return {
                ...section,
                label,
                items: processItems(section.items)
            };
        });

        if (role === 'PARENT') {
            built = transformNavForParentRole(built);
        }
        return built;
    }, [can, role, isRole, labels, accessUser, institutionType, isModuleEnabled]);

    const dashboardSection = navSections.find(s => s.id === 'dashboard');
    const lmsSection = navSections.find(s => s.id === 'digital-learning');
    const studentLmsSection = useMemo(() => {
        if (role !== 'STUDENT') return null;
        return createStudentPortalSection();
    }, [role]);

    const schoolSections = useMemo(() => {
        if (role === 'PARENT') {
            // Build the standard parent nav sections, then inject the Academics portal section
            const existing = parentSchoolSectionsFromNav(navSections);
            const academicsSection = {
                id: 'parent-portal-academics',
                label: 'Academics',
                icon: GraduationCap,
                portalSection: true,
                items: [
                    { id: 'portal-results',    label: 'Results',    path: 'parent-portal-results'    },
                    { id: 'portal-attendance', label: 'Attendance', path: 'parent-portal-attendance' },
                    { id: 'portal-children',   label: 'Children',   path: 'parent-portal-children'   },
                ],
            };
            // Avoid duplicating if already present (hot-reload safety)
            const hasAcademics = existing.some(s => s.id === 'parent-portal-academics');
            return hasAcademics ? existing : [...existing, academicsSection];
        }
        if (role === 'ACCOUNTANT') {
            return orderSectionsById(navSections.filter(s => ['learners', 'assessment', 'attendance'].includes(s.id)));
        }
        return orderSectionsById(navSections.filter(s =>
            ['learners', 'teachers', 'assessment', 'digital-learning', 'planner', 'timetable', 'learning-hub', 'attendance', 'facilities', 'pathway-planner'].includes(s.id)
        ));
    }, [navSections, role]);

    const backOfficeSections = useMemo(() => {
        if (role === 'TEACHER') return [];
        if (role === 'PARENT') {
            if (!hasPageAccess(accessUser, 'parent-portal-fees')) return [];
            // Inject a parent-specific "School Fees" section into the Finance group
            return [
                {
                    id: 'parent-portal-finance',
                    label: 'School Fees',
                    icon: Receipt,
                    portalSection: true,
                    items: [
                        { id: 'portal-fees', label: 'School Fees', path: 'parent-portal-fees' },
                        { id: 'portal-fees-statement', label: 'Fee Statement', path: 'parent-portal-fees' },
                    ],
                },
            ];
        }
        return navSections.filter(s => 
            ['hr', 'finance', 'inventory', 'library', 'transport', 'facilities', 'attendance'].includes(s.id)
        );
    }, [navSections, role]);

    const docsCenterSection = useMemo(() => {
        return navSections.find(s => s.id === 'docs-center');
    }, [navSections]);

    /**
     * The Reports tree.
     *
     * This section was fully defined — three expandable report groups
     * (Academic, Operations, Finance) and a routed ReportsCenterPage — but it
     * was unreachable: its id appeared in no filter list, so every role's
     * sidebar rendered without it. It is exposed here and surfaced in the
     * Insights category.
     */
    const reportsSection = useMemo(() => {
        const section = navSections.find(s => s.id === 'reports-center');
        if (!section) return null;
        return {
            ...section,
            label: 'Reports',
            items: section.items || [],
        };
    }, [navSections]);

    const communicationSection = useMemo(() => {
        const section = navSections.find(s => s.id === 'communications');
        if (!section) return null;
        if (role === 'PARENT') {
            return {
                ...section,
                label: 'Inbox',
                items: (section.items || [])
                    .filter(item => item.id === 'comm-messages')
                    .map(item => ({ ...item, label: 'Inbox' }))
            };
        }
        if (role === 'TEACHER') {
            return { ...section, items: section.items.filter(item => item.id === 'comm-messages') };
        }
        return section;
    }, [navSections, role]);

    const systemAdminSections = useMemo(() => {
        if (role === 'TEACHER') return [];
        const isItemVisible = (item) => !item.permission || can(item.permission);

        const built = allNavSections
            .filter(s => ['settings'].includes(s.id))
            .filter(section => !section.permission || can(section.permission))
            .map(section => ({
                ...section,
                items: section.items ? section.items.filter(isItemVisible) : []
            }));

        if (role === 'PARENT') {
            return built.filter((s) => s.id === 'help');
        }
        return built;
    }, [can, role]);

    return useMemo(() => {
        let builtNav;
        if (role === 'ACCOUNTANT') {
            builtNav = accountantNav;
        } else if (institutionType === 'SECONDARY' && secondaryNav) {
            builtNav = secondaryNav;
        } else if (institutionType === 'TERTIARY' && tertiaryNav) {
            builtNav = tertiaryNav;
        } else {
            builtNav = {
                navSections,
                dashboardSection,
                communicationSection,
                schoolSections,
                lmsSection,
                studentLmsSection,
                backOfficeSections,
                docsCenterSection,
                reportsSection,
                systemAdminSections
            };
        }

        const visibleNav = filterNavByModules(builtNav, accessUser, isModuleEnabled);

        return restrictSidebarForSchool
            ? restrictNavSections(visibleNav, RESTRICTED_SIDEBAR_SECTION_IDS, RESTRICTED_SIDEBAR_SECTION_LABELS)
            : visibleNav;
    }, [
        accessUser,
        institutionType,
        isModuleEnabled,
        role,
        restrictSidebarForSchool,
        accountantNav,
        secondaryNav,
        tertiaryNav,
        navSections,
        dashboardSection,
        communicationSection,
        schoolSections,
        lmsSection,
        studentLmsSection,
        backOfficeSections,
        docsCenterSection,
        reportsSection,
        systemAdminSections
    ]);
};

/**
 * The owner's sidebar order.
 *
 * The shared staff nav is organised by module — Academics, Presence,
 * Finance, Operations — which is the right shape for someone who works in
 * one of those modules all day. An owner does not work in a module; they
 * check the school end to end. So for OWNER / ADMIN the groups are reordered
 * to follow the questions an owner actually asks, in the order they ask
 * them:
 *
 *   Overview  →  did the money come in?
 *   Finance   →  what is owed, and by whom?
 *   Presence  →  is the school full and safe today?
 *   Academics →  is the teaching happening?
 *   Insights  →  what do the numbers say?
 *   Operations→  what is the school spending on?
 *   Communication → who needs to hear from me?
 *
 * Money moves up because unpaid fees are the single most common reason an
 * owner opens the dashboard, and Academics drops below Presence because a
 * school can be fully taught and still have a visible attendance problem.
 */
const OWNER_GROUP_ORDER = [
    'home',
    'finance',
    'presence-movement',
    'transport',
    'academics',
    'insights',
    'operations',
    'communication',
    'more',
];

/**
 * Within a group, the owner sees the outcome-oriented section first.
 *
 * 'reports-center' is promoted inside Insights because "Reports" is the
 * section an owner opens deliberately, and it is the one section that was
 * previously unreachable.
 */
const OWNER_SECTION_ORDER = {
    finance: ['finance'],
    'presence-movement': ['attendance'],
    operations: ['facilities'],
    insights: ['reports-center'],
    communication: ['communications', 'docs-center'],
};

const orderByPreference = (items = [], preferredOrder = []) => {
    if (!preferredOrder.length) return items;
    const orderIndex = new Map(preferredOrder.map((id, index) => [id, index]));
    return [...items].sort((a, b) => {
        const aIndex = orderIndex.has(a.id) ? orderIndex.get(a.id) : Number.MAX_SAFE_INTEGER;
        const bIndex = orderIndex.has(b.id) ? orderIndex.get(b.id) : Number.MAX_SAFE_INTEGER;
        return aIndex - bIndex;
    });
};

/**
 * Reorders the grouped sidebar for the owner.
 *
 * Sections the owner cannot see are simply absent from the group, so the
 * ordering is applied to whatever survived filtering rather than to a fixed
 * list. Groups that end up empty are dropped, exactly as in the shared path.
 */
export const applyOwnerNavigationOrder = (groupedNav = []) => {
    const reordered = orderByPreference(groupedNav, OWNER_GROUP_ORDER).map((group) => ({
        ...group,
        items: orderByPreference(group.items, OWNER_SECTION_ORDER[group.id] || []),
    }));
    return reordered.filter((group) => group.items.length > 0);
};

/**
 * Organizes navigation into sidebar categories. Presence-related source modules
 * deliberately appear together so users can follow a learner from observation
 * to the operational workflow without merging the underlying domains.
 */
export const groupNavigationByCategory = (nav) => {
    // Sections flagged `hideFromSidebar` are omitted from the sidebar only.
    // They remain in nav.schoolSections etc., so routes, search and access
    // checks are unaffected.
    const visibleSections = (sections = []) => (sections || []).filter((section) => section && !section.hideFromSidebar);
    const visibleSection = (section) => (section && !section.hideFromSidebar ? section : null);
    const appendUniqueSections = (target, sections = []) => {
        visibleSections(sections).forEach((section) => {
            if (!target.some((existing) => existing.id === section.id)) {
                target.push(section);
            }
        });
    };

    const groups = {
        home: { id: 'home', label: 'Home', icon: nav.dashboardSection?.icon, items: [] },
        academics: { id: 'academics', label: 'Academics', items: [] },
        presenceMovement: { id: 'presence-movement', label: 'Learner Presence & Movement', icon: Activity, items: [] },
        transport: { id: 'transport', label: 'Transport', icon: Truck, items: [] },
        finance: { id: 'finance', label: 'Finance', icon: CreditCard, items: [] },
        operations: { id: 'operations', label: 'Operations', icon: Wrench, items: [] },
        communication: { id: 'communication', label: 'Communication', icon: Mail, items: [] },
        insights: { id: 'insights', label: 'Insights', icon: Brain, items: [] },
        more: { id: 'more', label: 'More', icon: MoreHorizontal, items: [], collapsed: true },
    };

    // Populate Home
    const dashboardSection = visibleSection(nav.dashboardSection);
    if (dashboardSection) {
        groups.home.items.push(dashboardSection);
    }

    // Populate Academics
    if (nav.schoolSections && nav.schoolSections.length > 0) {
        appendUniqueSections(
            groups.academics.items,
            nav.schoolSections.filter((section) => section.id !== 'attendance'),
        );
    }
    const lmsSection = visibleSection(nav.lmsSection);
    if (lmsSection) {
        appendUniqueSections(groups.academics.items, [lmsSection]);
    }
    const studentLmsSection = visibleSection(nav.studentLmsSection);
    if (studentLmsSection) {
        appendUniqueSections(groups.academics.items, [studentLmsSection]);
    }

    // Populate Finance
    const financeSection = visibleSections(nav.backOfficeSections).find(s => s.id === 'finance' || s.id === 'parent-portal-finance');
    if (financeSection) {
        groups.finance.items.push(financeSection);
    }

    // Presence & Movement: the unified attendance section covers all sub-domains
    // (daily registers, presence tracking, biometrics, boarding, analytics).
    const presenceIds = ['attendance'];
    const availablePresenceSections = [
        ...visibleSections(nav.schoolSections),
        ...visibleSections(nav.backOfficeSections),
    ];
    appendUniqueSections(
        groups.presenceMovement.items,
        presenceIds
            .map((id) => availablePresenceSections.find((section) => section.id === id))
            .filter(Boolean),
    );

    const transportSection = visibleSections(nav.backOfficeSections).find((section) => section.id === 'transport');
    if (transportSection) {
        groups.transport.items.push(transportSection);
    }

    // Populate remaining operational areas.
    //
    // `facilities` lives in backOfficeSections but was never listed in any
    // group, so the whole Facility Management module was unreachable — the
    // section existed, its page existed, and nothing rendered it.
    const operationsIds = ['facilities', 'hr', 'inventory', 'library'];
    const operationsSections = visibleSections(nav.backOfficeSections).filter(s => operationsIds.includes(s.id));
    if (operationsSections.length > 0) {
        groups.operations.items.push(...operationsSections);
    }

    // Populate Communication
    const communicationSection = visibleSection(nav.communicationSection);
    if (communicationSection) {
        groups.communication.items.push(communicationSection);
    }
    const docsCenterSection = visibleSection(nav.docsCenterSection);
    if (docsCenterSection) {
        groups.communication.items.push(docsCenterSection);
    }

    // Populate Insights — the Reports tree lives here.
    //
    // The "insights" group was declared but never filled, so it was always
    // filtered out as empty and the whole Reports section (Academic,
    // Operations and Finance report groups) had nowhere to render.
    const reportsSection = visibleSection(nav.reportsSection);
    if (reportsSection) {
        groups.insights.items.push(reportsSection);
    }

    // Populate More (less-used sections)
    const systemAdminSections = visibleSections(nav.systemAdminSections);
    if (systemAdminSections.length > 0) {
        groups.more.items.push(...systemAdminSections);
    }

    // Filter out empty groups
    return Object.values(groups).filter(group => group.items.length > 0);
};

/**
 * Returns a flat array of all navigation items for search indexing
 */
export const getFlattenedNav = (nav) => {
    const flat = [];
    
    const processItems = (items, parentLabel = '') => {
        if (!items || !Array.isArray(items)) return;
        
        items.forEach(item => {
            // If it's a category/group of items, recurse
            if (item.type === 'group' || (item.items && item.items.length > 0)) {
                processItems(item.items, item.label || parentLabel);
            } 
            
            // If it's a leaf node with a path, it's searchable
            if (item.path) {
                flat.push({
                    id: item.id,
                    label: item.label,
                    path: item.path,
                    icon: item.icon,
                    category: parentLabel || 'Navigation',
                    type: 'nav'
                });
            }
        });
    };

    if (nav.dashboardSection) {
        flat.push({
            id: 'dashboard',
            label: 'Dashboard Overview',
            path: 'dashboard',
            icon: nav.dashboardSection.icon,
            category: 'General',
            type: 'nav'
        });
    }

    if (nav.communicationSection) {
        processItems(nav.communicationSection.items, 'Communications');
    }

    nav.schoolSections?.forEach(s => {
        if (s.path) {
            flat.push({ ...s, category: 'School', type: 'nav' });
        }
        processItems(s.items, s.label || 'School');
    });

    if (nav.lmsSection) processItems(nav.lmsSection.items, 'LMS');
    if (nav.studentLmsSection) processItems(nav.studentLmsSection.items, 'Portal');
    
    nav.backOfficeSections?.forEach(s => {
        if (s.path) {
            flat.push({ ...s, category: 'Back Office', type: 'nav' });
        }
        processItems(s.items, s.label || 'Back Office');
    });

    if (nav.docsCenterSection) {
        flat.push({
            id: 'docs-center',
            label: 'Document Center',
            path: 'docs-center',
            icon: nav.docsCenterSection.icon,
            category: 'Documents',
            type: 'nav'
        });
    }

    nav.systemAdminSections?.forEach(s => {
        if (s.path) {
            flat.push({ ...s, category: 'System', type: 'nav' });
        }
        processItems(s.items, s.label || 'System');
    });

    return flat;
};
