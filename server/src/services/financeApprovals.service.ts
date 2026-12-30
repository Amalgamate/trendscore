/**
 * FinanceApprovals service
 *
 * One read model + one action surface for *every* finance approval queue.
 *
 * Historically each finance queue had its own screen and its own approve
 * endpoint, and none of them created an `ApprovalRequest`:
 *
 *   - Scholarship / fee configuration   LearnerFeeConfiguration.status = PENDING_APPROVAL
 *     → PATCH /fees/configurations/:id/approve         (learnerFeeConfigurationController)
 *   - Fee waiver                        FeeWaiver.status = PENDING
 *     → PATCH /fees/waivers/:id/approve                 (feeWaiverController)
 *   - Refund / payment reversal         Refund.status = PENDING
 *     → POST  /refunds/:id/approve                      (refundController → refundService)
 *   - Mark-paid review                  FeePayment with a mark-paid note and no review stamp
 *     → POST  /fees/invoices/:id/mark-paid/approve      (feeController)
 *
 * The Approvals page therefore showed nothing for scholarships, waivers or
 * mark-paid entries even though they were waiting on the same people. This
 * service collects those four queues into a single normalized list so the
 * Approvals page can show "everything awaiting a finance decision" in one
 * place, and exposes approve/reject that delegate to the *existing* handlers
 * (keeping every side-effect: ledger postings, SMS, invoice revisions,
 * self-approval guards, atomic claims).
 *
 * It deliberately does NOT duplicate the approval logic — it is a façade.
 */

import prisma from '../config/database';
import { ApiError } from '../utils/error.util';
import logger from '../utils/logger';
import { PERMISSIONS, Role, hasPermission } from '../config/permissions';

// ─── Normalized row ──────────────────────────────────────────────────────────

export type FinanceApprovalKind =
  | 'SCHOLARSHIP'
  | 'FEE_WAIVER'
  | 'REFUND'
  | 'MARK_PAID';

export interface FinanceApprovalRow {
  /** Stable, kind-namespaced id: `${kind}:${sourceId}` */
  id: string;
  kind: FinanceApprovalKind;
  /** Human label shown on the card, e.g. "Full scholarship · Term 1 2027" */
  title: string;
  /** One-line summary of what is being asked */
  summary: string;
  /** Amount involved (KES), when the queue item has one */
  amount: number | null;
  /** Learner the request concerns, when known */
  learnerName: string | null;
  admissionNumber: string | null;
  className: string | null;
  /** Who raised it */
  requestedByName: string | null;
  requestedById: string | null;
  /** When it was raised (ISO string) */
  createdAt: string;
  /** Underlying record id (configurationId, waiverId, refundId, paymentId) */
  sourceId: string;
  /** Extra context the detail view can show without a second round-trip */
  details: Record<string, any>;
  /** True when the signed-in user raised this item and therefore cannot approve it */
  isOwnRequest: boolean;
  /** Status of the underlying record (PENDING / PENDING_APPROVAL) */
  status: string;
}

export interface FinanceQueueFilters {
  kind?: FinanceApprovalKind | '';
  search?: string;
}

