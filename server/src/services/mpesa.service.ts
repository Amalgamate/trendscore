import { darajaService } from './daraja.service';
import prisma from '../config/database';
import { MpesaStatus, MpesaTransactionType, Prisma } from '@prisma/client';
import logger from '../utils/logger';

/**
 * M-Pesa service — Safaricom Daraja is the only supported provider.
 * This class is the single entry point so callers (fees, LMS marketplace,
 * payroll, refunds) do not need to know which provider sits behind it.
 */
class MpesaService {
    /**
     * Initiate STK Push
     */
    async initiateStkPush(params: {
        phoneNumber: string;
        amount: number;
        studentId?: string;
        invoiceId?: string;
        firstName?: string;
        lastName?: string;
        metadata?: Prisma.InputJsonValue;
    }) {
        return darajaService.initiateStkPush(params);
    }

    /**
     * Initiate Payout (B2C)
     *
     * Used for payroll salary disbursement and refund returns. Calls Daraja's
     * B2C API. The result arrives asynchronously at the B2C result URL — the
     * caller stores the ConversationID to match the result when it arrives.
     *
     * Requires the school to have B2C credentials configured (initiator name +
     * security credential in env vars). If not configured, returns a clear
     * error so callers can inform the user.
     */
    async initiatePayout(params: {
        phoneNumber: string;
        amount: number;
        staffId?: string;
        payrollRecordId?: string;
        reason?: string;
        refundId?: string;
        commandId?: string;
    }): Promise<{ success: boolean; message?: string; conversationId?: string; pending?: boolean }> {
        // Salary and refund payouts are reserved BEFORE Daraja is called. The reservation
        // is a PENDING MpesaTransaction, so a replayed request, a double click or a crash
        // between the Daraja call and the database write can never send the same money
        // twice. `pending: true` means money may already have moved: verify first.
        let reservationId: string | null = null;
        if (params.payrollRecordId || params.refundId) {
            const reservation = await this.reservePayout({
                payrollRecordId: params.payrollRecordId,
                refundId: params.refundId,
                amount: params.amount,
                phoneNumber: params.phoneNumber,
                staffId: params.staffId,
                reason: params.reason,
            });
            if (!reservation.ok) return { success: false, pending: true, message: reservation.message };
            reservationId = reservation.id;
        }

        let result: Awaited<ReturnType<typeof darajaService.initiateB2cPayout>>;
        try {
            result = await darajaService.initiateB2cPayout({
                phoneNumber: params.phoneNumber,
                amount: params.amount,
                occasion: params.reason || 'B2C Payout',
                commandId: params.commandId || 'BusinessPayment',
            });
        } catch (err: any) {
            // Thrown before any request reached Daraja (e.g. token failure), so it is
            // safe to release the reservation and allow a retry.
            if (reservationId) await this.releaseReservation(reservationId, err?.message || 'B2C request could not be sent');
            return { success: false, message: err?.message || 'Failed to initiate B2C payout' };
        }

        const metadata = {
            conversationId: result.conversationId,
            originatorConversationId: result.originatorConversationId,
            refundId: params.refundId,
            reason: params.reason,
        };

        if (reservationId) {
            try {
                if (result.success) {
                    await prisma.mpesaTransaction.update({ where: { id: reservationId }, data: { metadata } });
                } else if (result.error) {
                    // Daraja answered and rejected the request: nothing was sent.
                    await this.releaseReservation(reservationId, result.message || 'Daraja rejected the B2C request');
                } else {
                    // No answer from Daraja. The request may still have been accepted, so
                    // leave the reservation PENDING to block a blind retry. Finance staff
                    // must verify with Safaricom before paying again.
                    logger.warn(`[MpesaPayout] No response from Daraja for ${params.payrollRecordId ? 'payroll ' + params.payrollRecordId : 'refund ' + params.refundId}; reservation ${reservationId} left PENDING for manual verification`);
                    return {
                        success: false,
                        pending: true,
                        message: 'M-Pesa did not confirm the payout. Verify with Safaricom before paying again.',
                    };
                }
            } catch (err: any) {
                logger.error('[MpesaPayout] Failed to update payout reservation:', err?.message);
            }
            return result;
        }

        if (result.success) {
            // Track the payout as a PENDING MpesaTransaction so the B2C result
            // callback can match it back when the disbursement completes.
            try {
                await prisma.mpesaTransaction.create({
                    data: {
                        type: MpesaTransactionType.PAYOUT,
                        amount: params.amount,
                        phoneNumber: params.phoneNumber,
                        status: 'PENDING',
                        staffId: params.staffId,
                        payrollRecordId: params.payrollRecordId,
                        metadata,
                    },
                });
            } catch (err: any) {
                logger.warn('[MpesaPayout] Failed to track B2C transaction:', err?.message);
            }
        }

        return result;
    }

