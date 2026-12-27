/**
 * Archive the balance importer's SOURCE-period history rows that were written
 * onto the active fee roll.
 *
 * Context
 * -------
 * POST /api/bulk/fees/upload-balances writes, per learner, the balance as the
 * old system reported it as a SOURCE-period invoice (`OB-<srcYear>-T<n>-<ADM>`,
 * e.g. 2026 TERM_3) and the carried balance again as the TARGET-period B/F
 * placeholder (`OB-2027-T1-<ADM>`). Until this fix the source row was written
 * ACTIVE, so fee reports counted each learner's brought-forward balance twice
 * (Zawadi: 103 learners → 206 invoices, 551,050 KES → 1,102,100 outstanding).
 *
 * New imports archive the source row at write time
 * (archivedReason = OPENING_BALANCE_SOURCE). Schools that imported BEFORE that
 * fix still carry the active source rows; this script stamps them archived so
 * they leave the active fee roll exactly as a fresh import would.
 *
 * What this does
 * --------------
 * Finds active invoices whose invoiceNumber is an opening-balance source row
 * (`OB-<year>-T<n>-<ADM>`) that has a sibling B/F placeholder for the SAME
 * learner in a LATER period (the target placeholder that carries the balance).
 * A row without such a placeholder is left alone — it might be a learner whose
 * target period was never imported — and reported for review.
 *
 * For each candidate (after the guard):
 *   - archived = true, archivedAt = now, archivedBy, archivedReason =
 *     OPENING_BALANCE_SOURCE
 *   - writes a ChangeHistory row when --actor <userId> is supplied
 *   - the invoice's amounts are NOT changed — it is history only
 *
 * No invoice is deleted and no ledger entry is touched (the importer never
 * posted these rows to the ledger).
 *
 * Usage
 * -----
 *   npx tsx scripts/archive-opening-balance-sources.ts \
 *     [--year 2026] [--term TERM_3] [--adm 10-27] [--actor <userId>]
 *     [--dry-run] [--yes]
 *
 * Without --year/--term every opening-balance source row is considered.
 * Defaults: dry-run (pass --yes to write).
 * Safe to re-run: rows already archived are ignored.
 */
import fs from 'fs';
import path from 'path';
import prisma from '../src/config/database';
import { isOpeningBalancePlaceholder, OPENING_BALANCE_SOURCE_REASON } from '../src/routes/bulk/fees.bulk';

const TERM_ORDER: Record<string, number> = { TERM_1: 1, TERM_2: 2, TERM_3: 3 };

type Args = {
  year?: number;
  term?: string;
  adm?: { from: number; to: number };
  actor?: string;
  dryRun: boolean;
};

function parseArgs(argv: string[]): Args {
  const get = (name: string) => {
    const eq = argv.find((a) => a.startsWith(`--${name}=`));
    if (eq) return eq.slice(name.length + 3);
    const idx = argv.indexOf(`--${name}`);
    return idx >= 0 ? argv[idx + 1] : undefined;
  };
  const yearRaw = get('year');
  const year = yearRaw === undefined ? undefined : Number(yearRaw);
  if (year !== undefined && !Number.isInteger(year)) {
    throw new Error('--year must be an integer academic year, e.g. --year 2026');
  }
  const termRaw = get('term');
  const term = termRaw ? String(termRaw).toUpperCase() : undefined;
  if (term && !(term in TERM_ORDER)) {
    throw new Error('--term must be TERM_1, TERM_2 or TERM_3');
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
    dryRun: !argv.includes('--yes') || argv.includes('--dry-run'),
  };
}

const round2 = (v: unknown) => Number(Number(v || 0).toFixed(2));

/** `OB-<year>-T<n>-<ADM>` → { year, term, adm } or null when not an OB number. */
function parseOpeningInvoiceNumber(invoiceNumber: string | null | undefined) {
  const m = String(invoiceNumber || '').match(/^OB-(\d{4})-T([123])-(.+)$/);
  if (!m) return null;
  return { year: Number(m[1]), term: `TERM_${m[2]}`, adm: m[3].toUpperCase() };
}

function admInRange(admissionNumber: string | null | undefined, range?: Args['adm']): boolean {
  if (!range) return true;
  const digits = String(admissionNumber || '').replace(/\D/g, '');
  if (!digits) return false;
  const n = Number(digits);
  return n >= range.from && n <= range.to;
}

type Row = {
  id: string;
  invoiceNumber: string | null;
  learnerId: string;
  term: string;
  academicYear: number;
  // Prisma decimals — read through round2() rather than assuming a number.
  totalAmount: unknown;
  paidAmount: unknown;
  balance: unknown;
  archived: boolean;
  learner?: { admissionNumber: string | null; firstName: string | null; lastName: string | null } | null;
};

