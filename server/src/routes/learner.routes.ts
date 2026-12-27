/**
 * Learner Routes
 * Handles learner management endpoints for single-tenancy
 */

import express, { Router } from 'express';
import { LearnerController } from '../controllers/learner.controller';
import { authenticate, authorize } from '../middleware/auth.middleware';
import { requireAnyPermission, requirePermission, requireRole, ResourceAccessControl, auditLog } from '../middleware/permissions.middleware';
import { asyncHandler } from '../utils/async.util';
import { validate } from '../middleware/validation.middleware';
import { rateLimit } from '../middleware/enhanced-rateLimit.middleware';
import { getNextAdmissionNumberPreview } from '../services/admissionNumber.service';
import prisma from '../config/database';
import { createLearnerPayloadSchema, updateLearnerPayloadSchema } from '../contracts/learnerPayload.contract';
import { sendLearnerCredentials } from '../services/learnerCredentials.service';
import { getInstitutionType } from '../utils/institutionNormalizer';

const router = Router();
const learnerController = new LearnerController();

const createLearnerSchema = createLearnerPayloadSchema;
const updateLearnerSchema = updateLearnerPayloadSchema;

// Protect all routes
router.use(authenticate);

router.get('/next-admission-number',
  authenticate,
  rateLimit({ windowMs: 60_000, maxRequests: 100 }),
  asyncHandler(async (req, res) => {
    const year = new Date().getFullYear();
    const requestedStream = typeof req.query.stream === 'string' ? req.query.stream.trim() : '';
    let branchCode = requestedStream;
    if (!branchCode) {
      const defaultStream = await prisma.stream.findFirst({
        where: { active: true, archived: false, isDefault: true },
        select: { name: true },
      });
      branchCode = defaultStream?.name || 'A';
    }
    const preview = await getNextAdmissionNumberPreview(branchCode, year);
    res.json({ success: true, data: { nextAdmissionNumber: preview || '' } });
  })
);

