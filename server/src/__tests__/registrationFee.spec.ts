import {
  calculateLearnerInvoice,
  getRegistrationFeeConfig,
  isFirstInvoiceForLearner,
  REGISTRATION_FEE_CODE,
} from '../services/learnerFeeConfiguration.service';

const learner = { id: 'learner-1', isScholarshipStudent: false };
const feeStructure = {
  id: 'structure-1',
  name: 'Grade 1 Term 1',
  feeItems: [
    {
      feeTypeId: 'tuition-type',
      amount: 10000,
      feeType: { id: 'tuition-type', code: 'TUITION', name: 'Tuition' },
    },
  ],
};

const registrationLine = (lineItems: any[]) =>
  lineItems.find((item) => item.code === REGISTRATION_FEE_CODE);

/** Minimal client double: the calculation only touches school + feeInvoice here. */
const makeClient = ({
  registrationFeeAmount = 0,
  registrationFeeLabel = 'Registration Fee',
  priorInvoices = [],
  alreadyBilled = false,
}: {
  registrationFeeAmount?: number;
  registrationFeeLabel?: string;
  priorInvoices?: any[];
  alreadyBilled?: boolean;
} = {}) => ({
  school: {
    findFirst: jest.fn().mockResolvedValue({
      id: 'school-1',
      registrationFeeAmount,
      registrationFeeLabel,
    }),
  },
  feeInvoice: {
    findMany: jest.fn().mockResolvedValue(priorInvoices),
    findFirst: jest.fn().mockResolvedValue(alreadyBilled ? { id: 'inv-existing' } : null),
  },
  transportAssignment: {
    findFirst: jest.fn().mockResolvedValue(null),
  },
  learnerFeeConfiguration: {
    findMany: jest.fn().mockResolvedValue([]),
  },
});

const realInvoice = {
  invoiceNumber: 'INV-2026-000001',
  totalAmount: 10000,
  carryForwardAmount: 0,
  paidAmount: 0,
  sponsorAmount: 0,
};

describe('registration fee configuration', () => {
  it('returns null when the school has no registration fee configured', async () => {
    const client = makeClient({ registrationFeeAmount: 0 });
    await expect(getRegistrationFeeConfig(client)).resolves.toBeNull();
  });

  it('returns the configured amount and label', async () => {
    const client = makeClient({ registrationFeeAmount: 2500, registrationFeeLabel: 'Admission Fee' });
    await expect(getRegistrationFeeConfig(client)).resolves.toEqual({
      amount: 2500,
      label: 'Admission Fee',
      schoolId: 'school-1',
    });
  });
});

describe('first-invoice detection', () => {
  it('treats a learner with no invoices as first invoice', async () => {
    const client = makeClient({ priorInvoices: [] });
    await expect(isFirstInvoiceForLearner('learner-1', client)).resolves.toBe(true);
  });

  it('treats a learner whose only invoice is an opening-balance placeholder as first invoice', async () => {
    const client = makeClient({
      priorInvoices: [{ invoiceNumber: 'OB-2026-000001', totalAmount: 5000, carryForwardAmount: 5000, paidAmount: 0, sponsorAmount: 0 }],
    });
    await expect(isFirstInvoiceForLearner('learner-1', client)).resolves.toBe(true);
  });

  it('treats a learner with a real prior invoice as not first', async () => {
    const client = makeClient({ priorInvoices: [realInvoice] });
    await expect(isFirstInvoiceForLearner('learner-1', client)).resolves.toBe(false);
  });
});

describe('calculateLearnerInvoice registration fee', () => {
  it('appends the registration fee on a first invoice', async () => {
    const client = makeClient({ registrationFeeAmount: 2500, registrationFeeLabel: 'Admission Fee' });
    const result = await calculateLearnerInvoice({
      learner,
      feeStructure,
      term: 'TERM_1',
      academicYear: 2026,
      client,
    });

    const line = registrationLine(result.calculationSnapshot.lineItems);
    expect(line).toBeDefined();
    expect(line.name).toBe('Admission Fee');
    expect(line.standardAmount).toBe(2500);
    expect(line.studentAmount).toBe(2500);
    expect(result.calculationSnapshot.registrationFeeCharged).toBe(true);
    expect(result.calculationSnapshot.registrationFeeAmount).toBe(2500);
    // Tuition 10000 + registration 2500
    expect(result.totalAmount).toBe(12500);
  });

  it('does not append the registration fee when a real prior invoice exists', async () => {
    const client = makeClient({ registrationFeeAmount: 2500, priorInvoices: [realInvoice] });
    const result = await calculateLearnerInvoice({
      learner,
      feeStructure,
      term: 'TERM_2',
      academicYear: 2026,
      client,
    });

    expect(registrationLine(result.calculationSnapshot.lineItems)).toBeUndefined();
    expect(result.calculationSnapshot.registrationFeeCharged).toBe(false);
    expect(result.totalAmount).toBe(10000);
  });

  it('does not append the registration fee when it was already billed on an invoice', async () => {
    const client = makeClient({ registrationFeeAmount: 2500, alreadyBilled: true });
    const result = await calculateLearnerInvoice({
      learner,
      feeStructure,
      term: 'TERM_1',
      academicYear: 2026,
      client,
    });

    expect(registrationLine(result.calculationSnapshot.lineItems)).toBeUndefined();
    expect(result.totalAmount).toBe(10000);
  });

  it('skips the registration fee when the school has none configured', async () => {
    const client = makeClient({ registrationFeeAmount: 0 });
    const result = await calculateLearnerInvoice({
      learner,
      feeStructure,
      term: 'TERM_1',
      academicYear: 2026,
      client,
    });

    expect(registrationLine(result.calculationSnapshot.lineItems)).toBeUndefined();
    expect(result.totalAmount).toBe(10000);
  });

  it('honours an explicit includeRegistrationFee=false (re-pricing an existing invoice)', async () => {
    const client = makeClient({ registrationFeeAmount: 2500 });
    const result = await calculateLearnerInvoice({
      learner,
      feeStructure,
      term: 'TERM_1',
      academicYear: 2026,
      client,
      includeRegistrationFee: false,
    });

    expect(registrationLine(result.calculationSnapshot.lineItems)).toBeUndefined();
    expect(result.totalAmount).toBe(10000);
  });

  it('zeroes the registration fee for a full scholarship', async () => {
    const client = makeClient({ registrationFeeAmount: 2500 });
    const result = await calculateLearnerInvoice({
      learner: { ...learner, isScholarshipStudent: true, scholarshipType: 'FULL' },
      feeStructure,
      term: 'TERM_1',
      academicYear: 2026,
      client,
    });

    expect(registrationLine(result.calculationSnapshot.lineItems)).toBeUndefined();
    expect(result.totalAmount).toBe(0);
  });
});
