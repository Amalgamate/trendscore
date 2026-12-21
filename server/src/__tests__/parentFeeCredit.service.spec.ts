const mockDatabase = {
  parentFeeCreditEntry: { findMany: jest.fn() },
  refund: { aggregate: jest.fn() },
};

jest.mock('../config/database', () => ({
  __esModule: true,
  default: mockDatabase,
}));

jest.mock('../services/accounting.service', () => ({
  accountingService: {},
}));

jest.mock('../services/payment-resolver.service', () => ({
  applyAmountToInvoiceFields: jest.fn(),
  resolveInvoiceStatus: jest.fn(),
}));

jest.mock('../services/parent-access.service', () => ({
  parentAccessService: {},
}));

import { getParentFeeCreditBalance } from '../services/parent-fee-credit.service';

describe('parent fee credit balance', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('nets applications, refunds, and reversals, then reserves pending refunds', async () => {
    mockDatabase.parentFeeCreditEntry.findMany.mockResolvedValue([
      { entryType: 'DEPOSIT', amount: 1000 },
      { entryType: 'APPLICATION', amount: 200 },
      { entryType: 'REFUND', amount: 100 },
      { entryType: 'REFUND_REVERSAL', amount: 20 },
    ]);
    mockDatabase.refund.aggregate.mockResolvedValue({ _sum: { amount: 50 } });

    await expect(getParentFeeCreditBalance('parent-1', 'FAMILY')).resolves.toBe(670);
    expect(mockDatabase.refund.aggregate).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        advanceCreditParentId: 'parent-1',
        advanceCreditScope: 'FAMILY',
        status: 'PENDING',
      }),
    }));
  });

  it('requires a learner for learner-scoped credit and never returns a negative balance', async () => {
    await expect(getParentFeeCreditBalance('parent-1', 'LEARNER')).rejects.toThrow('Choose a learner');

    mockDatabase.parentFeeCreditEntry.findMany.mockResolvedValue([
      { entryType: 'DEPOSIT', amount: 100 },
    ]);
    mockDatabase.refund.aggregate.mockResolvedValue({ _sum: { amount: 150 } });

    await expect(getParentFeeCreditBalance('parent-1', 'LEARNER', 'learner-1')).resolves.toBe(0);
    expect(mockDatabase.parentFeeCreditEntry.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ parentUserId: 'parent-1', scope: 'LEARNER', learnerId: 'learner-1' }),
    }));
  });
});
