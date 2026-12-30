/**
 * Regression tests for FeeController.reversePayment.
 *
 * The original bug: reversing a payment did `transportPaid: { decrement }` and
 * `transportBalance: { increment }` blindly. When the invoice counters had
 * drifted (e.g. transportPaid already 5,000 while paidAmount was 0) the
 * reversal left transportPaid above paidAmount and transportBalance at 0 —
 * an impossible state that the UI then rendered as "Paid 13,000 / balance
 * 5,000" on an 18,000 invoice with a 5,000 transport component.
 *
 * These tests pin the invariants:
 *   - paidAmount / balance are the exact inverse of recording
 *   - transportPaid is re-derived from the payments still live
 *   - transportPaid never exceeds paidAmount
 *   - an approved waiver (which lowered balance without touching paidAmount)
 *     is NOT undone by a reversal
 *   - an already-archived payment cannot be reversed twice
 */

const mockPrisma: any = {
  feePayment: { findUnique: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
  feeInvoice: { update: jest.fn() },
  $transaction: jest.fn(),
};

jest.mock('../config/database', () => ({ __esModule: true, default: mockPrisma }));

jest.mock('../services/accounting.service', () => ({
  accountingService: {
    ensureDefaultAccountingSetup: jest.fn().mockResolvedValue(undefined),
    postPaymentReversalToLedger: jest.fn().mockResolvedValue(undefined),
  },
}));
jest.mock('../services/overpayment-credit.service', () => ({ overpaymentCreditService: {} }));
jest.mock('../services/compliance.service', () => ({ complianceService: {} }));
jest.mock('../services/sms.service', () => ({ SmsService: { sendSms: jest.fn() } }));
jest.mock('../services/whatsapp.service', () => ({ whatsappService: {} }));
jest.mock('../services/email.service', () => ({ EmailService: {} }));
jest.mock('../services/learnerFeeConfiguration.service', () => ({ calculateLearnerInvoice: jest.fn() }));
jest.mock('../services/parent-access.service', () => ({ parentAccessService: {} }));
jest.mock('../services/school-notification-trigger.service', () => ({
  SchoolNotificationTriggerService: { dispatch: jest.fn() },
  resolveParentUserId: jest.fn().mockResolvedValue(null),
}));
jest.mock('../services/finance-access.service', () => ({ assertCanViewFeeRecord: jest.fn() }));
jest.mock('../services/payment-resolver.service', () => ({ invalidateParentDashboardCache: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../services/inactiveBalance.service', () => ({ listInactiveBalances: jest.fn() }));
jest.mock('../services/mpesa-code.service', () => ({ assertMpesaCodeUnused: jest.fn() }));
jest.mock('../routes/bulk/fees.bulk', () => ({ isOpeningBalancePlaceholder: jest.fn() }));
jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { error: jest.fn(), info: jest.fn(), warn: jest.fn() },
}));

import { FeeController } from '../controllers/fee.controller';
import { accountingService } from '../services/accounting.service';

const controller = new FeeController();
const mockedAccounting = accountingService as unknown as {
  postPaymentReversalToLedger: jest.Mock;
};

function makeRes() {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

const INVOICE = {
  id: 'inv-1',
  invoiceNumber: 'INV-2027-000212',
  totalAmount: 18000,
  paidAmount: 18000,
  balance: 0,
  transportBilled: 5000,
  transportPaid: 5000,
  transportBalance: 0,
  sponsorAmount: 0,
  sponsorPaidAmount: 0,
  sponsorBalance: 0,
};

const PAYMENT = {
  id: 'pay-1',
  receiptNumber: 'RCP-2026-000003',
  invoiceId: 'inv-1',
  amount: 18000,
  transportAmount: 5000,
  paymentMethod: 'CASH',
  payerType: 'STUDENT',
  archived: false,
  notes: null,
  invoice: INVOICE,
};

/** Wire the transaction stub so updates are applied to a mutable invoice copy. */
function wireTransaction(invoiceState: any) {
  const state = { ...invoiceState };
  mockPrisma.$transaction.mockImplementation(async (fn: any) => {
    const tx = {
      feePayment: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue({ ...PAYMENT, archived: true }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      feeInvoice: {
        update: jest.fn().mockImplementation(async ({ data }: any) => {
          Object.assign(state, data);
          return { ...state };
        }),
      },
    };
    return fn(tx);
  });
  return state;
}

describe('FeeController.reversePayment', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.feePayment.findUnique.mockResolvedValue(PAYMENT);
    mockedAccounting.postPaymentReversalToLedger.mockResolvedValue(undefined);
  });

  it('reversing a full payment restores the full balance and zeroes transport', async () => {
    const state = wireTransaction(INVOICE);
    const res = makeRes();

    await controller.reversePayment(
      { params: { id: 'pay-1' }, body: { reason: 'test' }, user: { userId: 'admin-1', role: 'ADMIN' } } as any,
      res,
    );

    expect(state.paidAmount).toBe(0);
    expect(state.balance).toBe(18000);
    expect(state.transportPaid).toBe(0);
    expect(state.transportBalance).toBe(5000);
    expect(state.status).toBe('PENDING');
    expect(mockedAccounting.postPaymentReversalToLedger).toHaveBeenCalledTimes(1);
  });

  it('re-derives transportPaid from live payments when the counter had drifted', async () => {
    // The corrupted state from the Bilal Roba incident: the payment was
    // reversed once already (paidAmount 0) but the transport counter was not
    // rolled back (transportPaid 5000, transportBalance 0). Reversing the
    // remaining archived-state row must heal it rather than leave it stuck.
    const drifted = {
      ...INVOICE,
      paidAmount: 0,
      balance: 18000,
      transportPaid: 5000,
      transportBalance: 0,
    };
    const state = wireTransaction(drifted);
    mockPrisma.feePayment.findUnique.mockResolvedValue({
      ...PAYMENT,
      amount: 0,
      transportAmount: 0,
      invoice: drifted,
    });
    const res = makeRes();

    await controller.reversePayment(
      { params: { id: 'pay-1' }, body: {}, user: { userId: 'admin-1', role: 'ADMIN' } } as any,
      res,
    );

    expect(state.transportPaid).toBe(0);
    expect(state.transportBalance).toBe(5000);
    expect(state.paidAmount).toBe(0);
    expect(state.balance).toBe(18000);
    expect(state.status).toBe('PENDING');
  });

  it('keeps transportPaid from other live payments and never exceeds paidAmount', async () => {
    // Invoice 18,000 with 5,000 transport. Two payments were recorded:
    // 18,000 (5,000 to transport) and 3,000 (3,000 to transport) — the invoice
    // is overpaid and the counters reflect both. Reversing the 18,000 one
    // leaves the 3,000 payment live, so transport must follow it.
    const both = {
      ...INVOICE,
      paidAmount: 21000,
      balance: -3000,
      transportPaid: 5000,
      transportBalance: 0,
    };
    const state = wireTransaction(both);
    mockPrisma.feePayment.findUnique.mockResolvedValue({ ...PAYMENT, invoice: both });
    mockPrisma.$transaction.mockImplementation(async (fn: any) => {
      const tx = {
        feePayment: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUnique: jest.fn().mockResolvedValue({ ...PAYMENT, archived: true }),
          findMany: jest.fn().mockResolvedValue([
            { amount: 3000, transportAmount: 0, payerType: 'STUDENT' },
          ]),
        },
        feeInvoice: {
          update: jest.fn().mockImplementation(async ({ data }: any) => {
            Object.assign(state, data);
            return { ...state };
          }),
        },
      };
      return fn(tx);
    });
    const res = makeRes();

    await controller.reversePayment(
      { params: { id: 'pay-1' }, body: {}, user: { userId: 'admin-1', role: 'ADMIN' } } as any,
      res,
    );

    expect(state.paidAmount).toBe(3000);
    expect(state.transportPaid).toBe(0); // the live 3,000 went to tuition only
    expect(state.transportBalance).toBe(5000);
    expect(state.balance).toBe(15000);
    expect(state.status).toBe('PARTIAL');
  });

  it('does not undo an approved waiver when the payment is reversed', async () => {
    // Invoice 18,000; waiver of 2,000 approved (balance 16,000, paidAmount 0);
    // then a payment of 16,000 was recorded (paidAmount 16,000, balance 0).
    const waived = { ...INVOICE, totalAmount: 18000, paidAmount: 16000, balance: 0, transportBilled: 0, transportPaid: 0, transportBalance: 0 };
    const state = wireTransaction(waived);
    mockPrisma.feePayment.findUnique.mockResolvedValue({
      ...PAYMENT,
      amount: 16000,
      transportAmount: 0,
      invoice: waived,
    });
    const res = makeRes();

    await controller.reversePayment(
      { params: { id: 'pay-1' }, body: {}, user: { userId: 'admin-1', role: 'ADMIN' } } as any,
      res,
    );

    // Balance returns to 16,000 (18,000 - 2,000 waiver), NOT to 18,000.
    expect(state.balance).toBe(16000);
    expect(state.paidAmount).toBe(0);
  });

  it('refuses to reverse a payment that is already archived', async () => {
    mockPrisma.feePayment.findUnique.mockResolvedValue({ ...PAYMENT, archived: true });
    const res = makeRes();

    await expect(
      controller.reversePayment(
        { params: { id: 'pay-1' }, body: {}, user: { userId: 'admin-1', role: 'ADMIN' } } as any,
        res,
      ),
    ).rejects.toThrow('already been reversed');

    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects callers without an admin role', async () => {
    const res = makeRes();
    await expect(
      controller.reversePayment(
        { params: { id: 'pay-1' }, body: {}, user: { userId: 'u-1', role: 'TEACHER' } } as any,
        res,
      ),
    ).rejects.toThrow('Only ADMIN or SUPER_ADMIN');
  });
});
