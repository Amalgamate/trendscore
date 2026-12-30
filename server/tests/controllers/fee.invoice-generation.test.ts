import { jest, describe, it, expect, beforeEach } from '@jest/globals';

const mockPrisma = {
  learner: { findMany: jest.fn(), findUnique: jest.fn() },
  feeStructure: { findMany: jest.fn(), findUnique: jest.fn() },
  feeInvoice: { findMany: jest.fn(), findFirst: jest.fn() },
  $transaction: jest.fn(),
};

const mockTransaction = {
  $queryRaw: jest.fn(),
  feeInvoice: { findMany: jest.fn(), create: jest.fn(), update: jest.fn() },
};

const mockCalculateLearnerInvoice = jest.fn<(...args: any[]) => Promise<any>>();
const mockPostFeeInvoiceToLedger = jest.fn<(...args: any[]) => Promise<any>>();

jest.mock('../../src/config/database', () => ({ __esModule: true, default: mockPrisma }));
jest.mock('../../src/config/productIdentity', () => ({ PRODUCT_DISPLAY_NAME: 'TrendSCORE' }));
jest.mock('../../src/services/sms.service', () => ({ SmsService: { sendFeeInvoiceNotification: jest.fn() } }));
jest.mock('../../src/services/whatsapp.service', () => ({ whatsappService: { sendMessage: jest.fn() } }));
jest.mock('../../src/services/accounting.service', () => ({
  accountingService: {
    postFeeInvoiceToLedger: (...args: any[]) => mockPostFeeInvoiceToLedger(...args),
    ensureDefaultAccountingSetup: jest.fn(),
  },
}));
jest.mock('../../src/services/overpayment-credit.service', () => ({ overpaymentCreditService: {} }));
jest.mock('../../src/services/compliance.service', () => ({ complianceService: { syncInvoiceToETIMS: jest.fn() } }));
jest.mock('../../src/services/email.service', () => ({ EmailService: {} }));
jest.mock('../../src/services/learnerFeeConfiguration.service', () => ({
  calculateLearnerInvoice: (...args: any[]) => mockCalculateLearnerInvoice(...args),
}));
jest.mock('../../src/services/parent-access.service', () => ({ parentAccessService: {} }));
jest.mock('../../src/services/school-notification-trigger.service', () => ({
  SchoolNotificationTriggerService: {
    onInvoiceGenerated: jest.fn(async () => undefined),
    onFeePaymentRecorded: jest.fn(async () => undefined),
    dispatch: jest.fn(async () => undefined),
  },
}));
jest.mock('../../src/services/finance-access.service', () => ({ assertCanViewFeeRecord: jest.fn() }));
jest.mock('../../src/utils/logger', () => ({ __esModule: true, default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

import { FeeController } from '../../src/controllers/fee.controller';

const baseCalculation = {
  totalAmount: 1000,
  grossAmount: 1000,
  adjustmentAmount: 0,
  sponsorAmount: 0,
  studentAmount: 1000,
  transportAmount: 0,
  carryForwardAmount: 0,
  calculationSnapshot: {},
  feeConfigurationId: null,
};

function makeRes() {
  return {
    status: jest.fn().mockReturnThis(),
    json: jest.fn(),
  } as any;
}

describe('FeeController bulk invoice generation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (mockPrisma.$transaction as any) = jest.fn(async (callback: any) => callback(mockTransaction));
    (mockPrisma.learner.findMany as any).mockResolvedValue([
      { id: 'learner-1', grade: 'Grade 1', isTransportStudent: false },
      { id: 'learner-2', grade: 'Grade 1', isTransportStudent: false },
    ]);
    (mockPrisma.feeStructure.findMany as any).mockResolvedValue([
      { id: 'structure-1', grade: 'Grade 1', feeItems: [] },
    ]);
    (mockPrisma.feeInvoice.findMany as any).mockResolvedValue([]);
    (mockTransaction.$queryRaw as any).mockResolvedValue([]);
    (mockTransaction.feeInvoice.findMany as any).mockImplementation(async (args: any) => {
      if (args.select?.invoiceNumber && !args.select?.learnerId) return [{ invoiceNumber: 'INV-2026-000004' }];
      // Simulate another invoice request winning after this request's preflight.
      return [{ id: 'inv-1', learnerId: 'learner-1', invoiceNumber: 'INV-2026-000001', totalAmount: 1000, carryForwardAmount: 0, paidAmount: 0, sponsorAmount: 0 }];
    });
    (mockTransaction.feeInvoice.create as any).mockResolvedValue({ id: 'invoice-5', invoiceNumber: 'INV-2026-000005' });
    (mockTransaction.feeInvoice.update as any).mockImplementation(async (args: any) => ({ id: args.where.id, invoiceNumber: 'OB-2026-T2-ADM1', ...args.data }));
    mockCalculateLearnerInvoice.mockResolvedValue(baseCalculation);
    mockPostFeeInvoiceToLedger.mockResolvedValue({});
  });

  it('rechecks active invoices inside the locked transaction and only creates missing invoices', async () => {
    const controller = new FeeController();
    const req = {
      body: { scope: 'WHOLE_SCHOOL', term: 'TERM_2', academicYear: 2026, dueDate: '2026-07-01' },
      user: { userId: 'accountant-1', role: 'ACCOUNTANT' },
    } as any;
    const res = makeRes();

    await controller.bulkGenerateInvoices(req, res);

    expect(mockPrisma.$transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: 'Serializable' }));
    expect(mockTransaction.$queryRaw).toHaveBeenCalledTimes(1);
    const currentInvoiceQuery = (mockTransaction.feeInvoice.findMany as any).mock.calls.find((call: any[]) => call[0].select?.learnerId);
    expect(currentInvoiceQuery[0].where).toEqual(expect.objectContaining({
      archived: false,
      status: { not: 'CANCELLED' },
    }));
    expect(mockTransaction.feeInvoice.create).toHaveBeenCalledTimes(1);
    expect((mockTransaction.feeInvoice.create as any).mock.calls[0][0].data.learnerId).toBe('learner-2');
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, count: 1 }));
  });

  it('converts an opening-balance placeholder in place to term fee + carried B/F instead of skipping it', async () => {
    const placeholder = {
      id: 'placeholder-1',
      learnerId: 'learner-1',
      invoiceNumber: 'OB-2026-T2-ADM1',
      totalAmount: 1800,
      carryForwardAmount: 1800,
      paidAmount: 0,
      sponsorAmount: 0,
    };
    (mockPrisma.learner.findMany as any).mockResolvedValue([
      { id: 'learner-1', grade: 'Grade 1', isTransportStudent: false },
    ]);
    // Pre-flight sees the placeholder; previous-term history is the imported row.
    (mockPrisma.feeInvoice.findMany as any).mockImplementation(async (args: any) => {
      if (args.select?.carryForwardAmount) return [placeholder];
      return [];
    });
    (mockTransaction.feeInvoice.findMany as any).mockImplementation(async (args: any) => {
      if (args.select?.invoiceNumber && !args.select?.learnerId) return [{ invoiceNumber: 'INV-2026-000004' }];
      return [placeholder];
    });
    mockCalculateLearnerInvoice.mockResolvedValue({
      ...baseCalculation,
      totalAmount: 11800,
      studentAmount: 10000,
      carryForwardAmount: 1800,
    });

    const controller = new FeeController();
    const req = {
      body: { scope: 'WHOLE_SCHOOL', term: 'TERM_2', academicYear: 2026, dueDate: '2026-07-01' },
      user: { userId: 'accountant-1', role: 'ACCOUNTANT' },
    } as any;
    const res = makeRes();

    await controller.bulkGenerateInvoices(req, res);

    expect(mockCalculateLearnerInvoice).toHaveBeenCalledWith(expect.objectContaining({ carryForwardAmount: 1800 }));
    expect(mockTransaction.feeInvoice.update).toHaveBeenCalledTimes(1);
    const updateArgs = (mockTransaction.feeInvoice.update as any).mock.calls[0][0];
    expect(updateArgs.where).toEqual({ id: 'placeholder-1' });
    expect(updateArgs.data).toEqual(expect.objectContaining({
      totalAmount: 11800,
      balance: 11800,
      studentAmount: 10000,
      carryForwardAmount: 1800,
      status: 'PENDING',
    }));
    expect(mockTransaction.feeInvoice.create).not.toHaveBeenCalled();
    expect(mockPostFeeInvoiceToLedger).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, count: 1 }));
  });

  it('leaves a learner with a genuine (already-priced) invoice skipped', async () => {
    const realInvoice = {
      id: 'inv-1',
      learnerId: 'learner-1',
      invoiceNumber: 'INV-2026-000001',
      totalAmount: 11800,
      carryForwardAmount: 1800,
      paidAmount: 0,
      sponsorAmount: 0,
    };
    (mockPrisma.learner.findMany as any).mockResolvedValue([
      { id: 'learner-1', grade: 'Grade 1', isTransportStudent: false },
    ]);
    (mockPrisma.feeInvoice.findMany as any).mockImplementation(async (args: any) => {
      if (args.select?.carryForwardAmount) return [realInvoice];
      return [];
    });

    const controller = new FeeController();
    const req = {
      body: { scope: 'WHOLE_SCHOOL', term: 'TERM_2', academicYear: 2026, dueDate: '2026-07-01' },
      user: { userId: 'accountant-1', role: 'ACCOUNTANT' },
    } as any;
    const res = makeRes();

    await controller.bulkGenerateInvoices(req, res);

    expect(mockTransaction.feeInvoice.update).not.toHaveBeenCalled();
    expect(mockTransaction.feeInvoice.create).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ count: 0 }));
  });
});
