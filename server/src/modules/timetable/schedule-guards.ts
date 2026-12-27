/**
 * Shared guards for every code path that writes or reads the live timetable.
 */
import { Prisma, PrismaClient } from '@prisma/client';
import prisma from '../../config/database';

type Db = Prisma.TransactionClient | PrismaClient;

const DAY_NAMES = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

export const toMinutes = (value: string) => {
  const [hours, mins] = String(value || '').split(':').map(Number);
  return hours * 60 + mins;
};

export const timesOverlap = (a: { startTime: string; endTime: string }, b: { startTime: string; endTime: string }) =>
  toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime);

/** Versions in these states must be reviewed again if their lessons change. */
export const REVIEW_STATUSES = ['DEPARTMENT_REVIEW', 'DEPUTY_REVIEW', 'PRINCIPAL_REVIEW', 'APPROVED'];

export type ClashQuery = {
  classId?: string | null;
  teacherId?: string | null;
  room?: string | null;
  day: string;
  startTime: string;
  endTime: string;
  academicYear: number;
  semester?: string | null;
  excludeIds?: string[];
};

/** First live lesson that overlaps for the same class, teacher or room. */
export async function findScheduleClash(db: Db, query: ClashQuery) {
  const resources: Prisma.ClassScheduleWhereInput[] = [];
  if (query.classId) resources.push({ classId: query.classId });
  if (query.teacherId) resources.push({ teacherId: query.teacherId });
  if (query.room) resources.push({ room: query.room });
  if (!resources.length) return null;

  const rows = await db.classSchedule.findMany({
    where: {
      active: true,
      academicYear: query.academicYear,
      day: { equals: query.day, mode: 'insensitive' },
      ...(query.excludeIds?.length ? { id: { notIn: query.excludeIds } } : {}),
      AND: [
        { OR: resources },
        ...(query.semester ? [{ OR: [{ semester: query.semester }, { semester: null }] }] : [])
      ]
    },
    include: { class: { select: { name: true } } }
  });
  return rows.find(row => timesOverlap(row, query)) || null;
}

/** Today in East Africa Time, as a UTC-midnight Date (matches @db.Date). */
export const todayInNairobi = () =>
  new Date(`${new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`);

export const addDays = (date: Date, days: number) => new Date(date.getTime() + days * 86400000);

export const weekdayOf = (date: Date) => DAY_NAMES[date.getUTCDay()];

/** The next date (today included) that falls on the named weekday. */
export const nextDateForDay = (day: string, from = todayInNairobi()) => {
  const target = DAY_NAMES.indexOf(String(day).trim().toUpperCase());
  return addDays(from, (target - from.getUTCDay() + 7) % 7);
};

/**
 * Show the relief teacher on lessons that have dated cover in the seven days
 * starting at `from`. The stored timetable is never changed.
 */
export async function applyReliefCovers<T extends { id: string; teacherId: string | null }>(rows: T[], from = todayInNairobi()) {
  if (!rows.length) return rows;
  const covers = await prisma.reliefCover.findMany({
    where: { scheduleId: { in: rows.map(row => row.id) }, date: { gte: from, lte: addDays(from, 6) } }
  });
  if (!covers.length) return rows;
  const teachers = await prisma.user.findMany({
    where: { id: { in: covers.map(cover => cover.reliefTeacherId) } },
    select: { id: true, firstName: true, lastName: true }
  });
  return rows.map(row => {
    const cover = covers.find(item => item.scheduleId === row.id);
    if (!cover) return row;
    return {
      ...row,
      originalTeacherId: row.teacherId,
      teacherId: cover.reliefTeacherId,
      teacher: teachers.find(teacher => teacher.id === cover.reliefTeacherId) || null,
      coverDate: cover.date
    };
  });
}
