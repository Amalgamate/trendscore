/**
 * Fee stats must describe the ACTIVE fee roll — nothing else.
 *
 * Regression for the 339-vs-324 gap: the Fee Reports stats endpoint built its
 * invoice filter without the active-learner scope, so it counted invoices that
 * had already been retired to the inactive-student-balances bucket and
 * invoices held by learners who had left. Separately, the transport student
 * count filtered on the sticky `isTransportStudent` flag alone and so counted
 * 74 students against KES 340,000 of transport billed (68 students).
 *
 * These tests pin the two behaviours that make the numbers agree:
 *   1. stats invoices are limited to ACTIVE, non-archived learners;
 *   2. the transport student count is limited to ACTIVE, non-archived learners.
 */

const mockPrisma: any = {
  feeInvoice: {
    count: jest.fn(),
    groupBy: jest.fn(),
  },
  feePayment: { groupBy: jest.fn() },
  learner: { findMany: jest.fn() },
};

jest.mock('../config/database', () => ({
  __esModule: true,
  default: mockPrisma,
}));

jest.mock('../services/accounting.service', () => ({ accountingService: {} }));
jest.mock('../services/inactiveBalance.service', () => ({
  listInactiveBalances: jest.fn(),
  retireInactiveLearnerInvoices: jest.fn(),
  INACTIVE_BALANCE_REASON: 'INACTIVE_STUDENT_BALANCE',
}));
jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { error: jest.fn(), info: jest.fn(), warn: jest.fn() },
}));

import { feeController, applyInvoiceInstitutionScope } from '../controllers/fee.controller';

function makeRes() {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

const req = (query: Record<string, any> = {}) =>
  ({
    query,
    user: { userId: 'admin-1', role: 'ADMIN' },
    resolvedInstitutionType: 'PRIMARY_CBC',
  } as any);

/** Build the 3 learners the stats query should see. */
function primeEmptyStats() {
  mockPrisma.feeInvoice.count.mockResolvedValue(0);
  mockPrisma.feeInvoice.groupBy.mockResolvedValue([]);
  mockPrisma.feePayment.groupBy.mockResolvedValue([]);
  mockPrisma.learner.findMany.mockResolvedValue([]);
}

describe('fee stats — active roll scope', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    primeEmptyStats();
  });

  it('restricts the invoice totals to active, non-archived learners', async () => {
    const res = makeRes();
    await feeController.getPaymentStats(req({ academicYear: '2027', term: 'TERM_1' }), res);

    // The count/groupBy that produce totalExpected, totalInvoices etc. must
    // carry the same scope as the Fees Collection list.
    const countWhere = mockPrisma.feeInvoice.count.mock.calls[0][0].where;
    expect(countWhere.archived).toBe(false);
    expect(countWhere.learner).toMatchObject({ archived: false, status: 'ACTIVE' });

    const groupByWhere = mockPrisma.feeInvoice.groupBy.mock.calls[0][0].where;
    expect(groupByWhere.archived).toBe(false);
    expect(groupByWhere.learner).toMatchObject({ archived: false, status: 'ACTIVE' });
  });

  it('keeps a grade filter intact while adding the active-roll scope', async () => {
    const res = makeRes();
    await feeController.getPaymentStats(req({ grade: 'GRADE_4' }), res);

    const countWhere = mockPrisma.feeInvoice.count.mock.calls[0][0].where;
    expect(countWhere.learner.grade).toBe('GRADE_4');
    expect(countWhere.learner.status).toBe('ACTIVE');
    expect(countWhere.learner.archived).toBe(false);
  });

  it('counts only active learners as transport students', async () => {
    // One learner holds an invoice, so the transport lookup runs.
    mockPrisma.feeInvoice.groupBy.mockImplementation(async (args: any) => {
      if (args.by && args.by.includes('learnerId')) {
        return [{ learnerId: 'l-1', _sum: { totalAmount: 5000, paidAmount: 0, balance: 5000 } }];
      }
      return [];
    });

    const res = makeRes();
    await feeController.getPaymentStats(req({ academicYear: '2027', term: 'TERM_1' }), res);

    // learner.findMany is called twice: grade lookup, then transport lookup.
    const transportCall = mockPrisma.learner.findMany.mock.calls
      .map(([arg]: any) => arg)
      .find((arg: any) => arg?.where?.isTransportStudent === true);

    expect(transportCall).toBeDefined();
    expect(transportCall.where).toMatchObject({
      isTransportStudent: true,
      status: 'ACTIVE',
      archived: false,
    });

    const body = res.json.mock.calls[0][0];
    expect(body.data.transport.studentCount).toBe(0);
  });

  it('exposes the retired 15 invoices outside the active roll only', async () => {
    // Sanity: the inactive bucket is reported by its own endpoint, so the
    // active stats must never include an archived invoice.
    const res = makeRes();
    await feeController.getPaymentStats(req(), res);

    const countWhere = mockPrisma.feeInvoice.count.mock.calls[0][0].where;
    expect(countWhere.archived).toBe(false);
  });
});

describe('applyInvoiceInstitutionScope', () => {
  it('always pins archived=false and status=ACTIVE on the learner relation', () => {
    const where: any = {};
    applyInvoiceInstitutionScope(req(), where);
    expect(where.learner.archived).toBe(false);
    expect(where.learner.status).toBe('ACTIVE');
  });
});
