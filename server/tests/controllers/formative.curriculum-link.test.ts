import { jest, describe, it, expect, beforeEach } from '@jest/globals';

/**
 * Formative assessment — curriculum-link persistence.
 *
 * A formative row is identified by
 *   (learnerId, term, academicYear, learningArea, type, title)
 * and carries an OPTIONAL link into the KICD catalogue
 *   curriculumSubStrandId  +  curriculumOutcomeIds
 *
 * The upsert's `update` branch used to write the curriculum link only when it
 * was truthy / non-empty:
 *
 *   ...(a.curriculumSubStrandId ? { curriculumSubStrandId: ... } : {}),
 *   ...(a.curriculumOutcomeIds.length > 0 ? { curriculumOutcomeIds: ... } : {}),
 *
 * That reads as "only overwrite when the client supplied curriculum data", but
 * the client ALWAYS supplies both fields — an empty array / null when the
 * teacher selected no sub-strand. So a teacher who unticked every outcome and
 * re-saved left the previous sub-strand and outcome list on the row forever:
 * the mis-link could never be corrected.
 *
 * These tests pin the corrected behaviour.
 */

const mockPrisma: any = {
  formativeAssessment: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    upsert: jest.fn(),
    updateMany: jest.fn(),
    count: jest.fn(),
  },
  $transaction: jest.fn(async (arg: any) => (typeof arg === 'function' ? arg(mockPrisma) : Promise.all(arg))),
  learner: { findMany: jest.fn() },
  // `resolveLearningAreaWithContext` resolves the area NAME the client sent
  // into a catalogue id before building the where-clause. Without this model
  // every list test dies with "Cannot read properties of undefined".
  learningArea: { findFirst: jest.fn(), findUnique: jest.fn() },
  // `getTeacherLearnerScope` runs for teacher-only callers.
  teacherAssignment: { findMany: jest.fn() },
  classTeacher: { findMany: jest.fn() },
  // Bulk save validates the curriculum link in one batch query per table:
  // sub-strand -> owning grade, outcome -> owning sub-strand.
  curriculumSubStrand: { findMany: jest.fn() },
  curriculumOutcome: { findMany: jest.fn() },
};

jest.mock('../../src/config/database', () => ({ __esModule: true, default: mockPrisma }));

import {
  recordFormativeResultsBulk,
  getFormativeAssessments,
} from '../../src/controllers/assessmentController';

