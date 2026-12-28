import { Router, Response } from 'express';
import { AuthRequest } from '../../middleware/permissions.middleware';
import { rateLimit } from '../../middleware/enhanced-rateLimit.middleware';
import { auditLog } from '../../middleware/permissions.middleware';
import { Term, PaymentMethod, PaymentStatus } from '@prisma/client';
import prisma from '../../config/database';
import multer from 'multer';
import { accountingService } from '../../services/accounting.service';
import { buildLearnerMapFromAdmNos } from '../../services/admissionNumber.service';
import { overpaymentCreditService } from '../../services/overpayment-credit.service';
import { assertMpesaCodeUnused } from '../../services/mpesa-code.service';
import { calculateLearnerInvoice } from '../../services/learnerFeeConfiguration.service';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const ExcelJS: typeof import('exceljs') = require('exceljs');

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
});

// ─── Shared workbook parsing ─────────────────────────────────────────────────

const ADM_HEADER_KEYS = ['adm no', 'adm no.', 'admission number', 'admission no', 'adm', 'admno'];

export function normalizeHeaderKey(raw: unknown): string {
  return String(raw ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Resolve the header row index. Real school exports frequently carry 1-3 title
 * rows ("ZAWADI JUNIOR SCHOOL — TERM 3 2026 BALANCES") before the actual column
 * headers, so we scan the first few rows for the admission-number column rather
 * than assuming row 1.
 */
function detectHeaderRowIndex(allRows: string[][]): number {
  const scanLimit = Math.min(allRows.length, 8);
  for (let i = 0; i < scanLimit; i++) {
    const keys = allRows[i].map(normalizeHeaderKey);
    if (keys.some((k) => ADM_HEADER_KEYS.includes(k))) return i;
  }
  return 0;
}

export interface ParsedWorkbook {
  rows: Record<string, any>[];
  headers: string[];
  headerRowNumber: number;
}

async function parseWorkbookDetailed(buffer: Buffer): Promise<ParsedWorkbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as any);

  const ws = wb.worksheets[0];
  if (!ws) return { rows: [], headers: [], headerRowNumber: 1 };

  // Materialise the sheet so we can locate the header row before mapping.
  const allRows: string[][] = [];
  ws.eachRow((row: import('exceljs').Row) => {
    const values = (row.values as any[]).slice(1);
    allRows.push(values.map((v: any) => (v == null ? '' : String(v).trim())));
  });

  if (allRows.length === 0) return { rows: [], headers: [], headerRowNumber: 1 };

  const headerIndex = detectHeaderRowIndex(allRows);
  const headers = allRows[headerIndex].map((h) => h.trim());
  const headerRowNumber = headerIndex + 1;

  const rows: Record<string, any>[] = [];
  for (let i = headerIndex + 1; i < allRows.length; i++) {
    const values = allRows[i];
    const obj: Record<string, any> = {};
    let hasData = false;
    headers.forEach((h, col) => {
      if (!h) return;
      const val = values[col] ?? null;
      obj[h] = val === '' ? null : val;
      if (val != null && val !== '') hasData = true;
    });
    if (hasData) rows.push(obj);
  }

  return { rows, headers, headerRowNumber };
}

async function parseWorkbook(buffer: Buffer): Promise<Record<string, any>[]> {
  return (await parseWorkbookDetailed(buffer)).rows;
}

// ─── Lenient cell resolution ────────────────────────────────────────────────

/**
 * Case-insensitive, punctuation-tolerant column lookup. A school's spreadsheet
 * almost never matches the template exactly ("Adm No.", "ADM NO", "BALANCE ",
 * "Total Billed (KES)"), and the previous strict `row['Billed']` lookup silently
 * produced zero results for every such variant.
 */
export function resolveColumn(row: Record<string, any>, candidates: string[]): { value: any; key: string | null } {
  const normalizedRow = new Map<string, { value: any; key: string }>();
  for (const [key, value] of Object.entries(row)) {
    normalizedRow.set(normalizeHeaderKey(key), { value, key });
  }

  for (const candidate of candidates) {
    const target = normalizeHeaderKey(candidate);
    const exact = normalizedRow.get(target);
    if (exact) return { value: exact.value, key: exact.key };
  }
  // Second pass: substring match so "Total Billed (KES)" still resolves to "Billed".
  for (const candidate of candidates) {
    const target = normalizeHeaderKey(candidate);
    for (const [normKey, entry] of normalizedRow.entries()) {
      if (normKey.includes(target)) return { value: entry.value, key: entry.key };
    }
  }
  return { value: null, key: null };
}

