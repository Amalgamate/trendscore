jest.mock('../config/database', () => ({
  __esModule: true,
  default: {
    learner: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
    },
    familyMember: {
      findUnique: jest.fn(),
    },
  },
}));

import prisma from '../config/database';
import { ParentAccessService } from '../services/parent-access.service';

const mockedPrisma = prisma as unknown as {
  learner: { findMany: jest.Mock; findUnique: jest.Mock };
  familyMember: { findUnique: jest.Mock };
};

describe('ParentAccessService', () => {
  let service: ParentAccessService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ParentAccessService();
  });

  it('allows access to direct parentId learners', async () => {
    mockedPrisma.learner.findUnique.mockResolvedValue({
      id: 'learner-1',
      parentId: 'parent-1',
      archived: false,
    });

    await expect(service.canAccessLearner('parent-1', 'learner-1')).resolves.toBe(true);
    expect(mockedPrisma.familyMember.findUnique).not.toHaveBeenCalled();
  });

  it('allows access through active family membership and learner link', async () => {
    mockedPrisma.learner.findUnique.mockResolvedValue({
      id: 'learner-1',
      parentId: 'other-parent',
      archived: false,
    });
    mockedPrisma.familyMember.findUnique.mockResolvedValue({
      status: 'ACTIVE',
      canLogin: true,
      canViewReports: true,
      familyAccount: {
        status: 'ACTIVE',
        archived: false,
        learners: [{ learnerId: 'learner-1' }],
      },
    });

    await expect(service.canAccessLearner('parent-1', 'learner-1')).resolves.toBe(true);
  });

  it('rejects unrelated learners', async () => {
    mockedPrisma.learner.findUnique.mockResolvedValue({
      id: 'learner-1',
      parentId: 'other-parent',
      archived: false,
    });
    mockedPrisma.familyMember.findUnique.mockResolvedValue({
      status: 'ACTIVE',
      canLogin: true,
      canViewReports: true,
      familyAccount: {
        status: 'ACTIVE',
        archived: false,
        learners: [],
      },
    });

    await expect(service.canAccessLearner('parent-1', 'learner-1')).resolves.toBe(false);
  });

  it('combines direct and family-linked learner ids without duplicates', async () => {
    mockedPrisma.learner.findMany.mockResolvedValue([
      { id: 'direct-1' },
      { id: 'shared-1' },
    ]);
    mockedPrisma.familyMember.findUnique.mockResolvedValue({
      status: 'ACTIVE',
      canLogin: true,
      canViewReports: true,
      familyAccount: {
        status: 'ACTIVE',
        archived: false,
        learners: [{ learnerId: 'shared-1' }, { learnerId: 'family-1' }],
      },
    });

    await expect(service.getAccessibleLearnerIds('parent-1')).resolves.toEqual([
      'direct-1',
      'shared-1',
      'family-1',
    ]);
  });

  it('falls back to direct learners when family tables are absent', async () => {
    mockedPrisma.learner.findMany.mockResolvedValue([{ id: 'direct-1' }]);
    mockedPrisma.familyMember.findUnique.mockRejectedValue({
      code: 'P2021',
      meta: { table: 'public.family_members' },
    });

    await expect(service.getAccessibleLearnerIds('parent-1')).resolves.toEqual(['direct-1']);
  });

  it('never counts family-linked learners as accessible unless the learner is active', async () => {
    mockedPrisma.learner.findMany.mockResolvedValue([]);
    mockedPrisma.familyMember.findUnique.mockResolvedValue({
      status: 'ACTIVE',
      canLogin: true,
      canViewReports: true,
      familyAccount: {
        status: 'ACTIVE',
        archived: false,
        learners: [{ learnerId: 'shared-1' }],
      },
    });

    await service.getAccessibleLearnerIds('parent-1');

    // The archived filter must live on the learner relation, not just on the
    // family link. Without it a family whose only learners have left still
    // passes the "has at least one learner" gates.
    expect(mockedPrisma.familyMember.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          familyAccount: expect.objectContaining({
            select: expect.objectContaining({
              learners: expect.objectContaining({
                where: { learner: { is: { archived: false } } },
              }),
            }),
          }),
        }),
      }),
    );
  });

  it('returns no learners when every family link points at an archived learner', async () => {
    mockedPrisma.learner.findMany.mockResolvedValue([]);
    // The database applies the archived filter, so an all-archived family comes
    // back with an empty learner list rather than reusing the link rows.
    mockedPrisma.familyMember.findUnique.mockResolvedValue({
      status: 'ACTIVE',
      canLogin: true,
      canViewReports: true,
      familyAccount: { status: 'ACTIVE', archived: false, learners: [] },
    });

    await expect(service.getAccessibleLearnerIds('parent-1')).resolves.toEqual([]);
  });

  it('allows a directly linked parent to pay fees', async () => {
    mockedPrisma.learner.findUnique.mockResolvedValue({
      id: 'learner-1',
      parentId: 'parent-1',
      archived: false,
    });

    await expect(service.canPayFeesForLearner('parent-1', 'learner-1')).resolves.toBe(true);
    expect(mockedPrisma.familyMember.findUnique).not.toHaveBeenCalled();
  });

  it('requires explicit fee-payment permission for a family-linked learner', async () => {
    mockedPrisma.learner.findUnique.mockResolvedValue({
      id: 'learner-1',
      parentId: 'other-parent',
      archived: false,
    });
    mockedPrisma.familyMember.findUnique.mockResolvedValue({
      status: 'ACTIVE',
      canLogin: true,
      canPayFees: true,
      familyAccount: {
        status: 'ACTIVE',
        archived: false,
        learners: [{ learnerId: 'learner-1' }],
      },
    });

    await expect(service.canPayFeesForLearner('parent-1', 'learner-1')).resolves.toBe(true);
    expect(mockedPrisma.familyMember.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({ canPayFees: true }),
      }),
    );
  });

  it('denies fee payment when a family member lacks fee permission', async () => {
    mockedPrisma.learner.findUnique.mockResolvedValue({
      id: 'learner-1',
      parentId: 'other-parent',
      archived: false,
    });
    mockedPrisma.familyMember.findUnique.mockResolvedValue({
      status: 'ACTIVE',
      canLogin: true,
      canPayFees: false,
      familyAccount: {
        status: 'ACTIVE',
        archived: false,
        learners: [{ learnerId: 'learner-1' }],
      },
    });

    await expect(service.canPayFeesForLearner('parent-1', 'learner-1')).resolves.toBe(false);
  });
});
