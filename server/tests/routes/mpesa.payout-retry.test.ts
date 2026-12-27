import { jest, describe, it, expect, beforeEach } from '@jest/globals';

const rows: any[] = [];

const matches = (row: any, where: any) =>
  row.type === where.type &&
  !where.status.notIn.includes(row.status) &&
  (where.payrollRecordId
    ? row.payrollRecordId === where.payrollRecordId
    : row.metadata?.refundId === where.metadata.equals);

const mockPrisma: any = {
  mpesaTransaction: {
    findFirst: jest.fn(async ({ where }: any) => rows.find((r) => matches(r, where)) || null),
    create: jest.fn(async ({ data }: any) => {
      const row = { id: `tx-${rows.length + 1}`, ...data };
      rows.push(row);
      return row;
    }),
    update: jest.fn(async ({ where, data }: any) => Object.assign(rows.find((r) => r.id === where.id), data)),
  },
  $transaction: jest.fn(async (fn: any) => fn(mockPrisma)),
};
const mockPayout: any = jest.fn();

jest.mock('../../src/config/database', () => ({ __esModule: true, default: mockPrisma }));
jest.mock('../../src/services/daraja.service', () => ({ darajaService: { initiateB2cPayout: mockPayout } }));

import { mpesaService } from '../../src/services/mpesa.service';

describe('B2C payout retry after no answer', () => {
  beforeEach(() => {
    rows.length = 0;
    mockPayout.mockReset();
    mockPayout.mockResolvedValue({ success: false, message: 'timeout' });
  });

  it.each([
    ['salary', { payrollRecordId: 'pay-1' }],
    ['refund', { refundId: 'ref-1' }],
  ])('refuses a second %s payout', async (_label, ids) => {
    const params = { phoneNumber: '254700000000', amount: 100, ...ids };

    const first = await mpesaService.initiatePayout(params);
    const second = await mpesaService.initiatePayout(params);

    expect(first.pending).toBe(true);
    expect(second.success).toBe(false);
    expect(second.pending).toBe(true);
    expect(mockPayout).toHaveBeenCalledTimes(1);
  });

  it('allows a retry after a definite rejection', async () => {
    mockPayout.mockResolvedValue({ success: false, message: 'rejected', error: { errorCode: '400' } });
    const params = { phoneNumber: '254700000000', amount: 100, refundId: 'ref-2' };

    await mpesaService.initiatePayout(params);
    await mpesaService.initiatePayout(params);

    expect(mockPayout).toHaveBeenCalledTimes(2);
  });
});
