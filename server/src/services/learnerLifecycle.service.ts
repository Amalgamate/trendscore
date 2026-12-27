import { LearnerStatus, Prisma } from '@prisma/client';
import prisma from '../config/database';
import { ApiError } from '../utils/error.util';
import { auditService } from './audit.service';
import { disableStudentAccountsForLearners, ensureStudentAccountForLearner } from './studentAccount.service';
import logger from '../utils/logger';

type DbClient = Prisma.TransactionClient | typeof prisma;

const EXIT_STATUSES: ReadonlySet<LearnerStatus> = new Set([
  'TRANSFERRED_OUT',
  'DROPPED_OUT',
  'SUSPENDED',
  'GRADUATED',
]);

async function resolveCurrentAcademicYear(db: DbClient): Promise<number> {
  const activeConfig = await db.termConfig.findFirst({
    where: { isActive: true, archived: false },
    select: { academicYear: true },
  }).catch(() => null);
  return activeConfig?.academicYear || new Date().getFullYear();
}

/**
 * Enrolls an ACTIVE, non-archived learner into the matching active Class
 * for the current academic year (never jumping ahead to future-year classes).
 */
export async function ensureLearnerClassEnrollment(
  learner: {
    id: string;
    grade: string;
    stream?: string | null;
    institutionType: 'PRIMARY_CBC' | 'SECONDARY' | 'TERTIARY';
    status?: string | null;
    archived?: boolean | null;
  },
  db: DbClient = prisma
): Promise<void> {
  if (learner.archived || (learner.status && learner.status !== 'ACTIVE')) {
    return;
  }

  const currentYear = await resolveCurrentAcademicYear(db);
  const classCandidates = await db.class.findMany({
    where: {
      grade: learner.grade,
      institutionType: learner.institutionType,
      active: true,
      archived: false,
      academicYear: { lte: currentYear },
    },
    select: { id: true, stream: true, academicYear: true },
    orderBy: [{ academicYear: 'desc' }, { updatedAt: 'desc' }],
  });

  const targetClass = classCandidates.find((item) => item.stream === learner.stream);
  if (!targetClass) {
    logger.warn('[learner enrollment] No active class matches learner grade', {
      learnerId: learner.id,
      grade: learner.grade,
      stream: learner.stream,
      currentYear,
    });
    return;
  }

  await db.classEnrollment.updateMany({
    where: {
      learnerId: learner.id,
      active: true,
      classId: { not: targetClass.id },
    },
    data: { active: false },
  });

  await db.classEnrollment.upsert({
    where: {
      classId_learnerId: {
        classId: targetClass.id,
        learnerId: learner.id,
      },
    },
    update: { active: true, archived: false, archivedAt: null, archivedBy: null },
    create: { classId: targetClass.id, learnerId: learner.id, active: true },
  });
}

