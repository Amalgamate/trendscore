/**
 * Learner Controller — single-tenant
 */

import { Response } from 'express';
import prisma from '../config/database';
import { ApiError } from '../utils/error.util';
import { AuthRequest } from '../middleware/permissions.middleware';
import { LearnerStatus, Gender } from '@prisma/client';
import { getInstitutionType } from '../utils/institutionNormalizer';
import { hasAnyRole } from '../utils/roleNormalizer';
import { generateAdmissionNumber } from '../services/admissionNumber.service';
import { feeService } from '../services/fee.service';
import { SmsService } from '../services/sms.service';
import { EmailService } from '../services/email.service';
import { parentService } from '../services/parent.service';
import { PARENT_CREDENTIALS } from '../services/parent.service';
import type { ParentAccountCredentials, ParentWithCredentials } from '../services/parent.service';
import { parentAccessService } from '../services/parent-access.service';
import { assertLearnerRecordAccess, assertTeacherClassAccess, getStudentLearnerIds, getTeacherLearnerScope } from '../services/learner-record-access.service';
import { ensureStudentAccountForLearner, disableStudentAccountsForLearners } from '../services/studentAccount.service';
import { retireInactiveLearnerInvoices } from '../services/inactiveBalance.service';
import { ensureLearnerClassEnrollment, learnerLifecycleService } from '../services/learnerLifecycle.service';
import { auditService } from '../services/audit.service';
import { buildPromotionReadiness } from '../services/promotionReadiness.service';
import { v2 as cloudinary } from 'cloudinary';
import { PRODUCT_STORAGE_PREFIX } from '../config/productIdentity';

import logger from '../utils/logger';
import { SchoolNotificationTriggerService } from '../services/school-notification-trigger.service';
const SKIP_PARENT_PORTAL_NOTIFICATIONS = process.env.SKIP_PARENT_PORTAL_NOTIFICATIONS === 'true' || process.env.NODE_ENV === 'test';
const SECONDARY_GRADE_CODES = ['GRADE10', 'GRADE11', 'GRADE12', 'GRADE_10', 'GRADE_11', 'GRADE_12', 'FORM_1', 'FORM_2', 'FORM_3'] as const;
const SCHOLARSHIP_AUTHORITY_ROLES = ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'ACCOUNTANT'] as const;
const GUARDIAN_CONTACT_ROLES = ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'DEPUTY_HEAD_TEACHER', 'HEAD_OF_CURRICULUM', 'RECEPTIONIST'] as const;

const canManageScholarships = (user: any): boolean =>
  hasAnyRole(user, [...SCHOLARSHIP_AUTHORITY_ROLES]);

const canViewGuardianContact = (user: any): boolean =>
  hasAnyRole(user, [...GUARDIAN_CONTACT_ROLES]);

const learnerSummarySelect = {
  id: true,
  firstName: true,
  lastName: true,
  admissionNumber: true,
  grade: true,
  stream: true,
  status: true,
};

const getLearnerReadSelect = (role: string): Record<string, any> | null => {
  if (role === 'ACCOUNTANT' || role === 'LIBRARIAN') return learnerSummarySelect;
  if (role === 'NURSE') {
    return {
      ...learnerSummarySelect,
      dateOfBirth: true,
      gender: true,
      medicalConditions: true,
      allergies: true,
      emergencyContact: true,
      emergencyPhone: true,
      bloodGroup: true,
      specialNeeds: true,
      guardianName: true,
      guardianPhone: true,
      primaryContactName: true,
      primaryContactPhone: true,
    };
  }
  return null;
};

const applyInstitutionGradeScope = (
  institutionType: 'PRIMARY_CBC' | 'SECONDARY' | 'TERTIARY',
  whereClause: any = {}
) => {
  if (institutionType === 'SECONDARY') {
    whereClause.OR = [
      { grade: { in: [...SECONDARY_GRADE_CODES] as any } },
      { grade: { startsWith: 'FORM' } }
    ];
    return whereClause;
  }
  whereClause.NOT = {
    ...(whereClause.NOT || {}),
    OR: [
      { grade: { in: [...SECONDARY_GRADE_CODES] as any } },
      { grade: { startsWith: 'FORM' } }
    ]
  };
  return whereClause;
};

/**
 * Shape of a one-time credential block in the create response. `tempPassword`
 * is plaintext and exists only in this response — it is never persisted or
 * retrievable afterwards.
 */
type PortalCredentialsPayload = {
  loginId: string | null;
  tempPassword: string;
  delivery: { delivered: boolean; channel: 'SMS' | 'EMAIL' | null; destination: string | null } | null;
};

/**
 * LearnerController handles learner operations in TrendScore.
 */

export class LearnerController {
  async getAllLearners(req: AuthRequest, res: Response) {
    const currentUserRole = req.user!.role;
    const currentUserId = req.user!.userId;
    const institutionType = getInstitutionType(req);
    const {
      grade,
      stream,
      status,
      gender,
      search,
      page = 1,
      limit = 50,
      academicYear,
      term,
      includeHistorical,
    } = req.query;
    const skip = (Number(page) - 1) * Number(limit);

    logger.info('📚 [LEARNER] getAllLearners called with filters:', {
      grade, stream, status, search, page, limit, academicYear, term, includeHistorical,
    });

    let whereClause: any = { archived: false, institutionType };
    whereClause = applyInstitutionGradeScope(institutionType, whereClause);
    if (gender && Object.values(Gender).includes(String(gender).toUpperCase() as Gender)) {
      whereClause.gender = String(gender).toUpperCase() as Gender;
    }
    if (currentUserRole === 'PARENT') {
      whereClause.id = { in: await parentAccessService.getAccessibleLearnerIds(currentUserId) };
    }
    if (currentUserRole === 'TEACHER') {
      whereClause.AND = [await getTeacherLearnerScope(currentUserId)];
    }

    // Historical academic views (e.g. the Full Assessment Matrix for a past
    // year/term) must resolve the learners who were assessed then — not the
    // learners sitting in that grade today. Promotion only updates
    // `learner.grade`; the assessment rows keep pointing at the same learner
    // ids, so we can anchor the cohort on those results.
    const wantsHistorical =
      String(includeHistorical).toLowerCase() === 'true' ||
      String(includeHistorical) === '1';

    let hasHistoricalResults = false;
    if (wantsHistorical && grade && String(grade).toLowerCase() !== 'all') {
      const year = Number(academicYear);
      const normalizedTerm = String(term || '').trim().toUpperCase().replace(/\s+/g, '_');
      if (Number.isFinite(year) && normalizedTerm) {
        const historicalResults = await prisma.summativeResult.findMany({
          where: {
            archived: false,
            test: {
              grade: String(grade).trim(),
              academicYear: year,
              term: normalizedTerm as any,
              archived: false,
            },
          },
          select: { learnerId: true },
          distinct: ['learnerId'],
        });
        let historicalIds = historicalResults.map((r) => r.learnerId);
        if (stream && String(stream).toLowerCase() !== 'all') {
          const historicalEnrollments = await prisma.classEnrollment.findMany({
            where: {
              class: {
                grade: { equals: String(grade).trim(), mode: 'insensitive' },
                academicYear: year,
                term: normalizedTerm as any,
                stream: { equals: String(stream).trim(), mode: 'insensitive' },
              },
            },
            select: { learnerId: true },
            distinct: ['learnerId'],
          });
          const historicalStreamIds = new Set(historicalEnrollments.map((enrollment) => enrollment.learnerId));
          historicalIds = historicalIds.filter((learnerId) => historicalStreamIds.has(learnerId));
        }
        if (historicalIds.length === 0) {
          return res.json({
            success: true,
            data: [],
            pagination: { total: 0, page: Number(page), limit: Number(limit), pages: 0 },
          });
        }
        whereClause.id = { in: historicalIds };
        hasHistoricalResults = true;
      }
    }
    if (!hasHistoricalResults && grade && String(grade).toLowerCase() !== 'all') {
      whereClause.grade = { equals: String(grade).trim(), mode: 'insensitive' };
    }
    if (stream && String(stream).toLowerCase() !== 'all' && !hasHistoricalResults) {
      whereClause.stream = { equals: String(stream).trim(), mode: 'insensitive' };
    }
    // In historical mode the cohort is anchored on assessment results, so a
    // `status: ACTIVE` filter must NOT reject learners who have since been
    // promoted out of the grade (they are still ACTIVE, just in the next grade).
    if (status && !hasHistoricalResults) {
      whereClause.status = String(status).toUpperCase() === 'INACTIVE'
        ? { not: LearnerStatus.ACTIVE }
        : String(status).toUpperCase() as LearnerStatus;
    }
    if (search) {
      whereClause.OR = [
        { firstName:       { contains: search as string, mode: 'insensitive' } },
        { lastName:        { contains: search as string, mode: 'insensitive' } },
        { middleName:      { contains: search as string, mode: 'insensitive' } },
        { admissionNumber: { contains: search as string, mode: 'insensitive' } },
        { upiNumber:       { contains: search as string, mode: 'insensitive' } },
      ];
    }
    if (status === 'DROPPED_OUT') delete whereClause.archived;
    const roleSelect = getLearnerReadSelect(currentUserRole);
    const learnerSelect = roleSelect || {
      id: true, firstName: true, lastName: true, middleName: true,
      admissionNumber: true, grade: true, stream: true, dateOfBirth: true,
      gender: true, parentId: true, status: true,
      primaryContactPhone: true, primaryContactName: true,
      primaryContactType: true, primaryContactEmail: true,
      guardianPhone: true, guardianName: true,
      isTransportStudent: true,
      createdBy: true,
      enrollments: {
        where: { active: true },
        select: { class: { select: { teacherId: true } } }
      },
      parent: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
    };

    try {
      const [learners, total] = await Promise.all([
        prisma.learner.findMany({
          where: whereClause,
          select: learnerSelect,
          // Newest / most recently edited first — an admitted or edited learner
          // must sit at the top of the register (product rule, see recencyOrder.util).
          orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }, { grade: 'asc' }, { stream: 'asc' }, { lastName: 'asc' }, { firstName: 'asc' }],
          skip, take: Number(limit),
        }),
        prisma.learner.count({ where: whereClause }),
      ]);

