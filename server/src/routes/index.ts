import { Router } from 'express';
import healthRoutes from './health.routes';
import driverConnectionRoutes from './driver-connection.routes';
import driverDevicesAdminRoutes from './driver-devices-admin.routes';
import diagnosticsRoutes from './diagnostics.routes';
import migrationRoutes from './migration.routes';
import authRoutes from './auth.routes';
import userRoutes from './user.routes';
import learnerRoutes from './learner.routes';
import classRoutes from './class.routes';
import attendanceRoutes from './attendance.routes';
import notificationRoutes from './notification.routes';
import assessmentRoutes from './assessmentRoutes';
import reportRoutes from './reportRoutes';
import reportTemplateRoutes from './reportTemplateRoutes';
import schoolRoutes from './school.routes';
import feeRoutes from './fee.routes';
import refundRoutes from './refund.routes';
import reconciliationRoutes from './reconciliation.routes';
import bulkRoutes from './bulk';
import cbcRoutes from './cbcRoutes';
import curriculumRoutes from './curriculum.routes';
import gradingRoutes from './grading.routes';
import configRoutes from './config.routes';
import workflowRoutes from './workflow.routes';
import communicationRoutes from './communication.routes';
import adminRoutes from './admin.routes';
import learningAreaRoutes from './learningArea.routes';
import dashboardRoutes from './dashboard.routes';
import bookRoutes from './book.routes';
import supportRoutes from './support.routes';
import documentRoutes from './document.routes';
import plannerRoutes from './planner.routes';
import broadcastRoutes from './broadcast.routes';
import streamRoutes from './stream.routes';
import hrRoutes from './hr.routes';
import accountingRoutes from './accounting.routes';
import financeRoutes from './finance.routes';
import inventoryRoutes from './inventory.routes';
import subjectAssignmentRoutes from './subjectAssignment.routes';
import noticeRoutes from './notice.routes';
import pdfRoutes from './pdf.routes';
import biometricRoutes from './biometric.routes';
import idTemplateRoutes from './idTemplate.routes';
import libraryRoutes from './library.routes';
import libraryAutomationRoutes from './libraryAutomation.routes';
import transportRoutes from './transport.routes';
import lmsRoutes from './lms.routes';
import aiRoutes from './ai.routes';
import chatRoutes from './chat.routes';
import onboardingRoutes from './onboarding.routes';
import backupRoutes from './backup.routes';
import schemeOfWorkRoutes from './schemeOfWork.routes';
import pathwayRoutes from './pathway.routes';
import pathwayRecommendationRoutes from './pathwayRecommendation.routes';
import userNotificationRoutes from './userNotification.routes';
import changelogRoutes from './changelog.routes';
import tertiaryRoutes from './tertiary.routes';
import mpesaRoutes from './mpesa.routes';
import gitNotificationRoutes from './gitNotification.routes';
import secondaryRoutes from './secondary.routes';
import seniorPathwayRoutes from './seniorPathway.routes';
import pathwayPlannerRoutes from './pathwayPlanner.routes';
import careerRoutes, { learnerCareerRouter } from './career.routes';
import dutyRosterRoutes from './dutyRoster.routes';
import systemLogsRoutes from './systemLogs.routes';
import pulseRoutes from './pulse.routes';
import approvalRoutes from './approval.routes';
import approvalWorkflowRoutes from './approvalWorkflow.routes';
import teacherRoutes from './teacher.routes';
import timetableRoutes from '../modules/timetable/timetable.routes';
import presenceRoutes from './presence.routes';
import tripRoutes from './trips.routes';
import driverRoutes from './driver.routes';
import webhookRoutes from './webhooks.routes';
import boardingRoutes from './boarding.routes';
import analyticsRoutes from './analytics.routes';
import { requireApp } from '../middleware/requireApp';
import { issueCsrfToken } from '../middleware/csrf.middleware';
import { authenticate } from '../middleware/auth.middleware';
import { requireInstitutionType } from '../middleware/requireInstitutionType.middleware';

const router = Router();

// ============================================
// PUBLIC ROUTES
// ============================================
router.use('/health', healthRoutes);
router.use('/driver-connection', driverConnectionRoutes);
router.use('/auth', authRoutes);
router.use('/onboarding', onboardingRoutes);
router.use('/books', bookRoutes);
router.use('/library', libraryRoutes);
router.use('/library', libraryAutomationRoutes);
router.use('/schools', schoolRoutes);
router.use('/biometric', biometricRoutes);
router.use('/mpesa', mpesaRoutes);
router.get('/auth/csrf', issueCsrfToken);
// ── Public inbound webhooks (no JWT auth) ────────────────────────────────────
router.use('/webhooks', webhookRoutes);

// ============================================
// PROTECTED ROUTES
// ============================================
router.use(authenticate);

