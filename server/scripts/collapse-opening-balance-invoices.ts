/**
 * One-off: collapse opening-balance invoices that were auto-billed back into
 * B/F-only placeholders.
 *
 * Context
 * -------
 * Between 2026-12-10 (8623b2b2) and the placeholder release, importing fee
 * balances wrote the target-period invoice with the term fee already priced
 * on top of the brought-forward balance (totalAmount = term fee + carried).
 * Schools that only wanted the imported B/F recorded asked for those invoices
 * to go back to "Balance B/F" until they run bulk invoicing themselves.
 *
 * What this does
 * --------------
 * For every active, unpaid invoice of the given period whose total exceeds its
 * carried-forward balance (i.e. it carries a term fee on top of the B/F):
 *   1. records the before/after in a JSON backup file,
 *   2. removes any posted ledger effect of the current total via a reversal
 *      entry (the invoice keeps only the B/F, which was never recognised as
 *      this term's revenue),
 *   3. rewrites the invoice in place so totalAmount = balance =
 *      carryForwardAmount = studentAmount = grossAmount = B/F,
 *      transport = sponsor = adjustment = 0, status PENDING (or PAID for 0),
 *   4. writes a ChangeHistory row when --actor <userId> is supplied.
 *
 * Invoices with any payment, waiver or sponsor paid are never touched — a
 * human decides those.
 *
 * Usage
 * -----
 *   npx tsx scripts/collapse-opening-balance-invoices.ts \
 *     --year 2027 --term TERM_1 [--adm 10-27] \
 *     [--actor <userId>] [--ledger=reverse|keep] [--dry-run] [--yes]
 *
 * Defaults: ledger=reverse, dry-run (pass --yes to write).
 * Safe to re-run: invoices already in placeholder shape are skipped.
 */
import fs from 'fs';
import path from 'path';
import prisma from '../src/config/database';
import { accountingService } from '../src/services/accounting.service';
import { isOpeningBalancePlaceholder } from '../src/routes/bulk/fees.bulk';

type Args = {
  year: number;
  term: string;
  adm?: { from: number; to: number };
  actor?: string;
  ledger: 'reverse' | 'keep';
  dryRun: boolean;
};

function parseArgs(argv: string[]): Args {
  const get = (name: string) => {
    const eq = argv.find((a) => a.startsWith(`--${name}=`));
    if (eq) return eq.slice(name.length + 3);
    const idx = argv.indexOf(`--${name}`);
    return idx >= 0 ? argv[idx + 1] : undefined;
  };
  const year = Number(get('year'));
  const term = String(get('term') || '').toUpperCase();
  if (!Number.isInteger(year) || !['TERM_1', 'TERM_2', 'TERM_3'].includes(term)) {
    throw new Error('Usage: --year <academicYear> --term TERM_1|TERM_2|TERM_3 [--adm 10-27] [--actor <userId>] [--ledger=reverse|keep] [--dry-run] [--yes]');
  }
  const admRaw = get('adm');
  let adm: Args['adm'];
  if (admRaw) {
    const single = String(admRaw).match(/^\s*(\d+)\s*$/);
    const range = String(admRaw).match(/^\s*(\d+)\s*[-–]\s*(\d+)\s*$/);
    if (range) adm = { from: Number(range[1]), to: Number(range[2]) };
    else if (single) adm = { from: Number(single[1]), to: Number(single[1]) };
    else throw new Error(`--adm expects a range like 10-27 or a single number, got "${admRaw}"`);
  }
  return {
    year,
    term,
    adm,
    actor: get('actor'),
    ledger: (get('ledger') as Args['ledger']) || 'reverse',
    dryRun: !argv.includes('--yes') || argv.includes('--dry-run'),
  };
}

const round2 = (v: unknown) => Number(Number(v || 0).toFixed(2));

function admInRange(admissionNumber: string | null | undefined, range?: Args['adm']): boolean {
  if (!range) return true;
  const digits = String(admissionNumber || '').replace(/\D/g, '');
  if (!digits) return false;
  const n = Number(digits);
  return n >= range.from && n <= range.to;
}

/**
 * Why this invoice qualifies for collapse, or null when it must be left alone.
 * Only invoices that carry a term fee ON TOP OF the carry-forward qualify:
 * what the placeholder should hold is exactly `carryForwardAmount`.
 */
