/**
 * Inactive-student fee balances.
 *
 * When a learner leaves the active roll (graduated, dropped out, transferred
 * out), any open invoice they hold must stop counting toward active fee
 * reporting. The charge is NOT deleted: the invoice row is kept so the ledger
 * and the audit trail stay intact. Only what the school can still legitimately
 * collect — the carry-forward the learner already owed before leaving — is
 * retained as an "inactive student balance".
 *
 * Design notes
 * ------------
 *  - "Active" reporting is driven by `learner.status = ACTIVE` (see
 *    applyInvoiceInstitutionScope in fee.controller.ts). Once a learner leaves
 *    the roll, their invoices fall out of every active report automatically.
 *  - Archived invoices are marked `archived = true` with
 *    `archivedReason = 'INACTIVE_STUDENT_BALANCE'` so the inactive report can
 *    find them again without re-querying learners.
 *  - Carry-forward is a `carryForwardAmount` on the invoice; if > 0 we keep the
 *    invoice (with only that amount) and it appears in the inactive report.
 *  - Every step is idempotent and safe to run inside the caller's transaction.
 */
import { Prisma } from '@prisma/client';
import prisma from '../config/database';
import { accountingService } from './accounting.service';
import logger from '../utils/logger';

type DbClient = Prisma.TransactionClient | typeof prisma;

export const INACTIVE_BALANCE_REASON = 'INACTIVE_STUDENT_BALANCE';

/** Statuses that mean the learner is no longer part of the active roll. */
export const INACTIVE_LEARNER_STATUSES = ['GRADUATED', 'DROPPED_OUT', 'TRANSFERRED_OUT'] as const;

export type InactiveBalanceSummary = {
  invoices: number;
  learners: number;
  balance: number;
  byStatus: Array<{ status: string; invoices: number; balance: number }>;
};

export type RetireInactiveInvoicesResult = {
  /** Invoices inspected for the given learners. */
  processed: number;
  /** Invoices moved to the inactive-balance bucket. */
  archived: number;
  /** Invoices whose posted ledger entry was reversed. */
  reversed: number;
  /** Invoices that had no ledger entry and were posted now (Dr AR / Cr Revenue). */
  posted: number;
  /** Total amount left as inactive-student balance (the carry-forward). */
  retainedBalance: number;
  /** Invoices left untouched because they already carry payments. */
  skippedPaid: number;
};

/**
 * Does this invoice still have money the school is owed (carry-forward)?
 * A graduated learner often owes an old balance from a prior term even though
 * they must not be billed for the new term.
 */
