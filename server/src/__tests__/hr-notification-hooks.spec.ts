jest.mock('../config/database', () => ({
  __esModule: true,
  default: {
    leaveRequest: { update: jest.fn() },
    payrollRecord: { findUnique: jest.fn(), update: jest.fn() },
    performanceReview: { create: jest.fn() },
  },
}));
jest.mock('../services/notification.service', () => ({
  NotificationType: { INFO: 'INFO' },
  NotificationService: { createNotification: jest.fn().mockResolvedValue({}), notifyRoles: jest.fn().mockResolvedValue([]) },
}));
jest.mock('../services/whatsapp.service', () => ({ whatsappService: { sendMessage: jest.fn() } }));
jest.mock('../services/sms.service', () => ({ SmsService: { sendSms: jest.fn(), isAvailable: jest.fn() } }));
import prisma from '../config/database';
import { HRService } from '../services/hr.service';
import { NotificationService } from '../services/notification.service';

const db = prisma as any;
const notify = NotificationService.createNotification as jest.Mock;
beforeEach(() => jest.clearAllMocks());

test('leave decision alerts the requesting staff member after saving', async () => {
  db.leaveRequest.update.mockResolvedValue({ userId: 'staff-1', leaveType: { name: 'Annual' }, user: { phone: null } });
  await new HRService().approveLeaveRequest('leave-1', 'admin-1', true);
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ userId: 'staff-1', title: 'Leave approved' }));
});

test('paid salary alerts the staff member', async () => {
  db.payrollRecord.findUnique.mockResolvedValue({ userId: 'staff-1', status: 'GENERATED', month: 12, year: 2026, user: { phone: null } });
  db.payrollRecord.update.mockResolvedValue({});
  await new HRService().markPayrollPaid('pay-1');
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ userId: 'staff-1', title: 'Salary paid' }));
});

test('review alert follows a successful save', async () => {
  db.performanceReview.create.mockResolvedValue({});
  await new HRService().createPerformanceReview({ userId: 'staff-1', reviewerId: 'admin-1', periodStart: '2026-01-01', periodEnd: '2026-12-31' });
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ userId: 'staff-1', title: 'Performance review recorded' }));
});
