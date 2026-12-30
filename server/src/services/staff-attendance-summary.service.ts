import prisma from '../config/database';
import { NotificationService, NotificationType } from './notification.service';

/** The attendance date is stored as a date-only UTC value for the Nairobi day. */
export function attendanceDay(now: Date): Date {
  const day = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => day.find(p => p.type === type)!.value;
  return new Date(`${part('year')}-${part('month')}-${part('day')}T00:00:00.000Z`);
}

export async function sendDailyStaffAttendanceSummary(now = new Date()): Promise<void> {
  const date = attendanceDay(now);
  const dayKey = date.toISOString().slice(0, 10);
  const logs = await prisma.staffAttendanceLog.findMany({
    where: { date, clockInAt: { not: null } },
    select: { status: true, clockInAt: true, clockOutAt: true },
  });
  if (!logs.length) return;
  const school = await prisma.school.findFirst({ select: { staffWorkStartTime: true, attendanceLockTime: true } });
  const [hour, minute] = (school?.staffWorkStartTime || school?.attendanceLockTime || '07:30').split(':').map(Number);
  const timeFormatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const late = logs.filter(log => {
    if (log.status === 'LATE') return true;
    if (!log.clockInAt) return false;
    const [h, m] = timeFormatter.format(log.clockInAt).split(':').map(Number);
    return h * 60 + m > hour * 60 + minute;
  }).length;
  const clockedOut = logs.filter(log => log.clockOutAt !== null).length;
  const leaders = await prisma.user.findMany({
    where: {
      status: 'ACTIVE', archived: false,
      OR: [
        { role: { in: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'] } },
        { roles: { hasSome: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'] } },
      ],
    },
    select: { id: true },
  });
  for (const leader of leaders) {
    const existing = await prisma.userNotification.findFirst({
      where: { userId: leader.id, title: 'Daily staff attendance', metadata: { path: ['day'], equals: dayKey } },
      select: { id: true },
    });
    if (existing) continue;
    await NotificationService.createNotification({
      userId: leader.id,
      title: 'Daily staff attendance',
      message: `${dayKey}: ${logs.length} staff clocked in, ${late} late, ${clockedOut} clocked out.`,
      type: NotificationType.INFO,
      link: '/app#/app#hr-attendance',
      metadata: { source: 'staff_attendance_daily', day: dayKey },
    });
  }
}
