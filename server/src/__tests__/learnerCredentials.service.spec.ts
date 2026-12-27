import { sendLearnerCredentials } from '../services/learnerCredentials.service';
import prisma from '../config/database';
import { parentService } from '../services/parent.service';
import { ensureStudentAccountForLearner } from '../services/studentAccount.service';
import { studentPasswordIssuanceService } from '../services/studentPasswordIssuance.service';
import { SmsService } from '../services/sms.service';

jest.mock('../config/database', () => ({
  __esModule: true,
  default: {
    learner: { findMany: jest.fn() },
    class: { findFirst: jest.fn() },
    classEnrollment: { upsert: jest.fn() },
    user: { findUnique: jest.fn(), update: jest.fn().mockResolvedValue({}) },
  },
}));

jest.mock('../services/parent.service', () => ({
  parentService: {
    getOrCreateParent: jest.fn(),
    syncPrimaryParentForLearner: jest.fn(),
    generateTemporaryPassword: jest.fn(() => 'TempPass-123'),
  },
}));

jest.mock('../services/studentAccount.service', () => ({
  ensureStudentAccountForLearner: jest.fn(),
}));

jest.mock('../services/studentPasswordIssuance.service', () => ({
  studentPasswordIssuanceService: {
    issueInitialPassword: jest.fn(),
  },
}));

jest.mock('../services/sms.service', () => ({
  SmsService: { sendSms: jest.fn() },
}));

jest.mock('bcrypt', () => ({
  __esModule: true,
  default: { hash: jest.fn().mockResolvedValue('hashed') },
}));

const db = prisma as unknown as {
  learner: { findMany: jest.Mock };
  class: { findFirst: jest.Mock };
  classEnrollment: { upsert: jest.Mock };
  user: { findUnique: jest.Mock; update: jest.Mock };
};

const learner = (overrides: Record<string, unknown> = {}) => ({
  id: 'learner-1',
  admissionNumber: '1001',
  firstName: 'Zawadi',
  lastName: 'Otieno',
  middleName: null,
  grade: 'GRADE_4',
  stream: 'A',
  institutionType: 'PRIMARY_CBC',
  parentId: 'parent-1',
  primaryContactPhone: '0712345678',
  primaryContactName: 'Mary Otieno',
  primaryContactEmail: null,
  primaryContactType: 'MOTHER',
  guardianPhone: null,
  fatherPhone: null,
  motherPhone: null,
  guardianName: null,
  fatherName: null,
  motherName: null,
  guardianEmail: null,
  enrollments: [{ id: 'enr-1' }],
  ...overrides,
});

const parent = (overrides: Record<string, unknown> = {}) => ({
  id: 'parent-1',
  phone: '0712345678',
  firstName: 'Mary',
  parentCode: 'PAR-1',
  lastLogin: null,
  ...overrides,
});

