/**
 * recordFormativeResultsBulk — curriculum linkage
 *
 * The bulk endpoint is the single write path the formative-assessment screen
 * uses. These tests pin the behaviour of the new KICD catalogue links:
 *
 *   - a valid sub-strand + outcome set is persisted
 *   - outcomes belonging to a *different* sub-strand are dropped, not written
 *   - a sub-strand from another grade drops the link but keeps the score
 *   - legacy callers that send no curriculum data still work
 *
 * Prisma is mocked so the suite needs no database.
 */

const mockPrisma: any = {
  learner: { findMany: jest.fn() },
  learningArea: { findFirst: jest.fn(), findUnique: jest.fn() },
  curriculumSubStrand: { findMany: jest.fn() },
  curriculumOutcome: { findMany: jest.fn() },
  formativeAssessment: { findMany: jest.fn(), upsert: jest.fn() },
  $transaction: jest.fn((ops: any[]) => Promise.all(ops)),
};

jest.mock('../config/database', () => ({
  __esModule: true,
  default: mockPrisma,
}));

jest.mock('../services/audit.service', () => ({ logChange: jest.fn() }));
jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { error: jest.fn(), info: jest.fn(), warn: jest.fn() },
}));

import { recordFormativeResultsBulk } from '../controllers/assessmentController';

const SUB_OK = '11111111-1111-4111-8111-111111111111';
const SUB_OTHER = '22222222-2222-4222-8222-222222222222';
const OUT_OK_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OUT_OK_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OUT_FOREIGN = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const buildRes = () => {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

const baseBody = (extra: any = {}) => ({
  results: [{ learnerId: 'learner-1', detailedRating: 'ME1' }],
  term: 'TERM_1',
  academicYear: 2026,
  learningArea: 'Mathematics',
  strand: 'Numbers',
  subStrand: 'Whole Numbers',
  title: 'Whole Numbers — Check-in',
  type: 'QUIZ',
  weight: 1,
  ...extra,
});

describe('recordFormativeResultsBulk — curriculum links', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.learner.findMany.mockResolvedValue([
      { id: 'learner-1', grade: 'GRADE_7', institutionType: 'JUNIOR_SECONDARY' },
    ]);
    mockPrisma.learningArea.findFirst.mockResolvedValue({ id: 'la-1', name: 'Mathematics' });
    mockPrisma.formativeAssessment.findMany.mockResolvedValue([]);
    mockPrisma.formativeAssessment.upsert.mockImplementation((args: any) =>
      Promise.resolve({ id: 'fa-1', learnerId: args.create.learnerId, status: 'DRAFT', ...args.create })
    );
  });

  it('persists a valid sub-strand and outcome set', async () => {
    mockPrisma.curriculumSubStrand.findMany.mockResolvedValue([
      { id: SUB_OK, strand: { learningArea: { grade: 'GRADE_7' } } },
    ]);
    mockPrisma.curriculumOutcome.findMany.mockResolvedValue([
      { id: OUT_OK_1, subStrandId: SUB_OK },
      { id: OUT_OK_2, subStrandId: SUB_OK },
    ]);

    const req: any = {
      user: { userId: 'teacher-1', role: 'TEACHER' },
      body: baseBody({ curriculumSubStrandId: SUB_OK, curriculumOutcomeIds: [OUT_OK_1, OUT_OK_2] }),
    };
    const res = buildRes();

    await recordFormativeResultsBulk(req, res);

    const create = mockPrisma.formativeAssessment.upsert.mock.calls[0][0].create;
    expect(create.curriculumSubStrandId).toBe(SUB_OK);
    expect(create.curriculumOutcomeIds).toEqual([OUT_OK_1, OUT_OK_2]);
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('drops outcomes that belong to a different sub-strand', async () => {
    mockPrisma.curriculumSubStrand.findMany.mockResolvedValue([
      { id: SUB_OK, strand: { learningArea: { grade: 'GRADE_7' } } },
    ]);
    mockPrisma.curriculumOutcome.findMany.mockResolvedValue([
      { id: OUT_OK_1, subStrandId: SUB_OK },
      { id: OUT_FOREIGN, subStrandId: SUB_OTHER },
    ]);

    const req: any = {
      user: { userId: 'teacher-1', role: 'TEACHER' },
      body: baseBody({ curriculumSubStrandId: SUB_OK, curriculumOutcomeIds: [OUT_OK_1, OUT_FOREIGN] }),
    };

    await recordFormativeResultsBulk(req, buildRes());

    const create = mockPrisma.formativeAssessment.upsert.mock.calls[0][0].create;
    expect(create.curriculumSubStrandId).toBe(SUB_OK);
    expect(create.curriculumOutcomeIds).toEqual([OUT_OK_1]);
  });

  it('keeps the score but drops a sub-strand from another grade', async () => {
    mockPrisma.curriculumSubStrand.findMany.mockResolvedValue([
      { id: SUB_OK, strand: { learningArea: { grade: 'GRADE_4' } } },
    ]);
    mockPrisma.curriculumOutcome.findMany.mockResolvedValue([
      { id: OUT_OK_1, subStrandId: SUB_OK },
    ]);

    const req: any = {
      user: { userId: 'teacher-1', role: 'TEACHER' },
      body: baseBody({ curriculumSubStrandId: SUB_OK, curriculumOutcomeIds: [OUT_OK_1] }),
    };

    await recordFormativeResultsBulk(req, buildRes());

    const create = mockPrisma.formativeAssessment.upsert.mock.calls[0][0].create;
    expect(create.curriculumSubStrandId).toBeNull();
    expect(create.curriculumOutcomeIds).toEqual([]);
    expect(create.detailedRating).toBe('ME1');
  });

  it('still accepts legacy payloads with no curriculum data', async () => {
    mockPrisma.curriculumSubStrand.findMany.mockResolvedValue([]);
    mockPrisma.curriculumOutcome.findMany.mockResolvedValue([]);

    const req: any = {
      user: { userId: 'teacher-1', role: 'TEACHER' },
      body: baseBody(),
    };
    const res = buildRes();

    await recordFormativeResultsBulk(req, res);

    const create = mockPrisma.formativeAssessment.upsert.mock.calls[0][0].create;
    expect(create.curriculumSubStrandId).toBeNull();
    expect(create.curriculumOutcomeIds).toEqual([]);
    expect(create.strand).toBe('Numbers');
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('rejects a malformed curriculumOutcomeIds value', async () => {
    mockPrisma.curriculumSubStrand.findMany.mockResolvedValue([]);
    mockPrisma.curriculumOutcome.findMany.mockResolvedValue([]);

    const req: any = {
      user: { userId: 'teacher-1', role: 'TEACHER' },
      body: baseBody({ curriculumSubStrandId: SUB_OK, curriculumOutcomeIds: 'not-an-array' }),
    };
    const res = buildRes();

    await recordFormativeResultsBulk(req, res);

    // The only entry was skipped, so nothing was upserted.
    expect(mockPrisma.formativeAssessment.upsert).not.toHaveBeenCalled();
    expect(res.json.mock.calls[0][0].skipped?.[0]?.reason).toMatch(/curriculumOutcomeIds/);
  });
});
