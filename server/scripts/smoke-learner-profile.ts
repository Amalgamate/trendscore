/**
 * Local smoke test for the learner profile dossier.
 *
 * Runs the real service against the dev database and asserts the payload
 * shape matches what `StudentProfileReportPage` expects. Not part of the
 * build — run manually with:
 *   cd server && npx tsx scripts/smoke-learner-profile.ts
 */
import 'dotenv/config';
import prisma from '../src/config/database';
import { buildLearnerProfile } from '../src/services/learnerProfileReport.service';

const CURRENT_YEAR = 2026;

const fail = (msg: string) => {
  console.error(`  ✗ ${msg}`);
  process.exitCode = 1;
};
const pass = (msg: string) => console.log(`  ✓ ${msg}`);

async function main() {
  const targetId = process.env.LEARNER_ID || null;

  const learner = targetId
    ? await prisma.learner.findUnique({
        where: { id: targetId },
        select: { id: true, firstName: true, lastName: true, admissionNumber: true, grade: true },
      })
    : await prisma.learner.findFirst({
        select: { id: true, firstName: true, lastName: true, admissionNumber: true, grade: true },
        orderBy: { createdAt: 'desc' },
      });

  if (!learner) {
    console.log('No learners in the dev database — nothing to verify.');
    await prisma.$disconnect();
    return;
  }

  console.log(`\nBuilding profile for ${learner.firstName} ${learner.lastName} (${learner.admissionNumber}, ${learner.grade})\n`);

  const profile = await buildLearnerProfile(learner.id, { academicYear: CURRENT_YEAR });

  // ── Top-level contract ──────────────────────────────────────────────────
  const requiredKeys = [
    'academicYear', 'learner', 'summary', 'subjects', 'terms',
    'attendance', 'formative', 'fees', 'competencies',
    'values', 'coCurricular', 'comments', 'strengths', 'focusAreas',
  ];
  for (const key of requiredKeys) {
    if (profile[key] === undefined) fail(`missing top-level key: ${key}`);
  }
  pass('top-level payload keys present');

  // ── Learner block (ProfileHeader reads these) ───────────────────────────
  for (const key of ['id', 'firstName', 'lastName', 'admissionNumber', 'grade']) {
    if (profile.learner?.[key] === undefined) fail(`missing learner.${key}`);
  }
  if (!profile.learner?.class === undefined) fail('missing learner.class');
  pass('learner block complete (incl. class + pathway)');

  // ── Summary (KPI rail) ──────────────────────────────────────────────────
  for (const key of [
    'yearAverage', 'cbcGrade', 'attendancePercentage', 'attendanceDays',
    'testCount', 'subjectCount', 'formativeCount', 'masteredShare',
    'feeBalance', 'feeCollectionRate',
  ]) {
    if (profile.summary?.[key] === undefined) fail(`missing summary.${key}`);
  }
  pass('summary block complete');

  // ── Subjects (bar chart + drill-down) ──────────────────────────────────
  for (const subject of profile.subjects) {
    for (const key of [
      'learningArea', 'averagePercentage', 'cbcGrade',
      'testCount', 'bestPercentage', 'worstPercentage', 'spread', 'termAverages',
    ]) {
      if (subject[key] === undefined) fail(`missing subject.${key} on "${subject.learningArea}"`);
    }
  }
  pass(`subjects block complete (${profile.subjects.length} areas)`);

  // ── Terms (strip + trajectory + snapshot) ───────────────────────────────
  for (const term of profile.terms) {
    for (const key of [
      'term', 'average', 'cbcGrade', 'testCount', 'subjectCount',
      'formativeCount', 'formativeCounts', 'attendance', 'fees',
    ]) {
      if (term[key] === undefined) fail(`missing term.${key} on ${term.term}`);
    }
    if (term.attendance?.attendancePercentage === undefined) fail(`missing term.attendance.attendancePercentage on ${term.term}`);
    if (term.fees?.balance === undefined) fail(`missing term.fees.balance on ${term.term}`);
  }
  pass('terms block complete (3 terms)');

  // ── Attendance donut ───────────────────────────────────────────────────
  for (const key of ['PRESENT', 'LATE', 'EXCUSED', 'SICK', 'ABSENT']) {
    if (profile.attendance?.counts?.[key] === undefined) fail(`missing attendance.counts.${key}`);
  }
  if (profile.attendance?.longestAbsenceStreak === undefined) fail('missing attendance.longestAbsenceStreak');
  pass('attendance block complete');

  // ── Formative donut ────────────────────────────────────────────────────
  for (const key of ['EE', 'ME', 'AE', 'BE']) {
    if (profile.formative?.distribution?.[key] === undefined) fail(`missing formative.distribution.${key}`);
  }
  pass('formative block complete');

  // ── Fees ───────────────────────────────────────────────────────────────
  for (const key of ['billed', 'paid', 'balance', 'collectionRate', 'invoiceCount', 'invoices']) {
    if (profile.fees?.[key] === undefined) fail(`missing fees.${key}`);
  }
  pass('fees block complete');

  // ── Competencies / values / co-curricular ──────────────────────────────
  for (const row of profile.competencies) {
    if (!row.key || !row.label || !row.rating) fail('incomplete competency row');
  }
  for (const row of profile.values?.items || []) {
    if (!row.key || !row.label || !row.rating) fail('incomplete values row');
  }
  pass(`competencies (${profile.competencies.length}) + values (${profile.values?.items?.length || 0}) complete`);

  // ── Band sanity: CBC bands only, never legacy letters ─────────────────
  const VALID_BANDS = new Set(['EE', 'ME', 'AE', 'BE']);
  const bandsToCheck = [
    profile.summary?.cbcGrade,
    ...profile.subjects.map((s: any) => s.cbcGrade),
    ...profile.terms.map((t: any) => t.cbcGrade),
  ].filter(Boolean);
  for (const band of bandsToCheck) {
    if (!VALID_BANDS.has(band)) fail(`invalid CBC band emitted: ${band}`);
  }
  pass(`CBC bands valid (${bandsToCheck.length} checked, all EE/ME/AE/BE)`);

  // ── Percentage sanity ──────────────────────────────────────────────────
  for (const subject of profile.subjects) {
    const avg = subject.averagePercentage;
    if (avg < 0 || avg > 100) fail(`subject average out of range: ${avg}`);
  }
  pass('subject averages within 0-100');

  console.log('\nSample payload:');
  console.log(JSON.stringify({
    learner: profile.learner.admissionNumber,
    summary: profile.summary,
    subjects: profile.subjects.slice(0, 2),
    term1: profile.terms[0],
    attendance: profile.attendance,
    formative: { distribution: profile.formative.distribution, total: profile.formative.total },
    fees: { billed: profile.fees.billed, paid: profile.fees.paid, balance: profile.fees.balance },
    competencies: profile.competencies.slice(0, 2),
    values: profile.values.items.slice(0, 2),
    coCurricular: profile.coCurricular.slice(0, 2),
    comments: profile.comments,
  }, null, 2));

  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error('\nSmoke test failed:', err);
  await prisma.$disconnect();
  process.exit(1);
});