    /**
     * Reserve a salary or refund payout. Fails when it already has a payout that is
     * pending or completed; only a FAILED or CANCELLED payout can be retried.
     */
    private async reservePayout(params: {
        payrollRecordId?: string;
        refundId?: string;
        amount: number;
        phoneNumber: string;
        staffId?: string;
        reason?: string;
    }): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
        try {
            return await prisma.$transaction(async (tx) => {
                const existing = await tx.mpesaTransaction.findFirst({
                    where: {
                        type: MpesaTransactionType.PAYOUT,
                        status: { notIn: ['FAILED', 'CANCELLED'] },
                        ...(params.payrollRecordId
                            ? { payrollRecordId: params.payrollRecordId }
                            : { metadata: { path: ['refundId'], equals: params.refundId } }),
                    },
                    select: { id: true, status: true },
                });
                if (existing) {
                    return {
                        ok: false as const,
                        message: existing.status === 'SUCCESS'
                            ? 'This payout has already been paid through M-Pesa.'
                            : 'A payout is already in progress or needs verification before it is retried.',
                    };
                }
                const created = await tx.mpesaTransaction.create({
                    data: {
                        type: MpesaTransactionType.PAYOUT,
                        amount: params.amount,
                        phoneNumber: params.phoneNumber,
                        status: 'PENDING',
                        staffId: params.staffId,
                        payrollRecordId: params.payrollRecordId,
                        metadata: { reason: params.reason, refundId: params.refundId, reserved: true },
                    },
                    select: { id: true },
                });
                return { ok: true as const, id: created.id };
            }, { isolationLevel: 'Serializable' });
        } catch (err: any) {
            // Serialization failure: a concurrent request is reserving the same record.
            if (err?.code === 'P2034') {
                return { ok: false, message: 'This payout is already in progress.' };
            }
            throw err;
        }
    }

    private async releaseReservation(id: string, reason: string) {
        try {
            await prisma.mpesaTransaction.update({
                where: { id },
                data: { status: 'FAILED', resultDesc: reason.slice(0, 250) },
            });
        } catch (err: any) {
            logger.error('[MpesaPayout] Failed to release payout reservation:', err?.message);
        }
    }

    /**
     * Query STK Push status.
     *
     * Daraja's STK query confirms the outcome only; it does not return the
     * amount, receipt number or phone. Those arrive on the callback, so callers
     * must not record a payment from this result alone.
     */
    async queryStatus(checkoutRequestId: string): Promise<{
        success: boolean;
        state: 'COMPLETE' | 'FAILED' | 'PENDING';
        amount?: number;
        receipt?: string;
        phone?: string;
        raw: any;
    }> {
        const result = await darajaService.queryStkStatus(checkoutRequestId);
        const code = String(result.ResultCode);
        // Daraja result codes that mean the customer will not complete this request:
        // 1 insufficient funds, 1019 expired, 1025 push could not be sent,
        // 1032 cancelled by the customer, 1037 customer unreachable (timeout), 2001 wrong PIN.
        // Anything else (including a still-processing reply) stays PENDING.
        const STK_FAILED_CODES = new Set(['1', '1019', '1025', '1032', '1037', '2001']);
        return {
            success: true,
            state: code === '0' ? 'COMPLETE' : (STK_FAILED_CODES.has(code) ? 'FAILED' : 'PENDING'),
            raw: result
        };
    }
}

export const mpesaService = new MpesaService();
