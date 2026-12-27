import { Prisma, TimetableVersionStatus } from '@prisma/client';
import prisma from '../../config/database';
import { ApiError } from '../../utils/error.util';
import { conflictEngine } from './conflict-engine.service';
import { NotificationService } from '../../services/notification.service';
import { addDays, applyReliefCovers, nextDateForDay, REVIEW_STATUSES, todayInNairobi, weekdayOf } from './schedule-guards';

const entryInclude = {
  class: { select: { id: true, name: true, grade: true, stream: true } },
  learningArea: { select: { id: true, name: true, shortName: true } },
  teacher: { select: { id: true, firstName: true, lastName: true } },
  room: true,
  bellPeriod: true
} satisfies Prisma.TimetableEntryInclude;

const timeToMinutes = (value: string) => {
  const [hours, mins] = String(value || '').split(':').map(Number);
  return (hours * 60) + mins;
};

const overlaps = (a: { startTime: string; endTime: string }, b: { startTime: string; endTime: string }) =>
  timeToMinutes(a.startTime) < timeToMinutes(b.endTime) && timeToMinutes(b.startTime) < timeToMinutes(a.endTime);

export class TimetableService {
  async foundation() {
    const [bellSchedules, rooms, allocations, availability, plans] = await Promise.all([
      prisma.bellSchedule.findMany({ include: { periods: { orderBy: { sequence: 'asc' } } }, orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] }),
      prisma.timetableRoom.findMany({ orderBy: { name: 'asc' } }),
      prisma.instructionalAllocation.findMany({ include: { learningArea: { select: { id: true, name: true, shortName: true } } }, orderBy: [{ grade: 'asc' }, { learningArea: { name: 'asc' } }] }),
      prisma.teacherAvailability.findMany({ include: { teacher: { select: { id: true, firstName: true, lastName: true } } }, orderBy: [{ day: 'asc' }, { startTime: 'asc' }] }),
      prisma.timetablePlan.findMany({ include: { bellSchedule: true, versions: { orderBy: { version: 'desc' }, take: 1 } }, orderBy: { updatedAt: 'desc' } })
    ]);
    return { bellSchedules, rooms, allocations, availability, plans };
  }

  createBellSchedule(data: Prisma.BellScheduleCreateInput) {
    return prisma.$transaction(async tx => {
      if (data.isDefault) await tx.bellSchedule.updateMany({ data: { isDefault: false } });
      return tx.bellSchedule.create({ data, include: { periods: { orderBy: { sequence: 'asc' } } } });
    });
  }

  async updateBellSchedule(id: string, data: { name?: string; description?: string; isDefault?: boolean; active?: boolean }) {
    return prisma.$transaction(async tx => {
      if (data.isDefault) await tx.bellSchedule.updateMany({ where: { id: { not: id } }, data: { isDefault: false } });
      return tx.bellSchedule.update({
        where: { id },
        data,
        include: { periods: { orderBy: { sequence: 'asc' } } }
      });
    });
  }

  async updateBellPeriod(
    periodId: string,
    data: { name?: string; type?: any; instructional?: boolean; active?: boolean; startTime?: string; endTime?: string },
    cascade = true
  ) {
    // If timing is being changed and cascade is enabled, shift subsequent periods
    if ((data.startTime || data.endTime) && cascade) {
      const period = await prisma.bellPeriod.findUniqueOrThrow({
        where: { id: periodId },
        include: { bellSchedule: { include: { periods: { orderBy: { sequence: 'asc' } } } } }
      });

      const toMinutes = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
      const toTime = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

      const newStart = data.startTime ? toMinutes(data.startTime) : toMinutes(period.startTime);
      const newEnd   = data.endTime   ? toMinutes(data.endTime)   : toMinutes(period.endTime);
      const oldDuration = toMinutes(period.endTime) - toMinutes(period.startTime);
      const newDuration = newEnd - newStart;
      if (newDuration <= 0) throw new ApiError(400, 'A period must end after it starts.');
      // How far the end moved: covers both a longer period and a period moved later.
      const shift = newEnd - toMinutes(period.endTime);

      const allPeriods = period.bellSchedule.periods;
      const laterPeriods = allPeriods.filter(p => p.sequence > period.sequence);

      await prisma.$transaction(async tx => {
        const changes = [
          { id: periodId, data, startTime: toTime(newStart), endTime: toTime(newEnd) },
          ...(shift !== 0 ? laterPeriods.map(p => {
            const startTime = toTime(toMinutes(p.startTime) + shift);
            const endTime = toTime(toMinutes(p.endTime) + shift);
            return { id: p.id, data: { startTime, endTime }, startTime, endTime };
          }) : [])
        ];
        // Moving later: update the last period first so unique times never collide.
        if (shift > 0) changes.reverse();
        const editable = { status: { notIn: ['PUBLISHED', 'LOCKED', 'ARCHIVED'] as TimetableVersionStatus[] } };
        await tx.timetableVersion.updateMany({
          where: {
            status: { in: REVIEW_STATUSES as TimetableVersionStatus[] },
            entries: { some: { bellPeriodId: { in: changes.map(change => change.id) } } }
          },
          data: { status: 'DRAFT' }
        });
        for (const change of changes) {
          await tx.bellPeriod.update({ where: { id: change.id }, data: change.data });
          // Keep lessons already placed in draft versions on the new times.
          await tx.timetableEntry.updateMany({
            where: { bellPeriodId: change.id, version: editable },
            data: { startTime: change.startTime, endTime: change.endTime }
          });
        }
      });
      return prisma.bellPeriod.findUniqueOrThrow({ where: { id: periodId } });
    }

    return prisma.bellPeriod.update({ where: { id: periodId }, data });
  }

  createRoom(data: Prisma.TimetableRoomCreateInput) {
    return prisma.timetableRoom.create({ data });
  }

  updateRoom(id: string, data: { name?: string; code?: string; type?: any; capacity?: number; building?: string; floor?: string; active?: boolean; notes?: string }) {
    return prisma.timetableRoom.update({ where: { id }, data });
  }

  upsertAllocation(data: Prisma.InstructionalAllocationUncheckedCreateInput) {
    return prisma.instructionalAllocation.upsert({
      where: { academicYear_grade_learningAreaId: { academicYear: data.academicYear, grade: data.grade, learningAreaId: data.learningAreaId } },
      create: data,
      update: data,
      include: { learningArea: { select: { id: true, name: true, shortName: true } } }
    });
  }

  upsertTeacherAvailability(data: Prisma.TeacherAvailabilityUncheckedCreateInput) {
    return prisma.teacherAvailability.upsert({
      where: { teacherId_day_startTime_endTime: { teacherId: data.teacherId, day: data.day, startTime: data.startTime, endTime: data.endTime } },
      create: data,
      update: data,
      include: { teacher: { select: { id: true, firstName: true, lastName: true } } }
    });
  }

  async createPlan(data: { name: string; academicYear: number; term: any; bellScheduleId: string; description?: string; createdById?: string }) {
    return prisma.$transaction(async tx => {
      const plan = await tx.timetablePlan.create({ data });
      const version = await tx.timetableVersion.create({ data: { planId: plan.id, version: 1, createdById: data.createdById } });
      return { ...plan, versions: [version] };
    });
  }

  async listVersions(planId: string) {
    return prisma.timetableVersion.findMany({
      where: { planId },
      orderBy: { version: 'desc' },
      select: {
        id: true, version: true, status: true, changeNote: true,
        createdAt: true, publishedAt: true, approvedAt: true,
        _count: { select: { entries: true } }
      }
    });
  }

  async versionEntries(versionId: string) {
    return prisma.timetableEntry.findMany({ where: { versionId }, include: entryInclude, orderBy: [{ day: 'asc' }, { startTime: 'asc' }] });
  }

  async replaceVersionEntries(versionId: string, entries: Prisma.TimetableEntryUncheckedCreateWithoutVersionInput[]) {
    const version = await prisma.timetableVersion.findUniqueOrThrow({ where: { id: versionId } });
    if (['PUBLISHED', 'LOCKED', 'ARCHIVED'].includes(version.status)) throw new ApiError(400, 'This timetable version is not editable.');
    await prisma.$transaction([
      prisma.timetableEntry.deleteMany({ where: { versionId, locked: false } }),
      prisma.timetableEntry.createMany({ data: entries.map(entry => ({ ...entry, versionId })) }),
      prisma.timetableVersion.updateMany({ where: { id: versionId, status: { in: REVIEW_STATUSES as TimetableVersionStatus[] } }, data: { status: 'DRAFT' } })
    ]);
    return this.versionEntries(versionId);
  }

  async updateEntry(versionId: string, entryId: string, data: Prisma.TimetableEntryUncheckedUpdateInput) {
    const entry = await prisma.timetableEntry.findFirstOrThrow({ where: { id: entryId, versionId }, include: { version: true } });
    if (['PUBLISHED', 'LOCKED', 'ARCHIVED'].includes(entry.version.status)) throw new ApiError(400, 'This timetable version is not editable.');
    const schedulingChange = ['day', 'startTime', 'endTime', 'bellPeriodId', 'classId', 'teacherId', 'roomId', 'learningAreaId']
      .some(field => Object.prototype.hasOwnProperty.call(data, field));
    if (entry.locked && schedulingChange) throw new ApiError(400, 'Unlock this lesson before moving or reassigning it.');
    if (schedulingChange && REVIEW_STATUSES.includes(entry.version.status)) {
      await prisma.timetableVersion.update({ where: { id: versionId }, data: { status: 'DRAFT' } });
    }
    return prisma.timetableEntry.update({ where: { id: entryId }, data, include: entryInclude });
  }

  async conflicts(versionId: string) {
    const entries = await prisma.timetableEntry.findMany({ where: { versionId } });
    const teacherIds = [...new Set(entries.map(entry => entry.teacherId).filter(Boolean))] as string[];
    const roomIds = [...new Set(entries.map(entry => entry.roomId).filter(Boolean))] as string[];
    const [teacherAvailability, roomAvailability] = await Promise.all([
      prisma.teacherAvailability.findMany({ where: { teacherId: { in: teacherIds } } }),
      prisma.roomAvailability.findMany({ where: { roomId: { in: roomIds } } })
    ]);
    return conflictEngine.detect(entries, teacherAvailability, roomAvailability);
  }

  async analytics(versionId: string) {
    const entries = await this.versionEntries(versionId);
    const byTeacher = new Map<string, any>(); const byClass = new Map<string, any>(); const byRoom = new Map<string, any>();
    for (const entry of entries) {
      if (entry.teacher) { const key = entry.teacher.id; const item = byTeacher.get(key) || { id: key, name: `${entry.teacher.firstName} ${entry.teacher.lastName}`, periods: 0, days: new Set() }; item.periods++; item.days.add(entry.day); byTeacher.set(key, item); }
      const classItem = byClass.get(entry.class.id) || { id: entry.class.id, name: entry.class.name, periods: 0, learningAreas: new Set() }; classItem.periods++; classItem.learningAreas.add(entry.learningAreaId); byClass.set(entry.class.id, classItem);
      if (entry.room) { const item = byRoom.get(entry.room.id) || { id: entry.room.id, name: entry.room.name, periods: 0 }; item.periods++; byRoom.set(entry.room.id, item); }
    }
    return { teachers: [...byTeacher.values()].map(x => ({ ...x, days: x.days.size })), classes: [...byClass.values()].map(x => ({ ...x, learningAreas: x.learningAreas.size })), rooms: [...byRoom.values()] };
  }

  async transition(versionId: string, status: TimetableVersionStatus) {
    const version = await prisma.timetableVersion.findUniqueOrThrow({ where: { id: versionId } });
    const allowed: Record<string, TimetableVersionStatus[]> = { DRAFT: ['DEPARTMENT_REVIEW'], GENERATED: ['DEPARTMENT_REVIEW'], DEPARTMENT_REVIEW: ['DRAFT', 'DEPUTY_REVIEW'], DEPUTY_REVIEW: ['DEPARTMENT_REVIEW', 'PRINCIPAL_REVIEW'], PRINCIPAL_REVIEW: ['DEPUTY_REVIEW', 'APPROVED'], APPROVED: ['PRINCIPAL_REVIEW'] };
    if (!allowed[version.status]?.includes(status)) throw new ApiError(400, `Cannot move timetable from ${version.status} to ${status}.`);
    const data: any = { status }; if (status === 'DEPUTY_REVIEW') data.reviewedAt = new Date(); if (status === 'APPROVED') data.approvedAt = new Date();
    return prisma.timetableVersion.update({ where: { id: versionId }, data });
  }

  async cloneVersion(versionId: string, createdById?: string) {
    const source = await prisma.timetableVersion.findUniqueOrThrow({ where: { id: versionId }, include: { entries: true } });
    const latest = await prisma.timetableVersion.aggregate({ where: { planId: source.planId }, _max: { version: true } });
    return prisma.$transaction(async tx => { const version = await tx.timetableVersion.create({ data: { planId: source.planId, version: (latest._max.version || 0) + 1, changeNote: `Restored from version ${source.version}`, createdById } }); if (source.entries.length) await tx.timetableEntry.createMany({ data: source.entries.map(({ id, createdAt, updatedAt, versionId: _, ...entry }) => ({ ...entry, versionId: version.id })) }); return version; });
  }

  /** Count manual overrides currently on ClassSchedule for the plan's term/year.
   *  Used by the publish confirmation dialog to warn admins before they wipe overrides. */
  async getOverrideCount(versionId: string) {
    const version = await prisma.timetableVersion.findUniqueOrThrow({
      where: { id: versionId },
      include: { plan: true, entries: { select: { classId: true } } }
    });
    const classIds = [...new Set(version.entries.map(e => e.classId))];
    if (!classIds.length) return { overrideCount: 0 };
    const overrideCount = await prisma.classSchedule.count({
      where: {
        classId: { in: classIds },
        academicYear: version.plan.academicYear,
        semester: version.plan.term,
        isOverride: true,
      }
    });
    return { overrideCount };
  }

  async publish(versionId: string) {
    const version = await prisma.timetableVersion.findUniqueOrThrow({
      where: { id: versionId },
      include: { plan: true, entries: { include: { learningArea: true, room: true, class: { select: { name: true } } } } }
    });
    if (version.status !== TimetableVersionStatus.APPROVED) throw new ApiError(400, 'Only an approved timetable version can be published.');
    const conflicts = await this.conflicts(versionId);
    if (conflicts.some(conflict => conflict.severity === 'ERROR')) throw new ApiError(400, 'Resolve all hard conflicts before publishing.');

    const classIds = [...new Set(version.entries.map(entry => entry.classId))];

    // Teachers and rooms are shared with classes this version does not replace.
    const otherLessons = await prisma.classSchedule.findMany({
      where: {
        active: true,
        classId: { notIn: classIds },
        academicYear: version.plan.academicYear,
        OR: [{ semester: version.plan.term }, { semester: null }]
      },
      include: { class: { select: { name: true } } }
    });
    for (const entry of version.entries) {
      const clash = otherLessons.find(row =>
        row.day.toUpperCase() === entry.day.toUpperCase() && overlaps(row, entry) &&
        ((entry.teacherId && row.teacherId === entry.teacherId) || (entry.room && row.room === entry.room.name)));
      if (clash) {
        throw new ApiError(400, `Cannot publish: ${entry.class.name} on ${entry.day} ${entry.startTime} uses a teacher or room already booked for ${clash.class.name}.`);
      }
    }

    // Count manual overrides that exist for this term — informational only.
    // Publishing always proceeds; the warning is surfaced in the UI so admins
    // know how many quick-edit changes will be replaced by this publish.
    const replacedRows = await prisma.classSchedule.findMany({
      where: {
        classId: { in: classIds },
        academicYear: version.plan.academicYear,
        semester: version.plan.term
      },
      select: { id: true, classId: true, subject: true, day: true, startTime: true, endTime: true, isOverride: true }
    });
    const overrideCount = replacedRows.filter(row => row.isOverride).length;

    await prisma.$transaction(async tx => {
      await tx.classSchedule.deleteMany({
        where: { classId: { in: classIds }, academicYear: version.plan.academicYear, semester: version.plan.term }
      });
      if (version.entries.length) {
        await tx.classSchedule.createMany({ data: version.entries.map(entry => ({
          classId: entry.classId,
          subject: entry.learningArea.name,
          day: entry.day,
          startTime: entry.startTime,
          endTime: entry.endTime,
          room: entry.room?.name || null,
          teacherId: entry.teacherId,
          learningAreaId: entry.learningAreaId,
          semester: version.plan.term,
          academicYear: version.plan.academicYear,
          // Engine-published rows are canonical — not overrides
          isOverride: false,
        })) });
      }
      await tx.timetableVersion.updateMany({ where: { planId: version.planId, status: 'PUBLISHED' }, data: { status: TimetableVersionStatus.ARCHIVED } });
      await tx.timetableVersion.update({ where: { id: versionId }, data: { status: TimetableVersionStatus.PUBLISHED, publishedAt: new Date() } });
      await tx.timetablePlan.update({ where: { id: version.planId }, data: { status: 'ACTIVE' } });
      // Snapshot of the schedule rows this publish replaced, so overridden
      // lessons remain reconstructible after the destructive swap.
      await tx.auditLog.create({
        data: {
          action: 'TIMETABLE_PUBLISH_OVERRIDES_REPLACED',
          method: 'POST',
          path: `/timetable/versions/${versionId}/publish`,
          params: JSON.stringify({
            versionId,
            planId: version.planId,
            academicYear: version.plan.academicYear,
            semester: version.plan.term,
            replacedCount: replacedRows.length,
            replacedOverrides: overrideCount,
            rows: replacedRows.slice(0, 200)
          })
        }
      });
    });
    const replacedClassNames = [...new Set(replacedRows.map(row => row.classId))]
      .map(classId => version.entries.find(entry => entry.classId === classId)?.class.name || classId);

    // Best-effort notifications — publishing can rewrite every affected
    // teacher's and every enrolled learner's family's weekly schedule, so
    // let them know it changed. Mirrors the notification pattern already
    // used in change-requests.service.ts. Never blocks or fails the publish.
    try {
      const termLabel = `${version.plan.term} ${version.plan.academicYear}`;
      const teacherIds = [...new Set(version.entries.map(entry => entry.teacherId).filter(Boolean))] as string[];

      await Promise.all(teacherIds.map(teacherId =>
        NotificationService.createNotification({
          userId: teacherId,
          title: 'Timetable published',
          message: `A new timetable for ${termLabel} has been published. Your weekly schedule may have changed — check your dashboard.`,
          link: '/app/timetable'
        }).catch((error: any) => console.warn('[Timetable] teacher publish notification failed:', teacherId, error?.message))
      ));

      const enrollments = await prisma.classEnrollment.findMany({
        where: { classId: { in: classIds }, active: true },
        select: { learner: { select: { parentId: true } } }
      });
      const parentIds = [...new Set(enrollments.map(e => e.learner?.parentId).filter(Boolean))] as string[];

      await Promise.all(parentIds.map(parentId =>
        NotificationService.createNotification({
          userId: parentId,
          title: 'Timetable published',
          message: `Your child's class timetable for ${termLabel} has been updated. Check School Today for their schedule.`,
          link: '/app/timetable'
        }).catch((error: any) => console.warn('[Timetable] parent publish notification failed:', parentId, error?.message))
      ));
    } catch (error: any) {
      console.warn('[Timetable] publish notifications failed:', error?.message);
    }

    return { versionId, publishedEntries: version.entries.length, replacedOverrides: overrideCount, replacedClasses: replacedClassNames };
  }

  async deletePlan(planId: string) {
    const plan = await prisma.timetablePlan.findUniqueOrThrow({
      where: { id: planId },
      include: { versions: true }
    });
    const publishedIds = plan.versions.filter(v => v.status === 'PUBLISHED').map(v => v.id);
    await prisma.$transaction(async tx => {
      if (publishedIds.length) {
        // Only the classes this plan published. Other plans stay live.
        const planClasses = await tx.timetableEntry.findMany({
          where: { versionId: { in: publishedIds } },
          select: { classId: true },
          distinct: ['classId']
        });
        await tx.classSchedule.deleteMany({
          where: { classId: { in: planClasses.map(item => item.classId) }, academicYear: plan.academicYear, semester: plan.term }
        });
      }
      await tx.timetablePlan.delete({ where: { id: planId } });
    });
    return { success: true, deletedPlanId: planId, planName: plan.name };
  }

  async resetVersion(versionId: string, clearLocked = true) {
    const version = await prisma.timetableVersion.findUniqueOrThrow({ where: { id: versionId } });
    if (['PUBLISHED', 'LOCKED', 'ARCHIVED'].includes(version.status)) {
      throw new ApiError(400, 'Cannot reset a published or locked timetable version.');
    }
    await prisma.$transaction([
      prisma.timetableEntry.deleteMany({
        where: { versionId, ...(clearLocked ? {} : { locked: false }) }
      }),
      prisma.timetableVersion.update({
        where: { id: versionId },
        data: { status: 'DRAFT', changeNote: 'Reset to blank draft' }
      })
    ]);
    return this.versionEntries(versionId);
  }

  async resetLiveSchedule(academicYear: number, term: any) {
    return prisma.$transaction(async tx => {
      const count = await tx.classSchedule.count({
        where: { academicYear, semester: term }
      });
      await tx.classSchedule.deleteMany({
        where: { academicYear, semester: term }
      });
      await tx.timetableVersion.updateMany({
        where: { plan: { academicYear, term }, status: 'PUBLISHED' },
        data: { status: TimetableVersionStatus.ARCHIVED }
      });
      await tx.timetablePlan.updateMany({
        where: { academicYear, term, status: 'ACTIVE' },
        data: { status: 'DRAFT' }
      });
      return { success: true, clearedLessons: count };
    });
  }

  async deleteBellSchedule(id: string) {
    const plansUsing = await prisma.timetablePlan.count({ where: { bellScheduleId: id } });
    if (plansUsing > 0) {
      throw new ApiError(400, `Cannot delete this bell schedule because it is linked to ${plansUsing} timetable plan(s). Please delete or update those plans first.`);
    }
    await prisma.bellSchedule.delete({ where: { id } });
    return { success: true, deletedId: id };
  }

  async deleteRoom(id: string) {
    await prisma.timetableRoom.delete({ where: { id } });
    return { success: true, deletedId: id };
  }

  async deleteAllocation(id: string) {
    await prisma.instructionalAllocation.delete({ where: { id } });
    return { success: true, deletedId: id };
  }

  async clearAllocations(filter?: { academicYear?: number; grade?: string }) {
    const where: Prisma.InstructionalAllocationWhereInput = {};
    if (filter?.academicYear) where.academicYear = filter.academicYear;
    if (filter?.grade) where.grade = filter.grade;
    const result = await prisma.instructionalAllocation.deleteMany({ where });
    return { success: true, count: result.count };
  }

  async deleteTeacherAvailability(id: string) {
    await prisma.teacherAvailability.delete({ where: { id } });
    return { success: true, deletedId: id };
  }

  static readonly MASTER_RESET_CONFIRMATION = 'RESET-TIMETABLE-DATA';

  async masterReset(options: {
    confirm?: string;
    wipeLiveSchedules?: boolean;
    wipePlans?: boolean;
    wipeAllocations?: boolean;
    wipeRooms?: boolean;
    wipeAvailability?: boolean;
    wipeBellSchedules?: boolean;
  } = {}) {
    // Master reset is irreversible and can wipe the school's entire live
    // schedule. Require an explicit confirmation token (checked again here,
    // not just in the route validator) so this can never fire from a wipe
    // flag being filled in accidentally by a script or a future caller that
    // skips the route layer.
    if (options.confirm !== TimetableService.MASTER_RESET_CONFIRMATION) {
      throw new ApiError(400, `Master reset requires confirmation. Pass confirm: "${TimetableService.MASTER_RESET_CONFIRMATION}".`);
    }

    return prisma.$transaction(async tx => {
      let liveCount = 0;
      let planCount = 0;
      let allocCount = 0;
      let roomCount = 0;
      let availCount = 0;
      let bellCount = 0;

      // Every category below is opt-in (=== true) rather than opt-out, so a
      // caller that omits a flag never accidentally wipes that category.

      // 1. Live class schedules
      if (options.wipeLiveSchedules === true) {
        const res = await tx.classSchedule.deleteMany({});
        liveCount = res.count;
      }

      // 2. Plans, Versions, Entries, Change Requests
      if (options.wipePlans === true) {
        await tx.timetableChangeRequest.deleteMany({});
        await tx.timetableEntry.deleteMany({});
        await tx.timetableVersion.deleteMany({});
        const res = await tx.timetablePlan.deleteMany({});
        planCount = res.count;
      }

      // 3. Instructional Allocations
      if (options.wipeAllocations === true) {
        const res = await tx.instructionalAllocation.deleteMany({});
        allocCount = res.count;
      }

      // 4. Availability rules
      if (options.wipeAvailability === true) {
        await tx.roomAvailability.deleteMany({});
        const res = await tx.teacherAvailability.deleteMany({});
        availCount = res.count;
      }

      // 5. Rooms
      if (options.wipeRooms === true) {
        await tx.roomAvailability.deleteMany({});
        const res = await tx.timetableRoom.deleteMany({});
        roomCount = res.count;
      }

      // 6. Bell Schedules (only if plans also wiped)
      if (options.wipeBellSchedules === true) {
        if (options.wipePlans !== true) {
          throw new ApiError(400, 'Cannot wipe bell schedules without also wiping timetable plans.');
        }
        await tx.bellPeriod.deleteMany({});
        const res = await tx.bellSchedule.deleteMany({});
        bellCount = res.count;
      }

      return {
        success: true,
        summary: {
          clearedLiveSchedules: liveCount,
          clearedPlans: planCount,
          clearedAllocations: allocCount,
          clearedRooms: roomCount,
          clearedAvailability: availCount,
          clearedBellSchedules: bellCount,
        }
      };
    });
  }

  /**
   * Gap Analysis — cross-references active classes for the plan's term/year
   * against instructional allocations and generated entries. Returns a per-class
   * breakdown of scheduled vs. required periods and lists fully unscheduled classes.
   */
  async gapAnalysis(versionId: string) {
    const version = await prisma.timetableVersion.findUniqueOrThrow({
      where: { id: versionId },
      include: {
        plan: true,
        entries: {
          include: {
            learningArea: { select: { id: true, name: true } },
            class: { select: { id: true, name: true, grade: true } }
          }
        }
      }
    });

    const { academicYear, term } = version.plan;

    // All active classes for this year+term
    const activeClasses = await prisma.class.findMany({
      where: { academicYear, term, active: true, archived: false },
      select: { id: true, name: true, grade: true, stream: true }
    });

    // All instructional allocations for this year
    const allocations = await prisma.instructionalAllocation.findMany({
      where: { academicYear, active: true },
      include: { learningArea: { select: { id: true, name: true } } }
    });

    // Build entry map: classId → Map<learningAreaId, count>
    const entryMap = new Map<string, Map<string, number>>();
    for (const entry of version.entries) {
      if (!entryMap.has(entry.classId)) entryMap.set(entry.classId, new Map());
      const areaMap = entryMap.get(entry.classId)!;
      areaMap.set(entry.learningAreaId, (areaMap.get(entry.learningAreaId) || 0) + 1);
    }

    const classReports = activeClasses.map(cls => {
      const gradeAllocations = allocations.filter(a => a.grade === cls.grade);
      const areaMap = entryMap.get(cls.id) || new Map();
      const totalRequired = gradeAllocations.reduce((sum, a) => sum + a.targetWeeklyPeriods, 0);
      const totalScheduled = [...areaMap.values()].reduce((sum, n) => sum + n, 0);

      const subjects = gradeAllocations.map(alloc => ({
        learningAreaId: alloc.learningAreaId,
        learningAreaName: alloc.learningArea.name,
        required: alloc.targetWeeklyPeriods,
        scheduled: areaMap.get(alloc.learningAreaId) || 0,
        gap: alloc.targetWeeklyPeriods - (areaMap.get(alloc.learningAreaId) || 0)
      })).filter(s => s.gap !== 0);

      return {
        classId: cls.id,
        className: cls.name,
        grade: cls.grade,
        stream: cls.stream,
        totalRequired,
        totalScheduled,
        coveragePct: totalRequired > 0 ? Math.round((totalScheduled / totalRequired) * 100) : 100,
        hasEntries: entryMap.has(cls.id),
        subjectGaps: subjects
      };
    });

    const totalRequired  = classReports.reduce((sum, c) => sum + c.totalRequired, 0);
    const totalScheduled = classReports.reduce((sum, c) => sum + c.totalScheduled, 0);
    const unscheduledClasses = classReports.filter(c => !c.hasEntries);
    const partialClasses     = classReports.filter(c => c.hasEntries && c.coveragePct < 100);
    const fullyScheduled     = classReports.filter(c => c.coveragePct >= 100);

    return {
      versionId,
      academicYear,
      term,
      summary: {
        totalActiveClasses: activeClasses.length,
        fullyScheduled: fullyScheduled.length,
        partiallyScheduled: partialClasses.length,
        unscheduled: unscheduledClasses.length,
        overallCoveragePct: totalRequired > 0 ? Math.round((totalScheduled / totalRequired) * 100) : 0,
        totalRequired,
        totalScheduled
      },
      classes: classReports.sort((a, b) => a.coveragePct - b.coveragePct) // worst first
    };
  }

  // ── Relief Cover & Emergency Absence Engine ────────────────────────────────
  async getAbsenceImpact(teacherId: string, day: string, academicYear?: number, semester?: string) {
    const teacher = await prisma.user.findUnique({
      where: { id: teacherId },
      select: { id: true, firstName: true, lastName: true, email: true, phone: true }
    });
    if (!teacher) throw new ApiError(404, 'Teacher not found');

    // 1. Find all affected published lessons for this teacher on this day
    const scheduleWhere: Prisma.ClassScheduleWhereInput = {
      teacherId,
      day: day as any,
    };
    if (academicYear) scheduleWhere.academicYear = Number(academicYear);
    if (semester) scheduleWhere.semester = semester as any;

    const affectedLessons = await prisma.classSchedule.findMany({
      where: scheduleWhere,
      include: {
        class: { select: { id: true, name: true, grade: true, stream: true } },
        learningArea: { select: { id: true, name: true, shortName: true } }
      },
      orderBy: [{ startTime: 'asc' }]
    });

    // 2. Fetch all other active teachers to find candidate substitutes
    const allTeachers = await prisma.user.findMany({
      where: {
        role: 'TEACHER',
        status: 'ACTIVE',
        archived: false,
        id: { not: teacherId }
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true
      },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }]
    });

    // 3. Fetch all schedules for this day to check teacher occupancy
    const daySchedules = await prisma.classSchedule.findMany({
      where: {
        day: day as any,
        teacherId: { in: allTeachers.map(t => t.id) },
        ...(academicYear ? { academicYear: Number(academicYear) } : {}),
        ...(semester ? { semester: semester as any } : {})
      },
      select: {
        id: true,
        teacherId: true,
        startTime: true,
        endTime: true,
        subject: true,
        class: { select: { name: true } }
      }
    });

    // 4. Fetch teacher availability blackout rules for this day
    const blackouts = await prisma.teacherAvailability.findMany({
      where: {
        day,
        available: false,
        teacherId: { in: allTeachers.map(t => t.id) }
      }
    });

    // 5. Fetch teacher subject assignments / schedules to score subject compatibility
    const teacherSubjectsMap = new Map<string, Set<string>>();
    const allTeacherSchedules = await prisma.classSchedule.findMany({
      where: { teacherId: { in: allTeachers.map(t => t.id) } },
      select: { teacherId: true, subject: true, learningAreaId: true }
    });
    for (const row of allTeacherSchedules) {
      if (!row.teacherId) continue;
      if (!teacherSubjectsMap.has(row.teacherId)) teacherSubjectsMap.set(row.teacherId, new Set());
      if (row.subject) teacherSubjectsMap.get(row.teacherId)!.add(row.subject.trim().toLowerCase());
      if (row.learningAreaId) teacherSubjectsMap.get(row.teacherId)!.add(row.learningAreaId);
    }

    const toMinutes = (t: string) => {
      if (!t) return 0;
      const [h, m] = t.split(':').map(Number);
      return (h || 0) * 60 + (m || 0);
    };

    const overlaps = (s1: string, e1: string, s2: string, e2: string) => {
      return toMinutes(s1) < toMinutes(e2) && toMinutes(s2) < toMinutes(e1);
    };

    // For each affected lesson, determine candidate substitutes
    const lessonsWithCandidates = affectedLessons.map(lesson => {
      const lessonSubj = (lesson.subject || lesson.learningArea?.name || '').trim().toLowerCase();
      const lessonAreaId = lesson.learningAreaId;

      const candidates = allTeachers.map(candidate => {
        // Is candidate busy at this time?
        const busySchedule = daySchedules.find(ds =>
          ds.teacherId === candidate.id && overlaps(ds.startTime, ds.endTime, lesson.startTime, lesson.endTime)
        );

        // Does candidate have a blackout rule?
        const hasBlackout = blackouts.some(b =>
          b.teacherId === candidate.id && overlaps(b.startTime, b.endTime, lesson.startTime, lesson.endTime)
        );

        const isFree = !busySchedule && !hasBlackout;

        // Subject match score
        const knownSubjects = teacherSubjectsMap.get(candidate.id) || new Set();
        const matchesSubject = (lessonSubj && knownSubjects.has(lessonSubj)) || (lessonAreaId ? knownSubjects.has(lessonAreaId) : false);

        let matchType: 'SPECIALIST' | 'GENERAL' | 'BUSY' = 'GENERAL';
        if (!isFree) {
          matchType = 'BUSY';
        } else if (matchesSubject) {
          matchType = 'SPECIALIST';
        }

        return {
          teacher: candidate,
          isFree,
          busyReason: busySchedule ? `Teaching ${busySchedule.subject} in ${busySchedule.class?.name || 'class'}` : (hasBlackout ? 'Marked Unavailable' : null),
          matchesSubject,
          matchType,
          recommendationScore: !isFree ? 0 : (matchesSubject ? 100 : 50)
        };
      }).sort((a, b) => b.recommendationScore - a.recommendationScore);

      const freeCandidates = candidates.filter(c => c.isFree);
      const specialistCandidates = freeCandidates.filter(c => c.matchesSubject);

      return {
        lesson: {
          id: lesson.id,
          classId: lesson.classId,
          className: lesson.class?.name || 'Class',
          grade: lesson.class?.grade,
          subject: lesson.subject,
          learningArea: lesson.learningArea,
          day: lesson.day,
          startTime: lesson.startTime,
          endTime: lesson.endTime,
          room: lesson.room,
          isOverride: lesson.isOverride
        },
        candidates,
        freeCount: freeCandidates.length,
        specialistCount: specialistCandidates.length,
        bestRecommendation: freeCandidates[0] || null
      };
    });

    return {
      teacher,
      day,
      totalAffectedLessons: affectedLessons.length,
      affectedLessons: lessonsWithCandidates,
      hasOrphanedLessons: affectedLessons.length > 0
    };
  }

  async assignReliefCover(data: {
    scheduleId: string;
    reliefTeacherId: string;
    date?: string;
    reason?: string;
    overriddenBy?: string;
  }) {
    const schedule = await prisma.classSchedule.findUniqueOrThrow({
      where: { id: data.scheduleId },
      include: {
        class: { select: { name: true } },
        teacher: { select: { firstName: true, lastName: true } }
      }
    });

    const reliefTeacher = await prisma.user.findUniqueOrThrow({
      where: { id: data.reliefTeacherId },
      select: { id: true, firstName: true, lastName: true }
    });

    // Cover applies to one date. Default: the next time this lesson happens.
    const date = data.date ? new Date(`${data.date}T00:00:00.000Z`) : nextDateForDay(schedule.day);
    if (weekdayOf(date) !== schedule.day.toUpperCase()) {
      throw new ApiError(400, `That date is not a ${schedule.day}.`);
    }
    if (date < todayInNairobi()) throw new ApiError(400, 'Cover cannot be assigned for a past date.');

    // Guard against double-booking the substitute. Check every lesson that
    // day, then any cover they already hold on the same date.
    const clashCandidates = await prisma.classSchedule.findMany({
      where: {
        teacherId: data.reliefTeacherId,
        day: schedule.day,
        academicYear: schedule.academicYear,
        semester: schedule.semester,
        id: { not: data.scheduleId }
      },
      include: { class: { select: { name: true } } }
    });
    const clash = clashCandidates.find(candidate => overlaps(candidate, schedule));
    if (clash) {
      throw new ApiError(409, `Cannot assign: ${reliefTeacher.firstName} ${reliefTeacher.lastName} is already teaching ${clash.subject} for ${clash.class.name} at that time (${clash.day} ${clash.startTime}–${clash.endTime}).`);
    }

    const otherCovers = await prisma.reliefCover.findMany({
      where: { reliefTeacherId: data.reliefTeacherId, date, scheduleId: { not: data.scheduleId } }
    });
    if (otherCovers.length) {
      const covered = await prisma.classSchedule.findMany({ where: { id: { in: otherCovers.map(c => c.scheduleId) } } });
      if (covered.some(row => overlaps(row, schedule))) {
        throw new ApiError(409, `Cannot assign: ${reliefTeacher.firstName} ${reliefTeacher.lastName} is already covering another lesson at that time.`);
      }
    }

    const cover = { reliefTeacherId: data.reliefTeacherId, reason: data.reason || null, createdById: data.overriddenBy || null };
    const updated = await prisma.reliefCover.upsert({
      where: { scheduleId_date: { scheduleId: data.scheduleId, date } },
      create: { scheduleId: data.scheduleId, date, ...cover },
      update: cover
    });

    return {
      success: true,
      message: `Assigned ${reliefTeacher.firstName} ${reliefTeacher.lastName} to cover ${schedule.subject} for ${schedule.class.name} on ${date.toISOString().slice(0, 10)} (${schedule.startTime}–${schedule.endTime})`,
      cover: updated
    };
  }

  async batchAssignRelief(data: {
    assignments: Array<{ scheduleId: string; reliefTeacherId: string; date?: string; reason?: string }>;
    overriddenBy?: string;
  }) {
    // Per-item error isolation: one bad assignment (a clash, a missing
    // schedule/teacher) no longer aborts the whole batch after some items
    // already committed with no way for the caller to know what succeeded.
    const results: any[] = [];
    const errors: Array<{ scheduleId: string; reliefTeacherId: string; error: string }> = [];
    for (const a of data.assignments) {
      try {
        const res = await this.assignReliefCover({
          scheduleId: a.scheduleId,
          reliefTeacherId: a.reliefTeacherId,
          date: a.date,
          reason: a.reason,
          overriddenBy: data.overriddenBy
        });
        results.push(res);
      } catch (error: any) {
        errors.push({ scheduleId: a.scheduleId, reliefTeacherId: a.reliefTeacherId, error: error?.message || 'Assignment failed' });
      }
    }
    return {
      success: errors.length === 0,
      count: results.length,
      failedCount: errors.length,
      results,
      errors
    };
  }

  async getSyllabusDeficitReport(academicYear?: number, semester?: string) {
    const year = academicYear || new Date().getFullYear();
    const where: Prisma.ClassScheduleWhereInput = {
      academicYear: Number(year),
      ...(semester ? { semester: semester as any } : {})
    };

    const [schedules, allocations, teachers] = await Promise.all([
      prisma.classSchedule.findMany({
        where,
        include: {
          class: { select: { id: true, name: true, grade: true } },
          teacher: { select: { id: true, firstName: true, lastName: true } },
          learningArea: { select: { id: true, name: true } }
        }
      }),
      prisma.instructionalAllocation.findMany({
        where: { academicYear: Number(year), active: true },
        include: { learningArea: { select: { id: true, name: true } } }
      }),
      prisma.user.findMany({
        where: { role: 'TEACHER', status: 'ACTIVE', archived: false },
        select: { id: true, firstName: true, lastName: true }
      })
    ]);

    // Dated relief cover given this year
    const covers = await prisma.reliefCover.findMany({
      where: {
        scheduleId: { in: schedules.map(s => s.id) },
        date: { gte: new Date(Date.UTC(Number(year), 0, 1)), lte: addDays(todayInNairobi(), 6) }
      }
    });
    const coverStats = new Map<string, number>();
    for (const cover of covers) {
      coverStats.set(cover.reliefTeacherId, (coverStats.get(cover.reliefTeacherId) || 0) + 1);
    }

    const teacherWorkloads = teachers.map(t => ({
      id: t.id,
      name: `${t.firstName} ${t.lastName}`,
      regularLessons: schedules.filter(s => s.teacherId === t.id).length,
      coverLessons: coverStats.get(t.id) || 0,
      totalWeeklyLessons: schedules.filter(s => s.teacherId === t.id).length
    })).sort((a, b) => b.coverLessons - a.coverLessons);

    return {
      academicYear: year,
      semester,
      totalLessons: schedules.length,
      regularLessons: schedules.length,
      reliefCoverLessons: covers.length,
      // Share of this week's lesson slots with no cover recorded.
      continuityRate: schedules.length > 0 ? Math.round(((schedules.length - covers.filter(c => c.date >= todayInNairobi()).length) / schedules.length) * 100) : 100,
      teacherWorkloads: teacherWorkloads.filter(t => t.totalWeeklyLessons > 0)
    };
  }

  /**
   * Fetches Annual Planner calendar milestones (Holidays, Midterms, Exams, Term Dates)
   * that fall within the academic year and term, enabling the timetable engine
   * and live schedule views to account for non-instructional days and exam weeks.
   */
  async getCalendarMilestones(academicYear?: number, term?: string) {
    const year = academicYear || new Date().getFullYear();
    const where: any = {
      academicYear: Number(year),
      type: { in: ['HOLIDAY', 'MIDTERM_BREAK', 'EXAM_WEEK', 'EXAM', 'TERM_OPENING', 'TERM_CLOSING'] }
    };
    if (term) where.term = term;

    const events = await prisma.event.findMany({
      where,
      orderBy: { startDate: 'asc' },
      select: {
        id: true,
        title: true,
        description: true,
        startDate: true,
        endDate: true,
        allDay: true,
        type: true,
        term: true,
        academicYear: true,
        location: true
      }
    });

    const holidays = events.filter(e => e.type === 'HOLIDAY');
    const midterms = events.filter(e => e.type === 'MIDTERM_BREAK');
    const exams = events.filter(e => e.type === 'EXAM_WEEK' || e.type === 'EXAM');
    const termOpening = events.find(e => e.type === 'TERM_OPENING');
    const termClosing = events.find(e => e.type === 'TERM_CLOSING');

    return {
      academicYear: year,
      term,
      events,
      summary: {
        totalHolidays: holidays.length,
        hasMidtermBreak: midterms.length > 0,
        examEventsCount: exams.length,
        termOpeningDate: termOpening ? termOpening.startDate : null,
        termClosingDate: termClosing ? termClosing.startDate : null
      }
    };
  }

  /**
   * Retrieves effective weekly schedule with calendar milestone overlays (Holidays, Exam Blocks)
   * for a specific Monday-starting calendar week.
   */
  async getEffectiveWeeklySchedule(options: {
    academicYear?: number;
    term?: string;
    classId?: string;
    weekStartDate: string; // YYYY-MM-DD (Monday)
  }) {
    const year = options.academicYear || new Date().getFullYear();
    const weekStart = new Date(options.weekStartDate);
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 4); // Friday
    weekEnd.setHours(23, 59, 59, 999);

    // Fetch planner events that intersect this Monday-Friday range
    const calendarEvents = await prisma.event.findMany({
      where: {
        startDate: { lte: weekEnd },
        endDate: { gte: weekStart }
      },
      select: {
        id: true,
        title: true,
        description: true,
        startDate: true,
        endDate: true,
        type: true,
        allDay: true
      }
    });

    // Map each day (Monday-Friday) to any intersecting full-day or special event
    const daysOfWeek = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    const dayMilestones: Record<string, any[]> = {};
    daysOfWeek.forEach(day => { dayMilestones[day] = []; });

    for (let i = 0; i < 5; i++) {
      const currentDayDate = new Date(weekStart);
      currentDayDate.setDate(weekStart.getDate() + i);
      const dayName = daysOfWeek[i];

      const matchedEvents = calendarEvents.filter(e => {
        const start = new Date(e.startDate);
        const end = new Date(e.endDate);
        start.setHours(0, 0, 0, 0);
        end.setHours(23, 59, 59, 999);
        return currentDayDate >= start && currentDayDate <= end;
      });

      dayMilestones[dayName] = matchedEvents;
    }

    // Fetch standard published schedules
    const where: Prisma.ClassScheduleWhereInput = {
      academicYear: Number(year),
      ...(options.term ? { semester: options.term as any } : {}),
      ...(options.classId && options.classId !== 'all' ? { classId: options.classId } : {})
    };

    const schedules = await prisma.classSchedule.findMany({
      where,
      include: {
        class: { select: { id: true, name: true, grade: true } },
        teacher: { select: { id: true, firstName: true, lastName: true } },
        learningArea: { select: { id: true, name: true } }
      },
      orderBy: [{ day: 'asc' }, { startTime: 'asc' }]
    });

    const isExamWeek = calendarEvents.some(e => e.type === 'EXAM_WEEK' || e.type === 'EXAM');
    const hasMidterm = calendarEvents.some(e => e.type === 'MIDTERM_BREAK');

    return {
      academicYear: year,
      term: options.term,
      weekStartDate: options.weekStartDate,
      isExamWeek,
      hasMidterm,
      dayMilestones,
      schedules: await applyReliefCovers(schedules, weekStart)
    };
  }
}

export const timetableService = new TimetableService();