export interface FinanceQueueResult {
  rows: FinanceApprovalRow[];
  totals: {
    all: number;
    byKind: Record<FinanceApprovalKind, number>;
    amountByKind: Record<FinanceApprovalKind, number>;
  };
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fullName(user: any): string | null {
  if (!user) return null;
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
  return name || user.name || null;
}

function toNumber(value: any): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function iso(value: any): string {
  if (!value) return new Date(0).toISOString();
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? new Date(0).toISOString() : d.toISOString();
}

function scholarshipLabel(type: string | null | undefined): string {
  switch (String(type || 'NONE').toUpperCase()) {
    case 'FULL':
      return 'Full scholarship';
    case 'HALF':
      return 'Half scholarship';
    case 'PARTIAL_AMOUNT':
      return 'Partial scholarship';
    default:
      return 'Fee adjustment';
  }
}

function kindOrder(kind: FinanceApprovalKind): number {
  switch (kind) {
    case 'SCHOLARSHIP':
      return 0;
    case 'FEE_WAIVER':
      return 1;
    case 'REFUND':
      return 2;
    case 'MARK_PAID':
    default:
      return 3;
  }
}

// ─── Service ─────────────────────────────────────────────────────────────────

export class FinanceApprovalsService {
  /**
   * Collect every pending finance approval into one list, newest first.
   *
   * `viewerId` is used to flag items the viewer raised themselves (the UI
   * greys out Approve for those, mirroring the server-side maker-checker
   * guard each handler enforces).
   */
  async listPending(viewerId: string, filters: FinanceQueueFilters = {}): Promise<FinanceQueueResult> {
    const [scholarships, waivers, refunds, markPaid] = await Promise.all([
      this.listPendingScholarships(viewerId),
      this.listPendingWaivers(viewerId),
      this.listPendingRefunds(viewerId),
      this.listPendingMarkPaid(viewerId),
    ]);

    let rows = [...scholarships, ...waivers, ...refunds, ...markPaid];

    // Newest first; tie-break by kind order so the list is stable.
    rows.sort((a, b) => {
      const t = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      return t !== 0 ? t : kindOrder(a.kind) - kindOrder(b.kind);
    });

    // Totals are computed on the unfiltered set so the KPI cards show the
    // whole queue; filters only narrow the visible list.
    const byKind: Record<FinanceApprovalKind, number> = {
      SCHOLARSHIP: 0,
      FEE_WAIVER: 0,
      REFUND: 0,
      MARK_PAID: 0,
    };
    const amountByKind: Record<FinanceApprovalKind, number> = {
      SCHOLARSHIP: 0,
      FEE_WAIVER: 0,
      REFUND: 0,
      MARK_PAID: 0,
    };
    for (const row of rows) {
      byKind[row.kind] += 1;
      if (row.amount) amountByKind[row.kind] += row.amount;
    }

    if (filters.kind) rows = rows.filter((r) => r.kind === filters.kind);
    if (filters.search) {
      const needle = filters.search.trim().toLowerCase();
      rows = rows.filter((r) => {
        const hay = [
          r.title, r.summary, r.learnerName, r.admissionNumber,
          r.className, r.requestedByName, String(r.amount ?? ''),
        ].filter(Boolean).join(' ').toLowerCase();
        return hay.includes(needle);
      });
    }

    return {
      rows,
      totals: { all: Object.values(byKind).reduce((a, b) => a + b, 0), byKind, amountByKind },
    };
  }

  // ── Scholarships / fee configurations ──────────────────────────────────────

  private async listPendingScholarships(viewerId: string): Promise<FinanceApprovalRow[]> {
    const configs = await prisma.learnerFeeConfiguration.findMany({
      where: { status: 'PENDING_APPROVAL' },
      include: { learner: true },
      orderBy: { updatedAt: 'desc' },
      take: 200,
    });

    // Resolve creator names in one go (no relation to User on the model).
    const creatorIds = [...new Set(configs.map((c) => c.createdById).filter(Boolean))];
    const creators = creatorIds.length
      ? await prisma.user.findMany({
          where: { id: { in: creatorIds } },
          select: { id: true, firstName: true, lastName: true },
        })
      : [];
    const creatorById = new Map(creators.map((u) => [u.id, fullName(u)]));

    return configs.map((config) => {
      const learner: any = config.learner;
      const learnerName = fullName(learner);
      const scholarshipType = String(config.scholarshipType || 'NONE').toUpperCase();
      const label = scholarshipLabel(scholarshipType);
      const period = `${config.startTerm} ${config.startAcademicYear}`;
      return {
        id: `SCHOLARSHIP:${config.id}`,
        kind: 'SCHOLARSHIP',
        title: `${label} · ${period}`,
        summary: config.name || `${label} for ${learnerName || 'learner'}`,
        amount: toNumber(config.scholarshipAmount),
        learnerName,
        admissionNumber: learner?.admissionNumber ?? null,
        className: learner?.grade ?? null,
        requestedByName: creatorById.get(config.createdById) ?? null,
        requestedById: config.createdById ?? null,
        createdAt: iso(config.createdAt),
        sourceId: config.id,
        status: 'PENDING_APPROVAL',
        isOwnRequest: config.createdById === viewerId,
        details: {
          name: config.name,
          scholarshipType,
          scholarshipAmount: toNumber(config.scholarshipAmount),
          fullExemption: config.fullExemption,
          sponsorName: config.sponsorName,
          sponsorReference: config.sponsorReference,
          reason: config.reason,
          notes: config.notes,
          startTerm: config.startTerm,
          startAcademicYear: config.startAcademicYear,
          endTerm: config.endTerm,
          endAcademicYear: config.endAcademicYear,
          adjustments: config.adjustments,
        },
      };
    });
  }