async function run() {
  const args = parseArgs(process.argv.slice(2));

  console.log(
    `Archive opening-balance SOURCE history rows → archivedReason=${OPENING_BALANCE_SOURCE_REASON} ` +
    `(${args.year ?? 'all years'} ${args.term ?? 'all terms'}${args.adm ? `, adm ${args.adm.from}-${args.adm.to}` : ''}, ` +
    `${args.dryRun ? 'DRY RUN — nothing written' : 'WRITE'})`,
  );

  const allOpeningRows: Row[] = await prisma.feeInvoice.findMany({
    where: { invoiceNumber: { startsWith: 'OB-' } },
    select: {
      id: true,
      invoiceNumber: true,
      learnerId: true,
      term: true,
      academicYear: true,
      totalAmount: true,
      paidAmount: true,
      balance: true,
      archived: true,
      archivedReason: true,
      learner: { select: { admissionNumber: true, firstName: true, lastName: true } },
    },
    orderBy: { invoiceNumber: 'asc' },
  });

  // Only opening-balance row numbers count. A priced term invoice that happens
  // to start with "OB-" (a custom number a user typed) must never be treated
  // as a source history row and archived.
  const openingRows = allOpeningRows.filter((r) => parseOpeningInvoiceNumber(r.invoiceNumber));

  const byLearner = new Map<string, Row[]>();
  for (const row of openingRows) {
    const list = byLearner.get(row.learnerId) || [];
    list.push(row);
    byLearner.set(row.learnerId, list);
  }

  const inScope = (inv: Row) =>
    (args.year === undefined || inv.academicYear === args.year) &&
    (args.term === undefined || inv.term === args.term);

  const candidates: Array<{ invoice: Row; placeholder: Row }> = [];
  const alreadyArchived: Row[] = [];
  const noPlaceholder: Row[] = [];
  const needsReview: Row[] = [];
  const needsReviewReason = new Map<string, string>();
  const placeholderTaken = new Map<string, Row>();

  // Walk learners oldest period first so the source row that feeds a
  // placeholder is the nearest earlier period — not an even older row that
  // happens to come first alphabetically.
  const periodRank = (inv: Row) => (inv.academicYear || 0) * 10 + (TERM_ORDER[inv.term] || 0);
  const ordered = [...openingRows].sort((a, b) => periodRank(a) - periodRank(b));

  for (const inv of ordered) {
    if (!inScope(inv)) continue;
    if (!admInRange(inv.learner?.admissionNumber, args.adm)) continue;
    if (inv.archived) {
      alreadyArchived.push(inv);
      continue;
    }
    // A sibling B/F placeholder for the same learner in a LATER period is what
    // the source row was written alongside. Without it the row is the only
    // record of the balance — leave it on the active roll for a human.
    const isPlaceholder = (s: Row) => {
      if (s.archived) return false;
      // Only a B/F-only placeholder is a successor. A priced term invoice
      // (even one whose custom number starts with "OB-") is not.
      if (!parseOpeningInvoiceNumber(s.invoiceNumber)) return false;
      // Nothing paid and no priced term fee — either the imported B/F or a
      // zero-balance close.
      if (Number(s.paidAmount || 0) !== 0) return false;
      return isOpeningBalancePlaceholder({ ...s, carryForwardAmount: s.totalAmount });
    };
    // Rows that have already been left alone (no placeholder, or ambiguous)
    // are never themselves promoted to placeholder for an older row.
    const leftAloneIds = new Set([...noPlaceholder, ...needsReview].map((r) => r.id));
    const siblings = byLearner.get(inv.learnerId) || [];
    const placeholder = siblings
      .filter((s) => {
        if (s.id === inv.id) return false;
        if (leftAloneIds.has(s.id)) return false;
        const later =
          s.academicYear > inv.academicYear ||
          (s.academicYear === inv.academicYear && (TERM_ORDER[s.term] || 0) > (TERM_ORDER[inv.term] || 0));
        return later && isPlaceholder(s);
      })
      .sort((a, b) => periodRank(a) - periodRank(b))[0];
    if (!placeholder) {
      noPlaceholder.push(inv);
      continue;
    }
    // One placeholder must map to exactly one source row. If a learner has two
    // candidate source rows feeding the same placeholder (e.g. a same-year
    // pair written with allowSameYearSource), leave both for a human instead of
    // guessing which one the placeholder supersedes. Rows that have already
    // been left alone must not be treated as placeholders either.
    const owner = placeholderTaken.get(placeholder.id);
    if (owner && owner.id !== inv.id) {
      const reason = `placeholder ${placeholder.invoiceNumber} is fed by more than one opening-balance row`;
      needsReview.push(inv);
      needsReviewReason.set(inv.id, reason);
      needsReview.push(owner);
      needsReviewReason.set(owner.id, reason);
      // The earlier row was already queued as a candidate before the conflict
      // was noticed — pull it back out so it is not archived after all.
      for (let i = candidates.length - 1; i >= 0; i--) {
        if (candidates[i].invoice.id === owner.id) candidates.splice(i, 1);
      }
      // Neither row may be handed to a later row as a placeholder either.
      placeholderTaken.set(placeholder.id, inv);
      continue;
    }
    placeholderTaken.set(placeholder.id, inv);
    candidates.push({ invoice: inv, placeholder });
  }

  // A row that became ambiguous must not be archived; it may have been pushed
  // as a candidate before the conflict was noticed.
  const ambiguousIds = new Set(needsReview.map((r) => r.id));
  for (let i = candidates.length - 1; i >= 0; i--) {
    if (ambiguousIds.has(candidates[i].invoice.id)) candidates.splice(i, 1);
  }

  console.log(`${openingRows.length} opening-balance row(s) found; ${candidates.length} active source row(s) to archive.`);
  for (const c of candidates) {
    const inv = c.invoice;
    console.log(
      `  ${inv.invoiceNumber}  adm ${inv.learner?.admissionNumber} ${inv.learner?.firstName || ''} ${inv.learner?.lastName || ''}` +
      `  total ${round2(inv.totalAmount)} bal ${round2(inv.balance)}` +
      `  → placeholder ${c.placeholder.invoiceNumber} (total ${round2(c.placeholder.totalAmount)})`,
    );
  }
  if (alreadyArchived.length) {
    console.log(`\nAlready archived (skipped): ${alreadyArchived.length}`);
  }
  if (noPlaceholder.length) {
    console.log(`\nLeft on the active roll (no later B/F placeholder for the learner — review manually): ${noPlaceholder.length}`);
    for (const inv of noPlaceholder) {
      console.log(`  ${inv.invoiceNumber}  adm ${inv.learner?.admissionNumber}  total ${round2(inv.totalAmount)} bal ${round2(inv.balance)}`);
    }
  }
  // Ambiguous rows are never archived: if two opening-balance rows could feed
  // the same placeholder, archiving the wrong one would drop a real balance.
  if (needsReview.length) {
    console.log(`\nLeft on the active roll (ambiguous — more than one opening-balance row feeds the same placeholder — review manually): ${needsReview.length}`);
    for (const inv of needsReview) {
      console.log(
        `  ${inv.invoiceNumber}  adm ${inv.learner?.admissionNumber} ${inv.learner?.firstName || ''} ${inv.learner?.lastName || ''}` +
        `  total ${round2(inv.totalAmount)} bal ${round2(inv.balance)}` +
        `  (${needsReviewReason.get(inv.id) || 'conflict'})`,
      );
    }
  }

  if (!candidates.length) {
    console.log('\nNothing to do.');
    return;
  }
  if (args.dryRun) {
    console.log('\nDry run — nothing written. Re-run with --yes to apply.');
    return;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(path.resolve(__dirname, '..'), 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, `ob-sources-${args.year ?? 'all'}-${args.term ?? 'all'}-${stamp}.json`);
  fs.writeFileSync(backupPath, JSON.stringify(candidates, null, 2));
  console.log(`\nBackup written: ${backupPath}`);

  let archivedCount = 0;
  let skipped = 0;

  for (const c of candidates) {
    const inv = c.invoice;
    try {
      const now = new Date();
      const claimed = await prisma.feeInvoice.updateMany({
        where: { id: inv.id, archived: false },
        data: {
          archived: true,
          archivedAt: now,
          archivedBy: args.actor || null,
          archivedReason: OPENING_BALANCE_SOURCE_REASON,
        },
      });
      if (claimed.count === 0) {
        skipped += 1;
        console.log(`  · ${inv.invoiceNumber} skipped (already archived)`);
        continue;
      }
      archivedCount += 1;

      if (args.actor) {
        await prisma.changeHistory.create({
          data: {
            entityType: 'FeeInvoice',
            entityId: inv.id,
            action: 'OPENING_BALANCE_SOURCE_ARCHIVED',
            field: 'archived',
            oldValue: 'false',
            newValue: 'true',
            changedBy: args.actor,
            reason:
              `Source-period history row of the balance import archived so the B/F placeholder ` +
              `${c.placeholder.invoiceNumber} is the single point of truth (was counted twice in fee reports).`,
          },
        }).catch((err: any) => {
          console.warn(`  ! ${inv.invoiceNumber} archived, but ChangeHistory row not written: ${err?.message || err}`);
        });
      }
      console.log(`  ✓ ${inv.invoiceNumber}  archived (placeholder ${c.placeholder.invoiceNumber})`);
    } catch (err: any) {
      console.error(`  ✗ ${inv.invoiceNumber} failed: ${err?.message || err}`);
      console.error('    Stopping. Earlier rows stay archived; the backup is at ' + backupPath);
      process.exitCode = 1;
      return;
    }
  }

  console.log(
    `\nDone. archived=${archivedCount} skipped=${skipped} leftActive=${noPlaceholder.length} needsReview=${needsReview.length}`,
  );
}

run()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
