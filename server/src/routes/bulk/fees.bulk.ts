import { Router, Response } from 'express';
import { AuthRequest } from '../../middleware/permissions.middleware';
import { rateLimit } from '../../middleware/enhanced-rateLimit.middleware';
import { auditLog } from '../../middleware/permissions.middleware';
import { Term } from '@prisma/client';
import prisma from '../../config/database';
import multer from 'multer';
import { accountingService } from '../../services/accounting.service';
import { overpaymentCreditService } from '../../services/overpayment-credit.service';
import { assertMpesaCodeUnused } from '../../services/mpesa-code.service';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const ExcelJS: typeof import('exceljs') = require('exceljs');

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
});

// ─── Shared workbook parsing ─────────────────────────────────────────────────

const ADM_HEADER_KEYS = ['adm no', 'adm no.', 'admission number', 'admission no', 'adm', 'admno'];

function normalizeHeaderKey(raw: unknown): string {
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

async function parseWorkbook(buffer: Buffer): Promise<Record<string, any>[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as any);

  const ws = wb.worksheets[0];
  if (!ws) return [];

  // Materialise the sheet so we can locate the header row before mapping.
  const allRows: string[][] = [];
  ws.eachRow((row: import('exceljs').Row) => {
    const values = (row.values as any[]).slice(1);
    allRows.push(values.map((v: any) => (v == null ? '' : String(v).trim())));
  });

  if (allRows.length === 0) return [];

  const headerIndex = detectHeaderRowIndex(allRows);
  const headers = allRows[headerIndex].map((h) => h.trim());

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

  return rows;
}

// ─── Endpoints ──────────────────────────────────────────────────────────────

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
      const data = await parseWorkbook(req.file.buffer);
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
        res.write(JSON.stringify({ type, ...payload }) + '\n');
      };

      // 5. Process Main Loop (Now using in-memory lookups)
      // [FIX] Pre-filter for honest progress
      const filteredData = data.filter(row => {
        const adm = String(row['Adm No'] ?? row['Admission Number'] ?? '').trim();
        return adm && adm !== 'undefined';
      });

      const totalRows = filteredData.length;
      sendStatus('start', { total: totalRows });

      for (const [index, row] of filteredData.entries()) {
        if (isAborted) {
          console.log('[BulkImport] Stopping payment loop due to cancellation.');
          break;
        }

        let currentAdmNo = '';
        let currentStudentName: string | undefined;

        try {
          const admNo = String(row['Adm No'] ?? row['Admission Number'] ?? '').trim();
          currentAdmNo = admNo;
          if (!admNo || admNo === 'undefined') {
             results.skipped++;
             results.errors.push({ row: index + 3, error: 'Skipped: no admission number in this row' });
             sendStatus('progress', { current: index + 1, total: totalRows, percent: Math.round(((index + 1) / totalRows) * 100) });
             continue;
          }

          const amountRaw = row['Amount'] ?? row['Paid'];
          const dateRaw = row['Date'] ?? row['Payment Date'];
          const refRaw = row['Reference'] ?? row['Ref No'];
          const modeRaw = row['Mode'] ?? row['Payment Method'] ?? row['Method'];
          const allocationRaw = row['Allocation'] ?? row['Allocate To'];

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
        summary: { totalRows: filteredData.length, ...results },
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

export default router;
