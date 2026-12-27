import { dispatchCredentialsToUser, sendBulkParentCredentials } from '../services/parentCredentials.service';
import prisma from '../config/database';
import { whatsappService } from '../services/whatsapp.service';
import { SmsService } from '../services/sms.service';
import { NotificationService } from '../services/notification.service';

jest.mock('../services/whatsapp.service', () => ({
  whatsappService: {
    sendMessage: jest.fn().mockResolvedValue({ success: true }),
  },
}));

jest.mock('../services/sms.service', () => ({
  SmsService: {
    sendSms: jest.fn().mockResolvedValue({ success: true }),
  },
}));

jest.mock('../services/notification.service', () => ({
  NotificationType: { INFO: 'INFO' },
  NotificationService: {
    createNotification: jest.fn().mockResolvedValue({ id: 'notif-1' }),
  },
}));

jest.mock('../services/redis-cache.service', () => ({
  redisCacheService: {
    deleteByPrefix: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('../config/database', () => ({
  __esModule: true,
  default: {
    user: {
      findMany: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
    },
    school: {
      findFirst: jest.fn().mockResolvedValue({ name: 'Test Academy' }),
    },
  },
}));

describe('Parent Bulk Credentials (In-App + WhatsApp + SMS)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('dispatchCredentialsToUser sends In-App notification, WhatsApp, and SMS', async () => {
    const res = await dispatchCredentialsToUser(
      {
        id: 'p1',
        role: 'PARENT',
        firstName: 'Mary',
        lastName: 'Wambui',
        phone: '+254701234567',
        email: 'mary@example.com',
        username: null,
        parentCode: 'PAR-001',
      },
      { schoolName: 'Test Academy', frontendUrl: 'https://portal.test' }
    );

    expect(res.inApp).toBe(true);
    expect(res.whatsapp).toEqual({ success: true });
    expect(res.sms).toEqual({ success: true });
    expect(NotificationService.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'p1',
        link: '/app/parent-portal',
        showAsPopup: true,
      })
    );
    expect(whatsappService.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ to: '+254701234567' })
    );
    expect(SmsService.sendSms).toHaveBeenCalledTimes(1);
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'p1' },
        data: expect.objectContaining({
          passwordResetToken: 'INITIAL_SETUP_REQUIRED',
        }),
      })
    );
  });

  it('sendBulkParentCredentials skips parents who already logged in by default', async () => {
    (prisma.user.findMany as jest.Mock).mockResolvedValue([
      {
        id: 'p1',
        role: 'PARENT',
        firstName: 'Mary',
        lastName: 'Wambui',
        phone: '+254701234567',
        email: null,
        username: null,
        parentCode: 'PAR-001',
        lastLogin: null,
      },
      {
        id: 'p2',
        role: 'PARENT',
        firstName: 'Peter',
        lastName: 'Mutua',
        phone: '+254702345678',
        email: null,
        username: null,
        parentCode: 'PAR-002',
        lastLogin: new Date('2026-10-01'),
      },
    ]);

    const summary = await sendBulkParentCredentials({ onlyNeverLoggedIn: true });

    expect(summary.totalMatched).toBe(2);
    expect(summary.sent).toBe(1);
    expect(summary.inAppSent).toBe(1);
    expect(summary.whatsappSent).toBe(1);
    expect(summary.skippedAlreadySignedIn).toBe(1);
    expect(summary.failed).toBe(0);
  });
});