describe('sendLearnerCredentials', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (parentService.generateTemporaryPassword as jest.Mock).mockReturnValue('TempPass-123');
    db.user.update.mockResolvedValue({});
    (SmsService.sendSms as jest.Mock).mockResolvedValue({ success: true });
    (studentPasswordIssuanceService.issueInitialPassword as jest.Mock).mockResolvedValue({
      delivered: true,
      channel: 'SMS',
      destination: '07•••678',
    });
    (ensureStudentAccountForLearner as jest.Mock).mockResolvedValue({ userId: 'student-user-1' });
  });

  it('scopes the query to active, non-archived learners of the institution', async () => {
    db.learner.findMany.mockResolvedValue([]);

    await sendLearnerCredentials(['learner-1'], 'PRIMARY_CBC');

    expect(db.learner.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['learner-1'] }, archived: false, status: 'ACTIVE', institutionType: 'PRIMARY_CBC' },
      })
    );
  });

  it('sends both parent and student logins to a fresh account', async () => {
    db.learner.findMany.mockResolvedValue([learner()]);
    db.user.findUnique.mockImplementation(({ where }: any) =>
      Promise.resolve(where.id === 'parent-1' ? parent() : { id: 'student-user-1', lastLogin: null })
    );

    const { summary, problems } = await sendLearnerCredentials(['learner-1'], 'PRIMARY_CBC');

    expect(summary).toEqual({ learners: 1, parentSent: 1, studentSent: 1, alreadySignedIn: 0 });
    expect(problems).toEqual([]);
    expect(SmsService.sendSms).toHaveBeenCalledTimes(1);
    expect(SmsService.sendSms).toHaveBeenCalledWith(
      '0712345678',
      expect.stringContaining('Parent ID: PAR-1')
    );
    expect((SmsService.sendSms as jest.Mock).mock.calls[0][1]).toContain('TempPass-123');
    expect(db.user.update).toHaveBeenCalledTimes(2);
  });

  it('never touches accounts that have already signed in', async () => {
    db.learner.findMany.mockResolvedValue([learner()]);
    db.user.findUnique.mockImplementation(({ where }: any) =>
      Promise.resolve(where.id === 'parent-1' ? parent({ lastLogin: new Date() }) : { id: 'student-user-1', lastLogin: new Date() })
    );

    const { summary } = await sendLearnerCredentials(['learner-1'], 'PRIMARY_CBC');

    expect(summary).toEqual({ learners: 1, parentSent: 0, studentSent: 0, alreadySignedIn: 2 });
    expect(db.user.update).not.toHaveBeenCalled();
    expect(SmsService.sendSms).not.toHaveBeenCalled();
  });

  it('reports a missing parent phone instead of crashing', async () => {
    db.learner.findMany.mockResolvedValue([
      learner({ parentId: null, primaryContactPhone: null, guardianPhone: null, fatherPhone: null, motherPhone: null }),
    ]);
    db.user.findUnique.mockResolvedValue({ id: 'student-user-1', lastLogin: null });

    const { summary, problems } = await sendLearnerCredentials(['learner-1'], 'PRIMARY_CBC');

    expect(summary.parentSent).toBe(0);
    expect(problems).toEqual([{ admissionNumber: '1001', reason: 'No parent phone number on record.' }]);
  });

  it('places the learner in a matching class when they have no enrolment', async () => {
    db.learner.findMany.mockResolvedValue([learner({ enrollments: [] })]);
    db.class.findFirst.mockResolvedValue({ id: 'class-9' });
    db.user.findUnique.mockImplementation(({ where }: any) =>
      Promise.resolve(where.id === 'parent-1' ? parent() : { id: 'student-user-1', lastLogin: null })
    );

    const { problems } = await sendLearnerCredentials(['learner-1'], 'PRIMARY_CBC');

    expect(db.class.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ grade: 'GRADE_4', stream: 'A', institutionType: 'PRIMARY_CBC' }),
      })
    );
    expect(db.classEnrollment.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { classId_learnerId: { classId: 'class-9', learnerId: 'learner-1' } },
      })
    );
    expect(problems).toEqual([]);
  });

  it('reports when no matching class exists', async () => {
    db.learner.findMany.mockResolvedValue([learner({ enrollments: [] })]);
    db.class.findFirst.mockResolvedValue(null);
    db.user.findUnique.mockImplementation(({ where }: any) =>
      Promise.resolve(where.id === 'parent-1' ? parent() : { id: 'student-user-1', lastLogin: null })
    );

    const { problems } = await sendLearnerCredentials(['learner-1'], 'PRIMARY_CBC');

    expect(problems).toContainEqual({
      admissionNumber: '1001',
      reason: 'No matching class, so not placed in one.',
    });
  });

  it('counts one parent once when two learners share them', async () => {
    db.learner.findMany.mockResolvedValue([
      learner({ id: 'learner-1', admissionNumber: '1001' }),
      learner({ id: 'learner-2', admissionNumber: '1002' }),
    ]);
    db.user.findUnique.mockImplementation(({ where }: any) =>
      Promise.resolve(where.id === 'parent-1' ? parent() : { id: 'student-user-1', lastLogin: null })
    );

    const { summary } = await sendLearnerCredentials(['learner-1', 'learner-2'], 'PRIMARY_CBC');

    expect(summary.learners).toBe(2);
    expect(summary.parentSent).toBe(1);
    expect(summary.studentSent).toBe(2);
    expect(SmsService.sendSms).toHaveBeenCalledTimes(1);
  });

  it('reports an undelivered student password and keeps going', async () => {
    db.learner.findMany.mockResolvedValue([learner()]);
    db.user.findUnique.mockImplementation(({ where }: any) =>
      Promise.resolve(where.id === 'parent-1' ? parent() : { id: 'student-user-1', lastLogin: null })
    );
    (studentPasswordIssuanceService.issueInitialPassword as jest.Mock).mockResolvedValue({
      delivered: false,
      channel: null,
      destination: null,
    });

    const { summary, problems } = await sendLearnerCredentials(['learner-1'], 'PRIMARY_CBC');

    expect(summary.studentSent).toBe(0);
    expect(summary.parentSent).toBe(1);
    expect(problems).toEqual([{ admissionNumber: '1001', reason: 'Student login could not be delivered.' }]);
  });

  it('turns an unexpected error into a problem entry rather than failing the batch', async () => {
    db.learner.findMany.mockResolvedValue([learner()]);
    db.user.findUnique.mockRejectedValue(new Error('database unavailable'));

    const { summary, problems } = await sendLearnerCredentials(['learner-1'], 'PRIMARY_CBC');

    expect(summary.learners).toBe(1);
    expect(problems).toEqual([{ admissionNumber: '1001', reason: 'database unavailable' }]);
  });
});
