import { Request, Response } from 'express';
import prisma from '../config/database';
import { ApiError } from '../utils/error.util';
import { EmailService } from '../services/email.service';
import { SmsService } from '../services/sms.service';
import { z } from 'zod';
import { Term } from '@prisma/client';

import logger from '../utils/logger';
// Schema for a single week row
const weekSchema = z.object({
  weekNumber: z.number().int().min(1).max(20),
  weekStartDate: z.string().datetime().optional().nullable(),
  weekEndDate: z.string().datetime().optional().nullable(),
  curriculumSubStrandId: z.string().optional().nullable(),
  curriculumOutcomeIds: z.array(z.string()).optional(),
  strand: z.string().optional().nullable(),
  subStrand: z.string().optional().nullable(),
  outcomes: z.string().optional().nullable(),
  inquiryQuestions: z.string().optional().nullable(),
  activities: z.string().optional().nullable(),
  coreCompetencies: z.string().optional().nullable(),
  values: z.string().optional().nullable(),
  pertinentIssues: z.string().optional().nullable(),
  resources: z.string().optional().nullable(),
  assessment: z.string().optional().nullable(),
  remarks: z.string().optional().nullable(),
  taughtAt: z.string().datetime().optional().nullable(),
});

// Main SoW schema
const schemeOfWorkSchema = z.object({
  grade: z.string(),
  learningArea: z.string(),
  term: z.nativeEnum(Term),
  academicYear: z.number().int(),
  classId: z.string().optional().nullable(),
  title: z.string().optional().nullable(),
  status: z.enum(['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED']).optional().default('DRAFT'),
  weeks: z.array(weekSchema).default([]),
});

/** The class is part of a scheme's identity; empty string means whole grade. */
const classKeyOf = (classId?: string | null) => classId || '';

/**
 * Record a status transition.
 *
 * `SchemeOfWork.status` is current state. Without a row per transition there is
 * no answer to "who approved this, when, and with what comment" — which is the
 * whole difference between a review workflow and a dropdown. Every write path
 * that changes status must call this, or the trail has holes.
 */
const recordApproval = async (
  tx: Pick<typeof prisma, 'schemeOfWorkApproval'>,
  input: {
    schemeId: string;
    fromStatus?: string | null;
    toStatus: string;
    actorId?: string | null;
    actorRole?: string | null;
    comment?: string | null;
  }
) => {
  await tx.schemeOfWorkApproval.create({
    data: {
      schemeId: input.schemeId,
      fromStatus: input.fromStatus ?? null,
      toStatus: input.toStatus,
      actorId: input.actorId ?? null,
      actorRole: input.actorRole ?? null,
      comment: input.comment ?? null,
    },
  });
};

/** Shared week payload so create and update cannot drift. */
const weekData = (w: z.infer<typeof weekSchema>) => ({
  weekNumber: w.weekNumber,
  weekStartDate: w.weekStartDate ? new Date(w.weekStartDate) : null,
  weekEndDate: w.weekEndDate ? new Date(w.weekEndDate) : null,
  curriculumSubStrandId: w.curriculumSubStrandId || null,
  curriculumOutcomeIds: w.curriculumOutcomeIds || [],
  strand: w.strand,
  subStrand: w.subStrand,
  outcomes: w.outcomes,
  inquiryQuestions: w.inquiryQuestions,
  activities: w.activities,
  coreCompetencies: w.coreCompetencies,
  values: w.values,
  pertinentIssues: w.pertinentIssues,
  resources: w.resources,
  assessment: w.assessment,
  remarks: w.remarks,
  taughtAt: w.taughtAt ? new Date(w.taughtAt) : null,
});

export class SchemeOfWorkController {
  
