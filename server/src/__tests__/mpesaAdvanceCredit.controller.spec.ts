const mockPrisma = {
  communicationConfig: { findFirst: jest.fn() },
  mpesaTransaction: { findMany: jest.fn() },
};

jest.mock('../config/database', () => ({
  __esModule: true,
  default: mockPrisma,
}));

jest.mock('../services/mpesa.service', () => ({
  mpesaService: { initiateStkPush: jest.fn() },
}));

jest.mock('../services/parent-access.service', () => ({
  parentAccessService: { canPayFeesForLearner: jest.fn() },
}));

jest.mock('../services/message.service', () => ({ __esModule: true, default: {} }));
jest.mock('../services/admission-match.service', () => ({ admissionMatchService: {} }));
jest.mock('../config/productIdentity', () => ({ PRODUCT_DISPLAY_NAME: 'TrendScore' }));
jest.mock('../services/lms-marketplace.service', () => ({ LMSMarketplaceService: {} }));
jest.mock('../services/accounting.service', () => ({ accountingService: {} }));
jest.mock('../services/overpayment-credit.service', () => ({ overpaymentCreditService: {} }));
jest.mock('../services/finance-access.service', () => ({ assertCanAccessInvoicePayment: jest.fn() }));

jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { error: jest.fn(), info: jest.fn(), warn: jest.fn() },
}));

import { initiatePayment } from '../controllers/mpesa.controller';
import { mpesaService } from '../services/mpesa.service';
import { parentAccessService } from '../services/parent-access.service';

const mockedMpesaService = mpesaService as unknown as { initiateStkPush: jest.Mock };
const mockedParentAccess = parentAccessService as unknown as { canPayFeesForLearner: jest.Mock };

function makeResponse() {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

describe('M-Pesa advance credit initiation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.communicationConfig.findFirst.mockResolvedValue({ mpesaEnabled: true });
    mockPrisma.mpesaTransaction.findMany.mockResolvedValue([]);
    mockedParentAccess.canPayFeesForLearner.mockResolvedValue(true);
    mockedMpesaService.initiateStkPush.mockResolvedValue({
      success: true,
      checkoutRequestId: 'checkout-1',
    });
  });

  it('starts a family credit payment without requiring an invoice', async () => {
    const res = makeResponse();
    await initiatePayment({
      body: {
        paymentType: 'ADVANCE_CREDIT',
        creditScope: 'FAMILY',
        phoneNumber: '0712345678',
        amount: 1500,
      },
      user: { userId: 'parent-1', role: 'PARENT' },
    } as any, res);

    expect(res.status).not.toHaveBeenCalled();
    expect(mockedMpesaService.initiateStkPush).toHaveBeenCalledWith({
      phoneNumber: '0712345678',
      amount: 1500,
      studentId: undefined,
      metadata: {
        paymentType: 'ADVANCE_CREDIT',
        creditScope: 'FAMILY',
        parentUserId: 'parent-1',
      },
    });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });

  it('requires fee-payment permission for learner-specific credit', async () => {
    mockedParentAccess.canPayFeesForLearner.mockResolvedValue(false);
    const res = makeResponse();
    await initiatePayment({
      body: {
        paymentType: 'ADVANCE_CREDIT',
        creditScope: 'LEARNER',
        studentId: 'learner-1',
        phoneNumber: '0712345678',
        amount: 1500,
      },
      user: { userId: 'parent-1', role: 'PARENT' },
    } as any, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(mockedMpesaService.initiateStkPush).not.toHaveBeenCalled();
  });

  it('does not block a learner when the parent has another child payment pending', async () => {
    mockPrisma.mpesaTransaction.findMany.mockResolvedValue([{
      studentId: 'learner-2',
      metadata: {
        paymentType: 'ADVANCE_CREDIT',
        creditScope: 'LEARNER',
        parentUserId: 'parent-1',
      },
    }]);
    const res = makeResponse();
    await initiatePayment({
      body: {
        paymentType: 'ADVANCE_CREDIT',
        creditScope: 'LEARNER',
        studentId: 'learner-1',
        phoneNumber: '0712345678',
        amount: 1500,
      },
      user: { userId: 'parent-1', role: 'PARENT' },
    } as any, res);

    expect(mockedMpesaService.initiateStkPush).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('rejects fractional KES advance amounts', async () => {
    const res = makeResponse();
    await initiatePayment({
      body: {
        paymentType: 'ADVANCE_CREDIT',
        creditScope: 'FAMILY',
        phoneNumber: '0712345678',
        amount: 1500.5,
      },
      user: { userId: 'parent-1', role: 'PARENT' },
    } as any, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockedMpesaService.initiateStkPush).not.toHaveBeenCalled();
  });
});
