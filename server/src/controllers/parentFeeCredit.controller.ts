import { Response } from 'express';
import { ParentFeeCreditScope } from '@prisma/client';
import type { AuthRequest } from '../middleware/permissions.middleware';
import { parentAccessService } from '../services/parent-access.service';
import { applyParentFeeCredit, getParentFeeCreditBalances } from '../services/parent-fee-credit.service';

export async function getParentCredits(req: AuthRequest, res: Response) {
  const parentUserId = req.user?.userId;
  if (!parentUserId) return res.status(401).json({ success: false, message: 'Sign in to view your fee credit.' });
  const learnerIds = await parentAccessService.getAccessibleLearnerIds(parentUserId);
  const data = await getParentFeeCreditBalances(parentUserId, learnerIds);
  return res.json({ success: true, data });
}

export async function applyCreditToInvoice(req: AuthRequest, res: Response) {
  const parentUserId = req.user?.userId;
  const { invoiceId, scope } = req.body as { invoiceId?: string; scope?: ParentFeeCreditScope };
  if (!parentUserId) return res.status(401).json({ success: false, message: 'Sign in to apply fee credit.' });
  if (!invoiceId || (scope !== 'LEARNER' && scope !== 'FAMILY')) {
    return res.status(400).json({ success: false, message: 'Choose an invoice and credit balance.' });
  }

  try {
    const data = await applyParentFeeCredit({ parentUserId, invoiceId, scope });
    return res.json({ success: true, data });
  } catch (error: any) {
    const status = error?.message?.includes('not allowed') || error?.message?.includes('not linked to your family') ? 403 : 400;
    return res.status(status).json({ success: false, message: error?.message || 'Could not apply fee credit.' });
  }
}
