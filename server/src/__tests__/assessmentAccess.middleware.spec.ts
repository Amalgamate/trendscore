const databaseMock = {
  learner: { findUnique: jest.fn() },
  classEnrollment: { findMany: jest.fn() },
  class: { findFirst: jest.fn() },
  subjectAssignment: { findMany: jest.fn() },
  classSchedule: { findFirst: jest.fn() },
};

jest.mock('../config/database', () => ({
  __esModule: true,
  default: databaseMock,
}));

jest.mock('../services/parent-access.service', () => ({
  parentAccessService: { canAccessLearner: jest.fn() },
}));

jest.mock('../services/student-account-link.service', () => ({
  resolveStudentLearnerForUser: jest.fn(),
}));

import type { NextFunction, Response } from 'express';
import {
  canViewLearnerAssessments,
  requireAssessmentStaff,
} from '../middleware/assessmentAccess.middleware';
import { ResourceAccessControl, type AuthRequest } from '../middleware/permissions.middleware';
import { parentAccessService } from '../services/parent-access.service';
import { resolveStudentLearnerForUser } from '../services/student-account-link.service';
import { ApiError } from '../utils/error.util';

const parentAccessMock = parentAccessService as unknown as { canAccessLearner: jest.Mock };
const resolveStudentMock = resolveStudentLearnerForUser as unknown as jest.Mock;

const makeRes = () => ({}) as Response;

const makeReq = (
  role: string,
  extra: Record<string, unknown> = {},
  userId = 'user-1',
) =>
  ({
    method: 'GET',
    params: {},
    query: {},
    body: {},
    user: { userId, email: 'user@example.test', role, roles: [role] },
    ...extra,
  }) as unknown as AuthRequest;

const errorFrom = (next: NextFunction) => (next as jest.Mock).mock.calls[0][0];

describe('requireAssessmentStaff', () => {
  const run = (role: string) => {
    const next: NextFunction = jest.fn();
    requireAssessmentStaff(makeReq(role), makeRes(), next);
    return next;
  };

  it.each(['PARENT', 'STUDENT', 'ACCOUNTANT', 'RECEPTIONIST'])('rejects %s with 403', (role) => {
    const next = run(role);
    expect(errorFrom(next).statusCode).toBe(403);
  });

  it.each(['TEACHER', 'HEAD_TEACHER', 'DEPUTY_HEAD_TEACHER', 'HEAD_OF_CURRICULUM', 'ADMIN', 'SUPER_ADMIN'])(
    'lets %s through',
    (role) => {
      const next = run(role);
      expect(next).toHaveBeenCalledWith();
    },
  );
});

