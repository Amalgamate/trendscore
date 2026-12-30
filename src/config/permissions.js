import {
  ROLE_HIERARCHY,
  ROLE_NAMES,
  ROLES,
  SUPER_ADMIN_ROLES,
} from '../../server/src/config/roleDefinitions';

/**
 * Frontend Permissions Configuration
 * Mirrors backend permissions for UI access control.
 *
 * Canonical role values come from server/src/config/roleDefinitions.ts.
 * Legacy aliases such as SYSTEM_ADMINISTRATOR are normalized on the backend
 * token path but are not assignable application roles.
 *
 * @module config/permissions
 */

export const PERMISSIONS = {
  // ============================================
  // USER MANAGEMENT
  // ============================================
  CREATE_ADMIN: SUPER_ADMIN_ROLES,
  CREATE_TEACHER: ['SUPER_ADMIN', 'ADMIN'],
  CREATE_PARENT: ['SUPER_ADMIN', 'ADMIN'],
  CREATE_ACCOUNTANT: ['SUPER_ADMIN', 'ADMIN'],
  CREATE_RECEPTIONIST: ['SUPER_ADMIN', 'ADMIN'],
  EDIT_USER: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'],
  DELETE_USER: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'],
  VIEW_ALL_USERS: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER', 'HEAD_OF_CURRICULUM'],
  MANAGE_TEACHERS: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM'], // Can view/manage teacher list (hidden from teachers)

  // ============================================
  // LEARNER MANAGEMENT
  // ============================================
  CREATE_LEARNER: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM', 'TEACHER'],
  EDIT_LEARNER: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM', 'TEACHER'],
  DELETE_LEARNER: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'],
  VIEW_ALL_LEARNERS: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM', 'TEACHER', 'ACCOUNTANT', 'LIBRARIAN', 'NURSE'],
  VIEW_OWN_LEARNERS: ['TEACHER'],
  VIEW_OWN_CHILDREN: ['PARENT'],
  PROMOTE_LEARNER: ['SUPER_ADMIN', 'ADMIN'],
  TRANSFER_LEARNER: ['SUPER_ADMIN', 'ADMIN'],

  // ============================================
  // ASSESSMENTS
  // ============================================
  ACCESS_ASSESSMENT_MODULE: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER', 'HEAD_OF_CURRICULUM'], // Full assessment module access
  CREATE_ASSESSMENT: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER', 'HEAD_OF_CURRICULUM'],
  EDIT_ASSESSMENT: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER', 'HEAD_OF_CURRICULUM'],
  DELETE_ASSESSMENT: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'],
  VIEW_ASSESSMENT_PAGES: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER', 'HEAD_OF_CURRICULUM'], // Can access assessment pages
  VIEW_ALL_REPORTS: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER', 'HEAD_OF_CURRICULUM'],
  VIEW_OWN_REPORTS: ['TEACHER'],
  VIEW_CHILDREN_REPORTS: ['PARENT'], // Parents can only view their children's reports
  GRADE_ASSESSMENT: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER'],
  DOWNLOAD_REPORTS: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER', 'PARENT'],

  // ============================================
  // ATTENDANCE
  // ============================================
  MARK_ATTENDANCE: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER'],
  EDIT_ATTENDANCE: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER'],
  VIEW_ALL_ATTENDANCE: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM'],
  VIEW_OWN_ATTENDANCE: ['TEACHER'],
  VIEW_CHILDREN_ATTENDANCE: ['PARENT'],
  GENERATE_ATTENDANCE_REPORTS: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER'],

  // ============================================
  // PRESENCE PLATFORM (Phase 2.0)
  // ============================================
  VIEW_PRESENCE_TIMELINE:   ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER', 'PARENT'],
  VIEW_ALL_PRESENCE:        ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM'],
  VIEW_PRESENCE_ANALYTICS:  ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM'],

  // ============================================
  // SETTINGS
  // ============================================
  SYSTEM_SETTINGS: SUPER_ADMIN_ROLES,
  SCHOOL_SETTINGS: [...SUPER_ADMIN_ROLES, 'ADMIN', 'HEAD_TEACHER'],
  ACADEMIC_SETTINGS: [...SUPER_ADMIN_ROLES, 'ADMIN', 'HEAD_TEACHER'],
  GRADING_SYSTEM: [...SUPER_ADMIN_ROLES, 'ADMIN'],
  TERMS_AND_STREAMS: ['SUPER_ADMIN', 'ADMIN'],
  BRANDING_SETTINGS: SUPER_ADMIN_ROLES,
  BACKUP_SETTINGS: SUPER_ADMIN_ROLES,
  USER_ROLES_SETTINGS: SUPER_ADMIN_ROLES,
  BETA_REVIEWER: [...SUPER_ADMIN_ROLES, 'ADMIN'],
  VIEW_ACADEMIC_SETTINGS: [...SUPER_ADMIN_ROLES, 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM'],
  // Pathway Decision Centre — mirrors the server authorization matrix so
  // system administrators are not incorrectly filtered out of its UI.
  MANAGE_PATHWAY_CATALOG: [...SUPER_ADMIN_ROLES, 'ADMIN'],
  MANAGE_PATHWAY_OFFERINGS: [...SUPER_ADMIN_ROLES, 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM'],
  MANAGE_LEARNING_AREAS: [...SUPER_ADMIN_ROLES, 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM'], // Head teacher can manage learning areas
  MANAGE_FACILITIES: [...SUPER_ADMIN_ROLES, 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM'], // Head teacher can manage classes and facilities

  // ============================================
  // COMMUNICATIONS
  // ============================================
  SEND_SCHOOL_NOTICES: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'RECEPTIONIST'],
  PUBLISH_CLASS_DIARY: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM', 'TEACHER', 'RECEPTIONIST'],
  SEND_MESSAGES: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER', 'ACCOUNTANT'],
  VIEW_INBOX: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER', 'PARENT', 'STUDENT', 'ACCOUNTANT', 'RECEPTIONIST'],
  DELETE_OWN_MESSAGES: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER', 'PARENT', 'ACCOUNTANT', 'RECEPTIONIST'],
  DELETE_ANY_MESSAGE: SUPER_ADMIN_ROLES,

  // ============================================
  // FINANCE / FEE MANAGEMENT
  // ============================================
  FEE_MANAGEMENT: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'ACCOUNTANT'], // Finance module access
  VIEW_FEE_INVOICE: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'ACCOUNTANT'], // School-wide invoice access
  VIEW_ASSIGNED_FEE_INFO: ['TEACHER'], // Learner-level scope is enforced by the API
  APPROVE_REFUND: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'],
  VIEW_REFUND_REQUESTS: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'ACCOUNTANT'],
  APPROVE_FEE_ADJUSTMENT: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'],
  // Mirrors server PERMISSIONS.FEE_CONFIGURATION_APPROVERS: fee configuration
  // (scholarship / fee setup) approvals belong to the SCHOOL ADMIN only.
  FEE_CONFIGURATION_APPROVERS: ['ADMIN'],
  APPROVE_FEE_WAIVER: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'],
  MANAGE_FEE_STRUCTURE: ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT'],
  RECORD_PAYMENT: ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT', 'RECEPTIONIST'],
  VIEW_ALL_BALANCES: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'ACCOUNTANT'],
  VIEW_OWN_BALANCE: ['PARENT'],
  GENERATE_RECEIPTS: ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT'],
  FINANCIAL_REPORTS: ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT'],
  SEND_FEE_REMINDERS: ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT'],
  INITIATE_PAYOUT: ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT'],
  RELEASE_UNMATCHED: ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT'],
  VIEW_UNMATCHED_PAYMENTS: ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT'],
  ALLOCATE_OVERPAYMENT_CREDIT: ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT'],
  SUBMIT_REFUND: ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT', 'PARENT'],
  MARK_INVOICE_PAID: ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT'],
  APPROVE_MARK_PAID: ['SUPER_ADMIN', 'ADMIN'],
  IMPORT_MPESA_STATEMENT: ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT'],
  RECONCILE_MPESA_STATEMENT: ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT'],
  VIEW_BANK_RECONCILIATION: ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT'],

  // ============================================
  // HUMAN RESOURCES / STAFF MANAGEMENT
  // ============================================
  HR_MANAGEMENT: ['SUPER_ADMIN', 'ADMIN'], // Access to HR module
  MANAGE_STAFF_PROFILES: ['SUPER_ADMIN', 'ADMIN'],
  PROCESS_PAYROLL: ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT'],
  MANAGE_LEAVE: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'],
  VIEW_OWN_LEAVE: ['TEACHER', 'ACCOUNTANT', 'RECEPTIONIST'],
  SUBMIT_LEAVE_REQUEST: ['TEACHER', 'ACCOUNTANT', 'RECEPTIONIST', 'HEAD_TEACHER'],
  APPROVE_LEAVE: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'],
  STAFF_PERFORMANCE: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'],
  VIEW_STAFF_DOCUMENTS: ['SUPER_ADMIN', 'ADMIN'],

  // ============================================
  // LIBRARY MANAGEMENT
  // ============================================
  LIBRARY_MANAGEMENT: ['SUPER_ADMIN', 'ADMIN', 'LIBRARIAN'], // Access to library module
  MANAGE_BOOK_CATALOG: ['SUPER_ADMIN', 'ADMIN', 'LIBRARIAN'],
  BORROW_RETURN_BOOKS: ['SUPER_ADMIN', 'ADMIN', 'LIBRARIAN'],
  MANAGE_LIBRARY_FEES: ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT'],
  VIEW_LIBRARY_INVENTORY: ['SUPER_ADMIN', 'ADMIN', 'LIBRARIAN'],
  MANAGE_LIBRARY_MEMBERS: ['SUPER_ADMIN', 'ADMIN', 'LIBRARIAN'],

  // ============================================
  // LEARNING MANAGEMENT SYSTEM (LMS)
  // ============================================
  ACCESS_LMS: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER', 'HEAD_OF_CURRICULUM', 'STUDENT'], // Access to LMS module
  CREATE_COURSES: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER', 'HEAD_OF_CURRICULUM'],
  EDIT_COURSES: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER', 'HEAD_OF_CURRICULUM'],
  DELETE_COURSES: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'],
  UPLOAD_CONTENT: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER', 'HEAD_OF_CURRICULUM'],
  MANAGE_ENROLLMENTS: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'],
  VIEW_LEARNING_PROGRESS: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER', 'HEAD_OF_CURRICULUM', 'STUDENT'],
  VIEW_LEARNING_REPORTS: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'],
  VIEW_OWN_COURSES: ['STUDENT'],
  VIEW_OWN_ASSIGNMENTS: ['STUDENT'],
  SUBMIT_ASSIGNMENTS: ['STUDENT'],

  // LMS Digital Learning Hub — Phase 1 additions (design §2.6)
  LEARNING_VIEW:        ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM', 'TEACHER', 'STUDENT', 'PARENT'],
  LEARNING_MANAGE:      ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM'],
  LESSON_CREATE:        ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM', 'TEACHER'],
  LESSON_PUBLISH:       ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM', 'TEACHER'],
  ASSIGNMENT_CREATE:    ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM', 'TEACHER'],
  ASSIGNMENT_MARK:      ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM', 'TEACHER'],
  ASSIGNMENT_SUBMIT:    ['STUDENT'],
  ASSIGNMENT_REVIEW:    ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM'],
  MARKETPLACE_PUBLISH:  ['TEACHER', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM', 'ADMIN'],
  MARKETPLACE_APPROVE:  ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'],
  MARKETPLACE_PURCHASE: ['TEACHER', 'HEAD_TEACHER', 'ADMIN', 'PARENT', 'STUDENT'],
  ANALYTICS_LEARNING:   ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM', 'TEACHER'],

  // ============================================
  // TRANSPORT & HOSTEL MANAGEMENT
  // ============================================
  TRANSPORT_MANAGEMENT: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'], // Matches server MANAGE_TRANSPORT_TRIPS access
  MANAGE_BUS_ROUTES: ['SUPER_ADMIN', 'ADMIN'],
  GPS_TRACKING: ['SUPER_ADMIN', 'ADMIN'],
  MANAGE_DRIVERS: ['SUPER_ADMIN', 'ADMIN'],
  MANAGE_HOSTEL_ALLOCATION: ['SUPER_ADMIN', 'ADMIN'],
  TRANSPORT_HOSTEL_FEES: ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT'],
  VIEW_TRANSPORT_REPORTS: ['SUPER_ADMIN', 'ADMIN'],

  // ============================================
  // BIOMETRIC ATTENDANCE
  // ============================================
  BIOMETRIC_ATTENDANCE: ['SUPER_ADMIN', 'ADMIN'], // Access to biometric module
  MANAGE_BIOMETRIC_DEVICES: ['SUPER_ADMIN', 'ADMIN'],
  ENROLL_FINGERPRINTS: ['SUPER_ADMIN', 'ADMIN'],
  VIEW_BIOMETRIC_LOGS: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'],
  CONFIGURE_BIOMETRIC_API: SUPER_ADMIN_ROLES,

  // ============================================
  // AUDIT & LOGS
  // ============================================
  VIEW_AUDIT_LOGS: SUPER_ADMIN_ROLES,
  VIEW_SYSTEM_LOGS: SUPER_ADMIN_ROLES,
  VIEW_USER_ACTIVITY: ['SUPER_ADMIN', 'ADMIN'],

  // ============================================
  // ACCOUNTING MANAGEMENT
  // ============================================
  ACCOUNTING_MANAGEMENT: ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT'],

  // ============================================
  // TIMETABLE
  // ============================================
  ACCESS_TIMETABLE: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM', 'TEACHER'],
  EDIT_TIMETABLE: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM'],

  // ============================================
  // TERTIARY MODULES
  // ============================================
  TERTIARY_MANAGEMENT: ['SUPER_ADMIN', 'ADMIN'],
  VIEW_TERTIARY_DATA: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER'],
  MANAGE_TERTIARY_ACADEMICS: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'],
};