router.get('/birthdays/upcoming', 
  requireRole(['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'DEPUTY_HEAD_TEACHER', 'HEAD_OF_CURRICULUM', 'TEACHER', 'RECEPTIONIST', 'PARENT', 'STUDENT']),
  rateLimit({ windowMs: 60_000, maxRequests: 100 }),
  asyncHandler(learnerController.getUpcomingBirthdays.bind(learnerController))
);

router.get('/stats', 
  requireRole(['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER']), 
  rateLimit({ windowMs: 60_000, maxRequests: 50 }),
  asyncHandler(learnerController.getLearnerStats.bind(learnerController))
);

router.get('/', 
  requirePermission('VIEW_ALL_LEARNERS'), 
  rateLimit({ windowMs: 60_000, maxRequests: 100 }),
  asyncHandler(learnerController.getAllLearners.bind(learnerController))
);

router.get('/grade/:grade', 
  requirePermission('VIEW_ALL_LEARNERS'), 
  rateLimit({ windowMs: 60_000, maxRequests: 50 }),
  asyncHandler(learnerController.getLearnersByGrade.bind(learnerController))
);

router.get('/admission/:admissionNumber',
  requirePermission('VIEW_ALL_LEARNERS'),
  rateLimit({ windowMs: 60_000, maxRequests: 50 }),
  asyncHandler(learnerController.getLearnerByAdmissionNumber.bind(learnerController))
);

// ── Student operations views ──────────────────────────────────────────────
// These must stay ABOVE the `/:id` route, otherwise Express matches
// "archived" / "pending-enrollments" as a learner id.

router.get('/archived',
  requirePermission('VIEW_ALL_LEARNERS'),
  rateLimit({ windowMs: 60_000, maxRequests: 50 }),
  asyncHandler(learnerController.getArchivedLearners.bind(learnerController))
);

router.get('/pending-enrollments',
  requirePermission('VIEW_ALL_LEARNERS'),
  rateLimit({ windowMs: 60_000, maxRequests: 50 }),
  asyncHandler(learnerController.getPendingEnrollments.bind(learnerController))
);

router.get('/declined-applications',
  requirePermission('VIEW_ALL_LEARNERS'),
  rateLimit({ windowMs: 60_000, maxRequests: 50 }),
  asyncHandler(learnerController.getDeclinedApplications.bind(learnerController))
);

router.get('/graduates',
  requirePermission('VIEW_ALL_LEARNERS'),
  rateLimit({ windowMs: 60_000, maxRequests: 50 }),
  asyncHandler(learnerController.getGraduates.bind(learnerController))
);

router.post('/:id/restore',
  requirePermission('EDIT_LEARNER'),
  ResourceAccessControl.canAccessLearner(),
  rateLimit({ windowMs: 60_000, maxRequests: 20 }),
  auditLog('RESTORE_LEARNER'),
  asyncHandler(learnerController.restoreArchivedLearner.bind(learnerController))
);

router.post('/:id/reinstate',
  requirePermission('EDIT_LEARNER'),
  ResourceAccessControl.canAccessLearner(),
  rateLimit({ windowMs: 60_000, maxRequests: 20 }),
  auditLog('REINSTATE_LEARNER'),
  asyncHandler(learnerController.reinstateDeclinedApplication.bind(learnerController))
);

router.get('/:id',
  requireAnyPermission(['VIEW_ALL_LEARNERS', 'VIEW_OWN_CHILDREN']),
  ResourceAccessControl.canAccessLearner(),
  rateLimit({ windowMs: 60_000, maxRequests: 100 }),
  asyncHandler(learnerController.getLearnerById.bind(learnerController))
);

router.post('/', 
  requirePermission('CREATE_LEARNER'), 
  rateLimit({ windowMs: 60_000, maxRequests: 30 }),
  express.json({ limit: '10mb' }),  // new learner may include base64 photo
  validate(createLearnerSchema),
  auditLog('CREATE_LEARNER'), 
  asyncHandler(learnerController.createLearner.bind(learnerController))
);

router.put('/:id', 
  requirePermission('EDIT_LEARNER'), 
  ResourceAccessControl.canAccessLearner(),
  rateLimit({ windowMs: 60_000, maxRequests: 50 }),
  express.json({ limit: '10mb' }),  // learner record may include base64 photo
  validate(updateLearnerSchema),
  auditLog('UPDATE_LEARNER'), 
  asyncHandler(learnerController.updateLearner.bind(learnerController))
);

router.patch('/:id/parent-update',
  requireRole(['PARENT']),
  rateLimit({ windowMs: 60_000, maxRequests: 20 }),
  express.json({ limit: '10mb' }),
  auditLog('PARENT_UPDATE_LEARNER_PROFILE'),
  asyncHandler(learnerController.parentUpdateLearner.bind(learnerController))
);

router.post('/send-credentials',
  requireRole(['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER']),
  rateLimit({ windowMs: 60_000, maxRequests: 30 }),
  auditLog('SEND_LEARNER_CREDENTIALS'),
  asyncHandler(async (req, res) => {
    const learnerIds = Array.isArray(req.body?.learnerIds) ? req.body.learnerIds.map(String) : [];
    if (!learnerIds.length || learnerIds.length > 25) {
      res.status(400).json({ success: false, message: 'Send between 1 and 25 learners at a time.' });
      return;
    }
    const data = await sendLearnerCredentials(learnerIds, getInstitutionType(req));
    res.json({ success: true, data });
  })
);

router.post('/bulk-delete',
  requirePermission('DELETE_LEARNER'),
  rateLimit({ windowMs: 60_000, maxRequests: 20 }),
  auditLog('BULK_DELETE_LEARNERS'),
  asyncHandler(learnerController.bulkDeleteLearners.bind(learnerController))
);

router.delete('/:id', 
  requirePermission('DELETE_LEARNER'), 
  ResourceAccessControl.canAccessLearner(),
  rateLimit({ windowMs: 60_000, maxRequests: 20 }),
  auditLog('DELETE_LEARNER'), 
  asyncHandler(learnerController.deleteLearner.bind(learnerController))
);

router.post('/:id/photo', 
  requirePermission('EDIT_LEARNER'), 
  ResourceAccessControl.canAccessLearner(),
  rateLimit({ windowMs: 60_000, maxRequests: 30 }),
  express.json({ limit: '10mb' }),  // base64 photo upload
  auditLog('UPLOAD_LEARNER_PHOTO'), 
  asyncHandler(learnerController.uploadLearnerPhoto.bind(learnerController))
);

router.delete('/:id/photo', 
  requirePermission('EDIT_LEARNER'), 
  ResourceAccessControl.canAccessLearner(),
  rateLimit({ windowMs: 60_000, maxRequests: 30 }),
  auditLog('DELETE_LEARNER_PHOTO'), 
  asyncHandler(learnerController.deleteLearnerPhoto.bind(learnerController))
);

router.post('/bulk-promote', 
  requirePermission('PROMOTE_LEARNER'), 
  rateLimit({ windowMs: 60_000, maxRequests: 10 }),
  auditLog('BULK_PROMOTE_LEARNERS'), 
  asyncHandler(learnerController.promoteLearners.bind(learnerController))
);

router.post('/bulk-promote/preview',
  requirePermission('PROMOTE_LEARNER'),
  rateLimit({ windowMs: 60_000, maxRequests: 30 }),
  asyncHandler(learnerController.previewPromotions.bind(learnerController))
);

router.get('/bulk-promote/readiness',
  requirePermission('PROMOTE_LEARNER'),
  rateLimit({ windowMs: 60_000, maxRequests: 60 }),
  asyncHandler(learnerController.getPromotionReadiness.bind(learnerController))
);

router.post('/bulk-promote/cleanup-stale',
  requirePermission('PROMOTE_LEARNER'),
  rateLimit({ windowMs: 60_000, maxRequests: 10 }),
  auditLog('PROMOTION_STALE_ENROLLMENT_CLEANUP'),
  asyncHandler(learnerController.cleanupStaleEnrollments.bind(learnerController))
);

router.post('/bulk-move-stream',
  requirePermission('EDIT_LEARNER'),
  rateLimit({ windowMs: 60_000, maxRequests: 20 }),
  auditLog('BULK_MOVE_LEARNER_STREAM'),
  asyncHandler(learnerController.bulkMoveStream.bind(learnerController))
);

export default router;
