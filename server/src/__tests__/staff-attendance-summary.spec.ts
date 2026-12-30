jest.mock('../config/database', () => ({
  __esModule: true,
  default: {
    staffAttendanceLog: { findMany: jest.fn() },
    school: { findFirst: jest.fn() },
    user: { findMany: jest.fn() },
    userNotification: { findFirst: jest.fn() },
  },
}));
jest.mock('../services/notification.service', () => ({
  NotificationType: { INFO: 'INFO' },
  NotificationService: { createNotification: jest.fn() },
}));

import prisma from '../config/database';
import { NotificationService } from '../services/notification.service';
import { attendanceDay, sendDailyStaffAttendanceSummary } from '../services/staff-attendance-summary.service';

const db = prisma as any;
const notify = NotificationService.createNotification as jest.Mock;

beforeEach(() => jest.resetAllMocks());

test('uses the Nairobi calendar day at the UTC boundary', () => {
  expect(attendanceDay(new Date('2026-12-29T22:00:00Z')).toISOString()).toBe('2026-12-30T00:00:00.000Z');
});

test('sends one summary to each leader without an existing summary', async () => {
  db.staffAttendanceLog.findMany.mockResolvedValue([
    { status: 'PRESENT', clockInAt: new Date('2026-12-30T04:20:00Z'), clockOutAt: null },
    { status: 'PRESENT', clockInAt: new Date('2026-12-30T05:00:00Z'), clockOutAt: new Date('2026-12-30T13:00:00Z') },
  ]);
  db.school.findFirst.mockResolvedValue({ staffWorkStartTime: '07:30' });
  db.user.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
  db.userNotification.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'existing' });
  await sendDailyStaffAttendanceSummary(new Date('2026-12-30T14:00:00Z'));
  expect(notify).toHaveBeenCalledTimes(1);
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({
    userId: 'a', message: '2026-12-30: 2 staff clocked in, 1 late, 1 clocked out.',
  }));
});

test('does not send an empty summary', async () => {
  db.staffAttendanceLog.findMany.mockResolvedValue([]);
  await sendDailyStaffAttendanceSummary(new Date('2026-12-30T14:00:00Z'));
  expect(notify).not.toHaveBeenCalled();
});
