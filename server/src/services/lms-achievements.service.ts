import prisma from '../config/database';
import { ApiError } from '../utils/error.util';
import logger from '../utils/logger';
import { LMSSettingsService } from './lms-settings.service';

type AchievementType =
  | 'FIRST_LESSON'
  | 'STREAK_7'
  | 'STREAK_30'
  | 'PERFECT_SCORE'
  | 'FAST_LEARNER'
  | 'TOP_CONTRIBUTOR'
  | 'EARLY_BIRD'
  | 'ASSIGNMENT_ACE'
  | 'RESOURCE_SHARER'
  | 'LESSON_COMPLETED'
  | 'QUIZ_PASSED'
  | 'DAILY_LOGIN'
  | 'FIRST_UPLOAD'
  | 'FIRST_PURCHASE'
  | 'PROFILE_COMPLETE'
  | 'FIRST_ENROLMENT';

// ─── Level thresholds ────────────────────────────────────────────────────────
// XP needed to reach each level (index = level number, value = cumulative XP).
// Level 1 starts at 0. Early levels progress quickly; later ones require
// sustained effort.
//
//  Level  Cumulative XP   XP gap from previous
//    1         0            –
//    2        100          100
//    3        250          150
//    4        500          250
//    5        850          350
//    6       1300          450
//    7       1850          550
//    8       2500          650
//    9       3250          750
//   10       4100          850
//   11+      4100 + 950*(n-10) for each additional level
//
// The gap grows by 100 XP per level after level 2 so early lessons feel
// rewarding and later levels require consistent daily use.
const LEVEL_THRESHOLDS = [
  0,     // level 1
  100,   // level 2
  250,   // level 3
  500,   // level 4
  850,   // level 5
  1300,  // level 6
  1850,  // level 7
  2500,  // level 8
  3250,  // level 9
  4100,  // level 10
];

/** Compute the level for a given total XP. */
function computeLevel(xpTotal: number): { level: number; xpThisLevel: number; xpToNextLevel: number } {
  let level = 1;
  for (let i = LEVEL_THRESHOLDS.length - 1; i >= 0; i--) {
    if (xpTotal >= LEVEL_THRESHOLDS[i]) {
      level = i + 1;
      break;
    }
  }
  // For levels beyond the table, extend with a 950-XP gap per level.
  if (xpTotal >= LEVEL_THRESHOLDS[LEVEL_THRESHOLDS.length - 1]) {
    const baseXp = LEVEL_THRESHOLDS[LEVEL_THRESHOLDS.length - 1];
    const baseLevel = LEVEL_THRESHOLDS.length;
    const overflow = xpTotal - baseXp;
    const gapPerLevel = 950;
    const extraLevels = Math.floor(overflow / gapPerLevel);
    level = baseLevel + extraLevels;
    const xpThisLevel = overflow % gapPerLevel;
    return { level, xpThisLevel, xpToNextLevel: gapPerLevel - xpThisLevel };
  }

  const floor = LEVEL_THRESHOLDS[level - 1];
  const ceil = LEVEL_THRESHOLDS[level] ?? LEVEL_THRESHOLDS[LEVEL_THRESHOLDS.length - 1] + 950;
  const xpThisLevel = xpTotal - floor;
  const xpToNextLevel = ceil - xpTotal;
  return { level, xpThisLevel, xpToNextLevel };
}

function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function daysBetween(a: Date, b: Date): number {
  const ms = startOfDay(a).getTime() - startOfDay(b).getTime();
  return Math.round(ms / (1000 * 60 * 60 * 24));
}

/** Award achievement regardless of whether the type already exists (repeatable events). */
async function createAchievement(args: {
  learnerId: string;
  schoolId: string;
  type: AchievementType;
  title: string;
  description?: string;
  xpEarned: number;
  metadata?: any;
}) {
  return prisma.learnerAchievement.create({
    data: {
      learnerId: args.learnerId,
      schoolId: args.schoolId,
      type: args.type as any,
      title: args.title,
      description: args.description,
      xpEarned: args.xpEarned,
      metadata: args.metadata,
      earnedAt: new Date(),
    },
  });
}

