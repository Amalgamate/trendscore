import { ResourceAccessControl } from '../middleware/permissions.middleware';
import { LearnerController } from '../controllers/learner.controller';
import { disableStudentAccountsForLearners } from '../services/studentAccount.service';
import prisma from '../config/database';

jest.mock('../services/whatsapp.service', () => ({
  whatsappService: { sendMessage: jest.fn() },
}));

jest.mock('../services/studentAccount.service', () => ({
  ensureStudentAccountForLearner: jest.fn().mockResolvedValue({ created: false }),
  disableStudentAccountsForLearners: jest.fn().mockResolvedValue(1),
}));

jest.mock('../services/learner-record-access.service', () => ({
  assertLearnerRecordAccess: jest.fn(),
  assertTeacherClassAccess: jest.fn(),
  getStudentLearnerIds: jest.fn(),
  getTeacherLearnerScope: jest.fn().mockResolvedValue({
    enrollments: { some: { active: true, archived: false, class: { teacherId: 'teacher-1' } } },
  }),
}));

jest.mock('../config/database', () => ({
  __esModule: true,
  default: {
    learner: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      update: jest.fn().mockResolvedValue({ id: 'l1' }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      delete: jest.fn().mockResolvedValue({ id: 'l1' }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    stream: {
      findFirst: jest.fn().mockResolvedValue({ id: 'stream-1' }),
    },
  },
}));

describe('Milestone 2: Access Control & PII Projection', () => {
  const controller = new LearnerController();
  const mockRes = () => {
    const res: any = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    return res;
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('allows DEPUTY_HEAD_TEACHER through ResourceAccessControl.canAccessLearner()', async () => {
    const middleware = ResourceAccessControl.canAccessLearner();
    const req: any = {
      user: { userId: 'deputy-1', role: 'DEPUTY_HEAD_TEACHER', roles: ['DEPUTY_HEAD_TEACHER'] },
      params: { id: 'learner-1' },
      method: 'GET',
    };
    const next = jest.fn();

    await middleware(req, {} as any, next);
    expect(next).toHaveBeenCalledWith();
  });

  it.each(['TEACHER', 'ACCOUNTANT', 'LIBRARIAN', 'NURSE'])(
    'strips guardianPhone and primaryContactPhone from queue endpoints for %s',
    async (role) => {
      const req: any = {
        user: { userId: 'staff-1', role, roles: [role] },
        resolvedInstitutionType: 'PRIMARY_CBC',
        query: {},
      };
      const res = mockRes();

      await controller.getArchivedLearners(req, res);
      const findArgs = (prisma.learner.findMany as jest.Mock).mock.calls[0][0];
      expect(findArgs.select.guardianPhone).toBeUndefined();
      expect(findArgs.select.primaryContactPhone).toBeUndefined();
    }
  );

  it('includes guardianPhone on queue endpoints for ADMIN', async () => {
    const req: any = {
      user: { userId: 'admin-1', role: 'ADMIN', roles: ['ADMIN'] },
      resolvedInstitutionType: 'PRIMARY_CBC',
      query: {},
    };
    const res = mockRes();

    await controller.getPendingEnrollments(req, res);
    const findArgs = (prisma.learner.findMany as jest.Mock).mock.calls[0][0];
    expect(findArgs.select.guardianPhone).toBe(true);
    expect(findArgs.select.primaryContactPhone).toBe(true);
  });

  it('blocks TEACHER from bulkMoveStream for learners outside their scope', async () => {
    (prisma.learner.findMany as jest.Mock).mockResolvedValue([
      { id: 'l1', firstName: 'A', lastName: 'B', grade: 'GRADE_4', stream: 'A', institutionType: 'PRIMARY_CBC' },
    ]);

    const req: any = {
      user: { userId: 'teacher-1', role: 'TEACHER', roles: ['TEACHER'] },
      body: { learnerIds: ['l1', 'l2'], targetStream: 'B' },
    };

    await expect(controller.bulkMoveStream(req, mockRes())).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('disables student login accounts on deleteLearner and bulkDeleteLearners', async () => {
    const reqSingle: any = {
      params: { id: 'l1' },
      query: {},
      user: { userId: 'admin-1', role: 'ADMIN', roles: ['ADMIN'] },
    };
    await controller.deleteLearner(reqSingle, mockRes());
    expect(disableStudentAccountsForLearners).toHaveBeenCalledWith(['l1']);

    const reqBulk: any = {
      body: { ids: ['l1', 'l2'] },
      user: { userId: 'admin-1', role: 'ADMIN', roles: ['ADMIN'] },
    };
    await controller.bulkDeleteLearners(reqBulk, mockRes());
    expect(disableStudentAccountsForLearners).toHaveBeenCalledWith(['l1', 'l2']);
  });
});
