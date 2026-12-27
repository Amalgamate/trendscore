import { jest, describe, it, expect, beforeEach } from '@jest/globals';

const mockPrisma: any = {
  feeWaiver: { findUnique: jest.fn(), updateMany: jest.fn(), aggregate: jest.fn() },
  feePayment: { findFirst: jest.fn() },
  $transaction: jest.fn(async (fn: any) => fn(mockPrisma)),
};

jest.mock('../../src/config/database', () => ({ __esModule: true, default: mockPrisma }));
jest.mock('../../src/controllers/fee.controller', () => ({ applyInvoiceInstitutionScope: jest.fn() }));
jest.mock('../../src/services/sms.service', () => ({ SmsService: {} }));
jest.mock('../../src/services/email.service', () => ({ EmailService: {} }));
jest.mock('../../src/services/whatsapp.service', () => ({ whatsappService: {} }));
jest.mock('../../src/services/accounting.service', () => ({ accountingService: {} }));
jest.mock('../../src/services/notification.service', () => ({ NotificationService: {}, NotificationType: {} }));

import { feeWaiverController } from '../../src/controllers/feeWaiver.controller';
import { assertMpesaCodeUnused } from '../../src/services/mpesa-code.service';

const req = (userId: string) => ({ params: { id: 'w-1' }, user: { userId } }) as any;
const res = () => ({ json: jest.fn(), status: jest.fn() }) as any;
const waiver = {
  id: 'w-1',
  status: 'PENDING',
  createdById: 'maker',
  invoiceId: 'i-1',
  amountWaived: 100,
  invoice: { totalAmount: 1000 },
};

describe('finance checklist 1.4', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.feeWaiver.findUnique.mockResolvedValue(waiver);
  });

  it('refuses a repeated M-Pesa code', async () => {
    mockPrisma.feePayment.findFirst.mockResolvedValue({ receiptNumber: 'RCP-1' });
    await expect(assertMpesaCodeUnused(mockPrisma, 'MPESA', 'qab123')).rejects.toThrow('already recorded');
  });

  it('refuses a waiver approved by the person who requested it', async () => {
    await expect(feeWaiverController.approveWaiver(req('maker'), res())).rejects.toThrow('you requested');
    expect(mockPrisma.feeWaiver.updateMany).not.toHaveBeenCalled();
  });

  it('refuses a waiver that is no longer pending', async () => {
    // Read as pending, but someone else actioned it before the write.
    mockPrisma.feeWaiver.updateMany.mockResolvedValue({ count: 0 });
    await expect(feeWaiverController.approveWaiver(req('checker'), res())).rejects.toThrow('already actioned');
  });
});
