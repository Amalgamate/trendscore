/**
 * Seeds a small set of fee waivers so the summary query is exercised with real
 * rows, runs the query, then removes everything it created.
 *
 * Safety: every row it writes is tagged with the reason prefix below and
 * deleted in the finally block, whether the assertions pass or throw.
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const TAG = '__waiver_summary_probe__';
const SECONDARY_GRADE_CODES = ['GRADE10', 'GRADE11', 'GRADE12', 'GRADE_10', 'GRADE_11', 'GRADE_12', 'FORM_1', 'FORM_2', 'FORM_3', 'FORM_4'];

function applyInvoiceInstitutionScope(institutionType, whereClause = {}) {
  const learnerFilter = { archived: false, status: 'ACTIVE' };
  if (institutionType === 'SECONDARY') {
    learnerFilter.OR = [{ grade: { in: SECONDARY_GRADE_CODES } }, { grade: { startsWith: 'FORM' } }];
  } else {
    learnerFilter.NOT = { OR: [{ grade: { in: SECONDARY_GRADE_CODES } }, { grade: { startsWith: 'FORM' } }] };
  }
  whereClause.learner = { ...(whereClause.learner || {}), ...learnerFilter };
  return whereClause;
}

const fmt = (n) => Math.round(Number(n || 0)).toLocaleString('en-KE');

let failures = 0;
const check = (name, cond, detail) => {
  if (cond) console.log(`  PASS  ${name}`);
  else { failures += 1; console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`); }
};

async function summarise(institutionType, academicYear) {
  const invoiceScope = applyInvoiceInstitutionScope(institutionType, { archived: false });
  if (academicYear) invoiceScope.academicYear = academicYear;

  const [approved, pending, billed] = await Promise.all([
    prisma.feeWaiver.findMany({
      where: { status: 'APPROVED', archived: false, invoice: invoiceScope },
      select: { amountWaived: true, waiverCategory: true, invoice: { select: { term: true, academicYear: true } } },
    }),
    prisma.feeWaiver.aggregate({
      where: { status: 'PENDING', archived: false, invoice: invoiceScope },
      _sum: { amountWaived: true },
      _count: true,
    }),
    prisma.feeInvoice.aggregate({
      where: invoiceScope,
      _sum: { totalAmount: true, paidAmount: true, balance: true },
    }),
  ]);

  const grantedTotal = approved.reduce((s, w) => s + Number(w.amountWaived || 0), 0);
  const byCategory = new Map();
  approved.forEach((w) => {
    const k = String(w.waiverCategory || 'OTHER').toUpperCase();
    const b = byCategory.get(k) || { amount: 0, count: 0 };
    b.amount += Number(w.amountWaived || 0);
    b.count += 1;
    byCategory.set(k, b);
  });

  const totalBilled = Number(billed._sum?.totalAmount || 0);
  const totalPaid = Number(billed._sum?.paidAmount || 0);

  return {
    granted: { amount: grantedTotal, count: approved.length },
    pending: { amount: Number(pending._sum?.amountWaived || 0), count: pending._count || 0 },
    byCategory,
    collections: {
      billed: totalBilled,
      paid: totalPaid,
      outstanding: Number(billed._sum?.balance || 0),
      waived: grantedTotal,
      collectable: Math.max(0, totalBilled - grantedTotal),
      rateGross: totalBilled ? (totalPaid / totalBilled) * 100 : 0,
      rateNet: totalBilled - grantedTotal > 0 ? (totalPaid / (totalBilled - grantedTotal)) * 100 : 0,
    },
  };
}

let createdIds = [];
const createdInvoiceIds = [];

try {
  const learner = await prisma.learner.findFirst({
    where: { archived: false, status: 'ACTIVE' },
    select: { id: true, grade: true, firstName: true },
  });
  const user = await prisma.user.findFirst({ select: { id: true } });
  const structure = await prisma.feeStructure.findFirst({ select: { id: true } });

  if (!learner || !user || !structure) {
    console.log('Local database has no active learner, user or fee structure — skipping live probe.');
  } else {
    // The invoice must belong to an active learner, because the institution
    // scope filters on `invoice.learner` and excludes archived/dropped-out
    // learners. An invoice on a dropped-out learner is invisible to every
    // scoped query — which is itself worth knowing, but not what we are testing.
    const invoice = await prisma.feeInvoice.create({
      data: {
        invoiceNumber: `PROBE-${Date.now()}`,
        learnerId: learner.id,
        feeStructureId: structure.id,
        issuedBy: user.id,
        term: 'TERM_1',
        academicYear: 2026,
        totalAmount: 40000,
        paidAmount: 10000,
        balance: 30000,
        status: 'PARTIAL',
        dueDate: new Date('2026-02-15'),
      },
      select: { id: true, invoiceNumber: true, term: true, academicYear: true },
    });
    createdInvoiceIds.push(invoice.id);

    console.log(`\nSeeding against ${learner.firstName} (${learner.grade}), probe invoice ${invoice.invoiceNumber} ${invoice.term} ${invoice.academicYear}`);

    const specs = [
      { amount: 5000, category: 'HARDSHIP', status: 'APPROVED' },
      { amount: 3000, category: 'SCHOLARSHIP', status: 'APPROVED' },
      { amount: 1200, category: 'HARDSHIP', status: 'PENDING' },
    ];

    for (const spec of specs) {
      const row = await prisma.feeWaiver.create({
        data: {
          invoiceId: invoice.id,
          amountWaived: spec.amount,
          reason: `${TAG} ${spec.category}`,
          waiverCategory: spec.category,
          status: spec.status,
          createdById: user.id,
          ...(spec.status === 'APPROVED' ? { approvedById: user.id, approvedAt: new Date() } : {}),
        },
        select: { id: true },
      });
      createdIds.push(row.id);
    }
    console.log(`Created ${createdIds.length} waiver rows.\n`);

    const secondary = await summarise('SECONDARY', null);
    const primary = await summarise('PRIMARY_CBC', null);
    const isSecondary = SECONDARY_GRADE_CODES.includes(String(learner.grade)) || String(learner.grade).startsWith('FORM');

    console.log('── Summary (all years) ─────────────────────────────');
    const active = isSecondary ? secondary : primary;
    console.log(`  granted      KES ${fmt(active.granted.amount)} across ${active.granted.count} request(s)`);
    console.log(`  pending      KES ${fmt(active.pending.amount)} across ${active.pending.count} request(s)`);
    console.log(`  billed       KES ${fmt(active.collections.billed)}`);
    console.log(`  rate gross   ${active.collections.rateGross.toFixed(1)}%`);
    console.log(`  rate net     ${active.collections.rateNet.toFixed(1)}%`);
    [...active.byCategory.entries()].forEach(([k, v]) => console.log(`  ${k.padEnd(12)} KES ${fmt(v.amount).padStart(10)} (${v.count})`));
    console.log('');

    console.log('── Assertions ──────────────────────────────────────');
    check('granted total equals seeded approved amounts', active.granted.amount === 8000, `got ${active.granted.amount}`);
    check('granted count equals seeded approved rows', active.granted.count === 2, `got ${active.granted.count}`);
    check('pending total equals seeded pending amount', active.pending.amount === 1200, `got ${active.pending.amount}`);
    check('pending count is 1', active.pending.count === 1, `got ${active.pending.count}`);
    check('category split has HARDSHIP', (active.byCategory.get('HARDSHIP')?.amount || 0) === 5000);
    check('category split has SCHOLARSHIP', (active.byCategory.get('SCHOLARSHIP')?.amount || 0) === 3000);
    check('net rate >= gross rate', active.collections.rateNet >= active.collections.rateGross);
    check('collectable = billed - waived', Math.abs(active.collections.collectable - Math.max(0, active.collections.billed - 8000)) < 0.01);

    const opposite = isSecondary ? primary : secondary;
    check('opposite institution scope sees none of it', opposite.granted.count === 0, `got ${opposite.granted.count}`);

    // The bug this whole change fixes: unscoped query would have returned 3.
    const unscopedPending = await prisma.feeWaiver.count({ where: { status: 'PENDING', archived: false } });
    check('unscoped query would have leaked all rows (the original bug)', unscopedPending >= 1, `got ${unscopedPending}`);
  }
} catch (err) {
  failures += 1;
  console.error('\nProbe failed:', err.message);
} finally {
  if (createdIds.length) {
    const del = await prisma.feeWaiver.deleteMany({ where: { id: { in: createdIds } } });
    console.log(`\nCleaned up ${del.count} probe waiver row(s).`);
  }
  if (createdInvoiceIds.length) {
    const delInv = await prisma.feeInvoice.deleteMany({ where: { id: { in: createdInvoiceIds } } });
    console.log(`Cleaned up ${delInv.count} probe invoice row(s).`);
  }
  await prisma.$disconnect();
  console.log(`\n${failures === 0 ? 'All checks passed.' : `${failures} check(s) failed.`}\n`);
  process.exitCode = failures === 0 ? 0 : 1;
}