export { ROLE_HIERARCHY, ROLE_NAMES, ROLES };

const ROLE_ACCESS_STORAGE_KEY = 'trendscore.roleAccessOverrides.v1';
const DEPUTY_RESTRICTED_PERMISSIONS = new Set([
  'EDIT_USER',
  'DELETE_USER',
  'DELETE_LEARNER',
  'LOCK_PATHWAY',
  'MANAGE_DORMITORIES',
  'ASSIGN_DORMITORY_BEDS',
  'MANAGE_HOUSE_MASTERS',
  'VIEW_BOARDING_REPORTS',
  'MANAGE_ID_TEMPLATES',
  'VIEW_AUDIT_LOGS',
  'VIEW_SYSTEM_LOGS',
  'DELETE_ANY_MESSAGE',
  'MARKETPLACE_APPROVE',
]);

function getRoleAccessOverrides() {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const parsed = JSON.parse(window.localStorage.getItem(ROLE_ACCESS_STORAGE_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function getEffectiveRolePermissions(role) {
  const overrides = getRoleAccessOverrides();
  if (Array.isArray(overrides[role])) {
    return role === 'DEPUTY_HEAD_TEACHER'
      ? overrides[role].filter(permission => !DEPUTY_RESTRICTED_PERMISSIONS.has(permission))
      : overrides[role];
  }
  if (role === 'DEPUTY_HEAD_TEACHER') {
    return Object.entries(PERMISSIONS)
      .filter(([permission, roles]) => roles.includes('HEAD_TEACHER') && !DEPUTY_RESTRICTED_PERMISSIONS.has(permission))
      .map(([permission]) => permission);
  }
  return Object.entries(PERMISSIONS)
    .filter(([_, roles]) => roles.includes(role))
    .map(([permission]) => permission);
}

/**
 * Check if a role has a specific permission
 * 
 * @param {string} role - User role
 * @param {string} permission - Permission to check
 * @returns {boolean} True if role has permission
 */
export function hasPermission(role, permission) {
  if (!role || !permission) return false;
  return getEffectiveRolePermissions(role).includes(permission);
}

/**
 * Get all permissions for a specific role
 * 
 * @param {string} role - User role
 * @returns {string[]} Array of permission names
 */
export function getRolePermissions(role) {
  if (!role) return [];
  return getEffectiveRolePermissions(role);
}

/**
 * Check if a role can manage another role
 * 
 * @param {string} managerRole - Role attempting to manage
 * @param {string} targetRole - Role being managed
 * @returns {boolean} True if manager can manage target
 */
export function canManageRole(managerRole, targetRole) {
  if (!managerRole || !targetRole) return false;
  if (managerRole === 'DEPUTY_HEAD_TEACHER') managerRole = 'HEAD_TEACHER';
  if (targetRole === 'DEPUTY_HEAD_TEACHER') targetRole = 'HEAD_TEACHER';
  return ROLE_HIERARCHY[managerRole] > ROLE_HIERARCHY[targetRole];
}

/**
 * Check if user has any of the provided permissions
 * 
 * @param {string} role - User role
 * @param {string[]} permissions - Array of permissions
 * @returns {boolean} True if has any permission
 */
export function hasAnyPermission(role, permissions) {
  if (!role || !permissions || !Array.isArray(permissions)) return false;
  return permissions.some(permission => hasPermission(role, permission));
}

/**
 * Check if user has all of the provided permissions
 * 
 * @param {string} role - User role
 * @param {string[]} permissions - Array of permissions
 * @returns {boolean} True if has all permissions
 */
export function hasAllPermissions(role, permissions) {
  if (!role || !permissions || !Array.isArray(permissions)) return false;
  return permissions.every(permission => hasPermission(role, permission));
}
