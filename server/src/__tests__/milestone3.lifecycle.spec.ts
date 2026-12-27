import { ensureLearnerClassEnrollment, learnerLifecycleService } from '../services/learnerLifecycle.service';
import { updateLearnerPayloadSchema } from '../contracts/learnerPayload.contract';
import { disableStudentAccountsForLearners } from '../services/studentAccount.service';
import prisma from '../config/database';

jest.mock('../services/whatsapp.service', () => ({
  whatsappService: { sendMessage: jest.fn() },
}));

jest.mock('../services/studentAccount.service', () => ({
  ensureStudentAccountForLearner: jest.fn().mockResolvedValue({ created: false }),
  disableStudentAccountsForLearners: jest.fn().mockResolvedValue(1),
}));

jest.mock('../services/audit.service', () => ({
  auditService: { logChange: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock('../config/database', () => {
  const tx: any = {
    learner: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    class: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(),
    },
    classEnrollment: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      upsert: jest.fn().mockResolvedValue({}),
    },
    termConfig: {
      findFirst: jest.fn().mockResolvedValue({ academicYear: 2026 }),
    },
  };
  return {
    __esModule: true,
    default: {
      ...tx,
      $transaction: jest.fn((fn: any) => fn(tx)),
    },
  };
});

describe('Milestone 3: LearnerLifecycleService & Contract', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('skips class enrollment when learner is archived or not ACTIVE', async () => {
    await ensureLearnerClassEnrollment({
      id: 'l1',
      grade: 'GRADE_4',
      stream: 'A',
      institutionType: 'PRIMARY_CBC',
      status: 'DROPPED_OUT',
      archived: false,
    });
    expect(prisma.class.findMany).not.toHaveBeenCalled();

    await ensureLearnerClassEnrollment({
      id: 'l2',
      grade: 'GRADE_4',
      stream: 'A',
      institutionType: 'PRIMARY_CBC',
      status: 'ACTIVE',
      archived: true,
    });
    expect(prisma.class.findMany).not.toHaveBeenCalled();
  });

  it('filters class candidates to academicYear <= currentYear so next-year classes do not pull learners up early', async () => {
    (prisma.class.findMany as jest.Mock).mockResolvedValue([
      { id: 'c-2026', stream: 'A', academicYear: 2026 },
    ]);

    await ensureLearnerClassEnrollment({
      id: 'l1',
      grade: 'GRADE_4',
      stream: 'A',
      institutionType: 'PRIMARY_CBC',
      status: 'ACTIVE',
      archived: false,
    });

    const queryArgs = (prisma.class.findMany as jest.Mock).mock.calls[0][0];
    expect(queryArgs.where.academicYear).toEqual({ lte: 2026 });
    expect(prisma.classEnrollment.upsert).toHaveBeenCalledTimes(1);
  });

  it('restoreLearner clears archived/exit fields inside a transaction', async () => {
    (prisma.learner.findFirst as jest.Mock).mockResolvedValue({
      id: 'l1',
      archived: true,
      status: 'DROPPED_OUT',
    });
    (prisma.learner.update as jest.Mock).mockResolvedValue({
      id: 'l1',
      admissionNumber: 'ADM001',
      firstName: 'Jane',
      lastName: 'Doe',
      grade: 'GRADE_4',
      stream: 'A',
      institutionType: 'PRIMARY_CBC',
      status: 'ACTIVE',
      archived: false,
    });

    const restored = await learnerLifecycleService.restoreLearner({
      learnerId: 'l1',
      institutionType: 'PRIMARY_CBC',
      actorId: 'admin-1',
    });

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(restored.status).toBe('ACTIVE');
    expect(restored.archived).toBe(false);
  });

  it('exitLearner deactivates active enrollments and disables student login', async () => {
    (prisma.learner.findUnique as jest.Mock).mockResolvedValue({ id: 'l1', status: 'ACTIVE' });
    (prisma.learner.update as jest.Mock).mockResolvedValue({ id: 'l1', status: 'TRANSFERRED_OUT' });

    await learnerLifecycleService.exitLearner({
      learnerId: 'l1',
      status: 'TRANSFERRED_OUT',
      exitReason: 'Transferred',
      actorId: 'admin-1',
    });

    expect(prisma.classEnrollment.updateMany).toHaveBeenCalledWith({
      where: { learnerId: 'l1', active: true },
      data: { active: false },
    });
    expect(disableStudentAccountsForLearners).toHaveBeenCalledWith(['l1']);
  });

  it('updateLearnerPayloadSchema accepts null exitDate and exitReason for re-admission', () => {
    const parsed = updateLearnerPayloadSchema.safeParse({
      status: 'ACTIVE',
      exitDate: null,
      exitReason: null,
    });
    expect(parsed.success).toBe(true);
  });
});