const response = () => {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

const request = (body: any, role = 'TEACHER') => ({
  body,
  params: {},
  query: {},
  user: { userId: 'teacher-1', role, roles: [role] },
} as any);

const bulkPayload = (overrides: any = {}) => ({
  results: [
    {
      learnerId: 'learner-1',
      detailedRating: 'EE1',
      percentage: 80,
      points: 8,
    },
  ],
  term: 'TERM_1',
  academicYear: 2027,
  learningArea: 'English',
  strand: 'Listening',
  subStrand: 'Listening and responding',
  curriculumSubStrandId: 'sub-strand-1',
  curriculumOutcomeIds: ['outcome-1', 'outcome-2'],
  title: 'Listening — Listening and responding',
  type: 'QUIZ',
  weight: 1.0,
  ...overrides,
});

describe('formative assessment curriculum link', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.formativeAssessment.findMany.mockResolvedValue([]);
    mockPrisma.formativeAssessment.findFirst.mockResolvedValue(null);
    mockPrisma.formativeAssessment.updateMany.mockResolvedValue({ count: 0 });
    mockPrisma.formativeAssessment.upsert.mockImplementation(async (args: any) => ({
      id: 'assessment-1',
      learnerId: args.create.learnerId,
      status: 'DRAFT',
      ...args.create,
    }));
    mockPrisma.learner.findMany.mockResolvedValue([
      { id: 'learner-1', grade: 'GRADE_7', institutionType: 'PRIMARY_CBC' },
    ]);
    mockPrisma.learningArea.findFirst.mockResolvedValue(null);
    mockPrisma.learningArea.findUnique.mockResolvedValue(null);
    mockPrisma.teacherAssignment.findMany.mockResolvedValue([]);
    mockPrisma.classTeacher.findMany.mockResolvedValue([]);
    // The catalogue returns real rows so the link survives validation. If
    // these are empty the controller (correctly) drops the link, and the
    // assertions below would be testing that fallback instead of the write.
    mockPrisma.curriculumSubStrand.findMany.mockResolvedValue([
      { id: 'sub-strand-1', strand: { learningArea: { grade: 'GRADE_7' } } },
    ]);
    mockPrisma.curriculumOutcome.findMany.mockResolvedValue([
      { id: 'outcome-1', subStrandId: 'sub-strand-1' },
      { id: 'outcome-2', subStrandId: 'sub-strand-1' },
    ]);
  });

  describe('bulk upsert — the update branch', () => {
    it('writes the curriculum link when it is set', async () => {
      await recordFormativeResultsBulk(request(bulkPayload()), response() as any);

      const call = mockPrisma.formativeAssessment.upsert.mock.calls[0][0];
      expect(call.update.curriculumSubStrandId).toBe('sub-strand-1');
      expect(call.update.curriculumOutcomeIds).toEqual(['outcome-1', 'outcome-2']);
    });

    it('CLEARS the curriculum link when the teacher unticks every outcome', async () => {
      // This is the regression. The client always sends both fields, so an
      // empty array means "the teacher removed the link" — it must not leave
      // the previous sub-strand and outcomes on the row.
      await recordFormativeResultsBulk(
        request(bulkPayload({ curriculumSubStrandId: null, curriculumOutcomeIds: [] })),
        response() as any,
      );

      const call = mockPrisma.formativeAssessment.upsert.mock.calls[0][0];
      expect(call.update.curriculumSubStrandId).toBeNull();
      expect(call.update.curriculumOutcomeIds).toEqual([]);
    });

    it('clears the link rather than leaving the key absent', async () => {
      // An absent key means "do not touch this column", which is exactly the
      // behaviour that made the old value survive.
      await recordFormativeResultsBulk(
        request(bulkPayload({ curriculumSubStrandId: null, curriculumOutcomeIds: [] })),
        response() as any,
      );

      const call = mockPrisma.formativeAssessment.upsert.mock.calls[0][0];
      expect(call.update).toHaveProperty('curriculumSubStrandId');
      expect(call.update).toHaveProperty('curriculumOutcomeIds');
    });

    it('stores the curriculum link on create as well', async () => {
      await recordFormativeResultsBulk(request(bulkPayload()), response() as any);

      const call = mockPrisma.formativeAssessment.upsert.mock.calls[0][0];
      expect(call.create.curriculumSubStrandId).toBe('sub-strand-1');
      expect(call.create.curriculumOutcomeIds).toEqual(['outcome-1', 'outcome-2']);
    });
  });

  describe('listing — filters must match the save key', () => {
    const listRequest = (query: any) =>
      ({ body: {}, params: {}, query, user: { userId: 'admin-1', role: 'ADMIN', roles: ['ADMIN'] } } as any);

    it('filters by sub-strand, title and type when supplied', async () => {
      await getFormativeAssessments(
        listRequest({
          grade: 'GRADE_7',
          term: 'TERM_1',
          academicYear: '2027',
          learningArea: 'English',
          strand: 'Listening',
          subStrand: 'Listening and responding',
          title: 'Listening — Listening and responding',
          type: 'QUIZ',
        }),
        response() as any,
      );

      const where = mockPrisma.formativeAssessment.findMany.mock.calls[0][0].where;
      expect(where.strand).toBe('Listening');
      expect(where.subStrand).toBe('Listening and responding');
      expect(where.title).toBe('Listening — Listening and responding');
      expect(where.type).toBe('QUIZ');
    });

    it('ignores an unparseable academic year instead of failing with NaN', async () => {
      // "undefined" reaching parseInt produced NaN, which Prisma rejects with a
      // 500 that the calling screen swallows — the filter silently stopped
      // working instead of simply being absent.
      await getFormativeAssessments(
        listRequest({ grade: 'GRADE_7', academicYear: 'undefined' }),
        response() as any,
      );

      const where = mockPrisma.formativeAssessment.findMany.mock.calls[0][0].where;
      expect(where.academicYear).toBeUndefined();
    });

    it('still applies a valid academic year', async () => {
      await getFormativeAssessments(
        listRequest({ grade: 'GRADE_7', academicYear: '2027' }),
        response() as any,
      );

      const where = mockPrisma.formativeAssessment.findMany.mock.calls[0][0].where;
      expect(where.academicYear).toBe(2027);
    });
  });
});