  // ── Fee waivers ─────────────────────────────────────────────────────────────

  private async listPendingWaivers(viewerId: string): Promise<FinanceApprovalRow[]> {
    const waivers = await prisma.feeWaiver.findMany({
      where: { status: 'PENDING', archived: false },
      include: {
        invoice: {
          include: {
            learner: true,
          },
        },
        createdBy: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 200,
    });

    return waivers.map((waiver) => {
      const invoice: any = waiver.invoice;
      const learner: any = invoice?.learner;
      const learnerName = fullName(learner);
      const amount = toNumber(waiver.amountWaived);
      return {
        id: `FEE_WAIVER:${waiver.id}`,
        kind: 'FEE_WAIVER',
        title: `Fee waiver${waiver.waiverCategory ? ` · ${String(waiver.waiverCategory).toLowerCase()}` : ''}`,
        summary: waiver.reason || `Waiver on invoice ${invoice?.invoiceNumber || ''}`,
        amount,
        learnerName,
        admissionNumber: learner?.admissionNumber ?? null,
        className: learner?.grade ?? null,
        requestedByName: fullName(waiver.createdBy),
        requestedById: waiver.createdById ?? null,
        createdAt: iso(waiver.createdAt),
        sourceId: waiver.id,
        status: 'PENDING',
        isOwnRequest: waiver.createdById === viewerId,
        details: {
          invoiceId: waiver.invoiceId,
          invoiceNumber: invoice?.invoiceNumber ?? null,
          invoiceBalance: toNumber(invoice?.balance),
          invoiceTotal: toNumber(invoice?.totalAmount),
          amountWaived: amount,
          waiverCategory: waiver.waiverCategory,
          reason: waiver.reason,
        },
      };
    });
  }

  // ── Refunds / payment reversals ─────────────────────────────────────────────

  private async listPendingRefunds(viewerId: string): Promise<FinanceApprovalRow[]> {
    const refunds = await prisma.refund.findMany({
      where: { status: 'PENDING' },
      include: {
        learner: true,
        invoice: true,
        payment: true,
        submittedBy: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { submittedAt: 'desc' },
      take: 200,
    });

    return refunds.map((refund) => {
      const learner: any = refund.learner;
      const learnerName = fullName(learner);
      const amount = toNumber(refund.amount);
      const isAdvanceCredit = Boolean(refund.advanceCreditParentId);
      return {
        id: `REFUND:${refund.id}`,
        kind: 'REFUND',
        title: isAdvanceCredit ? 'Advance credit refund' : 'Payment reversal / refund',
        summary: refund.reason || 'Refund request awaiting approval',
        amount,
        learnerName,
        admissionNumber: learner?.admissionNumber ?? null,
        className: learner?.grade ?? null,
        requestedByName: fullName(refund.submittedBy),
        requestedById: refund.submittedById ?? null,
        createdAt: iso(refund.submittedAt || refund.createdAt),
        sourceId: refund.id,
        status: 'PENDING',
        isOwnRequest: refund.submittedById === viewerId,
        details: {
          method: refund.method,
          paymentId: refund.paymentId,
          invoiceId: refund.invoiceId,
          invoiceNumber: refund.invoice?.invoiceNumber ?? null,
          receiptNumber: refund.payment?.receiptNumber ?? null,
          notes: refund.notes,
          approvalRequestId: refund.approvalRequestId,
        },
      };
    });
  }

  // ── Mark-paid entries awaiting a second-person review ───────────────────────

  private async listPendingMarkPaid(viewerId: string): Promise<FinanceApprovalRow[]> {
    // A mark-paid entry is a FeePayment whose notes start with the mark-paid
    // default or carry the manual marker, and which has not yet been stamped
    // "[Reviewed by: ...]" by a second approver. The review is post-entry:
    // the money is already posted, this is the admin sign-off.
    const payments = await prisma.feePayment.findMany({
      where: {
        archived: false,
        notes: { contains: 'Marked as paid' },
      },
      include: {
        invoice: { include: { learner: true } },
        recorder: { select: { id: true, firstName: true, lastName: true } },
      },
      // FeePayment has no updatedAt — creation time is the only ordering key.
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    return payments
      .filter((p) => !(p.notes || '').includes('[Reviewed by:'))
      .map((payment) => {
        const invoice: any = payment.invoice;
        const learner: any = invoice?.learner;
        const learnerName = fullName(learner);
        const amount = toNumber(payment.amount);
        return {
          id: `MARK_PAID:${payment.id}`,
          kind: 'MARK_PAID',
          title: 'Mark-paid review',
          summary: `Manual payment on invoice ${invoice?.invoiceNumber || ''}`,
          amount,
          learnerName,
          admissionNumber: learner?.admissionNumber ?? null,
          className: learner?.grade ?? null,
          requestedByName: fullName(payment.recorder),
          requestedById: payment.recordedBy ?? null,
          createdAt: iso(payment.createdAt),
          sourceId: payment.id,
          status: 'PENDING',
          isOwnRequest: payment.recordedBy === viewerId,
          details: {
            paymentId: payment.id,
            invoiceId: payment.invoiceId,
            invoiceNumber: invoice?.invoiceNumber ?? null,
            receiptNumber: payment.receiptNumber,
            referenceNumber: payment.referenceNumber,
            paymentMethod: payment.paymentMethod,
            paymentDate: payment.paymentDate,
            notes: payment.notes,
          },
        };
      });
  }

  // ── Actions ─────────────────────────────────────────────────────────────────

  /**
   * Approve a queued finance item by delegating to the owning handler.
   * The handlers enforce their own permission / maker-checker / atomic claims.
   */
  async approve(params: {
    kind: FinanceApprovalKind;
    sourceId: string;
    actorId: string;
    actorRole: string;
    comment?: string;
  }): Promise<{ kind: FinanceApprovalKind; sourceId: string; message: string }> {
    const { kind, sourceId, actorId, actorRole, comment } = params;

    // SCHOLARSHIP (fee configuration) approvals are reserved for the SCHOOL
    // ADMIN only. The controller re-checks this too; guarding here gives the
    // queue a clear 403 instead of a half-run handler.
    if (kind === 'SCHOLARSHIP' && !hasPermission(actorRole as Role, 'FEE_CONFIGURATION_APPROVERS')) {
      throw new ApiError(403, 'Only the school administrator can approve or reject fee configurations.');
    }

    switch (kind) {
      case 'SCHOLARSHIP': {
        // Delegates to the same transaction the controller runs.
        const { learnerFeeConfigurationController } = await import('../controllers/learnerFeeConfiguration.controller');
        // Reuse the controller's own approve via an internal shim: the
        // controller expects (req, res). We pass a minimal req and capture res.
        await this.runControllerHandler(
          learnerFeeConfigurationController.approve.bind(learnerFeeConfigurationController),
          { params: { id: sourceId }, user: { userId: actorId, role: actorRole }, body: {} },
        );
        return { kind, sourceId, message: 'Scholarship approved' };
      }

      case 'FEE_WAIVER': {
        const { feeWaiverController } = await import('../controllers/feeWaiver.controller');
        await this.runControllerHandler(
          feeWaiverController.approveWaiver.bind(feeWaiverController),
          { params: { id: sourceId }, user: { userId: actorId, role: actorRole }, body: {} },
        );
        return { kind, sourceId, message: 'Fee waiver approved' };
      }

      case 'REFUND': {
        const { refundService } = await import('./refund.service');
        const result = await refundService.approveRefund({
          refundId: sourceId,
          approverId: actorId,
          approverRole: actorRole,
          comment,
          notifySubmitter: true,
        });
        if (!result.success) {
          throw new ApiError(400, result.message || 'Refund could not be approved');
        }
        return { kind, sourceId, message: result.message || 'Refund approved' };
      }

      case 'MARK_PAID': {
        const { feeController } = await import('../controllers/fee.controller');
        // mark-paid approve takes (invoiceId in params, paymentId in body).
        const payment = await prisma.feePayment.findUnique({
          where: { id: sourceId },
          select: { invoiceId: true },
        });
        if (!payment) throw new ApiError(404, 'Payment not found');
        await this.runControllerHandler(
          feeController.approveMarkPaid.bind(feeController),
          { params: { id: payment.invoiceId }, user: { userId: actorId, role: actorRole }, body: { paymentId: sourceId } },
        );
        return { kind, sourceId, message: 'Mark-paid entry reviewed' };
      }

      default:
        throw new ApiError(400, `Unknown finance approval kind: ${kind}`);
    }
  }

  /**
   * Reject a queued finance item.
   *
   * SCHOLARSHIP has no separate reject — the same lifecycle is "revoke"
   * which only works on APPROVED configs. For a pending configuration the
   * equivalent is to delete it (only DRAFT / PENDING_APPROVAL can be deleted);
   * but rather than destroy the record we mark it REJECTED by writing status
   * directly, mirroring what rejectWaiver / rejectRefund do. We keep it as a
   * terminal, auditable state via the configuration's own row.
   */
  async reject(params: {
    kind: FinanceApprovalKind;
    sourceId: string;
    actorId: string;
    actorRole: string;
    reason?: string;
  }): Promise<{ kind: FinanceApprovalKind; sourceId: string; message: string }> {
    const { kind, sourceId, actorId, actorRole, reason } = params;
    const rejectionReason = (reason || '').trim();

    if (kind === 'SCHOLARSHIP' && !hasPermission(actorRole as Role, 'FEE_CONFIGURATION_APPROVERS')) {
      throw new ApiError(403, 'Only the school administrator can approve or reject fee configurations.');
    }

    switch (kind) {
      case 'SCHOLARSHIP': {
        // Pending configurations have no reject endpoint. Transition to
        // REJECTED with a guard so a concurrent approve cannot be overwritten.
        const config = await prisma.learnerFeeConfiguration.findUnique({
          where: { id: sourceId },
          select: { id: true, status: true, createdById: true, learnerId: true },
        });
        if (!config) throw new ApiError(404, 'Fee configuration not found');
        if (config.status !== 'PENDING_APPROVAL') {
          throw new ApiError(409, `Only pending configurations can be rejected (current: ${config.status}).`);
        }
        if (config.createdById === actorId) {
          throw new ApiError(403, 'You cannot reject a configuration you submitted.');
        }
        const claimed = await prisma.learnerFeeConfiguration.updateMany({
          where: { id: sourceId, status: 'PENDING_APPROVAL' },
          data: {
            status: 'REJECTED',
            revokedById: actorId,
            revokedAt: new Date(),
          },
        });
        if (claimed.count !== 1) {
          throw new ApiError(409, 'This configuration was already actioned. Refresh and try again.');
        }
        // Close the live "waiting for approval" notifications (mirrors what
        // approve() does after its transaction) and tell the submitter the outcome.
        try {
          const link = `/app/learner-profile?learnerId=${config.learnerId || ''}&tab=financials`;
          const pending = await prisma.userNotification.findMany({
            where: { isRead: false, type: 'APPROVAL' },
            select: { id: true, metadata: true },
            take: 200,
          });
          const staleIds = pending
            .filter((n) => {
              const meta = (n.metadata || {}) as Record<string, any>;
              return meta.kind === 'FEE_CONFIGURATION_APPROVAL' && meta.configurationId === sourceId;
            })
            .map((n) => n.id);
          if (staleIds.length > 0) {
            await prisma.userNotification.updateMany({
              where: { id: { in: staleIds }, isRead: false },
              data: { isRead: true, readAt: new Date() },
            });
          }
          const { NotificationService, NotificationType } = await import('./notification.service');
          if (config.createdById) {
            await NotificationService.createNotification({
              userId: config.createdById,
              title: 'Fee configuration rejected',
              message: rejectionReason
                ? `Your fee configuration was rejected: ${rejectionReason}`
                : 'Your fee configuration was rejected.',
              type: NotificationType.APPROVAL,
              link,
            }).catch(() => {});
          }
        } catch {
          // best-effort — the rejection itself is already committed
        }
        return { kind, sourceId, message: 'Scholarship rejected' };
      }

      case 'FEE_WAIVER': {
        if (!rejectionReason) throw new ApiError(400, 'A rejection reason is required.');
        const { feeWaiverController } = await import('../controllers/feeWaiver.controller');
        await this.runControllerHandler(
          feeWaiverController.rejectWaiver.bind(feeWaiverController),
          { params: { id: sourceId }, user: { userId: actorId, role: actorRole }, body: { rejectionReason } },
        );
        return { kind, sourceId, message: 'Fee waiver rejected' };
      }

      case 'REFUND': {
        const { refundService } = await import('./refund.service');
        await refundService.rejectRefund({
          refundId: sourceId,
          rejectorId: actorId,
          rejectorRole: actorRole,
          reason: rejectionReason || 'Rejected via approvals',
        });
        return { kind, sourceId, message: 'Refund rejected' };
      }

      case 'MARK_PAID': {
        // Mark-paid review has no reject path: the payment is already posted.
        // Rejecting the *review* simply leaves the review stamp off, so we
        // record the rejection by appending a note and returning success.
        const payment = await prisma.feePayment.findUnique({
          where: { id: sourceId },
          select: { id: true, notes: true, recordedBy: true },
        });
        if (!payment) throw new ApiError(404, 'Payment not found');
        if (payment.recordedBy === actorId) {
          throw new ApiError(403, 'You cannot review a payment you recorded.');
        }
        const stamp = `[Review declined by: ${actorId} at ${new Date().toISOString()}]${rejectionReason ? ` ${rejectionReason}` : ''}`;
        await prisma.feePayment.update({
          where: { id: sourceId },
          data: { notes: `${payment.notes || ''} ${stamp}`.trim() },
        });
        return { kind, sourceId, message: 'Mark-paid review declined' };
      }

      default:
        throw new ApiError(400, `Unknown finance approval kind: ${kind}`);
    }
  }

  // ── Controller shim ─────────────────────────────────────────────────────────

  /**
   * Run an Express controller handler with a synthetic request and capture
   * its response. Handlers that `throw` ApiError are re-thrown; handlers that
   * `res.status(...).json(...)` are resolved on a 2xx or rejected otherwise.
   *
   * This lets the unified queue reuse every guard and side-effect of the
   * per-queue controllers without duplicating their logic.
   */
  private async runControllerHandler(
    handler: (req: any, res: any) => Promise<any> | any,
    req: any,
  ): Promise<any> {
    const outcome: { value: { status: number; body: any } | null } = { value: null };

    const res: any = {
      status(code: number) {
        res._status = code;
        return res;
      },
      json(body: any) {
        outcome.value = { status: res._status ?? 200, body };
        return res;
      },
      send(body: any) {
        outcome.value = { status: res._status ?? 200, body };
        return res;
      },
      _status: 200,
    };

    await handler(req, res);

    const captured = outcome.value;
    if (captured) {
      if (captured.status >= 400) {
        const message = captured.body?.message || captured.body?.error?.message || 'Operation failed';
        throw new ApiError(captured.status, message);
      }
      return captured.body;
    }
    return null;
  }
}

export const financeApprovalsService = new FinanceApprovalsService();
