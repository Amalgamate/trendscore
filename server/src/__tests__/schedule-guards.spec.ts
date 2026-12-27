import {
  toMinutes,
  timesOverlap,
  todayInNairobi,
  weekdayOf,
  nextDateForDay,
  addDays,
  findScheduleClash,
  applyReliefCovers,
} from '../modules/timetable/schedule-guards';
import prisma from '../config/database';

jest.mock('../config/database', () => ({
  __esModule: true,
  default: {
    classSchedule: { findMany: jest.fn() },
    reliefCover: { findMany: jest.fn() },
    user: { findMany: jest.fn() },
  },
}));

const mockedPrisma = prisma as unknown as {
  classSchedule: { findMany: jest.Mock };
  reliefCover: { findMany: jest.Mock };
  user: { findMany: jest.Mock };
};

const row = (id: string, startTime: string, endTime: string) => ({ id, startTime, endTime });

describe('schedule guards — time overlap', () => {
  it('converts HH:MM to minutes', () => {
    expect(toMinutes('08:15')).toBe(495);
    expect(toMinutes('00:00')).toBe(0);
  });

  it('treats touching lessons as non-overlapping', () => {
    expect(timesOverlap(row('a', '08:00', '08:40'), row('b', '08:40', '09:20'))).toBe(false);
  });

  it('detects a real overlap regardless of argument order', () => {
    expect(timesOverlap(row('a', '08:00', '08:40'), row('b', '08:30', '09:10'))).toBe(true);
    expect(timesOverlap(row('b', '08:30', '09:10'), row('a', '08:00', '08:40'))).toBe(true);
  });

  it('contains a fully enclosed lesson', () => {
    expect(timesOverlap(row('a', '08:00', '10:00'), row('b', '08:30', '09:00'))).toBe(true);
  });
});

describe('schedule guards — EAT dates', () => {
  const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

  it('adds days across a month boundary', () => {
    expect(addDays(day('2026-12-30'), 3).toISOString().slice(0, 10)).toBe('2027-01-02');
  });

  it('names the weekday of a UTC-midnight date', () => {
    expect(weekdayOf(day('2026-12-27'))).toBe('SUNDAY');
    expect(weekdayOf(day('2026-12-28'))).toBe('MONDAY');
  });

  it('finds the next occurrence of a weekday, today included', () => {
    // 2026-12-27 is a Sunday.
    expect(nextDateForDay('SUNDAY', day('2026-12-27')).toISOString().slice(0, 10)).toBe('2026-12-27');
    expect(nextDateForDay('MONDAY', day('2026-12-27')).toISOString().slice(0, 10)).toBe('2026-12-28');
    expect(nextDateForDay('saturday', day('2026-12-27')).toISOString().slice(0, 10)).toBe('2027-01-02');
  });

  it('todayInNairobi is a UTC-midnight date', () => {
    const today = todayInNairobi();
    expect(today.toISOString()).toMatch(/^\d{4}-\d{2}-\d{2}T00:00:00\.000Z$/);
  });
});

describe('findScheduleClash', () => {
  beforeEach(() => jest.clearAllMocks());

  it('returns null when there is no resource to check', async () => {
    await expect(
      findScheduleClash(mockedPrisma as any, {
        day: 'MONDAY',
        startTime: '08:00',
        endTime: '08:40',
        academicYear: 2026,
      })
    ).resolves.toBeNull();
    expect(mockedPrisma.classSchedule.findMany).not.toHaveBeenCalled();
  });

  it('returns the first overlapping lesson and skips excluded ids', async () => {
    mockedPrisma.classSchedule.findMany.mockResolvedValue([
      { id: 'before', startTime: '07:20', endTime: '08:00' },
      { id: 'clash', startTime: '08:20', endTime: '09:00' },
    ]);

    const clash = await findScheduleClash(mockedPrisma as any, {
      classId: 'class-1',
      teacherId: 'teacher-1',
      room: 'LAB-2',
      day: 'MONDAY',
      startTime: '08:00',
      endTime: '08:40',
      academicYear: 2026,
      semester: 'TERM_1',
      excludeIds: ['self'],
    });

    expect(clash?.id).toBe('clash');
    const where = mockedPrisma.classSchedule.findMany.mock.calls[0][0].where;
    expect(where.active).toBe(true);
    expect(where.academicYear).toBe(2026);
    expect(where.day).toEqual({ equals: 'MONDAY', mode: 'insensitive' });
    expect(where.id).toEqual({ notIn: ['self'] });
    expect(where.AND[0].OR).toEqual([
      { classId: 'class-1' },
      { teacherId: 'teacher-1' },
      { room: 'LAB-2' },
    ]);
    expect(where.AND[1].OR).toEqual([{ semester: 'TERM_1' }, { semester: null }]);
  });

  it('returns null when only non-overlapping lessons exist', async () => {
    mockedPrisma.classSchedule.findMany.mockResolvedValue([
      { id: 'after', startTime: '08:40', endTime: '09:20' },
    ]);

    await expect(
      findScheduleClash(mockedPrisma as any, {
        teacherId: 'teacher-1',
        day: 'TUESDAY',
        startTime: '08:00',
        endTime: '08:40',
        academicYear: 2026,
      })
    ).resolves.toBeNull();
  });
});

describe('applyReliefCovers', () => {
  beforeEach(() => jest.clearAllMocks());

  it('passes through when there are no rows', async () => {
    const rows: Array<{ id: string; teacherId: string | null }> = [];
    await expect(applyReliefCovers(rows)).resolves.toBe(rows);
    expect(mockedPrisma.reliefCover.findMany).not.toHaveBeenCalled();
  });

  it('swaps in the relief teacher and remembers the original', async () => {
    const from = new Date('2026-12-27T00:00:00.000Z');
    mockedPrisma.reliefCover.findMany.mockResolvedValue([
      { scheduleId: 's1', reliefTeacherId: 'relief-1', date: new Date('2026-12-28T00:00:00.000Z') },
    ]);
    mockedPrisma.user.findMany.mockResolvedValue([
      { id: 'relief-1', firstName: 'Amina', lastName: 'Yusuf' },
    ]);

    const rows = [
      { id: 's1', teacherId: 'teacher-1' },
      { id: 's2', teacherId: 'teacher-2' },
    ];
    const result: any[] = await applyReliefCovers(rows, from);

    expect(result[0]).toMatchObject({
      id: 's1',
      teacherId: 'relief-1',
      originalTeacherId: 'teacher-1',
      teacher: { id: 'relief-1', firstName: 'Amina', lastName: 'Yusuf' },
    });
    expect(result[1]).toEqual({ id: 's2', teacherId: 'teacher-2' });
    expect(mockedPrisma.reliefCover.findMany.mock.calls[0][0].where.date).toEqual({
      gte: from,
      lte: addDays(from, 6),
    });
  });
});
