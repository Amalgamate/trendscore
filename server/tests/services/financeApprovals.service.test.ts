import { jest, describe, it, expect, beforeEach } from '@jest/globals';
import type { Mock } from 'jest-mock';

// ── Mock Prisma ──────────────────────────────────────────────────────────────
const mockPrisma: any = {
  learnerFeeConfiguration: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    updateMany: jest.fn(),
  },
  feeWaiver: {
    findMany: jest.fn(),
  },
  refund: {
    findMany: jest.fn(),
  },
  feePayment: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  user: {
    findMany: jest.fn(),
  },
};

jest.mock('../../src/config/database', () => ({
  __esModule: true,
  default: mockPrisma,
}));

jest.mock('../../src/utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

jest.mock('../../src/controllers/learnerFeeConfiguration.controller', () => ({
  learnerFeeConfigurationController: { approve: jest.fn() },
}));

jest.mock('../../src/controllers/feeWaiver.controller', () => ({
  feeWaiverController: { approveWaiver: jest.fn(), rejectWaiver: jest.fn() },
}));

jest.mock('../../src/services/refund.service', () => ({
  refundService: { approveRefund: jest.fn(), rejectRefund: jest.fn() },
}));

jest.mock('../../src/controllers/fee.controller', () => ({
  feeController: { approveMarkPaid: jest.fn() },
}));

import { financeApprovalsService } from '../../src/services/financeApprovals.service';
import { learnerFeeConfigurationController } from '../../src/controllers/learnerFeeConfiguration.controller';
import { feeWaiverController } from '../../src/controllers/feeWaiver.controller';
import { refundService } from '../../src/services/refund.service';
import { feeController } from '../../src/controllers/fee.controller';

const learner = (over: any = {}) => ({
  firstName: 'Jane',
  lastName: 'Doe',
  admissionNumber: 'ADM-001',
  grade: 'Grade 5',
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockPrisma.learnerFeeConfiguration.findMany.mockResolvedValue([]);
  mockPrisma.feeWaiver.findMany.mockResolvedValue([]);
  mockPrisma.refund.findMany.mockResolvedValue([]);
  mockPrisma.feePayment.findMany.mockResolvedValue([]);
  mockPrisma.user.findMany.mockResolvedValue([]);
});

describe('financeApprovalsService.listPending', () => {
  it('collects all four queues into one normalized, newest-first list with totals', async () => {
    mockPrisma.learnerFeeConfiguration.findMany.mockResolvedValue([
      {
        id: 'cfg-1',
        name: 'Bursary',
        scholarshipType: 'FULL',
        scholarshipAmount: null,
        fullExemption: true,
        sponsorName: 'County',
        sponsorReference: null,
        reason: 'Top performer',
        notes: null,
        startTerm: 'TERM_1',
        startAcademicYear: 2027,
        endTerm: 'TERM_3',
        endAcademicYear: 2027,
        adjustments: null,
        createdAt: new Date('2026-12-20T08:00:00Z'),
        createdById: 'user-1',
        status: 'PENDING_APPROVAL',
        learner: learner(),
      },
    ]);
    mockPrisma.user.findMany.mockResolvedValue([{ id: 'user-1', firstName: 'Grace', lastName: 'Njeri' }]);

    mockPrisma.feeWaiver.findMany.mockResolvedValue([
      {
        id: 'w-1',
        invoiceId: 'inv-1',
        amountWaived: 5000,
        reason: 'Hardship',
        waiverCategory: 'HARDSHIP',
        createdAt: new Date('2026-12-21T08:00:00Z'),
        createdById: 'user-2',
        status: 'PENDING',
        invoice: { invoiceNumber: 'INV-9', balance: 10000, totalAmount: 15000, learner: learner() },
        createdBy: { id: 'user-2', firstName: 'Paul', lastName: 'Kimani' },
      },
    ]);

    mockPrisma.refund.findMany.mockResolvedValue([
      {
        id: 'r-1',
        amount: 3000,
        reason: 'Overpaid',
        method: 'CASH',
        paymentId: 'pay-1',
        invoiceId: 'inv-1',
        advanceCreditParentId: null,
        notes: null,
        approvalRequestId: null,
        submittedById: 'user-3',
        submittedAt: new Date('2026-12-22T08:00:00Z'),
        createdAt: new Date('2026-12-22T07:00:00Z'),
        status: 'PENDING',
        learner: learner(),
        invoice: { invoiceNumber: 'INV-9' },
        payment: { receiptNumber: 'RCP-3' },
        submittedBy: { id: 'user-3', firstName: 'Mary', lastName: 'Wambui' },
      },
    ]);

    mockPrisma.feePayment.findMany.mockResolvedValue([
      {
        id: 'pay-9',
        invoiceId: 'inv-2',
        amount: 7000,
        notes: 'Marked as paid manually',
        receiptNumber: 'RCP-9',
        referenceNumber: 'REF-9',
        paymentMethod: 'CASH',
        paymentDate: new Date('2026-12-23T08:00:00Z'),
        createdAt: new Date('2026-12-23T08:00:00Z'),
        recordedBy: 'user-4',
        invoice: { invoiceNumber: 'INV-10', learner: learner() },
        recorder: { id: 'user-4', firstName: 'John', lastName: 'Otieno' },
      },
      // already reviewed → must be excluded
      {
        id: 'pay-10',
        invoiceId: 'inv-2',
        amount: 1000,
        notes: 'Marked as paid manually [Reviewed by: admin (ADMIN)]',
        createdAt: new Date('2026-12-23T09:00:00Z'),
        recordedBy: 'user-4',
        invoice: { invoiceNumber: 'INV-10', learner: learner() },
        recorder: { id: 'user-4', firstName: 'John', lastName: 'Otieno' },
      },
    ]);

    const result = await financeApprovalsService.listPending('viewer-1', {});

    expect(result.rows.map((r) => r.id)).toEqual([
      'MARK_PAID:pay-9',
      'REFUND:r-1',
      'FEE_WAIVER:w-1',
      'SCHOLARSHIP:cfg-1',
    ]);
    expect(result.totals.all).toBe(4);
    expect(result.totals.byKind).toEqual({
      SCHOLARSHIP: 1,
      FEE_WAIVER: 1,
      REFUND: 1,
      MARK_PAID: 1,
    });
    expect(result.totals.amountByKind).toEqual({
      SCHOLARSHIP: 0,
      FEE_WAIVER: 5000,
      REFUND: 3000,
      MARK_PAID: 7000,
    });

    const refund = result.rows.find((r) => r.id === 'REFUND:r-1')!;
    expect(refund.requestedByName).toBe('Mary Wambui');
    expect(refund.isOwnRequest).toBe(false);

    const waiver = result.rows.find((r) => r.id === 'FEE_WAIVER:w-1')!;
    expect(waiver.details.invoiceNumber).toBe('INV-9');
    expect(waiver.learnerName).toBe('Jane Doe');
  });

  it('flags the viewer’s own submissions and filters by kind/search', async () => {
    mockPrisma.learnerFeeConfiguration.findMany.mockResolvedValue([
      {
        id: 'cfg-1', name: 'Bursary', scholarshipType: 'HALF', scholarshipAmount: 2500,
        startTerm: 'TERM_1', startAcademicYear: 2027, createdAt: new Date('2026-12-20T08:00:00Z'),
        createdById: 'viewer-1', status: 'PENDING_APPROVAL', learner: learner(),
      },
    ]);

    const all = await financeApprovalsService.listPending('viewer-1', {});
    expect(all.rows[0].isOwnRequest).toBe(true);
    expect(all.rows[0].title).toBe('Half scholarship · TERM_1 2027');

    const filtered = await financeApprovalsService.listPending('viewer-1', { kind: 'SCHOLARSHIP' });
    expect(filtered.rows).toHaveLength(1);

    const none = await financeApprovalsService.listPending('viewer-1', { kind: 'REFUND' });
    expect(none.rows).toHaveLength(0);
    // Totals stay on the unfiltered set.
    expect(none.totals.byKind.SCHOLARSHIP).toBe(1);
  });
});

describe('financeApprovalsService.approve', () => {
  it('delegates SCHOLARSHIP approval to the configuration controller', async () => {
    (learnerFeeConfigurationController.approve as any).mockImplementation((_req: any, res: any) =>
      res.json({ success: true })
    );

    await financeApprovalsService.approve({
      kind: 'SCHOLARSHIP', sourceId: 'cfg-1', actorId: 'admin-1', actorRole: 'ADMIN',
    });

    expect(learnerFeeConfigurationController.approve).toHaveBeenCalledTimes(1);
    const [req] = (learnerFeeConfigurationController.approve as any).mock.calls[0];
    expect(req.params.id).toBe('cfg-1');
    expect(req.user).toEqual({ userId: 'admin-1', role: 'ADMIN' });
  });

  it('delegates FEE_WAIVER approval and surfaces controller errors', async () => {
    (feeWaiverController.approveWaiver as any).mockImplementation((_req: any, res: any) =>
      res.status(403).json({ success: false, message: 'You cannot approve a waiver you requested.' })
    );

    await expect(
      financeApprovalsService.approve({
        kind: 'FEE_WAIVER', sourceId: 'w-1', actorId: 'admin-1', actorRole: 'ADMIN',
      })
    ).rejects.toThrow('You cannot approve a waiver you requested.');
  });

  it('delegates REFUND approval to refundService', async () => {
    (refundService.approveRefund as any).mockResolvedValue({ success: true, message: 'Refund approved' });

    const res = await financeApprovalsService.approve({
      kind: 'REFUND', sourceId: 'r-1', actorId: 'admin-1', actorRole: 'ADMIN', comment: 'OK',
    });

    expect(res.message).toBe('Refund approved');
    expect(refundService.approveRefund).toHaveBeenCalledWith(expect.objectContaining({
      refundId: 'r-1', approverId: 'admin-1', approverRole: 'ADMIN',
    }));
  });

  it('delegates MARK_PAID review with the invoice id in params', async () => {
    mockPrisma.feePayment.findUnique.mockResolvedValue({ invoiceId: 'inv-2' } as any);
    (feeController.approveMarkPaid as any).mockImplementation((_req: any, res: any) =>
      res.json({ success: true })
    );

    await financeApprovalsService.approve({
      kind: 'MARK_PAID', sourceId: 'pay-9', actorId: 'admin-1', actorRole: 'ADMIN',
    });

    const [req] = (feeController.approveMarkPaid as any).mock.calls[0];
    expect(req.params.id).toBe('inv-2');
    expect(req.body.paymentId).toBe('pay-9');
  });
});

describe('financeApprovalsService.reject', () => {
  it('rejects a pending scholarship with an atomic claim and self-approval guard', async () => {
    mockPrisma.learnerFeeConfiguration.findUnique.mockResolvedValue({
      id: 'cfg-1', status: 'PENDING_APPROVAL', createdById: 'user-1',
    } as any);
    mockPrisma.learnerFeeConfiguration.updateMany.mockResolvedValue({ count: 1 } as any);

    const res = await financeApprovalsService.reject({
      kind: 'SCHOLARSHIP', sourceId: 'cfg-1', actorId: 'admin-1', actorRole: 'ADMIN',
    });

    expect(res.message).toBe('Scholarship rejected');
    expect(mockPrisma.learnerFeeConfiguration.updateMany).toHaveBeenCalledWith({
      where: { id: 'cfg-1', status: 'PENDING_APPROVAL' },
      data: expect.objectContaining({ status: 'REJECTED', revokedById: 'admin-1' }),
    });
  });

  it('refuses to reject your own scholarship', async () => {
    mockPrisma.learnerFeeConfiguration.findUnique.mockResolvedValue({
      id: 'cfg-1', status: 'PENDING_APPROVAL', createdById: 'admin-1',
    } as any);

    await expect(financeApprovalsService.reject({
      kind: 'SCHOLARSHIP', sourceId: 'cfg-1', actorId: 'admin-1', actorRole: 'ADMIN',
    })).rejects.toThrow('You cannot reject a configuration you submitted.');
  });

  it('requires a reason when rejecting a fee waiver', async () => {
    await expect(financeApprovalsService.reject({
      kind: 'FEE_WAIVER', sourceId: 'w-1', actorId: 'admin-1', actorRole: 'ADMIN',
    })).rejects.toThrow('A rejection reason is required.');
    expect(feeWaiverController.rejectWaiver).not.toHaveBeenCalled();
  });

  it('delegates refund rejection to refundService', async () => {
    (refundService.rejectRefund as any).mockResolvedValue(undefined);

    await financeApprovalsService.reject({
      kind: 'REFUND', sourceId: 'r-1', actorId: 'admin-1', actorRole: 'ADMIN', reason: 'Not overpaid',
    });

    expect(refundService.rejectRefund).toHaveBeenCalledWith(expect.objectContaining({
      refundId: 'r-1', rejectorId: 'admin-1', reason: 'Not overpaid',
    }));
  });

  it('declines a mark-paid review by appending a note and blocking self-review', async () => {
    mockPrisma.feePayment.findUnique.mockResolvedValue({
      id: 'pay-9', notes: 'Marked as paid manually', recordedBy: 'user-4',
    } as any);
    mockPrisma.feePayment.update.mockResolvedValue({} as any);

    await financeApprovalsService.reject({
      kind: 'MARK_PAID', sourceId: 'pay-9', actorId: 'admin-1', actorRole: 'ADMIN', reason: 'No receipt',
    });

    // prisma.feePayment.update({ where, data })
    const [args] = (mockPrisma.feePayment.update as any).mock.calls[0];
    expect(args.data.notes).toContain('[Review declined by: admin-1');
    expect(args.data.notes).toContain('No receipt');
  });
});