  // Create a new Scheme of Work
  async create(req: Request, res: Response) {
    const data = schemeOfWorkSchema.parse(req.body);
    const userId = req.user!.userId;
    const classKey = classKeyOf(data.classId);

    // One SoW per teacher per subject per class per term per year.
    const existing = await prisma.schemeOfWork.findUnique({
      where: {
        teacherId_grade_learningArea_term_academicYear_classKey: {
          teacherId: userId,
          grade: data.grade as any,
          learningArea: data.learningArea,
          term: data.term as any,
          academicYear: data.academicYear,
          classKey,
        }
      }
    });

    if (existing) {
      throw new ApiError(400, 'A Scheme of Work already exists for this grade, learning area, class, and term.');
    }

    const newScheme = await prisma.$transaction(async (tx) => {
      const created = await tx.schemeOfWork.create({
        data: {
          teacherId: userId,
          grade: data.grade as any,
          learningArea: data.learningArea,
          term: data.term as any,
          academicYear: data.academicYear,
          classId: data.classId || null,
          classKey,
          title: data.title,
          status: data.status,
          weeks: {
            create: data.weeks.map(weekData)
          }
        },
        include: {
          weeks: {
            orderBy: { weekNumber: 'asc' }
          }
        }
      });

      // A scheme created straight into SUBMITTED is still a transition worth
      // recording — otherwise the trail starts mid-story at the first review.
      if (created.status !== 'DRAFT') {
        await recordApproval(tx, {
          schemeId: created.id,
          fromStatus: 'DRAFT',
          toStatus: created.status,
          actorId: userId,
          actorRole: req.user!.role,
        });
      }

      return created;
    });

    res.status(201).json({
      success: true,
      message: 'Scheme of Work created successfully',
      data: newScheme
    });
  }

  // Get list of Schemes of Work
  async getAll(req: Request, res: Response) {
    const userRole = req.user!.role;
    const userId = req.user!.userId;
    
    // Extract filters from query
    const { grade, learningArea, term, academicYear, status, teacherId } = req.query;

    const where: any = { archived: false };

    // Teachers only see their own
    if (userRole === 'TEACHER' || userRole === 'PARENT') {
      where.teacherId = userId;
    } else if (teacherId) {
      // Admins can filter by teacher
      where.teacherId = String(teacherId);
    }

    if (grade) where.grade = String(grade);
    if (learningArea) where.learningArea = String(learningArea);
    if (term) where.term = String(term);
    if (academicYear) where.academicYear = parseInt(String(academicYear));
    if (status) where.status = String(status);

    try {
      const schemes = await prisma.schemeOfWork.findMany({
        where,
        include: {
          teacher: {
            select: { id: true, firstName: true, lastName: true }
          },
          _count: {
            select: { weeks: true }
          }
        },
        orderBy: [
          { academicYear: 'desc' },
          { term: 'desc' },
          { createdAt: 'desc' }
        ]
      });

      res.json({ success: true, data: schemes });
    } catch (err: any) {
      logger.error('❌ Schemes Fetch Error:', err.message);
      res.status(500).json({ 
        success: false, 
        message: 'Could not fetch schemes of work. Ensure the database is migrated and the server is restarted.',
        error: err.message
      });
    }
  }

  // Get a specific Scheme of Work by ID
  async getById(req: Request, res: Response) {
    const { id } = req.params;
    const userRole = req.user!.role;
    const userId = req.user!.userId;

    const scheme = await prisma.schemeOfWork.findUnique({
      where: { id },
      include: {
        weeks: {
          orderBy: { weekNumber: 'asc' },
          include: {
            curriculumSubStrand: {
              select: {
                id: true, number: true, name: true, lessons: true,
                strand: {
                  select: {
                    id: true, number: true, name: true,
                    learningArea: { select: { id: true, name: true, slug: true, grade: true } },
                  },
                },
              },
            },
          },
        },
        teacher: {
          select: { id: true, firstName: true, lastName: true }
        },
        // Full decision history, newest first. The scheme's own reviewedBy /
        // reviewedAt columns only remember the most recent decision.
        approvals: {
          orderBy: { createdAt: 'desc' },
        }
      }
    });

    if (!scheme) throw new ApiError(404, 'Scheme of Work not found');

    // Access control
    if (userRole === 'TEACHER' && scheme.teacherId !== userId) {
      throw new ApiError(403, 'You do not have permission to view this Scheme of Work');
    }

    res.json({ success: true, data: scheme });
  }

