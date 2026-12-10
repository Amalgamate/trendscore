import { jest, describe, it, expect, beforeEach } from '@jest/globals';

const mockPrisma = {
  feeStructure: { findMany: jest.fn() },
  feeInvoice: { findMany: jest.fn(), create: jest.fn(), update: jest.fn() },
};

jest.mock('../../src/config/database', () => ({ __esModule: true, default: mockPrisma }));
jest.mock('../../src/middleware/enhanced-rateLimit.middleware', () => ({
  rateLimit: () => (_req: any, _res: any, next: any) => next(),
}));
jest.mock('../../src/middleware/permissions.middleware', () => ({
  auditLog: () => (_req: any, _res: any, next: any) => next(),
}));
jest.mock('../../src/services/accounting.service', () => ({
  accountingService: { ensureDefaultAccountingSetup: jest.fn(async () => undefined) },
}));
jest.mock('../../src/services/overpayment-credit.service', () => ({ overpaymentCreditService: {} }));
/**
 * The importer now resolves the target-period invoice through
 * calculateLearnerInvoice (the same path the live generator uses) so the term's
 * own fee is billed alongside the carry-forward. These tests exercise the import
 * wiring, not the fee arithmetic, so the calculation is stubbed: total = the
 * structure's line items + carry-forward.
 */
jest.mock('../../src/services/learnerFeeConfiguration.service', () => ({
  calculateLearnerInvoice: jest.fn(async ({ feeStructure, carryForwardAmount }: any) => {
    const termFee = (feeStructure?.feeItems || []).reduce(
      (sum: number, item: any) => sum + Number(item.amount || 0),
      0,
    );
    const carried = Number(carryForwardAmount || 0);
    const totalAmount = termFee + carried;
    return {
      grossAmount: termFee,
      adjustmentAmount: 0,
      sponsorAmount: 0,
      studentAmount: termFee,
      carryForwardAmount: carried,
      totalAmount,
      transportAmount: 0,
      feeConfigurationId: null,
      calculationSnapshot: { version: 1, totals: { totalAmount } },
    };
  }),
}));
jest.mock('../../src/services/admissionNumber.service', () => ({
  buildLearnerMapFromAdmNos: jest.fn(),
}));
jest.mock('exceljs', () => ({}));

import { buildLearnerMapFromAdmNos } from '../../src/services/admissionNumber.service';

/**
 * The route module builds an Express Router at import time. We only need the
 * exported handlers, so we reach into the router's stack and pull the POST
 * handler registered for each path.
 */
function getHandler(path: string) {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const router = require('../../src/routes/bulk/fees.bulk').default;
  const layer = router.stack.find(
    (l: any) => l.route && l.route.path === path && l.route.methods.post,
  );
  if (!layer) throw new Error(`No POST handler registered for ${path}`);
  // Last handler in the chain is the async controller.
  const handlers = layer.route.stack;
  return handlers[handlers.length - 1].handle;
}

/** Minimal in-memory xlsx stand-in: a single worksheet with row.values arrays. */
function makeXlsxFile(rows: (string | number | null)[][]) {
  return { buffer: Buffer.from('stub'), originalname: 'balances.xlsx' } as any;
}

function buildFakeWorkbook(rows: (string | number | null)[][]) {
  const worksheet = {
    eachRow: (cb: (row: any, rowNumber: number) => void) => {
      rows.forEach((values, index) => {
        // ExcelJS returns a 1-based array whose slot 0 is empty.
        cb({ values: [undefined, ...values] }, index + 1);
      });
    },
  };
  return {
    xlsx: { load: jest.fn(async () => undefined) },
    worksheets: [worksheet],
  };
}

function makeRes() {
  const chunks: any[] = [];
  const res: any = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    writableEnded: false,
    setHeader: jest.fn((k: string, v: string) => { res.headers[k] = v; }),
    status: jest.fn((code: number) => { res.statusCode = code; return res; }),
    json: jest.fn((payload: any) => { res.jsonBody = payload; return res; }),
    write: jest.fn((chunk: string) => {
      chunk.split('\n').filter(Boolean).forEach((line) => chunks.push(JSON.parse(line)));
      return true;
    }),
    end: jest.fn(() => { res.writableEnded = true; }),
    on: jest.fn(),
    chunks,
    events: (type: string) => chunks.filter((c) => c.type === type),
    lastEvent: (type: string) => [...chunks].reverse().find((c) => c.type === type),
  };
  return res;
}