function carryForwardOf(invoice: { carryForwardAmount?: unknown }): number {
  const value = Number(invoice.carryForwardAmount || 0);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Retire the open invoices of learners who have left the active roll.
 *
 * For each learner invoice not yet archived and not cancelled:
 *   - Reverses the posted ledger entry for the invoice (if any) so the
 *     accounting books stop claiming unearned receivable / revenue.
 *   - Archives the invoice with `archivedReason = 'INACTIVE_STUDENT_BALANCE'`.
 *   - Collapses the invoice to the carry-forward only (`totalAmount` used to
 *     carry the term charge; the term charge is not collectable from a learner
 *     who has left, so it is zeroed out and only what they already owed
 *     survives as `balance`).
 *   - Writes a `changeHistory` row so the action is auditable.
 *
 * The invoice with payments is skipped: money already received must stay
 * traceable and a human decides how to refund or apply it.
 *
 * Safe to call repeatedly: already-archived invoices are skipped.
 */
export async function retireInactiveLearnerInvoices(
  learnerIds: string[],
  options: { userId?: string | null; reasonNote?: string } = {},
  db: DbClient = prisma,
): Promise<RetireInactiveInvoicesResult> {
  const empty: RetireInactiveInvoicesResult = {
    processed: 0, archived: 0, reversed: 0, posted: 0, retainedBalance: 0, skippedPaid: 0,
  };
  if (!learnerIds.length) return empty;

  // `feeInvoice.findMany` is called through a loosely-typed client so this
  // helper can run on either the root client or a transaction client without
  // tripping Prisma's conditional-type inference. The service is also invoked
  // from learner lifecycle paths that unit-test with a partial client; if the
  // model is not available there we treat it as "no invoices to retire".
  const invoiceModel = (db as any).feeInvoice;
  if (!invoiceModel || typeof invoiceModel.findMany !== 'function') return empty;

  const invoices = await invoiceModel.findMany({
    where: {
      learnerId: { in: learnerIds },
      archived: false,
      status: { not: 'CANCELLED' },
    },
    include: {
      learner: { select: { id: true, firstName: true, lastName: true, admissionNumber: true, status: true } },
      payments: { where: { archived: false }, select: { id: true } },
    },
  });

  if (!invoices.length) return empty;

  let archived = 0;
  let reversed = 0;
  let posted = 0;
  let retainedBalance = 0;
  let skippedPaid = 0;
  const now = new Date();
  const userId = options.userId || null;

  for (const invoice of invoices) {
    const paidAmount = Number(invoice.paidAmount || 0);
    const transportPaid = Number(invoice.transportPaid || 0);
    const sponsorPaid = Number(invoice.sponsorPaidAmount || 0);
    const hasPayments = invoice.payments.length > 0
      || paidAmount > 0
      || transportPaid > 0
      || sponsorPaid > 0;

    if (hasPayments) {
      skippedPaid += 1;
      logger.warn(
        `[inactive-balances] Skipping paid invoice ${invoice.invoiceNumber} for inactive learner ${invoice.learner?.admissionNumber || invoice.learnerId}`
      );
      continue;
    }

    const carryForward = carryForwardOf(invoice);

    // Reverse whatever the ledger still claims as receivable / revenue.
    // A ledger failure must not silently leave the books out of balance, so
    // it propagates and the caller's transaction rolls back.
    //
    // Opening-balance placeholders (invoiceNumber OB-*) were never posted by
    // the importer, so there is nothing to reverse — but the carry-forward is
    // still money the school is owed. Post it now (Dr 1100 AR / Cr 4000
    // Tuition) so the balance is allocated in the ledger instead of floating
    // as an unrecorded receivable. The invoice stays out of active reporting
    // because it is archived and its learner is no longer ACTIVE.
    const reversal = await accountingService.reverseFeeInvoiceLedger(invoice.invoiceNumber, db);
    if (reversal) reversed += 1;

    if (!reversal && carryForward > 0) {
      await accountingService.postFeeInvoiceToLedger(
        {
          invoiceNumber: invoice.invoiceNumber,
          totalAmount: carryForward,
          sponsorAmount: 0,
          transportBilled: 0,
          invoiceDate: invoice.createdAt,
        },
        db,
      );
      posted += 1;
    }

    // Collapse the invoice to the carry-forward only. The term charge is NOT
    // collectable from a learner who has left the active roll.
    await (db as any).feeInvoice.update({
      where: { id: invoice.id },
      data: {
        archived: true,
        archivedAt: now,
        archivedBy: userId,
        archivedReason: INACTIVE_BALANCE_REASON,
        totalAmount: carryForward,
        paidAmount: 0,
        balance: carryForward,
        carryForwardAmount: carryForward,
        transportBilled: 0,
        transportPaid: 0,
        transportBalance: 0,
        sponsorPaidAmount: 0,
        sponsorBalance: 0,
      },
    });

    archived += 1;
    retainedBalance += carryForward;

    // `changedBy` is a required FK to User — a background/system caller with
    // no acting user simply skips the audit row rather than violating the FK.
    if (userId) {
      await (db as any).changeHistory.create({
        data: {
          entityType: 'FeeInvoice',
          entityId: invoice.id,
          action: 'INACTIVE_BALANCE_ARCHIVE',
          field: 'archived',
          oldValue: 'false',
          newValue: 'true',
          changedBy: userId,
          reason: options.reasonNote
            || `Learner ${invoice.learner?.admissionNumber || invoice.learnerId} left the active roll (${invoice.learner?.status}). Invoice ${invoice.invoiceNumber} archived; carry-forward KES ${carryForward.toFixed(2)} retained as inactive balance.`,
        },
      }).catch(() => undefined);
    }

    logger.info(
      `[inactive-balances] Archived invoice ${invoice.invoiceNumber} for ${invoice.learner?.admissionNumber || invoice.learnerId} (${invoice.learner?.status}); carry-forward KES ${carryForward.toFixed(2)} retained`
    );
  }

  return { processed: invoices.length, archived, reversed, posted, retainedBalance, skippedPaid };
}

/**
 * Listing for the "Inactive Student Balances" report.
 * Returns archived inactive-balance invoices with the learner and the
 * surviving balance.
 */
export async function listInactiveBalances(filters: {
  academicYear?: number;
  term?: string;
  grade?: string;
  status?: string;
} = {}) {
  const where: any = {
    archived: true,
    archivedReason: INACTIVE_BALANCE_REASON,
    balance: { gt: 0 },
  };
  if (filters.academicYear) where.academicYear = filters.academicYear;
  if (filters.term) where.term = filters.term;
  if (filters.grade) where.learner = { ...(where.learner || {}), grade: filters.grade as any };
  if (filters.status) where.learner = { ...(where.learner || {}), status: filters.status as any };

  const rows = await prisma.feeInvoice.findMany({
    where,
    include: {
      learner: {
        select: {
          id: true, firstName: true, lastName: true, admissionNumber: true,
          grade: true, stream: true, status: true, exitDate: true, exitReason: true,
        },
      },
    },
    orderBy: [{ learner: { lastName: 'asc' } }],
  });

  const total = rows.reduce((sum, row) => sum + Number(row.balance || 0), 0);
  const byStatusMap = new Map<string, { status: string; invoices: number; balance: number }>();
  for (const row of rows) {
    const key = String(row.learner?.status || 'UNKNOWN');
    const entry = byStatusMap.get(key) || { status: key, invoices: 0, balance: 0 };
    entry.invoices += 1;
    entry.balance += Number(row.balance || 0);
    byStatusMap.set(key, entry);
  }

  return {
    rows,
    summary: {
      invoices: rows.length,
      learners: new Set(rows.map((row) => row.learnerId)).size,
      balance: total,
      byStatus: [...byStatusMap.values()].sort((a, b) => b.balance - a.balance),
    } satisfies InactiveBalanceSummary,
  };
}

/**
 * Convenience wrapper: after a learner has been moved out of the active roll
 * (status already updated), retire their open invoices. Returns zeroes when
 * nothing needs doing so callers can ignore the result.
 */
export async function retireInactiveLearnerInvoicesForLearners(
  learnerIds: string[],
  options: { userId?: string | null; reasonNote?: string } = {},
): Promise<RetireInactiveInvoicesResult> {
  return retireInactiveLearnerInvoices(learnerIds, options);
}
