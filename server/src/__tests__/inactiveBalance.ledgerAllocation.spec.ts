/**
 * retireInactiveLearnerInvoices — ledger allocation for opening-balance
 * placeholders.
 *
 * Opening-balance placeholders (invoiceNumber OB-*) are created by the
 * balance importer WITHOUT a ledger entry. When the learner leaves the roll
 * the retirement step used to call reverseFeeInvoiceLedger(), which returns
 * null for those rows — so the carry-forward was archived but never allocated
 * in the ledger. These tests pin that the carry-forward is now posted
 * (Dr 1100 AR / Cr 4000 Tuition) when no entry exists, and that an invoice
 * that DOES have a posted entry is still reversed (not posted twice).
 */

const mockPrisma: any = {
  feeInvoice: { findMany: jest.fn(), update: jest.fn() },
  changeHistory: { create: jest.fn().mockResolvedValue({}) },
};

jest.mock('../config/database', () => ({ __esModule: true, default: mockPrisma }));

const reverseFeeInvoiceLedger = jest.fn();
const postFeeInvoiceToLedger = jest.fn();
jest.mock('../services/accounting.service', () => ({
  accountingService: { reverseFeeInvoiceLedger, postFeeInvoiceToLedger },
}));
jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { error: jest.fn(), info: jest.fn(), warn: jest.fn() },
}));

import { retireInactiveLearnerInvoices } from '../services/inactiveBalance.service';

const LEARNER = {
  id: 'learner-1', firstName: 'RAYAN', lastName: 'ALI', admissionNumber: 'ADM-2026-1030', status: 'GRADUATED',
};

function invoice(overrides: Record<string, any> = {}) {
  return {
    id: 'inv-1',
    invoiceNumber: 'OB-2027-T1-1030',
    learnerId: 'learner-1',
    totalAmount: 4000,
    carryForwardAmount: 4000,
    paidAmount: 0,
    transportPaid: 0,
    sponsorPaidAmount: 0,
    transportBilled: 0,
    payments: [],
    learner: LEARNER,
    createdAt: new Date('2026-12-28T19:42:02.000Z'),
    ...overrides,
  };
}

describe('retireInactiveLearnerInvoices — ledger allocation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.feeInvoice.findMany.mockResolvedValue([invoice()]);
    mockPrisma.feeInvoice.update.mockResolvedValue({});
  });

  it('posts the carry-forward when the invoice has no ledger entry', async () => {
    reverseFeeInvoiceLedger.mockResolvedValue(null);
    postFeeInvoiceToLedger.mockResolvedValue({ id: 'entry-1' });

    const result = await retireInactiveLearnerInvoices(['learner-1'], { userId: 'admin-1' });

    expect(result.archived).toBe(1);
    expect(result.reversed).toBe(0);
    expect(result.posted).toBe(1);
    expect(result.retainedBalance).toBe(4000);

    expect(postFeeInvoiceToLedger).toHaveBeenCalledWith(
      expect.objectContaining({
        invoiceNumber: 'OB-2027-T1-1030',
        totalAmount: 4000,
        transportBilled: 0,
      }),
      expect.anything(),
    );

    expect(mockPrisma.feeInvoice.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'inv-1' },
        data: expect.objectContaining({
          archived: true,
          archivedReason: 'INACTIVE_STUDENT_BALANCE',
          balance: 4000,
          transportBilled: 0,
          transportPaid: 0,
          transportBalance: 0,
        }),
      }),
    );
  });

  it('reverses an existing ledger entry instead of posting a second one', async () => {
    reverseFeeInvoiceLedger.mockResolvedValue({ id: 'cancel-1' });

    const result = await retireInactiveLearnerInvoices(['learner-1'], { userId: 'admin-1' });

    expect(result.reversed).toBe(1);
    expect(result.posted).toBe(0);
    expect(postFeeInvoiceToLedger).not.toHaveBeenCalled();
  });

  it('does not post when the carry-forward is zero', async () => {
    mockPrisma.feeInvoice.findMany.mockResolvedValue([
      invoice({ totalAmount: 0, carryForwardAmount: 0 }),
    ]);
    reverseFeeInvoiceLedger.mockResolvedValue(null);

    const result = await retireInactiveLearnerInvoices(['learner-1'], { userId: 'admin-1' });

    expect(result.archived).toBe(1);
    expect(result.posted).toBe(0);
    expect(postFeeInvoiceToLedger).not.toHaveBeenCalled();
  });

  it('skips invoices that already carry payments', async () => {
    mockPrisma.feeInvoice.findMany.mockResolvedValue([
      invoice({ payments: [{ id: 'p-1' }], paidAmount: 1000 }),
    ]);

    const result = await retireInactiveLearnerInvoices(['learner-1'], { userId: 'admin-1' });

    expect(result.archived).toBe(0);
    expect(result.skippedPaid).toBe(1);
    expect(reverseFeeInvoiceLedger).not.toHaveBeenCalled();
    expect(postFeeInvoiceToLedger).not.toHaveBeenCalled();
  });
});
