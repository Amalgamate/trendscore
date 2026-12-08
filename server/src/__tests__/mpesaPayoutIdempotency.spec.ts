const txMock = {
  mpesaTransaction: {
    findFirst: jest.fn(),
    create: jest.fn(),
  },
};

const databaseMock = {
  $transaction: jest.fn((callback: (tx: typeof txMock) => unknown) => callback(txMock)),
  mpesaTransaction: {
    create: jest.fn(),
    update: jest.fn(),
  },
};

jest.mock('../config/database', () => ({
  __esModule: true,
  default: databaseMock,
}));

jest.mock('../services/daraja.service', () => ({
  darajaService: {
    initiateB2cPayout: jest.fn(),
    queryStkStatus: jest.fn(),
  },
}));

jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { darajaService } from '../services/daraja.service';
import { mpesaService } from '../services/mpesa.service';

const daraja = darajaService as unknown as {
  initiateB2cPayout: jest.Mock;
  queryStkStatus: jest.Mock;
};

const payout = {
  phoneNumber: '0712345678',
  amount: 50000,
  staffId: 'staff-1',
  payrollRecordId: 'payroll-1',
  reason: 'Salary 11/2026',
  commandId: 'SalaryPayment',
};

describe('mpesaService.queryStatus result codes', () => {
  it.each([
    ['0', 'COMPLETE'],
    ['1', 'FAILED'],
    ['1019', 'FAILED'],
    ['1032', 'FAILED'],
    ['1037', 'FAILED'],
    ['2001', 'FAILED'],
    ['PENDING', 'PENDING'],
    ['4999', 'PENDING'],
  ])('maps ResultCode %s to %s', async (code, state) => {
    daraja.queryStkStatus.mockResolvedValue({ ResultCode: code });
    await expect(mpesaService.queryStatus('checkout-1')).resolves.toMatchObject({ state });
  });
});

describe('mpesaService.initiatePayout payroll idempotency', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    txMock.mpesaTransaction.findFirst.mockResolvedValue(null);
    txMock.mpesaTransaction.create.mockResolvedValue({ id: 'reservation-1' });
    databaseMock.mpesaTransaction.update.mockResolvedValue({});
  });

  it('rejects a replayed payout for a record that already has a live payout, without calling Daraja', async () => {
    txMock.mpesaTransaction.findFirst.mockResolvedValue({ id: 'existing', status: 'SUCCESS' });

    const result = await mpesaService.initiatePayout(payout);

    expect(result.success).toBe(false);
    expect(result.message).toMatch(/already been paid/i);
    expect(daraja.initiateB2cPayout).not.toHaveBeenCalled();
    expect(txMock.mpesaTransaction.create).not.toHaveBeenCalled();
  });

  it('blocks a retry while an earlier payout is pending or needs verification', async () => {
    txMock.mpesaTransaction.findFirst.mockResolvedValue({ id: 'existing', status: 'PENDING' });

    const result = await mpesaService.initiatePayout(payout);

    expect(result.success).toBe(false);
    expect(daraja.initiateB2cPayout).not.toHaveBeenCalled();
  });

  it('reserves the record before calling Daraja and stores the conversation id on success', async () => {
    daraja.initiateB2cPayout.mockImplementation(async () => {
      expect(txMock.mpesaTransaction.create).toHaveBeenCalledTimes(1);
      return { success: true, conversationId: 'conv-1', originatorConversationId: 'orig-1' };
    });

    const result = await mpesaService.initiatePayout(payout);

    expect(result.success).toBe(true);
    expect(daraja.initiateB2cPayout).toHaveBeenCalledTimes(1);
    expect(databaseMock.mpesaTransaction.update).toHaveBeenCalledWith({
      where: { id: 'reservation-1' },
      data: { metadata: expect.objectContaining({ conversationId: 'conv-1' }) },
    });
  });

  it('releases the reservation when Daraja rejects the request', async () => {
    daraja.initiateB2cPayout.mockResolvedValue({
      success: false,
      message: 'Invalid initiator',
      error: { errorCode: '400.002.02' },
    });

    const result = await mpesaService.initiatePayout(payout);

    expect(result.success).toBe(false);
    expect(databaseMock.mpesaTransaction.update).toHaveBeenCalledWith({
      where: { id: 'reservation-1' },
      data: expect.objectContaining({ status: 'FAILED' }),
    });
  });

  it('keeps the reservation PENDING when Daraja gives no answer, so a blind retry stays blocked', async () => {
    daraja.initiateB2cPayout.mockResolvedValue({ success: false, message: 'Failed to initiate B2C payout' });

    const result = await mpesaService.initiatePayout(payout);

    expect(result.success).toBe(false);
    expect(databaseMock.mpesaTransaction.update).not.toHaveBeenCalled();
  });

  it('releases the reservation when the request never left the server', async () => {
    daraja.initiateB2cPayout.mockRejectedValue(new Error('Failed to authenticate with M-Pesa Daraja API'));

    const result = await mpesaService.initiatePayout(payout);

    expect(result.success).toBe(false);
    expect(databaseMock.mpesaTransaction.update).toHaveBeenCalledWith({
      where: { id: 'reservation-1' },
      data: expect.objectContaining({ status: 'FAILED' }),
    });
  });
});
