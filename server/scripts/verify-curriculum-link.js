/**
 * Real-database smoke test for the formative → curriculum linkage.
 *
 *   cd server && node scripts/verify-curriculum-link.js
 *
 * Creates a throwaway learner and formative assessment carrying a real
 * sub-strand + outcome set from the seeded catalogue, reads it back through the
 * curriculum relation, then deletes everything it created.
 *
 * Requires: migration 20261208140000_kicd_curriculum_catalogue applied and
 * `npm run seed:kicd` run at least once.
 */
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

const TAG = 'kicd-verify-' + Date.now();

(async () => {
  const sub = await p.curriculumSubStrand.findFirst({
    where: {
      strand: { name: 'Numbers', learningArea: { grade: 'GRADE_7', name: 'Mathematics' } },
    },
    include: { strand: true, outcomes: { orderBy: { sortOrder: 'asc' } } },
  });
  if (!sub) throw new Error('Catalogue not seeded — run npm run seed:kicd');

  const outcomes = sub.outcomes.slice(0, 3).map((o) => o.id);
  console.log('sub-strand :', `${sub.strand.number}.0 ${sub.strand.name} / ${sub.number} ${sub.name}`);
  console.log('outcomes   :', sub.outcomes.slice(0, 3).map((o) => o.letter).join(','));

  const learner = await p.learner.create({
    data: {
      admissionNumber: TAG,
      firstName: 'Verify',
      lastName: 'Curriculum',
      grade: 'GRADE_7',
      institutionType: 'SECONDARY',
      status: 'ACTIVE',
      dateOfBirth: new Date('2013-01-01'),
      gender: 'MALE',
    },
    select: { id: true, grade: true },
  });

  const teacher = await p.user.findFirst({ where: { role: { in: ['TEACHER', 'ADMIN', 'SUPER_ADMIN', 'HEAD_TEACHER', 'STUDENT'] } }, select: { id: true } });
  if (!teacher) throw new Error('No TEACHER user in this database');

  const fa = await p.formativeAssessment.create({
    data: {
      learnerId: learner.id,
      teacherId: teacher.id,
      learningArea: 'Mathematics',
      strand: sub.strand.name,
      subStrand: sub.name,
      curriculumSubStrandId: sub.id,
      curriculumOutcomeIds: outcomes,
      term: 'TERM_1',
      academicYear: 2026,
      overallRating: 'ME',
      detailedRating: 'ME1',
      title: `${TAG} Whole Numbers`,
      type: 'QUIZ',
      weight: 1,
    },
  });
  console.log('created    :', fa.id);

  const read = await p.formativeAssessment.findUnique({
    where: { id: fa.id },
    include: {
      curriculumSubStrand: {
        select: {
          number: true,
          name: true,
          strand: { select: { number: true, name: true } },
        },
      },
    },
  });

  console.log('read back  :', read.curriculumSubStrand.strand.number + '.0 ' + read.curriculumSubStrand.strand.name,
    '/', read.curriculumSubStrand.number, read.curriculumSubStrand.name);
  console.log('outcome ids:', read.curriculumOutcomeIds.length, '(expected 3)');

  const ok = read.curriculumSubStrandId === sub.id && read.curriculumOutcomeIds.length === 3;
  console.log(ok ? 'RESULT: PASS' : 'RESULT: FAIL');

  // ── cleanup ───────────────────────────────────────────────────────────────
  await p.formativeAssessment.delete({ where: { id: fa.id } });
  await p.learner.delete({ where: { id: learner.id } });
  console.log('cleaned up');

  await p.$disconnect();
  process.exit(ok ? 0 : 1);
})().catch(async (e) => {
  console.error('ERR', e.message);
  await p.$disconnect();
  process.exit(1);
});