function toNumber(raw: any): number | null {
  if (raw == null) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const cleaned = String(raw)
    .replace(/[,\s]/g, '')
    .replace(/^KES/i, '')
    .replace(/[()]/g, (m) => (m === '(' ? '-' : ''));
  if (cleaned === '' || cleaned === '-') return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

const ADM_COLUMN_CANDIDATES = ['Adm No', 'Admission Number', 'Admission No', 'Adm', 'AdmNo'];
const BILLED_COLUMN_CANDIDATES = ['Billed', 'Total Billed', 'Total Amount', 'Amount Billed', 'Fees Billed'];
const PAID_COLUMN_CANDIDATES = ['Paid', 'Total Paid', 'Amount Paid', 'Paid Amount'];
const BALANCE_COLUMN_CANDIDATES = ['Balance', 'Balances', 'Outstanding', 'Bal', 'Arrears'];
const TRANSPORT_BILLED_CANDIDATES = ['Transport Billed', 'Transport Charges', 'Transport'];
const TRANSPORT_PAID_CANDIDATES = ['Transport Paid'];

// Payment (bank transaction) column candidates. Used by upload-payments, which
// previously did exact `row['Amount']`-style lookups and so matched nothing
// when a school's sheet said "AMOUNT (KES)" or "Payment Date".
const PAYMENT_AMOUNT_CANDIDATES = ['Amount', 'Paid', 'Payment Amount', 'Amount Paid', 'Amount (KES)'];
const PAYMENT_DATE_CANDIDATES = ['Date', 'Payment Date', 'Transaction Date', 'Value Date'];
const PAYMENT_REFERENCE_CANDIDATES = ['Reference', 'Ref No', 'Ref', 'Reference Number', 'Transaction Ref', 'M-Pesa Code'];
const PAYMENT_MODE_CANDIDATES = ['Mode', 'Payment Method', 'Method', 'Payment Mode', 'Channel'];
const PAYMENT_ALLOCATION_CANDIDATES = ['Allocation', 'Allocate To', 'Allocate', 'Fee Type'];

interface NormalizedRow {
  admNo: string;
  billed: number;
  paid: number;
  balance: number;
  transportBilled: number;
  transportPaid: number;
  transportBalance: number;
}

function normalizeRow(row: Record<string, any>): NormalizedRow | null {
  const adm = resolveColumn(row, ADM_COLUMN_CANDIDATES).value;
  const admNo = String(adm ?? '').trim();
  if (!admNo || admNo.toLowerCase() === 'undefined' || admNo.toUpperCase() === 'TOTAL') return null;

  const billed = toNumber(resolveColumn(row, BILLED_COLUMN_CANDIDATES).value) ?? 0;
  const paid = toNumber(resolveColumn(row, PAID_COLUMN_CANDIDATES).value) ?? 0;
  const transportBilled = toNumber(resolveColumn(row, TRANSPORT_BILLED_CANDIDATES).value) ?? 0;
  const transportPaid = toNumber(resolveColumn(row, TRANSPORT_PAID_CANDIDATES).value) ?? 0;

  const balanceRaw = toNumber(resolveColumn(row, BALANCE_COLUMN_CANDIDATES).value);
  // Derive the balance when the file omits it.
  const derivedBalance = billed - paid;
  const balance = balanceRaw == null ? derivedBalance : balanceRaw;

  return {
    admNo,
    billed,
    paid,
    balance,
    transportBilled,
    transportPaid,
    transportBalance: transportBilled - transportPaid,
  };
}

// ─── Period arithmetic ──────────────────────────────────────────────────────

const TERM_ORDER: Term[] = ['TERM_1', 'TERM_2', 'TERM_3'];

/**
 * The period immediately before `term`/`academicYear`. Term 1 of a year rolls
 * back to Term 3 of the *previous* year — the same mapping used by
 * getPreviousTermContext() in fee.controller.ts.
 */
function previousPeriod(term: Term, academicYear: number): { term: Term; academicYear: number } {
  const index = TERM_ORDER.indexOf(term);
  if (index <= 0) return { term: 'TERM_3', academicYear: academicYear - 1 };
  return { term: TERM_ORDER[index - 1], academicYear };
}

function normalizeTermValue(raw: unknown): Term | null {
  const normalized = String(raw ?? '').toUpperCase().replace(/[\s-]/g, '_').replace(/_+/g, '_');
  if (normalized === 'TERM_1' || normalized === 'TERM1') return 'TERM_1';
  if (normalized === 'TERM_2' || normalized === 'TERM2') return 'TERM_2';
  if (normalized === 'TERM_3' || normalized === 'TERM3') return 'TERM_3';
  return null;
}

function termLabel(term: Term, academicYear: number): string {
  return `${term.replace('_', ' ')} ${academicYear}`;
}

function invoiceStatusFor(balance: number, paid: number): PaymentStatus {
  if (balance < -0.01) return 'OVERPAID';
  if (Math.abs(balance) <= 0.01) return 'PAID';
  if (paid > 0) return 'PARTIAL';
  return 'PENDING';
}

/**
 * Opening-balance invoices are numbered separately from the standard
 * INV-<year>-NNNNNN sequence so they can never collide with (or advance) the
 * live invoice numbering for that year.
 */
function buildOpeningInvoiceNumber(admNo: string, term: Term, academicYear: number): string {
  const safeAdm = admNo.replace(/[^A-Za-z0-9-]/g, '').toUpperCase();
  return `OB-${academicYear}-${term.replace('TERM_', 'T')}-${safeAdm}`;
}

/**
 * `archivedReason` stamped on the SOURCE-period "history" invoice the balance
 * importer writes alongside the target-period B/F placeholder.
 *
 * Those history rows carry the balance as REPORTED by the old system, while
 * the target placeholder carries the same balance again as carry-forward.
 * They must therefore never sit on the active fee roll: when they did, every
 * report that sums active invoices (fee stats, invoices list, defaulters)
 * counted each learner's B/F twice (Zawadi: 103 learners → 206 invoices,
 * 551,050 KES → 1,102,100 outstanding). They are kept only as history, out of
 * every active fee report — the same way inactive-student balances are.
 */
export const OPENING_BALANCE_SOURCE_REASON = 'OPENING_BALANCE_SOURCE';

/** Only B/F-only placeholders are safe to collapse; anything with a term fee stays. */
export function isOpeningBalancePlaceholder(invoice: {
  invoiceNumber?: string | null;
  totalAmount?: unknown;
  carryForwardAmount?: unknown;
  paidAmount?: unknown;
  studentAmount?: unknown;
  grossAmount?: unknown;
  sponsorAmount?: unknown;
  transportBilled?: unknown;
}): boolean {
  const number = String(invoice?.invoiceNumber || '');
  const paid = Number(invoice?.paidAmount || 0);
  if (paid !== 0) return false;
  if (number.startsWith('OB-')) return true;
  // A genuine invoice always carries amount data. Rows selected without amounts
  // (partial selects, mocks) are treated as real invoices, never as placeholders.
  const hasAmountData = invoice?.totalAmount !== undefined && invoice?.carryForwardAmount !== undefined;
  if (!hasAmountData) return false;
  const total = Number(invoice?.totalAmount || 0);
  const carried = Number(invoice?.carryForwardAmount || 0);
  // Inactive-balance carry-forward invoices: billed == carried-forward only.
  return carried > 0 && Math.abs(total - carried) < 0.01 && Number(invoice?.sponsorAmount || 0) === 0;
}

// ─── Endpoints ──────────────────────────────────────────────────────────────

/**
 * POST /api/bulk/fees/preview-balances
 * Read-only inspection of an uploaded file. Returns the detected column mapping,
 * row counts and period totals so the operator can confirm before writing.
 */
router.post(
  '/preview-balances',
  upload.single('file'),
  rateLimit({ windowMs: 60_000, maxRequests: 20 }),
  async (req: AuthRequest, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, error: 'No file uploaded' });
      }

      const parsed = await parseWorkbookDetailed(req.file.buffer);
      const normalized = parsed.rows
        .map(normalizeRow)
        .filter((r): r is NormalizedRow => r !== null);

      const admNos = Array.from(new Set(normalized.map((r) => r.admNo)));
      const learnerMap = admNos.length > 0 ? await buildLearnerMapFromAdmNos(admNos, prisma) : new Map();
      const unmatched = admNos.filter((adm) => !learnerMap.has(adm));

      const totals = normalized.reduce(
        (acc, r) => ({
          billed: acc.billed + r.billed,
          paid: acc.paid + r.paid,
          balance: acc.balance + r.balance,
          transportBilled: acc.transportBilled + r.transportBilled,
          transportPaid: acc.transportPaid + r.transportPaid,
        }),
        { billed: 0, paid: 0, balance: 0, transportBilled: 0, transportPaid: 0 }
      );

      const sampleRow = parsed.rows[0] ?? {};

      return res.json({
        success: true,
        data: {
          headers: parsed.headers,
          headerRowNumber: parsed.headerRowNumber,
          rawRowCount: parsed.rows.length,
          usableRowCount: normalized.length,
          matchedLearnerCount: admNos.length - unmatched.length,
          unmatchedCount: unmatched.length,
          unmatchedSample: unmatched.slice(0, 10),
          detectedColumns: {
            admNo: resolveColumn(sampleRow, ADM_COLUMN_CANDIDATES).key,
            billed: resolveColumn(sampleRow, BILLED_COLUMN_CANDIDATES).key,
            paid: resolveColumn(sampleRow, PAID_COLUMN_CANDIDATES).key,
            balance: resolveColumn(sampleRow, BALANCE_COLUMN_CANDIDATES).key,
            transportBilled: resolveColumn(sampleRow, TRANSPORT_BILLED_CANDIDATES).key,
            transportPaid: resolveColumn(sampleRow, TRANSPORT_PAID_CANDIDATES).key,
          },
          totals,
        },
      });
    } catch (error: any) {
      console.error('Preview Balances Error:', error);
      return res.status(500).json({ success: false, error: 'Failed to read the spreadsheet', details: error.message });
    }
  }
);

