import { ApiError } from '../utils/error.util';

/**
 * Refuses an M-Pesa code that is already on a live (not reversed) fee payment.
 * Call it inside the same serializable transaction that creates the payment.
 */
export async function assertMpesaCodeUnused(
    client: any,
    paymentMethod: unknown,
    reference: unknown,
    ignoreReceiptNumber?: string,
): Promise<void> {
    if (String(paymentMethod) !== 'MPESA') return;
    const code = String(reference ?? '').trim();
    if (!code) return;

    const existing = await client.feePayment.findFirst({
        where: {
            paymentMethod: 'MPESA',
            archived: false,
            referenceNumber: { equals: code, mode: 'insensitive' },
            ...(ignoreReceiptNumber ? { receiptNumber: { not: ignoreReceiptNumber } } : {}),
        },
        select: { receiptNumber: true },
    });
    if (existing) {
        throw new ApiError(409, `M-Pesa code ${code} is already recorded on receipt ${existing.receiptNumber}.`);
    }
}