router.use('/admin', adminRoutes);
router.use('/support', supportRoutes);
router.use('/ai', aiRoutes);
router.use('/chat', chatRoutes);
router.use('/users', userRoutes);
router.use('/learners', requireApp('student-registry'), learnerRoutes);
router.use('/classes', requireApp('timetable'), classRoutes);
router.use('/timetable', requireApp('timetable'), timetableRoutes);
router.use('/attendance', requireApp('attendance'), attendanceRoutes);
router.use('/notifications', notificationRoutes);
router.use('/assessments', requireApp('gradebook'), assessmentRoutes);
router.use('/reports', requireApp('exams'), reportRoutes);
router.use('/report-templates', requireApp('exams'), reportTemplateRoutes);
router.use('/fees', requireApp('fee-management'), feeRoutes);
router.use('/refunds', requireApp('fee-management'), refundRoutes);
router.use('/reconciliation', requireApp('accounting'), reconciliationRoutes);
router.use('/bulk', bulkRoutes);
router.use('/cbc', requireApp('gradebook'), cbcRoutes);
router.use('/curriculum', requireApp('gradebook'), curriculumRoutes);
router.use('/grading', requireApp('gradebook'), gradingRoutes);
router.use('/config', configRoutes);
router.use('/learning-areas', learningAreaRoutes);
router.use('/pathways', pathwayRoutes);
// Transition recommendations use Grade 7–9 evidence in PRIMARY_CBC and remain
// readable later as historical evidence. Route-level stage guards enforce the
// learner workflow; the senior catalogue stays SECONDARY-only above.
router.use('/pathways', pathwayRecommendationRoutes);
// Catalogue and combinations are shared transition-planning reference data.
// Secondary execution operations carry their own institution/stage guards.
router.use('/senior-pathways', seniorPathwayRoutes);
// Pathway Planner is available to ALL institution types (PRIMARY_CBC Grade 7-9 planning
// + SECONDARY Grade 10-12 execution). Individual controllers validate grade eligibility.
router.use('/pathway-planner', pathwayPlannerRoutes);
router.use('/careers', careerRoutes);
router.use('/learners/:learnerId', learnerCareerRouter);
router.use('/workflow', workflowRoutes);
router.use('/approvals', approvalRoutes);
router.use('/approval-workflows', approvalWorkflowRoutes);
router.use('/facility/streams', streamRoutes);
router.use('/broadcasts', broadcastRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/documents', documentRoutes);
router.use('/planner', requireApp('planner'), plannerRoutes);
router.use('/duty-rosters', requireApp('planner'), dutyRosterRoutes);
router.use('/schemes', requireApp('curriculum'), schemeOfWorkRoutes);
router.use('/backup', backupRoutes);
router.use('/hr', hrRoutes);
router.use('/accounting', requireApp('accounting'), accountingRoutes);
router.use('/finance', requireApp('fee-management'), financeRoutes);
router.use('/inventory', requireApp('inventory'), inventoryRoutes);
router.use('/subject-assignments', subjectAssignmentRoutes);
router.use('/communication', requireApp('sms-notifications'), communicationRoutes);
router.use('/notices', requireApp('announcements'), noticeRoutes);
router.use('/pdf', pdfRoutes);
router.use('/id-templates', idTemplateRoutes);
// Transport is always available to staff holding the transport permissions
// (MANAGE_TRANSPORT_TRIPS / fee-management for the transport billing roster).
// It is intentionally NOT gated by the `transport` school_app_config row:
// the sidebar and page access were un-gated in #296, and a school whose
// transport toggle is off (e.g. Zawadi) still has live transport data. Leaving
// requireApp('transport') here would return 403 APP_DISABLED for every
// /api/transport/* request and break the module.
router.use('/transport', transportRoutes);
router.use('/driver-devices', driverDevicesAdminRoutes);
router.use('/user-notifications', userNotificationRoutes);
router.use('/changelogs', changelogRoutes);
router.use('/lms', requireApp('lms-professional'), lmsRoutes);
router.use('/tertiary', requireApp('tertiary-modules'), requireInstitutionType('TERTIARY'), tertiaryRoutes);
router.use('/secondary', requireApp('exams'), requireInstitutionType('SECONDARY'), secondaryRoutes);
router.use('/settings/system-logs', systemLogsRoutes);
router.use('/pulse', pulseRoutes);
router.use('/teacher', teacherRoutes);
router.use('/git-notifications', gitNotificationRoutes);
router.use('/diagnostics', diagnosticsRoutes);
router.use('/migrations', migrationRoutes);
// ── Presence Platform (v1) ──────────────────────────────────────────────────
router.use('/v1/presence', presenceRoutes);
// ── Transport Trips (v1) ────────────────────────────────────────────────────
router.use('/v1/transport/trips', tripRoutes);
// ── Driver App (v1) ───────────────────────────────────────────────────────────
// Identity-scoped counterpart to the admin trip routes above. Used by the native
// driver app; see driver.routes.ts for why ownership must be re-checked.
router.use('/v1/driver', driverRoutes);
// ── Boarding Module (v1) ────────────────────────────────────────────────────
router.use('/v1/boarding', boardingRoutes);
// ── Analytics & Intelligence (v1) ──────────────────────────────────────────
router.use('/v1/analytics', analyticsRoutes);

export default router;