/**
 * POST /api/bulk/fees/upload-balances
 * Import Opening Balances (Cumulative Billed/Paid/Balance).
 *
 * Body:
 *   academicYear, term      — the TARGET period (e.g. 2027 / TERM_1)
 *   sourceAcademicYear?     — the period the figures were reported in
 *   sourceTerm?             — defaults to the period before the target
 *   writeSourcePeriod       — "false" to skip writing the source-period history
 *   dryRun                  — "true" reports what would happen, writes nothing
 *
 * The importer writes:
 *   1. the reported figures as the SOURCE-period invoice (history), stamped
 *      archived with archivedReason = OPENING_BALANCE_SOURCE so it never sits
 *      on the active fee roll, and
 *   2. a TARGET-period OPENING-BALANCE PLACEHOLDER carrying only the closing
 *      balance: totalAmount = balance = carryForwardAmount = carried balance.
 *      The term's own fees are NOT billed here.
 *
 * The target placeholder is the single point of truth for the imported B/F:
 * the source row holds the same balance as it was reported, so leaving it
 * active would count every learner's debt twice in fee reports.
 *
 * Bulk invoicing (POST /api/fees/invoices/bulk) later finds this placeholder,
 * prices the term fee through calculateLearnerInvoice and converts the same
 * invoice row into term fee + carry-forward. Until then the placeholder shows
 * as B/F only — which is exactly what the school expects while import runs
 * ahead of the term's billing run.
 *
 * The source period must predate the target. A source inside the target year
 * would write the same balance twice (once as source balance, once as
 * carry-forward) — production once double-counted 110 learners, 568,050 KES.
 */
