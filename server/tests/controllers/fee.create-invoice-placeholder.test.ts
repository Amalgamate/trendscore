import { jest, describe, it, expect, beforeEach } from '@jest/globals';

const mockPrisma = {
  learner: { findUnique: jest.fn() },
  feeStructure: { findUnique: jest.fn() },
  feeInvoice: { findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn(), create: jest.fn() },
  $transaction: jest.fn(),
};

const mockTransaction = {
  $queryRaw: jest.fn(),
  feeInvoice: { findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn(), create: jest.fn() },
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

const placeholder = {
  id: 'placeholder-1',
  invoiceNumber: 'OB-2026-T2-ADM1',
  totalAmount: 1800,
  carryForwardAmount: 1800,
  paidAmount: 0,
  sponsorAmount: 0,
};

const calculation = {
  totalAmount: 11800,
  grossAmount: 10000,
  adjustmentAmount: 0,
  sponsorAmount: 0,
  studentAmount: 10000,
  transportAmount: 0,
  carryForwardAmount: 1800,
  calculationSnapshot: {},
  feeConfigurationId: null,
};

describe('FeeController createInvoice with an opening-balance placeholder', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (mockPrisma.$transaction as any) = jest.fn(async (callback: any) => callback(mockTransaction));
    (mockPrisma.learner.findUnique as any).mockResolvedValue({
      id: 'learner-1', firstName: 'A', lastName: 'B', grade: 'Grade 1', status: 'ACTIVE', archived: false, isTransportStudent: false,
    });
    (mockPrisma.feeStructure.findUnique as any).mockResolvedValue({
      id: 'structure-1', grade: 'Grade 1', feeItems: [],
    });
    // Previous-term query returns nothing; the placeholder is the only record of the B/F.
    (mockPrisma.feeInvoice.findMany as any).mockImplementation(async (args: any) => {
      if (args.select?.balance) return [];
      return [placeholder];
    });
    (mockTransaction.$queryRaw as any).mockResolvedValue([]);
    (mockTransaction.feeInvoice.findMany as any).mockResolvedValue([placeholder]);
    (mockTransaction.feeInvoice.update as any).mockImplementation(async (args: any) => ({
      id: args.where.id, invoiceNumber: placeholder.invoiceNumber, ...args.data,
    }));
    mockCalculateLearnerInvoice.mockResolvedValue(calculation);
    mockPostFeeInvoiceToLedger.mockResolvedValue({});
  });

  it('converts the imported B/F placeholder in place instead of rejecting as duplicate', async () => {
    const controller = new FeeController();
    const req = {
      body: { learnerId: 'learner-1', feeStructureId: 'structure-1', term: 'TERM_2', academicYear: 2026, dueDate: '2026-07-01' },
      user: { userId: 'accountant-1', role: 'ACCOUNTANT' },
    } as any;
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as any;

    await controller.createInvoice(req, res);

    // Carry-forward resolves to the placeholder's carried amount, not 0.
    expect(mockCalculateLearnerInvoice).toHaveBeenCalledWith(expect.objectContaining({ carryForwardAmount: 1800 }));
    expect(mockTransaction.feeInvoice.update).toHaveBeenCalledTimes(1);
    const updateArgs = (mockTransaction.feeInvoice.update as any).mock.calls[0][0];
    expect(updateArgs.where).toEqual({ id: 'placeholder-1' });
    expect(updateArgs.data).toEqual(expect.objectContaining({
      totalAmount: 11800,
      balance: 11800,
      carryForwardAmount: 1800,
      studentAmount: 10000,
      status: 'PENDING',
    }));
    expect(mockTransaction.feeInvoice.create).not.toHaveBeenCalled();
    expect(mockPostFeeInvoiceToLedger).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('still rejects when a genuine priced invoice exists for the period', async () => {
    const realInvoice = { ...placeholder, invoiceNumber: 'INV-2026-000001', totalAmount: 11800 };
    (mockPrisma.feeInvoice.findMany as any).mockImplementation(async (args: any) => {
      if (args.select?.balance) return [];
      return [realInvoice];
    });

    const controller = new FeeController();
    const req = {
      body: { learnerId: 'learner-1', feeStructureId: 'structure-1', term: 'TERM_2', academicYear: 2026, dueDate: '2026-07-01' },
      user: { userId: 'accountant-1', role: 'ACCOUNTANT' },
    } as any;
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as any;

    await expect(controller.createInvoice(req, res)).rejects.toThrow('An invoice for this period already exists for the student');
    expect(mockTransaction.feeInvoice.update).not.toHaveBeenCalled();
  });
});
