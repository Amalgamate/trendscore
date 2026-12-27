import { jest, describe, it, expect, beforeEach } from '@jest/globals';

/**
 * Behavioural checks for server/scripts/archive-opening-balance-sources.ts —
 * the repair path for schools that imported fee balances BEFORE the importer
 * started archiving its source-period history rows.
 *
 * The script is run against a fake in-memory Prisma so we can assert which
 * rows it archives (and which it deliberately leaves on the active roll).
 */

type Row = {
  id: string;
  invoiceNumber: string;
  learnerId: string;
  term: string;
  academicYear: number;
  totalAmount: number;
  paidAmount: number;
  balance: number;
  archived: boolean;
  archivedReason: string | null;
  learner?: { admissionNumber: string; firstName: string; lastName: string };
};

const learnerA = { admissionNumber: '1060', firstName: 'Ada', lastName: 'One' };
const learnerB = { admissionNumber: '1061', firstName: 'Ben', lastName: 'Two' };
const learnerC = { admissionNumber: '1062', firstName: 'Cat', lastName: 'Three' };
const learnerD = { admissionNumber: '1063', firstName: 'Dan', lastName: 'Four' };

const row = (over: Partial<Row> & Pick<Row, 'id' | 'invoiceNumber' | 'learnerId' | 'term' | 'academicYear' | 'totalAmount'>): Row => ({
  paidAmount: 0,
  balance: over.totalAmount,
  archived: false,
  archivedReason: null,
  ...over,
});

function makeStore(): Row[] {
  return [
    // A: active source row + B/F placeholder → archive the source.
    row({ id: 'a-src', invoiceNumber: 'OB-2026-T3-1060', learnerId: 'la', term: 'TERM_3', academicYear: 2026, totalAmount: 0, paidAmount: 0, balance: 500, learner: learnerA }),
    row({ id: 'a-tgt', invoiceNumber: 'OB-2027-T1-1060', learnerId: 'la', term: 'TERM_1', academicYear: 2027, totalAmount: 500, balance: 500, learner: learnerA }),
    // B: source row with NO later placeholder → leave active.
    row({ id: 'b-src', invoiceNumber: 'OB-2026-T3-1061', learnerId: 'lb', term: 'TERM_3', academicYear: 2026, totalAmount: 700, paidAmount: 700, balance: 0, learner: learnerB }),
    // C: source row already archived → untouched.
    row({ id: 'c-src', invoiceNumber: 'OB-2026-T3-1062', learnerId: 'lc', term: 'TERM_3', academicYear: 2026, totalAmount: 900, balance: 900, archived: true, archivedReason: 'OPENING_BALANCE_SOURCE', learner: learnerC }),
    // D: source row whose later period is a priced term invoice (not a placeholder) → leave active.
    row({ id: 'd-src', invoiceNumber: 'OB-2026-T3-1063', learnerId: 'ld', term: 'TERM_3', academicYear: 2026, totalAmount: 0, balance: 400, learner: learnerD }),
    row({ id: 'd-inv', invoiceNumber: 'INV-2027-000001', learnerId: 'ld', term: 'TERM_1', academicYear: 2027, totalAmount: 9400, balance: 400, learner: learnerD }),
    // A normal invoice in the same period → never touched.
    row({ id: 'x-inv', invoiceNumber: 'INV-2026-000010', learnerId: 'la', term: 'TERM_3', academicYear: 2026, totalAmount: 9000, balance: 0, learner: learnerA }),
  ];
}

let store: Row[] = [];
const mockPrisma: any = {
  feeInvoice: { findMany: jest.fn(), updateMany: jest.fn() },
  changeHistory: { create: jest.fn() },
  $disconnect: jest.fn(),
};

jest.mock('../../src/config/database', () => ({ __esModule: true, default: mockPrisma }));
jest.mock('../../src/routes/bulk/fees.bulk', () => ({
  OPENING_BALANCE_SOURCE_REASON: 'OPENING_BALANCE_SOURCE',
  isOpeningBalancePlaceholder: (inv: any) =>
    Number(inv?.paidAmount || 0) === 0 && String(inv?.invoiceNumber || '').startsWith('OB-'),
}));
jest.mock('fs', () => ({
  __esModule: true,
  default: { mkdirSync: jest.fn(), writeFileSync: jest.fn() },
  mkdirSync: jest.fn(),
  writeFileSync: jest.fn(),
}));

/** Run the script with the given argv and wait until its promise chain drains. */
async function runScript(argv: string[]) {
  const originalArgv = process.argv;
  process.argv = ['node', 'archive-opening-balance-sources.ts', ...argv];
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require('../../scripts/archive-opening-balance-sources');
  });
  process.argv = originalArgv;
  await new Promise((resolve) => setTimeout(resolve, 25));
}

