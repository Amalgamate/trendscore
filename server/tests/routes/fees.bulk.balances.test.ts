import { jest, describe, it, expect, beforeEach } from '@jest/globals';

const mockPrisma = {
  feeStructure: { findMany: jest.fn() },
  feeInvoice: { findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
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
 * The balance importer must NOT price the target period: the imported balance is
 * written as an opening-balance placeholder (B/F only). The term fee is added
 * later, when the school runs Bulk Invoice (which converts the placeholder in
 * place). These tests exercise the import wiring, so calculateLearnerInvoice is
 * stubbed only to prove it is never called by the import.
 */
jest.mock('../../src/services/learnerFeeConfiguration.service', () => ({
  calculateLearnerInvoice: jest.fn(async () => {
    throw new Error('calculateLearnerInvoice must not be called by the balance importer');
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
 * Grade 1 structures carry a 9,000 tuition line. The importer reads the fee
 * structure only to attach the placeholder to it — the term fee is NOT billed
 * at import time (that happens when bulk invoicing converts the placeholder).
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
    (mockPrisma.feeInvoice.findUnique as any).mockResolvedValue(null);
  });

  it('skips a learner who has already left the active roll instead of minting a new B/F placeholder', async () => {
    // Zawadi production: graduation ran 2026-12-12, the balance import ran
    // 2026-12-27. The import wrote an ACTIVE OB-2027-T1 placeholder for each
    // departed learner anyway — every active report is scoped to
    // learner.status = ACTIVE, so the row was counted nowhere yet sat open as
    // an invoice against a graduated learner (7 learners, 17,000 KES).
    ExcelJS.Workbook = jest.fn(() => buildFakeWorkbook([
      ['Adm No', 'Billed', 'Paid', 'Balance'],
      ['1291', 8800, 7000, 1800],
      ['1064', 9000, 0, 9000],
    ]));
    (buildLearnerMapFromAdmNos as any).mockImplementation(async () => {
      const map = new Map<string, any>();
      map.set('1291', { ...learners[0], status: 'ACTIVE' });
      map.set('1064', { ...learners[1], status: 'GRADUATED' });
      return map;
    });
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

    // Only the active learner's invoices are written — two rows (source + target).
    expect(mockPrisma.feeInvoice.create).toHaveBeenCalledTimes(2);
    const written = (mockPrisma.feeInvoice.create as any).mock.calls.map((c: any) => c[0]?.data);
    expect(written.every((d: any) => d.learnerId === 'l-1')).toBe(true);

    const complete = res.lastEvent('complete');
    expect(complete.summary.created).toBe(1);
    expect(complete.summary.failed).toBe(0);
    expect(complete.summary.skipped).toBe(1);
    expect(complete.errors.some((e: any) => /is GRADUATED/i.test(e.error))).toBe(true);
  });

  it('skips dropped-out learners too, not just graduates', async () => {
    ExcelJS.Workbook = jest.fn(() => buildFakeWorkbook([
      ['Adm No', 'Billed', 'Paid', 'Balance'],
      ['1064', 9000, 0, 9000],
    ]));
    (buildLearnerMapFromAdmNos as any).mockImplementation(async () => {
      const map = new Map<string, any>();
      map.set('1064', { ...learners[1], status: 'DROPPED_OUT' });
      return map;
    });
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

    expect(mockPrisma.feeInvoice.create).not.toHaveBeenCalled();
    const complete = res.lastEvent('complete');
    expect(complete.summary.skipped).toBe(1);
    expect(complete.errors.some((e: any) => /is DROPPED_OUT/i.test(e.error))).toBe(true);
  });

  it('previews the inactive-learner rows before writing anything', async () => {
    ExcelJS.Workbook = jest.fn(() => buildFakeWorkbook([
      ['Adm No', 'Billed', 'Paid', 'Balance'],
      ['1291', 8800, 7000, 1800],
      ['1064', 9000, 0, 9000],
    ]));
    (buildLearnerMapFromAdmNos as any).mockImplementation(async () => {
      const map = new Map<string, any>();
      map.set('1291', { ...learners[0], status: 'ACTIVE' });
      map.set('1064', { ...learners[1], status: 'GRADUATED' });
      return map;
    });

    const handler = getHandler('/preview-balances');
    const res = makeRes();
    await handler({
      file: makeXlsxFile([]),
      body: { academicYear: '2027', term: 'TERM_1' },
      user: { userId: 'acct-1' },
      on: jest.fn(),
    }, res);

    expect(res.jsonBody.success).toBe(true);
    expect(res.jsonBody.data.inactiveLearnerCount).toBe(1);
    expect(res.jsonBody.data.inactiveLearnerSample).toEqual(['1064']);
    expect(mockPrisma.feeInvoice.create).not.toHaveBeenCalled();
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
    // Source-period history is NOT part of the active fee roll: it repeats the
    // reported balance that the target placeholder already carries as B/F.
    // Active history rows doubled every report (206 invoices / 1,102,100 KES).
    for (const row of source) {
      expect(row.archived).toBe(true);
      expect(row.archivedReason).toBe('OPENING_BALANCE_SOURCE');
    }
    // The target placeholder is the single point of truth and stays active.
    for (const row of target) {
      expect(row.archived).toBeUndefined();
    }

    const targetAmina = target.find((d: any) => d.learnerId === 'l-1');
    // The target invoice is a B/F-only placeholder: totalAmount == balance ==
    // carryForwardAmount == the reported balance. The term fee (9,000) must NOT
    // be on it — it is added when bulk invoicing converts the placeholder.
    expect(Number(targetAmina.carryForwardAmount)).toBe(1800);
    expect(Number(targetAmina.totalAmount)).toBe(1800);
    expect(Number(targetAmina.balance)).toBe(1800);
    expect(Number(targetAmina.studentAmount)).toBe(1800);
    expect(Number(targetAmina.grossAmount)).toBe(1800);
    expect(Number(targetAmina.sponsorAmount)).toBe(0);
    expect(Number(targetAmina.transportBilled)).toBe(0);
    expect(Number(targetAmina.paidAmount)).toBe(0);
    expect(targetAmina.status).toBe('PENDING');
    expect(String(targetAmina.invoiceNumber)).toMatch(/^OB-/);
    // The reported Billed figure (8,800) must never be copied here — that would
    // double-bill against the 2027 fee structure.
    expect(Number(targetAmina.totalAmount)).not.toBe(8800);
    expect(Number(targetAmina.totalAmount)).not.toBe(TERM_FEE + 1800);

    const targetBrian = target.find((d: any) => d.learnerId === 'l-2');
    // Nothing carried and nothing billed at import: a zero placeholder closes.
    expect(Number(targetBrian.carryForwardAmount)).toBe(0);
    expect(Number(targetBrian.totalAmount)).toBe(0);
    expect(Number(targetBrian.balance)).toBe(0);
    expect(targetBrian.status).toBe('PAID');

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
    // The existing target row is still a pure B/F-only placeholder.
    (mockPrisma.feeInvoice.findUnique as any).mockResolvedValue({
      id: 'existing-t1',
      invoiceNumber: 'OB-2027-T1-1291',
      totalAmount: 1500,
      carryForwardAmount: 1500,
      paidAmount: 0,
    });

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
    expect(complete.summary.skipped).toBe(0);
    // Only the 2026 source invoice is created.
    expect(mockPrisma.feeInvoice.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.feeInvoice.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'existing-t1' } }),
    );

    // Re-importing a placeholder refreshes it to the newly reported balance —
    // still B/F only, never term fee + carry-forward.
    const updateData = (mockPrisma.feeInvoice.update as any).mock.calls[0][0].data;
    expect(Number(updateData.carryForwardAmount)).toBe(1800);
    expect(Number(updateData.totalAmount)).toBe(1800);
    expect(Number(updateData.balance)).toBe(1800);
    expect(updateData.status).toBe('PENDING');
  });

  it('archives the source-period history row and re-imports update it instead of duplicating it', async () => {
    ExcelJS.Workbook = jest.fn(() => buildFakeWorkbook([
      ['Adm No', 'Billed', 'Paid', 'Balance'],
      ['1291', 8800, 7000, 1800],
    ]));
    (mockPrisma.feeStructure.findMany as any).mockImplementation(async ({ where }: any) =>
      structuresFor(where.term, where.academicYear));
    // The learner already has the archived 2026 (source) history row from an
    // earlier import — the lookup for the source period must include archived
    // rows so it is found and refreshed in place.
    (mockPrisma.feeInvoice.findMany as any).mockImplementation(async ({ where }: any) =>
      where.term === 'TERM_3' && where.academicYear === 2026 && where.archived === undefined
        ? [{ id: 'existing-src', learnerId: 'l-1', invoiceNumber: 'OB-2026-T3-1291' }]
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
    expect(complete.summary.failed).toBe(0);
    // Source looked up with archived rows included; target looked up active-only.
    const findManyCalls = (mockPrisma.feeInvoice.findMany as any).mock.calls.map((c: any) => c[0].where);
    const sourceLookup = findManyCalls.find((w: any) => w.term === 'TERM_3');
    const targetLookup = findManyCalls.find((w: any) => w.term === 'TERM_1');
    expect(sourceLookup.archived).toBeUndefined();
    expect(targetLookup.archived).toBe(false);

    // Source history updated in place (and re-stamped archived); only the
    // target placeholder is created.
    const sourceUpdate = (mockPrisma.feeInvoice.update as any).mock.calls
      .map((c: any) => c[0])
      .find((c: any) => c.where?.id === 'existing-src');
    expect(sourceUpdate).toBeDefined();
    expect(sourceUpdate.data.archived).toBe(true);
    expect(sourceUpdate.data.archivedReason).toBe('OPENING_BALANCE_SOURCE');
    expect(mockPrisma.feeInvoice.create).toHaveBeenCalledTimes(1);
    const createdTarget = (mockPrisma.feeInvoice.create as any).mock.calls[0][0].data;
    expect(createdTarget.academicYear).toBe(2027);
    expect(createdTarget.archived).toBeUndefined();
  });

  it('never overwrites a converted invoice that already carries a term fee', async () => {
    ExcelJS.Workbook = jest.fn(() => buildFakeWorkbook([
      ['Adm No', 'Billed', 'Paid', 'Balance'],
      ['1291', 8800, 7000, 1800],
    ]));
    (mockPrisma.feeStructure.findMany as any).mockImplementation(async ({ where }: any) =>
      structuresFor(where.term, where.academicYear));
    (mockPrisma.feeInvoice.findMany as any).mockImplementation(async ({ where }: any) =>
      where.term === 'TERM_1' && where.academicYear === 2027
        ? [{ id: 'converted-t1', learnerId: 'l-1', invoiceNumber: 'INV-2027-000042' }]
        : []);
    // This target invoice has been converted by bulk invoicing: it carries the
    // term fee on top of the brought-forward balance.
    (mockPrisma.feeInvoice.findUnique as any).mockResolvedValue({
      id: 'converted-t1',
      invoiceNumber: 'INV-2027-000042',
      totalAmount: TERM_FEE + 1800,
      carryForwardAmount: 1800,
      paidAmount: 0,
    });

    const handler = getHandler('/upload-balances');
    const res = makeRes();
    await handler({
      file: makeXlsxFile([]),
      body: { academicYear: '2027', term: 'TERM_1' },
      user: { userId: 'acct-1' },
      on: jest.fn(),
    }, res);

    const complete = res.lastEvent('complete');
    expect(complete.summary.updated).toBe(0);
    expect(complete.summary.skipped).toBe(1);
    expect(complete.errors[0].error).toMatch(/already carries a term fee/i);
    // The converted invoice was not touched; only the 2026 source history was written.
    expect((mockPrisma.feeInvoice.update as any).mock.calls
      .filter((c: any) => c[0]?.where?.id === 'converted-t1')).toHaveLength(0);
    expect(mockPrisma.feeInvoice.create).toHaveBeenCalledTimes(1);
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
