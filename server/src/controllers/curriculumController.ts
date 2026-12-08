/**
 * KICD Curriculum Catalogue Controller
 *
 * Serves the national Grade → Learning Area → Strand → Sub-strand → Outcome
 * hierarchy that powers the formative-assessment cascade.
 *
 * The catalogue is shared reference data (not school-scoped), but responses are
 * still gated behind authentication: it is read by teachers only, and the
 * school context is used to decide which grades are worth offering up front.
 */
import { Request, Response } from 'express';
import { PrismaClient, Grade } from '@prisma/client';
import type { AuthRequest } from '../middleware/permissions.middleware';

const prisma = new PrismaClient();

/** Grade levels this deployment actually teaches, cheapest useful default. */
export async function getCurriculumGrades(req: AuthRequest, res: Response) {
  try {
    const rows = await prisma.curriculumLearningArea.groupBy({
      by: ['grade'],
      where: { active: true },
      _count: { _all: true },
    });

    // Keep the enum's declaration order (PLAYGROUP → GRADE_9) rather than
    // whatever order the database returns.
    const order = Object.keys(Grade) as Grade[];
    const grades = rows
      .map((r) => r.grade)
      .sort((a, b) => order.indexOf(a) - order.indexOf(b))
      .map((grade) => ({ grade, learningAreas: rows.find((r) => r.grade === grade)!._count._all }));

    res.json({ success: true, data: grades });
  } catch (error) {
    console.error('getCurriculumGrades error:', error);
    res.status(500).json({ success: false, message: 'Failed to load curriculum grades' });
  }
}

/** Learning areas available for one grade. */
export async function getCurriculumLearningAreas(req: AuthRequest, res: Response) {
  try {
    const grade = String(req.query.grade || '').toUpperCase() as Grade;
    if (!grade || !(grade in Grade)) {
      return res.status(400).json({ success: false, message: 'A valid grade is required' });
    }

    const areas = await prisma.curriculumLearningArea.findMany({
      where: { grade, active: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        name: true,
        slug: true,
        sourceLabel: true,
        _count: { select: { strands: true } },
      },
    });

    res.json({
      success: true,
      data: areas.map((a) => ({
        id: a.id,
        name: a.name,
        slug: a.slug,
        sourceLabel: a.sourceLabel,
        strandCount: a._count.strands,
      })),
    });
  } catch (error) {
    console.error('getCurriculumLearningAreas error:', error);
    res.status(500).json({ success: false, message: 'Failed to load learning areas' });
  }
}

/**
 * Strands for a learning area, with their sub-strands and outcome counts.
 *
 * Returned as a flat, sorted list; the language designs carry `themeName` so
 * the client can group the repeated Listening/Reading/Grammar/Writing strands
 * under their theme instead of showing twelve identical strand headings.
 */
export async function getCurriculumStrands(req: AuthRequest, res: Response) {
  try {
    const learningAreaId = String(req.params.learningAreaId || '');
    if (!learningAreaId) {
      return res.status(400).json({ success: false, message: 'learningAreaId is required' });
    }

    const strands = await prisma.curriculumStrand.findMany({
      where: { learningAreaId },
      orderBy: [{ sortOrder: 'asc' }, { number: 'asc' }],
      include: {
        subStrands: {
          orderBy: [{ sortOrder: 'asc' }, { number: 'asc' }],
          select: {
            id: true,
            number: true,
            name: true,
            lessons: true,
            _count: { select: { outcomes: true } },
          },
        },
      },
    });

    res.json({
      success: true,
      data: strands.map((s) => ({
        id: s.id,
        number: s.number,
        name: s.name,
        themeNumber: s.themeNumber,
        themeName: s.themeName,
        sourcePage: s.sourcePage,
        subStrands: s.subStrands.map((ss) => ({
          id: ss.id,
          number: ss.number,
          name: ss.name,
          lessons: ss.lessons,
          outcomeCount: ss._count.outcomes,
        })),
      })),
    });
  } catch (error) {
    console.error('getCurriculumStrands error:', error);
    res.status(500).json({ success: false, message: 'Failed to load strands' });
  }
}

/** Specific learning outcomes for one sub-strand. */
export async function getCurriculumOutcomes(req: AuthRequest, res: Response) {
  try {
    const subStrandId = String(req.params.subStrandId || '');
    if (!subStrandId) {
      return res.status(400).json({ success: false, message: 'subStrandId is required' });
    }

    const outcomes = await prisma.curriculumOutcome.findMany({
      where: { subStrandId },
      orderBy: [{ sortOrder: 'asc' }],
      select: { id: true, letter: true, text: true },
    });

    res.json({ success: true, data: outcomes });
  } catch (error) {
    console.error('getCurriculumOutcomes error:', error);
    res.status(500).json({ success: false, message: 'Failed to load learning outcomes' });
  }
}

/**
 * Full cascade for one grade in a single round-trip.
 *
 * The formative-assessment setup screen needs every level at once so the
 * selectors can filter instantly without a request per dropdown change. The
 * payload for a single grade is small (~40 KB).
 */
export async function getCurriculumTree(req: AuthRequest, res: Response) {
  try {
    const grade = String(req.query.grade || '').toUpperCase() as Grade;
    if (!grade || !(grade in Grade)) {
      return res.status(400).json({ success: false, message: 'A valid grade is required' });
    }

    const areas = await prisma.curriculumLearningArea.findMany({
      where: { grade, active: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        strands: {
          orderBy: [{ sortOrder: 'asc' }],
          include: {
            subStrands: {
              orderBy: [{ sortOrder: 'asc' }],
              include: {
                outcomes: {
                  orderBy: [{ sortOrder: 'asc' }],
                  select: { id: true, letter: true, text: true },
                },
              },
            },
          },
        },
      },
    });

    res.json({
      success: true,
      data: areas.map((a) => ({
        id: a.id,
        name: a.name,
        slug: a.slug,
        sourceLabel: a.sourceLabel,
        strands: a.strands.map((s) => ({
          id: s.id,
          number: s.number,
          name: s.name,
          themeNumber: s.themeNumber,
          themeName: s.themeName,
          subStrands: s.subStrands.map((ss) => ({
            id: ss.id,
            number: ss.number,
            name: ss.name,
            lessons: ss.lessons,
            outcomes: ss.outcomes,
          })),
        })),
      })),
    });
  } catch (error) {
    console.error('getCurriculumTree error:', error);
    res.status(500).json({ success: false, message: 'Failed to load curriculum' });
  }
}