router.post(
  '/upload-balances',
  upload.single('file'),
  rateLimit({ windowMs: 60_000, maxRequests: 5 }),
  auditLog('BULK_UPLOAD_FEE_BALANCES'),
  async (req: AuthRequest, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, error: 'No file uploaded' });
      }

      const { academicYear, term, sourceAcademicYear, sourceTerm } = req.body;
      const writeSourcePeriod = String(req.body.writeSourcePeriod ?? 'true').toLowerCase() !== 'false';
      const dryRun = String(req.body.dryRun ?? 'false').toLowerCase() === 'true';

      if (!academicYear || !term) {
        return res.status(400).json({ success: false, error: 'Academic year and term are required' });
      }

      const yearInt = parseInt(academicYear, 10);
      const targetTerm = normalizeTermValue(term);
      if (!Number.isInteger(yearInt) || !targetTerm) {
        return res.status(400).json({ success: false, error: `Invalid target period: ${term} ${academicYear}` });
      }

      const sourceYearInt = sourceAcademicYear ? parseInt(sourceAcademicYear, 10) : NaN;
      const sourceTermValue = sourceTerm ? normalizeTermValue(sourceTerm) : null;
      const resolvedSource =
        Number.isInteger(sourceYearInt) && sourceTermValue
          ? { term: sourceTermValue, academicYear: sourceYearInt }
          : previousPeriod(targetTerm, yearInt);

      // Refuse a source period inside the target year. A school migrating off
      // another system reports its closing balance from LAST year, so the source
      // must predate the target. When it did not, the importer wrote two invoices
      // for the same academic year — a source row carrying the balance and a
      // target row carrying the same balance again as carry-forward — and the
      // learner's debt was counted twice (Zawadi: 110 learners, 568,050 KES
      // double-counted). Callers that genuinely want a same-year pair can pass
      // `allowSameYearSource=true`, but nothing in the UI does.
      const allowSameYearSource =
        String(req.body.allowSameYearSource ?? 'false').toLowerCase() === 'true';
      if (!allowSameYearSource && resolvedSource.academicYear >= yearInt) {
        return res.status(400).json({
          success: false,
          error:
            `Source period ${termLabel(resolvedSource.term, resolvedSource.academicYear)} must be ` +
            `before the target period ${termLabel(targetTerm, yearInt)}. Balances imported from a ` +
            'previous system should come from an earlier year — importing within the same year ' +
            'records the same debt twice.',
          code: 'SOURCE_PERIOD_NOT_BEFORE_TARGET',
          resolvedSource,
          targetPeriod: { term: targetTerm, academicYear: yearInt },
        });
      }

      const parsed = await parseWorkbookDetailed(req.file.buffer);

      res.setHeader('Content-Type', 'application/x-ndjson');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      const results = {
        created: 0,
        updated: 0,
        failed: 0,
        skipped: 0,
        errors: [] as any[],
      };

      let isAborted = false;
      req.on('close', () => {
        if (!res.writableEnded) {
          isAborted = true;
          console.log('[BulkImport] Client disconnected. Aborting balance import...');
        }
      });

      const sendStatus = (type: string, payload: any) => {
        if (res.writableEnded) return;
        res.write(JSON.stringify({ type, ...payload }) + '\n');
      };

      // ── Pre-flight 1: does the file have a recognisable admission column? ──
      const admColumnKey =
        resolveColumn(parsed.rows[0] ?? {}, ADM_COLUMN_CANDIDATES).key ??
        parsed.headers.find((h) => ADM_HEADER_KEYS.includes(normalizeHeaderKey(h))) ??
        null;

      if (!admColumnKey) {
        sendStatus('error', {
          error:
            'Could not find an admission-number column in the spreadsheet. ' +
            `Detected columns: ${parsed.headers.filter(Boolean).join(', ') || '(none)'}. ` +
            'Expected one of: Adm No, Admission Number, Admission No.',
        });
        return res.end();
      }

      // ── Normalise every row, keeping row numbers for the error report ─────
      const usableRows: Array<{ rowNumber: number; data: NormalizedRow }> = [];
      for (const [index, raw] of parsed.rows.entries()) {
        const rowNumber = parsed.headerRowNumber + index + 1;
        const normalized = normalizeRow(raw);
        if (!normalized) {
          const rawAdm = resolveColumn(raw, ADM_COLUMN_CANDIDATES).value;
          const reason = String(rawAdm ?? '').trim()
            ? `Row skipped: "${String(rawAdm).trim()}" is not a usable admission number (total/subtotal row?)`
            : 'Row skipped: no admission number in this row';
          results.failed++;
          results.errors.push({ row: rowNumber, admNo: String(rawAdm ?? '').trim() || undefined, error: reason });
          continue;
        }
        if (
          normalized.billed === 0 &&
          normalized.paid === 0 &&
          normalized.balance === 0 &&
          normalized.transportBilled === 0 &&
          normalized.transportPaid === 0
        ) {
          results.skipped++;
          results.errors.push({
            row: rowNumber,
            admNo: normalized.admNo,
            error: 'Skipped: every amount column is zero or blank for this learner',
          });
          continue;
        }
        usableRows.push({ rowNumber, data: normalized });
      }

      const totalRows = usableRows.length;
      sendStatus('start', { total: totalRows });
      sendStatus('info', {
        message: `Reading ${termLabel(resolvedSource.term, resolvedSource.academicYear)} balances into ${termLabel(targetTerm, yearInt)}`,
      });

      // ── Pre-flight 2: learners ────────────────────────────────────────────
      const admNos = Array.from(new Set(usableRows.map((r) => r.data.admNo)));
      const learnerMap = admNos.length > 0 ? await buildLearnerMapFromAdmNos(admNos, prisma) : new Map();
      const unmatchedAdmNos = admNos.filter((adm) => !learnerMap.has(adm));
      const learners = Array.from(learnerMap.values());

      // ── Pre-flight 3: fee structures for both periods ─────────────────────
      const gradeFor = (grade: string): any => {
        if (grade === 'GRADE_10') return 'FORM_1';
        if (grade === 'GRADE_11') return 'FORM_2';
        if (grade === 'GRADE_12') return 'FORM_3';
        return grade;
      };
      const distinctGrades = Array.from(new Set(learners.map((l) => gradeFor(l.grade))));

      const loadStructures = async (t: Term, y: number) => {
        const found = await prisma.feeStructure.findMany({
          where: { grade: { in: distinctGrades as any }, term: t, academicYear: y, archived: false },
          include: { feeItems: { include: { feeType: true } } },
        });
        return new Map<string, { id: string; grade: any; name: string; feeItems: any[] }>(
          found.map((s) => [String(s.grade), s])
        );
      };

      const targetStructures = await loadStructures(targetTerm, yearInt);
      const sourceStructures = writeSourcePeriod
        ? await loadStructures(resolvedSource.term, resolvedSource.academicYear)
        : new Map<string, { id: string; grade: any; name: string; feeItems: any[] }>();

      // Which grades have learners in the file but no structure for the target period?
      const targetGradesInUse = new Set<string>();
      for (const learner of learners) targetGradesInUse.add(String(gradeFor(learner.grade)));
      const missingTargetGrades = Array.from(targetGradesInUse).filter((g) => !targetStructures.has(g));

      if (missingTargetGrades.length > 0) {
        const gradeList = missingTargetGrades.sort().join(', ');
        sendStatus('error', {
          error:
            `No fee structure exists for ${termLabel(targetTerm, yearInt)} for grade(s): ${gradeList}. ` +
            `Create or roll over the ${yearInt} fee structures first (Fee Structure > Copy from previous year), then re-run this import.`,
        });
        return res.end();
      }

      // ── Pre-flight 4: existing invoices for both periods ──────────────────
      const learnerIds = learners.map((l) => l.id);

      const loadInvoices = async (t: Term, y: number, includeArchived = false) => {
        const rows = await prisma.feeInvoice.findMany({
          where: {
            learnerId: { in: learnerIds },
            term: t,
            academicYear: y,
            ...(includeArchived ? {} : { archived: false }),
            status: { not: 'CANCELLED' as any },
          },
          select: { id: true, learnerId: true, invoiceNumber: true },
        });
        return new Map(rows.map((i) => [i.learnerId, i]));
      };

      const targetInvoiceMap = await loadInvoices(targetTerm, yearInt);
      // The source history rows are archived, so they must be looked up with
      // archived rows included — otherwise a re-import would create a second
      // archived copy next to the first one.
      const sourceInvoiceMap = writeSourcePeriod
        ? await loadInvoices(resolvedSource.term, resolvedSource.academicYear, true)
        : new Map<string, { id: string; learnerId: string; invoiceNumber: string }>();

      // ── Pre-flight 5: accounting cache ────────────────────────────────────
      sendStatus('info', { message: 'Initializing accounting cache...' });
      try {
        await accountingService.ensureDefaultAccountingSetup();
      } catch (e) {
        console.warn('[BulkImport] Failed to pre-warm accounting setup', e);
      }

      // ── Dry run: report and stop ──────────────────────────────────────────
      if (dryRun) {
        const totals = usableRows.reduce(
          (acc, r) => ({
            billed: acc.billed + r.data.billed,
            paid: acc.paid + r.data.paid,
            balance: acc.balance + r.data.balance,
          }),
          { billed: 0, paid: 0, balance: 0 }
        );
        sendStatus('complete', {
          summary: {
            totalRows: parsed.rows.length,
            usableRows: totalRows,
            created: 0,
            updated: 0,
            failed: results.failed,
            skipped: results.skipped,
            dryRun: true,
          },
          totals,
          errors: results.errors.slice(0, 50),
        });
        return res.end();
      }

      const userId = req.user!.userId;

      // ── Main loop ─────────────────────────────────────────────────────────
      for (const [index, entry] of usableRows.entries()) {
        if (isAborted) {
          console.log('[BulkImport] Stopping balance loop due to cancellation.');
          break;
        }

        const { rowNumber, data } = entry;
        let currentStudentName: string | undefined;

        const progress = () =>
          sendStatus('progress', {
            current: index + 1,
            total: totalRows,
            percent: Math.round(((index + 1) / Math.max(1, totalRows)) * 100),
          });

        try {
          const learner = learnerMap.get(data.admNo);
          if (!learner) {
            results.failed++;
            results.errors.push({ row: rowNumber, admNo: data.admNo, error: 'Student not found in registry' });
            progress();
            continue;
          }
          currentStudentName = `${learner.firstName} ${learner.lastName}`.trim();
          const mappedGrade = gradeFor(learner.grade);

          const targetStructure = targetStructures.get(String(mappedGrade));
          if (!targetStructure) {
            results.failed++;
            results.errors.push({
              row: rowNumber,
              admNo: data.admNo,
              studentName: currentStudentName,
              error: `No fee structure for grade ${learner.grade} in ${termLabel(targetTerm, yearInt)}`,
            });
            progress();
            continue;
          }

          // 1. Source-period history (what the old system reported).
          if (writeSourcePeriod) {
            const sourceStructure = sourceStructures.get(String(mappedGrade));
            if (!sourceStructure) {
              results.failed++;
              results.errors.push({
                row: rowNumber,
                admNo: data.admNo,
                studentName: currentStudentName,
                error: `No fee structure for grade ${learner.grade} in ${termLabel(resolvedSource.term, resolvedSource.academicYear)}; cannot record the reported history`,
              });
              progress();
              continue;
            }

            const existingSource = sourceInvoiceMap.get(learner.id);
            const sourcePayload = {
              totalAmount: data.billed,
              paidAmount: data.paid,
              balance: data.balance,
              transportBilled: data.transportBilled,
              transportPaid: data.transportPaid,
              transportBalance: data.transportBalance,
              status: invoiceStatusFor(data.balance, data.paid),
              // History only: the target placeholder is the single point of
              // truth for the imported B/F. Leaving this row active counted
              // the same balance twice in fee reports.
              archived: true,
              archivedAt: new Date(),
              archivedBy: userId,
              archivedReason: OPENING_BALANCE_SOURCE_REASON,
            };

            if (existingSource) {
              await prisma.feeInvoice.update({ where: { id: existingSource.id }, data: sourcePayload });
            } else {
              const created = await prisma.feeInvoice.create({
                data: {
                  ...sourcePayload,
                  invoiceNumber: buildOpeningInvoiceNumber(
                    data.admNo,
                    resolvedSource.term,
                    resolvedSource.academicYear
                  ),
                  learnerId: learner.id,
                  feeStructureId: sourceStructure.id,
                  term: resolvedSource.term,
                  academicYear: resolvedSource.academicYear,
                  dueDate: new Date(),
                  issuedBy: userId,
                },
              });
              sourceInvoiceMap.set(learner.id, {
                id: created.id,
                learnerId: learner.id,
                invoiceNumber: created.invoiceNumber,
              });
            }
          }

          // 2. Target-period OPENING-BALANCE PLACEHOLDER — B/F only.
          //
          //    This is deliberately not priced: totalAmount == balance ==
          //    carryForwardAmount == the reported balance. The placeholder is
          //    what the school sees as "Balance B/F" until its term billing
          //    run (bulk invoicing) converts it into a real invoice at term
          //    fee + carry-forward.
          //
          //    Writing term fee + B/F here (the earlier behaviour) auto-billed
          //    every imported student the moment the import ran — even when the
          //    school had not yet decided to bill that term.
          const carriedBalance = data.balance;
          // Negative carried balances are stored so the next invoice reduces by
          // the credit, but a placeholder only represents debt: clamp at 0.
          const openingBalance = Math.max(0, Number(carriedBalance || 0));
          const existingTarget = targetInvoiceMap.get(learner.id);

          const targetPayload = {
            carryForwardAmount: openingBalance,
            studentAmount: openingBalance,
            grossAmount: openingBalance,
            adjustmentAmount: 0,
            sponsorAmount: 0,
            sponsorPaidAmount: 0,
            sponsorBalance: 0,
            transportBilled: 0,
            transportPaid: 0,
            transportBalance: 0,
            totalAmount: openingBalance,
            balance: openingBalance,
            // A B/F-only invoice with a balance is outstanding money, so it is
            // PENDING — never PAID. Only a zero-balance row closes.
            status: invoiceStatusFor(openingBalance, 0),
          };

          if (existingTarget) {
            // Never overwrite a converted invoice (one that already carries a
            // term fee) with a zero-amount placeholder. A genuine re-import
            // only refreshes invoices that are still pure placeholders.
            const existingRow = await prisma.feeInvoice.findUnique({
              where: { id: existingTarget.id },
              select: { id: true, invoiceNumber: true, totalAmount: true, paidAmount: true, carryForwardAmount: true },
            });
            if (existingRow && !isOpeningBalancePlaceholder(existingRow)) {
              results.skipped++;
              results.errors.push({
                row: rowNumber,
                admNo: data.admNo,
                studentName: currentStudentName,
                error: `Skipped: ${existingRow.invoiceNumber} already carries a term fee; the imported B/F was not applied over it`,
              });
              progress();
              continue;
            }
            await prisma.feeInvoice.update({ where: { id: existingTarget.id }, data: targetPayload });
            results.updated++;
          } else {
            const created = await prisma.feeInvoice.create({
              data: {
                ...targetPayload,
                invoiceNumber: buildOpeningInvoiceNumber(data.admNo, targetTerm, yearInt),
                learnerId: learner.id,
                feeStructureId: targetStructure.id,
                term: targetTerm,
                academicYear: yearInt,
                dueDate: new Date(),
                paidAmount: 0,
                issuedBy: userId,
              },
            });
            targetInvoiceMap.set(learner.id, {
              id: created.id,
              learnerId: learner.id,
              invoiceNumber: created.invoiceNumber,
            });
            results.created++;
          }

          progress();
        } catch (err: any) {
          results.failed++;
          results.errors.push({
            row: rowNumber,
            admNo: data.admNo,
            studentName: currentStudentName,
            error: err.message,
          });
          progress();
        }
      }

      // ── Final result ──────────────────────────────────────────────────────
      const accountedFor = results.created + results.updated + results.failed + results.skipped;
      if (accountedFor < parsed.rows.length) {
        results.errors.push({
          row: 0,
          error: `${parsed.rows.length - accountedFor} row(s) were not processed (import was cancelled or interrupted)`,
        });
      }

      sendStatus('complete', {
        summary: {
          totalRows: parsed.rows.length,
          usableRows: totalRows,
          matchedLearners: learners.length,
          unmatchedLearners: unmatchedAdmNos.length,
          ...results,
        },
        targetPeriod: { term: targetTerm, academicYear: yearInt },
        sourcePeriod: resolvedSource,
        errors: results.errors.slice(0, 50),
      });
      res.end();
    } catch (error: any) {
      console.error('Upload Balances Error:', error);
      if (!res.writableEnded) {
        res.write(JSON.stringify({ type: 'error', error: 'Failed to process import', details: error.message }) + '\n');
        res.end();
      }
    }
  }
);

