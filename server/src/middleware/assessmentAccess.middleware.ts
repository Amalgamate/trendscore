/**
 * Assessment access guards
 *
 * Learner-scoped read access for assessment data. Staff reach assessment data
 * through role guards; parents, students and teachers are checked against the
 * specific learner so no one can read results that are not theirs.
 */

import { NextFunction, Response } from 'express';
import prisma from '../config/database';
import type { Role } from '../config/permissions';
import { ApiError } from '../utils/error.util';
import { hasAnyRole } from '../utils/roleNormalizer';
import { parentAccessService } from '../services/parent-access.service';
import { resolveStudentLearnerForUser } from '../services/student-account-link.service';
import { AuthRequest, requireRole } from './permissions.middleware';

/** Roles that can work with assessment data on the staff side. */
export const ASSESSMENT_STAFF_ROLES: Role[] = [
  'SUPER_ADMIN',
  'ADMIN',
  'HEAD_TEACHER',
  'DEPUTY_HEAD_TEACHER',
  'HEAD_OF_CURRICULUM',
  'TEACHER',
];

/** Staff roles that may read any learner's assessments (no class/subject scoping). */
const ASSESSMENT_LEADERSHIP_ROLES: Role[] = [
  'SUPER_ADMIN',
  'ADMIN',
  'HEAD_TEACHER',
  'DEPUTY_HEAD_TEACHER',
  'HEAD_OF_CURRICULUM',
];

/** Route guard: only staff roles may continue. */
export const requireAssessmentStaff = requireRole(ASSESSMENT_STAFF_ROLES);

/**
 * A teacher may read a learner's assessments when they are the class teacher
 * (or an assigned teacher) of the learner's active class, have a subject
 * assignment covering the learner's class or grade, or are scheduled to teach
 * the learner's class.
 */
async function teacherCanAccessLearner(teacherId: string, learnerId: string): Promise<boolean> {
  const learner = await prisma.learner.findUnique({
    where: { id: learnerId },
    select: { id: true, grade: true },
  });
  if (!learner) return false;

  const enrollments = await prisma.classEnrollment.findMany({
    where: { learnerId, active: true, archived: false },
    select: { classId: true },
  });
  const classIds = enrollments.map((enrollment) => enrollment.classId);

  const [classTeacherOf, subjectAssignments, scheduled] = await Promise.all([
    classIds.length
      ? prisma.class.findFirst({
          where: {
            id: { in: classIds },
            active: true,
            archived: false,
            OR: [{ teacherId }, { teacherAssignments: { some: { teacherId } } }],
          },
          select: { id: true },
        })
      : Promise.resolve(null),
    prisma.subjectAssignment.findMany({
      where: { teacherId, active: true, grade: learner.grade },
      select: { classId: true },
    }),
    classIds.length
      ? prisma.classSchedule.findFirst({
          where: { teacherId, active: true, classId: { in: classIds } },
          select: { id: true },
        })
      : Promise.resolve(null),
  ]);

  if (classTeacherOf || scheduled) return true;

  return subjectAssignments.some(
    (assignment) => !assignment.classId || classIds.includes(assignment.classId)
  );
}

/** True when the signed-in student account owns this learner record. */
async function studentOwnsLearner(userId: string, learnerId: string): Promise<boolean> {
  try {
    const learner = await resolveStudentLearnerForUser(userId);
    return learner.id === learnerId;
  } catch (error) {
    if (error instanceof ApiError) return false;
    throw error;
  }
}

/**
 * Guard for routes that read one learner's assessments.
 * - Leadership roles: any learner
 * - TEACHER: learners in their class, subject assignment or schedule
 * - PARENT: linked children only
 * - STUDENT: their own learner only
 * Everyone else, and a request with no learner id, is rejected.
 */
export const canViewLearnerAssessments = (paramName = 'learnerId') => {
  return async (req: AuthRequest, _res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.userId;
      if (!req.user || !userId) {
        return next(new ApiError(401, 'Authentication required').withCode('AUTH_REQUIRED'));
      }

      const learnerId = String(req.params?.[paramName] || '').trim();
      if (!learnerId) {
        return next(new ApiError(400, 'A learner is required').withCode('LEARNER_REQUIRED'));
      }

      if (hasAnyRole(req.user, ASSESSMENT_LEADERSHIP_ROLES)) return next();

      if (hasAnyRole(req.user, ['TEACHER']) && (await teacherCanAccessLearner(userId, learnerId))) {
        return next();
      }

      if (hasAnyRole(req.user, ['PARENT']) && (await parentAccessService.canAccessLearner(userId, learnerId))) {
        return next();
      }

      if (hasAnyRole(req.user, ['STUDENT']) && (await studentOwnsLearner(userId, learnerId))) {
        return next();
      }

      return next(
        new ApiError(403, 'You can only view assessments for your own learners')
          .withCode('ACCESS_DENIED')
      );
    } catch (error) {
      next(error);
    }
  };
};