/** Award achievement only once per learner per type (once-only milestones). */
async function ensureAchievement(args: {
  learnerId: string;
  schoolId: string;
  type: AchievementType;
  title: string;
  description?: string;
  xpEarned: number;
  metadata?: any;
}) {
  const existing = await prisma.learnerAchievement.findFirst({
    where: {
      learnerId: args.learnerId,
      schoolId: args.schoolId,
      type: args.type as any,
      archived: false,
    },
    select: { id: true },
  });
  if (existing) return null;

  return prisma.learnerAchievement.create({
    data: {
      learnerId: args.learnerId,
      schoolId: args.schoolId,
      type: args.type as any,
      title: args.title,
      description: args.description,
      xpEarned: args.xpEarned,
      metadata: args.metadata,
      earnedAt: new Date(),
    },
  });
}

export class LMSAchievementsService {
  /**
   * Resolve the Learner.id for an authenticated STUDENT user.
   * Matches the linked student account first, then the admission number forms
   * that the LMS controller also accepts.
   */
  static async resolveLearnerIdFromUser(userId: string): Promise<string | null> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { username: true, email: true, role: true },
    });
    if (!user || user.role !== 'STUDENT') return null;

    const emailName = user.email?.split('@')[0];
    const candidates = [
      user.username,
      user.username?.replace(/-/g, '/'),
      emailName,
      emailName?.replace(/-/g, '/'),
    ].filter(Boolean) as string[];

    const linked = await prisma.learner.findFirst({
      where: { studentUserId: userId },
      select: { id: true },
    });
    const learner = linked ?? await prisma.learner.findFirst({
      where: { admissionNumber: { in: candidates } },
      select: { id: true },
    });
    return learner?.id ?? null;
  }

  /**
   * Called each time a lesson reaches 100% completion.
   * Awards LESSON_COMPLETED XP every time (repeatable).
   * Also awards the FIRST_LESSON badge on the first completion.
   */
  static async onLessonCompleted(args: { learnerId: string; schoolId: string; lessonId: string }) {
    try {
      // Repeatable XP — every lesson completion earns points.
      await createAchievement({
        learnerId: args.learnerId,
        schoolId: args.schoolId,
        type: 'LESSON_COMPLETED',
        title: 'Lesson Completed',
        description: 'You completed a lesson.',
        xpEarned: 20,
        metadata: { lessonId: args.lessonId },
      });

      // Once-only badge for the very first lesson ever completed.
      const completedCount = await prisma.learningProgress.count({
        where: {
          learnerId: args.learnerId,
          schoolId: args.schoolId,
          completedAt: { not: null },
        },
      });

      if (completedCount === 1) {
        await ensureAchievement({
          learnerId: args.learnerId,
          schoolId: args.schoolId,
          type: 'FIRST_LESSON',
          title: 'First Lesson Completed',
          description: 'You completed your first lesson. Keep going!',
          xpEarned: 25,
          metadata: { lessonId: args.lessonId },
        });
      }
    } catch (err: any) {
      logger.warn(`[LMSAchievements] onLessonCompleted failed: ${err?.message ?? err}`);
    }
  }

  /**
   * Called when an assignment is submitted.
   * Awards ASSIGNMENT_ACE badge on first submission only.
   */
  static async onAssignmentSubmitted(args: { learnerId: string; schoolId: string; assignmentId: string }) {
    try {
      const submissionCount = await prisma.learningSubmission.count({
        where: {
          learnerId: args.learnerId,
          assignment: { schoolId: args.schoolId },
        },
      });

      // ASSIGNMENT_ACE: first submission milestone
      if (submissionCount === 1) {
        await ensureAchievement({
          learnerId: args.learnerId,
          schoolId: args.schoolId,
          type: 'ASSIGNMENT_ACE',
          title: 'Assignment Starter',
          description: 'You submitted your first assignment.',
          xpEarned: 20,
          metadata: { assignmentId: args.assignmentId },
        });
      }
    } catch (err: any) {
      logger.warn(`[LMSAchievements] onAssignmentSubmitted failed: ${err?.message ?? err}`);
    }
  }

  /**
   * Called when a submission is auto-graded and passes (marks >= passMark).
   * Awards QUIZ_PASSED XP every time a quiz is passed (repeatable).
   */
  static async onQuizPassed(args: { learnerId: string; schoolId: string; submissionId: string; marks: number; totalMarks: number }) {
    try {
      if (args.totalMarks <= 0) return;
      await createAchievement({
        learnerId: args.learnerId,
        schoolId: args.schoolId,
        type: 'QUIZ_PASSED',
        title: 'Quiz Passed',
        description: 'You passed a quiz.',
        xpEarned: 30,
        metadata: { submissionId: args.submissionId, marks: args.marks, totalMarks: args.totalMarks },
      });
    } catch (err: any) {
      logger.warn(`[LMSAchievements] onQuizPassed failed: ${err?.message ?? err}`);
    }
  }

  static async onPerfectScore(args: { learnerId: string; schoolId: string; submissionId: string; marks: number; totalMarks: number }) {
    try {
      if (args.totalMarks <= 0) return;
      if (args.marks !== args.totalMarks) return;

      await ensureAchievement({
        learnerId: args.learnerId,
        schoolId: args.schoolId,
        type: 'PERFECT_SCORE',
        title: 'Perfect Score',
        description: 'You achieved a perfect score on an assignment.',
        xpEarned: 50,
        metadata: { submissionId: args.submissionId, marks: args.marks, totalMarks: args.totalMarks },
      });
    } catch (err: any) {
      logger.warn(`[LMSAchievements] onPerfectScore failed: ${err?.message ?? err}`);
    }
  }

  /**
   * Called on each login. Awards DAILY_LOGIN XP only on the first login of the day.
   * learnerId is optional — the user may not be a student. When null, skips.
   */
  static async onDailyLogin(args: { learnerId: string; schoolId: string }) {
    try {
      const today = startOfDay(new Date()).toISOString();
      const existing = await prisma.learnerAchievement.findFirst({
        where: {
          learnerId: args.learnerId,
          schoolId: args.schoolId,
          type: 'DAILY_LOGIN' as any,
          earnedAt: { gte: new Date(today) },
          archived: false,
        },
        select: { id: true },
      });
      if (existing) return; // already logged in today

      await createAchievement({
        learnerId: args.learnerId,
        schoolId: args.schoolId,
        type: 'DAILY_LOGIN',
        title: 'Daily Login',
        description: 'You logged in today.',
        xpEarned: 10,
      });
    } catch (err: any) {
      logger.warn(`[LMSAchievements] onDailyLogin failed: ${err?.message ?? err}`);
    }
  }

  /**
   * Called when a learner uploads their first marketplace resource listing.
   * Awards FIRST_UPLOAD XP once only.
   */
  static async onFirstUpload(args: { learnerId: string; schoolId: string; listingId: string }) {
    try {
      await ensureAchievement({
        learnerId: args.learnerId,
        schoolId: args.schoolId,
        type: 'FIRST_UPLOAD',
        title: 'First Resource Upload',
        description: 'You listed your first resource on the marketplace.',
        xpEarned: 50,
        metadata: { listingId: args.listingId },
      });
    } catch (err: any) {
      logger.warn(`[LMSAchievements] onFirstUpload failed: ${err?.message ?? err}`);
    }
  }

  /**
   * Called when a learner completes their first marketplace purchase.
   * Awards FIRST_PURCHASE XP once only.
   */
  static async onFirstPurchase(args: { learnerId: string; schoolId: string; purchaseId: string }) {
    try {
      await ensureAchievement({
        learnerId: args.learnerId,
        schoolId: args.schoolId,
        type: 'FIRST_PURCHASE',
        title: 'First Purchase',
        description: 'You made your first purchase on the marketplace.',
        xpEarned: 30,
        metadata: { purchaseId: args.purchaseId },
      });
    } catch (err: any) {
      logger.warn(`[LMSAchievements] onFirstPurchase failed: ${err?.message ?? err}`);
    }
  }

  /**
   * Called when a learner's profile is considered complete.
   * Awards PROFILE_COMPLETE XP once only.
   */
  static async onProfileComplete(args: { learnerId: string; schoolId: string }) {
    try {
      await ensureAchievement({
        learnerId: args.learnerId,
        schoolId: args.schoolId,
        type: 'PROFILE_COMPLETE',
        title: 'Profile Complete',
        description: 'You completed your learner profile.',
        xpEarned: 40,
      });
    } catch (err: any) {
      logger.warn(`[LMSAchievements] onProfileComplete failed: ${err?.message ?? err}`);
    }
  }

  /**
   * Called when a learner enrols in a course for the first time ever.
   * Awards FIRST_ENROLMENT XP once only (not on re-enrolment).
   */
  static async onFirstEnrolment(args: { learnerId: string; schoolId: string; courseId: string }) {
    try {
      await ensureAchievement({
        learnerId: args.learnerId,
        schoolId: args.schoolId,
        type: 'FIRST_ENROLMENT',
        title: 'First Enrolment',
        description: 'You enrolled in your first course.',
        xpEarned: 25,
        metadata: { courseId: args.courseId },
      });
    } catch (err: any) {
      logger.warn(`[LMSAchievements] onFirstEnrolment failed: ${err?.message ?? err}`);
    }
  }

  static async computeStreakDays(args: { learnerId: string; schoolId: string }): Promise<number> {
    // Use sessions because they represent actual engagement
    const sessions = await prisma.learningSession.findMany({
      where: {
        learnerId: args.learnerId,
        schoolId: args.schoolId,
      },
      select: { startedAt: true },
      orderBy: { startedAt: 'desc' },
      take: 200, // enough to compute 30-day streak
    });

    if (!sessions.length) return 0;

    const uniqueDays = new Set<string>();
    for (const s of sessions) {
      uniqueDays.add(startOfDay(s.startedAt).toISOString());
    }

    // Count consecutive days ending today (or yesterday if no activity today).
    const today = startOfDay(new Date());
    const hasToday = uniqueDays.has(today.toISOString());
    let cursor = hasToday ? today : new Date(today.getTime() - 24 * 60 * 60 * 1000);

    let streak = 0;
    while (uniqueDays.has(startOfDay(cursor).toISOString())) {
      streak += 1;
      cursor = new Date(cursor.getTime() - 24 * 60 * 60 * 1000);
      if (streak > 365) break;
    }
    return streak;
  }

  static async ensureStreakAchievements(args: { learnerId: string; schoolId: string; streakDays: number }) {
    try {
      if (args.streakDays >= 7) {
        await ensureAchievement({
          learnerId: args.learnerId,
          schoolId: args.schoolId,
          type: 'STREAK_7',
          title: '7-Day Streak',
          description: 'You learned for 7 days in a row.',
          xpEarned: 40,
          metadata: { streakDays: args.streakDays },
        });
      }
      if (args.streakDays >= 30) {
        await ensureAchievement({
          learnerId: args.learnerId,
          schoolId: args.schoolId,
          type: 'STREAK_30',
          title: '30-Day Streak',
          description: 'You learned for 30 days in a row. Excellent consistency!',
          xpEarned: 120,
          metadata: { streakDays: args.streakDays },
        });
      }
    } catch (err: any) {
      logger.warn(`[LMSAchievements] ensureStreakAchievements failed: ${err?.message ?? err}`);
    }
  }

  static async getMyAchievements(args: { userId: string; schoolId: string }) {
    const learnerId = await this.resolveLearnerIdFromUser(args.userId);
    if (!learnerId) {
      throw new ApiError(403, 'Achievements are currently available for students only.')
        .withCode('LMS_ACHIEVEMENTS_STUDENT_ONLY');
    }

    // Compute streak and auto-award streak achievements.
    const streakDays = await this.computeStreakDays({ learnerId, schoolId: args.schoolId });
    await this.ensureStreakAchievements({ learnerId, schoolId: args.schoolId, streakDays });

    const achievements = await prisma.learnerAchievement.findMany({
      where: { learnerId, schoolId: args.schoolId, archived: false },
      orderBy: { earnedAt: 'desc' },
      take: 50,
      select: {
        id: true,
        type: true,
        title: true,
        description: true,
        xpEarned: true,
        earnedAt: true,
      },
    });

    const xpTotal = achievements.reduce((sum, a) => sum + (a.xpEarned || 0), 0);
    const { level, xpThisLevel, xpToNextLevel } = computeLevel(xpTotal);

    // Lightweight summary counters
    const [lessonsCompleted, assignmentsSubmitted] = await Promise.all([
      prisma.learningProgress.count({
        where: { learnerId, schoolId: args.schoolId, completedAt: { not: null } },
      }),
      prisma.learningSubmission.count({
        where: { learnerId, assignment: { schoolId: args.schoolId } },
      }),
    ]);

    // Badges are still recorded while gamification is off; only display is gated.
    const settings = await LMSSettingsService.getSettings(args.schoolId);
    const enabled = settings.enableGamification;
    const showXP = enabled && settings.enableXP;

    return {
      learnerId,
      enabled,
      xpTotal: showXP ? xpTotal : 0,
      level: showXP ? level : 1,
      xpThisLevel: showXP ? xpThisLevel : 0,
      xpToNextLevel: showXP ? xpToNextLevel : LEVEL_THRESHOLDS[1],
      streakDays: enabled && settings.enableStreaks ? streakDays : 0,
      stats: {
        lessonsCompleted,
        assignmentsSubmitted,
      },
      achievements: enabled && settings.enableBadges
        ? achievements.map((a) => ({ ...a, xpEarned: showXP ? a.xpEarned : 0 }))
        : [],
    };
  }

  static async getLeaderboard(args: { schoolId: string; limit?: number; includeAdmissionNumber?: boolean }) {
    const limit = Math.min(Math.max(args.limit ?? 10, 3), 50);

    const settings = await LMSSettingsService.getSettings(args.schoolId);
    if (!settings.enableGamification || !settings.enableLeaderboards) {
      return { entries: [] };
    }

    // Sum XP for each learner for this school.
    // Note: LearnerAchievement is school-scoped; this is safe.
    const grouped = await prisma.learnerAchievement.groupBy({
      by: ['learnerId'],
      where: { schoolId: args.schoolId, archived: false },
      _sum: { xpEarned: true },
      orderBy: { _sum: { xpEarned: 'desc' } },
      take: limit,
    });

    if (!grouped.length) return { entries: [] };

    const learnerIds = grouped.map((g) => g.learnerId);
    const learners = await prisma.learner.findMany({
      where: { id: { in: learnerIds } },
      select: { id: true, firstName: true, lastName: true, admissionNumber: true, grade: true, stream: true },
    });
    const learnerMap = new Map(learners.map((l) => [l.id, l]));

    const entries = grouped.map((g, idx) => {
      const l = learnerMap.get(g.learnerId);
      return {
        rank: idx + 1,
        learnerId: g.learnerId,
        name: l ? [l.firstName, l.lastName].filter(Boolean).join(' ') : 'Learner',
        admissionNumber: args.includeAdmissionNumber ? l?.admissionNumber ?? null : null,
        grade: l?.grade ?? null,
        stream: l?.stream ?? null,
        xp: g._sum.xpEarned ?? 0,
      };
    });

    return { entries };
  }
}