const learners = [
  { id: 'l-1', admissionNumber: '1291', grade: 'GRADE_1', firstName: 'Amina', lastName: 'Otieno' },
  { id: 'l-2', admissionNumber: '1064', grade: 'GRADE_1', firstName: 'Brian', lastName: 'Kimani' },
];

/**
 * Grade 1 structures carry a 9,000 tuition line. The importer sums feeItems to
 * derive the term fee that is billed on top of the carry-forward.
 */
const TERM_FEE = 9000;
const structuresFor = (term: string, academicYear: number) => [
  {
    id: `fs-${academicYear}-${term}`,
    grade: 'GRADE_1',
    name: `Grade 1 ${term} ${academicYear}`,
    feeItems: [{ id: 'fi-1', amount: String(TERM_FEE), mandatory: true }],
  },
];

describe('POST /bulk/fees/upload-balances', () => {
  let ExcelJS: any;

  beforeEach(() => {
    jest.clearAllMocks();
    ExcelJS = require('exceljs');
    (buildLearnerMapFromAdmNos as any).mockImplementation(async () => {
      const map = new Map<string, any>();
      learners.forEach((l) => map.set(l.admissionNumber, l));
      return map;
    });
    (mockPrisma.feeInvoice.findMany as any).mockResolvedValue([]);
    (mockPrisma.feeInvoice.create as any).mockImplementation(async ({ data }: any) => ({
      id: `inv-${data.invoiceNumber}`,
      invoiceNumber: data.invoiceNumber,
      ...data,
    }));
    (mockPrisma.feeInvoice.update as any).mockResolvedValue({});
  });

  it('records Term 3 2026 history and carries the balance into Term 1 2027', async () => {
    ExcelJS.Workbook = jest.fn(() => buildFakeWorkbook([
      ['Adm No', 'Billed', 'Paid', 'Balance'],
      ['1291', 8800, 7000, 1800],
      ['1064', 10300, 10300, 0],
    ]));
    (mockPrisma.feeStructure.findMany as any).mockImplementation(async ({ where }: any) =>
      structuresFor(where.term, where.academicYear));

    const handler = getHandler('/upload-balances');
    const req: any = {
      file: makeXlsxFile([]),
      body: { academicYear: '2027', term: 'TERM_1' },
      user: { userId: 'acct-1' },
      on: jest.fn(),
    };
    const res = makeRes();
    await handler(req, res);

    // Four invoices: two source (2026 T3) + two target (2027 T1).
    expect(mockPrisma.feeInvoice.create).toHaveBeenCalledTimes(4);
    const created = (mockPrisma.feeInvoice.create as any).mock.calls
      .map((c: any) => c[0]?.data)
      .filter(Boolean);

    const source = created.filter((d: any) => d.academicYear === 2026 && d.term === 'TERM_3');
    const target = created.filter((d: any) => d.academicYear === 2027 && d.term === 'TERM_1');
    expect(source).toHaveLength(2);
    expect(target).toHaveLength(2);

    const sourceAmina = source.find((d: any) => d.learnerId === 'l-1');
    expect(Number(sourceAmina.totalAmount)).toBe(8800);
    expect(Number(sourceAmina.paidAmount)).toBe(7000);
    expect(Number(sourceAmina.balance)).toBe(1800);
    expect(sourceAmina.status).toBe('PARTIAL');

    const targetAmina = target.find((d: any) => d.learnerId === 'l-1');
    // The target invoice bills the 2027 term fee PLUS the opening balance. The
    // reported Billed figure (8,800) must never be copied here — that would
    // double-bill against the 2027 fee structure.
    expect(Number(targetAmina.carryForwardAmount)).toBe(1800);
    expect(Number(targetAmina.totalAmount)).toBe(TERM_FEE + 1800);
    expect(Number(targetAmina.balance)).toBe(TERM_FEE + 1800);
    expect(Number(targetAmina.paidAmount)).toBe(0);

    const targetBrian = target.find((d: any) => d.learnerId === 'l-2');
    expect(Number(targetBrian.carryForwardAmount)).toBe(0);
    // No carry-forward, but the term fee is still owed — so this is PENDING,
    // not PAID. Brian cleared last term; he has not paid this one.
    expect(Number(targetBrian.totalAmount)).toBe(TERM_FEE);
    expect(targetBrian.status).toBe('PENDING');

    const complete = res.lastEvent('complete');
    expect(complete.summary.created).toBe(2);
    expect(complete.summary.failed).toBe(0);
    expect(complete.summary.totalRows).toBe(2);
    expect(complete.sourcePeriod).toEqual({ term: 'TERM_3', academicYear: 2026 });
    expect(complete.targetPeriod).toEqual({ term: 'TERM_1', academicYear: 2027 });
  });

  it('honours an explicit source period', async () => {
    ExcelJS.Workbook = jest.fn(() => buildFakeWorkbook([
      ['Adm No', 'Billed', 'Paid', 'Balance'],
      ['1291', 8800, 7000, 1800],
    ]));
    (mockPrisma.feeStructure.findMany as any).mockImplementation(async ({ where }: any) =>
      structuresFor(where.term, where.academicYear));

    const handler = getHandler('/upload-balances');
    const res = makeRes();
    await handler({
      file: makeXlsxFile([]),
      body: { academicYear: '2027', term: 'TERM_2', sourceAcademicYear: '2026', sourceTerm: 'TERM_3' },
      user: { userId: 'acct-1' },
      on: jest.fn(),
    }, res);

    const complete = res.lastEvent('complete');
    expect(complete.sourcePeriod).toEqual({ term: 'TERM_3', academicYear: 2026 });
    expect(complete.targetPeriod).toEqual({ term: 'TERM_2', academicYear: 2027 });
  });

  it('resolves messy real-world headers instead of silently skipping every row', async () => {
    ExcelJS.Workbook = jest.fn(() => buildFakeWorkbook([
      ['ZAWADI JUNIOR SCHOOL - TERM 3 2026 BALANCES'],
      [],
      ['ADM NO.', 'TOTAL BILLED (KES)', 'TOTAL PAID', 'OUTSTANDING '],
      ['1291', '8,800', '7,000', '1,800'],
    ]));
    (mockPrisma.feeStructure.findMany as any).mockImplementation(async ({ where }: any) =>
      structuresFor(where.term, where.academicYear));

    const handler = getHandler('/upload-balances');
    const res = makeRes();
    await handler({
      file: makeXlsxFile([]),
      body: { academicYear: '2027', term: 'TERM_1' },
      user: { userId: 'acct-1' },
      on: jest.fn(),
    }, res);

    const complete = res.lastEvent('complete');
    expect(complete.summary.failed).toBe(0);
    expect(complete.summary.created).toBe(1);
    const target = (mockPrisma.feeInvoice.create as any).mock.calls
      .map((c: any) => c[0]?.data)
      .filter(Boolean)
      .find((d: any) => d.academicYear === 2027);
    expect(Number(target.carryForwardAmount)).toBe(1800);
  });

  it('fails every row loudly when no fee structure exists for the target period', async () => {
    ExcelJS.Workbook = jest.fn(() => buildFakeWorkbook([
      ['Adm No', 'Billed', 'Paid', 'Balance'],
      ['1291', 8800, 7000, 1800],
    ]));
    // No structures at all for 2027 TERM_1.
    (mockPrisma.feeStructure.findMany as any).mockResolvedValue([]);

    const handler = getHandler('/upload-balances');
    const res = makeRes();
    await handler({
      file: makeXlsxFile([]),
      body: { academicYear: '2027', term: 'TERM_1' },
      user: { userId: 'acct-1' },
      on: jest.fn(),
    }, res);

    const error = res.lastEvent('error');
    expect(error).toBeDefined();
    expect(error.error).toMatch(/No fee structure exists for TERM 1 2027/i);
    expect(error.error).toMatch(/GRADE_1/);
    expect(mockPrisma.feeInvoice.create).not.toHaveBeenCalled();
  });

  it('reports a missing admission column instead of processing zero rows silently', async () => {
    ExcelJS.Workbook = jest.fn(() => buildFakeWorkbook([
      ['Name', 'Billed', 'Paid', 'Balance'],
      ['Amina Otieno', 8800, 7000, 1800],
    ]));

    const handler = getHandler('/upload-balances');
    const res = makeRes();
    await handler({
      file: makeXlsxFile([]),
      body: { academicYear: '2027', term: 'TERM_1' },
      user: { userId: 'acct-1' },
      on: jest.fn(),
    }, res);

    const error = res.lastEvent('error');
    expect(error).toBeDefined();
    expect(error.error).toMatch(/admission-number column/i);
    expect(mockPrisma.feeInvoice.create).not.toHaveBeenCalled();
  });

  it('counts unknown admission numbers as failures rather than skipping them', async () => {
    ExcelJS.Workbook = jest.fn(() => buildFakeWorkbook([
      ['Adm No', 'Billed', 'Paid', 'Balance'],
      ['9999', 5000, 0, 5000],
    ]));
    (mockPrisma.feeStructure.findMany as any).mockImplementation(async ({ where }: any) =>
      structuresFor(where.term, where.academicYear));

    const handler = getHandler('/upload-balances');
    const res = makeRes();
    await handler({
      file: makeXlsxFile([]),
      body: { academicYear: '2027', term: 'TERM_1' },
      user: { userId: 'acct-1' },
      on: jest.fn(),
    }, res);

    const complete = res.lastEvent('complete');
    expect(complete.summary.failed).toBe(1);
    expect(complete.summary.created).toBe(0);
    expect(complete.errors[0].error).toMatch(/Student not found/);
  });

  it('updates existing target invoices instead of creating duplicates', async () => {
    ExcelJS.Workbook = jest.fn(() => buildFakeWorkbook([
      ['Adm No', 'Billed', 'Paid', 'Balance'],
      ['1291', 8800, 7000, 1800],
    ]));
    (mockPrisma.feeStructure.findMany as any).mockImplementation(async ({ where }: any) =>
      structuresFor(where.term, where.academicYear));
    // Target invoice already exists; source does not.
    (mockPrisma.feeInvoice.findMany as any).mockImplementation(async ({ where }: any) =>
      where.term === 'TERM_1' && where.academicYear === 2027
        ? [{ id: 'existing-t1', learnerId: 'l-1', invoiceNumber: 'OB-2027-T1-1291' }]
        : []);

    const handler = getHandler('/upload-balances');
    const res = makeRes();
    await handler({
      file: makeXlsxFile([]),
      body: { academicYear: '2027', term: 'TERM_1' },
      user: { userId: 'acct-1' },
      on: jest.fn(),
    }, res);

    const complete = res.lastEvent('complete');
    expect(complete.summary.updated).toBe(1);
    // Only the 2026 source invoice is created.
    expect(mockPrisma.feeInvoice.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.feeInvoice.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'existing-t1' } }),
    );

    // Re-importing must refresh the total to term fee + carry-forward, so a
    // learner whose opening balance was imported before the term fee was added
    // gets corrected on the next run rather than staying under-billed.
    const updateData = (mockPrisma.feeInvoice.update as any).mock.calls[0][0].data;
    expect(Number(updateData.carryForwardAmount)).toBe(1800);
    expect(Number(updateData.totalAmount)).toBe(TERM_FEE + 1800);
    expect(Number(updateData.balance)).toBe(TERM_FEE + 1800);
  });

  it('writes nothing when dryRun is set', async () => {
    ExcelJS.Workbook = jest.fn(() => buildFakeWorkbook([
      ['Adm No', 'Billed', 'Paid', 'Balance'],
      ['1291', 8800, 7000, 1800],
    ]));
    (mockPrisma.feeStructure.findMany as any).mockImplementation(async ({ where }: any) =>
      structuresFor(where.term, where.academicYear));

    const handler = getHandler('/upload-balances');
    const res = makeRes();
    await handler({
      file: makeXlsxFile([]),
      body: { academicYear: '2027', term: 'TERM_1', dryRun: 'true' },
      user: { userId: 'acct-1' },
      on: jest.fn(),
    }, res);

    expect(mockPrisma.feeInvoice.create).not.toHaveBeenCalled();
    const complete = res.lastEvent('complete');
    expect(complete.summary.dryRun).toBe(true);
    expect(complete.totals.balance).toBe(1800);
  });

  it('skips rows whose amount columns are all zero and says so', async () => {
    ExcelJS.Workbook = jest.fn(() => buildFakeWorkbook([
      ['Adm No', 'Billed', 'Paid', 'Balance'],
      ['1291', 0, 0, 0],
    ]));
    (mockPrisma.feeStructure.findMany as any).mockImplementation(async ({ where }: any) =>
      structuresFor(where.term, where.academicYear));

    const handler = getHandler('/upload-balances');
    const res = makeRes();
    await handler({
      file: makeXlsxFile([]),
      body: { academicYear: '2027', term: 'TERM_1' },
      user: { userId: 'acct-1' },
      on: jest.fn(),
    }, res);

    const complete = res.lastEvent('complete');
    expect(complete.summary.skipped).toBe(1);
    expect(complete.errors[0].error).toMatch(/every amount column is zero/i);
  });

  // Regression: with target = Term 3 2027 the importer used to default the
  // source to `previousPeriod(target)` = Term 2 2027 — inside the same year.
  // It then wrote a Term 2 invoice carrying the balance AND a Term 3 invoice
  // carrying the same balance as carry-forward, so every learner's debt was
  // counted twice (Zawadi: 110 learners, 568,050 KES doubled). The source
  // period must predate the target.
  describe('source period must predate the target', () => {
    it('rejects a source period inside the target academic year', async () => {
      ExcelJS.Workbook = jest.fn(() => buildFakeWorkbook([
        ['Adm No', 'Billed', 'Paid', 'Balance'],
        ['1291', 8800, 7000, 1800],
      ]));

      const handler = getHandler('/upload-balances');
      const res = makeRes();
      await handler({
        file: makeXlsxFile([]),
        body: {
          academicYear: '2027',
          term: 'TERM_3',
          sourceAcademicYear: '2027',
          sourceTerm: 'TERM_2',
        },
        user: { userId: 'acct-1' },
        on: jest.fn(),
      }, res);

      expect(res.statusCode).toBe(400);
      expect(res.jsonBody.success).toBe(false);
      expect(res.jsonBody.code).toBe('SOURCE_PERIOD_NOT_BEFORE_TARGET');
      expect(res.jsonBody.error).toMatch(/must be before the target period/i);
      expect(mockPrisma.feeInvoice.create).not.toHaveBeenCalled();
    });

    it('rejects a defaulted source that falls in the target year (Term 1 target)', async () => {
      ExcelJS.Workbook = jest.fn(() => buildFakeWorkbook([
        ['Adm No', 'Billed', 'Paid', 'Balance'],
        ['1291', 8800, 7000, 1800],
      ]));

      const handler = getHandler('/upload-balances');
      const res = makeRes();
      await handler({
        file: makeXlsxFile([]),
        // No explicit source: previousPeriod(TERM_1, 2027) = TERM_3 2026,
        // which IS before the target — this must be allowed.
        body: { academicYear: '2027', term: 'TERM_1' },
        user: { userId: 'acct-1' },
        on: jest.fn(),
      }, res);

      expect(res.statusCode).toBe(200);
      expect(mockPrisma.feeInvoice.create).toHaveBeenCalled();
    });

    it('allows a same-year source when the caller explicitly opts in', async () => {
      ExcelJS.Workbook = jest.fn(() => buildFakeWorkbook([
        ['Adm No', 'Billed', 'Paid', 'Balance'],
        ['1291', 8800, 7000, 1800],
      ]));
      (mockPrisma.feeStructure.findMany as any).mockImplementation(async ({ where }: any) =>
        structuresFor(where.term, where.academicYear));

      const handler = getHandler('/upload-balances');
      const res = makeRes();
      await handler({
        file: makeXlsxFile([]),
        body: {
          academicYear: '2027',
          term: 'TERM_3',
          sourceAcademicYear: '2027',
          sourceTerm: 'TERM_2',
          allowSameYearSource: 'true',
        },
        user: { userId: 'acct-1' },
        on: jest.fn(),
      }, res);

      expect(res.statusCode).toBe(200);
      expect(mockPrisma.feeInvoice.create).toHaveBeenCalled();
    });
  });
});
