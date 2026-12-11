/**
 * Seed a realistic fee dataset so the Fee Management screens can be verified
 * end to end. Everything it creates is tagged with the marker below and can
 * be removed with `--clean`.
 *
 *   node prisma/seed-fee-management-demo.js
 *   node prisma/seed-fee-management-demo.js --clean
 */

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const MARKER = 'FEE-MGMT-DEMO';
const YEAR = 2026;

const SURNAMES = ['Otieno', 'Kamau', 'Wanjiru', 'Ochieng', 'Mutua', 'Achieng', 'Kimani', 'Njeri', 'Mburu', 'Atieno'];
const FIRST = ['Amina', 'Brian', 'Carla', 'Daniel', 'Esther', 'Felix', 'Grace', 'Hakim', 'Imani', 'Joseph'];

function money(n) { return new PrismaClient.Prisma.Decimal ? n : n; }

async function seed() {
  const structure = await prisma.feeStructure.findFirst({
    where: { academicYear: YEAR },
    select: { id: true, name: true, grade: true, term: true },
  });
  if (!structure) {
    console.error('No fee structure for', YEAR, '— run the fee structure seed first.');
    return;
  }

  const admin = await prisma.user.findFirst({
    where: { role: { in: ['ADMIN', 'SUPER_ADMIN', 'ACCOUNTANT'] } },
    select: { id: true },
  });
  const issuer = admin?.id || 'system';

  const grades = ['GRADE_1', 'GRADE_2', 'GRADE_3', 'GRADE_4', 'GRADE_5', 'GRADE_6', 'GRADE_7', 'GRADE_8'];
  const created = { learners: 0, invoices: 0, payments: 0, waivers: 0, configs: 0 };

  for (let i = 0; i < 12; i++) {
    const firstName = FIRST[i % FIRST.length];
    const lastName = SURNAMES[i % SURNAMES.length];
    const grade = grades[i % grades.length];

    const learner = await prisma.learner.create({
      data: {
        firstName,
        lastName,
        admissionNumber: `${MARKER}-${i + 1}`,
        grade,
        status: 'ACTIVE',
        archived: false,
        gender: i % 2 === 0 ? 'MALE' : 'FEMALE',
        admissionDate: new Date(`${YEAR}-01-10T00:00:00.000Z`),
        dateOfBirth: new Date(`${YEAR - 10}-03-15T00:00:00.000Z`),
      },
      select: { id: true },
    });
    created.learners++;

    // Four populations, one per bucket.
    const mode = i % 4; // 0 owing · 1 cleared · 2 overpaid · 3 sponsored/discounted

    const total = mode === 3 ? 24000 : 12000;
    const paid = mode === 0 ? 4000 : mode === 1 ? total : mode === 2 ? total + 3500 : total;
    const balance = total - paid;

    const invoice = await prisma.feeInvoice.create({
      data: {
        invoiceNumber: `${MARKER}-INV-${i + 1}`,
        learnerId: learner.id,
        feeStructureId: structure.id,
        term: structure.term,
        academicYear: YEAR,
        dueDate: new Date(`${YEAR}-03-31T00:00:00.000Z`),
        totalAmount: total,
        paidAmount: paid,
        balance,
        status: mode === 1 ? 'PAID' : mode === 2 ? 'OVERPAID' : mode === 3 ? 'WAIVED' : 'PARTIAL',
        issuedBy: issuer,
        archived: false,
      },
      select: { id: true },
    });
    created.invoices++;

    if (paid > 0) {
      await prisma.feePayment.create({
        data: {
          receiptNumber: `${MARKER}-RCP-${i + 1}`,
          invoiceId: invoice.id,
          amount: paid,
          paymentMethod: ['MPESA', 'CASH', 'BANK_TRANSFER'][i % 3],
          paymentDate: new Date(`${YEAR}-02-${String(10 + (i % 18)).padStart(2, '0')}T09:00:00.000Z`),
          referenceNumber: `MPESA-${MARKER}-${i + 1}`,
          recordedBy: issuer,
          archived: false,
        },
      });
      created.payments++;
    }

    if (mode === 3) {
      await prisma.learnerFeeConfiguration.create({
        data: {
          learnerId: learner.id,
          name: `${MARKER} Scholarship`,
          status: 'APPROVED',
          startTerm: structure.term,
          startAcademicYear: YEAR,
          fullExemption: false,
          scholarshipType: i % 8 === 3 ? 'PARTIAL_AMOUNT' : 'HALF',
          scholarshipAmount: i % 8 === 3 ? 12000 : null,
          sponsorName: i % 8 === 3 ? 'Mwalimu Sunrise Trust' : null,
          reason: 'Needs-based support',
          notes: 'Demo record',
          adjustments: {},
          createdById: issuer,
          approvedById: issuer,
          approvedAt: new Date(),
        },
      });
      created.configs++;
    }

    if (mode === 0 && i === 0) {
      await prisma.feeWaiver.create({
        data: {
          invoiceId: invoice.id,
          amountWaived: 2000,
          reason: 'Bursary award — partial fee remission',
          waiverCategory: 'BURSARY',
          status: 'PENDING',
          createdById: issuer,
          archived: false,
        },
      });
      created.waivers++;
    }
  }

  console.log('Seeded:', JSON.stringify(created));
  console.log('Marker:', MARKER);
}

async function clean() {
  const invoices = await prisma.feeInvoice.findMany({
    where: { invoiceNumber: { startsWith: MARKER } },
    select: { id: true, learnerId: true },
  });
  const invoiceIds = invoices.map((i) => i.id);
  const learnerIds = [...new Set(invoices.map((i) => i.learnerId))];

  const removedPayments = await prisma.feePayment.deleteMany({
    where: { receiptNumber: { startsWith: MARKER } },
  });
  const removedWaivers = await prisma.feeWaiver.deleteMany({
    where: { invoice: { invoiceNumber: { startsWith: MARKER } } },
  });
  const removedConfigs = await prisma.learnerFeeConfiguration.deleteMany({
    where: { learnerId: { in: learnerIds }, name: { startsWith: MARKER } },
  });
  const removedInvoices = await prisma.feeInvoice.deleteMany({
    where: { id: { in: invoiceIds } },
  });
  const removedLearners = await prisma.learner.deleteMany({
    where: { admissionNumber: { startsWith: MARKER } },
  });

  console.log('Cleaned:', JSON.stringify({
    payments: removedPayments.count,
    waivers: removedWaivers.count,
    configs: removedConfigs.count,
    invoices: removedInvoices.count,
    learners: removedLearners.count,
  }));
}

(async () => {
  try {
    if (process.argv.includes('--clean')) {
      await clean();
    } else {
      await seed();
    }
  } catch (err) {
    console.error('Failed:', err.message);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
})();
