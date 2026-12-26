import { randomUUID } from 'crypto';
import { ParentFeeCreditEntryType, ParentFeeCreditScope, Prisma } from '@prisma/client';
import prisma from '../config/database';
import { accountingService } from './accounting.service';
import { applyAmountToInvoiceFields, resolveInvoiceStatus } from './payment-resolver.service';
import { parentAccessService } from './parent-access.service';

type CreditClient = Prisma.TransactionClient | typeof prisma;

const money = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

function signedEntryAmount(entry: { entryType: ParentFeeCreditEntryType; amount: unknown }) {
  const amount = Number(entry.amount);
  if (entry.entryType === 'DEPOSIT' || entry.entryType === 'REFUND_REVERSAL') return amount;
  return -amount;
}

export async function getParentFeeCreditBalance(
  parentUserId: string,
  scope: ParentFeeCreditScope,
  learnerId?: string,
  client: CreditClient = prisma,
) {
  if (scope === 'LEARNER' && !learnerId) throw new Error('Choose a learner for this credit balance.');
  const entries = await client.parentFeeCreditEntry.findMany({
    where: {
      parentUserId,
      scope,
      ...(scope === 'LEARNER' ? { learnerId } : {}),
    },
    select: { entryType: true, amount: true },
  });
  const pendingRefunds = await client.refund.aggregate({
    where: {
      advanceCreditParentId: parentUserId,
      advanceCreditScope: scope,
      status: 'PENDING',
      ...(scope === 'LEARNER' ? { learnerId } : {}),
    },
    _sum: { amount: true },
  });

  const ledgerBalance = entries.reduce((sum, entry) => sum + signedEntryAmount(entry), 0);
  return money(Math.max(0, ledgerBalance - Number(pendingRefunds._sum.amount || 0)));
}

export async function getParentFeeCreditBalances(parentUserId: string, learnerIds: string[]) {
  const entries = await prisma.parentFeeCreditEntry.findMany({
    where: {
      parentUserId,
      OR: [
        { scope: 'FAMILY' },
        { scope: 'LEARNER', learnerId: { in: learnerIds } },
      ],
    },
    select: { scope: true, learnerId: true, entryType: true, amount: true },
  });
  const pendingRefunds = await prisma.refund.findMany({
    where: {
      advanceCreditParentId: parentUserId,
      status: 'PENDING',
    },
    select: { advanceCreditScope: true, learnerId: true, amount: true },
  });

  const familyLedger = entries
    .filter((entry) => entry.scope === 'FAMILY')
    .reduce((sum, entry) => sum + signedEntryAmount(entry), 0);
  const familyPending = pendingRefunds
    .filter((refund) => refund.advanceCreditScope === 'FAMILY')
    .reduce((sum, refund) => sum + Number(refund.amount), 0);
  const learnerBalances = learnerIds.map((id) => {
    const ledger = entries
      .filter((entry) => entry.scope === 'LEARNER' && entry.learnerId === id)
      .reduce((sum, entry) => sum + signedEntryAmount(entry), 0);
    const pending = pendingRefunds
      .filter((refund) => refund.advanceCreditScope === 'LEARNER' && refund.learnerId === id)
      .reduce((sum, refund) => sum + Number(refund.amount), 0);
    return { learnerId: id, balance: money(Math.max(0, ledger - pending)) };
  });

  return {
    familyBalance: money(Math.max(0, familyLedger - familyPending)),
    learnerBalances,
  };
}

export async function applyParentFeeCredit(params: {
  parentUserId: string;
  invoiceId: string;
  scope: ParentFeeCreditScope;
}) {
  const { parentUserId, invoiceId, scope } = params;
  await accountingService.ensureDefaultAccountingSetup();

  return prisma.$transaction(async (tx) => {
    const invoice = await tx.feeInvoice.findUnique({
      where: { id: invoiceId },
      include: { learner: { select: { id: true, archived: true } } },
    });
    if (!invoice || invoice.archived || invoice.learner.archived || invoice.status === 'CANCELLED') {
      throw new Error('This invoice is no longer available for credit application.');
    }
    if (!(await parentAccessService.canPayFeesForLearner(parentUserId, invoice.learnerId))) {
      throw new Error('You are not allowed to apply credit to this learner’s invoice.');
    }

    const available = await getParentFeeCreditBalance(parentUserId, scope, invoice.learnerId, tx);
    const outstanding = Math.max(0, Number(invoice.balance));
    const amount = money(Math.min(available, outstanding));
    if (amount <= 0) {
      throw new Error(available <= 0
        ? 'There is no available credit in this balance.'
        : 'This invoice has no amount due.');
    }

    const transportBalance = Math.max(0, Number(invoice.transportBalance));
    const tuitionBalance = Math.max(0, outstanding - transportBalance);
    const transportAmount = money(Math.min(transportBalance, Math.max(0, amount - tuitionBalance)));
    const receiptNumber = `ADV-${randomUUID().toUpperCase()}`;
    const payment = await tx.feePayment.create({
      data: {
        receiptNumber,
        invoiceId,
        amount,
        transportAmount,
        paymentMethod: 'ADVANCE_CREDIT',
        payerType: 'PARENT',
        referenceNumber: receiptNumber,
        notes: `Applied from ${scope === 'FAMILY' ? 'family' : 'learner'} advance fee credit.`,
        recordedBy: parentUserId,
      },
    });

    await tx.parentFeeCreditEntry.create({
      data: {
        parentUserId,
        learnerId: invoice.learnerId,
        invoiceId,
        feePaymentId: payment.id,
        scope,
        entryType: ParentFeeCreditEntryType.APPLICATION,
        amount,
        reference: receiptNumber,
      },
    });
    await applyAmountToInvoiceFields(tx, invoiceId, amount);
    const freshInvoice = await tx.feeInvoice.findUnique({ where: { id: invoiceId } });
    if (!freshInvoice) throw new Error('Invoice disappeared while applying the credit.');
    const updatedInvoice = await tx.feeInvoice.update({
      where: { id: invoiceId },
      data: { status: resolveInvoiceStatus(freshInvoice) },
    });
    await accountingService.postFeePaymentToLedger(payment, 'ADVANCE_CREDIT', tx);

    return { appliedAmount: amount, balance: money(Math.max(0, available - amount)), invoice: updatedInvoice };
  }, { isolationLevel: 'Serializable' });
}
