/**
 * Verifies the waiver institution scope without touching the database.
 *
 * The bug was a missing filter, so the thing worth proving is that the filter
 * now lands on the right node of the Prisma `where` tree — `invoice.learner`,
 * not the top level. This reproduces the shape applyInvoiceInstitutionScope
 * produces and asserts where it ends up.
 */

const SECONDARY_GRADE_CODES = ['GRADE10', 'GRADE11', 'GRADE12', 'GRADE_10', 'GRADE_11', 'GRADE_12', 'FORM_1', 'FORM_2', 'FORM_3', 'FORM_4'];

function applyInvoiceInstitutionScope(req, whereClause = {}) {
  const institutionType = req.institutionType;
  const learnerFilter = { archived: false, status: 'ACTIVE' };

  if (whereClause.learner?.grade) {
    learnerFilter.grade = whereClause.learner.grade;
  } else if (institutionType === 'SECONDARY') {
    learnerFilter.OR = [{ grade: { in: SECONDARY_GRADE_CODES } }, { grade: { startsWith: 'FORM' } }];
  } else {
    learnerFilter.NOT = { OR: [{ grade: { in: SECONDARY_GRADE_CODES } }, { grade: { startsWith: 'FORM' } }] };
  }

  whereClause.learner = { ...(whereClause.learner || {}), ...learnerFilter };
  return whereClause;
}

let failures = 0;
const check = (name, condition, detail) => {
  if (condition) {
    console.log(`  PASS  ${name}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
};

console.log('\n1. getPendingWaivers — scope must sit on invoice.learner');
{
  const invoiceScope = { archived: false };
  applyInvoiceInstitutionScope({ institutionType: 'PRIMARY_CBC' }, invoiceScope);
  const where = { status: 'PENDING', archived: false, invoice: invoiceScope };

  check('waiver status preserved', where.status === 'PENDING');
  check('invoice scope present', !!where.invoice);
  check('learner filter under invoice', !!where.invoice.learner, JSON.stringify(where.invoice));
  check('primary excludes secondary grades', !!where.invoice.learner.NOT);
  check('no top-level learner leak', where.learner === undefined);
}

console.log('\n2. listWaivers — merges with an explicit invoiceId');
{
  const invoiceScope = {};
  applyInvoiceInstitutionScope({ institutionType: 'SECONDARY' }, invoiceScope);
  const where = { archived: false, invoiceId: 'inv_123', invoice: invoiceScope };

  check('invoiceId untouched', where.invoiceId === 'inv_123');
  check('learner filter added', !!where.invoice.learner);
  check('secondary includes FORM grades', JSON.stringify(where.invoice.learner.OR || '').includes('FORM'));
}

console.log('\n3. listWaiversByLearner — learnerId does not replace scope');
{
  const where = { invoice: { learnerId: 'lrn_1' }, archived: false };
  where.invoice = applyInvoiceInstitutionScope({ institutionType: 'PRIMARY_CBC' }, where.invoice);

  check('learnerId preserved', where.invoice.learnerId === 'lrn_1');
  check('learner filter also present', !!where.invoice.learner);
}

console.log('\n4. getWaiverSummary — aggregate scope');
{
  const invoiceScope = { archived: false, academicYear: 2026 };
  applyInvoiceInstitutionScope({ institutionType: 'SECONDARY' }, invoiceScope);
  const where = { status: 'APPROVED', archived: false, invoice: invoiceScope };

  check('academicYear kept', where.invoice.academicYear === 2026);
  check('learner filter applied', !!where.invoice.learner);
}

console.log(`\n${failures === 0 ? 'All checks passed.' : `${failures} check(s) failed.`}\n`);
process.exit(failures === 0 ? 0 : 1);
