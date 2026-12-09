import { jest, describe, it, expect, beforeEach } from '@jest/globals';

const mockPrisma: any = {
  event: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
  schemeOfWork: { findUnique: jest.fn(), update: jest.fn() },
  schemeOfWorkApproval: { create: jest.fn() },
  $transaction: jest.fn(),
};

jest.mock('../../src/config/database', () => ({ __esModule: true, default: mockPrisma }));
jest.mock('../../src/services/keyDates.service', () => ({ broadcastKeyDatesChanged: jest.fn() }));
jest.mock('../../src/services/eventVisibility.service', () => ({
  assertClassIdsExist: jest.fn(),
  buildEventVisibilityWhere: jest.fn(async () => ({})),
  resolveAudienceFields: jest.fn(() => ({ isParentVisible: true, audience: [], classIds: [] })),
}));
jest.mock('../../src/utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { PlannerController } from '../../src/controllers/planner.controller';

const makeRes = () => {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

const req = (body: any = {}, query: any = {}) =>
  ({ body, query, user: { userId: 'admin-1', role: 'ADMIN' } } as any);

describe('PlannerController term handling', () => {
  let controller: PlannerController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new PlannerController();
  });

  // Event.term became an enum. Anything a client sends that is not one of the
  // three values must be coerced, never passed straight to Prisma — a stray
  // "Term 1" would otherwise throw a validation error and fail the save.
  it.each([
    ['TERM_1', 'TERM_1'],
    ['TERM_2', 'TERM_2'],
    ['TERM_3', 'TERM_3'],
    ['Term 1', 'TERM_1'],
    ['term 2', 'TERM_2'],
    ['term-3', 'TERM_3'],
    ['t1', 'TERM_1'],
  ])('coerces %p to %p on create', async (input, expected) => {
    (mockPrisma.event.create as any).mockResolvedValue({ id: 'e1', term: expected });

    const res = makeRes();
    await controller.createEvent(
      req({
        title: 'Sports Day',
        startDate: '2026-03-01',
        endDate: '2026-03-01',
        academicYear: 2026,
        term: input,
      }),
      res
    );

    expect(mockPrisma.event.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ term: expected }) })
    );
  });

  it.each(['Hilary', 'Fourth Term', 'nonsense', ''])(
    'drops unrecognised term %p to null rather than failing the save',
    async (input) => {
      (mockPrisma.event.create as any).mockResolvedValue({ id: 'e1', term: null });

      const res = makeRes();
      await controller.createEvent(
        req({
          title: 'Prize Giving',
          startDate: '2026-10-01',
          endDate: '2026-10-01',
          academicYear: 2026,
          term: input,
        }),
        res
      );

      expect(mockPrisma.event.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ term: null }) })
      );
    }
  );

  it('rejects an invalid term filter instead of silently returning everything', async () => {
    const res = makeRes();
    await expect(
      controller.getEvents(req({}, { term: 'Hilary' }), res)
    ).rejects.toThrow(/Invalid term/);
    expect(mockPrisma.event.findMany).not.toHaveBeenCalled();
  });

  it('groups a null-term event into OTHER, not into a term bucket', async () => {
    (mockPrisma.event.findMany as any).mockResolvedValue([
      { id: 'e1', term: 'TERM_1', startDate: '2026-01-10' },
      { id: 'e2', term: null, startDate: '2026-06-10' },
    ]);

    const res = makeRes();
    await controller.getAnnualSummary(req({}, { academicYear: '2026' }), res);

    const payload = (res.json as any).mock.calls[0][0];
    expect(payload.data.TERM_1).toHaveLength(1);
    expect(payload.data.OTHER).toHaveLength(1);
    expect(payload.data.OTHER[0].id).toBe('e2');
  });
});

describe('SchemeOfWorkController approval trail', () => {
  let controller: any;

  beforeEach(async () => {
    jest.clearAllMocks();
    const mod = await import('../../src/controllers/schemeOfWork.controller');
    controller = new mod.SchemeOfWorkController();
  });

  it('records a row for every status transition, with the previous status', async () => {
    (mockPrisma.schemeOfWork.findUnique as any).mockResolvedValue({
      id: 's1',
      status: 'SUBMITTED',
      teacherId: 't1',
      learningArea: 'Mathematics',
      grade: 'GRADE_7',
      term: 'TERM_1',
      academicYear: 2026,
    });

    mockPrisma.$transaction.mockImplementation(async (fn: any) =>
      fn({
        schemeOfWork: {
          update: jest.fn(async () => ({
            id: 's1',
            status: 'APPROVED',
            teacher: { id: 't1', firstName: 'Ann', email: null, phone: null },
          })),
        },
        schemeOfWorkApproval: { create: mockPrisma.schemeOfWorkApproval.create },
      })
    );

    const res = makeRes();
    await controller.review(
      { params: { id: 's1' }, body: { status: 'APPROVED', remarks: 'Good work' }, user: { userId: 'admin-9', role: 'ADMIN' } } as any,
      res
    );

    expect(mockPrisma.schemeOfWorkApproval.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        schemeId: 's1',
        fromStatus: 'SUBMITTED',
        toStatus: 'APPROVED',
        actorId: 'admin-9',
        actorRole: 'ADMIN',
        comment: 'Good work',
      }),
    });
  });
});