function collapseReason(invoice: any): string | null {
  const carried = round2(invoice.carryForwardAmount);
  const total = round2(invoice.totalAmount);
  const sponsor = round2(invoice.sponsorAmount);
  const transport = round2(invoice.transportBilled);
  const student = invoice.studentAmount == null ? null : round2(invoice.studentAmount);

  if (isOpeningBalancePlaceholder(invoice)) return null;
  if (Number(invoice.paidAmount || 0) !== 0) return null;
  if (Number(invoice.sponsorPaidAmount || 0) !== 0) return null;
  if (Number(invoice.transportPaid || 0) !== 0) return null;

  // Anything that ever had a real term fee has total (or student amount) at or
  // above the carried balance. Only collapse when the term portion is > 0.
  const termPortion = round2(total - carried);
  if (termPortion <= 0.01) return null;
  return `carries a term fee of KES ${termPortion.toFixed(2)} on top of B/F KES ${carried.toFixed(2)}` +
    (sponsor ? ` (sponsor ${sponsor.toFixed(2)})` : '') +
    (transport ? ` (transport ${transport.toFixed(2)})` : '') +
    (student !== null ? ` (student ${student.toFixed(2)})` : '');
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  const term = args.term as any;

  console.log(
    `Collapse opening-balance invoices → B/F-only placeholders ` +
    `(${args.year} ${args.term}${args.adm ? `, adm ${args.adm.from}-${args.adm.to}` : ''}, ledger=${args.ledger}, ` +
    `${args.dryRun ? 'DRY RUN — nothing written' : 'WRITE'})`,
  );

  const invoices = await prisma.feeInvoice.findMany({
    where: {
      academicYear: args.year,
      term,
      archived: false,
      status: { not: 'CANCELLED' as any },
    },
    include: {
      learner: { select: { id: true, admissionNumber: true, firstName: true, lastName: true } },
      payments: { where: { archived: false }, select: { id: true } },
      waivers: { where: { archived: false }, select: { id: true, status: true, amountWaived: true } },
    },
    orderBy: { invoiceNumber: 'asc' },
  });

  const scoped = invoices.filter((inv) => admInRange(inv.learner?.admissionNumber, args.adm));
  console.log(`${invoices.length} active invoice(s) found; ${scoped.length} inside the requested admission range.`);

  const candidates: Array<{ invoice: any; reason: string; target: any }> = [];
  const skippedPaid: any[] = [];
  const skippedWaived: any[] = [];

  for (const invoice of scoped) {
    const reason = collapseReason(invoice);
    if (!reason) continue;
    const hasPayments = invoice.payments.length > 0;
    const hasWaivers = invoice.waivers.length > 0;
    if (hasPayments) { skippedPaid.push(invoice); continue; }
    if (hasWaivers) { skippedWaived.push(invoice); continue; }

    const carried = Math.max(0, round2(invoice.carryForwardAmount));
    candidates.push({
      invoice,
      reason,
      target: {
        totalAmount: carried,
        paidAmount: 0,
        balance: carried,
        carryForwardAmount: carried,
        studentAmount: carried,
        grossAmount: carried,
        adjustmentAmount: 0,
        sponsorAmount: 0,
        sponsorPaidAmount: 0,
        sponsorBalance: 0,
        transportBilled: 0,
        transportPaid: 0,
        transportBalance: 0,
        status: carried > 0 ? 'PENDING' : 'PAID',
      },
    });
  }

  console.log(`\nCandidates: ${candidates.length}`);
  for (const c of candidates) {
    const inv = c.invoice;
    console.log(
      `  ${inv.invoiceNumber}  adm ${inv.learner?.admissionNumber} ${inv.learner?.firstName || ''} ${inv.learner?.lastName || ''}` +
      `  total ${round2(inv.totalAmount)} → ${c.target.totalAmount}  (${c.reason})`,
    );
  }
  if (skippedPaid.length) {
    console.log(`\nSkipped (has payments — handle manually): ${skippedPaid.length}`);
    for (const inv of skippedPaid) console.log(`  ${inv.invoiceNumber}  adm ${inv.learner?.admissionNumber}  paid ${round2(inv.paidAmount)}`);
  }
  if (skippedWaived.length) {
    console.log(`\nSkipped (has waivers — handle manually): ${skippedWaived.length}`);
    for (const inv of skippedWaived) console.log(`  ${inv.invoiceNumber}  adm ${inv.learner?.admissionNumber}`);
  }

  if (!candidates.length) {
    console.log('\nNothing to do.');
    return;
  }
  if (args.dryRun) {
    console.log('\nDry run — nothing written. Re-run with --yes to apply.');
    return;
  }

  if (args.ledger === 'reverse') {
    try {
      await accountingService.ensureDefaultAccountingSetup();
    } catch (e) {
      console.warn('ensureDefaultAccountingSetup failed; ledger reversals may fail:', e);
    }
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(path.resolve(__dirname, '..'), 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, `ob-collapse-${args.year}-${args.term}-${stamp}.json`);
  const backup = candidates.map((c) => ({ before: c.invoice, target: c.target, reason: c.reason }));
  fs.writeFileSync(backupPath, JSON.stringify(backup, null, 2));
  console.log(`\nBackup written: ${backupPath}`);

  let compacted = 0;
  let reversed = 0;
  let skippedBecauseConverted = 0;

  for (const c of candidates) {
    const inv = c.invoice;
    try {
      const outcome = await prisma.$transaction(async (tx: any) => {
        // Re-read inside the lock: someone may have paid or converted the
        // invoice since the scan above.
        const fresh = await tx.feeInvoice.findUnique({ where: { id: inv.id } });
        if (!fresh || fresh.archived || fresh.status === 'CANCELLED') return 'gone';
        if (isOpeningBalancePlaceholder(fresh)) return 'already';
        if (round2(fresh.paidAmount) !== 0 || round2(fresh.sponsorPaidAmount) !== 0 || round2(fresh.transportPaid) !== 0) return 'paid';
        const freshReason = collapseReason(fresh);
        if (!freshReason) return 'changed';
        const carried = Math.max(0, round2(fresh.carryForwardAmount));

        if (args.ledger === 'reverse') {
          await accountingService.reverseFeeInvoiceLedger(fresh.invoiceNumber, tx);
        }

        await tx.feeInvoice.update({
          where: { id: fresh.id },
          data: {
            totalAmount: carried,
            paidAmount: 0,
            balance: carried,
            carryForwardAmount: carried,
            studentAmount: carried,
            grossAmount: carried,
            adjustmentAmount: 0,
            sponsorAmount: 0,
            sponsorPaidAmount: 0,
            sponsorBalance: 0,
            transportBilled: 0,
            transportPaid: 0,
            transportBalance: 0,
            dueDate: fresh.dueDate,
            status: carried > 0 ? 'PENDING' : 'PAID',
            calculationSnapshot: null,
          },
        });

        if (args.actor) {
          await tx.changeHistory.create({
            data: {
              entityType: 'FeeInvoice',
              entityId: fresh.id,
              action: 'OPENING_BALANCE_PLACEHOLDER',
              field: 'totalAmount',
              oldValue: String(round2(fresh.totalAmount)),
              newValue: String(carried),
              changedBy: args.actor,
              reason: `Collapsed auto-billed invoice to B/F-only placeholder: ${freshReason}`,
            },
          }).catch(() => undefined);
        }
        return 'done';
      }, { isolationLevel: 'Serializable' });

      if (outcome === 'done') {
        compacted += 1;
        if (args.ledger === 'reverse') reversed += 1;
        console.log(`  ✓ ${inv.invoiceNumber}  total ${round2(inv.totalAmount)} → ${round2(inv.carryForwardAmount)}  (${c.reason})`);
      } else {
        if (outcome === 'changed' || outcome === 'paid' || outcome === 'gone') skippedBecauseConverted += 1;
        console.log(`  · ${inv.invoiceNumber} skipped (${outcome})`);
      }
    } catch (err: any) {
      console.error(`  ✗ ${inv.invoiceNumber} failed: ${err?.message || err}`);
      console.error('    Stopping. Earlier invoices stay collapsed; the backup is at ' + backupPath);
      process.exitCode = 1;
      return;
    }
  }

  console.log(
    `\nDone. collapsed=${compacted} ledgerReversed=${reversed} skipped=${skippedBecauseConverted} ` +
    `skippedPaid=${skippedPaid.length} skippedWaived=${skippedWaived.length}`,
  );
  console.log('Next: run `npm run audit:finance` to confirm C5 (balance = total − paid) holds.');
}

run()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
