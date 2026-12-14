/**
 * Learner Profile Report Service
 *
 * Assembles ONE payload for the per-learner analytics dossier
 * (`StudentProfileReportPage`). The page is chart-heavy, so the contract is
 * deliberately flat and pre-aggregated: every count, percentage and band is
 * computed here so the frontend never has to re-derive a metric.
 *
 * GET /api/reports/profile/:learnerId?academicYear=
 *
 * Sources merged:
 *   - learner identity + class + pathway
 *   - summative results (learning-area averages, term trajectory)
 *   - formative assessments (CBC rubric distribution)
 *   - attendance (status counts, longest absence streak)
 *   - fee invoices (billed / paid / balance, per-term)
 *   - core competencies (radar)
 *   - values assessment
 *   - co-curricular activities
 *   - termly report comments (class teacher / head teacher)
 *
 * House rules honoured:
 *   - `cbcGrade` (EE/ME/AE/BE) is the PRIMARY grade. Percentages are supporting
 *     detail only. Legacy 8-4-4 letter grades are never computed or emitted.
 *   - Results carrying an `assessmentStatusCode` are administrative
 *     exclusions — they are counted but never averaged into performance.
 *   - Every optional source degrades to an empty/zero shape instead of
 *     throwing, so a learner with no fees still renders a full page.
 */

import prisma from '../config/database';
import { gradingService } from './grading.service';
import { Term } from '@prisma/client';

const TERMS: Term[] = ['TERM_1', 'TERM_2', 'TERM_3'];

const CORE_COMPETENCY_FIELDS = [
  { key: 'communication', label: 'Communication' },
  { key: 'criticalThinking', label: 'Critical Thinking' },
  { key: 'creativity', label: 'Creativity' },
  { key: 'collaboration', label: 'Collaboration' },
  { key: 'citizenship', label: 'Citizenship' },
  { key: 'learningToLearn', label: 'Learning to Learn' },
  { key: 'digitalLiteracy', label: 'Digital Literacy' },
  { key: 'selfEfficacy', label: 'Self Efficacy' },
];

const VALUE_FIELDS = [
  { key: 'love', label: 'Love' },
  { key: 'responsibility', label: 'Responsibility' },
  { key: 'respect', label: 'Respect' },
  { key: 'unity', label: 'Unity' },
  { key: 'peace', label: 'Peace' },
  { key: 'patriotism', label: 'Patriotism' },
  { key: 'integrity', label: 'Integrity' },
];

/** Round to 2dp, keeping nulls as null so the UI can render an em dash. */
const round2 = (value: number | null | undefined) =>
  value === null || value === undefined || Number.isNaN(value) ? null : Math.round(value * 100) / 100;

