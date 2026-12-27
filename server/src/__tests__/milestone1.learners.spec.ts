import { resolveGrade } from '../routes/bulk/learners.bulk';
import { LearnerController } from '../controllers/learner.controller';
import prisma from '../config/database';

jest.mock('../services/whatsapp.service', () => ({
  whatsappService: { sendMessage: jest.fn() },
}));

jest.mock('../services/studentAccount.service', () => ({
  ensureStudentAccountForLearner: jest.fn().mockResolvedValue({ created: false }),
}));

jest.mock('../config/database', () => ({
  __esModule: true,
  default: {
    learner: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    stream: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    class: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    classEnrollment: {
      upsert: jest.fn(),
    },
    feeStructure: {
      findFirst: jest.fn().mockResolvedValue(null),
    },
    termConfig: {
      findFirst: jest.fn().mockResolvedValue({ academicYear: 2026 }),
    },
  },
}));

describe('Milestone 1: resolveGrade', () => {
  it.each([
    ['Play Group', 'PLAYGROUP'],
    ['PG', 'PLAYGROUP'],
    ['PP1', 'PP1'],
    ['PP2', 'PP2'],
    ['Grade 1', 'GRADE_1'],
    ['Grade 7', 'GRADE_7'],
    ['JSS 1', 'GRADE_7'],
    ['Grade 9', 'GRADE_9'],
    ['Grade 10', 'GRADE_10'],
    ['GRADE_10', 'GRADE_10'],
    ['10', 'GRADE_10'],
    ['Grade 11', 'GRADE_11'],
    ['Grade 12', 'GRADE_12'],
    ['Form 1', 'FORM_1'],
    ['F1', 'FORM_1'],
    ['Form 2', 'FORM_2'],
    ['Form 3', 'FORM_3'],
    ['Form 4', 'FORM_4'],
  ])('maps "%s" -> %s', (input, expected) => {
    expect(resolveGrade(input)).toBe(expected);
  });

  it.each(['Grade 13', 'Year 1', 'Form 5', 'Class 1', ''])(
    'rejects unrecognized grade "%s" instead of falling back to GRADE_1',
    (input) => {
      expect(() => resolveGrade(input)).toThrow();
    }
  );
});

describe('Milestone 1: Scholarship role restriction', () => {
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

  it('blocks TEACHER from creating a learner with scholarship fields', async () => {
    const req: any = {
      user: { userId: 'teacher-1', role: 'TEACHER', roles: ['TEACHER'] },
      resolvedInstitutionType: 'PRIMARY_CBC',
      body: {
        firstName: 'Jane',
        lastName: 'Doe',
        dateOfBirth: '2015-01-01',
        gender: 'FEMALE',
        grade: 'GRADE_4',
        isScholarshipStudent: true,
        scholarshipType: 'FULL',
      },
    };

    await expect(controller.createLearner(req, mockRes())).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(prisma.learner.create).not.toHaveBeenCalled();
  });

  it('blocks TEACHER from modifying scholarship fields on updateLearner', async () => {
    (prisma.learner.findUnique as jest.Mock).mockResolvedValue({
      id: 'learner-1',
      isScholarshipStudent: false,
      scholarshipType: null,
      scholarshipAmount: null,
    });

    const req: any = {
      params: { id: 'learner-1' },
      user: { userId: 'teacher-1', role: 'TEACHER', roles: ['TEACHER'] },
      body: {
        isScholarshipStudent: true,
        scholarshipType: 'PARTIAL',
        scholarshipAmount: 5000,
      },
    };

    await expect(controller.updateLearner(req, mockRes())).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(prisma.learner.update).not.toHaveBeenCalled();
  });

  it('allows TEACHER to update non-scholarship fields when default scholarship values are unchanged', async () => {
    (prisma.learner.findUnique as jest.Mock).mockResolvedValue({
      id: 'learner-1',
      firstName: 'Jane',
      lastName: 'Doe',
      grade: 'GRADE_4',
      stream: 'A',
      status: 'ACTIVE',
      institutionType: 'PRIMARY_CBC',
      isScholarshipStudent: false,
      scholarshipType: null,
      scholarshipAmount: null,
    });
    (prisma.learner.update as jest.Mock).mockResolvedValue({
      id: 'learner-1',
      firstName: 'Janet',
      lastName: 'Doe',
      grade: 'GRADE_4',
      stream: 'A',
      status: 'ACTIVE',
      institutionType: 'PRIMARY_CBC',
      parent: null,
    });

    const req: any = {
      params: { id: 'learner-1' },
      user: { userId: 'teacher-1', role: 'TEACHER', roles: ['TEACHER'] },
      body: {
        firstName: 'Janet',
        isScholarshipStudent: false,
        scholarshipType: '',
        scholarshipAmount: '',
      },
    };
    const res = mockRes();

    await controller.updateLearner(req, res);
    expect(prisma.learner.update).toHaveBeenCalledTimes(1);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });
});