/**
 * POST /api/bulk/fees/upload-payments
 * Import Daily Bank Payments (Transaction rows)
 */
router.post(
  '/upload-payments',
  upload.single('file'),
  rateLimit({ windowMs: 60_000, maxRequests: 5 }),
  auditLog('BULK_UPLOAD_FEE_PAYMENTS'),
  async (req: AuthRequest, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, error: 'No file uploaded' });
      }

      // Expected columns: Adm No, Date, Amount, Reference, Method
      const { academicYear, term } = req.body;
      const parsed = await parseWorkbookDetailed(req.file.buffer);
      const data = parsed.rows;
      await accountingService.ensureDefaultAccountingSetup();

      // Set headers for streaming NDJSON
      res.setHeader('Content-Type', 'application/x-ndjson');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      const results = { processed: 0, failed: 0, skipped: 0, errors: [] as any[] };

      // [CANCELLATION SUPPORT] Monitor for client disconnect
      let isAborted = false;
      req.on('close', () => {
        if (!res.writableEnded) {
          isAborted = true;
          console.log('[BulkImport] Client disconnected. Aborting payment import...');
        }
      });

      // Helper to send progress
      const sendStatus = (type: string, payload: any) => {
        if (res.writableEnded) return;
        res.write(JSON.stringify({ type, ...payload }) + '\n');
      };

      // ── Pre-flight: is this actually a PAYMENTS file? ──────────────────────
      //
      // Every lookup below is lenient (resolveColumn) so a school's own header
      // spellings — "Adm No.", "ADMISSION NO", "AMOUNT (KES)" — still resolve.
      // Previously these were exact `row['Adm No']` lookups, so a file whose
      // header was "Adm No." (trailing dot) matched nothing: the pre-filter
      // dropped every row and the import reported totalRows: 0, processed: 0,
      // failed: 0 — indistinguishable from a successful empty import. A wrong
      // file (e.g. a Fee Balances sheet) must fail loudly instead.
      const admKey =
        resolveColumn(data[0] ?? {}, ADM_COLUMN_CANDIDATES).key ??
        parsed.headers.find((h) => ADM_HEADER_KEYS.includes(normalizeHeaderKey(h))) ??
        null;
      const amountKey = resolveColumn(data[0] ?? {}, PAYMENT_AMOUNT_CANDIDATES).key;

      if (!admKey || !amountKey) {
        const missing = [!admKey && 'an admission-number column', !amountKey && 'an Amount column']
          .filter(Boolean)
          .join(' and ');
        const detected = parsed.headers.filter(Boolean).join(', ') || '(none)';
        sendStatus('error', {
          error:
            `This file cannot be imported as payments: missing ${missing}. ` +
            `Detected columns: ${detected}. ` +
            'Payments need an admission number and an Amount. ' +
            'If this is a Fee Balances sheet (Adm No + Balance), import it as opening balances instead.',
        });
        return res.end();
      }

      // 5. Process Main Loop (Now using in-memory lookups)
      // [FIX] Pre-filter for honest progress
      const filteredData = data.filter((row) => {
        const adm = String(resolveColumn(row, ADM_COLUMN_CANDIDATES).value ?? '').trim();
        return adm && adm.toLowerCase() !== 'undefined' && adm.toUpperCase() !== 'TOTAL';
      });

      const totalRows = filteredData.length;
      sendStatus('start', { total: totalRows });

      // A payments file where every row was dropped by the pre-filter is a
      // column-mapping failure, not an empty file. Say so instead of
      // reporting a clean zero.
      if (totalRows === 0) {
        sendStatus('error', {
          error:
            `No usable payment rows found: the file has ${data.length} data row(s), but none carried an ` +
            `admission number in the "${admKey}" column. Check that the sheet is a payments list ` +
            '(one row per payment) rather than a balances summary.',
        });
        return res.end();
      }

      for (const [index, row] of filteredData.entries()) {
        if (isAborted) {
          console.log('[BulkImport] Stopping payment loop due to cancellation.');
          break;
        }

        let currentAdmNo = '';
        let currentStudentName: string | undefined;

        try {
          const admNo = String(resolveColumn(row, ADM_COLUMN_CANDIDATES).value ?? '').trim();
          currentAdmNo = admNo;
          if (!admNo || admNo.toLowerCase() === 'undefined') {
             results.skipped++;
             results.errors.push({ row: index + 3, error: 'Skipped: no admission number in this row' });
             sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });
             continue;
          }

          const amountRaw = resolveColumn(row, PAYMENT_AMOUNT_CANDIDATES).value;
          const dateRaw = resolveColumn(row, PAYMENT_DATE_CANDIDATES).value;
          const refRaw = resolveColumn(row, PAYMENT_REFERENCE_CANDIDATES).value;
          const modeRaw = resolveColumn(row, PAYMENT_MODE_CANDIDATES).value;
          const allocationRaw = resolveColumn(row, PAYMENT_ALLOCATION_CANDIDATES).value;

          if (!amountRaw) {
             results.skipped++;
             results.errors.push({ row: index + 3, admNo, error: 'Skipped: no Amount column value in this row' });
             sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });
             continue;
          }

          const amount = parseFloat(String(amountRaw).replace(/,/g, ''));
          if (isNaN(amount) || amount <= 0) {
             results.failed++;
             results.errors.push({ row: index + 3, admNo, error: `Invalid amount "${String(amountRaw).trim()}"` });
             sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });
             continue;
          }

          let parsedPaymentMethod: any = 'CASH'; // Default to cash
          if (modeRaw) {
             const m = String(modeRaw).toUpperCase().trim();
             if (m.includes('MPESA') || m.includes('M-PESA') || m.includes('M PESA')) parsedPaymentMethod = 'MPESA';
             else if (m.includes('BANK')) parsedPaymentMethod = 'BANK_TRANSFER';
             else if (m.includes('CHEQUE')) parsedPaymentMethod = 'CHEQUE';
             else if (m.includes('CARD') || m.includes('DEBIT') || m.includes('CREDIT')) parsedPaymentMethod = 'CARD';
             else parsedPaymentMethod = 'OTHER';
          }

          const learner = await (async () => {
            const exact = await prisma.learner.findUnique({ where: { admissionNumber: admNo } });
            if (exact) return exact;
            const { resolveAdmissionNumber } = await import('../../services/admissionNumber.service');
            return resolveAdmissionNumber(admNo, prisma);
          })();
          if (!learner) {
            results.failed++;
            results.errors.push({ row: index + 3, admNo, error: 'Student not found' });
            sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });
            continue;
          }
          currentStudentName = `${learner.firstName} ${learner.lastName}`;

          // Use active invoice
          const invoice = await prisma.feeInvoice.findFirst({
            where: { learnerId: learner.id, term: term as Term, academicYear: parseInt(academicYear), archived: false },
            orderBy: { createdAt: 'desc' }
          });

          if (!invoice) {
            results.failed++;
            results.errors.push({ row: index + 3, admNo, studentName: currentStudentName, error: `No active invoice for ${term} found` });
            sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });
            continue;
          }

          // Generate a unique receipt number
          const randStr = Math.random().toString(36).substring(2, 6).toUpperCase();
          const receiptNumber = `RCP-${Date.now().toString().slice(-4)}${randStr}`;

          const passedAllocation = String(allocationRaw || '').toUpperCase().trim();
          const paymentDate = dateRaw ? new Date(dateRaw) : new Date();
          if (Number.isNaN(paymentDate.getTime())) throw new Error('Invalid payment date');

          // Record the payment, allocation, invoice update and ledger entry as
          // one unit. A failed ledger post leaves the row retryable, not half
          // imported into the learner account.
          const payment = await prisma.$transaction(async (tx) => {
            const currentInvoice = await tx.feeInvoice.findUnique({ where: { id: invoice.id } });
            if (!currentInvoice || currentInvoice.archived || ['CANCELLED', 'WAIVED'].includes(currentInvoice.status)) {
              throw new Error('Invoice is no longer available for payment');
            }
            // M-Pesa transaction codes are unique: a bulk file that repeats a
            // code already recorded on another payment must fail the row
            // rather than book the money twice.
            await assertMpesaCodeUnused(tx, parsedPaymentMethod, refRaw);
            const totalBalance = Math.max(0, Number(currentInvoice.balance || 0));
            const currentTransportBal = Math.max(0, Number(currentInvoice.transportBalance || 0));
            const currentTuitionBal = Math.max(0, totalBalance - currentTransportBal);
            if (amount > totalBalance + 0.01) {
              throw new Error(`Payment exceeds the outstanding balance of KES ${totalBalance.toLocaleString()}`);
            }

            let tuitionChunk = 0;
            let transportChunk = 0;
            if (passedAllocation === 'TRANSPORT') {
              if (amount > currentTransportBal + 0.01) throw new Error('Payment exceeds the outstanding transport balance');
              transportChunk = amount;
            } else if (passedAllocation === 'TUITION') {
              if (amount > currentTuitionBal + 0.01) throw new Error('Payment exceeds the outstanding tuition balance');
              tuitionChunk = amount;
            } else {
              tuitionChunk = Math.min(amount, currentTuitionBal);
              transportChunk = amount - tuitionChunk;
              if (transportChunk > currentTransportBal + 0.01) throw new Error('Payment exceeds the outstanding invoice balance');
            }

            const createdPayment = await tx.feePayment.create({
              data: {
                receiptNumber,
                invoiceId: invoice.id,
                amount: amount,
                transportAmount: transportChunk,
                paymentMethod: parsedPaymentMethod,
                referenceNumber: refRaw ? String(refRaw) : undefined,
                paymentDate,
                notes: 'Bulk imported payment',
                recordedBy: req.user!.userId
              }
            });

            await tx.feeInvoice.update({
              where: { id: invoice.id },
              data: {
                paidAmount: { increment: amount },
                balance: { decrement: amount },
                transportPaid: { increment: transportChunk },
                transportBalance: { decrement: transportChunk }
              }
            });

            const freshInvoice = await tx.feeInvoice.findUnique({ where: { id: invoice.id } });
            if (freshInvoice) {
               const status = Number(freshInvoice.paidAmount) > Number(freshInvoice.totalAmount)
                 ? 'OVERPAID'
                 : Number(freshInvoice.balance) <= 0 && Number(freshInvoice.sponsorBalance || 0) <= 0
                   ? 'PAID'
                   : Number(freshInvoice.paidAmount) > 0 || Number(freshInvoice.sponsorPaidAmount || 0) > 0
                     ? 'PARTIAL'
                     : 'PENDING';
               await tx.feeInvoice.update({
                  where: { id: invoice.id },
                  data: { status }
               });
            }

            await accountingService.postFeePaymentToLedger(createdPayment, parsedPaymentMethod, tx);
            await overpaymentCreditService.detectAndPostOverpayment(invoice.id, createdPayment.id, tx);
            return createdPayment;
          }, { isolationLevel: 'Serializable' });

          results.processed++;

          // [PROGRESS UPDATE]
          sendStatus('progress', {
            current: index + 1,
            total: totalRows,
            percent: Math.round(((index + 1) / totalRows) * 100)
          });

        } catch (err: any) {
          results.failed++;
          results.errors.push({ row: index + 3, admNo: currentAdmNo, studentName: currentStudentName, error: err.message });
          sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });
        }
      }

      // [FINAL RESULT]
      sendStatus('complete', {
        summary: {
          totalRows: filteredData.length,
          rawRowCount: data.length,
          usableRowCount: filteredData.length,
          ...results,
        },
        errors: results.errors.slice(0, 50)
      });
      res.end();
    } catch (error: any) {
      console.error('Upload Payments Error:', error);
      res.write(JSON.stringify({ type: 'error', error: 'Failed to process payments', details: error.message }) + '\n');
      res.end();
    }
  }
);