const toNumber = (value: unknown): number => {
  if (value === null || value === undefined) return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Collapse a detailed CBC rating (EE1/EE2/…) to its band (EE/ME/AE/BE).
 * The radar and the chips both work in band space.
 */
const toBand = (rating: string | null | undefined): string | null => {
  const code = String(rating || '').trim().toUpperCase();
  if (!code) return null;
  if (code.startsWith('EE')) return 'EE';
  if (code.startsWith('ME')) return 'ME';
  if (code.startsWith('AE')) return 'AE';
  if (code.startsWith('BE')) return 'BE';
  return null;
};

/**
 * Resolve the CBC band for a percentage using the school's configured ranges.
 * Falls back to the standard Kenyan CBC bands when no grading system is set up,
 * so the page still shows a band instead of a blank.
 */
const FALLBACK_CBC_RANGES = [
  { minPercentage: 80, maxPercentage: 100, band: 'EE' },
  { minPercentage: 50, maxPercentage: 79.99, band: 'ME' },
  { minPercentage: 20, maxPercentage: 49.99, band: 'AE' },
  { minPercentage: 0, maxPercentage: 19.99, band: 'BE' },
];

const bandForPercentage = (percentage: number, ranges: any[]): string | null => {
  if (!Number.isFinite(percentage)) return null;
  if (ranges?.length) {
    const match = ranges.find(
      (r) => percentage >= r.minPercentage && percentage <= r.maxPercentage,
    );
    const band = toBand(match?.rubricRating) || toBand(match?.summativeGrade);
    if (band) return band;
  }
  const fallback = FALLBACK_CBC_RANGES.find(
    (r) => percentage >= r.minPercentage && percentage <= r.maxPercentage,
  );
  return fallback?.band || null;
};

/** A result is usable for performance maths only when it carries a real score. */
const isScorable = (row: any): boolean =>
  !row.assessmentStatusCode && row.percentage !== null && row.percentage !== undefined;

/**
 * Longest run of consecutive ABSENT days, using the marked-day order.
 * The gap between two absences only counts if there was no marked day
 * in between — an unmarked day is not evidence of absence.
 */
const longestAbsenceStreak = (records: { date: Date; status: string }[]): number => {
  const sorted = [...records].sort((a, b) => a.date.getTime() - b.date.getTime());
  let best = 0;
  let run = 0;
  let previous: Date | null = null;

  for (const record of sorted) {
    if (record.status === 'ABSENT') {
      // A gap of more than one day means a day was never marked, so the
      // absences are not consecutive — reset rather than extend the run.
      const consecutive =
        previous !== null &&
        Math.round((record.date.getTime() - previous.getTime()) / 86_400_000) === 1;
      run = consecutive ? run + 1 : 1;
      if (run > best) best = run;
    } else {
      run = 0;
    }
    previous = record.date;
  }

  return best;
};

export interface LearnerProfileOptions {
  academicYear: number;
  institutionType?: string;
}

/**
 * Build the full learner dossier.
 */
export async function buildLearnerProfile(
  learnerId: string,
  options: LearnerProfileOptions,
): Promise<any> {
  const { academicYear } = options;

  // ── Identity ──────────────────────────────────────────────────────────────
  const learner = await prisma.learner.findUnique({
    where: { id: learnerId },
    include: {
      pathway: { select: { id: true, name: true } },
      enrollments: {
        where: { active: true },
        include: { class: { select: { id: true, name: true } } },
        take: 1,
      },
    },
  });

  if (!learner) {
    const err: any = new Error('Learner not found');
    err.statusCode = 404;
    throw err;
  }

  const activeEnrollment = learner.enrollments?.[0];
  const systemType = String(learner.institutionType || '').toUpperCase() === 'SECONDARY'
    ? 'SECONDARY'
    : 'CBC';

  let cbcRanges: any[] = [];
  try {
    const gradingSystem = await gradingService.getGradingSystem(systemType);
    cbcRanges = gradingSystem?.ranges || [];
  } catch {
    cbcRanges = [];
  }

  // ── Parallel data pulls ───────────────────────────────────────────────────
  const [summativeRaw, formativeRaw, attendanceRaw, invoicesRaw, competencyRaw, valuesRaw, coCurricularRaw, commentsRaw] =
    await Promise.all([
      prisma.summativeResult.findMany({
        where: {
          learnerId,
          test: { academicYear, archived: false },
        },
        include: {
          test: {
            select: {
              id: true,
              title: true,
              learningArea: true,
              learningAreaId: true,
              term: true,
              totalMarks: true,
              testType: true,
              learningAreaRef: { select: { id: true, name: true, category: true, pathway: true } },
            },
          },
        },
      }),
      prisma.formativeAssessment.findMany({
        where: { learnerId, academicYear, archived: false },
        include: {
          learningAreaRef: { select: { id: true, name: true, category: true, pathway: true } },
        },
      }),
      prisma.attendance.findMany({
        where: { learnerId, archived: false },
        select: { date: true, status: true },
      }),
      prisma.feeInvoice.findMany({
        where: { learnerId, academicYear, archived: false },
        orderBy: [{ term: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.coreCompetency.findMany({
        where: { learnerId, academicYear, archived: false },
        orderBy: { term: 'desc' },
      }),
      prisma.valuesAssessment.findMany({
        where: { learnerId, academicYear, archived: false },
        orderBy: { term: 'desc' },
      }),
      prisma.coCurricularActivity.findMany({
        where: { learnerId, academicYear, archived: false },
        orderBy: [{ term: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.termlyReportComment.findMany({
        where: { learnerId, academicYear, archived: false },
        orderBy: { term: 'asc' },
      }),
    ]);

  // ── Learning-area performance ────────────────────────────────────────────
  // One row per learning area, averaging that learner's summative results.
  const areaBuckets = new Map<string, {
    learningArea: string;
    learningAreaId: string | null;
    percentages: number[];
    termAverages: Record<string, number>;
    termCounts: Record<string, number>;
  }>();

  for (const row of summativeRaw as any[]) {
    if (!isScorable(row)) continue;
    const percentage = Number(row.percentage);
    if (!Number.isFinite(percentage)) continue;

    const name = row.test?.learningAreaRef?.name || row.test?.learningArea || 'Unknown';
    const key = row.test?.learningAreaId ? `id:${row.test.learningAreaId}` : `name:${name}`;

    if (!areaBuckets.has(key)) {
      areaBuckets.set(key, {
        learningArea: name,
        learningAreaId: row.test?.learningAreaId ?? null,
        percentages: [],
        termAverages: {},
        termCounts: {},
      });
    }

    const bucket = areaBuckets.get(key)!;
    bucket.percentages.push(percentage);

    const term = String(row.test?.term || 'TERM_1');
    const running = bucket.termAverages[term];
    const runningCount = bucket.termCounts[term] || 0;
    bucket.termAverages[term] = round2(
      running === undefined ? percentage : (running * runningCount + percentage) / (runningCount + 1),
    ) as number;
    bucket.termCounts[term] = runningCount + 1;
  }

  const subjects = [...areaBuckets.values()]
    .map((bucket) => {
      const count = bucket.percentages.length;
      const average = count
        ? bucket.percentages.reduce((sum, p) => sum + p, 0) / count
        : 0;
      const best = count ? Math.max(...bucket.percentages) : null;
      const worst = count ? Math.min(...bucket.percentages) : null;
      return {
        learningArea: bucket.learningArea,
        learningAreaId: bucket.learningAreaId,
        averagePercentage: round2(average),
        cbcGrade: bandForPercentage(average, cbcRanges),
        testCount: count,
        bestPercentage: round2(best),
        worstPercentage: round2(worst),
        spread: best === null || worst === null ? 0 : round2(best - worst)!,
        termAverages: bucket.termAverages,
      };
    })
    .sort((a, b) => (b.averagePercentage || 0) - (a.averagePercentage || 0));

  // ── Formative rubric distribution ─────────────────────────────────────────
  const formativeDistribution: Record<string, number> = { EE: 0, ME: 0, AE: 0, BE: 0 };
  const formativeTermCounts: Record<string, Record<string, number>> = {};

  for (const row of formativeRaw as any[]) {
    const band = toBand(row.overallRating);
    if (band) {
      formativeDistribution[band] = (formativeDistribution[band] || 0) + 1;
      const term = String(row.term || 'TERM_1');
      if (!formativeTermCounts[term]) {
        formativeTermCounts[term] = { EE: 0, ME: 0, AE: 0, BE: 0 };
      }
      formativeTermCounts[term][band] += 1;
    }
  }

  const formativeTotal = (formativeRaw as any[]).length;
  const formativeMasteredShare = formativeTotal
    ? Math.round(((formativeDistribution.EE + formativeDistribution.ME) / formativeTotal) * 100)
    : 0;

  // ── Attendance ────────────────────────────────────────────────────────────
  const attendanceCounts: Record<string, number> = {
    PRESENT: 0, LATE: 0, EXCUSED: 0, SICK: 0, ABSENT: 0,
  };
  for (const row of attendanceRaw as any[]) {
    const status = String(row.status || '').toUpperCase();
    if (status in attendanceCounts) attendanceCounts[status] += 1;
  }
  const attendanceTotal = (attendanceRaw as any[]).length;
  const attendancePresentDays = attendanceCounts.PRESENT + attendanceCounts.LATE;
  const attendancePercentage = attendanceTotal
    ? Math.round((attendancePresentDays / attendanceTotal) * 100)
    : null;

  // ── Fees ──────────────────────────────────────────────────────────────────
  const feeBilled = (invoicesRaw as any[]).reduce((sum, inv) => sum + toNumber(inv.totalAmount), 0);
  const feePaid = (invoicesRaw as any[]).reduce((sum, inv) => sum + toNumber(inv.paidAmount), 0);
  const feeBalance = Math.max(0, feeBilled - feePaid);
  const feeCollectionRate = feeBilled > 0 ? Math.round((feePaid / feeBilled) * 100) : 0;

  const invoices = (invoicesRaw as any[]).map((inv) => ({
    id: inv.id,
    invoiceNumber: inv.invoiceNumber,
    term: inv.term,
    status: inv.status,
    dueDate: inv.dueDate,
    totalAmount: toNumber(inv.totalAmount),
    paidAmount: toNumber(inv.paidAmount),
    balance: toNumber(inv.balance),
  }));

  // ── Term-by-term roll-up ──────────────────────────────────────────────────
  const terms = TERMS.map((term) => {
    const termResults = (summativeRaw as any[]).filter(
      (row) => row.test?.term === term && isScorable(row),
    );
    const termPercentages = termResults.map((row) => Number(row.percentage));

    const termAverage = termPercentages.length
      ? termPercentages.reduce((sum, p) => sum + p, 0) / termPercentages.length
      : null;

    const termAreas = new Set(
      termResults.map((row) => row.test?.learningAreaRef?.name || row.test?.learningArea).filter(Boolean),
    );

    const termFormative = (formativeRaw as any[]).filter((row) => row.term === term);
    const termFormativeCounts: Record<string, number> = { EE: 0, ME: 0, AE: 0, BE: 0 };
    for (const row of termFormative) {
      const band = toBand(row.overallRating);
      if (band) termFormativeCounts[band] += 1;
    }

    const termInvoices = invoices.filter((inv) => inv.term === term);
    const termBilled = termInvoices.reduce((sum, inv) => sum + inv.totalAmount, 0);
    const termPaid = termInvoices.reduce((sum, inv) => sum + inv.paidAmount, 0);

    // Attendance is daily, not term-scoped in the schema — the year-level
    // figure is repeated per term so the term strip stays honest about
    // not having per-term attendance data.
    const termAttendance = {
      attendancePercentage,
      presentDays: attendancePresentDays,
      totalDays: attendanceTotal,
    };

    return {
      term,
      average: round2(termAverage),
      cbcGrade: termAverage === null ? null : bandForPercentage(termAverage, cbcRanges),
      testCount: termResults.length,
      subjectCount: termAreas.size,
      formativeCount: termFormative.length,
      formativeCounts: termFormativeCounts,
      attendance: termAttendance,
      fees: {
        billed: round2(termBilled),
        paid: round2(termPaid),
        balance: round2(Math.max(0, termBilled - termPaid)),
        invoiceCount: termInvoices.length,
        collectionRate: termBilled > 0 ? Math.round((termPaid / termBilled) * 100) : 0,
      },
    };
  });

  // ── Year summary ──────────────────────────────────────────────────────────
  const allScorable = (summativeRaw as any[]).filter(isScorable);
  const yearPercentages = allScorable.map((row) => Number(row.percentage));
  const yearAverage = yearPercentages.length
    ? yearPercentages.reduce((sum, p) => sum + p, 0) / yearPercentages.length
    : null;

  const summary = {
    yearAverage: round2(yearAverage),
    cbcGrade: yearAverage === null ? null : bandForPercentage(yearAverage, cbcRanges),
    attendancePercentage,
    attendanceDays: attendanceTotal,
    attendancePresentDays,
    testCount: allScorable.length,
    subjectCount: subjects.length,
    formativeCount: formativeTotal,
    masteredShare: formativeMasteredShare,
    feeBalance: round2(feeBalance),
    feeBilled: round2(feeBilled),
    feePaid: round2(feePaid),
    feeCollectionRate,
    invoiceCount: invoices.length,
  };

  // ── Strengths / focus areas ───────────────────────────────────────────────
  const strengths = subjects.filter((s) => (s.averagePercentage || 0) >= 70).slice(0, 3);
  const focusAreas = [...subjects]
    .reverse()
    .filter((s) => (s.averagePercentage || 0) < 70)
    .slice(0, 3);

  // ── Core competencies (radar) ─────────────────────────────────────────────
  const latestCompetency = (competencyRaw as any[])[0] || null;
  const competencies = latestCompetency
    ? CORE_COMPETENCY_FIELDS.map((field) => ({
        key: field.key,
        label: field.label,
        rating: toBand(latestCompetency[field.key]) || null,
        detail: latestCompetency[field.key] || null,
        comment: latestCompetency[`${field.key}Comment`] || null,
      })).filter((row) => row.rating)
    : [];

  // ── Values ────────────────────────────────────────────────────────────────
  const latestValues = (valuesRaw as any[])[0] || null;
  const values = latestValues
    ? {
        items: VALUE_FIELDS.map((field) => ({
          key: field.key,
          label: field.label,
          rating: toBand(latestValues[field.key]) || null,
        })).filter((row) => row.rating),
        comment: latestValues.comment || null,
      }
    : { items: [], comment: null };

  // ── Co-curricular ─────────────────────────────────────────────────────────
  const coCurricular = (coCurricularRaw as any[]).map((row) => ({
    id: row.id,
    activityName: row.activityName,
    activityType: row.activityType,
    performance: toBand(row.performance) || row.performance || null,
    achievements: row.achievements || null,
    term: row.term,
  }));

  // ── Teacher comments ──────────────────────────────────────────────────────
  const latestComment = (commentsRaw as any[]).length
    ? (commentsRaw as any[])[(commentsRaw as any[]).length - 1]
    : null;
  const comments = latestComment
    ? {
        classTeacher: latestComment.classTeacherComment || null,
        classTeacherName: latestComment.classTeacherName || null,
        headTeacher: latestComment.headTeacherComment || null,
        headTeacherName: latestComment.headTeacherName || null,
        nextTermOpens: latestComment.nextTermOpens || null,
        term: latestComment.term,
      }
    : { classTeacher: null, classTeacherName: null, headTeacher: null, headTeacherName: null, nextTermOpens: null, term: null };

  return {
    academicYear,
    learner: {
      id: learner.id,
      firstName: learner.firstName,
      lastName: learner.lastName,
      middleName: learner.middleName,
      admissionNumber: learner.admissionNumber,
      grade: learner.grade,
      stream: learner.stream,
      gender: learner.gender,
      photoUrl: learner.photoUrl,
      status: learner.status,
      dateOfBirth: learner.dateOfBirth,
      pathway: learner.pathway ? { id: learner.pathway.id, name: learner.pathway.name } : null,
      class: activeEnrollment?.class
        ? { id: activeEnrollment.class.id, name: activeEnrollment.class.name }
        : null,
    },
    summary,
    subjects,
    terms,
    attendance: {
      counts: attendanceCounts,
      totalDays: attendanceTotal,
      presentDays: attendancePresentDays,
      percentage: attendancePercentage,
      longestAbsenceStreak: longestAbsenceStreak(
        (attendanceRaw as any[]).map((row) => ({
          date: new Date(row.date),
          status: String(row.status || '').toUpperCase(),
        })),
      ),
    },
    formative: {
      distribution: formativeDistribution,
      total: formativeTotal,
      masteredShare: formativeMasteredShare,
      byTerm: formativeTermCounts,
    },
    fees: {
      billed: round2(feeBilled),
      paid: round2(feePaid),
      balance: round2(feeBalance),
      collectionRate: feeCollectionRate,
      invoiceCount: invoices.length,
      invoices,
    },
    competencies,
    values,
    coCurricular,
    comments,
    strengths,
    focusAreas,
    generatedDate: new Date(),
  };
}
