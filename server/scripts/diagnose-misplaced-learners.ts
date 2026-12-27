/**
 * Read-only diagnostic script to detect learners potentially misplaced by grade
 * or institutionType (e.g., secondary grades stored under PRIMARY_CBC, or
 * learner institutionType mismatching an active ClassEnrollment).
 *
 * Run: npx tsx server/scripts/diagnose-misplaced-learners.ts
 */
import prisma from '../src/config/database';

const SECONDARY_GRADES = new Set([
  'GRADE10', 'GRADE11', 'GRADE12',
  'GRADE_10', 'GRADE_11', 'GRADE_12',
  'FORM_1', 'FORM_2', 'FORM_3', 'FORM_4',
  'FORM1', 'FORM2', 'FORM3', 'FORM4',
]);

async function main() {
  const learners = await prisma.learner.findMany({
    where: { archived: false },
    select: {
      id: true,
      admissionNumber: true,
      firstName: true,
      lastName: true,
      grade: true,
      stream: true,
      institutionType: true,
      enrollments: {
        where: { active: true, archived: false },
        select: {
          class: {
            select: { id: true, name: true, grade: true, institutionType: true, academicYear: true },
          },
        },
      },
    },
  });

  const gradeTypeMismatches = learners.filter((l) => {
    const isSecGrade = SECONDARY_GRADES.has(String(l.grade).toUpperCase());
    if (isSecGrade && l.institutionType !== 'SECONDARY') return true;
    if (!isSecGrade && l.institutionType === 'SECONDARY') return true;
    return false;
  });

  const enrollmentMismatches = learners.filter((l) =>
    l.enrollments.some((e) => e.class.institutionType !== l.institutionType)
  );

  console.log(`Total active (non-archived) learners checked: ${learners.length}`);
  console.log(`Grade vs institutionType mismatches: ${gradeTypeMismatches.length}`);
  if (gradeTypeMismatches.length) {
    console.table(
      gradeTypeMismatches.slice(0, 50).map((l) => ({
        id: l.id,
        admissionNumber: l.admissionNumber,
        grade: l.grade,
        institutionType: l.institutionType,
      }))
    );
  }

  console.log(`Learner vs active Class institutionType mismatches: ${enrollmentMismatches.length}`);
  if (enrollmentMismatches.length) {
    console.table(
      enrollmentMismatches.slice(0, 50).map((l) => ({
        id: l.id,
        admissionNumber: l.admissionNumber,
        learnerType: l.institutionType,
        classTypes: l.enrollments.map((e) => `${e.class.grade}:${e.class.institutionType}`).join(', '),
      }))
    );
  }
}

main()
  .catch((err) => {
    console.error('Diagnostic failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