export const learnerLifecycleService = {
  async restoreLearner(params: {
    learnerId: string;
    institutionType: 'PRIMARY_CBC' | 'SECONDARY' | 'TERTIARY';
    actorId: string;
  }) {
    const { learnerId, institutionType, actorId } = params;

    const restored = await prisma.$transaction(async (tx) => {
      const learner = await tx.learner.findFirst({ where: { id: learnerId, institutionType } });
      if (!learner) throw new ApiError(404, 'Learner not found');
      if (!learner.archived) throw new ApiError(400, 'Learner is not archived');

      const updated = await tx.learner.update({
        where: { id: learnerId },
        data: {
          archived: false,
          archivedAt: null,
          archivedBy: null,
          status: 'ACTIVE',
          exitDate: null,
          exitReason: null,
          updatedBy: actorId,
        },
      });

      await ensureLearnerClassEnrollment(updated, tx);
      return updated;
    });

    await ensureStudentAccountForLearner({
      learnerId: restored.id,
      admissionNumber: restored.admissionNumber,
      firstName: restored.firstName,
      lastName: restored.lastName,
      middleName: restored.middleName || null,
      phone: null,
    }).catch((err) => logger.warn('[restoreLearner] Student account sync warning:', err?.message || err));

    await auditService.logChange({
      userId: actorId,
      action: 'UPDATE',
      entityType: 'Learner',
      entityId: learnerId,
      field: 'archived',
      oldValue: 'true',
      newValue: 'false',
      reason: 'Restored from archive',
    }).catch(() => undefined);

    return restored;
  },

  async reinstateApplication(params: {
    learnerId: string;
    institutionType: 'PRIMARY_CBC' | 'SECONDARY' | 'TERTIARY';
    actorId: string;
  }) {
    const { learnerId, institutionType, actorId } = params;

    const { reinstated, prevStatus, prevReason } = await prisma.$transaction(async (tx) => {
      const learner = await tx.learner.findFirst({ where: { id: learnerId, institutionType } });
      if (!learner) throw new ApiError(404, 'Learner not found');
      if (learner.archived) throw new ApiError(400, 'Restore this learner from the Archive first');
      if (learner.status !== 'SUSPENDED' && learner.status !== 'DROPPED_OUT') {
        throw new ApiError(400, 'Only declined applications can be reinstated');
      }

      const updated = await tx.learner.update({
        where: { id: learnerId },
        data: {
          status: 'ACTIVE',
          exitDate: null,
          exitReason: null,
          updatedBy: actorId,
        },
      });

      await ensureLearnerClassEnrollment(updated, tx);
      return { reinstated: updated, prevStatus: learner.status, prevReason: learner.exitReason };
    });

    await ensureStudentAccountForLearner({
      learnerId: reinstated.id,
      admissionNumber: reinstated.admissionNumber,
      firstName: reinstated.firstName,
      lastName: reinstated.lastName,
      middleName: reinstated.middleName || null,
      phone: null,
    }).catch((err) => logger.warn('[reinstateApplication] Student account sync warning:', err?.message || err));

    await auditService.logChange({
      userId: actorId,
      action: 'UPDATE',
      entityType: 'Learner',
      entityId: learnerId,
      field: 'status',
      oldValue: prevStatus,
      newValue: 'ACTIVE',
      reason: `Application reinstated${prevReason ? ` (was: ${prevReason})` : ''}`,
    }).catch(() => undefined);

    return reinstated;
  },

  async exitLearner(params: {
    learnerId: string;
    status: LearnerStatus;
    exitDate?: Date;
    exitReason?: string | null;
    actorId: string;
  }) {
    const { learnerId, status, exitDate, exitReason, actorId } = params;
    if (!EXIT_STATUSES.has(status)) {
      throw new ApiError(400, `Invalid exit status "${status}"`);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const learner = await tx.learner.findUnique({ where: { id: learnerId } });
      if (!learner) throw new ApiError(404, 'Learner not found');

      const next = await tx.learner.update({
        where: { id: learnerId },
        data: {
          status,
          exitDate: exitDate ?? new Date(),
          exitReason: exitReason ?? null,
          updatedBy: actorId,
        },
      });

      await tx.classEnrollment.updateMany({
        where: { learnerId, active: true },
        data: { active: false },
      });

      return next;
    });

    await disableStudentAccountsForLearners([learnerId]);
    return updated;
  },

  async moveStream(params: {
    learnerIds: string[];
    targetStream: string;
    actorId: string;
    isTeacher: boolean;
    teacherScope?: any;
  }) {
    const { learnerIds, targetStream, actorId, isTeacher, teacherScope } = params;
    const stream = String(targetStream || '').trim();
    if (!Array.isArray(learnerIds) || learnerIds.length === 0) {
      throw new ApiError(400, 'Array of learner IDs is required');
    }
    if (!stream) {
      throw new ApiError(400, 'Target stream is required');
    }

    const configuredStream = await prisma.stream.findFirst({
      where: { name: stream, active: true, archived: false },
      select: { id: true },
    });
    if (!configuredStream) {
      throw new ApiError(400, `Stream "${stream}" is not an active configured stream.`);
    }

    const whereClause: any = { id: { in: learnerIds }, archived: false };
    if (isTeacher && teacherScope) {
      whereClause.AND = [teacherScope];
    }

    const learners = await prisma.learner.findMany({
      where: whereClause,
      select: { id: true, firstName: true, lastName: true, grade: true, stream: true, institutionType: true, status: true, archived: true },
    });

    if (isTeacher && learners.length < learnerIds.length) {
      throw new ApiError(403, 'You can only move learners in classes assigned to you').withCode('ACCESS_DENIED');
    }

    const moved: string[] = [];
    const alreadyInStream: string[] = [];
    const noMatchingClass: Array<{ id: string; name: string; grade: string }> = [];

    await prisma.$transaction(async (tx) => {
      for (const learner of learners) {
        if (String(learner.stream || '').trim() === stream) {
          alreadyInStream.push(learner.id);
          continue;
        }
        const targetClass = await tx.class.findFirst({
          where: { grade: learner.grade, stream, institutionType: learner.institutionType, active: true, archived: false },
          select: { id: true },
        });
        if (!targetClass) {
          noMatchingClass.push({ id: learner.id, name: `${learner.firstName} ${learner.lastName}`, grade: learner.grade });
          continue;
        }
        const updated = await tx.learner.update({
          where: { id: learner.id },
          data: { stream, updatedBy: actorId },
        });
        await ensureLearnerClassEnrollment(updated, tx);
        moved.push(learner.id);
      }
    });

    return { total: learners.length, moved: moved.length, alreadyInStream: alreadyInStream.length, noMatchingClass };
  },
};