/**
 * POST /api/bulk/fees/upload-waivers
 * Import Bulk Waivers (Adjustments for past periods)
 */
router.post(
  '/upload-waivers',
  upload.single('file'),
  rateLimit({ windowMs: 60_000, maxRequests: 5 }),
  auditLog('BULK_UPLOAD_FEE_WAIVERS'),
  async (req: AuthRequest, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, error: 'No file uploaded' });
      }

      const { academicYear, term } = req.body;
      const data = await parseWorkbook(req.file.buffer);

      // Set headers for streaming NDJSON
      res.setHeader('Content-Type', 'application/x-ndjson');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      const results = { processed: 0, failed: 0, skipped: 0, errors: [] as any[] };

      // [CANCELLATION SUPPORT] Monitor for client disconnect
      let isAborted = false;
      req.on('close', () => {
        if (!res.writableEnded) {
          isAborted = true;
          console.log('[BulkImport] Client disconnected. Aborting waiver import...');
        }
      });

      // Helper to send progress
      const sendStatus = (type: string, payload: any) => {
        if (!res.writableEnded) {
          res.write(JSON.stringify({ type, ...payload }) + '\n');
        }
      };

      // Filter data and skip "TOTAL" rows or empty ones
      const filteredData = data.filter(row => {
        const adm = String(row['Adm No'] ?? row['Admission Number'] ?? '').trim();
        return adm && adm !== 'undefined' && adm.toUpperCase() !== 'TOTAL';
      });

      const totalRows = filteredData.length;
      sendStatus('start', { total: totalRows });

      for (const [index, row] of filteredData.entries()) {
        if (isAborted) break;

        let currentAdmNo = '';
        let currentStudentName: string | undefined;

        try {
          const admNo = String(row['Adm No'] ?? row['Admission Number'] ?? '').trim();
          currentAdmNo = admNo;
          const amountRaw = row['Waiver'] ?? row['Amount'] ?? row['Amount Waived'];
          const dateRaw = row['Date'] ?? row['Waiver Date'];
          const reason = row['Reason'] ?? row['Notes'] ?? `Bulk Adjustment for ${term} ${academicYear}`;

          if (!amountRaw || amountRaw === 0) {
            results.skipped++;
            results.errors.push({ row: index + 3, admNo, error: 'Skipped: no waiver amount in this row' });
            sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });
            continue;
          }

          const amount = parseFloat(String(amountRaw).replace(/,/g, ''));
          if (isNaN(amount) || amount <= 0) {
            results.failed++;
            results.errors.push({ row: index + 3, admNo, error: `Invalid waiver amount "${String(amountRaw).trim()}"` });
            sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });
            continue;
          }

          const learner = await (async () => {
            const exact = await prisma.learner.findUnique({ where: { admissionNumber: admNo } });
            if (exact) return exact;
            const { resolveAdmissionNumber } = await import('../../services/admissionNumber.service');
            return resolveAdmissionNumber(admNo, prisma);
          })();
          if (!learner) {
            results.failed++;
            results.errors.push({ row: index + 3, admNo, error: 'Student not found' });
            sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });
            continue;
          }
          currentStudentName = `${learner.firstName} ${learner.lastName}`;

          // Find relevant invoice for the period
          const invoice = await prisma.feeInvoice.findFirst({
            where: {
              learnerId: learner.id,
              term: term as Term,
              academicYear: parseInt(academicYear),
              archived: false
            },
            orderBy: { createdAt: 'desc' }
          });

          if (!invoice) {
            results.failed++;
            results.errors.push({ row: index + 3, admNo, studentName: currentStudentName, error: `No invoice found for ${term} ${academicYear}` });
            sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });
            continue;
          }

          // [FIX] cumulative waiver check to avoid over-waiving
          const approvedAggregate = await prisma.feeWaiver.aggregate({
            where: { invoiceId: invoice.id, status: 'APPROVED', archived: false },
            _sum: { amountWaived: true }
          });
          const alreadyWaived = Number(approvedAggregate._sum.amountWaived ?? 0);

          if (alreadyWaived + amount > Number(invoice.totalAmount)) {
             results.failed++;
             results.errors.push({
               row: index + 3,
               admNo,
               studentName: currentStudentName,
               error: `Waiver amount exceeds remaining invoice total (Already waived: ${alreadyWaived})`
             });
             sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });
             continue;
          }

          // Create waiver and update invoice in transaction
          const waiver = await prisma.$transaction(async (tx) => {
            const createdWaiver = await tx.feeWaiver.create({
              data: {
                invoiceId: invoice.id,
                amountWaived: amount,
                reason: String(reason),
                status: 'APPROVED',
                waiverCategory: 'OTHER',
                createdById: req.user!.userId,
                approvedById: req.user!.userId,
                approvedAt: dateRaw ? new Date(dateRaw) : new Date(),
                createdAt: dateRaw ? new Date(dateRaw) : new Date()
              }
            });

            // Re-read invoice for fresh balance
            const freshInv = await tx.feeInvoice.findUnique({ where: { id: invoice.id } });
            const newBalance = Math.max(0, Number(freshInv!.balance) - amount);

            let newStatus: PaymentStatus;
            if (newBalance <= 0) {
              newStatus = Number(freshInv!.paidAmount) > 0 ? 'PAID' : 'WAIVED';
            } else if (Number(freshInv!.paidAmount) > 0) {
              newStatus = 'PARTIAL';
            } else {
              newStatus = 'PENDING';
            }

            await tx.feeInvoice.update({
              where: { id: invoice.id },
              data: {
                balance: newBalance,
                status: newStatus
              }
            });

            return createdWaiver;
          });

          // Sync with Ledger
          try {
             await accountingService.postFeeWaiverToLedger(waiver);
          } catch (e) {
             console.error(`Ledger sync failed for waiver ${waiver.id}`, e);
          }

          results.processed++;
          sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });

        } catch (err: any) {
          results.failed++;
          results.errors.push({ row: index + 3, admNo: currentAdmNo, studentName: currentStudentName, error: err.message });
          sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });
        }
      }

      sendStatus('complete', {
        summary: { totalRows: filteredData.length, ...results },
        errors: results.errors.slice(0, 50)
      });
      res.end();
    } catch (error: any) {
      console.error('Upload Waivers Error:', error);
      if (!res.writableEnded) {
        res.write(JSON.stringify({ type: 'error', error: 'Failed to process waivers', details: error.message }) + '\n');
        res.end();
      }
    }
  }
);