  // Update a Scheme of Work and its weeks
  async update(req: Request, res: Response) {
    const { id } = req.params;
    const data = schemeOfWorkSchema.partial().parse(req.body); // Allow partial updates
    const userId = req.user!.userId;
    const userRole = req.user!.role;

    const existing = await prisma.schemeOfWork.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, 'Scheme of Work not found');

    // Only creator can edit
    if (userRole === 'TEACHER' && existing.teacherId !== userId) {
      throw new ApiError(403, 'You can only edit your own Scheme of Work');
    }

    // Admins shouldn't directly edit submission content, only status
    // If not DRAFT or REJECTED, cannot edit content
    if (['SUBMITTED', 'APPROVED'].includes(existing.status) && req.body.weeks) {
      throw new ApiError(403, `Cannot edit a Scheme of Work that is ${existing.status}. Please change status to DRAFT or REJECTED first.`);
    }

    const nextIdentity = {
      teacherId: existing.teacherId,
      grade: data.grade ?? existing.grade,
      learningArea: data.learningArea ?? existing.learningArea,
      term: data.term ?? existing.term,
      academicYear: data.academicYear ?? existing.academicYear,
      classKey: data.classId !== undefined ? classKeyOf(data.classId) : existing.classKey,
    };
    const duplicate = await prisma.schemeOfWork.findFirst({
      where: { ...nextIdentity, id: { not: id } },
      select: { id: true },
    });
    if (duplicate) {
      throw new ApiError(409, 'A Scheme of Work already exists for this grade, learning area, class, term, and year.');
    }

    // Begin a transaction since we need to update the parent and reconcile the weeks
    const updated = await prisma.$transaction(async (tx) => {
      // 1. Update the parent fields
      const updateData: any = {};
      if (data.grade !== undefined) updateData.grade = data.grade;
      if (data.learningArea !== undefined) updateData.learningArea = data.learningArea;
      if (data.term !== undefined) updateData.term = data.term;
      if (data.academicYear !== undefined) updateData.academicYear = data.academicYear;
      if (data.classId !== undefined) {
        updateData.classId = data.classId || null;
        updateData.classKey = classKeyOf(data.classId);
      }
      if (data.title !== undefined) updateData.title = data.title;
      if (data.status !== undefined) updateData.status = data.status as any;

      await tx.schemeOfWork.update({
        where: { id },
        data: updateData
      });

      // 1b. update() can change status too, so it must write the same trail.
      //     Skipped when the status is unchanged — an edit is not a decision.
      if (data.status !== undefined && data.status !== existing.status) {
        await recordApproval(tx, {
          schemeId: id,
          fromStatus: existing.status,
          toStatus: data.status,
          actorId: userId,
          actorRole: userRole,
        });
      }

      // 2. Reconcile weeks by weekNumber instead of dropping and recreating
      //    them. Stable ids keep any future reference (coverage, assessment
      //    links) intact across saves.
      if (data.weeks) {
        const keep = new Set(data.weeks.map(w => w.weekNumber));
        await tx.schemeOfWorkWeek.deleteMany({
          where: { schemeId: id, weekNumber: { notIn: [...keep] } },
        });

        for (const w of data.weeks) {
          const payload = weekData(w);
          await tx.schemeOfWorkWeek.upsert({
            where: { schemeId_weekNumber: { schemeId: id, weekNumber: w.weekNumber } },
            create: { schemeId: id, ...payload },
            update: payload,
          });
        }
      }

      // 3. Fetch and return the updated entity
      return await tx.schemeOfWork.findUnique({
        where: { id },
        include: {
          weeks: { orderBy: { weekNumber: 'asc' } },
          teacher: { select: { id: true, firstName: true, lastName: true } }
        }
      });
    });

