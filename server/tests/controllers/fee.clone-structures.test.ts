import { jest, describe, it, expect, beforeEach } from '@jest/globals';

const mockPrisma = {
  feeStructure: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn() },
  $transaction: jest.fn(),
};

jest.mock('../../src/config/database', () => ({ __esModule: true, default: mockPrisma }));
jest.mock('../../src/config/productIdentity', () => ({ PRODUCT_DISPLAY_NAME: 'TrendSCORE' }));
jest.mock('../../src/services/sms.service', () => ({ SmsService: {} }));
jest.mock('../../src/services/whatsapp.service', () => ({ whatsappService: {} }));
jest.mock('../../src/services/accounting.service', () => ({ accountingService: {} }));
jest.mock('../../src/services/overpayment-credit.service', () => ({ overpaymentCreditService: {} }));
jest.mock('../../src/services/compliance.service', () => ({ complianceService: {} }));
jest.mock('../../src/services/email.service', () => ({ EmailService: {} }));
jest.mock('../../src/services/learnerFeeConfiguration.service', () => ({ calculateLearnerInvoice: jest.fn() }));
jest.mock('../../src/services/parent-access.service', () => ({ parentAccessService: {} }));
jest.mock('../../src/services/school-notification-trigger.service', () => ({ SchoolNotificationTriggerService: {} }));
jest.mock('../../src/services/finance-access.service', () => ({ assertCanViewFeeRecord: jest.fn() }));
jest.mock('../../src/utils/logger', () => ({ __esModule: true, default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

import { FeeController } from '../../src/controllers/fee.controller';

const makeRes = () => {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

const req = (body: any) => ({ body, user: { userId: 'admin-1' } } as any);

describe('FeeController cloneFeeStructures', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('copies every structure from the source year into an empty target year', async () => {
    (mockPrisma.feeStructure.findMany as any).mockResolvedValue([
      {
        id: 'src-1', name: 'Grade 1 Term 1 Fees 2026', description: 'Standard', grade: 'GRADE_1',
        term: 'TERM_1', academicYear: 2026, mandatory: true, active: true,
        feeItems: [{ feeTypeId: 'ft-tuition', amount: '5500', mandatory: true }],
      },
      {
        id: 'src-2', name: 'Grade 1 Term 2 Fees 2026', description: 'Standard', grade: 'GRADE_1',
        term: 'TERM_2', academicYear: 2026, mandatory: true, active: true,
        feeItems: [{ feeTypeId: 'ft-tuition', amount: '5500', mandatory: true }],
      },
    ]);
    (mockPrisma.feeStructure.findFirst as any).mockResolvedValue(null);
    (mockPrisma.feeStructure.create as any).mockImplementation(async ({ data }: any) => ({
      id: `new-${data.term}`, ...data,
    }));

    const res = makeRes();
    await FeeController.prototype.cloneFeeStructures.call(
      new FeeController(),
      req({ sourceAcademicYear: 2026, targetAcademicYear: 2027, grade: 'GRADE_1' }),
      res,
    );

    expect(mockPrisma.feeStructure.create).toHaveBeenCalledTimes(2);
    const firstCreate = (mockPrisma.feeStructure.create as any).mock.calls[0][0].data;
    expect(firstCreate.academicYear).toBe(2027);
    // The year in the label is rewritten so the sheet header reads 2027.
    expect(firstCreate.name).toBe('Grade 1 Term 1 Fees 2027');
    expect(firstCreate.createdBy).toBe('admin-1');
    expect(firstCreate.feeItems.create[0]).toEqual({
      feeTypeId: 'ft-tuition', amount: '5500', mandatory: true,
    });

    const body = (res.json as any).mock.calls[0][0];
    expect(body.data.createdCount).toBe(2);
    expect(body.data.skippedCount).toBe(0);
  });

  it('is idempotent: structures already present in the target year are skipped', async () => {
    (mockPrisma.feeStructure.findMany as any).mockResolvedValue([
      {
        id: 'src-1', name: 'Grade 1 Term 1 Fees 2026', description: null, grade: 'GRADE_1',
        term: 'TERM_1', academicYear: 2026, mandatory: true, active: true, feeItems: [],
      },
      {
        id: 'src-2', name: 'Grade 1 Term 2 Fees 2026', description: null, grade: 'GRADE_1',
        term: 'TERM_2', academicYear: 2026, mandatory: true, active: true, feeItems: [],
      },
    ]);
    // Term 1 already cloned, Term 2 still missing.
    (mockPrisma.feeStructure.findFirst as any).mockImplementation(async ({ where }: any) =>
      where.term === 'TERM_1' ? { id: 'existing-t1', name: 'Grade 1 Term 1 Fees 2027' } : null);
    (mockPrisma.feeStructure.create as any).mockResolvedValue({ id: 'new-t2' });

    const res = makeRes();
    await FeeController.prototype.cloneFeeStructures.call(
      new FeeController(),
      req({ sourceAcademicYear: 2026, targetAcademicYear: 2027, grade: 'GRADE_1' }),
      res,
    );

    expect(mockPrisma.feeStructure.create).toHaveBeenCalledTimes(1);
    const body = (res.json as any).mock.calls[0][0];
    expect(body.data.createdCount).toBe(1);
    expect(body.data.skippedCount).toBe(1);
    expect(body.data.skipped[0].id).toBe('existing-t1');
  });

  it('applies the uplift percent to every fee item amount', async () => {
    (mockPrisma.feeStructure.findMany as any).mockResolvedValue([
      {
        id: 'src-1', name: 'Grade 1 Term 1 Fees 2026', description: null, grade: 'GRADE_1',
        term: 'TERM_1', academicYear: 2026, mandatory: true, active: true,
        feeItems: [{ feeTypeId: 'ft-tuition', amount: '5500', mandatory: true }],
      },
    ]);
    (mockPrisma.feeStructure.findFirst as any).mockResolvedValue(null);
    (mockPrisma.feeStructure.create as any).mockResolvedValue({ id: 'new' });

    const res = makeRes();
    await FeeController.prototype.cloneFeeStructures.call(
      new FeeController(),
      req({ sourceAcademicYear: 2026, targetAcademicYear: 2027, grade: 'GRADE_1', upliftPercent: 10 }),
      res,
    );

    const data = (mockPrisma.feeStructure.create as any).mock.calls[0][0].data;
    expect(data.feeItems.create[0].amount).toBe('6050');
  });

  it('rejects a source year that has no structures instead of silently doing nothing', async () => {
    (mockPrisma.feeStructure.findMany as any).mockResolvedValue([]);

    await expect(
      FeeController.prototype.cloneFeeStructures.call(
        new FeeController(),
        req({ sourceAcademicYear: 2025, targetAcademicYear: 2027, grade: 'GRADE_1' }),
        makeRes(),
      ),
    ).rejects.toThrow(/No fee structures found/);
  });

  it('rejects cloning a year onto itself', async () => {
    await expect(
      FeeController.prototype.cloneFeeStructures.call(
        new FeeController(),
        req({ sourceAcademicYear: 2027, targetAcademicYear: 2027, grade: 'GRADE_1' }),
        makeRes(),
      ),
    ).rejects.toThrow(/must differ/);
  });
});