      logger.info('📚 [LEARNER] Query results:', {
        learnersCount: learners.length,
        total,
        whereClause,
        uniqueStreams: Array.from(new Set(learners.map(l => l.stream))),
        sampleLearners: learners.slice(0, 3).map(l => ({ id: l.id, name: `${l.firstName} ${l.lastName}`, stream: l.stream }))
      });

      res.json({ success: true, data: learners, pagination: { total, page: Number(page), limit: Number(limit), pages: Math.ceil(total / Number(limit)) } });
    } catch (error: any) {
      logger.error('❌ [LEARNER] getAllLearners failed:', {
        code: error.code,
        message: error.message,
        meta: error.meta,
        where: whereClause
      });

      if (error.code === 'P2022') {
        throw new ApiError(500, `Database Schema Mismatch: The column '${error.meta?.column}' is missing in learners table. Please run migrations.`);
      }

      throw new ApiError(500, 'Server error fetching learners: ' + error.message);
    }
  }

  async getLearnerStats(req: AuthRequest, res: Response) {
    const institutionType = getInstitutionType(req);
    const { grade, stream, status, search } = req.query;
    let whereClause: any = applyInstitutionGradeScope(institutionType, { archived: false, institutionType });
    // Mirror getAllLearners' filters so the KPI cards reflect whatever the
    // learner list is currently filtered to, instead of always showing the
    // unfiltered institution-wide totals.
    if (grade && String(grade).toLowerCase() !== 'all') whereClause.grade = String(grade);
    if (stream && String(stream).toLowerCase() !== 'all') {
      whereClause.stream = { equals: String(stream).trim(), mode: 'insensitive' };
    }
    if (status && String(status).toLowerCase() !== 'all') {
      whereClause.status = String(status).toUpperCase() as LearnerStatus;
    }
    if (search) {
      whereClause.OR = [
        { firstName:       { contains: search as string, mode: 'insensitive' } },
        { lastName:        { contains: search as string, mode: 'insensitive' } },
        { middleName:      { contains: search as string, mode: 'insensitive' } },
        { admissionNumber: { contains: search as string, mode: 'insensitive' } },
        { upiNumber:       { contains: search as string, mode: 'insensitive' } },
      ];
    }
    try {
      const [statusCounts, gradeCounts, genderCounts, total, active] = await Promise.all([
        prisma.learner.groupBy({ by: ['status'], _count: true, where: whereClause }),
        prisma.learner.groupBy({ by: ['grade'],  _count: true, where: { ...whereClause, status: 'ACTIVE' } }),
        prisma.learner.groupBy({ by: ['gender'], _count: true, where: { ...whereClause, status: 'ACTIVE' } }),
        prisma.learner.count({ where: whereClause }),
        prisma.learner.count({ where: { ...whereClause, status: 'ACTIVE' } }),
      ]);

      res.json({
        success: true,
        data: {
          total,
          active,
          appliedFilters: {
            grade: grade ? String(grade).trim() : 'all',
            stream: stream ? String(stream).trim() : 'all',
            status: status ? String(status).trim() : 'all',
            search: search ? String(search) : '',
          },
          byStatus: statusCounts.reduce((a, i) => { a[i.status] = i._count; return a; }, {} as any),
          byGrade:  gradeCounts.reduce((a, i)  => { a[i.grade]  = i._count; return a; }, {} as any),
          byGender: genderCounts.reduce((a, i) => { a[i.gender] = i._count; return a; }, {} as any),
        },
      });
    } catch (error: any) {
      logger.error('❌ [LEARNER] getLearnerStats failed:', {
        code: error.code,
        message: error.message,
        meta: error.meta
      });

      if (error.code === 'P2022') {
        throw new ApiError(500, `Database Schema Mismatch: The column '${error.meta?.column}' is missing in learners table. Please run migrations.`);
      }

      throw new ApiError(500, 'Server error fetching learner statistics: ' + error.message);
    }
  }

  /**
   * Archived learners — soft-deleted records (archived = true).
   * Excluded from every other learner listing by default, so the only way
   * back to them is this endpoint (or a direct restore call).
   */
  async getArchivedLearners(req: AuthRequest, res: Response) {
    const institutionType = getInstitutionType(req);
    const { search, page = 1, limit = 50 } = req.query;
    const skip = (Number(page) - 1) * Number(limit);

    const whereClause: any = { archived: true, institutionType };
    if (req.user!.role === 'TEACHER') {
      whereClause.AND = [await getTeacherLearnerScope(req.user!.userId)];
    }
    if (search) {
      whereClause.OR = [
        { firstName:       { contains: search as string, mode: 'insensitive' } },
        { lastName:        { contains: search as string, mode: 'insensitive' } },
        { middleName:      { contains: search as string, mode: 'insensitive' } },
        { admissionNumber: { contains: search as string, mode: 'insensitive' } },
      ];
    }

    const includeGuardianContact = canViewGuardianContact(req.user);
    const [learners, total] = await Promise.all([
      prisma.learner.findMany({
        where: whereClause,
        select: {
          id: true, firstName: true, lastName: true, middleName: true,
          admissionNumber: true, grade: true, stream: true, status: true,
          photoUrl: true, gender: true, admissionDate: true,
          exitDate: true, exitReason: true,
          archivedAt: true, archivedBy: true, createdAt: true,
          ...(includeGuardianContact ? {
            guardianName: true, guardianPhone: true,
            primaryContactName: true, primaryContactPhone: true,
          } : {}),
        },
        // Most recently archived first, then alphabetical for ties.
        orderBy: [{ archivedAt: 'desc' }, { updatedAt: 'desc' }, { lastName: 'asc' }],
        skip, take: Number(limit),
      }),
      prisma.learner.count({ where: whereClause }),
    ]);

    res.json({
      success: true,
      data: learners,
      pagination: { total, page: Number(page), limit: Number(limit), pages: Math.ceil(total / Number(limit)) },
    });
  }

  /**
   * Graduates Registry — learners who completed their final grade.
   *
   * When a learner is promoted past their last grade (PLAYGROUP → … → GRADE_9
   * for CBC, GRADE_12 for secondary) the promotion writes status = GRADUATED
   * and stamps graduationYear with the destination academic year. They leave
   * the active register, so this endpoint is where they stay visible.
   *
   * Records are grouped by cohort ("Class of 2026"). The cohort is read from
   * graduationYear; for older records graduated before the column existed we
   * fall back to the exitDate calendar year so nobody silently disappears.
   */
  async getGraduates(req: AuthRequest, res: Response) {
    const institutionType = getInstitutionType(req);
    const { search, cohort, page = 1, limit = 50 } = req.query;
    const skip = (Number(page) - 1) * Number(limit);

    const whereClause: any = {
      archived: false,
      status: 'GRADUATED',
      institutionType,
    };
    if (req.user!.role === 'TEACHER') {
      whereClause.AND = [await getTeacherLearnerScope(req.user!.userId)];
    }

    if (search) {
      whereClause.OR = [
        { firstName:       { contains: search as string, mode: 'insensitive' } },
        { lastName:        { contains: search as string, mode: 'insensitive' } },
        { middleName:      { contains: search as string, mode: 'insensitive' } },
        { admissionNumber: { contains: search as string, mode: 'insensitive' } },
      ];
    }

    const includeGuardianContact = canViewGuardianContact(req.user);
    // Fetch the whole graduated population once — it is small (one cohort per
    // year) and we need it in full to build the cohort rail and the counts.
    const allGraduates = await prisma.learner.findMany({
      where: whereClause,
      select: {
        id: true, firstName: true, lastName: true, middleName: true,
        admissionNumber: true, grade: true, stream: true, status: true,
        photoUrl: true, gender: true, admissionDate: true, dateOfBirth: true,
        exitDate: true, exitReason: true, graduationYear: true,
        ...(includeGuardianContact ? {
          guardianName: true, guardianPhone: true, guardianEmail: true,
          primaryContactName: true, primaryContactPhone: true,
        } : {}),
        createdAt: true,
      },
      orderBy: [{ graduationYear: 'desc' }, { lastName: 'asc' }, { firstName: 'asc' }],
    });

    // Attach the effective cohort to each row. Prefer the stamped year;
    // fall back to the exitDate calendar year for legacy rows.
    const decorated = allGraduates.map((learner: any) => ({
      ...learner,
      cohort: learner.graduationYear ?? (learner.exitDate ? new Date(learner.exitDate).getFullYear() : null),
    }));

    // Cohort rail: every year that has at least one graduate, newest first.
    const cohortMap = new Map<number, number>();
    decorated.forEach((learner: any) => {
      if (learner.cohort) cohortMap.set(learner.cohort, (cohortMap.get(learner.cohort) || 0) + 1);
    });
    const cohorts = Array.from(cohortMap.entries())
      .map(([year, count]) => ({ year, count }))
      .sort((a, b) => b.year - a.year);

    // Optional cohort filter (the rail) — "all" or blank means every cohort.
    const requestedCohort = cohort && String(cohort).toLowerCase() !== 'all' ? Number(cohort) : null;
    const filtered = requestedCohort
      ? decorated.filter((learner: any) => learner.cohort === requestedCohort)
      : decorated;

    const total = filtered.length;
    const pageRows = filtered.slice(skip, skip + Number(limit));

    res.json({
      success: true,
      data: pageRows,
      cohorts,
      pagination: { total, page: Number(page), limit: Number(limit), pages: Math.ceil(total / Number(limit)) || 1 },
    });
  }

  /**
   * Pending enrollments — ACTIVE learners with no active class enrollment.
   * A learner is "pending" the moment they are registered but not yet placed
   * in a class, so the registry team can finish the placement.
   */
  async getPendingEnrollments(req: AuthRequest, res: Response) {
    const institutionType = getInstitutionType(req);
    const { search, grade, page = 1, limit = 50 } = req.query;
    const skip = (Number(page) - 1) * Number(limit);

    const whereClause: any = {
      archived: false,
      status: 'ACTIVE',
      institutionType,
      enrollments: { none: { active: true, archived: false } },
    };
    if (req.user!.role === 'TEACHER') {
      whereClause.AND = [...(whereClause.AND || []), await getTeacherLearnerScope(req.user!.userId)];
    }
    if (grade && String(grade).toLowerCase() !== 'all') {
      whereClause.grade = { equals: String(grade).trim(), mode: 'insensitive' };
    }
    if (search) {
      whereClause.AND = [
        ...(whereClause.AND || []),
        {
          OR: [
            { firstName:       { contains: search as string, mode: 'insensitive' } },
            { lastName:        { contains: search as string, mode: 'insensitive' } },
            { middleName:      { contains: search as string, mode: 'insensitive' } },
            { admissionNumber: { contains: search as string, mode: 'insensitive' } },
          ],
        },
      ];
    }

    const includeGuardianContact = canViewGuardianContact(req.user);
    const [learners, total] = await Promise.all([
      prisma.learner.findMany({
        where: whereClause,
        select: {
          id: true, firstName: true, lastName: true, middleName: true,
          admissionNumber: true, grade: true, stream: true, status: true,
          photoUrl: true, gender: true, admissionDate: true,
          ...(includeGuardianContact ? {
            guardianName: true, guardianPhone: true,
            primaryContactName: true, primaryContactPhone: true,
          } : {}),
        },
        // Pending applications: most recently submitted / edited first.
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }, { grade: 'asc' }, { lastName: 'asc' }, { firstName: 'asc' }],
        skip, take: Number(limit),
      }),
      prisma.learner.count({ where: whereClause }),
    ]);

    res.json({
      success: true,
      data: learners,
      pagination: { total, page: Number(page), limit: Number(limit), pages: Math.ceil(total / Number(limit)) },
    });
  }

  /**
   * Declined applications — learners whose admission was refused.
   *
   * The registry does not keep a dedicated "application" table: a declined
   * application is a learner record parked with status SUSPENDED (held back
   * from the register) or DROPPED_OUT (refused), with the staff note kept in
   * exitReason. Only records that actually carry a decline reason count, so
   * genuine transfers and graduations are not swept into this list.
   */
  async getDeclinedApplications(req: AuthRequest, res: Response) {
    const institutionType = getInstitutionType(req);
    const { search, page = 1, limit = 50 } = req.query;
    const skip = (Number(page) - 1) * Number(limit);

    const whereClause: any = {
      archived: false,
      institutionType,
      status: { in: ['SUSPENDED', 'DROPPED_OUT'] },
      NOT: { exitReason: null },
    };
    if (req.user!.role === 'TEACHER') {
      whereClause.AND = [...(whereClause.AND || []), await getTeacherLearnerScope(req.user!.userId)];
    }
    if (search) {
      whereClause.AND = [
        ...(whereClause.AND || []),
        {
          OR: [
            { firstName:       { contains: search as string, mode: 'insensitive' } },
            { lastName:        { contains: search as string, mode: 'insensitive' } },
            { middleName:      { contains: search as string, mode: 'insensitive' } },
            { admissionNumber: { contains: search as string, mode: 'insensitive' } },
            { exitReason:      { contains: search as string, mode: 'insensitive' } },
          ],
        },
      ];
    }

    const includeGuardianContact = canViewGuardianContact(req.user);
    const [learners, total] = await Promise.all([
      prisma.learner.findMany({
        where: whereClause,
        select: {
          id: true, firstName: true, lastName: true, middleName: true,
          admissionNumber: true, grade: true, stream: true, status: true,
          photoUrl: true, gender: true, admissionDate: true,
          exitDate: true, exitReason: true,
          ...(includeGuardianContact ? {
            guardianName: true, guardianPhone: true,
            primaryContactName: true, primaryContactPhone: true,
          } : {}),
          createdAt: true,
        },
        orderBy: [{ updatedAt: 'desc' }],
        skip, take: Number(limit),
      }),
      prisma.learner.count({ where: whereClause }),
    ]);

    res.json({
      success: true,
      data: learners,
      pagination: { total, page: Number(page), limit: Number(limit), pages: Math.ceil(total / Number(limit)) },
    });
  }

  /**
   * Restore an archived learner back onto the active register.
   */
  async restoreArchivedLearner(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const institutionType = getInstitutionType(req);
    const restored = await learnerLifecycleService.restoreLearner({
      learnerId: id,
      institutionType,
      actorId: req.user!.userId,
    });
    res.json({ success: true, message: 'Learner restored to the active register', data: restored });
  }

  /**
   * Reinstate a declined application back onto the active register.
   *
   * The generic learner update contract treats exitReason as an optional
   * string, so it cannot be nulled out through that path. Reinstatement has
   * to clear the decline note outright, so it gets its own endpoint rather
   * than leaving a stale "declined" reason attached to an active student.
   */
  async reinstateDeclinedApplication(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const institutionType = getInstitutionType(req);
    const reinstated = await learnerLifecycleService.reinstateApplication({
      learnerId: id,
      institutionType,
      actorId: req.user!.userId,
    });
    res.json({ success: true, message: 'Application reinstated on the active register', data: reinstated });
  }

  async getLearnerById(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const institutionType = getInstitutionType(req);
    const roleSelect = getLearnerReadSelect(req.user!.role);
    const learner = await prisma.learner.findFirst({
      where: { id, institutionType },
      ...(roleSelect
        ? { select: roleSelect }
        : { include: { parent: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } } }),
    } as any);
    if (!learner) throw new ApiError(404, 'Learner not found');
    if (req.user!.role === 'TEACHER') {
      await assertLearnerRecordAccess(req.user, id, ['TEACHER']);
    }
    if (req.user!.role === 'PARENT' && !(await parentAccessService.canAccessLearner(req.user!.userId, id))) {
      throw new ApiError(403, 'You can only access your own children');
    }
    res.json({ success: true, data: learner });
  }

  async getLearnerByAdmissionNumber(req: AuthRequest, res: Response) {
    const institutionType = getInstitutionType(req);
    const roleSelect = getLearnerReadSelect(req.user!.role);
    const learner = await prisma.learner.findFirst({
      where: { admissionNumber: req.params.admissionNumber, institutionType },
      ...(roleSelect
        ? { select: roleSelect }
        : { include: { parent: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } } }),
    } as any);
    if (!learner) throw new ApiError(404, 'Learner not found');
    if (req.user!.role === 'TEACHER') {
      await assertLearnerRecordAccess(req.user, (learner as any).id, ['TEACHER']);
    }
    res.json({ success: true, data: learner });
  }

  async createLearner(req: AuthRequest, res: Response) {
    const currentUserId = req.user!.userId;
    const institutionType = getInstitutionType(req);
    let {
      admissionNumber, firstName, lastName, middleName, dateOfBirth, gender, grade, stream,
      parentId, guardianName, guardianPhone, guardianEmail, medicalConditions, allergies,
      emergencyContact, emergencyPhone, bloodGroup, address, county, subCounty, previousSchool,
      religion, nationality, specialNeeds, isTransportStudent, photo, fatherName, fatherPhone, fatherEmail, fatherDeceased,
      motherName, motherPhone, motherEmail, motherDeceased, guardianRelation,
      primaryContactType, primaryContactName, primaryContactPhone, primaryContactEmail,
      generateInvoice, isScholarshipStudent, scholarshipType, scholarshipAmount, upiNumber,
    } = req.body;
    const birthEntryNumber = String(upiNumber || '').trim() || undefined;

    const scholarshipSelected = isScholarshipStudent === true || isScholarshipStudent === 'true';
    const hasScholarshipInput =
      scholarshipSelected ||
      (scholarshipType !== undefined && scholarshipType !== null && String(scholarshipType).trim() !== '') ||
      (scholarshipAmount !== undefined && scholarshipAmount !== null && String(scholarshipAmount).trim() !== '');
    if (hasScholarshipInput && !canManageScholarships(req.user)) {
      throw new ApiError(403, 'Only school administrators or accountants can set scholarship fields').withCode('ROLE_FORBIDDEN');
    }

    const defaultStream = await prisma.stream.findFirst({
      where: { active: true, archived: false, isDefault: true },
      select: { name: true },
    });
    const resolvedStream = String(stream || defaultStream?.name || '').trim();
    if (!resolvedStream) {
      throw new ApiError(400, 'Stream is required. Configure streams and select a default before adding learners.');
    }

    const admissionNumberWasProvided = Boolean(String(admissionNumber || '').trim());
    if (!admissionNumberWasProvided) {
      try {
        admissionNumber = await generateAdmissionNumber(resolvedStream, new Date().getFullYear());
      } catch (error: any) {
        if (String(error?.message || '').includes('MANUAL')) {
          throw new ApiError(400, 'Admission number is required when numbering mode is MANUAL.');
        }
        throw new ApiError(500, 'Could not generate admission number: ' + error.message);
      }
    } else {
      admissionNumber = String(admissionNumber).trim();
    }
    if (!firstName || !lastName || !dateOfBirth || !gender || !grade) {
      throw new ApiError(400, 'Missing required fields');
    }
    const configuredStream = await prisma.stream.findFirst({
      where: { name: resolvedStream, active: true, archived: false },
      select: { id: true },
    });
    if (!configuredStream) throw new ApiError(400, `Stream "${resolvedStream}" is not an active configured stream.`);
    const matchingClass = await prisma.class.findFirst({
      where: { grade: String(grade), stream: resolvedStream, institutionType, active: true, archived: false },
      select: { id: true },
    });
    if (!matchingClass) throw new ApiError(400, 'Create the matching active class before adding learners.');
    if (req.user!.role === 'TEACHER') {
      await assertTeacherClassAccess(req.user, matchingClass.id);
    }
    const existing = await prisma.learner.findUnique({ where: { admissionNumber } });
    if (existing) {
      throw new ApiError(
        409,
        `A learner with admission number ${admissionNumber} already exists. Open the existing learner and use Edit instead.`
      );
    }

    if (birthEntryNumber) {
      const sameBirthEntry = await prisma.learner.findUnique({ where: { upiNumber: birthEntryNumber } });
      if (sameBirthEntry) {
        throw new ApiError(409, `Birth Entry Number ${birthEntryNumber} already belongs to admission number ${sameBirthEntry.admissionNumber}.`);
      }
    }

    try {
      // ── Automatic Parent Account Registration ────────────────────────────────
      // Credentials for a newly created parent account are captured here and
      // surfaced once in the 201 response. Without this, a bounced SMS leaves
      // the parent with a portal account nobody can sign into.
      let parentCredentials: ParentAccountCredentials | null = null;
      if (!parentId) {
        const pPhone = guardianPhone || primaryContactPhone;
        const pName  = guardianName  || primaryContactName || 'Parent';

        if (pPhone) {
          const parent = await parentService.getOrCreateParent({
            phone: pPhone,
            name: pName
          });
          if (parent) {
            parentId = parent.id;
            parentCredentials =
              (parent as ParentWithCredentials)[PARENT_CREDENTIALS] ?? null;
          }
        }
      }

      let finalPhotoUrl: string | undefined = undefined;
      if (photo && photo.startsWith('data:image')) {
        const cloudName = process.env.CLOUDINARY_URL || process.env.CLOUDINARY_CLOUD_NAME;
        if (cloudName) {
          try {
            const result = await cloudinary.uploader.upload(photo, { folder: `${PRODUCT_STORAGE_PREFIX}/photos` });
            finalPhotoUrl = result.secure_url;
          } catch (uploadErr: any) {
            logger.warn('Cloudinary upload failed, skipping photo:', uploadErr.message);
          }
        } else {
          logger.warn('[createLearner] Cloudinary not configured, photo skipped.');
        }
      }

      const normalizedScholarshipType = scholarshipSelected
        ? (scholarshipType === 'PARTIAL' ? 'PARTIAL' : 'FULL')
        : null;
      const normalizedScholarshipAmount = scholarshipSelected && normalizedScholarshipType === 'PARTIAL' && scholarshipAmount !== undefined && scholarshipAmount !== null && scholarshipAmount !== ''
        ? Number(scholarshipAmount)
        : null;

      const buildLearnerCreateData = (admNo: string, includeScholarshipFields: boolean) => ({
        admissionNumber: admNo, firstName, lastName, middleName,
        upiNumber: birthEntryNumber,
        dateOfBirth: new Date(dateOfBirth), gender: gender as Gender, grade: String(grade) as any,
        institutionType,
        stream: resolvedStream, guardianName, guardianPhone, guardianEmail,
        medicalConditions, allergies, emergencyContact, emergencyPhone, bloodGroup,
        address, county, subCounty, previousSchool, religion, nationality, specialNeeds,
        isTransportStudent: isTransportStudent === true || isTransportStudent === 'true',
        ...(includeScholarshipFields ? {
          isScholarshipStudent: scholarshipSelected,
          scholarshipType: normalizedScholarshipType,
          scholarshipAmount: normalizedScholarshipAmount,
        } : {}),
        photoUrl: finalPhotoUrl,
        fatherName, fatherPhone, fatherEmail, fatherDeceased: fatherDeceased || false,
        motherName, motherPhone, motherEmail, motherDeceased: motherDeceased || false,
        guardianRelation, primaryContactType, primaryContactName, primaryContactPhone, primaryContactEmail,
        parent: parentId ? { connect: { id: parentId } } : undefined,
        status: LearnerStatus.ACTIVE, createdBy: currentUserId,
      });

      const isScholarshipFieldError = (err: any) => {
        const msg = String(err?.message || '');
        return (
          msg.includes('isScholarshipStudent') ||
          msg.includes('scholarshipType') ||
          msg.includes('scholarshipAmount')
        );
      };

      let learner;
      try {
        learner = await prisma.learner.create({
          data: buildLearnerCreateData(admissionNumber, true),
          include: { parent: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } },
        });
      } catch (createErr: any) {
        if (isScholarshipFieldError(createErr)) {
          logger.warn('[createLearner] Scholarship fields not supported by runtime Prisma client/schema; retrying create without scholarship columns');
          learner = await prisma.learner.create({
            data: buildLearnerCreateData(admissionNumber, false),
            include: { parent: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } },
          });
        } else if (createErr?.code === 'P2002') {
          if (admissionNumberWasProvided) {
            throw new ApiError(
              409,
              `A learner with admission number ${admissionNumber} already exists. Open the existing learner and use Edit instead.`
            );
          }
          // Last-line protection for race conditions: regenerate and retry once.
          const retryAdmissionNumber = await generateAdmissionNumber(resolvedStream, new Date().getFullYear());
          try {
            learner = await prisma.learner.create({
              data: buildLearnerCreateData(retryAdmissionNumber, true),
              include: { parent: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } },
            });
          } catch (retryErr: any) {
            if (!isScholarshipFieldError(retryErr)) throw retryErr;
            logger.warn('[createLearner] Scholarship fields not supported on duplicate-retry path; retrying without scholarship columns');
            learner = await prisma.learner.create({
              data: buildLearnerCreateData(retryAdmissionNumber, false),
              include: { parent: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } },
            });
          }
          admissionNumber = retryAdmissionNumber;
        } else {
          throw createErr;
        }
      }

      if (req.body.ageOverrideReason) {
        await auditService.logChange({
          userId: currentUserId,
          action: 'UPDATE',
          entityType: 'Learner',
          entityId: learner.id,
          field: 'ageRequirement',
          oldValue: 'minimum age not met',
          newValue: 'overridden',
          reason: String(req.body.ageOverrideReason),
        }).catch((auditError) => logger.error('Failed to record age override:', auditError));
      }

      if (primaryContactType && primaryContactPhone && primaryContactName) {
        const primaryParent = await parentService.syncPrimaryParentForLearner({
          learnerId: learner.id,
          admissionNumber,
          phone: primaryContactPhone,
          name: primaryContactName,
          email: primaryContactEmail,
          relationship: primaryContactType,
        });
        learner.parentId = primaryParent.id;
        learner.parent = {
          id: primaryParent.id,
          firstName: primaryParent.firstName,
          lastName: primaryParent.lastName,
          email: primaryParent.email,
          phone: primaryParent.phone,
        };
      }

      // ── Create student system user by default ────────────────────────────────
      let studentCredentials: PortalCredentialsPayload | null = null;
      try {
        const studentAccount = await ensureStudentAccountForLearner({
          learnerId: learner.id,
          admissionNumber,
          firstName,
          lastName,
          middleName: middleName || null,
          phone: null,
          // A student signs in by selecting their account after entering the
          // family's phone number, but has a separate password.  Send that
          // initial password to the responsible adult rather than storing the
          // shared phone on the student User record.
          deliveryChannels: {
            parentPhone: learner.parent?.phone ?? primaryContactPhone ?? null,
            guardianPhone: guardianPhone ?? fatherPhone ?? motherPhone ?? null,
            parentEmail:
              learner.parent?.email ??
              primaryContactEmail ??
              guardianEmail ??
              fatherEmail ??
              motherEmail ??
              null,
          },
        });
        if (studentAccount.created && studentAccount.tempPassword) {
          studentCredentials = {
            loginId: studentAccount.loginId,
            tempPassword: studentAccount.tempPassword,
            delivery: studentAccount.delivery,
          };
        }
      } catch (userError) {
        logger.error('Failed to create student system user:', userError);
      }
      await ensureLearnerClassEnrollment(learner);

      const shouldGenerateInvoice = generateInvoice !== false && generateInvoice !== 'false';

      // ── Generate Initial Fee Invoice ──────────────────────────────────────────
      let invoiceMessage = '';
      if (shouldGenerateInvoice) {
        try {
          const invResult = await feeService.generateInvoiceForLearner(learner.id);
          if (invResult.success) {
            if (invResult.created) {
              invoiceMessage = ` Invoice ${invResult.invoice.invoiceNumber} generated for ${invResult.invoice.term} ${invResult.invoice.academicYear}.`;
            } else {
              invoiceMessage = ' (Invoice already exists for this term).';
            }
          } else {
            invoiceMessage = ` (⚠️ Note: Fee invoice not generated: ${invResult.error})`;
          }
        } catch (e: any) {
          logger.error('Invoice generation failed:', e);
          invoiceMessage = ` (⚠️ Error: Automated invoice failed: ${e.message})`;
        }
      } else {
        invoiceMessage = ' (Automatic invoice disabled).';
      }

      // Admission is now saved. Send a bell alert without duplicating the
      // separate account-credential SMS delivery.
      void SchoolNotificationTriggerService.onLearnerAdmitted({
        learnerId: learner.id,
        learnerName: [learner.firstName, learner.lastName].filter(Boolean).join(' '),
        grade: String(learner.grade),
        parentUserId: learner.parentId,
        admissionNumber,
      });

      res.status(201).json({
        success: true,
        data: learner,
        message: `Learner created successfully.${invoiceMessage}`,
        // One-time only. Never returned by GET, never logged. The registrar
        // gets exactly one chance to hand these over, so a failed SMS does not
        // strand a portal account nobody can access.
        portalAccounts: {
          parent: parentCredentials,
          student: studentCredentials,
        },
      });
    } catch (createError: any) {
      logger.error('[createLearner] Full error:', createError);
      if (createError instanceof ApiError) throw createError;
      throw new ApiError(500, `Creation failed: ${createError.message || JSON.stringify(createError)}`);
    }
  }

  async updateLearner(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;
      const callerRole = req.user!.role;
      const callerId = req.user!.userId;

      const learner = await prisma.learner.findUnique({ where: { id } });
      if (!learner) throw new ApiError(404, 'Learner not found');

      // ── Parent guard: parents can only update their own children,
      //    and only the display name + photo fields.
      if (callerRole === 'PARENT') {
        if (!(await parentAccessService.canAccessLearner(callerId, id))) {
          throw new ApiError(403, 'You can only update your own child\'s profile');
        }
        const { firstName, lastName, photo } = req.body;
        const parentUpdateData: any = { updatedBy: callerId };
        if (firstName && String(firstName).trim().length >= 2) parentUpdateData.firstName = String(firstName).trim();
        if (lastName && String(lastName).trim().length >= 2) parentUpdateData.lastName = String(lastName).trim();
        if (photo) parentUpdateData.photoUrl = photo;
        if (Object.keys(parentUpdateData).length <= 1) {
          throw new ApiError(400, 'Provide at least one field: firstName, lastName, or photo');
        }
        const updated = await prisma.learner.update({
          where: { id },
          data: parentUpdateData,
          select: { id: true, firstName: true, lastName: true, photoUrl: true, grade: true, stream: true },
        });
        return res.json({ success: true, message: 'Profile updated successfully', data: updated });
      }

      // ── Non-parent update flow continues below ──
      if (!canManageScholarships(req.user)) {
        const nextScholarshipSelected = req.body.isScholarshipStudent !== undefined
          ? (req.body.isScholarshipStudent === true || req.body.isScholarshipStudent === 'true')
          : undefined;
        const nextScholarshipType = req.body.scholarshipType !== undefined
          ? (req.body.scholarshipType === '' || req.body.scholarshipType === null ? null : String(req.body.scholarshipType))
          : undefined;
        const nextScholarshipAmount = req.body.scholarshipAmount !== undefined
          ? (req.body.scholarshipAmount === '' || req.body.scholarshipAmount === null ? null : Number(req.body.scholarshipAmount))
          : undefined;

        const prevSelected = Boolean((learner as any).isScholarshipStudent);
        const prevType = (learner as any).scholarshipType ?? null;
        const prevAmount = (learner as any).scholarshipAmount != null ? Number((learner as any).scholarshipAmount) : null;

        const scholarshipChanged =
          (nextScholarshipSelected !== undefined && nextScholarshipSelected !== prevSelected) ||
          (nextScholarshipType !== undefined && nextScholarshipType !== prevType) ||
          (nextScholarshipAmount !== undefined && nextScholarshipAmount !== prevAmount);

        if (scholarshipChanged) {
          throw new ApiError(403, 'Only school administrators or accountants can modify scholarship fields').withCode('ROLE_FORBIDDEN');
        }
      }

      const allowedFields = [
        'firstName', 'lastName', 'middleName',
        'dateOfBirth', 'gender', 'grade', 'stream',
        'upiNumber',
        'parentId',
        'guardianName', 'guardianPhone', 'guardianEmail',
        'fatherName', 'fatherPhone', 'fatherEmail', 'fatherDeceased',
        'motherName', 'motherPhone', 'motherEmail', 'motherDeceased',
        'guardianRelation',
        'primaryContactType', 'primaryContactName', 'primaryContactPhone', 'primaryContactEmail',
        'medicalConditions', 'allergies', 'emergencyContact', 'emergencyPhone',
        'bloodGroup', 'address', 'county', 'subCounty',
        'previousSchool', 'religion', 'nationality', 'specialNeeds', 'isTransportStudent',
        'isScholarshipStudent', 'scholarshipType', 'scholarshipAmount',
        'status', 'exitDate', 'exitReason',
      ];

      const updateData: any = { updatedBy: req.user!.userId };
      const normalizeScalar = (value: unknown): string => {
        if (value === null || value === undefined) return '';
        return String(value).trim();
      };
      const normalizeDateOnly = (value: unknown): string => {
        if (!value) return '';
        const d = new Date(value as string | Date);
        if (Number.isNaN(d.getTime())) return '';
        return d.toISOString().slice(0, 10);
      };

      for (const field of allowedFields) {
        const val = req.body[field];
        if (val === undefined) continue;

        if (field === 'gender') { if (val && val !== '') updateData.gender = val as Gender; continue; }
        if (field === 'grade')  { if (val && val !== '') updateData.grade = String(val); continue; }
        if (field === 'status') { if (val && val !== '') updateData.status = val as LearnerStatus; continue; }

        if (field === 'fatherDeceased' || field === 'motherDeceased' || field === 'isTransportStudent' || field === 'isScholarshipStudent') {
          updateData[field] = val === true || val === 'true'; continue;
        }

        updateData[field] = val === '' ? null : val;
      }

      if (updateData.isScholarshipStudent === false) {
        updateData.scholarshipType = null;
        updateData.scholarshipAmount = null;
      } else if (updateData.scholarshipType === 'FULL') {
        updateData.scholarshipAmount = null;
      } else if (updateData.scholarshipAmount !== undefined && updateData.scholarshipAmount !== null && updateData.scholarshipAmount !== '') {
        updateData.scholarshipAmount = Number(updateData.scholarshipAmount);
      }

      // The contact explicitly marked primary is the authoritative parent.
      // Synchronization happens after the learner fields are saved so the
      // parent account, direct parentId, and family link cannot drift apart.
      const shouldSyncPrimaryParent = Boolean(
        req.body.primaryContactType &&
        req.body.primaryContactPhone &&
        req.body.primaryContactName
      );

      if (req.body.dateOfBirth && req.body.dateOfBirth !== '') updateData.dateOfBirth = new Date(req.body.dateOfBirth);
      if (req.body.dateOfAdmission && req.body.dateOfAdmission !== '') updateData.admissionDate = new Date(req.body.dateOfAdmission);
      if (req.body.exitDate && req.body.exitDate !== '') updateData.exitDate = new Date(req.body.exitDate);

      const sensitiveChanges: string[] = [];
      if (Object.prototype.hasOwnProperty.call(req.body, 'upiNumber')) {
        const oldVal = normalizeScalar(learner.upiNumber);
        const nextVal = normalizeScalar(req.body.upiNumber);
        if (oldVal !== nextVal) sensitiveChanges.push('UPI/NEMIS');
      }
      if (Object.prototype.hasOwnProperty.call(req.body, 'dateOfBirth')) {
        const oldVal = normalizeDateOnly(learner.dateOfBirth);
        const nextVal = normalizeDateOnly(req.body.dateOfBirth);
        if (oldVal !== nextVal) sensitiveChanges.push('Date of Birth');
      }
      if (Object.prototype.hasOwnProperty.call(req.body, 'grade')) {
        const oldVal = normalizeScalar(learner.grade);
        const nextVal = normalizeScalar(req.body.grade);
        if (oldVal !== nextVal) sensitiveChanges.push('Grade');
      }

      if (sensitiveChanges.length > 0) {
        const changeReason = normalizeScalar(req.body.changeReason);
        if (!changeReason || changeReason.length < 10) {
          throw new ApiError(
            400,
            `Reason for change is required (minimum 10 characters) when updating: ${sensitiveChanges.join(', ')}`
          ).withCode('VALIDATION_ERROR');
        }
      }

      if (req.body.photo && req.body.photo !== '') {
        let finalPhotoUrl = req.body.photo;
        if (req.body.photo.startsWith('data:image')) {
          const cloudName = process.env.CLOUDINARY_URL || process.env.CLOUDINARY_CLOUD_NAME;
          if (cloudName) {
            try {
              const result = await cloudinary.uploader.upload(req.body.photo, { folder: `${PRODUCT_STORAGE_PREFIX}/photos` });
              finalPhotoUrl = result.secure_url;
            } catch (uploadErr: any) {
              logger.warn('Cloudinary upload failed, keeping base64:', uploadErr.message);
            }
          }
        }
        updateData.photoUrl = finalPhotoUrl;
      }

      const updated = await prisma.learner.update({
        where: { id },
        data: updateData,
        include: { parent: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } },
      });

      if (shouldSyncPrimaryParent) {
        const parent = await parentService.syncPrimaryParentForLearner({
          learnerId: updated.id,
          admissionNumber: updated.admissionNumber,
          phone: String(updated.primaryContactPhone),
          name: String(updated.primaryContactName),
          email: updated.primaryContactEmail,
          relationship: updated.primaryContactType,
        });
        updated.parentId = parent.id;
        updated.parent = {
          id: parent.id,
          firstName: parent.firstName,
          lastName: parent.lastName,
          email: parent.email,
          phone: parent.phone,
        };
      }

      if (sensitiveChanges.length > 0) {
        const reason = normalizeScalar(req.body.changeReason);
        const auditEntries: Array<{ field: string; oldValue: string; newValue: string }> = [];

        const oldUpi = normalizeScalar(learner.upiNumber);
        const newUpi = normalizeScalar(updated.upiNumber);
        if (oldUpi !== newUpi) {
          auditEntries.push({ field: 'upiNumber', oldValue: oldUpi, newValue: newUpi });
        }

        const oldDob = normalizeDateOnly(learner.dateOfBirth);
        const newDob = normalizeDateOnly(updated.dateOfBirth);
        if (oldDob !== newDob) {
          auditEntries.push({ field: 'dateOfBirth', oldValue: oldDob, newValue: newDob });
        }

        const oldGrade = normalizeScalar(learner.grade);
        const newGrade = normalizeScalar(updated.grade);
        if (oldGrade !== newGrade) {
          auditEntries.push({ field: 'grade', oldValue: oldGrade, newValue: newGrade });
        }

        await Promise.all(
          auditEntries.map((entry) =>
            auditService.logChange({
              entityType: 'learner',
              entityId: updated.id,
              action: 'UPDATE',
              userId: req.user!.userId,
              field: entry.field,
              oldValue: entry.oldValue,
              newValue: entry.newValue,
              reason,
            })
          )
        );
      }

      // Keep student portal account in sync (or disable if learner is no longer ACTIVE).
      try {
        if (updated.archived || updated.status !== 'ACTIVE') {
          await disableStudentAccountsForLearners([updated.id]);
        } else {
          await ensureStudentAccountForLearner({
            learnerId: updated.id,
            admissionNumber: updated.admissionNumber,
            firstName: updated.firstName,
            lastName: updated.lastName,
            middleName: updated.middleName || null,
            phone: null,
            deliveryChannels: {
              parentPhone: updated.parent?.phone ?? updated.primaryContactPhone ?? null,
              guardianPhone:
                updated.guardianPhone ??
                updated.fatherPhone ??
                updated.motherPhone ??
                null,
              parentEmail:
                updated.parent?.email ??
                updated.primaryContactEmail ??
                updated.guardianEmail ??
                updated.fatherEmail ??
                updated.motherEmail ??
                null,
            },
          });
        }
      } catch (userError) {
        logger.error('Failed to sync student system user:', userError);
      }
      await ensureLearnerClassEnrollment(updated);

      res.json({ success: true, data: updated });
    } catch (error: any) {
      logger.error('[updateLearner] error:', error?.message || error);
      if (error instanceof ApiError) throw error;
      if (error?.code === 'P2002') throw new ApiError(409, 'A learner with that admission number already exists.');
      throw new ApiError(500, error?.message || 'Failed to update learner');
    }
  }

  async deleteLearner(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const { permanent = false } = req.query;
    await disableStudentAccountsForLearners([id]);
    if (permanent === 'true' && req.user!.role === 'SUPER_ADMIN') {
      await prisma.learner.delete({ where: { id } });
      return res.json({ success: true, message: 'Permanently deleted' });
    }
    await prisma.learner.update({ where: { id }, data: { archived: true, archivedAt: new Date(), archivedBy: req.user!.userId, status: 'DROPPED_OUT', exitDate: new Date() } });
    // The learner has just left the active roll: take their open invoices out
    // of active fee reporting and keep only what they already owed.
    await retireInactiveLearnerInvoices([id], { userId: req.user!.userId });
    res.json({ success: true, message: 'Learner archived' });
  }

  async bulkDeleteLearners(req: AuthRequest, res: Response) {
    const { ids, permanent = false } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      throw new ApiError(400, 'Array of learner IDs is required');
    }
    await disableStudentAccountsForLearners(ids);
    const isSuperAdmin = req.user!.role === 'SUPER_ADMIN';
    if (permanent && isSuperAdmin) {
      const result = await prisma.learner.deleteMany({ where: { id: { in: ids } } });
      return res.json({ success: true, count: result.count, message: `${result.count} learners permanently deleted` });
    }
    const result = await prisma.learner.updateMany({
      where: { id: { in: ids } },
      data: { archived: true, archivedAt: new Date(), archivedBy: req.user!.userId, status: 'DROPPED_OUT', exitDate: new Date() }
    });
    // Learners have just left the active roll: retire any open invoices so the
    // active fee reports stop including them, while retaining genuine arrears.
    await retireInactiveLearnerInvoices(ids, { userId: req.user!.userId });
    res.json({ success: true, count: result.count, message: `${result.count} learners deleted` });
  }

  async getLearnersByGrade(req: AuthRequest, res: Response) {
    const { grade } = req.params;
    const { stream, status = 'ACTIVE' } = req.query;
    const institutionType = getInstitutionType(req);
    const whereClause: any = {
        grade: String(grade),
        status: String(status).toUpperCase() as LearnerStatus,
        stream: stream ? (stream as string) : undefined,
        archived: false,
        institutionType,
    };
    if (req.user!.role === 'TEACHER') {
      whereClause.AND = [await getTeacherLearnerScope(req.user!.userId)];
    }
    const roleSelect = getLearnerReadSelect(req.user!.role);
    const learners = await prisma.learner.findMany({
      where: whereClause,
      ...(roleSelect
        ? { select: roleSelect }
        : { include: { parent: { select: { id: true, firstName: true, lastName: true, phone: true } } } }),
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    } as any);
    res.json({ success: true, data: learners, count: learners.length });
  }

  async uploadLearnerPhoto(req: AuthRequest, res: Response) {
    const updated = await prisma.learner.update({ where: { id: req.params.id }, data: { photoUrl: req.body.photoData, updatedBy: req.user!.userId } });
    res.json({ success: true, data: updated });
  }

  async deleteLearnerPhoto(req: AuthRequest, res: Response) {
    const updated = await prisma.learner.update({ where: { id: req.params.id }, data: { photoUrl: null, updatedBy: req.user!.userId } });
    res.json({ success: true, data: updated });
  }

  async getUpcomingBirthdays(_req: AuthRequest, res: Response) {
    const institutionType = getInstitutionType(_req);
    const whereClause: any = { status: 'ACTIVE', archived: false, institutionType };
    if (_req.user!.role === 'TEACHER') {
      whereClause.AND = [await getTeacherLearnerScope(_req.user!.userId)];
    } else if (_req.user!.role === 'PARENT') {
      whereClause.id = { in: await parentAccessService.getAccessibleLearnerIds(_req.user!.userId) };
    } else if (_req.user!.role === 'STUDENT') {
      whereClause.id = { in: await getStudentLearnerIds(_req.user!.userId) };
    }
    const activeLearners = await prisma.learner.findMany({
      where: whereClause,
      select: { id: true, firstName: true, lastName: true, dateOfBirth: true, grade: true, stream: true, admissionNumber: true },
    });
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const nextWeek = new Date(today); nextWeek.setDate(today.getDate() + 7);
    const DAY_MS = 86400000;
    const upcoming: Array<{
      id: string;
      name: string;
      firstName: string;
      lastName: string;
      grade: string;
      stream: string | null;
      admissionNumber: string;
      birthMonth: number;
      birthDay: number;
      daysUntil: number;
    }> = [];

    for (const learner of activeLearners) {
      if (!learner.dateOfBirth) continue;
      // Date-of-birth values are stored as UTC midnight dates, so read them in UTC.
      const dob = new Date(learner.dateOfBirth);
      const month = dob.getUTCMonth();
      const day = dob.getUTCDate();

      // Next occurrence: this year's birthday, or next year's once it has passed.
      // This is what makes late-December learners show up for early-January birthdays.
      let next = new Date(today.getFullYear(), month, day);
      if (next < today) next = new Date(today.getFullYear() + 1, month, day);
      if (next > nextWeek) continue;

      upcoming.push({
        id: learner.id,
        name: `${learner.firstName} ${learner.lastName}`,
        firstName: learner.firstName,
        lastName: learner.lastName,
        grade: learner.grade as string,
        stream: learner.stream ?? null,
        admissionNumber: learner.admissionNumber,
        // Day and month only: the full date of birth (and so the age) is not exposed here.
        birthMonth: month + 1,
        birthDay: day,
        daysUntil: Math.round((next.getTime() - today.getTime()) / DAY_MS),
      });
    }

    upcoming.sort((a, b) => a.daysUntil - b.daysUntil);
    res.json({ success: true, data: upcoming });
  }

  private async buildPromotionPreview(db: any, req: AuthRequest, input: any) {
    const learnerIds = Array.isArray(input.learnerIds) ? [...new Set(input.learnerIds.map(String))] : [];
    const targetGrade = String(input.targetGrade || input.nextGrade || '').trim().toUpperCase();
    const targetAcademicYear = Number(input.targetAcademicYear);
    const targetTerm = String(input.targetTerm || 'TERM_1').toUpperCase();
    const sourceGrade = String(input.sourceGrade || '').trim();
    const sourceStream = input.sourceStream && input.sourceStream !== 'all' ? String(input.sourceStream).trim() : null;
    const institutionType = getInstitutionType(req) as 'PRIMARY_CBC' | 'SECONDARY' | 'TERTIARY';

    if (!learnerIds.length) throw new ApiError(400, 'Select at least one learner to review.');
    if (learnerIds.length > 5000) throw new ApiError(400, 'Review learners in groups of 5,000 or fewer.');
    if (!sourceGrade) throw new ApiError(400, 'Choose the learners’ current grade.');
    if (!targetGrade) throw new ApiError(400, 'Choose a destination grade.');
    if (!Number.isInteger(targetAcademicYear) || targetAcademicYear < 2000 || targetAcademicYear > 2150) {
      throw new ApiError(400, 'Choose a valid destination academic year.');
    }
    if (!['TERM_1', 'TERM_2', 'TERM_3'].includes(targetTerm)) throw new ApiError(400, 'Choose a valid destination term.');

    const allowedGrades = institutionType === 'SECONDARY'
      ? ['GRADE_10', 'GRADE_11', 'GRADE_12', 'GRADUATED']
      : ['PLAYGROUP', 'PP1', 'PP2', 'GRADE_1', 'GRADE_2', 'GRADE_3', 'GRADE_4', 'GRADE_5', 'GRADE_6', 'GRADE_7', 'GRADE_8', 'GRADE_9', 'GRADUATED'];
    if (!allowedGrades.includes(targetGrade)) throw new ApiError(400, `Destination grade ${targetGrade} is not available for this school type.`);

    const learners = await db.learner.findMany({
      where: { id: { in: learnerIds }, archived: false, institutionType },
      select: { id: true, firstName: true, lastName: true, admissionNumber: true, grade: true, stream: true, status: true },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    });
    const foundIds = new Set(learners.map((learner: any) => learner.id));
    const missingIds = learnerIds.filter((id) => !foundIds.has(id));
    const activeClasses = targetGrade === 'GRADUATED' ? [] : await db.class.findMany({
      where: { grade: targetGrade, academicYear: targetAcademicYear, term: targetTerm, institutionType, active: true, archived: false },
      select: { id: true, name: true, grade: true, stream: true, capacity: true, _count: { select: { enrollments: { where: { active: true, archived: false } } } } },
    });
    const existingTargetEnrollments = activeClasses.length
      ? await db.classEnrollment.findMany({
        where: { learnerId: { in: learners.map((learner: any) => learner.id) }, classId: { in: activeClasses.map((classItem: any) => classItem.id) }, active: true, archived: false },
        select: { learnerId: true, classId: true },
      })
      : [];
    const alreadyPlaced = new Set(existingTargetEnrollments.map((enrollment: any) => `${enrollment.learnerId}:${enrollment.classId}`));
    const alreadyPlacedCounts = new Map<string, number>();
    existingTargetEnrollments.forEach((enrollment: any) => alreadyPlacedCounts.set(enrollment.classId, (alreadyPlacedCounts.get(enrollment.classId) || 0) + 1));
    const remainingSeats = new Map<string, number>(activeClasses.map((classItem: any) => [
      classItem.id,
      Math.max(0, Number(classItem.capacity || 0) - (Number(classItem._count?.enrollments || 0) - (alreadyPlacedCounts.get(classItem.id) || 0))),
    ] as [string, number]));

    const placements = learners.map((learner: any) => {
      let issue: string | null = null;
      let targetClass: any = null;
      if (learner.status !== 'ACTIVE') issue = `Learner status is ${learner.status.toLowerCase()}.`;
      else if (sourceGrade && learner.grade.toUpperCase() !== sourceGrade.toUpperCase()) issue = 'Learner is no longer in the selected source grade.';
      else if (sourceStream && String(learner.stream || '').toLowerCase() !== sourceStream.toLowerCase()) issue = 'Learner is no longer in the selected stream.';
      else if (targetGrade !== 'GRADUATED') {
        targetClass = activeClasses.find((candidate: any) => String(candidate.stream || '').toLowerCase() === String(learner.stream || '').toLowerCase());
        if (!targetClass) issue = `No active ${targetGrade} class for ${learner.stream || 'an unassigned stream'} in ${targetAcademicYear} ${targetTerm.replace('_', ' ')}.`;
        else if (!alreadyPlaced.has(`${learner.id}:${targetClass.id}`)) {
          const seats = remainingSeats.get(targetClass.id) || 0;
          if (seats <= 0) issue = `${targetClass.name} has no remaining places (capacity ${targetClass.capacity}).`;
          else remainingSeats.set(targetClass.id, seats - 1);
        }
      }
      return {
        id: learner.id,
        name: `${learner.firstName} ${learner.lastName}`.trim(),
        admissionNumber: learner.admissionNumber,
        sourceGrade: learner.grade,
        sourceStream: learner.stream,
        targetGrade: targetGrade === 'GRADUATED' ? learner.grade : targetGrade,
        targetStream: learner.stream,
        targetClassId: targetClass?.id ?? null,
        targetClassName: targetClass?.name ?? (targetGrade === 'GRADUATED' ? 'Graduate / leave school' : null),
        ready: !issue,
        issue,
      };
    });

    const blockers = [
      ...missingIds.map((id) => ({ id, name: id, issue: 'Learner record was not found in this school or is archived.' })),
      ...placements.filter((item: any) => !item.ready),
    ];
    return {
      destination: { grade: targetGrade, academicYear: targetAcademicYear, term: targetTerm },
      requestedCount: learnerIds.length,
      readyCount: placements.filter((item: any) => item.ready).length,
      blockerCount: blockers.length,
      graduationCount: targetGrade === 'GRADUATED' ? placements.filter((item: any) => item.ready).length : 0,
      placements,
      blockers,
    };
  }

  async previewPromotions(req: AuthRequest, res: Response) {
    const preview = await this.buildPromotionPreview(prisma, req, req.body);
    res.json({ success: true, data: preview });
  }

  /** Live readiness guidance for the Promotion page. Read-only. */
  async getPromotionReadiness(req: AuthRequest, res: Response) {
    const academicYear = Number(req.query.targetAcademicYear || new Date().getFullYear() + 1);
    const targetTerm = String(req.query.targetTerm || 'TERM_1').toUpperCase();
    if (!Number.isInteger(academicYear) || academicYear < 2000 || academicYear > 2150) {
      throw new ApiError(400, 'Choose a valid destination academic year.');
    }
    if (!['TERM_1', 'TERM_2', 'TERM_3'].includes(targetTerm)) {
      throw new ApiError(400, 'Choose a valid destination term.');
    }
    const readiness = await buildPromotionReadiness({
      institutionType: getInstitutionType(req) as 'PRIMARY_CBC' | 'SECONDARY',
      targetAcademicYear: academicYear,
      targetTerm: targetTerm as 'TERM_1' | 'TERM_2' | 'TERM_3',
    });
    res.json({ success: true, data: readiness });
  }

  /** Deactivate enrollments that still belong to non-active learners. */
  async cleanupStaleEnrollments(req: AuthRequest, res: Response) {
    const stale = await prisma.classEnrollment.findMany({
      where: { active: true, archived: false, learner: { status: { not: 'ACTIVE' } } },
      select: { id: true, learnerId: true, classId: true },
    });
    const userId = req.user!.userId;
    const reason = String(req.body?.reason || 'Promotion readiness cleanup');

    await prisma.$transaction(async (tx) => {
      if (stale.length) {
        await tx.classEnrollment.updateMany({
          where: { id: { in: stale.map((row) => row.id) } },
          data: { active: false },
        });
        for (const row of stale) {
          await tx.changeHistory.create({
            data: {
              entityType: 'ClassEnrollment',
              entityId: row.id,
              action: 'STALE_ENROLLMENT_CLEANUP',
              field: 'active',
              oldValue: 'true',
              newValue: 'false',
              changedBy: userId,
              reason: `${reason} (learner ${row.learnerId}, class ${row.classId})`,
            },
          });
        }
      }
    });

    res.json({
      success: true,
      message: stale.length
        ? `Cleared ${stale.length} stale active enrollment${stale.length === 1 ? '' : 's'}.`
        : 'No stale active enrollments were found.',
      data: { cleared: stale.length, enrollmentIds: stale.map((row) => row.id) },
    });
  }

  async promoteLearners(req: AuthRequest, res: Response) {
    const result = await prisma.$transaction(async (tx) => {
      const preview = await this.buildPromotionPreview(tx, req, req.body);
      if (preview.blockerCount > 0) {
        return { rejected: true as const, preview };
      }

      const userId = req.user!.userId;
      const targetGrade = preview.destination.grade;
      const learnerIds = preview.placements.map((placement: any) => placement.id);
      if (targetGrade === 'GRADUATED') {
        await tx.classEnrollment.updateMany({ where: { learnerId: { in: learnerIds }, active: true }, data: { active: false } });
        await tx.learner.updateMany({
          where: { id: { in: learnerIds } },
          // graduationYear is the cohort stamp the Graduates Registry groups on
          // ("Class of 2026"). It comes from the destination academic year the
          // promotion was made into, not from the wall-clock exit date.
          data: {
            status: 'GRADUATED',
            exitDate: new Date(),
            exitReason: 'Graduated',
            graduationYear: preview.destination.academicYear,
            updatedBy: userId,
          },
        });
        for (const placement of preview.placements as any[]) {
          await tx.changeHistory.create({
            data: {
              entityType: 'Learner',
              entityId: placement.id,
              action: 'BULK_GRADUATE_LEARNER',
              field: 'status',
              oldValue: 'ACTIVE',
              newValue: 'GRADUATED',
              changedBy: userId,
              reason: `${placement.name} (${placement.admissionNumber || 'no admission number'}) graduated for ${preview.destination.academicYear} ${preview.destination.term}`,
            },
          });
        }
        // Graduates are no longer on the active roll: their open invoices must
        // leave active fee reporting, keeping only a genuine carry-forward as
        // an inactive-student balance. Runs inside the promotion transaction so
        // an invoice can never be left dangling against an alumnus.
        await retireInactiveLearnerInvoices(learnerIds, {
          userId,
          reasonNote: `Graduation ${preview.destination.academicYear} ${preview.destination.term}: invoice moved to inactive-student balances.`,
        }, tx);
      } else {
        const placementsByClass = new Map<string, string[]>();
        for (const placement of preview.placements as any[]) {
          const learnersForClass = placementsByClass.get(placement.targetClassId) || [];
          learnersForClass.push(placement.id);
          placementsByClass.set(placement.targetClassId, learnersForClass);
        }
        for (const [classId, classLearnerIds] of placementsByClass) {
          await tx.classEnrollment.updateMany({
            where: { learnerId: { in: classLearnerIds }, active: true, classId: { not: classId } },
            data: { active: false },
          });
          await tx.classEnrollment.updateMany({
            where: { classId, learnerId: { in: classLearnerIds } },
            data: { active: true, archived: false, archivedAt: null, archivedBy: null },
          });
          await tx.classEnrollment.createMany({
            data: classLearnerIds.map((learnerId) => ({ classId, learnerId, active: true })),
            skipDuplicates: true,
          });
        }
        await tx.learner.updateMany({ where: { id: { in: learnerIds } }, data: { grade: targetGrade, updatedBy: userId } });
        for (const placement of preview.placements as any[]) {
          await tx.changeHistory.create({
            data: {
              entityType: 'Learner',
              entityId: placement.id,
              action: 'BULK_PROMOTE_LEARNER',
              field: 'grade',
              oldValue: placement.sourceGrade,
              newValue: targetGrade,
              changedBy: userId,
              reason: `${placement.name} (${placement.admissionNumber || 'no admission number'}) → ${placement.targetClassName || targetGrade}, ${preview.destination.academicYear} ${preview.destination.term}`,
            },
          });
        }
      }
      return { rejected: false as const, preview };
    });

    if (result.rejected) {
      res.status(409).json({
        success: false,
        message: 'Promotion was not applied. Resolve the class placement issues shown, then review again.',
        blockers: result.preview.blockers,
      });
      return;
    }

    if (result.preview.destination.grade === 'GRADUATED') {
      await disableStudentAccountsForLearners(result.preview.placements.map((placement: any) => placement.id));
    }

    res.json({
      success: true,
      message: result.preview.destination.grade === 'GRADUATED'
        ? `Graduated ${result.preview.readyCount} learners.`
        : `Promoted ${result.preview.readyCount} learners to ${result.preview.destination.grade} for ${result.preview.destination.academicYear}.`,
      data: {
        destination: result.preview.destination,
        promotedCount: result.preview.destination.grade === 'GRADUATED' ? 0 : result.preview.readyCount,
        graduatedCount: result.preview.destination.grade === 'GRADUATED' ? result.preview.readyCount : 0,
        learnerIds: result.preview.placements.map((placement: any) => placement.id),
        placements: result.preview.placements,
      },
    });
  }

  /**
   * POST /api/learners/bulk-move-stream
   * Moves the given learners to a different stream within their own grade
   * (e.g. Grade 4 Stream A → Grade 4 Stream B). Requires an active Class to
   * already exist for (learner.grade, targetStream) — learners whose grade
   * has no such class are reported back rather than silently left with a
   * stream field that doesn't match any real ClassEnrollment.
   */
  async bulkMoveStream(req: AuthRequest, res: Response) {
    const { learnerIds, targetStream } = req.body;
    const isTeacher = req.user!.role === 'TEACHER';
    const teacherScope = isTeacher ? await getTeacherLearnerScope(req.user!.userId) : undefined;
    const result = await learnerLifecycleService.moveStream({
      learnerIds,
      targetStream,
      actorId: req.user!.userId,
      isTeacher,
      teacherScope,
    });

    res.json({
      success: true,
      message: `Moved ${result.moved} of ${result.total} learner(s) to Stream ${String(targetStream || '').trim()}.`,
      data: {
        moved: result.moved,
        alreadyInStream: result.alreadyInStream,
        noMatchingClass: result.noMatchingClass,
      },
    });
  }

  /**
   * PATCH /api/learners/:id/parent-update
   * Allows a parent to update ONLY their own child's firstName, lastName, and photo.
   * Scoped to parent role — no EDIT_LEARNER permission required.
   */
  async parentUpdateLearner(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const parentId = req.user!.userId;

    // 1. Verify this learner belongs to the requesting parent
    const learner = await prisma.learner.findUnique({
      where: { id },
      select: { id: true, parentId: true, firstName: true, lastName: true },
    });

    if (!learner) {
      throw new ApiError(404, 'Learner not found');
    }

    if (!(await parentAccessService.canAccessLearner(parentId, id))) {
      throw new ApiError(403, 'You can only update your own child\'s profile');
    }

    // 2. Extract only the allowed fields — parents cannot change grade, class, etc.
    const { firstName, lastName, photo } = req.body;

    const updateData: Record<string, any> = { updatedBy: parentId };

    if (firstName && String(firstName).trim().length >= 2) {
      updateData.firstName = String(firstName).trim();
    }
    if (lastName && String(lastName).trim().length >= 2) {
      updateData.lastName = String(lastName).trim();
    }
    if (photo) {
      // photo is a base64 data URL — store as photoUrl
      updateData.photoUrl = photo;
    }

    if (Object.keys(updateData).length <= 1) {
      throw new ApiError(400, 'Provide at least one field to update: firstName, lastName, or photo');
    }

    const updated = await prisma.learner.update({
      where: { id },
      data: updateData,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        photoUrl: true,
        grade: true,
        stream: true,
      },
    });

    res.json({
      success: true,
      message: 'Profile updated successfully',
      data: updated,
    });
  }
}

export const learnerController = new LearnerController();