    res.json({
      success: true,
      message: 'Scheme of Work updated successfully',
      data: updated
    });
  }

  // Change status (e.g., submit)
  async updateStatus(req: Request, res: Response) {
    const { id } = req.params;
    const { status } = z.object({
      status: z.enum(['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'])
    }).parse(req.body);

    const userId = req.user!.userId;
    const userRole = req.user!.role;

    const existing = await prisma.schemeOfWork.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, 'Scheme of Work not found');

    if (userRole === 'TEACHER') {
      // Teachers can only move strictly to SUBMITTED or DRAFT
      if (existing.teacherId !== userId) {
        throw new ApiError(403, 'You can only update your own Scheme of Work status');
      }
      if (!['DRAFT', 'SUBMITTED'].includes(status)) {
        throw new ApiError(403, 'Teachers can only draft or submit Schemes of Work');
      }
      if (existing.status === 'APPROVED') {
        throw new ApiError(403, 'Cannot change status of an approved Scheme of Work');
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.schemeOfWork.update({
        where: { id },
        data: { status: status as any }
      });

      await recordApproval(tx, {
        schemeId: id,
        fromStatus: existing.status,
        toStatus: status,
        actorId: userId,
        actorRole: userRole,
      });

      return next;
    });

    res.json({
      success: true,
      message: `Scheme of Work marked as ${status}`,
      data: updated
    });
  }

  // Review (Approve/Reject with comments) - Admin/Head Teacher only
  async review(req: Request, res: Response) {
    const { id } = req.params;
    const { status, remarks } = z.object({
      status: z.enum(['APPROVED', 'REJECTED']),
      remarks: z.string().optional()
    }).parse(req.body);

    const userId = req.user!.userId;

    const existing = await prisma.schemeOfWork.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, 'Scheme of Work not found');

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.schemeOfWork.update({
        where: { id },
        data: {
          status: status as any,
          reviewedBy: userId,
          reviewedAt: new Date(),
          reviewComment: remarks || null
        },
        include: {
          teacher: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } }
        }
      });

      await recordApproval(tx, {
        schemeId: id,
        fromStatus: existing.status,
        toStatus: status,
        actorId: userId,
        actorRole: req.user!.role,
        comment: remarks || null,
      });

      return next;
    });

    res.json({
      success: true,
      message: `Scheme of Work has been ${status.toLowerCase()}`,
      data: updated
    });

    // Notify submitting teacher of review decision
    (async () => {
      try {
        const teacher = updated.teacher;
        if (!teacher) return;

        const schemeName = `${updated.learningArea} (${updated.grade})`;
        const subject = `Scheme of Work ${status.toLowerCase()}`;
        const messageText = `Your Scheme of Work for ${schemeName} in ${updated.term} ${updated.academicYear} has been ${status.toLowerCase()}.${remarks ? ` Remarks: ${remarks}` : ''}`;
        const html = `
          <p>Dear ${teacher.firstName},</p>
          <p>Your Scheme of Work for <strong>${schemeName}</strong> in <strong>${updated.term} ${updated.academicYear}</strong> has been <strong>${status.toLowerCase()}</strong>.</p>
          ${remarks ? `<p><strong>Reviewer remarks:</strong> ${remarks}</p>` : ''}
          <p>Thank you.</p>
        `;

        if (teacher.email) {
          await EmailService.sendNotificationEmail({
            to: teacher.email,
            subject,
            text: messageText,
            html
          });
        }

        if (!teacher.email && teacher.phone) {
          await SmsService.sendSms(teacher.phone, messageText);
        }
      } catch (notifyError) {
        logger.error('Failed to notify teacher of scheme review:', notifyError);
      }
    })();
  }

  // Delete
  async delete(req: Request, res: Response) {
    const { id } = req.params;
    const userId = req.user!.userId;
    const userRole = req.user!.role;

    const existing = await prisma.schemeOfWork.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, 'Scheme of Work not found');

    if (userRole === 'TEACHER' && existing.teacherId !== userId) {
      throw new ApiError(403, 'You can only delete your own Scheme of Work');
    }

    if (['SUBMITTED', 'APPROVED'].includes(existing.status) && userRole === 'TEACHER') {
      throw new ApiError(403, `Cannot delete a Scheme of Work that is ${existing.status}`);
    }

    await prisma.schemeOfWork.delete({ where: { id } });

    res.json({
      success: true,
      message: 'Scheme of Work deleted successfully'
    });
  }

  /**
   * Build week rows from the KICD catalogue instead of typing them by hand.
   *
   * GET /api/schemes/catalogue?learningAreaId=&term=&academicYear=
   * GET /api/schemes/catalogue?learningArea=<name>&grade=&term=&academicYear=
   *
   * Two ways in because the scheme form stores the *school* learning-area name
   * (the `learning_areas` table), while the catalogue is keyed by the KICD
   * `curriculum_learning_areas` id. Rather than make the client guess, resolve
   * the name here where the grade is available to disambiguate.
   */
  async catalogueWeeks(req: Request, res: Response) {
    const { learningAreaId, learningArea, grade, term, academicYear } = req.query;

    if (!learningAreaId && !(learningArea && grade)) {
      throw new ApiError(400, 'Provide learningAreaId, or learningArea and grade.');
    }

    const year = academicYear ? parseInt(String(academicYear), 10) : new Date().getFullYear();
    const termEnum = String(term || 'TERM_1') as Term;

    // Resolve a school learning-area name to its catalogue row. Names are
    // matched case-insensitively and by slug, because KICD writes
    // "English Language" where a school may have typed "English".
    let resolvedId = learningAreaId ? String(learningAreaId) : '';
    if (!resolvedId) {
      const wanted = String(learningArea).trim();
      const slug = wanted.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const candidate = await prisma.curriculumLearningArea.findFirst({
        where: {
          grade: String(grade) as any,
          OR: [
            { slug },
            { name: { equals: wanted, mode: 'insensitive' } },
            // Looser fallback: a school "English" should find "English Language".
            { name: { startsWith: wanted, mode: 'insensitive' } },
          ],
        },
        orderBy: [{ sortOrder: 'asc' }],
        select: { id: true },
      });
      if (!candidate) {
        return res.json({
          success: true,
          data: { weeks: [], termDates: null, catalogueMatch: false },
        });
      }
      resolvedId = candidate.id;
    }

    // curriculum_learning_areas is already keyed by (grade, slug), so the
    // learning area id alone determines the grade.
    const [subStrands, termConfig] = await Promise.all([
      prisma.curriculumSubStrand.findMany({
        where: { strand: { learningAreaId: resolvedId } },
        orderBy: [
          { strand: { sortOrder: 'asc' } },
          { sortOrder: 'asc' },
        ],
        include: {
          strand: { select: { number: true, name: true } },
          outcomes: {
            orderBy: { sortOrder: 'asc' },
            select: { id: true, letter: true, text: true },
          },
        },
      }),
      prisma.termConfig.findFirst({
        where: { academicYear: year, term: termEnum, archived: false },
        select: { startDate: true, endDate: true },
      }),
    ]);

    // Spread sub-strands evenly across the term's teaching weeks so the
    // returned rows are immediately editable rather than blank.
    const weeks: Array<Record<string, unknown>> = [];
    const MS_WEEK = 7 * 24 * 60 * 60 * 1000;
    let cursor: number | null = termConfig?.startDate ? new Date(termConfig.startDate).getTime() : null;
    const termEnd = termConfig?.endDate ? new Date(termConfig.endDate).getTime() : null;

    subStrands.forEach((sub, index) => {
      let start: Date | null = null;
      let end: Date | null = null;
      if (cursor !== null) {
        start = new Date(cursor);
        end = new Date(cursor + MS_WEEK - 1);
        cursor = cursor + MS_WEEK;
        // Stop dating rows once the term has run out.
        if (termEnd !== null && cursor > termEnd) cursor = null;
      }

      weeks.push({
        weekNumber: index + 1,
        weekStartDate: start ? start.toISOString() : null,
        weekEndDate: end ? end.toISOString() : null,
        curriculumSubStrandId: sub.id,
        curriculumOutcomeIds: sub.outcomes.map(o => o.id),
        strand: `${sub.strand.number} ${sub.strand.name}`.trim(),
        subStrand: `${sub.number} ${sub.name}`.trim(),
        outcomes: sub.outcomes.map(o => `${o.letter}) ${o.text}`).join('\n'),
        lessons: sub.lessons ?? null,
      });
    });

    res.json({
      success: true,
      data: {
        weeks,
        termDates: termConfig
          ? { startDate: termConfig.startDate, endDate: termConfig.endDate }
          : null,
        // Lets the form say "no catalogue entry for this subject/grade"
        // instead of silently importing zero rows.
        catalogueMatch: true,
      },
    });
  }

  /**
   * Planned-vs-taught rollup for one scheme, or for a whole term.
   *
   * GET /api/schemes/progress?academicYear=&term=&teacherId=
   */
  async progress(req: Request, res: Response) {
    const userRole = req.user!.role;
    const userId = req.user!.userId;
    const { academicYear, term, teacherId } = req.query;

    const where: any = { archived: false };
    if (userRole === 'TEACHER') where.teacherId = userId;
    else if (teacherId) where.teacherId = String(teacherId);
    if (academicYear) where.academicYear = parseInt(String(academicYear), 10);
    if (term) where.term = String(term) as Term;

    const schemes = await prisma.schemeOfWork.findMany({
      where,
      select: {
        id: true,
        title: true,
        grade: true,
        learningArea: true,
        term: true,
        academicYear: true,
        classId: true,
        status: true,
        teacher: { select: { firstName: true, lastName: true } },
        weeks: {
          select: {
            weekNumber: true,
            weekStartDate: true,
            weekEndDate: true,
            curriculumSubStrandId: true,
            taughtAt: true,
          },
          orderBy: { weekNumber: 'asc' },
        },
      },
    });

    const today = Date.now();
    const rows = schemes.map((s) => {
      const total = s.weeks.length;
      const linked = s.weeks.filter(w => w.curriculumSubStrandId).length;
      const taught = s.weeks.filter(w => w.taughtAt).length;
      const overdue = s.weeks.filter(w => (
        !w.taughtAt && w.weekEndDate && new Date(w.weekEndDate).getTime() < today
      )).length;
      const currentWeek = s.weeks.find(w => (
        w.weekStartDate && w.weekEndDate
        && new Date(w.weekStartDate).getTime() <= today
        && new Date(w.weekEndDate).getTime() >= today
      ));

      return {
        id: s.id,
        title: s.title,
        grade: s.grade,
        learningArea: s.learningArea,
        term: s.term,
        academicYear: s.academicYear,
        classId: s.classId,
        status: s.status,
        teacher: s.teacher ? `${s.teacher.firstName} ${s.teacher.lastName}`.trim() : null,
        totalWeeks: total,
        linkedWeeks: linked,
        taughtWeeks: taught,
        overdueWeeks: overdue,
        currentWeek: currentWeek?.weekNumber ?? null,
        coveragePercent: total > 0 ? Math.round((linked / total) * 100) : 0,
        taughtPercent: total > 0 ? Math.round((taught / total) * 100) : 0,
      };
    });

    const summary = {
      schemes: rows.length,
      approved: rows.filter(r => r.status === 'APPROVED').length,
      submitted: rows.filter(r => r.status === 'SUBMITTED').length,
      draft: rows.filter(r => r.status === 'DRAFT').length,
      rejected: rows.filter(r => r.status === 'REJECTED').length,
      fullyLinked: rows.filter(r => r.totalWeeks > 0 && r.linkedWeeks === r.totalWeeks).length,
      overdueWeeks: rows.reduce((sum, r) => sum + r.overdueWeeks, 0),
    };

    res.json({ success: true, data: { summary, schemes: rows } });
  }
}
