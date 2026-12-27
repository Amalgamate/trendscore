/**
 * Class Controller
 * Handles class management and learner enrollment for a single-tenant environment
 */

import { Response } from 'express';
import prisma from '../config/database';
import { ApiError } from '../utils/error.util';
import { AuthRequest } from '../middleware/permissions.middleware';
import { Term } from '@prisma/client';
import { configService } from '../services/config.service';
import { getInstitutionType } from '../utils/institutionNormalizer';
import { hasAnyRole } from '../utils/roleNormalizer';
import { assertLearnerRecordAccess, getStudentLearnerIds } from '../services/learner-record-access.service';
import { parentAccessService } from '../services/parent-access.service';
import { addDays, applyReliefCovers, findScheduleClash, toMinutes, todayInNairobi } from '../modules/timetable/schedule-guards';

const STAFF_ROLES = ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'DEPUTY_HEAD_TEACHER', 'HEAD_OF_CURRICULUM', 'TEACHER', 'ACCOUNTANT', 'RECEPTIONIST', 'LIBRARIAN', 'NURSE'];
const WEEKDAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];

export class ClassController {
  private normalizeCapacity(value: any, fallback = 40): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : fallback;
  }

  private async generateClassCode(): Promise<string> {
    const totalClasses = await prisma.class.count();
    const nextNumber = totalClasses + 1;
    let classCode = `CLS-${String(nextNumber).padStart(5, '0')}`;

    let existing = await prisma.class.findUnique({ where: { classCode } });
    let counter = nextNumber;
    while (existing) {
      counter++;
      classCode = `CLS-${String(counter).padStart(5, '0')}`;
      existing = await prisma.class.findUnique({ where: { classCode } });
    }
    return classCode;
  }

  private async getActiveContext() {
    const activeConfig = await configService.getActiveTermConfig();
    if (activeConfig) {
      return { academicYear: activeConfig.academicYear, term: activeConfig.term };
    }

    // Fallback: If no active TermConfig, try to find the most recent year that has classes
    const latestClass = await prisma.class.findFirst({
      orderBy: { academicYear: 'desc' },
      select: { academicYear: true, term: true }
    });

    if (latestClass) {
      return { academicYear: latestClass.academicYear, term: latestClass.term };
    }

    // Ultimate fallback: current year
    const year = new Date().getFullYear();
    const month = new Date().getMonth();
    let term: Term = 'TERM_1';
    if (month >= 4 && month <= 7) term = 'TERM_2';
    if (month >= 8 && month <= 11) term = 'TERM_3';
    return { academicYear: year, term };
  }

  async getAllClasses(req: AuthRequest, res: Response) {
    const { grade, stream, academicYear, term, active = 'true' } = req.query;
    const institutionType = getInstitutionType(req);
    const whereClause: any = { institutionType };

    if (grade) whereClause.grade = grade as string;
    if (stream) whereClause.stream = stream as any;

    if (academicYear) whereClause.academicYear = parseInt(academicYear as string);
    if (term) whereClause.term = term as Term;

    // Track whether the caller pinned a specific term/year or we resolved it
    const callerPinnedTermYear = !!(academicYear || term);
    let resolvedContext = { academicYear: whereClause.academicYear, term: whereClause.term };
    let usedFallback = false;

    if (!academicYear && !term) {
      const context = await this.getActiveContext();
      whereClause.academicYear = context.academicYear;
      whereClause.term = context.term;
      resolvedContext = { academicYear: context.academicYear, term: context.term };
    }

    if (active) whereClause.active = active === 'true';

    // Scope teachers to only their assigned class(es) so the frontend
    // never needs to do its own fragile ID-matching filter.
    if (req.user?.role === 'TEACHER') {
      whereClause.OR = [
        { teacherId: req.user.userId },
        { teacherAssignments: { some: { teacherId: req.user.userId } } },
      ];
    }

    let classes = await prisma.class.findMany({
      where: whereClause,
      include: {
        teacher: { select: { id: true, firstName: true, lastName: true, email: true } },
        teacherAssignments: { include: { teacher: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } } },
        _count: { select: { enrollments: { where: { active: true } } } },
      },
      orderBy: [{ grade: 'asc' }, { stream: 'asc' }],
    });

    // If the active-term query returned nothing (classes haven't been set up for
    // this term yet) and the caller didn't pin a specific term/year, fall back to
    // the most recent term that actually has classes for this institution so the
    // attendance, grading, and other pages never show an empty dropdown.
    if (classes.length === 0 && !callerPinnedTermYear) {
      const latestClassForInstitution = await prisma.class.findFirst({
        where: { institutionType, active: whereClause.active },
        orderBy: [{ academicYear: 'desc' }, { createdAt: 'desc' }],
        select: { academicYear: true, term: true },
      });

      if (latestClassForInstitution) {
        const fallbackWhere = {
          ...whereClause,
          academicYear: latestClassForInstitution.academicYear,
          term: latestClassForInstitution.term,
        };
        classes = await prisma.class.findMany({
          where: fallbackWhere,
          include: {
            teacher: { select: { id: true, firstName: true, lastName: true, email: true } },
            teacherAssignments: { include: { teacher: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } } },
            _count: { select: { enrollments: { where: { active: true } } } },
          },
          orderBy: [{ grade: 'asc' }, { stream: 'asc' }],
        });
        if (classes.length) {
          // The rows on screen now belong to a different year/term than the
          // active context. Say so explicitly — silently swapping the context
          // is how a class list can show a class that the promotion engine
          // (which filters on the target year/term) cannot find.
          usedFallback = true;
          resolvedContext = {
            academicYear: latestClassForInstitution.academicYear,
            term: latestClassForInstitution.term,
          };
        }
      }
    }

    // Augment each class with a learner count by grade (covers students admitted
    // without an explicit ClassEnrollment record)
    const classesWithOccupancy = await Promise.all(classes.map(async (cls) => {
      const enrollmentCount = cls._count.enrollments;

      // If no enrollment records, fall back to counting learners by grade+stream
      let occupancy = enrollmentCount;
      if (enrollmentCount === 0) {
        occupancy = await prisma.learner.count({
          where: {
            grade: cls.grade,
            institutionType,
            ...(cls.stream ? { stream: cls.stream } : {}),
            status: 'ACTIVE',
            archived: false,
          },
        });
      }

      return {
        ...cls,
        _count: { ...cls._count, enrollments: occupancy },
      };
    }));

    res.json({
      success: true,
      data: classesWithOccupancy,
      count: classesWithOccupancy.length,
      // Which year/term these rows actually belong to, and whether we had to
      // fall back because the active context had no classes set up.
      context: { ...resolvedContext, usedFallback },
    });
  }

  async getClassById(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const institutionType = getInstitutionType(req);
    if (req.user?.role === 'TEACHER') {
      const assigned = await prisma.class.findFirst({
        where: { id, OR: [{ teacherId: req.user.userId }, { teacherAssignments: { some: { teacherId: req.user.userId } } }] },
        select: { id: true },
      });
      if (!assigned) throw new ApiError(403, 'You can only view learners in your assigned classes');
    }

    const classData = await prisma.class.findFirst({
      where: { id, institutionType },
      include: {
        teacher: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
        teacherAssignments: { include: { teacher: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } } },
        enrollments: {
          where: { active: true },
          include: {
            learner: {
              select: {
                id: true,
                admissionNumber: true,
                firstName: true,
                lastName: true,
                middleName: true,
                dateOfBirth: true,
                gender: true,
                status: true,
                photoUrl: true,
                feeInvoices: {
                  where: { status: { not: 'CANCELLED' } },
                  select: { id: true, totalAmount: true, paidAmount: true, balance: true, status: true },
                },
              },
            },
          },
          orderBy: { learner: { firstName: 'asc' } }
        },
        schedules: {
          include: {
            teacher: { select: { id: true, firstName: true, lastName: true } },
            learningArea: { select: { id: true, name: true, shortName: true } }
          },
          orderBy: [
            { day: 'asc' },
            { startTime: 'asc' }
          ]
        }
      },
    });

    if (!classData) throw new ApiError(404, 'Class not found');
    if (req.user?.role === 'TEACHER') {
      const teacherView = {
        ...classData,
        enrollments: classData.enrollments.map((enrollment) => {
          const learner = enrollment.learner as typeof enrollment.learner & { feeInvoices?: unknown };
          const { feeInvoices: _feeInvoices, ...learnerDetails } = learner;
          void _feeInvoices;
          return { ...enrollment, learner: learnerDetails };
        }),
      };
      res.json({ success: true, data: teacherView });
      return;
    }
    res.json({ success: true, data: classData });
  }

  async createClass(req: AuthRequest, res: Response) {
    const { name, grade, stream, academicYear, term, capacity = 40, room } = req.body;
    const requestedTeacherIds = req.body.teacherIds ?? [req.body.teacherId ?? req.body.classTeacherId].filter(Boolean);
    const teacherIds = Array.from(new Set(requestedTeacherIds as string[]));
    const institutionType = getInstitutionType(req);

    if (!grade || !String(stream || '').trim()) throw new ApiError(400, 'Grade and stream are required. Configure the stream first.');

    let finalYear = academicYear;
    let finalTerm = term;
    if (!finalYear || !finalTerm) {
      const context = await this.getActiveContext();
      finalYear = finalYear || context.academicYear;
      finalTerm = finalTerm || context.term;
    }

    await this.validateClassTeachers(teacherIds);

    const finalStream = String(stream).trim();
    const configuredStream = await prisma.stream.findFirst({
      where: { name: finalStream, active: true, archived: false },
      select: { id: true },
    });
    if (!configuredStream) throw new ApiError(400, `Stream "${finalStream}" is not an active configured stream.`);
    const finalName = name || `${grade} ${finalStream}`;

    const existingClass = await prisma.class.findFirst({
      where: { institutionType, grade: grade as string, stream: finalStream as any, academicYear: finalYear, term: finalTerm as Term }
    });
    if (existingClass) throw new ApiError(409, 'Class already exists for this term');

    const classCode = await this.generateClassCode();
    const newClass = await prisma.class.create({
      data: {
        classCode, name: finalName, grade: grade as string, institutionType, stream: finalStream as any,
        teacherId: teacherIds[0] ?? null, academicYear: finalYear, term: finalTerm as Term,
        capacity: this.normalizeCapacity(capacity), room,
        teacherAssignments: { create: teacherIds.map((teacherId) => ({ teacherId })) },
      },
      include: {
        teacher: { select: { id: true, firstName: true, lastName: true } },
        teacherAssignments: { include: { teacher: { select: { id: true, firstName: true, lastName: true } } } },
      }
    });

    res.status(201).json({ success: true, data: newClass });
  }

  async updateClass(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const { name, teacherId, capacity, room, active } = req.body;
    const requestedTeacherIds = req.body.teacherIds;

    const classData = await prisma.class.findUnique({ where: { id } });
    if (!classData) throw new ApiError(404, 'Class not found');

    const updateData: any = {};
    if (name) updateData.name = name;
    if (requestedTeacherIds !== undefined) {
      const teacherIds = Array.from(new Set(requestedTeacherIds as string[]));
      await this.validateClassTeachers(teacherIds);
      updateData.teacherId = teacherIds[0] ?? null;
      const updatedClass = await prisma.$transaction(async (tx) => {
        await tx.classTeacherAssignment.deleteMany({ where: { classId: id } });
        if (teacherIds.length) {
          await tx.classTeacherAssignment.createMany({ data: teacherIds.map((assignedTeacherId) => ({ classId: id, teacherId: assignedTeacherId })) });
        }
        return tx.class.update({ where: { id }, data: { ...updateData, ...(teacherId !== undefined && !teacherIds.length ? { teacherId } : {}) }, include: {
          teacher: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
          teacherAssignments: { include: { teacher: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } } },
        } });
      });
      return res.json({ success: true, data: updatedClass });
    }
    const requestedSingleTeacherId = teacherId !== undefined ? teacherId : req.body.classTeacherId;
    if (requestedSingleTeacherId !== undefined) {
      const ids = requestedSingleTeacherId ? [requestedSingleTeacherId] : [];
      await this.validateClassTeachers(ids);
      updateData.teacherId = requestedSingleTeacherId;
      const updatedClass = await prisma.$transaction(async (tx) => {
        await tx.classTeacherAssignment.deleteMany({ where: { classId: id } });
        if (ids.length) await tx.classTeacherAssignment.create({ data: { classId: id, teacherId: ids[0] } });
        return tx.class.update({ where: { id }, data: updateData, include: {
          teacher: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
          teacherAssignments: { include: { teacher: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } } },
        } });
      });
      return res.json({ success: true, data: updatedClass });
    }
    if (capacity !== undefined) updateData.capacity = this.normalizeCapacity(capacity, classData.capacity);
    if (room !== undefined) updateData.room = room;
    if (active !== undefined) updateData.active = active;

    const updatedClass = await prisma.class.update({
      where: { id },
      data: updateData,
      include: {
        teacher: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
        teacherAssignments: { include: { teacher: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } } },
      }
    });

    res.json({ success: true, data: updatedClass });
  }

  async enrollLearner(req: AuthRequest, res: Response) {
    const { classId, learnerId } = req.body;
    if (!classId || !learnerId) throw new ApiError(400, 'Missing fields');

    const classData = await prisma.class.findUnique({ where: { id: classId } });
    if (!classData) throw new ApiError(404, 'Class not found');

    const learner = await prisma.learner.findUnique({ where: { id: learnerId } });
    if (!learner) throw new ApiError(404, 'Learner not found');

    const existingEnrollment = await prisma.classEnrollment.findFirst({
      where: { learnerId, active: true, class: { academicYear: classData.academicYear, term: classData.term } }
    });
    if (existingEnrollment && existingEnrollment.classId !== classId) {
      throw new ApiError(400, 'Learner already enrolled in another class this term');
    }

    const enrollment = await prisma.classEnrollment.upsert({
      where: { classId_learnerId: { classId, learnerId } },
      update: { active: true },
      create: { classId, learnerId }
    });

    res.status(201).json({ success: true, data: enrollment });
  }

  async unenrollLearner(req: AuthRequest, res: Response) {
    const { classId, learnerId } = req.body;
    await prisma.classEnrollment.update({
      where: { classId_learnerId: { classId, learnerId } },
      data: { active: false }
    });
    res.json({ success: true, message: 'Unenrolled successfully' });
  }

  async getLearnerClass(req: AuthRequest, res: Response) {
    const { learnerId } = req.params;
    if (!hasAnyRole(req.user!, STAFF_ROLES)) {
      await assertLearnerRecordAccess(req.user, learnerId, ['PARENT', 'STUDENT']);
    }
    const enrollment = await prisma.classEnrollment.findFirst({
      where: { learnerId, active: true },
      include: { class: { include: { teacher: { select: { id: true, firstName: true, lastName: true } }, teacherAssignments: { include: { teacher: { select: { id: true, firstName: true, lastName: true } } } } } } },
      orderBy: { enrolledAt: 'desc' }
    });
    res.json({ success: true, data: enrollment });
  }

  async getTeacherWorkload(req: AuthRequest, res: Response) {
    const { teacherId } = req.params;
    const callerId = req.user?.userId;
    const callerRoles = new Set([req.user?.role, ...((req.user?.roles || []) as string[])]);
    const privileged = ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM'].some((role) => callerRoles.has(role));
    if (!privileged && callerId !== teacherId) throw new ApiError(403, 'You can only view your own class workload');
    let { academicYear, term } = req.query;

    if (!academicYear || !term) {
      const context = await this.getActiveContext();
      academicYear = academicYear || context.academicYear.toString();
      term = term || context.term;
    }

    const classes = await prisma.class.findMany({
      where: {
        OR: [
          { teacherId },
          { teacherAssignments: { some: { teacherId } } },
        ],
        academicYear: parseInt(academicYear as string),
        term: term as Term,
        active: true,
        archived: false,
      },
      include: {
        _count: { select: { enrollments: { where: { active: true } } } }
      }
    });

    const workloadClasses = classes.map(({ _count, ...classData }) => {
      const studentCount = _count.enrollments;
      const capacity = classData.capacity || 0;
      return {
        ...classData,
        studentCount,
        utilization: capacity > 0 ? Math.round((studentCount / capacity) * 100) : 0,
      };
    });

    res.json({
      success: true,
      data: {
        classes: workloadClasses,
        classCount: workloadClasses.length,
        totalStudents: workloadClasses.reduce((sum, classData) => sum + classData.studentCount, 0),
      }
    });
  }

  async assignTeacher(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const { classId, teacherId, attendanceLockExempt } = req.body;
    const requestedTeacherIds = req.body.teacherIds;

    const finalClassId = id || classId;

    if (!finalClassId) throw new ApiError(400, 'Class ID is required');
    if (!teacherId && !Array.isArray(requestedTeacherIds)) throw new ApiError(400, 'Teacher ID is required');
    const current = await prisma.class.findUnique({ where: { id: finalClassId }, select: { teacherId: true } });
    if (!current) throw new ApiError(404, 'Class not found');
    const existingAssignments = await prisma.classTeacherAssignment.findMany({ where: { classId: finalClassId }, select: { teacherId: true } });
    const teacherIds = Array.isArray(requestedTeacherIds)
      ? Array.from(new Set(requestedTeacherIds as string[]))
      : Array.from(new Set([...(current.teacherId ? [current.teacherId] : []), ...existingAssignments.map((item) => item.teacherId), teacherId].filter(Boolean) as string[]));
    await this.validateClassTeachers(teacherIds);
    const updatedClass = await prisma.$transaction(async (tx) => {
      await tx.classTeacherAssignment.deleteMany({ where: { classId: finalClassId } });
      if (teacherIds.length) await tx.classTeacherAssignment.createMany({ data: teacherIds.map((assignedTeacherId) => ({ classId: finalClassId, teacherId: assignedTeacherId })) });
      return tx.class.update({
        where: { id: finalClassId },
        data: {
          teacherId: teacherIds[0] ?? null,
          attendanceLockExempt: typeof attendanceLockExempt === 'boolean' ? attendanceLockExempt : false,
        },
        include: { teacher: { select: { id: true, firstName: true, lastName: true } }, teacherAssignments: { include: { teacher: { select: { id: true, firstName: true, lastName: true } } } } }
      });
    });
    res.json({ success: true, data: updatedClass });
  }

  async unassignTeacher(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const { classId } = req.body;

    const finalClassId = id || classId;

    if (!finalClassId) throw new ApiError(400, 'Class ID is required');

    const { teacherId } = req.body;
    const existing = await prisma.class.findUnique({ where: { id: finalClassId }, select: { teacherId: true } });
    if (!existing) throw new ApiError(404, 'Class not found');
    let updatedClass;
    if (!teacherId) {
      await prisma.classTeacherAssignment.deleteMany({ where: { classId: finalClassId } });
      updatedClass = await prisma.class.update({ where: { id: finalClassId }, data: { teacherId: null }, include: { teacher: { select: { id: true, firstName: true, lastName: true } }, teacherAssignments: { include: { teacher: { select: { id: true, firstName: true, lastName: true } } } } } });
    } else {
      await prisma.classTeacherAssignment.deleteMany({ where: { classId: finalClassId, teacherId } });
      const remaining = await prisma.classTeacherAssignment.findMany({ where: { classId: finalClassId }, select: { teacherId: true }, orderBy: { createdAt: 'asc' } });
      const nextPrimary = existing.teacherId === teacherId ? (remaining[0]?.teacherId ?? null) : existing.teacherId;
      updatedClass = await prisma.class.update({ where: { id: finalClassId }, data: { teacherId: nextPrimary }, include: { teacher: { select: { id: true, firstName: true, lastName: true } }, teacherAssignments: { include: { teacher: { select: { id: true, firstName: true, lastName: true } } } } } });
    }
    res.json({ success: true, data: updatedClass });
  }

  private async validateClassTeachers(teacherIds: string[]) {
    if (!teacherIds.length) return;
    const teachers = await prisma.user.findMany({
      where: {
        id: { in: teacherIds },
        archived: false,
        OR: [
          { role: { in: ['TEACHER', 'HEAD_TEACHER', 'DEPUTY_HEAD_TEACHER'] } },
          { roles: { hasSome: ['TEACHER', 'HEAD_TEACHER', 'DEPUTY_HEAD_TEACHER'] } },
        ],
      },
      select: { id: true },
    });
    if (teachers.length !== teacherIds.length) throw new ApiError(400, 'One or more selected class teachers are invalid or inactive');
  }

  async getTeacherSchedules(req: AuthRequest, res: Response) {
    const { teacherId } = req.params;
    const callerId = req.user?.userId;
    const callerRoles = new Set([req.user?.role, ...((req.user?.roles || []) as string[])]);
    const privileged = ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM'].some((role) => callerRoles.has(role));
    if (!privileged && callerId !== teacherId) throw new ApiError(403, 'You can only view your own timetable');
    let { academicYear, term } = req.query;

    if (!academicYear || !term) {
      const context = await this.getActiveContext();
      academicYear = academicYear || context.academicYear.toString();
      term = term || context.term;
    }

    const parsedYear = parseInt(academicYear as string);
    const parsedTerm = term as Term;

    const schedules = await prisma.classSchedule.findMany({
      where: {
        teacherId,
        active: true,
        academicYear: parsedYear,
        class: { term: parsedTerm, active: true, archived: false },
      },
      include: {
        class: {
          select: {
            id: true,
            name: true,
            grade: true,
            stream: true,
            term: true,
            academicYear: true,
          },
        },
        learningArea: {
          select: {
            id: true,
            name: true,
            shortName: true,
          },
        },
      },
      orderBy: [
        { academicYear: 'desc' },
        { day: 'asc' },
        { startTime: 'asc' },
      ],
    });

    // Lessons this teacher is covering for a colleague in the next seven days.
    const from = todayInNairobi();
    const covering = await prisma.reliefCover.findMany({
      where: { reliefTeacherId: teacherId, date: { gte: from, lte: addDays(from, 6) } }
    });
    const coveredLessons = covering.length ? await prisma.classSchedule.findMany({
      where: { id: { in: covering.map(cover => cover.scheduleId) }, active: true, academicYear: parsedYear },
      include: {
        class: { select: { id: true, name: true, grade: true, stream: true, term: true, academicYear: true } },
        learningArea: { select: { id: true, name: true, shortName: true } },
      },
    }) : [];

    res.json({ success: true, data: await applyReliefCovers([...schedules, ...coveredLessons]) });
  }

  /** Students and parents may only read the class of a learner linked to them. */
  private async assertCanReadClass(req: AuthRequest, classId: string) {
    if (hasAnyRole(req.user!, STAFF_ROLES)) return;
    const userId = req.user!.userId;
    const learnerIds = [
      ...(hasAnyRole(req.user!, ['STUDENT']) ? await getStudentLearnerIds(userId) : []),
      ...(hasAnyRole(req.user!, ['PARENT']) ? await parentAccessService.getAccessibleLearnerIds(userId) : []),
    ];
    const enrolled = learnerIds.length ? await prisma.classEnrollment.findFirst({
      where: { classId, learnerId: { in: learnerIds }, active: true },
      select: { classId: true },
    }) : null;
    if (!enrolled) throw new ApiError(403, 'You can only view your own class timetable');
  }

  /** Validate a manual lesson and refuse double bookings. */
  private async assertLessonIsValid(lesson: {
    classId: string; teacherId?: string | null; room?: string | null; day: string;
    startTime: string; endTime: string; academicYear: number; semester?: string | null;
  }, excludeId?: string) {
    const time = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!WEEKDAYS.includes(String(lesson.day).toUpperCase())) throw new ApiError(400, 'A valid day is required');
    if (!time.test(lesson.startTime) || !time.test(lesson.endTime) || toMinutes(lesson.endTime) <= toMinutes(lesson.startTime)) {
      throw new ApiError(400, 'Start and end must be HH:MM, with the end after the start');
    }
    const clash = await findScheduleClash(prisma, { ...lesson, excludeIds: excludeId ? [excludeId] : [] });
    if (clash) {
      const what = clash.classId === lesson.classId ? 'the class' : lesson.teacherId && clash.teacherId === lesson.teacherId ? 'the teacher' : 'the room';
      throw new ApiError(409, `This clashes for ${what}: ${clash.class.name}, ${clash.subject}, ${clash.day} ${clash.startTime}-${clash.endTime}.`);
    }
  }

  async getClassSchedules(req: AuthRequest, res: Response) {
    const { id } = req.params;
    await this.assertCanReadClass(req, id);
    const schedules = await prisma.classSchedule.findMany({
      where: { classId: id },
      include: {
        teacher: { select: { id: true, firstName: true, lastName: true } },
        learningArea: { select: { id: true, name: true, shortName: true } }
      },
      orderBy: [
        { day: 'asc' },
        { startTime: 'asc' }
      ]
    });
    res.json({ success: true, data: await applyReliefCovers(schedules) });
  }

  async createClassSchedule(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const { subject, day, startTime, endTime, room, teacherId, learningAreaId, semester, academicYear, overrideNote } = req.body;

    // Mark as a manual override when an admin/head teacher adds a lesson
    // to an already-published schedule. The overrideNote is required at the
    // route validation layer so it will always be present here.
    const isOverride = Boolean(overrideNote);

    const classData = await prisma.class.findUnique({ where: { id }, select: { academicYear: true, term: true } });
    if (!classData) throw new ApiError(404, 'Class not found');
    const lessonYear = parseInt(academicYear as string) || classData.academicYear;
    const lessonTerm = semester || classData.term;
    await this.assertLessonIsValid({ classId: id, teacherId, room, day, startTime, endTime, academicYear: lessonYear, semester: lessonTerm });

    const schedule = await prisma.classSchedule.create({
      data: {
        classId: id,
        subject,
        day,
        startTime,
        endTime,
        room,
        teacherId,
        learningAreaId,
        semester: lessonTerm,
        academicYear: lessonYear,
        isOverride,
        overrideNote: isOverride ? overrideNote : null,
        overriddenAt: isOverride ? new Date() : null,
        overriddenBy: isOverride ? (req.user?.userId ?? null) : null,
      },
      include: {
        teacher: { select: { id: true, firstName: true, lastName: true } },
        learningArea: { select: { id: true, name: true, shortName: true } }
      }
    });

    res.status(201).json({ success: true, data: schedule });
  }

  async updateClassSchedule(req: AuthRequest, res: Response) {
    const { scheduleId } = req.params;
    const { subject, day, startTime, endTime, room, teacherId, learningAreaId, semester, academicYear, overrideNote } = req.body;

    // Every manual update to a published schedule is an override.
    const existing = await prisma.classSchedule.findFirst({ where: { id: scheduleId, classId: req.params.id } });
    if (!existing) throw new ApiError(404, 'Lesson not found for this class');
    await this.assertLessonIsValid({
      classId: existing.classId,
      teacherId: teacherId === undefined ? existing.teacherId : teacherId,
      room: room === undefined ? existing.room : room,
      day: day ?? existing.day,
      startTime: startTime ?? existing.startTime,
      endTime: endTime ?? existing.endTime,
      academicYear: academicYear ? parseInt(academicYear as string) : existing.academicYear,
      semester: semester === undefined ? existing.semester : semester,
    }, scheduleId);

    const schedule = await prisma.classSchedule.update({
      where: { id: scheduleId },
      data: {
        subject,
        day,
        startTime,
        endTime,
        room,
        teacherId,
        learningAreaId,
        semester,
        academicYear: academicYear ? parseInt(academicYear as string) : undefined,
        isOverride: true,
        overrideNote,
        overriddenAt: new Date(),
        overriddenBy: req.user?.userId ?? null,
      },
      include: {
        teacher: { select: { id: true, firstName: true, lastName: true } },
        learningArea: { select: { id: true, name: true, shortName: true } }
      }
    });

    res.json({ success: true, data: schedule });
  }

  async deleteClassSchedule(req: AuthRequest, res: Response) {
    const { id, scheduleId } = req.params;
    const { count } = await prisma.classSchedule.deleteMany({
      where: { id: scheduleId, classId: id }
    });
    if (!count) throw new ApiError(404, 'Lesson not found for this class');
    res.json({ success: true, message: 'Schedule deleted successfully' });
  }
}

export const classController = new ClassController();