/** Row ids the script asked to archive, in call order. */
const archivedIds = () => mockPrisma.feeInvoice.updateMany.mock.calls.map((c: any) => c[0].where.id);

describe('scripts/archive-opening-balance-sources', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    store = makeStore();
    mockPrisma.feeInvoice.findMany.mockImplementation(async () => store);
    mockPrisma.feeInvoice.updateMany.mockImplementation(async ({ where, data }: any) => {
      const target = store.find((r) => r.id === where.id && r.archived === where.archived);
      if (!target) return { count: 0 };
      Object.assign(target, data);
      return { count: 1 };
    });
    mockPrisma.changeHistory.create.mockResolvedValue({});
    mockPrisma.$disconnect.mockResolvedValue(undefined);
  });

  it('dry-run reports candidates and writes nothing', async () => {
    await runScript(['--dry-run']);
    expect(mockPrisma.feeInvoice.findMany).toHaveBeenCalled();
    expect(mockPrisma.feeInvoice.updateMany).not.toHaveBeenCalled();
    expect(mockPrisma.changeHistory.create).not.toHaveBeenCalled();
    expect(store.find((r) => r.id === 'a-src')!.archived).toBe(false);
  });

  it('archives only the source row that sits beside a B/F placeholder', async () => {
    await runScript(['--yes']);
    expect(archivedIds()).toEqual(['a-src']);
    const a = store.find((r) => r.id === 'a-src')!;
    expect(a.archived).toBe(true);
    expect(a.archivedReason).toBe('OPENING_BALANCE_SOURCE');
    // Untouched rows: the placeholder, the orphan, the already-archived row,
    // the priced-invoice learner, and ordinary invoices.
    for (const id of ['a-tgt', 'b-src', 'c-src', 'd-src', 'd-inv', 'x-inv']) {
      expect(store.find((r) => r.id === id)!.archived).toBe(id === 'c-src');
    }
    // Amounts are never rewritten — the row is history only.
    expect(a.balance).toBe(500);
    expect(mockPrisma.changeHistory.create).not.toHaveBeenCalled();
  });

  it('records ChangeHistory when an actor is supplied', async () => {
    await runScript(['--yes', '--actor', 'user-1']);
    expect(mockPrisma.changeHistory.create).toHaveBeenCalledTimes(1);
    const data = mockPrisma.changeHistory.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ entityType: 'FeeInvoice', entityId: 'a-src', changedBy: 'user-1' });
  });

  it('scopes by period and admission range', async () => {
    await runScript(['--yes', '--year', '2027', '--term', 'TERM_1']);
    expect(mockPrisma.feeInvoice.findMany).toHaveBeenCalled();
    expect(mockPrisma.feeInvoice.updateMany).not.toHaveBeenCalled();

    await runScript(['--yes', '--adm', '1061-1063']);
    expect(mockPrisma.feeInvoice.updateMany).not.toHaveBeenCalled();
  });

  it('leaves both rows alone when two opening-balance rows feed the same placeholder', async () => {
    // Two Term 3 rows for the same learner — e.g. an import re-run under a
    // different admission number or a manual duplicate — both see the one
    // Term 1 2027 placeholder. The script must not guess which one it replaces.
    store.push(row({ id: 'zzz-a-src-0', invoiceNumber: 'OB-2026-T3-1060B', learnerId: 'la', term: 'TERM_3', academicYear: 2026, totalAmount: 0, balance: 500, learner: learnerA }));
    await runScript(['--yes']);
    expect(archivedIds()).toEqual([]);
    expect(store.find((r) => r.id === 'a-src')!.archived).toBe(false);
    expect(store.find((r) => r.id === 'zzz-a-src-0')!.archived).toBe(false);
  });

  it('treats a zero-balance closing row as a valid successor placeholder', async () => {
    // A learner whose balance was settled in Term 3 2026 carries 0 into
    // Term 1 2027 — the source row still belongs to the imported history.
    store = store.filter((r) => r.learnerId !== 'la');
    store.push(row({ id: 'e-src', invoiceNumber: 'OB-2026-T3-1070', learnerId: 'le', term: 'TERM_3', academicYear: 2026, totalAmount: 0, balance: 0, learner: { admissionNumber: '1070', firstName: 'Eve', lastName: 'Five' } }));
    store.push(row({ id: 'e-close', invoiceNumber: 'OB-2027-T1-1070', learnerId: 'le', term: 'TERM_1', academicYear: 2027, totalAmount: 0, balance: 0, learner: { admissionNumber: '1070', firstName: 'Eve', lastName: 'Five' } }));
    await runScript(['--yes']);
    expect(archivedIds()).toEqual(['e-src']);
  });
});