describe('canViewLearnerAssessments', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    databaseMock.learner.findUnique.mockResolvedValue({ id: 'learner-1', grade: 'GRADE_5' });
    databaseMock.classEnrollment.findMany.mockResolvedValue([{ classId: 'class-1' }]);
    databaseMock.class.findFirst.mockResolvedValue(null);
    databaseMock.subjectAssignment.findMany.mockResolvedValue([]);
    databaseMock.classSchedule.findFirst.mockResolvedValue(null);
  });

  const run = async (req: AuthRequest) => {
    const next: NextFunction = jest.fn();
    await canViewLearnerAssessments()(req, makeRes(), next);
    return next;
  };

  it('rejects a request that has no learner id', async () => {
    const next = await run(makeReq('ADMIN'));
    expect(errorFrom(next).statusCode).toBe(400);
  });

  it('lets leadership roles read any learner without touching the database', async () => {
    const next = await run(makeReq('HEAD_TEACHER', { params: { learnerId: 'learner-1' } }));
    expect(next).toHaveBeenCalledWith();
    expect(databaseMock.learner.findUnique).not.toHaveBeenCalled();
  });

  it('allows a parent linked to the learner and rejects an unlinked parent', async () => {
    parentAccessMock.canAccessLearner.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    const allowed = await run(makeReq('PARENT', { params: { learnerId: 'learner-1' } }, 'parent-1'));
    expect(parentAccessMock.canAccessLearner).toHaveBeenCalledWith('parent-1', 'learner-1');
    expect(allowed).toHaveBeenCalledWith();

    const denied = await run(makeReq('PARENT', { params: { learnerId: 'learner-2' } }, 'parent-1'));
    expect(errorFrom(denied).statusCode).toBe(403);
  });

  it('allows a student to read only their own learner record', async () => {
    resolveStudentMock.mockResolvedValue({ id: 'learner-1' });

    const own = await run(makeReq('STUDENT', { params: { learnerId: 'learner-1' } }, 'student-1'));
    expect(own).toHaveBeenCalledWith();

    const other = await run(makeReq('STUDENT', { params: { learnerId: 'learner-2' } }, 'student-1'));
    expect(errorFrom(other).statusCode).toBe(403);
  });

  it('rejects a student account that is not linked to any learner', async () => {
    resolveStudentMock.mockRejectedValue(new ApiError(404, 'Learner record not found for this student'));
    const next = await run(makeReq('STUDENT', { params: { learnerId: 'learner-1' } }, 'student-1'));
    expect(errorFrom(next).statusCode).toBe(403);
  });

  it('allows the class teacher of the learner', async () => {
    databaseMock.class.findFirst.mockResolvedValue({ id: 'class-1' });
    const next = await run(makeReq('TEACHER', { params: { learnerId: 'learner-1' } }, 'teacher-1'));
    expect(next).toHaveBeenCalledWith();
  });

  it('allows a teacher with a grade-wide subject assignment', async () => {
    databaseMock.subjectAssignment.findMany.mockResolvedValue([{ classId: null }]);
    const next = await run(makeReq('TEACHER', { params: { learnerId: 'learner-1' } }, 'teacher-1'));
    expect(next).toHaveBeenCalledWith();
  });

  it('allows a teacher assigned to the learner’s own class only', async () => {
    databaseMock.subjectAssignment.findMany.mockResolvedValue([{ classId: 'class-1' }]);
    const next = await run(makeReq('TEACHER', { params: { learnerId: 'learner-1' } }, 'teacher-1'));
    expect(next).toHaveBeenCalledWith();
  });

  it('rejects a teacher with no link to the learner', async () => {
    databaseMock.subjectAssignment.findMany.mockResolvedValue([{ classId: 'class-other' }]);
    const next = await run(makeReq('TEACHER', { params: { learnerId: 'learner-1' } }, 'teacher-1'));
    expect(errorFrom(next).statusCode).toBe(403);
  });

  it('rejects roles with no assessment access', async () => {
    const next = await run(makeReq('ACCOUNTANT', { params: { learnerId: 'learner-1' } }));
    expect(errorFrom(next).statusCode).toBe(403);
  });
});

describe('ResourceAccessControl.canAccessAssessment', () => {
  beforeEach(() => jest.clearAllMocks());

  const run = async (req: AuthRequest) => {
    const next: NextFunction = jest.fn();
    await ResourceAccessControl.canAccessAssessment()(req, makeRes(), next);
    return next;
  };

  it('reads the learner id from route params for parents', async () => {
    parentAccessMock.canAccessLearner.mockResolvedValue(true);
    const next = await run(makeReq('PARENT', { params: { learnerId: 'learner-1' } }, 'parent-1'));
    expect(parentAccessMock.canAccessLearner).toHaveBeenCalledWith('parent-1', 'learner-1');
    expect(next).toHaveBeenCalledWith();
  });

  it('does not pass a parent request that carries no learner id', async () => {
    const next = await run(makeReq('PARENT'));
    expect(errorFrom(next).statusCode).toBe(400);
    expect(parentAccessMock.canAccessLearner).not.toHaveBeenCalled();
  });

  it('does not pass a teacher write that carries no assessment id', async () => {
    const next = await run(makeReq('TEACHER', { method: 'POST' }, 'teacher-1'));
    expect(errorFrom(next).statusCode).toBe(400);
  });

  it('rejects students', async () => {
    const next = await run(makeReq('STUDENT'));
    expect(errorFrom(next).statusCode).toBe(403);
  });
});
