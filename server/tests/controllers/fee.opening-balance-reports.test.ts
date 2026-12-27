/**
 * Fee reports — the active fee roll only.
 *
 * Regression for the opening-balance doubling: importing fee balances wrote
 * two invoices per learner — the SOURCE-period history row (what the old
 * system reported) and the TARGET-period B/F placeholder. The history row sat
 * on the active fee roll, so Fee Reports counted each learner's brought-forward
 * balance twice: Zawadi read 206 invoices and 1,102,100 KES outstanding
 * against 103 imported learners and 551,050 KES imported.
 *
 * The import now archives its source rows (archivedReason =
 * OPENING_BALANCE_SOURCE). These tests pin the read side:
 *   1. the report queries (invoices list, invoices totals, CSV export) never
 *      return archived invoices;
 *   2. the stats query excludes archived rows from every total.
 */

const mockPrisma: any = {
  feeInvoice: {
    findMany: jest.fn(),
    count: jest.fn(),
    aggregate: jest.fn(),
    groupBy: jest.fn(),
    // Used by the overpaid-invoice aggregate (paidAmount > totalAmount).
    fields: { totalAmount: { _prismaFieldRef: 'totalAmount' } },
  },
  feeWaiver: { aggregate: jest.fn() },
  feePayment: { groupBy: jest.fn() },
  learner: { findMany: jest.fn() },
};

jest.mock('../../src/config/database', () => ({
  __esModule: true,
  default: mockPrisma,
}));
jest.mock('../../src/config/productIdentity', () => ({ PRODUCT_DISPLAY_NAME: 'TrendSCORE' }));
jest.mock('../../src/services/sms.service', () => ({ SmsService: { sendFeeInvoiceNotification: jest.fn() } }));
jest.mock('../../src/services/whatsapp.service', () => ({ whatsappService: { sendMessage: jest.fn() } }));
jest.mock('../../src/services/accounting.service', () => ({ accountingService: {} }));
jest.mock('../../src/services/overpayment-credit.service', () => ({ overpaymentCreditService: {} }));
jest.mock('../../src/services/compliance.service', () => ({ complianceService: { syncInvoiceToETIMS: jest.fn() } }));
jest.mock('../../src/services/email.service', () => ({ EmailService: {} }));
jest.mock('../../src/services/learnerFeeConfiguration.service', () => ({ calculateLearnerInvoice: jest.fn() }));
jest.mock('../../src/services/parent-access.service', () => ({ parentAccessService: {} }));
jest.mock('../../src/services/school-notification-trigger.service', () => ({ SchoolNotificationTriggerService: {} }));
jest.mock('../../src/services/finance-access.service', () => ({ assertCanViewFeeRecord: jest.fn() }));
jest.mock('../../src/services/inactiveBalance.service', () => ({
  listInactiveBalances: jest.fn(),
  retireInactiveLearnerInvoices: jest.fn(),
  INACTIVE_BALANCE_REASON: 'INACTIVE_STUDENT_BALANCE',
}));
jest.mock('../../src/utils/logger', () => ({
  __esModule: true,
  default: { error: jest.fn(), info: jest.fn(), warn: jest.fn() },
}));

import { feeController } from '../../src/controllers/fee.controller';

function makeRes() {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  res.setHeader = jest.fn().mockReturnValue(res);
  res.send = jest.fn().mockReturnValue(res);
  return res;
}

const req = (query: Record<string, any> = {}) =>
  ({
    query,
    params: {},
    user: { userId: 'admin-1', role: 'ADMIN' },
    resolvedInstitutionType: 'PRIMARY_CBC',
  } as any);

function primeEmpty() {
  mockPrisma.feeInvoice.findMany.mockResolvedValue([]);
  mockPrisma.feeInvoice.count.mockResolvedValue(0);
  mockPrisma.feeInvoice.aggregate.mockResolvedValue({ _sum: {}, _count: 0 });
  mockPrisma.feeInvoice.groupBy.mockResolvedValue([]);
  mockPrisma.feeWaiver.aggregate.mockResolvedValue({ _sum: {} });
  mockPrisma.feePayment.groupBy.mockResolvedValue([]);
  mockPrisma.learner.findMany.mockResolvedValue([]);
}

const whereOf = (mock: any, callIndex = 0) => mock.mock.calls[callIndex][0].where;

describe('fee reports — archived invoices stay off the active fee roll', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    primeEmpty();
  });

  it('getAllInvoices only lists non-archived invoices by default', async () => {
    await feeController.getAllInvoices(req({ term: 'TERM_1', academicYear: '2027' }), makeRes());

    const where = whereOf(mockPrisma.feeInvoice.findMany);
    expect(where.archived).toBe(false);
    expect(where.term).toBe('TERM_1');
    expect(where.academicYear).toBe(2027);
    // Count and totals aggregates share the same filter as the list.
    expect(whereOf(mockPrisma.feeInvoice.count).archived).toBe(false);
    expect(whereOf(mockPrisma.feeInvoice.aggregate).archived).toBe(false);
  });

  it('getAllInvoices can still include archived rows when explicitly asked', async () => {
    await feeController.getAllInvoices(req({ includeArchived: 'true' }), makeRes());
    expect(whereOf(mockPrisma.feeInvoice.findMany).archived).toBeUndefined();
  });

  it('getInvoiceAggregates (totals row) only sums non-archived invoices', async () => {
    await feeController.getInvoiceAggregates(req({ academicYear: '2027' }), makeRes());
    expect(whereOf(mockPrisma.feeInvoice.findMany).archived).toBe(false);
  });

  it('exportInvoices excludes archived invoices from the CSV', async () => {
    await feeController.exportInvoices(req({ term: 'TERM_1' }), makeRes());
    expect(whereOf(mockPrisma.feeInvoice.findMany).archived).toBe(false);
  });

  it('getPaymentStats excludes archived rows from counts, totals and grade breakdown', async () => {
    await feeController.getPaymentStats(req({ academicYear: '2027', term: 'TERM_1' }), makeRes());

    // [0] count, [1] groupBy status totals, [2] overdue count, [3] groupBy learnerId
    for (const [mock, index] of [
      [mockPrisma.feeInvoice.count, 0],
      [mockPrisma.feeInvoice.groupBy, 0],
      [mockPrisma.feeInvoice.count, 1],
      [mockPrisma.feeInvoice.groupBy, 1],
    ] as any[]) {
      expect(whereOf(mock, index).archived).toBe(false);
    }
  });
});
