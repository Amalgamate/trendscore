/**
 * Finance Approvals controller
 *
 * HTTP surface for the unified finance approval queue. Mounted under
 * /api/approvals/finance so it sits next to the central Approval Engine and
 * is guarded by the same approver roles (SUPER_ADMIN, ADMIN, HEAD_TEACHER).
 *
 *   GET   /api/approvals/finance            → { rows, totals }
 *   POST  /api/approvals/finance/:kind/:id/approve
 *   POST  /api/approvals/finance/:kind/:id/reject   { reason? }
 */

import { Response } from 'express';
import { AuthRequest } from '../middleware/permissions.middleware';
import { financeApprovalsService } from '../services/financeApprovals.service';
import logger from '../utils/logger';

const KINDS = ['SCHOLARSHIP', 'FEE_WAIVER', 'REFUND', 'MARK_PAID'] as const;
type Kind = typeof KINDS[number];

function validKind(kind: string): kind is Kind {
  return (KINDS as readonly string[]).includes(kind);
}

export const getFinanceQueue = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      return res.status(401).json({ success: false, message: 'User not authenticated' });
    }

    const kind = typeof req.query.kind === 'string' ? req.query.kind.toUpperCase() : '';
    const search = typeof req.query.search === 'string' ? req.query.search : '';

    if (kind && !validKind(kind)) {
      return res.status(400).json({ success: false, message: `Invalid kind: ${kind}` });
    }

    const result = await financeApprovalsService.listPending(userId, {
      kind: (kind as Kind) || '',
      search,
    });

    res.json({ success: true, ...result });
  } catch (error: any) {
    logger.error('[finance-approvals] list error:', error);
    res.status(500).json({ success: false, message: 'Failed to load finance approvals', details: error.message });
  }
};

export const approveFinanceItem = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      return res.status(401).json({ success: false, message: 'User not authenticated' });
    }

    const kind = String(req.params.kind || '').toUpperCase();
    const sourceId = String(req.params.id || '');

    if (!validKind(kind)) {
      return res.status(400).json({ success: false, message: `Invalid kind: ${kind}` });
    }

    const result = await financeApprovalsService.approve({
      kind,
      sourceId,
      actorId: userId,
      actorRole: req.user?.role || '',
      comment: typeof req.body?.comment === 'string' ? req.body.comment : undefined,
    });

    res.json({ success: true, data: result });
  } catch (error: any) {
    const status = typeof error?.statusCode === 'number' ? error.statusCode : typeof error?.status === 'number' ? error.status : 400;
    if (status >= 500) logger.error('[finance-approvals] approve error:', error);
    res.status(status).json({ success: false, message: error?.message || 'Failed to approve item' });
  }
};

export const rejectFinanceItem = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      return res.status(401).json({ success: false, message: 'User not authenticated' });
    }

    const kind = String(req.params.kind || '').toUpperCase();
    const sourceId = String(req.params.id || '');

    if (!validKind(kind)) {
      return res.status(400).json({ success: false, message: `Invalid kind: ${kind}` });
    }

    const result = await financeApprovalsService.reject({
      kind,
      sourceId,
      actorId: userId,
      actorRole: req.user?.role || '',
      reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
    });

    res.json({ success: true, data: result });
  } catch (error: any) {
    const status = typeof error?.statusCode === 'number' ? error.statusCode : typeof error?.status === 'number' ? error.status : 400;
    if (status >= 500) logger.error('[finance-approvals] reject error:', error);
    res.status(status).json({ success: false, message: error?.message || 'Failed to reject item' });
  }
};

export const financeApprovalsController = {
  getFinanceQueue,
  approveFinanceItem,
  rejectFinanceItem,
};
