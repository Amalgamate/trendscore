/**
 * One-off: retire the open invoices of learners who have left the active roll.
 *
 * Run against a school database after the inactive-student-balances release:
 *
 *   npx tsx scripts/retire-inactive-learner-invoices.ts
 *   npx tsx scripts/retire-inactive-learner-invoices.ts --dry-run
 *
 * Safe to re-run: already-archived invoices are skipped, and each invoice is
 * retired inside its own transaction so a ledger failure never half-applies.
 */
import prisma from '../src/config/database';
import { retireInactiveLearnerInvoices } from '../src/services/inactiveBalance.service';

const DRY_RUN = process.argv.includes('--dry-run');

async function run() {
  const learners = await prisma.learner.findMany({
    where: {
      status: { in: ['GRADUATED', 'DROPPED_OUT', 'TRANSFERRED_OUT'] },
      feeInvoices: { some: { archived: false, status: { not: 'CANCELLED' } } },
    },
    select: { id: true, admissionNumber: true, firstName: true, lastName: true, status: true },
    orderBy: { admissionNumber: 'asc' },
  });

  if (!learners.length) {
    console.log('No inactive learners with open invoices. Nothing to do.');
    return;
  }

  console.log(`${learners.length} inactive learner(s) with open invoices:`);
  for (const learner of learners) {
    console.log(`  ${learner.admissionNumber}  ${learner.firstName} ${learner.lastName}  (${learner.status})`);
  }

  if (DRY_RUN) {
    console.log('\nDry run — nothing written.');
    return;
  }

  let archived = 0;
  let reversed = 0;
  let retained = 0;
  let skipped = 0;

  for (const learner of learners) {
    const result = await prisma.$transaction((tx) =>
      retireInactiveLearnerInvoices([learner.id], { userId: null }, tx as any),
    );
    archived += result.archived;
    reversed += result.reversed;
    retained += result.retainedBalance;
    skipped += result.skippedPaid;
    console.log(
      `  ${learner.admissionNumber}: archived ${result.archived}, reversed ${result.reversed}, ` +
      `carry-forward retained KES ${result.retainedBalance.toFixed(2)}` +
      (result.skippedPaid ? `, skipped ${result.skippedPaid} paid` : ''),
    );
  }

  console.log(
    `\nDone. archived=${archived} reversed=${reversed} skippedPaid=${skipped} ` +
    `retainedBalance=KES ${retained.toFixed(2)}`,
  );
}

run()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
