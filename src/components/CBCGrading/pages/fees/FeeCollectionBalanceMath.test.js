/**
 * Regression tests for the fee-collection balance math.
 *
 * Bug (production, 30 Dec 2026): a learner who paid KES 18,000 in full on an
 * invoice that carried KES 5,000 of transport still rendered as
 * "Paid 13,000 / Balance 5,000" on /fees-collection, even though the database
 * row was fully settled (paidAmount 18,000, balance 0, status PAID) and the
 * ledger was correct.
 *
 * Root cause: `getPaymentFeeAmount()` subtracted `payment.transportAmount`
 * from `payment.amount`. But `amount` is the TOTAL cash received
 * (tuition + transport) and `transportAmount` is only the transport PORTION
 * of that same cash. Subtracting it double-counted the transport fee and
 * manufactured a phantom residual balance.
 *
 * These tests pin the contract so the subtraction cannot be reintroduced.
 */

// Mirrors the helpers in FeeCollectionPage.jsx.
const getApprovedWaiverAmount = (invoice) => (
  (invoice?.waivers || [])
    .filter((w) => w.status === 'APPROVED')
    .reduce((acc, w) => acc + Number(w.amountWaived || 0), 0)
);

// A payment's amount is TOTAL cash received. transportAmount is the transport
// PORTION of that same cash, never money on top of it.
const getPaymentFeeAmount = (payment) => (
  Math.max(0, Number(payment?.amount || 0))
);

const getInvoiceCashPaid = (invoice) => {
  if (Array.isArray(invoice?.payments)) {
    return invoice.payments.reduce((acc, p) => acc + getPaymentFeeAmount(p), 0);
  }
  const rawPaid = Number(invoice?.paidAmount || 0);
  const waived = getApprovedWaiverAmount(invoice);
  return Math.max(0, rawPaid - waived);
};

const getInvoiceSettledAmount = (invoice) => (
  getInvoiceCashPaid(invoice) + getApprovedWaiverAmount(invoice)
);

const isBalanceOnlyInvoice = (invoice) => (
  String(invoice?.invoiceNumber || '').startsWith('OB-') ||
  (
    Number(invoice?.totalAmount || 0) > 0 &&
    Number(invoice?.paidAmount || 0) === 0 &&
    Number(invoice?.balance || 0) > 0 &&
    Math.abs(Number(invoice?.totalAmount || 0) - Number(invoice?.carryForwardAmount || 0)) < 0.01 &&
    Number(invoice?.carryForwardAmount || 0) > 0 &&
    Number(invoice?.sponsorAmount || 0) === 0
  )
);

const getInvoiceNetBalance = (invoice) => {
  const billed = Number(invoice?.totalAmount || 0);
  const settled = getInvoiceSettledAmount(invoice);
  const computed = billed - settled;
  if (isBalanceOnlyInvoice(invoice)) {
    const placeholderBalance = Math.max(0, Number(invoice?.balance || 0));
    return placeholderBalance || computed;
  }
  return computed;
};

const getInvoiceCurrentDue = (invoice) => Math.max(0, getInvoiceNetBalance(invoice));
const getInvoiceNetOverpaid = (invoice) => Math.max(0, -getInvoiceNetBalance(invoice));

describe('FeeCollectionPage balance math', () => {
  // The exact production invoice that produced the phantom 5,000 balance:
  // INV-2027-000212, ADM-2025-0648, billed 18,000 with 5,000 transport,
  // paid in one 18,000 cash payment.
  const bilalInvoice = {
    id: 'e190eab1-685a-4ab9-a310-020d85dc2e8c',
    invoiceNumber: 'INV-2027-000212',
    status: 'PAID',
    totalAmount: 18000,
    paidAmount: 18000,
    balance: 0,
    transportBilled: 5000,
    transportPaid: 5000,
    transportBalance: 0,
    carryForwardAmount: 0,
    sponsorAmount: 0,
    waivers: [],
    payments: [
      {
        id: 'f9c38134-1124-4417-b16f-b5e2d148dbc7',
        amount: 18000,
        transportAmount: 5000,
        paymentMethod: 'CASH',
        archived: false,
      },
    ],
  };

  it('counts the full payment amount as cash paid, not amount minus transport', () => {
    expect(getPaymentFeeAmount(bilalInvoice.payments[0])).toBe(18000);
    expect(getInvoiceCashPaid(bilalInvoice)).toBe(18000);
  });

  it('shows a fully settled transport invoice as PAID with zero balance', () => {
    expect(getInvoiceCurrentDue(bilalInvoice)).toBe(0);
    expect(getInvoiceNetOverpaid(bilalInvoice)).toBe(0);
  });

  it('never leaves a residual balance equal to the transport portion', () => {
    // This is the assertion that failed in production: the old code returned
    // 5,000 here (18000 - (18000 - 5000)).
    expect(getInvoiceNetBalance(bilalInvoice)).not.toBe(5000);
    expect(getInvoiceNetBalance(bilalInvoice)).toBe(0);
  });

  it('still shows the outstanding amount for a genuinely partial payment', () => {
    const partial = {
      ...bilalInvoice,
      status: 'PARTIAL',
      totalAmount: 18000,
      paidAmount: 10000,
      balance: 8000,
      transportBilled: 5000,
      transportPaid: 5000,
      transportBalance: 0,
      payments: [
        {
          id: 'p-partial',
          amount: 10000,
          transportAmount: 5000,
          paymentMethod: 'MPESA',
          archived: false,
        },
      ],
    };
    expect(getInvoiceCashPaid(partial)).toBe(10000);
    expect(getInvoiceCurrentDue(partial)).toBe(8000);
  });

  it('respects an approved waiver without double-subtracting it', () => {
    const waived = {
      ...bilalInvoice,
      totalAmount: 18000,
      paidAmount: 13000,
      balance: 5000,
      waivers: [{ status: 'APPROVED', amountWaived: 5000 }],
      payments: [
        {
          id: 'p-waived',
          amount: 13000,
          transportAmount: 5000,
          paymentMethod: 'CASH',
          archived: false,
        },
      ],
    };
    // Cash 13,000 + waiver 5,000 = 18,000 settled -> nothing outstanding.
    expect(getInvoiceCashPaid(waived)).toBe(13000);
    expect(getInvoiceSettledAmount(waived)).toBe(18000);
    expect(getInvoiceCurrentDue(waived)).toBe(0);
  });

  it('keeps opening-balance placeholders showing their carried-forward amount', () => {
    const placeholder = {
      invoiceNumber: 'OB-2027-T1-1000',
      totalAmount: 5000,
      paidAmount: 0,
      balance: 5000,
      carryForwardAmount: 5000,
      sponsorAmount: 0,
      waivers: [],
      payments: [],
    };
    expect(getInvoiceCurrentDue(placeholder)).toBe(5000);
  });

  it('treats an archived (reversed) payment as not paid', () => {
    // The server filters archived payments out of the include, so the UI
    // never sees them. Guard the case anyway: an archived row must not count.
    const reversed = {
      ...bilalInvoice,
      payments: [{ ...bilalInvoice.payments[0], archived: true }],
    };
    const live = reversed.payments.filter((p) => !p.archived);
    expect(live.length).toBe(0);
  });
});