/**
 * POST /api/bulk/fees/upload-transport
 * Append Transport Fees to existing invoices by Admission Number.
 * Only updates students who are marked as isTransportStudent.
 * Columns: Adm No, Transport Billed
 */
router.post(
  '/upload-transport',
  upload.single('file'),
  rateLimit({ windowMs: 60_000, maxRequests: 5 }),
  auditLog('BULK_UPLOAD_TRANSPORT_FEES'),
  async (req: AuthRequest, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, error: 'No file uploaded' });
      }

      const { academicYear, term } = req.body;
      if (!academicYear || !term) {
        return res.status(400).json({ success: false, error: 'academicYear and term are required' });
      }

      const data = await parseWorkbook(req.file.buffer);

      res.setHeader('Content-Type', 'application/x-ndjson');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      const results = { updated: 0, skipped: 0, failed: 0, errors: [] as any[] };

      let isAborted = false;
      req.on('close', () => {
        if (!res.writableEnded) {
          isAborted = true;
        }
      });

      const sendStatus = (type: string, payload: any) => {
        res.write(JSON.stringify({ type, ...payload }) + '\n');
      };

      const filteredData = data.filter(row => {
        const adm = String(row['Adm No'] ?? row['Admission Number'] ?? '').trim();
        return adm && adm !== 'undefined';
      });

      const totalRows = filteredData.length;
      sendStatus('start', { total: totalRows });

      for (const [index, row] of filteredData.entries()) {
        if (isAborted) break;

        let currentAdmNo = '';
        try {
          const admNo = String(row['Adm No'] ?? row['Admission Number'] ?? '').trim();
          currentAdmNo = admNo;

          const tBilledRaw = row['Transport Billed'] ?? row['TransportBilled'] ?? row['Charges'] ?? row['Billed'];
          const tPaidRaw = row['Transport Paid'] ?? row['TransportPaid'] ?? row['Paid'];
          const tBalRaw = row['Transport Balance'] ?? row['Bal'] ?? row['Balance'];
          if (!tBilledRaw) {
            results.skipped++;
            results.errors.push({ row: index + 3, admNo, error: 'Skipped: no transport charge in this row' });
            sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });
            continue;
          }

          const tBilled = parseFloat(String(tBilledRaw).replace(/,/g, '')) || 0;
          const tPaid = tPaidRaw ? (parseFloat(String(tPaidRaw).replace(/,/g, '')) || 0) : 0;
          const tBalDerived = tBalRaw ? (parseFloat(String(tBalRaw).replace(/,/g, '')) || 0) : Math.max(0, tBilled - tPaid);
          if (tBilled <= 0) {
            results.skipped++;
            results.errors.push({ row: index + 3, admNo, error: 'Skipped: transport charge is zero' });
            sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });
            continue;
          }

          // Find learner — must be a transport student
          const learner = await prisma.learner.findUnique({
            where: { admissionNumber: admNo },
            select: { id: true, isTransportStudent: true, firstName: true, lastName: true }
          });

          if (!learner) {
            results.failed++;
            results.errors.push({ row: index + 3, admNo, error: 'Student not found' });
            sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });
            continue;
          }

          if (!learner.isTransportStudent) {
            // Auto-enroll them as transport students when transport fees are being imported
            await prisma.learner.update({
              where: { id: learner.id },
              data: { isTransportStudent: true }
            });
          }

          // Find the active invoice for this term
          const invoice = await prisma.feeInvoice.findFirst({
            where: {
              learnerId: learner.id,
              term: term as Term,
              academicYear: parseInt(academicYear),
              archived: false
            },
            orderBy: { createdAt: 'desc' }
          });

          if (!invoice) {
            results.failed++;
            results.errors.push({ row: index + 3, admNo, error: `No active invoice for ${term} ${academicYear}` });
            sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });
            continue;
          }

          // Append/overwrite transport billed on the invoice
          await prisma.feeInvoice.update({
            where: { id: invoice.id },
            data: {
              transportBilled: tBilled,
              transportPaid: tPaid,
              transportBalance: tBalDerived
            }
          });

          results.updated++;
          sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });

        } catch (err: any) {
          results.failed++;
          results.errors.push({ row: index + 3, admNo: currentAdmNo, error: err.message });
          sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });
        }
      }

      sendStatus('complete', {
        summary: { totalRows: filteredData.length, ...results },
        errors: results.errors.slice(0, 50)
      });
      res.end();
    } catch (error: any) {
      console.error('Upload Transport Error:', error);
      if (!res.writableEnded) {
        res.write(JSON.stringify({ type: 'error', error: 'Failed to process transport import', details: error.message }) + '\n');
        res.end();
      }
    }
  }
);

export default router;
