/**
 * Fee Management Controller
 * Handles fee structures, invoices, and payments for a single-tenant environment
 *
 * Fixes applied:
 *  1. Transport amount now uses resolveTransportAmount() from fee.service — single source of truth
 *     shared with the auto-generation path (was diverging between service and controller).
 *  2. getAllInvoices pagination guard: pages/limit are safe when limit='all'.
 *  3. FeeStructure.grade / .term treated as optional throughout (schema allows Grade? / Term?).
 *  4. WAIVED and CANCELLED PaymentStatus values are now wired up:
 *       - cancelInvoice() sets status → CANCELLED
 *       - (WAIVED is applied by feeWaiver.controller on full-waiver approval)
 *  5. SmsService calls are all via the static sendSms() — no instance-method divergence.
 *  6. updateInvoice() added (Task 3 — P2): PATCH /invoices/:id allows editing
 *     dueDate and adjusting totalAmount/balance before any payment is recorded.
 *  7. recordPayment() now returns receiptData in the response (Task 4 — P2):
 *     a structured payload that the frontend can use to render/download a PDF receipt,
 *     since server-side PDF generation is deprecated on the current hosting environment.
 */

import { Response } from 'express';
import { PaymentMethod, PaymentStatus } from '@prisma/client';
import prisma from '../config/database';
import { PRODUCT_DISPLAY_NAME } from '../config/productIdentity';
import { ApiError } from '../utils/error.util';
import { AuthRequest } from '../middleware/permissions.middleware';
import { SmsService } from '../services/sms.service';
import { whatsappService } from '../services/whatsapp.service';
import { accountingService } from '../services/accounting.service';
import { overpaymentCreditService } from '../services/overpayment-credit.service';
import { complianceService } from '../services/compliance.service';
import { EmailService } from '../services/email.service';
import { calculateLearnerInvoice } from '../services/learnerFeeConfiguration.service';
import { parentAccessService } from '../services/parent-access.service';
import { getInstitutionType } from '../utils/institutionNormalizer';
import { SchoolNotificationTriggerService, resolveParentUserId } from '../services/school-notification-trigger.service';
import { assertCanViewFeeRecord } from '../services/finance-access.service';
import { invalidateParentDashboardCache } from '../services/payment-resolver.service';
import { listInactiveBalances } from '../services/inactiveBalance.service';
import { assertMpesaCodeUnused } from '../services/mpesa-code.service';
import { isOpeningBalancePlaceholder } from '../routes/bulk/fees.bulk';

import logger from '../utils/logger';
function normalizeEnumValue(value?: string): string | undefined {
  if (!value) return undefined;
  const normalized = String(value).trim().toUpperCase().replace(/\s+/g, '_');
  return normalized
    .replace(/GRADE[_-]?(\d+)/, 'GRADE_$1')
    .replace(/TERM[_-]?(\d+)/, 'TERM_$1');
}

const INVOICE_NUMBER_RETRY_COUNT = 3;
const RECEIPT_NUMBER_RETRY_COUNT = 3;
const VALID_FEE_PAYMENT_METHODS = new Set(['CASH', 'MPESA', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'OTHER']);
const BULK_INVOICE_CALCULATION_CONCURRENCY = Number(process.env.BULK_INVOICE_CALCULATION_CONCURRENCY || 10);
const BULK_INVOICE_TRANSACTION_TIMEOUT_MS = Number(process.env.BULK_INVOICE_TRANSACTION_TIMEOUT_MS || 60000);
const BULK_INVOICE_TRANSACTION_MAX_WAIT_MS = Number(process.env.BULK_INVOICE_TRANSACTION_MAX_WAIT_MS || 10000);

function normalizeFeePaymentMethod(value: unknown): PaymentMethod {
  const raw = String(value || '').trim().toUpperCase();
  const normalizedInput = raw.replace(/[\s-]+/g, '_');
  const normalized = normalizedInput === 'M_PESA' ? 'MPESA' : normalizedInput;
  if (!VALID_FEE_PAYMENT_METHODS.has(normalized)) {
    throw new ApiError(400, 'Choose cash, M-Pesa, bank transfer, cheque, card, or other payment.');
  }
  return normalized as PaymentMethod;
}

function getPreviousTermContext(termRaw: string, academicYearRaw: number): { term: string; academicYear: number } | null {
  const term = normalizeEnumValue(termRaw);
  const academicYear = Number(academicYearRaw);
  if (!term || !academicYear) return null;
  if (term === 'TERM_2') return { term: 'TERM_1', academicYear };
  if (term === 'TERM_3') return { term: 'TERM_2', academicYear };
  if (term === 'TERM_1') return { term: 'TERM_3', academicYear: academicYear - 1 };
  return null;
}

const SECONDARY_GRADE_CODES = ['GRADE10', 'GRADE11', 'GRADE12', 'GRADE_10', 'GRADE_11', 'GRADE_12', 'FORM_1', 'FORM_2', 'FORM_3', 'FORM_4'] as const;

/**
 * Narrows an invoice `where` clause to the caller's institution.
 *
 * Exported because the waiver controller needs the identical filter: a waiver
 * carries no grade of its own, so its institution scope has to arrive through
 * `invoice.learner`. Two copies of this logic would drift apart.
 */
export function applyInvoiceInstitutionScope(req: AuthRequest, whereClause: any = {}) {
  const institutionType = getInstitutionType(req);
  const learnerFilter: any = { archived: false, status: 'ACTIVE' };

  // If the query already filters by a specific grade, we use it, otherwise apply scope
  if (whereClause.learner?.grade) {
    learnerFilter.grade = whereClause.learner.grade;
  } else {
    if (institutionType === 'SECONDARY') {
      learnerFilter.OR = [
        { grade: { in: [...SECONDARY_GRADE_CODES] as any } },
        { grade: { startsWith: 'FORM' } }
      ];
    } else {
      learnerFilter.NOT = {
        OR: [
          { grade: { in: [...SECONDARY_GRADE_CODES] as any } },
          { grade: { startsWith: 'FORM' } }
        ]
      };
    }
  }

  whereClause.learner = {
    ...(whereClause.learner || {}),
    ...learnerFilter
  };

  return whereClause;
}


function parseStandardInvoiceSequence(raw: string | null, academicYear: number): number {
  if (!raw) return 0;
  const match = raw.match(new RegExp(`^INV-${academicYear}-(\\d{6})$`));
  return match ? parseInt(match[1], 10) : 0;
}

async function getMaxStandardInvoiceSequence(client: any, academicYear: number): Promise<number> {
  const invoiceNumbers = await client.feeInvoice.findMany({
    where: {
      academicYear,
      invoiceNumber: { startsWith: `INV-${academicYear}-` }
    },
    select: { invoiceNumber: true }
  });

  return invoiceNumbers.reduce(
    (max: number, invoice: { invoiceNumber: string | null }) =>
      Math.max(max, parseStandardInvoiceSequence(invoice.invoiceNumber, academicYear)),
    0
  );
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const limit = Math.max(1, Math.floor(concurrency) || 1);
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex++;
      results[currentIndex] = await mapper(items[currentIndex], currentIndex);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker())
  );

  return results;
}

async function getNextInvoiceNumber(client: any, academicYear: number): Promise<string> {
  const nextSequence = await getMaxStandardInvoiceSequence(client, academicYear) + 1;
  return `INV-${academicYear}-${String(nextSequence).padStart(6, '0')}`;
}

async function createInvoiceWithSafeNumber(client: any, invoiceData: any, include: any): Promise<any> {
  const invoiceNumber = await getNextInvoiceNumber(client, invoiceData.academicYear);
  return client.feeInvoice.create({
    data: { ...invoiceData, invoiceNumber },
    include
  });
}

async function acquireInvoiceGenerationLock(client: any, academicYear: number): Promise<void> {
  // Invoice numbers are sequential per academic year. A transaction-scoped
  // advisory lock also makes the active-invoice check and insert atomic across
  // concurrent single and bulk generation requests.
  const lockKey = `trendscore:fee-invoice-generation:${academicYear}`;
  // Cast the PostgreSQL void result so Prisma can deserialize the query row.
  await client.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS lock_result`;
}

export class FeeController {
  /** Bell and push alert to a learner's parent. Never throws. */
  private tellParent = async (learnerId: string, title: string, message: string): Promise<void> => {
    try {
      const userId = await resolveParentUserId(learnerId);
      if (userId) {
        await SchoolNotificationTriggerService.dispatch({ userId }, { title, message, link: '/app/parent-portal-fees', metadata: { module: 'FEES' } });
      }
    } catch (error: any) {
      logger.warn('[FeeController] Parent alert failed:', error?.message);
    }
  };

  async getAssignedLearnerFeeSummaries(req: AuthRequest, res: Response) {
    const teacherId = req.user?.userId;
    if (!teacherId || req.user?.role !== 'TEACHER') throw new ApiError(403, 'This view is only available to teachers.');
    const enrollments = await prisma.classEnrollment.findMany({
      where: { active: true, archived: false, class: { active: true, archived: false, OR: [{ teacherId }, { teacherAssignments: { some: { teacherId } } }] } },
      select: { learnerId: true },
      distinct: ['learnerId'],
    });
    const learnerIds = enrollments.map((item) => item.learnerId);
    const learners = await prisma.learner.findMany({
      where: { id: { in: learnerIds }, archived: false, status: 'ACTIVE' },
      select: {
        id: true, firstName: true, lastName: true, admissionNumber: true, grade: true, stream: true,
        feeInvoices: { where: { archived: false, status: { not: 'CANCELLED' } }, select: { id: true, balance: true, status: true, term: true, academicYear: true } },
      },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    });
    return res.json({ success: true, data: learners.map(({ feeInvoices, ...learner }) => ({
      ...learner,
      balance: feeInvoices.reduce((total, invoice) => total + Number(invoice.balance || 0), 0),
      openInvoiceCount: feeInvoices.filter((invoice) => Number(invoice.balance || 0) > 0).length,
    })) });
  }

  async searchCashierLearners(req: AuthRequest, res: Response) {
    const rawSearch = String(req.query.search || '').trim();
    if (rawSearch.length < 2) {
      return res.json({ success: true, data: [], message: 'Enter at least two characters to find a learner.' });
    }
    const institutionType = getInstitutionType(req);
    const learners = await prisma.learner.findMany({
      where: {
        archived: false,
        institutionType,
        OR: [
          { firstName: { contains: rawSearch, mode: 'insensitive' } },
          { lastName: { contains: rawSearch, mode: 'insensitive' } },
          { middleName: { contains: rawSearch, mode: 'insensitive' } },
          { admissionNumber: { contains: rawSearch, mode: 'insensitive' } },
        ],
      },
      select: { id: true, firstName: true, middleName: true, lastName: true, admissionNumber: true, grade: true, stream: true },
      take: 20,
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    });
    return res.json({ success: true, data: learners });
  }

  // ─── Fee Structures ────────────────────────────────────────────────────────

  async getAllFeeStructures(req: AuthRequest, res: Response) {
    const { academicYear, term, grade, active } = req.query;
    const where: any = {};

    if (academicYear) where.academicYear = parseInt(academicYear as string);
    if (term) where.term = normalizeEnumValue(term as string) || term;
    if (grade) where.grade = normalizeEnumValue(grade as string) || grade;
    if (active !== undefined) where.active = active === 'true';

    const feeStructures = await prisma.feeStructure.findMany({
      where,
      include: { feeItems: { include: { feeType: true } } } as any,
      // Most recently created / edited fee structure first (product rule).
      orderBy: [{ updatedAt: 'desc' }, { academicYear: 'desc' }, { term: 'asc' }, { grade: 'asc' }]
    });

    res.json({ success: true, data: feeStructures, count: feeStructures.length });
  }

  async createFeeStructure(req: AuthRequest, res: Response) {
    const { name, description, feeItems, grade, term, academicYear, mandatory, active } = req.body;
    const userId = req.user!.userId;

    // grade and term are optional (a school-wide structure has neither)
    const normalizedGrade = grade ? (normalizeEnumValue(grade) || grade) : null;
    const normalizedTerm  = term  ? (normalizeEnumValue(term)  || term)  : null;

    if (!name || !feeItems || !Array.isArray(feeItems) || feeItems.length === 0 || !academicYear) {
      throw new ApiError(400, 'Missing required fields: name, feeItems, academicYear');
    }

    const existing = await prisma.feeStructure.findFirst({
      where: {
        name,
        academicYear,
        ...(normalizedTerm  ? { term: normalizedTerm as any }   : { term: null  as any }),
        ...(normalizedGrade ? { grade: normalizedGrade as any } : { grade: null as any })
      }
    });
    if (existing) throw new ApiError(400, 'Fee structure already exists for this period');

    const feeStructure = await prisma.feeStructure.create({
      data: {
        name,
        description,
        grade: normalizedGrade as any,
        term: normalizedTerm as any,
        academicYear,
        mandatory: mandatory !== undefined ? mandatory : true,
        active: active !== undefined ? active : true,
        createdBy: userId,
        feeItems: {
          create: feeItems.map((item: any) => ({
            feeTypeId: item.feeTypeId,
            amount: item.amount,
            mandatory: item.mandatory !== undefined ? item.mandatory : true
          }))
        } as any
      },
      include: { feeItems: { include: { feeType: true } } } as any
    });

    res.status(201).json({ success: true, data: feeStructure });
  }

  /**
   * Clone fee structures from a source academic year into a target year.
   *
   * Year-end rollover: a school should not have to retype 27 fee structures
   * (9 grades x 3 terms) every January. This copies every structure for the
   * requested grade (or all grades) into the target year, carrying the real
   * fee items forward instead of the hardcoded seed ladder.
   *
   * Idempotent by design: the `(grade, term, academicYear)` unique constraint
   * means a re-run fills only the gaps and never double-creates. Structures
   * that already exist in the target year are reported as `skipped` so the
   * caller can see exactly what was left alone.
   */
  async cloneFeeStructures(req: AuthRequest, res: Response) {
    const { sourceAcademicYear, targetAcademicYear, grade, upliftPercent } = req.body;
    const userId = req.user!.userId;

    const sourceYear = Number(sourceAcademicYear);
    const targetYear = Number(targetAcademicYear);

    if (!Number.isInteger(sourceYear) || sourceYear < 2000 || sourceYear > 2150) {
      throw new ApiError(400, 'Choose a valid source academic year');
    }
    if (!Number.isInteger(targetYear) || targetYear < 2000 || targetYear > 2150) {
      throw new ApiError(400, 'Choose a valid target academic year');
    }
    if (sourceYear === targetYear) {
      throw new ApiError(400, 'Source and target academic years must differ');
    }

    const uplift = upliftPercent === undefined || upliftPercent === null ? 0 : Number(upliftPercent);
    if (!Number.isFinite(uplift) || uplift < -100 || uplift > 500) {
      throw new ApiError(400, 'Uplift percent must be between -100 and 500');
    }

    const normalizedGrade = grade ? (normalizeEnumValue(grade) || grade) : null;

    const sourceStructures = await prisma.feeStructure.findMany({
      where: {
        academicYear: sourceYear,
        archived: false,
        ...(normalizedGrade ? { grade: normalizedGrade as any } : {})
      },
      include: { feeItems: true } as any,
      orderBy: [{ grade: 'asc' }, { term: 'asc' }]
    });

    if (sourceStructures.length === 0) {
      throw new ApiError(
        400,
        `No fee structures found for ${normalizedGrade ? `${normalizedGrade} in ` : ''}${sourceYear}. Create them for that year first.`,
      );
    }

    const created: any[] = [];
    const skipped: any[] = [];

    for (const source of sourceStructures) {
      // Unique key is (grade, term, academicYear); both grade and term are
      // nullable for school-wide structures, so match nulls explicitly.
      const existing = await prisma.feeStructure.findFirst({
        where: {
          academicYear: targetYear,
          grade: source.grade ?? null,
          term: source.term ?? null,
        },
        select: { id: true, name: true },
      });

      if (existing) {
        skipped.push({
          id: existing.id,
          name: existing.name,
          grade: source.grade,
          term: source.term,
          reason: 'already exists for this year',
        });
        continue;
      }

      // Rename the year in the label when the source name carries it, so the
      // sheet header and exports do not read "Grade 1 Term 1 Fees 2026" in 2027.
      const clonedName = source.name.includes(String(sourceYear))
        ? source.name.split(String(sourceYear)).join(String(targetYear))
        : `${source.name} ${targetYear}`;

      const cloned = await prisma.feeStructure.create({
        data: {
          name: clonedName.slice(0, 100),
          description: source.description,
          grade: source.grade,
          term: source.term,
          academicYear: targetYear,
          mandatory: source.mandatory,
          active: source.active,
          createdBy: userId,
          feeItems: {
            create: (source.feeItems as any[]).map((item) => {
              const base = Number(item.amount);
              const amount = uplift === 0 ? base : Math.round(base * (1 + uplift / 100) * 100) / 100;
              return {
                feeTypeId: item.feeTypeId,
                amount: String(amount),
                mandatory: item.mandatory,
              };
            }),
          },
        } as any,
        include: { feeItems: { include: { feeType: true } } } as any,
      });

      created.push(cloned);
    }

    res.status(created.length > 0 ? 201 : 200).json({
      success: true,
      message:
        created.length === 0
          ? `Nothing to copy — all ${sourceStructures.length} structure(s) already exist in ${targetYear}.`
          : `Copied ${created.length} structure(s) from ${sourceYear} to ${targetYear}.`,
      data: {
        sourceAcademicYear: sourceYear,
        targetAcademicYear: targetYear,
        grade: normalizedGrade,
        upliftPercent: uplift,
        createdCount: created.length,
        skippedCount: skipped.length,
        created,
        skipped,
      },
    });
  }

  async updateFeeStructure(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const { name, description, feeItems, grade, term, mandatory, active } = req.body;

    const existing = await prisma.feeStructure.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, 'Fee structure not found');

    const updated = await prisma.$transaction(async (tx: any) => {
      await tx.feeStructure.update({
        where: { id },
        data: {
          ...(name && { name }),
          ...(description !== undefined && { description }),
          ...(grade !== undefined && { grade: (normalizeEnumValue(grade) || grade || null) as any }),
          ...(term  !== undefined && { term:  (normalizeEnumValue(term)  || term  || null) as any }),
          ...(mandatory !== undefined && { mandatory }),
          ...(active !== undefined && { active })
        }
      });

      if (feeItems && Array.isArray(feeItems)) {
        await tx.feeStructureItem.deleteMany({ where: { feeStructureId: id } });
        if (feeItems.length > 0) {
          await tx.feeStructureItem.createMany({
            data: feeItems.map((item: any) => ({
              feeStructureId: id,
              feeTypeId: item.feeTypeId,
              amount: item.amount,
              mandatory: item.mandatory !== undefined ? item.mandatory : true
            }))
          });
        }
      }

      return tx.feeStructure.findUnique({
        where: { id },
        include: { feeItems: { include: { feeType: true } } } as any
      });
    });

    res.json({ success: true, data: updated });
  }

  async deleteFeeStructure(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const existing = await prisma.feeStructure.findUnique({
      where: { id },
      include: { invoices: true }
    });

    if (!existing) throw new ApiError(404, 'Fee structure not found');
    if (existing.invoices.length > 0)
      throw new ApiError(400, 'Cannot delete structure with existing invoices');

    await prisma.feeStructure.delete({ where: { id } });
    res.json({ success: true, message: 'Fee structure deleted successfully' });
  }

  // ─── Invoices ──────────────────────────────────────────────────────────────

  async getAllInvoices(req: AuthRequest, res: Response) {
    const { status, term, academicYear, grade, learnerId, startDate, endDate, paymentMethod } = req.query;
    // Active fee roll only — archived invoices (inactive-student balances and
    // the balance importer's source-period history rows) are not part of the
    // live fee list. Callers may opt in with includeArchived=true.
    const where: any = {
      archived: String(req.query.includeArchived || 'false').toLowerCase() === 'true' ? undefined : false,
    };




    if (paymentMethod && paymentMethod !== 'all') {
      where.payments = {
        some: {
          paymentMethod: paymentMethod as string,
          archived: false
        }
      };
    }

    if (status && status !== 'undefined' && status !== 'all' && status !== 'ALL') {
      where.status = status;
    }
    // Match the overdue balance definition used by the accounting summary.
    if (req.query.overdue === 'true') {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      where.balance = { gt: 0 };
      where.dueDate = { lt: today };
    }
    if (term) where.term = normalizeEnumValue(term as string) || term;
    if (academicYear) where.academicYear = parseInt(academicYear as string);
    if (learnerId) where.learnerId = learnerId;
    if (grade) where.learner = { grade: normalizeEnumValue(grade as string) || grade };

    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) where.createdAt.gte = new Date(startDate as string);
      if (endDate) {
        const end = new Date(endDate as string);
        end.setHours(23, 59, 59, 999);
        where.createdAt.lte = end;
      }
    }

    const { isTransport, sortBy, sortOrder } = req.query;
    if (isTransport !== undefined && isTransport !== 'all') {
      where.learner = {
        ...where.learner,
        isTransportStudent: isTransport === 'true'
      };
    }

    applyInvoiceInstitutionScope(req, where);


    const orderBy: any = {};
    if (sortBy) {
      if (sortBy === 'studentName') {
        orderBy.learner = { firstName: sortOrder === 'desc' ? 'desc' : 'asc' };
      } else if (sortBy === 'grade') {
        orderBy.learner = { grade: sortOrder === 'desc' ? 'desc' : 'asc' };
      } else {
        orderBy[sortBy as string] = sortOrder === 'desc' ? 'desc' : 'asc';
      }
    } else {
      // Most recently touched first: recording a payment or editing an invoice
      // bumps `updatedAt`, so that invoice rises to the top of the list.
      orderBy.updatedAt = 'desc';
    }

    // FIX: pages calculation was NaN when limit='all'
    const page = Math.max(1, parseInt((req.query.page as string) || '1', 10));
    const limitParam = req.query.limit as string;
    const limit = limitParam === 'all'
      ? undefined
      : Math.min(200, Math.max(1, parseInt(limitParam || '50', 10)));
    const skip = limit ? (page - 1) * limit : undefined;

    const results = await Promise.all([
      prisma.feeInvoice.findMany({
        where,
        orderBy,
        include: {
          learner: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              admissionNumber: true,
              grade: true,
              stream: true,
              parent: { select: { id: true, firstName: true, lastName: true, phone: true } }
            }
          },
          feeStructure: true,
          waivers: {
            where: { archived: false },
            select: { id: true, status: true, amountWaived: true }
          },
          payments: {
            where: { archived: false },
            orderBy: { paymentDate: 'desc' },
            select: { 
              id: true, 
              paymentDate: true, 
              amount: true, 
              transportAmount: true,
              paymentMethod: true, 
              referenceNumber: true, 
              receiptNumber: true 
            }
          },
          pledges: {
            where: { archived: false },
            select: {
              id: true,
              pledgedAmount: true,
              pledgeDate: true,
              status: true
            }
          }
        },
        skip,
        take: limit
      }),
      prisma.feeInvoice.count({ where }),
      prisma.feeInvoice.aggregate({
        where,
        _sum: {
          totalAmount: true,
          paidAmount: true,
          balance: true
        }
      }),
      prisma.feeWaiver.aggregate({
        where: {
          status: 'APPROVED',
          archived: false,
          invoice: where
        },
        _sum: {
          amountWaived: true
        }
      }),
      prisma.feeInvoice.aggregate({
        where: { ...where, balance: { gt: 0 } },
        _sum: { balance: true }
      }),
      prisma.feeInvoice.aggregate({
        where: { ...where, paidAmount: { gt: prisma.feeInvoice.fields.totalAmount } },
        _sum: { paidAmount: true, totalAmount: true },
        _count: true
      }).catch(() => null)
    ]);

    const invoices = results[0] as any[];
    const total = results[1] as number;
    const aggregate = results[2] as any;
    const waiverAggregate = results[3] as any;
    const debtAggregate = results[4] as any;
    const creditAggregate = results[5] as any;

    // If step 4 (creditAggregate) was null, we fetch all relevant to compute accurately
    let overpaidSum = 0;
    let overpaidCount = 0;
    if (creditAggregate) {
      overpaidSum = Number(creditAggregate._sum.paidAmount || 0) - Number(creditAggregate._sum.totalAmount || 0);
      overpaidCount = creditAggregate._count || 0;
    } else {
      const allInvoicesShort = await prisma.feeInvoice.findMany({
        where,
        select: { totalAmount: true, paidAmount: true }
      });
      allInvoicesShort.forEach(inv => {
        const surplus = Number(inv.paidAmount) - Number(inv.totalAmount);
        if (surplus > 0) {
          overpaidSum += surplus;
          overpaidCount += 1;
        }
      });
    }

    // Guard: when fetching all records limit is undefined — use total to keep pages=1
    const effectiveLimit = limit ?? total;
    res.json({
      success: true,
      data: invoices,
      count: invoices.length,
      totals: {
        totalBilled: Number(aggregate?._sum?.totalAmount || 0),
        totalPaid: Number(aggregate?._sum?.paidAmount || 0),
        totalBalance: Number(debtAggregate?._sum?.balance || 0),
        totalOverpaid: overpaidSum,
        totalWaived: Number(waiverAggregate?._sum?.amountWaived || 0),
        overpaidInvoices: overpaidCount
      },
      pagination: {
        total,
        page,
        limit: effectiveLimit,
        pages: effectiveLimit > 0 ? Math.ceil(total / effectiveLimit) : 1
      }
    });
  }

  /**
   * GET /fees/invoices/aggregates
   *
   * Lightweight aggregate-only endpoint used by the frontend TOTALS row.
   * Returns per-learner closing balances (learnerId, term, academicYear, balance)
   * for all invoices matching the filter set — no invoice payload, no pagination.
   *
   * The frontend uses these to compute carry-forward (B/F) and current-term-due
   * totals without downloading the full invoice dataset, fixing the performance
   * loophole introduced by limit='all' in fetchGrandTotals.
   */
  async getInvoiceAggregates(req: AuthRequest, res: Response) {
    const { status, term, academicYear, grade, learnerId, startDate, endDate, paymentMethod } = req.query;
    // Same active fee roll as getAllInvoices: archived rows (inactive balances,
    // opening-balance source history) are excluded from the totals row.
    const where: any = { archived: false };

    if (status && status !== 'undefined' && status !== 'all' && status !== 'ALL') {
      where.status = status;
    }
    if (term) where.term = normalizeEnumValue(term as string) || term;
    if (academicYear) where.academicYear = parseInt(academicYear as string);
    if (learnerId) where.learnerId = learnerId;
    if (grade) where.learner = { grade: normalizeEnumValue(grade as string) || grade };

    if (paymentMethod && paymentMethod !== 'all') {
      where.payments = { some: { paymentMethod: paymentMethod as string, archived: false } };
    }

    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) where.createdAt.gte = new Date(startDate as string);
      if (endDate) {
        const end = new Date(endDate as string);
        end.setHours(23, 59, 59, 999);
        where.createdAt.lte = end;
      }
    }

    applyInvoiceInstitutionScope(req, where);

    // Return lightweight rows AND pre-computed grand totals so the client
    // never needs to re-derive B/F from client-side state (which has a timing
    // dependency on statsInvoices loading).
    const rows = await prisma.feeInvoice.findMany({

      where,
      select: {
        learnerId: true,
        term: true,
        academicYear: true,
        totalAmount: true,
        paidAmount: true,
        balance: true,
        carryForwardAmount: true,
        status: true,
        feeStructure: {
          select: { feeItems: { select: { amount: true } } }
        },
        learner: { select: { id: true, grade: true } },
        payments: {
          where: { archived: false },
          select: { amount: true }
        },
        waivers: {
          where: { status: 'APPROVED', archived: false },
          select: { amountWaived: true }
        }
      }
    });

    // Server-side grand totals logic was incomplete (ignored legacy B/F and non-sequential terms)
    // Removed so that the frontend's robust `closingBalanceByLearnerTermMap` logic takes over.
    res.json({ success: true, data: rows });
  }

  async getInvoiceById(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const invoice = await prisma.feeInvoice.findUnique({
      where: { id },
      include: {
        learner: {
          select: {
            id: true, firstName: true, lastName: true, admissionNumber: true,
            grade: true, stream: true, isTransportStudent: true,
            primaryContactName: true, primaryContactPhone: true, guardianPhone: true,
            parent: { select: { id: true, firstName: true, lastName: true, phone: true } }
          }
        },
        feeStructure: { include: { feeItems: { include: { feeType: true } } } as any },
        payments: {
          where: { archived: false },
          orderBy: { paymentDate: 'desc' },
          select: {
            id: true, paymentDate: true, amount: true, transportAmount: true,
            paymentMethod: true, referenceNumber: true, receiptNumber: true, archived: true
          }
        },
        waivers: { where: { archived: false }, select: { id: true, status: true, amountWaived: true } },
        pledges: { where: { archived: false }, select: { id: true, pledgedAmount: true, pledgeDate: true, status: true } }
      }
    });
    if (!invoice) throw new ApiError(404, 'Invoice not found');

await assertCanViewFeeRecord(req, invoice);

    const limitedFeeView = ['TEACHER', 'RECEPTIONIST'].includes(String(req.user?.role || '').toUpperCase());
    const responseInvoice = limitedFeeView
      ? {
          ...invoice,
          learner: {
            id: invoice.learner.id,
            firstName: invoice.learner.firstName,
            lastName: invoice.learner.lastName,
            admissionNumber: invoice.learner.admissionNumber,
            grade: invoice.learner.grade,
            stream: invoice.learner.stream,
          },
          payments: invoice.payments.map(({ amount, paymentDate, paymentMethod }) => ({ amount, paymentDate, paymentMethod })),
        }
      : invoice;
    res.json({ success: true, data: responseInvoice });
  }

  async getLearnerInvoices(req: AuthRequest, res: Response) {
    const { learnerId } = req.params;
    const learner = await prisma.learner.findUnique({ where: { id: learnerId } });
    if (!learner) throw new ApiError(404, 'Learner not found');
    await assertCanViewFeeRecord(req, { id: '', learnerId });

    const invoices = await prisma.feeInvoice.findMany({
      where: { learnerId, archived: false },
      include: {
        feeStructure: true,
        learner: { select: { id: true, firstName: true, lastName: true, admissionNumber: true, grade: true, stream: true } },
        // Reversed payments are archived, not deleted. They must never come
        // back to the UI: getInvoiceCashPaid() sums these rows, so an archived
        // reversal would keep rendering as money paid.
        payments: { where: { archived: false }, orderBy: { paymentDate: 'desc' } },
        waivers: {
          where: { status: 'APPROVED', archived: false },
          select: { amountWaived: true }
        }
      },
      // Most recently touched invoice first (a payment bumps updatedAt).
      orderBy: { updatedAt: 'desc' }
    });

    const limitedFeeView = ['TEACHER', 'RECEPTIONIST'].includes(String(req.user?.role || '').toUpperCase());
    const responseInvoices = limitedFeeView
      ? invoices.map((invoice) => ({
          ...invoice,
          payments: invoice.payments.map(({ amount, paymentDate, paymentMethod }) => ({ amount, paymentDate, paymentMethod })),
        }))
      : invoices;
    res.json({ success: true, data: responseInvoices });
  }

  /**
   * Create single invoice.
   *
   * FIX: transport amount now resolved via resolveTransportAmount() — same
   * logic as fee.service.ts (was previously using only the fee-structure item
   * which could differ from the route-based amount used in the service path).
   */
  async createInvoice(req: AuthRequest, res: Response) {
    const { learnerId, feeStructureId, term, academicYear, dueDate, includeTransport } = req.body;
    const userId = req.user!.userId;
    const normalizedTerm = normalizeEnumValue(term) || term;
    const normalizedYear = Number(academicYear);

    if (!learnerId || !feeStructureId || !normalizedTerm || !normalizedYear || !dueDate) {
      throw new ApiError(400, 'Missing required fields');
    }

    const [learner, feeStructure] = await Promise.all([
      prisma.learner.findUnique({ where: { id: learnerId } }),
      prisma.feeStructure.findUnique({
        where: { id: feeStructureId },
        include: { feeItems: { include: { feeType: true } } } as any
      })
    ]);

    if (!learner || !feeStructure) throw new ApiError(404, 'Learner or fee structure not found');
    if (learner.archived || learner.status !== 'ACTIVE') {
      throw new ApiError(400, 'Cannot create a fee invoice for an inactive or archived learner');
    }

    const shouldIncludeTransport =
      includeTransport !== undefined
        ? includeTransport === true || includeTransport === 'true'
        : (learner as any).isTransportStudent;

    // Enforce carry-forward: billed amount for a term must include prior-term outstanding balance.
    const prevCtx = getPreviousTermContext(normalizedTerm, normalizedYear);
    let carryForwardAmount = 0;
    if (prevCtx) {
      const previousInvoices = await prisma.feeInvoice.findMany({
        where: {
          learnerId,
          term: prevCtx.term as any,
          academicYear: prevCtx.academicYear,
          archived: false,
          status: { not: 'CANCELLED' as PaymentStatus }
        },
        select: { balance: true }
      });
      // Use net prior-term balance so credits (negative balances) automatically reduce next-term billed amount.
      carryForwardAmount = previousInvoices.reduce((sum, inv) => sum + Number(inv.balance || 0), 0);
    }
    const calculation = await calculateLearnerInvoice({
      learner,
      feeStructure,
      term: normalizedTerm,
      academicYear: normalizedYear,
      includeTransport: shouldIncludeTransport,
      carryForwardAmount,
    });

    // A CANCELLED invoice must not block re-invoicing — the accountant explicitly
    // cancelled it so a fresh one should be allowed for the same period.
    // An opening-balance placeholder (imported B/F only) is also not a billed
    // invoice: it is converted in place into the real term invoice below.
    const existingInvoices = await prisma.feeInvoice.findMany({
      where: {
        learnerId,
        feeStructureId,
        term: normalizedTerm,
        academicYear: normalizedYear,
        archived: false,
        status: { not: 'CANCELLED' as PaymentStatus }
      },
      select: { id: true, invoiceNumber: true, totalAmount: true, carryForwardAmount: true, paidAmount: true, sponsorAmount: true }
    });
    const blockingInvoice = existingInvoices.find((inv: any) => !isOpeningBalancePlaceholder(inv));
    if (blockingInvoice) throw new ApiError(400, 'An invoice for this period already exists for the student');

    let invoice: any;
    let invoiceCreationError: any;
    await accountingService.ensureDefaultAccountingSetup();
    for (let attempt = 1; attempt <= INVOICE_NUMBER_RETRY_COUNT; attempt++) {
      try {
        invoice = await prisma.$transaction(async (tx: any) => {
          await acquireInvoiceGenerationLock(tx, normalizedYear);
          const activeInvoices = await tx.feeInvoice.findMany({
            where: {
              learnerId,
              feeStructureId,
              term: normalizedTerm,
              academicYear: normalizedYear,
              archived: false,
              status: { not: 'CANCELLED' as PaymentStatus },
            },
            select: {
              id: true,
              invoiceNumber: true,
              totalAmount: true,
              carryForwardAmount: true,
              paidAmount: true,
              sponsorAmount: true,
            },
          });
          const placeholder = activeInvoices.find((inv: any) => isOpeningBalancePlaceholder(inv));
          if (activeInvoices.some((inv: any) => !isOpeningBalancePlaceholder(inv))) {
            throw new ApiError(400, 'An invoice for this period already exists for the student');
          }

          if (placeholder) {
            // Convert the imported B/F placeholder in place into the real
            // term invoice (term fee + the carried B/F it already holds).
            const invoiceInclude = {
              learner: true,
              feeStructure: { include: { feeItems: { include: { feeType: true } } } } as any
            };
            const placeholderCarry = Math.max(0, Number(placeholder.carryForwardAmount || 0));
            const conversionCalculation = placeholderCarry === carryForwardAmount
              ? calculation
              : await calculateLearnerInvoice({
                  learner,
                  feeStructure,
                  term: normalizedTerm,
                  academicYear: normalizedYear,
                  includeTransport: shouldIncludeTransport,
                  carryForwardAmount: placeholderCarry,
                  // Placeholder conversion re-prices an invoice that already
                  // exists — never re-apply the one-off registration fee.
                  includeRegistrationFee: false,
                });
            const updated = await tx.feeInvoice.update({
              where: { id: placeholder.id },
              data: {
                totalAmount: conversionCalculation.totalAmount,
                balance: conversionCalculation.totalAmount,
                transportBilled: conversionCalculation.transportAmount,
                transportBalance: conversionCalculation.transportAmount,
                grossAmount: conversionCalculation.grossAmount,
                adjustmentAmount: conversionCalculation.adjustmentAmount,
                sponsorAmount: conversionCalculation.sponsorAmount,
                sponsorBalance: conversionCalculation.sponsorAmount,
                studentAmount: conversionCalculation.studentAmount,
                carryForwardAmount: conversionCalculation.carryForwardAmount,
                calculationSnapshot: conversionCalculation.calculationSnapshot,
                feeConfigurationId: conversionCalculation.feeConfigurationId,
                dueDate: new Date(dueDate),
                status: conversionCalculation.totalAmount === 0 && conversionCalculation.sponsorAmount === 0 ? 'PAID' : 'PENDING',
              },
              include: invoiceInclude,
            });
            await accountingService.postFeeInvoiceToLedger(updated, tx);
            return updated;
          }

          const createdInvoice = await createInvoiceWithSafeNumber(
            tx,
            {
              learnerId,
              feeStructureId,
              term: normalizedTerm,
              academicYear: normalizedYear,
              dueDate: new Date(dueDate),
              totalAmount: calculation.totalAmount,
              paidAmount: 0,
              balance: calculation.totalAmount,
              transportBilled: calculation.transportAmount,
              transportPaid: 0,
              transportBalance: calculation.transportAmount,
              grossAmount: calculation.grossAmount,
              adjustmentAmount: calculation.adjustmentAmount,
              sponsorAmount: calculation.sponsorAmount,
              sponsorPaidAmount: 0,
              sponsorBalance: calculation.sponsorAmount,
              studentAmount: calculation.studentAmount,
              carryForwardAmount: calculation.carryForwardAmount,
              calculationSnapshot: calculation.calculationSnapshot,
              feeConfigurationId: calculation.feeConfigurationId,
              status: calculation.totalAmount === 0 && calculation.sponsorAmount === 0 ? 'PAID' : 'PENDING',
              issuedBy: userId
            },
            {
              learner: true,
              feeStructure: { include: { feeItems: { include: { feeType: true } } } } as any
            }
          );
          await accountingService.postFeeInvoiceToLedger(createdInvoice, tx);
          return createdInvoice;
        }, { isolationLevel: 'Serializable' });
        break;
      } catch (error: any) {
        invoiceCreationError = error;
        if (['P2002', 'P2034'].includes(error?.code) && attempt < INVOICE_NUMBER_RETRY_COUNT) continue;
        throw error;
      }
    }
    if (!invoice) throw invoiceCreationError;

    setImmediate(async () => {
      try {
        const contactPhone = learner.primaryContactPhone || learner.guardianPhone;
        if (contactPhone) {
          await Promise.allSettled([
            SmsService.sendFeeInvoiceNotification({
              parentPhone: contactPhone,
              parentName: learner.primaryContactName || 'Parent',
              learnerName: `${learner.firstName} ${learner.lastName}`,
              invoiceNumber: invoice.invoiceNumber,
              term: invoice.term,
              amount: Number(invoice.totalAmount),
              dueDate: new Date(invoice.dueDate).toLocaleDateString()
            }),
            whatsappService.sendMessage({
              to: contactPhone,
              message: `Official Fee Invoice ${invoice.invoiceNumber} for ${learner.firstName} has been generated. Amount: KES ${Number(invoice.totalAmount).toLocaleString()}.`
            })
          ]);
        }
      } catch (err) {
        logger.error('Post-creation notification error:', err);
      }

      void SchoolNotificationTriggerService.onInvoiceGenerated({
        learnerId, invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber, totalAmount: Number(invoice.totalAmount),
        dueDate: invoice.dueDate, term: invoice.term, academicYear: String(invoice.academicYear), inAppOnly: true,
      });

      try {
        await complianceService.syncInvoiceToETIMS(invoice.id);
      } catch (err) {
        logger.error('Post-creation eTIMS sync error:', err);
      }
    });

    res.status(201).json({ success: true, data: invoice });
  }

  /**
   * Update an invoice (Task 3 — P2).
   *
   * Allows editing dueDate and adjusting totalAmount/balance before any payment
   * is recorded. Guards:
   *  - Invoice must exist.
   *  - Invoice must have paidAmount === 0 (no payments recorded yet).
   *  - If CANCELLED, editing is not allowed.
   *  - newTotalAmount must be > 0.
   */
  async updateInvoice(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const { dueDate, totalAmount } = req.body;

    if (!dueDate && totalAmount === undefined) {
      throw new ApiError(400, 'Provide at least one field to update: dueDate or totalAmount');
    }

    const invoice = await prisma.feeInvoice.findUnique({ where: { id } });
    if (!invoice) throw new ApiError(404, 'Invoice not found');

    if (invoice.status === 'CANCELLED') {
      throw new ApiError(400, 'Cannot edit a cancelled invoice');
    }
    if (Number(invoice.paidAmount) > 0 || Number(invoice.sponsorPaidAmount || 0) > 0) {
      throw new ApiError(
        400,
        'Cannot edit an invoice that already has recorded payments. Reverse the payment(s) first.'
      );
    }

    const updateData: any = {};

    if (dueDate) {
      const parsed = new Date(dueDate);
      if (isNaN(parsed.getTime())) throw new ApiError(400, 'Invalid dueDate format');
      updateData.dueDate = parsed;
    }

    if (totalAmount !== undefined) {
      const newTotal = Number(totalAmount);
      if (isNaN(newTotal) || newTotal <= 0) {
        throw new ApiError(400, 'totalAmount must be a positive number');
      }
      updateData.totalAmount = newTotal;
      updateData.balance = newTotal; // balance === total when no payments recorded
    }

    const updated = await prisma.feeInvoice.update({
      where: { id },
      data: updateData,
      include: {
        learner: {
          select: {
            id: true, firstName: true, lastName: true,
            admissionNumber: true, grade: true
          }
        },
        feeStructure: true
      }
    });

    res.json({ success: true, data: updated });
  }

  async reviseInvoiceFromConfiguration(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const reason = String(req.body.reason || '').trim();
    if (reason.length < 5) throw new ApiError(400, 'A revision reason is required');
    const updated = await prisma.$transaction(async (tx) => {
      const invoice = await tx.feeInvoice.findUnique({
        where: { id },
        include: {
          learner: true,
          feeStructure: { include: { feeItems: { include: { feeType: true } } } },
        },
      });
      if (!invoice) throw new ApiError(404, 'Invoice not found');
      if (invoice.archived) throw new ApiError(409, 'Archived invoices cannot be revised');
      if (invoice.status === 'CANCELLED') throw new ApiError(400, 'Cannot revise a cancelled invoice');
      if (Number(invoice.paidAmount) > 0 || Number(invoice.sponsorPaidAmount || 0) > 0) {
        throw new ApiError(400, 'Only unpaid invoices can be revised. Reverse recorded payments first.');
      }

      const calculation = await calculateLearnerInvoice({
        learner: invoice.learner,
        feeStructure: invoice.feeStructure,
        term: invoice.term,
        academicYear: invoice.academicYear,
        includeTransport: Number(invoice.transportBilled) > 0 || invoice.learner.isTransportStudent,
        carryForwardAmount: Number(invoice.carryForwardAmount || 0),
        client: tx,
        // Revising an existing invoice must not re-apply the one-off
        // registration fee (it belongs to the learner's first invoice only).
        includeRegistrationFee: false,
      });
      const revisionNumber = invoice.revisionNumber + 1;
      const previousSnapshot = {
        totalAmount: Number(invoice.totalAmount),
        balance: Number(invoice.balance),
        grossAmount: Number(invoice.grossAmount || invoice.totalAmount),
        adjustmentAmount: Number(invoice.adjustmentAmount || 0),
        sponsorAmount: Number(invoice.sponsorAmount || 0),
        studentAmount: Number(invoice.studentAmount || invoice.totalAmount),
        carryForwardAmount: Number(invoice.carryForwardAmount || 0),
        calculationSnapshot: invoice.calculationSnapshot,
        feeConfigurationId: invoice.feeConfigurationId,
      };
      const revisedSnapshot = { ...calculation, revisionNumber };

      await tx.feeInvoiceRevision.create({
        data: {
          invoiceId: invoice.id,
          revisionNumber,
          reason,
          previousSnapshot,
          revisedSnapshot,
          revisedById: req.user!.userId,
        },
      });
      const claimed = await tx.feeInvoice.updateMany({
        where: {
          id: invoice.id,
          archived: false,
          status: { not: 'CANCELLED' },
          paidAmount: 0,
          sponsorPaidAmount: 0,
          revisionNumber: invoice.revisionNumber,
        },
        data: {
          totalAmount: calculation.totalAmount,
          balance: calculation.totalAmount,
          grossAmount: calculation.grossAmount,
          adjustmentAmount: calculation.adjustmentAmount,
          sponsorAmount: calculation.sponsorAmount,
          sponsorPaidAmount: 0,
          sponsorBalance: calculation.sponsorAmount,
          studentAmount: calculation.studentAmount,
          carryForwardAmount: calculation.carryForwardAmount,
          transportBilled: calculation.transportAmount,
          transportBalance: calculation.transportAmount,
          calculationSnapshot: calculation.calculationSnapshot,
          feeConfigurationId: calculation.feeConfigurationId,
          revisionNumber,
          status: calculation.totalAmount === 0 && calculation.sponsorAmount === 0 ? 'PAID' : 'PENDING',
        },
      });
      if (claimed.count !== 1) throw new ApiError(409, 'Invoice changed while it was being revised. Refresh and try again.');

      const previousLedgerTotal = Number(invoice.totalAmount) + Number(invoice.sponsorAmount || 0);
      const revisedLedgerTotal = Number(calculation.totalAmount) + Number(calculation.sponsorAmount || 0);
      await accountingService.postFeeInvoiceRevisionToLedger(
        invoice.invoiceNumber,
        revisionNumber,
        revisedLedgerTotal - previousLedgerTotal,
        tx,
        {
          oldTotalAmount: previousLedgerTotal,
          newTotalAmount: revisedLedgerTotal,
          oldTransportAmount: Math.min(Number(invoice.transportBilled || 0), previousLedgerTotal),
          newTransportAmount: Math.min(Number(calculation.transportAmount || 0), revisedLedgerTotal),
        },
      );

      return tx.feeInvoice.findUnique({
        where: { id: invoice.id },
        include: { revisions: { orderBy: { revisionNumber: 'desc' } } },
      });
    }, { isolationLevel: 'Serializable' });
    res.json({ success: true, data: updated, message: 'Invoice revised from the approved fee configuration' });
  }

  /**
   * Manual mark-paid action.
   * Creates a real FeePayment for the outstanding student balance and posts it
   * to accounting using the selected payment date/method.
   */
  private parseReceiptSequence(receiptNumber?: string | null): number {
    if (!receiptNumber) return 0;
    const match = String(receiptNumber).match(/(\d+)$/);
    return match ? parseInt(match[1], 10) : 0;
  }

  private buildReceiptNumber(sequence: number): string {
    return `RCP-${new Date().getFullYear()}-${String(sequence).padStart(6, '0')}`;
  }

  private parseMarkPaidDate(paymentDate: string): Date {
    const parsed = new Date(paymentDate);
    if (Number.isNaN(parsed.getTime())) {
      throw new ApiError(400, 'Invalid paymentDate');
    }
    return parsed;
  }

  private getMarkPaidAmounts(invoice: any) {
    const totalBalance = Math.max(0, Number(invoice?.balance || 0));
    const transportBalance = Math.max(0, Number(invoice?.transportBalance || 0));
    const tuitionBalance = Math.max(0, totalBalance - transportBalance);
    const sponsorBalance = Math.max(0, Number(invoice?.sponsorBalance || 0));
    const amount = Number(totalBalance.toFixed(2));
    return { tuitionBalance, transportBalance, sponsorBalance, amount };
  }

  private getMarkPaidSkipReason(invoice: any): string | null {
    if (!invoice) return 'Invoice not found';
    if (invoice.archived) return 'Invoice is archived';
    if (invoice.status === 'PAID') return 'Invoice is already fully paid';
    if (invoice.status === 'OVERPAID') return 'Invoice is overpaid';
    if (invoice.status === 'WAIVED') return 'Invoice is fully waived';
    if (invoice.status === 'CANCELLED') return 'Invoice is cancelled';

    const { sponsorBalance, amount } = this.getMarkPaidAmounts(invoice);
    if (sponsorBalance > 0.01) return 'Invoice has an outstanding sponsor balance';
    if (amount <= 0.01) return 'Invoice has no outstanding student balance';
    return null;
  }

  async markInvoicePaid(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const { paymentDate, referenceNumber, notes } = req.body;
    const paymentMethod = normalizeFeePaymentMethod(req.body.paymentMethod ?? 'OTHER');
    const userId = req.user!.userId;
    const role = req.user!.role;
    const paidAt = this.parseMarkPaidDate(paymentDate);
    const finalNotes = notes || 'Marked as paid manually from fee invoice list';

    // Accountant entries need a traceable payment method and reference. Admins
    // can record OTHER when a school-specific payment trail requires it.
    if (role === 'ACCOUNTANT' && paymentMethod === 'OTHER') {
      throw new ApiError(
        403,
        'Accountants cannot mark invoices as paid with method "OTHER". Use CASH, BANK_TRANSFER, or CHEQUE, then ask an admin to review the recorded entry if needed.'
      );
    }

    // Require a reference number for all manual mark-paid entries.
    // Without a reference, there is no way to trace the payment to a bank
    // statement or receipt.
    if (!referenceNumber || referenceNumber.trim().length < 3) {
      throw new ApiError(
        400,
        'A reference number (at least 3 characters) is required for manual mark-paid entries.'
      );
    }

    let result: any;
    let lastPaymentError: any;

    await accountingService.ensureDefaultAccountingSetup();
    for (let attempt = 1; attempt <= RECEIPT_NUMBER_RETRY_COUNT; attempt++) {
      try {
        result = await prisma.$transaction(async (tx) => {
          const invoice = await tx.feeInvoice.findUnique({
            where: { id },
            include: { learner: true, payments: true }
          });
          const skipReason = this.getMarkPaidSkipReason(invoice);
          if (skipReason) throw new ApiError(invoice ? 400 : 404, skipReason);

          const { tuitionBalance, transportBalance, amount } = this.getMarkPaidAmounts(invoice);
          await assertMpesaCodeUnused(tx, paymentMethod, referenceNumber);
          const maxResult = await tx.feePayment.aggregate({ _max: { receiptNumber: true } });
          const receiptNumber = this.buildReceiptNumber(this.parseReceiptSequence(maxResult._max.receiptNumber as string | null) + 1);

          const payment = await tx.feePayment.create({
            data: {
              receiptNumber,
              invoiceId: id,
              amount,
              transportAmount: transportBalance,
              paymentDate: paidAt,
              paymentMethod,
              referenceNumber: referenceNumber || null,
              notes: finalNotes,
              payerType: 'STUDENT',
              recordedBy: userId
            }
          });
          await accountingService.postFeePaymentToLedger(payment, paymentMethod, tx);

          const updatedInvoice = await tx.feeInvoice.update({
            where: { id },
            data: {
              paidAmount: { increment: amount },
              balance: { decrement: amount },
              transportPaid: { increment: transportBalance },
              transportBalance: { decrement: transportBalance },
              status: 'PAID' as PaymentStatus
            },
            include: {
              learner: true,
              payments: { where: { archived: false }, orderBy: { paymentDate: 'desc' } },
              feeStructure: { include: { feeItems: { include: { feeType: true } } } } as any
            }
          });

          return { payment, invoice: updatedInvoice };
        }, { isolationLevel: 'Serializable' });
        break;
      } catch (error: any) {
        lastPaymentError = error;
        if (error?.code === 'P2002' && attempt < RECEIPT_NUMBER_RETRY_COUNT) continue;
        throw error;
      }
    }

    if (!result) throw lastPaymentError;

    // Invalidate parent dashboard cache so balances reflect the manual payment.
    await invalidateParentDashboardCache();

    void SchoolNotificationTriggerService.onFeePaymentRecorded({
      learnerId: result.invoice.learnerId, invoiceId: result.invoice.id, invoiceNumber: result.invoice.invoiceNumber,
      amount: Number(result.payment.amount), receiptNumber: result.payment.receiptNumber, balance: Number(result.invoice.balance),
      invoiceStatus: result.invoice.status, paymentMethod, inAppOnly: true,
    });

    res.status(201).json({
      success: true,
      data: result,
      message: `Invoice ${result.invoice.invoiceNumber} marked as paid`
    });
  }

  /**
   * POST /fees/invoices/:id/mark-paid/approve
   *
   * Records an admin's review of a mark-paid entry created by an accountant.
   *
   * The approval adds the approver's ID and timestamp to the payment's notes
   * and logs the action. The payment is already applied; this is post-entry
   * review, not a gate before money is recorded.
   */
  async approveMarkPaid(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const { paymentId } = req.body;
    const approverId = req.user!.userId;
    const approverRole = req.user!.role;

    if (!paymentId) {
      throw new ApiError(400, 'paymentId is required');
    }

    const payment = await prisma.feePayment.findFirst({
      where: { id: paymentId, invoiceId: id, archived: false },
      include: { invoice: true }
    });

    if (!payment) {
      throw new ApiError(404, 'Payment not found for this invoice');
    }

    if (payment.recordedBy === approverId) {
      throw new ApiError(403, 'You cannot review a payment you recorded. Ask another approver.');
    }

    // Check if already reviewed
    if (payment.notes?.includes('[Reviewed by:')) {
      throw new ApiError(400, 'This payment has already been reviewed');
    }

    const approvalStamp = `[Reviewed by: ${approverId} (${approverRole}) at ${new Date().toISOString()}]`;
    // Only write if nobody changed the payment since it was read above.
    const claimed = await prisma.feePayment.updateMany({
      where: { id: paymentId, archived: false, notes: payment.notes },
      data: {
        notes: `${payment.notes || ''} ${approvalStamp}`,
      },
    });
    if (claimed.count !== 1) {
      throw new ApiError(409, 'This payment was already actioned. Refresh and try again.');
    }
    const updatedPayment = await prisma.feePayment.findUnique({ where: { id: paymentId } });

    logger.info(`[FeeController] Mark-paid ${paymentId} reviewed by ${approverId} (${approverRole})`);

    res.json({
      success: true,
      data: { payment: updatedPayment },
      message: 'Mark-paid entry review recorded'
    });
  }

  async bulkMarkInvoicesPaid(req: AuthRequest, res: Response) {
    const { invoiceIds, paymentDate, referenceNumber, notes } = req.body;
    const paymentMethod = normalizeFeePaymentMethod(req.body.paymentMethod ?? 'OTHER');
    const userId = req.user!.userId;
    const role = req.user!.role;
    const paidAt = this.parseMarkPaidDate(paymentDate);
    const uniqueInvoiceIds = Array.from(new Set((invoiceIds || []).map((id: string) => String(id)))) as string[];
    const finalNotes = notes || 'Marked as paid manually from bulk fee invoice action';

    // Maker-checker: same guard as single mark-paid.
    if (role === 'ACCOUNTANT' && paymentMethod === 'OTHER') {
      throw new ApiError(
        403,
        'Accountants cannot bulk mark invoices as paid with method "OTHER". Use CASH, BANK_TRANSFER, or CHEQUE.'
      );
    }
    if (!referenceNumber || referenceNumber.trim().length < 3) {
      throw new ApiError(
        400,
        'A reference number (at least 3 characters) is required for bulk mark-paid entries.'
      );
    }
    // One M-Pesa code is one payment, so it cannot be stamped on several invoices.
    if (paymentMethod === 'MPESA' && uniqueInvoiceIds.length > 1) {
      throw new ApiError(400, 'An M-Pesa code can be used on one invoice only. Mark M-Pesa invoices paid one at a time.');
    }

    let result: any;
    let lastPaymentError: any;

    await accountingService.ensureDefaultAccountingSetup();
    for (let attempt = 1; attempt <= RECEIPT_NUMBER_RETRY_COUNT; attempt++) {
      try {
        result = await prisma.$transaction(async (tx) => {
          await assertMpesaCodeUnused(tx, paymentMethod, referenceNumber);
          const invoices = await tx.feeInvoice.findMany({
            where: { id: { in: uniqueInvoiceIds } },
            include: { learner: true }
          });
          const invoiceById = new Map(invoices.map((invoice) => [invoice.id, invoice]));
          const maxResult = await tx.feePayment.aggregate({ _max: { receiptNumber: true } });
          let receiptSequence = this.parseReceiptSequence(maxResult._max.receiptNumber as string | null);
          const paid: any[] = [];
          const skipped: Array<{ invoiceId: string; invoiceNumber?: string; learnerName?: string; reason: string }> = [];

          for (const invoiceId of uniqueInvoiceIds) {
            const invoice = invoiceById.get(invoiceId);
            const skipReason = this.getMarkPaidSkipReason(invoice);
            if (skipReason) {
              skipped.push({
                invoiceId,
                invoiceNumber: invoice?.invoiceNumber,
                learnerName: invoice?.learner ? `${invoice.learner.firstName} ${invoice.learner.lastName}` : undefined,
                reason: skipReason
              });
              continue;
            }

            const { tuitionBalance, transportBalance, amount } = this.getMarkPaidAmounts(invoice);
            receiptSequence += 1;
            const payment = await tx.feePayment.create({
              data: {
                receiptNumber: this.buildReceiptNumber(receiptSequence),
                invoiceId,
                amount,
                transportAmount: transportBalance,
                paymentDate: paidAt,
                paymentMethod,
                referenceNumber: referenceNumber || null,
                notes: finalNotes,
                payerType: 'STUDENT',
                recordedBy: userId
              }
            });
            await accountingService.postFeePaymentToLedger(payment, paymentMethod, tx);

            const updatedInvoice = await tx.feeInvoice.update({
              where: { id: invoiceId },
              data: {
                paidAmount: { increment: amount },
                balance: { decrement: amount },
                transportPaid: { increment: transportBalance },
                transportBalance: { decrement: transportBalance },
                status: 'PAID' as PaymentStatus
              },
              include: { learner: true }
            });

            paid.push({ payment, invoice: updatedInvoice });
          }

          return { paid, skipped };
        }, { isolationLevel: 'Serializable' });
        break;
      } catch (error: any) {
        lastPaymentError = error;
        if (error?.code === 'P2002' && attempt < RECEIPT_NUMBER_RETRY_COUNT) continue;
        throw error;
      }
    }

    if (!result) throw lastPaymentError;

    // Invalidate parent dashboard cache so balances reflect the bulk manual payments.
    await invalidateParentDashboardCache();

    for (const { payment, invoice } of result.paid) {
      void this.tellParent(invoice.learnerId, 'Payment Recorded',
        `KES ${Number(payment.amount).toLocaleString()} recorded on invoice ${invoice.invoiceNumber}. Receipt: ${payment.receiptNumber}.`);
    }

    res.status(201).json({
      success: true,
      data: result,
      count: result.paid.length,
      skippedCount: result.skipped.length,
      message: `${result.paid.length} invoice${result.paid.length === 1 ? '' : 's'} marked as paid${result.skipped.length ? `, ${result.skipped.length} skipped` : ''}`
    });
  }

  /**
   * Record payment.
   * Status transitions: PENDING/PARTIAL → PARTIAL | PAID | OVERPAID
   * All SmsService calls use the static sendSms() method.
   *
   * FIX (Task 4 — P2): The response now includes a `receiptData` object
   * containing all the fields needed for the frontend to render or download
   * a PDF receipt. Server-side PDF generation is deprecated on the current
   * hosting environment (Render Native Node); the frontend should use
   * html2canvas / jsPDF with this data.
   */
  async recordPayment(req: AuthRequest, res: Response) {
    const { invoiceId, learnerId, amount: rawAmount, paymentDate, referenceNumber, notes, allocatedTuition, allocatedTransport, payerType = 'STUDENT' } = req.body;
    const paymentMethod = req.body.paymentMethod ? normalizeFeePaymentMethod(req.body.paymentMethod) : '';
    const userId = req.user!.userId;

    if ((!invoiceId && !learnerId) || rawAmount === undefined || rawAmount === null || !paymentMethod) {
      throw new ApiError(400, 'Missing required fields: invoiceId or learnerId, amount, paymentMethod');
    }

    const amount = Number(rawAmount);

    let invoice: any;
    if (invoiceId) {
      invoice = await prisma.feeInvoice.findUnique({
        where: { id: invoiceId },
        include: { learner: true }
      });
    } else {
      invoice = await prisma.feeInvoice.findFirst({
        where: { learnerId, status: { in: ['PENDING', 'PARTIAL'] } },
        orderBy: { createdAt: 'desc' },
        include: { learner: true }
      });
      if (!invoice && learnerId) {
        invoice = await prisma.feeInvoice.findFirst({
          where: { learnerId },
          orderBy: { createdAt: 'desc' },
          include: { learner: true }
        });
      }
    }

    if (!invoice) throw new ApiError(404, 'Invoice not found');
    if (invoice.status === 'PAID') throw new ApiError(400, 'Invoice is already fully paid');
    if (invoice.status === 'CANCELLED') throw new ApiError(400, 'Cannot record payment on a cancelled invoice');

    const actualInvoiceId = invoice.id;

    let result: any;
    let lastPaymentError: any;

    await accountingService.ensureDefaultAccountingSetup();
    for (let attempt = 1; attempt <= RECEIPT_NUMBER_RETRY_COUNT; attempt++) {
      try {
        result = await prisma.$transaction(async (tx) => {
          const currentYear = new Date().getFullYear();
          const prefix = `RCP-${currentYear}-`;
          const maxResult = await tx.feePayment.findFirst({
            where: { receiptNumber: { startsWith: prefix } },
            orderBy: { receiptNumber: 'desc' },
            select: { receiptNumber: true }
          });
          let nextSeq = 1;
          if (maxResult?.receiptNumber) {
            const m = maxResult.receiptNumber.match(/(\d+)$/);
            if (m) nextSeq = parseInt(m[1], 10) + 1;
          }
          let receiptNumber = `${prefix}${String(nextSeq + (attempt - 1)).padStart(6, '0')}`;
          while (await tx.feePayment.findUnique({ where: { receiptNumber } })) {
            nextSeq++;
            receiptNumber = `${prefix}${String(nextSeq).padStart(6, '0')}`;
          }

          await assertMpesaCodeUnused(tx, paymentMethod, referenceNumber);

          const isSponsorPayment = payerType === 'SPONSOR';
          if (isSponsorPayment && Number(invoice.sponsorBalance || 0) <= 0) {
            throw new ApiError(400, 'This invoice has no outstanding sponsor balance');
          }
          if (isSponsorPayment && amount > Number(invoice.sponsorBalance || 0) + 0.01) {
            throw new ApiError(400, 'Sponsor payment cannot exceed the sponsor balance');
          }

          // Calculate Explicit Allocation. Default: Tuition First
          let tuitionChunk = 0;
          let transportChunk = 0;
          const invoiceDetails = isSponsorPayment
            ? null
            : await tx.feeInvoice.findUnique({ where: { id: actualInvoiceId }});
          const currentTransportBal = Math.max(0, Number(invoiceDetails?.transportBalance || 0));
          const currentTotalBal = Math.max(0, Number(invoiceDetails?.balance || 0));
          const currentTuitionBal = Math.max(0, currentTotalBal - currentTransportBal);

          // Support both allocatedTransport and transportAmount from frontend
          const effectiveTransport = allocatedTransport !== undefined 
            ? allocatedTransport 
            : (req.body.transportAmount !== undefined ? req.body.transportAmount : undefined);
          const effectiveTuition = allocatedTuition !== undefined 
            ? allocatedTuition 
            : (effectiveTransport !== undefined ? Math.max(0, amount - Number(effectiveTransport)) : undefined);

          if (isSponsorPayment) {
            tuitionChunk = 0;
            transportChunk = 0;
          } else if (effectiveTuition !== undefined || effectiveTransport !== undefined) {
             tuitionChunk = Number(effectiveTuition || 0);
             transportChunk = Number(effectiveTransport || 0);
             if (tuitionChunk < 0 || transportChunk < 0) {
                 throw new ApiError(400, "Allocated amounts cannot be negative");
             }
             if (Math.abs((tuitionChunk + transportChunk) - amount) > 0.01) {
                 throw new ApiError(400, "Allocated amounts must match the total payment amount");
             }
             if (transportChunk > currentTransportBal + 0.01) {
                 throw new ApiError(400, "Transport allocation cannot exceed the outstanding transport balance");
             }
             if (tuitionChunk > currentTuitionBal + 0.01) {
                 throw new ApiError(400, "Tuition allocation cannot exceed the outstanding tuition balance");
             }
          } else {
             // Default Intelligent Allocation: Tuition first, then Transport
             if (amount <= currentTuitionBal) {
                 tuitionChunk = amount;
             } else {
                 tuitionChunk = currentTuitionBal;
                 const remainder = amount - currentTuitionBal;
                 transportChunk = Math.min(remainder, currentTransportBal);
                 tuitionChunk += Math.max(0, remainder - transportChunk);
             }
          }

          const payment = await tx.feePayment.create({
            data: { 
               receiptNumber, 
               invoiceId: actualInvoiceId, 
               amount, 
               transportAmount: transportChunk,
               paymentDate: paymentDate ? new Date(paymentDate) : new Date(),
               paymentMethod, 
                referenceNumber,
                notes,
                payerType,
                recordedBy: userId
            }
          });

          const updatedInvoice = await tx.feeInvoice.update({
            where: { id: actualInvoiceId },
            data: isSponsorPayment ? {
              sponsorPaidAmount: { increment: amount },
              sponsorBalance: { decrement: amount },
            } : {
              paidAmount: { increment: amount },
              balance: { decrement: amount },
              transportPaid: { increment: transportChunk },
              transportBalance: { decrement: transportChunk },
            },
            include: { waivers: { where: { archived: false } } }
          });

          const balance = Number(updatedInvoice.balance);
          const totalAmount = Number(updatedInvoice.totalAmount);
          const paidAmount = Number(updatedInvoice.paidAmount);
          const sponsorBalance = Number(updatedInvoice.sponsorBalance || 0);

          let newStatus: PaymentStatus;
          if (paidAmount > totalAmount) {
            newStatus = 'OVERPAID';
          } else if (balance <= 0 && sponsorBalance <= 0) {
            newStatus = 'PAID';
          } else if (paidAmount > 0 || Number(updatedInvoice.sponsorPaidAmount || 0) > 0) {
            newStatus = 'PARTIAL';
          } else {
            // Check if there are any waivers (even if balance > 0)
            const hasWaivers = updatedInvoice.waivers && updatedInvoice.waivers.length > 0;
            newStatus = hasWaivers ? 'PARTIAL' : 'PENDING';
          }

          const finalInvoice = await tx.feeInvoice.update({
            where: { id: actualInvoiceId },
            data: { status: newStatus },
            include: {
              learner: true,
              payments: { where: { archived: false }, orderBy: { paymentDate: 'desc' } },
              feeStructure: { include: { feeItems: { include: { feeType: true } } } } as any
            }
          });

          // Keep the payment, invoice balance, and balanced journal entry in
          // one transaction. If accounting cannot post, the payment is rolled
          // back so the cashier can retry without an unledgered receipt.
          await accountingService.postFeePaymentToLedger(payment, paymentMethod, tx);
          if (!isSponsorPayment) {
            await overpaymentCreditService.detectAndPostOverpayment(actualInvoiceId, payment.id, tx);
          }

          return { payment, invoice: finalInvoice };
        }, { isolationLevel: 'Serializable' });
        break;
      } catch (error: any) {
        lastPaymentError = error;
        if (error?.code === 'P2002' && attempt < RECEIPT_NUMBER_RETRY_COUNT) continue;
        throw error;
      }
    }

    if (!result) throw lastPaymentError;

    // Accounting is complete before returning success. Only outbound notices
    // run after commit and cannot roll back a recorded/ledgered payment.
    (async () => {
      try {
        const learner = result.invoice.learner;
        const contactPhone = learner.primaryContactPhone || learner.guardianPhone;
        const newStatus: string = result.invoice.status;

        const school = await prisma.school.findFirst({ select: { name: true } });
        const schoolName = school?.name || PRODUCT_DISPLAY_NAME;

        if (contactPhone) {
          let smsMessage: string;
          if (newStatus === 'PAID') {
            smsMessage = `Payment of KES ${amount.toLocaleString()} received for ${learner.firstName}. Invoice fully settled. Thank you.`;
          } else if (newStatus === 'OVERPAID') {
            smsMessage = `Payment of KES ${amount.toLocaleString()} received for ${learner.firstName}. Credit balance: KES ${Math.abs(Number(result.invoice.balance)).toLocaleString()}. Please contact the school to arrange a refund or apply to next term.`;
          } else {
            smsMessage = `Payment of KES ${amount.toLocaleString()} received for ${learner.firstName}. Outstanding balance: KES ${Number(result.invoice.balance).toLocaleString()}. Thank you.`;
          }

          await Promise.allSettled([
            SmsService.sendSms(contactPhone, smsMessage),
            whatsappService.sendFeePaymentNotification({
              parentPhone: contactPhone,
              parentName: learner.primaryContactName || 'Parent',
              learnerName: `${learner.firstName} ${learner.lastName}`,
              receiptNumber: result.payment.receiptNumber,
              amount: amount,
              balance: Number(result.invoice.balance),
              status: newStatus.replace('_', ' '),
              schoolName
            })
          ]);
        }

        // ── In-app notification (Notification Center + bell) ──────────────
        // SMS and WhatsApp only reach parents who have a phone on file.
        // This trigger also creates an in-app notification for parents who
        // have a User account, and notifies admin/accountant roles.
        SchoolNotificationTriggerService.onFeePaymentRecorded({
          learnerId: result.invoice.learner.id,
          invoiceId: result.invoice.id,
          invoiceNumber: result.invoice.invoiceNumber,
          amount,
          receiptNumber: result.payment.receiptNumber,
          balance: Number(result.invoice.balance),
          invoiceStatus: newStatus,
          paymentMethod,
          schoolName: schoolName,
          // SMS and WhatsApp were already sent above when this number exists.
          inAppOnly: Boolean(contactPhone),
        }).catch((err) =>
          logger.warn('[FeeController] In-app notification trigger failed:', err?.message),
        );
      } catch (err) {
        logger.error('Post-payment error:', err);
      }
    })();

    // ── RECEIPT DATA (Task 4 — P2) ─────────────────────────────────────────
    // Structured receipt payload for frontend PDF generation.
    // Server-side PDF generation is unavailable on the current hosting
    // environment; the frontend (html2canvas / jsPDF) consumes this object.
    const school = await prisma.school.findFirst({ select: { name: true, logoUrl: true, phone: true, email: true, address: true } });
    const learner = result.invoice.learner;
    const receiptData = {
      receiptNumber: result.payment.receiptNumber,
      paymentDate: result.payment.paymentDate,
      paymentMethod,
      referenceNumber: referenceNumber || null,
      amount,
      invoiceNumber: result.invoice.invoiceNumber,
      invoiceStatus: result.invoice.status,
      balance: Number(result.invoice.balance),
      totalAmount: Number(result.invoice.totalAmount),
      paidAmount: Number(result.invoice.paidAmount),
      term: result.invoice.term,
      academicYear: result.invoice.academicYear,
      student: {
        name: `${learner.firstName} ${learner.lastName}`,
        admissionNumber: learner.admissionNumber,
        grade: learner.grade
      },
      school: {
        name: school?.name || PRODUCT_DISPLAY_NAME,
        logoUrl: school?.logoUrl || null,
        phone: school?.phone || null,
        email: school?.email || null,
        address: school?.address || null
      }
    };
    // ────────────────────────────────────────────────────────────────────────

    // Invalidate parent dashboard cache so balances reflect the recorded payment.
    await invalidateParentDashboardCache();

    res.status(201).json({ success: true, data: result, receiptData });
  }

  /**
   * Cancel an invoice (SUPER_ADMIN / ADMIN only).
   * Wires up the previously-dead CANCELLED PaymentStatus.
   * Cannot cancel an invoice that has existing payments.
   */
  async cancelInvoice(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const reason = String(req.body.reason || '').trim();
    const role = req.user!.role;

    if (!['SUPER_ADMIN', 'ADMIN'].includes(role)) {
      throw new ApiError(403, 'Only ADMIN or SUPER_ADMIN can cancel invoices');
    }
    if (reason.length < 5) throw new ApiError(400, 'Add a cancellation reason of at least 5 characters.');

    const cancelled = await prisma.$transaction(async (tx) => {
      const invoice = await tx.feeInvoice.findUnique({
        where: { id },
        include: {
          // Reversed payments remain archived and do not block cancellation.
          payments: { where: { archived: false } },
        },
      });
      if (!invoice) throw new ApiError(404, 'Invoice not found');
      if (invoice.archived) throw new ApiError(409, 'Archived invoices cannot be cancelled.');
      if (invoice.status === 'CANCELLED') throw new ApiError(400, 'Invoice is already cancelled');
      if (invoice.payments.length > 0
        || Number(invoice.paidAmount) > 0
        || Number(invoice.sponsorPaidAmount || 0) > 0
        || Number(invoice.transportPaid || 0) > 0) {
        throw new ApiError(409, 'This invoice has recorded payments. Reverse them first, then retry cancellation.');
      }

      // Reverse the original invoice posting and all posted revisions before
      // changing status. A ledger failure aborts this transaction.
      await accountingService.reverseFeeInvoiceLedger(invoice.invoiceNumber, tx);
      const claimed = await tx.feeInvoice.updateMany({
        where: {
          id: invoice.id,
          archived: false,
          status: { not: 'CANCELLED' },
          paidAmount: 0,
          sponsorPaidAmount: 0,
          transportPaid: 0,
        },
        data: { status: 'CANCELLED' as PaymentStatus },
      });
      if (claimed.count !== 1) throw new ApiError(409, 'Invoice changed while cancellation was being processed. Refresh and retry.');
      return tx.feeInvoice.findUnique({ where: { id: invoice.id } });
    }, { isolationLevel: 'Serializable' });

    logger.info(
      `[FeeController] Invoice ${cancelled?.invoiceNumber || id} cancelled by user ${req.user!.userId}. Reason: ${reason}`
    );

    if (cancelled) void this.tellParent(cancelled.learnerId, 'Invoice Cancelled', `Fee invoice ${cancelled.invoiceNumber} has been cancelled.`);

    res.json({
      success: true,
      data: cancelled,
      message: `Invoice ${cancelled?.invoiceNumber || id} cancelled and its posted charges reversed.`
    });
  }

  /**
   * Reverse a payment.
   * Updates invoice balance/status and archives the payment record.
   *
   * NOTE (Task 7 — P3): FeePayment.archivedBy is stored as String? (no FK
   * relation to User). The reversal actor's userId is already captured in
   * archivedBy and emitted to the audit log via the route middleware, so user
   * lookup can be performed via the AuditLog table if needed in future.
   */
  async reversePayment(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const { reason } = req.body;
    const userId = req.user!.userId;
    const role = req.user!.role;

    if (!['SUPER_ADMIN', 'ADMIN'].includes(role)) {
      throw new ApiError(403, 'Only ADMIN or SUPER_ADMIN can reverse payments');
    }

    const payment = await prisma.feePayment.findUnique({
      where: { id },
      include: { invoice: true }
    });

    if (!payment) throw new ApiError(404, 'Payment record not found');
    if (payment.archived) throw new ApiError(400, 'Payment has already been reversed');

    const amount = Number(payment.amount);
    const invoiceId = payment.invoiceId;

    await accountingService.ensureDefaultAccountingSetup();
    const [updatedPayment, updatedInvoice] = await prisma.$transaction(async (tx) => {
      // 1. Archive the payment. Claiming it first stops two people reversing it at once.
      const claimed = await tx.feePayment.updateMany({
        where: { id, archived: false },
        data: {
          archived: true,
          archivedAt: new Date(),
          archivedBy: userId,
          notes: payment.notes ? `${payment.notes} | Reversed: ${reason || 'Error correction'}` : `Reversed: ${reason || 'Error correction'}`
        }
      });
      if (claimed.count !== 1) throw new ApiError(409, 'Payment has already been reversed');
      const archived = await tx.feePayment.findUnique({ where: { id } });

      // 2. Mirror exactly what recording the payment changed.
      //
      //    Recording did: paidAmount += amount, balance -= amount (and the
      //    transport counters += transportChunk). So the reversal is the exact
      //    inverse for paidAmount and balance. balance is NOT recomputed as
      //    totalAmount - paidAmount, because approved waivers lower balance
      //    without touching paidAmount — that would silently undo them.
      //
      //    The transport counters are NOT a simple inverse: they must equal the
      //    SUM of what the remaining live payments allocated to transport. A
      //    blind `decrement payment.transportAmount` can leave transportPaid
      //    above paidAmount (or negative) whenever the invoice's counter has
      //    drifted, so we re-derive it from the payments that are still live.
      //    (Reversed payments stay in the table with archived=true.)
      const livePayments = await tx.feePayment.findMany({
        where: { invoiceId, archived: false, id: { not: id } },
        select: { amount: true, transportAmount: true, payerType: true },
      });
      const livePaid = livePayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
      const liveTransportPaid = livePayments
        .filter((p) => p.payerType !== 'SPONSOR')
        .reduce((sum, p) => sum + Number(p.transportAmount || 0), 0);
      const liveSponsorPaid = livePayments
        .filter((p) => p.payerType === 'SPONSOR')
        .reduce((sum, p) => sum + Number(p.amount || 0), 0);

      const invoice = payment.invoice;
      const transportBilled = Math.max(0, Number(invoice.transportBilled || 0));
      // Transport can never be "paid" beyond what the learner actually paid.
      const transportPaid = Math.min(liveTransportPaid, livePaid);
      const transportBalance = Math.max(0, transportBilled - transportPaid);
      // Undo the payment on the balance the invoice had before it was applied.
      const restoredBalance = Math.max(0, Number(invoice.balance || 0) + amount);

      const freshInv = await tx.feeInvoice.update({
        where: { id: invoiceId },
        data: {
          paidAmount: Number(livePaid.toFixed(2)),
          balance: Number(restoredBalance.toFixed(2)),
          transportPaid: Number(transportPaid.toFixed(2)),
          transportBalance: Number(transportBalance.toFixed(2)),
          sponsorPaidAmount: Number(liveSponsorPaid.toFixed(2)),
          sponsorBalance: Math.max(0, Number(invoice.sponsorAmount || 0) - liveSponsorPaid),
        }
      });

      // 3. Re-calculate status
      const paid = Number(freshInv.paidAmount);
      let newStatus: PaymentStatus = 'PARTIAL';
      if (paid <= 0 && Number(freshInv.sponsorPaidAmount || 0) <= 0) newStatus = 'PENDING';
      if (Number(freshInv.balance) <= 0 && Number(freshInv.sponsorBalance || 0) <= 0) newStatus = 'PAID';
      if (paid > Number(freshInv.totalAmount)) newStatus = 'OVERPAID';

      const finalInv = await tx.feeInvoice.update({
        where: { id: invoiceId },
        data: { status: newStatus }
      });

      // 4. Ledger entry in the same transaction: if it fails, nothing is reversed.
      await accountingService.postPaymentReversalToLedger(
        { id: payment.id, amount, receiptNumber: payment.receiptNumber },
        payment.paymentMethod,
        tx
      );

      return [archived, finalInv];
    }, { isolationLevel: 'Serializable' });

    logger.info(`[FeeController] Payment ${payment.receiptNumber} reversed by ${userId}. Reason: ${reason}`);
    await invalidateParentDashboardCache();
    void this.tellParent(updatedInvoice.learnerId, 'Payment Reversed',
      `Payment ${payment.receiptNumber} of KES ${amount.toLocaleString()} was reversed. Check your fee balance or contact the school.`);

    res.json({
      success: true,
      data: { payment: updatedPayment, invoice: updatedInvoice },
      message: `Payment ${payment.receiptNumber} reversed successfully`
    });
  }

  // ─── Overpayment Credit Allocation ─────────────────────────────────────────

  /**
   * GET /fees/overpaid
   * Lists all OVERPAID invoices with unallocated credit that finance staff
   * can allocate to sibling invoices.
   */
  async getOverpaidInvoices(req: AuthRequest, res: Response) {
    try {
      const invoices = await overpaymentCreditService.getOverpaidInvoices();
      res.json({ success: true, data: invoices, count: invoices.length });
    } catch (error: any) {
      logger.error('[FeeController] getOverpaidInvoices error:', error?.message);
      res.status(500).json({ success: false, message: error.message });
    }
  }

  /**
   * GET /fees/overpaid/:invoiceId/siblings
   * Returns outstanding invoices for siblings of the overpaid learner,
   * sorted by biggest balance first (pre-selected for allocation).
   */
  async getSiblingInvoicesForOverpayment(req: AuthRequest, res: Response) {
    const { invoiceId } = req.params;
    try {
      const invoice = await prisma.feeInvoice.findUnique({
        where: { id: invoiceId },
        select: { learnerId: true, status: true },
      });
      if (!invoice) throw new ApiError(404, 'Invoice not found');
      if (invoice.status !== 'OVERPAID') throw new ApiError(400, 'Invoice is not overpaid');

      const result = await overpaymentCreditService.getSiblingInvoices(invoice.learnerId);
      res.json({ success: true, data: result });
    } catch (error: any) {
      if (error instanceof ApiError) throw error;
      logger.error('[FeeController] getSiblingInvoicesForOverpayment error:', error?.message);
      res.status(500).json({ success: false, message: error.message });
    }
  }

  /**
   * POST /fees/overpaid/:invoiceId/allocate
   * Allocates credit from an overpaid invoice to a sibling's invoice.
   * Body: { targetInvoiceId, amount }
   */
  async allocateOverpaymentCredit(req: AuthRequest, res: Response) {
    const { invoiceId } = req.params;
    const { targetInvoiceId, amount } = req.body;
    const userId = req.user!.userId;

    if (!targetInvoiceId || !amount || amount <= 0) {
      throw new ApiError(400, 'targetInvoiceId and a positive amount are required');
    }

    try {
      const result = await overpaymentCreditService.allocateCredit(
        invoiceId,
        targetInvoiceId,
        Number(amount),
        userId,
      );
      res.json({ success: true, data: result, message: `Allocated KES ${Number(amount).toLocaleString()} to sibling invoice` });
    } catch (error: any) {
      if (error instanceof ApiError) throw error;
      logger.error('[FeeController] allocateOverpaymentCredit error:', error?.message);
      res.status(400).json({ success: false, message: error.message });
    }
  }

  // ─── Stats ─────────────────────────────────────────────────────────────────

  /**
   * GET /fees/balances
   *
   * One row per learner with their opening/current balance — the dataset
   * behind the "Fee Balances", "Cleared Students", "Overpay Students",
   * "Sponsored Students" and "All Balances" screens.
   *
   * `bucket` selects the population, and is always applied on the SERVER so
   * the counts in the sidebar and the rows on the page cannot disagree:
   *
   *   all       — every learner with at least one invoice in scope
   *   owing     — net balance > 0
   *   cleared   — net balance <= 0 and no overpayment
   *   overpaid  — net balance < 0 (credit held)
   *   sponsored — has an APPROVED LearnerFeeConfiguration with a sponsor or a
   *               non-NONE scholarship
   *   discounted— has an APPROVED configuration whose effect is a discount
   *               rather than a full exemption
   *
   * "Net balance" is the sum of invoice balances, not the sum of billed minus
   * paid: carry-forward (B/F) amounts are already folded into each invoice's
   * balance, so summing balances is the only figure that reconciles with the
   * statements a parent receives.
   */
  async getFeeBalances(req: AuthRequest, res: Response) {
    const {
      bucket = 'all',
      term,
      academicYear,
      grade,
      search,
      page = '1',
      limit = '50',
    } = req.query;

    const invoiceWhere: any = { archived: false };
    if (term && term !== 'all' && term !== 'undefined') {
      invoiceWhere.term = normalizeEnumValue(term as string) || term;
    }
    if (academicYear && academicYear !== 'all') {
      invoiceWhere.academicYear = parseInt(academicYear as string, 10);
    }
    if (grade && grade !== 'all') {
      invoiceWhere.learner = { grade: normalizeEnumValue(grade as string) || grade };
    }
    applyInvoiceInstitutionScope(req, invoiceWhere);

    // Aggregate in SQL: a school with 3,000 learners and 9 terms of history is
    // ~27k invoices, which is too much to fold in JS on every page view.
    const rows = await prisma.feeInvoice.groupBy({
      by: ['learnerId'],
      where: invoiceWhere,
      _sum: {
        totalAmount: true,
        paidAmount: true,
        balance: true,
        transportBilled: true,
        transportBalance: true,
        sponsorAmount: true,
        sponsorPaidAmount: true,
      },
      _count: { _all: true },
    });

    const learnerIds = rows.map((r) => r.learnerId);
    if (learnerIds.length === 0) {
      return res.json({
        success: true,
        data: [],
        bucketCounts: { all: 0, owing: 0, cleared: 0, overpaid: 0, sponsored: 0, discounted: 0 },
        totals: { billed: 0, paid: 0, balance: 0, credit: 0, waived: 0 },
        pagination: { total: 0, page: 1, limit: Number(limit), pages: 1 },
      });
    }

    const [learners, configurations, waivedByLearner] = await Promise.all([
      prisma.learner.findMany({
        where: { id: { in: learnerIds } },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          admissionNumber: true,
          grade: true,
          stream: true,
          parent: { select: { id: true, firstName: true, lastName: true, phone: true } },
        },
      }),
      prisma.learnerFeeConfiguration.findMany({
        where: {
          learnerId: { in: learnerIds },
          status: 'APPROVED',
          // A revoked configuration no longer applies, even though its status
          // still reads APPROVED — revocation is the newer field.
          revokedAt: null,
        },
        select: {
          learnerId: true,
          name: true,
          scholarshipType: true,
          scholarshipAmount: true,
          fullExemption: true,
          sponsorName: true,
        },
      }),
      prisma.feeWaiver.groupBy({
        by: ['invoiceId'],
        where: { status: 'APPROVED', archived: false },
        _sum: { amountWaived: true },
      }),
    ]);

    // Map approved waivers back to learners via their invoices.
    const invoiceToLearner = await prisma.feeInvoice.findMany({
      where: { id: { in: waivedByLearner.map((w) => w.invoiceId) } },
      select: { id: true, learnerId: true },
    });
    const invoiceOwner = new Map(invoiceToLearner.map((i) => [i.id, i.learnerId]));
    const waivedByLearnerId = new Map<string, number>();
    waivedByLearner.forEach((w) => {
      const owner = invoiceOwner.get(w.invoiceId);
      if (!owner) return;
      waivedByLearnerId.set(owner, (waivedByLearnerId.get(owner) || 0) + Number(w._sum.amountWaived || 0));
    });

    const configByLearner = new Map<string, typeof configurations>();
    configurations.forEach((c) => {
      const list = configByLearner.get(c.learnerId) || [];
      list.push(c);
      configByLearner.set(c.learnerId, list);
    });

    const num = (v: any) => Number(v || 0);
    const searchTerm = String(search || '').trim().toLowerCase();

    const assembled = rows
      .map((r) => {
        const learner = learners.find((l) => l.id === r.learnerId);
        if (!learner) return null;

        const billed = num(r._sum.totalAmount);
        const paid = num(r._sum.paidAmount);
        const balance = num(r._sum.balance);
        const sponsorBilled = num(r._sum.sponsorAmount);
        const sponsorPaid = num(r._sum.sponsorPaidAmount);
        const configs = configByLearner.get(r.learnerId) || [];
        const funded = configs.find((c) => c.sponsorName || c.scholarshipType !== 'NONE');

        const classification =
          balance < 0 ? 'overpaid'
            : balance > 0 ? 'owing'
              : 'cleared';

        const isDiscounted = !!funded && !funded.fullExemption && funded.scholarshipType !== 'FULL';

        return {
          learnerId: r.learnerId,
          admissionNumber: learner.admissionNumber,
          learnerName: `${learner.firstName} ${learner.lastName}`.trim(),
          grade: learner.grade,
          stream: learner.stream,
          parentName: learner.parent
            ? `${learner.parent.firstName} ${learner.parent.lastName}`.trim()
            : null,
          parentPhone: learner.parent?.phone || null,
          invoices: r._count._all,
          billed,
          paid,
          balance,
          credit: balance < 0 ? Math.abs(balance) : 0,
          waived: waivedByLearnerId.get(r.learnerId) || 0,
          transportBilled: num(r._sum.transportBilled),
          transportBalance: num(r._sum.transportBalance),
          sponsorBilled,
          sponsorPaid,
          sponsorName: funded?.sponsorName || null,
          scholarshipType: funded?.scholarshipType || 'NONE',
          scholarshipAmount: funded?.scholarshipAmount ? Number(funded.scholarshipAmount) : null,
          classification,
          isSponsored: !!funded,
          isDiscounted,
        };
      })
      .filter(Boolean) as any[];

    const bucketCounts = {
      all: assembled.length,
      owing: assembled.filter((r) => r.classification === 'owing').length,
      cleared: assembled.filter((r) => r.classification === 'cleared').length,
      overpaid: assembled.filter((r) => r.classification === 'overpaid').length,
      sponsored: assembled.filter((r) => r.isSponsored).length,
      discounted: assembled.filter((r) => r.isDiscounted).length,
    };

    const bucketPredicate: Record<string, (r: any) => boolean> = {
      all: () => true,
      owing: (r) => r.classification === 'owing',
      cleared: (r) => r.classification === 'cleared',
      overpaid: (r) => r.classification === 'overpaid',
      sponsored: (r) => r.isSponsored,
      discounted: (r) => r.isDiscounted,
    };
    const predicate = bucketPredicate[String(bucket)] || bucketPredicate.all;

    const filtered = assembled.filter((r) => {
      if (!predicate(r)) return false;
      if (!searchTerm) return true;
      return (
        r.learnerName.toLowerCase().includes(searchTerm)
        || String(r.admissionNumber || '').toLowerCase().includes(searchTerm)
        || String(r.parentName || '').toLowerCase().includes(searchTerm)
      );
    });

    // Owing first and largest-first — that is the order a bursar works in.
    filtered.sort((a, b) => b.balance - a.balance);

    const totals = filtered.reduce(
      (acc, r) => ({
        billed: acc.billed + r.billed,
        paid: acc.paid + r.paid,
        balance: acc.balance + r.balance,
        credit: acc.credit + r.credit,
        waived: acc.waived + r.waived,
      }),
      { billed: 0, paid: 0, balance: 0, credit: 0, waived: 0 },
    );

    const pageNum = Math.max(1, parseInt(String(page), 10) || 1);
    const pageSize = limit === 'all' ? filtered.length : Math.min(500, Math.max(1, parseInt(String(limit), 10) || 50));
    const start = (pageNum - 1) * pageSize;

    res.json({
      success: true,
      data: filtered.slice(start, start + pageSize),
      bucketCounts,
      totals,
      pagination: {
        total: filtered.length,
        page: pageNum,
        limit: pageSize,
        pages: pageSize > 0 ? Math.ceil(filtered.length / pageSize) : 1,
      },
    });
  }

  /**
   * GET /fees/waivers/pending
   *
   * Waiver requests awaiting approval, with the invoice and learner they
   * belong to. Separate from the generic listWaivers() because the approval
   * screen needs the amount context to make a decision, and a reviewer should
   * never have to open three pages to find out who is asking for what.
   *
   * Scoped through the invoice's learner. A waiver row carries no grade of its
   * own, so the institution filter has to arrive via `invoice.learner` — the
   * same shape getPendingReversals() uses. Without it this endpoint returned
   * every pending waiver in the database, across schools.
   */
  async getPendingWaivers(req: AuthRequest, res: Response) {
    const invoiceScope: any = { archived: false };
    applyInvoiceInstitutionScope(req, invoiceScope);

    const rows = await prisma.feeWaiver.findMany({
      where: { status: 'PENDING', archived: false, invoice: invoiceScope },
      // Approval queue: oldest request first (FIFO) — deliberately not recency.
      orderBy: { createdAt: 'asc' },
      include: {
        invoice: {
          select: {
            id: true,
            invoiceNumber: true,
            term: true,
            academicYear: true,
            totalAmount: true,
            paidAmount: true,
            balance: true,
            learner: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                admissionNumber: true,
                grade: true,
              },
            },
          },
        },
        createdBy: { select: { id: true, firstName: true, lastName: true } },
      },
    });

    const totalRequested = rows.reduce((sum, r) => sum + Number(r.amountWaived || 0), 0);

    res.json({
      success: true,
      data: rows,
      count: rows.length,
      totals: { requested: totalRequested },
    });
  }

  /**
   * GET /fees/waivers/summary
   *
   * What waivers have cost the school, not what is waiting in the queue. An
   * owner opening "waivers" is asking how much revenue was given away and
   * whether collections look worse than they are because of it — the approval
   * queue is a bursar's question, and it has its own screen.
   *
   * Returns granted totals by category and by term, the pending queue size, and
   * the gross-vs-net collection figure so a low collection rate can be read
   * correctly.
   */
  async getWaiverSummary(req: AuthRequest, res: Response) {
    const { academicYear } = req.query;

    const invoiceScope: any = { archived: false };
    if (academicYear && academicYear !== 'all') {
      const year = parseInt(academicYear as string, 10);
      if (Number.isFinite(year)) invoiceScope.academicYear = year;
    }
    applyInvoiceInstitutionScope(req, invoiceScope);

    const [approved, pending, billed] = await Promise.all([
      prisma.feeWaiver.findMany({
        where: { status: 'APPROVED', archived: false, invoice: invoiceScope },
        select: {
          amountWaived: true,
          waiverCategory: true,
          approvedAt: true,
          createdAt: true,
          invoice: { select: { term: true, academicYear: true } },
        },
      }),
      prisma.feeWaiver.aggregate({
        where: { status: 'PENDING', archived: false, invoice: invoiceScope },
        _sum: { amountWaived: true },
        _count: true,
      }),
      prisma.feeInvoice.aggregate({
        where: invoiceScope,
        _sum: { totalAmount: true, paidAmount: true, balance: true },
      }),
    ]);

    const grantedTotal = approved.reduce((sum, w) => sum + Number(w.amountWaived || 0), 0);

    // Category split. waiverCategory is a free string defaulting to OTHER, so
    // anything unrecognised is folded in rather than dropped.
    const byCategoryMap = new Map<string, { amount: number; count: number }>();
    approved.forEach((w) => {
      const key = String(w.waiverCategory || 'OTHER').toUpperCase();
      const bucket = byCategoryMap.get(key) || { amount: 0, count: 0 };
      bucket.amount += Number(w.amountWaived || 0);
      bucket.count += 1;
      byCategoryMap.set(key, bucket);
    });
    const byCategory = Array.from(byCategoryMap.entries())
      .map(([category, v]) => ({ category, amount: v.amount, count: v.count }))
      .sort((a, b) => b.amount - a.amount);

    // Term split, newest first — an owner compares this term with the last.
    const byTermMap = new Map<string, { amount: number; count: number; academicYear: number; term: string }>();
    approved.forEach((w) => {
      const term = String(w.invoice?.term || 'UNKNOWN');
      const year = Number(w.invoice?.academicYear || 0);
      const key = `${year}-${term}`;
      const bucket = byTermMap.get(key) || { amount: 0, count: 0, academicYear: year, term };
      bucket.amount += Number(w.amountWaived || 0);
      bucket.count += 1;
      byTermMap.set(key, bucket);
    });
    const byTerm = Array.from(byTermMap.values())
      .sort((a, b) => (b.academicYear - a.academicYear) || String(b.term).localeCompare(String(a.term)));

    const totalBilled = Number(billed._sum?.totalAmount || 0);
    const totalPaid = Number(billed._sum?.paidAmount || 0);

    res.json({
      success: true,
      data: {
        granted: { amount: grantedTotal, count: approved.length },
        pending: {
          amount: Number(pending._sum?.amountWaived || 0),
          count: pending._count || 0,
        },
        byCategory,
        byTerm,
        // Net-of-waivers is the honest denominator: a school that waived 12% of
        // its billing has not "failed" to collect that 12%.
        collections: {
          billed: totalBilled,
          paid: totalPaid,
          outstanding: Number(billed._sum?.balance || 0),
          waived: grantedTotal,
          collectable: Math.max(0, totalBilled - grantedTotal),
          collectionRateGross: totalBilled > 0 ? (totalPaid / totalBilled) * 100 : 0,
          collectionRateNet:
            totalBilled - grantedTotal > 0
              ? (totalPaid / Math.max(1, totalBilled - grantedTotal)) * 100
              : 0,
        },
      },
    });
  }

  /**
   * GET /fees/overpayments/pending
   *
   * Invoices holding a credit that nobody has allocated yet. Mirrors
   * getOverpaidInvoices() but returns a flat list shaped for a review table
   * (learner, invoice, credit, age of the credit) rather than the allocation
   * workflow's payload.
   */
  async getPendingOverpayments(req: AuthRequest, res: Response) {
    const where: any = {
      archived: false,
      paidAmount: { gt: prisma.feeInvoice.fields.totalAmount },
    };
    applyInvoiceInstitutionScope(req, where);

    const rows = await prisma.feeInvoice.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        invoiceNumber: true,
        term: true,
        academicYear: true,
        totalAmount: true,
        paidAmount: true,
        balance: true,
        updatedAt: true,
        learner: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            admissionNumber: true,
            grade: true,
            parent: { select: { phone: true } },
          },
        },
        payments: {
          where: { archived: false },
          orderBy: { paymentDate: 'desc' },
          take: 1,
          select: { paymentDate: true, paymentMethod: true, referenceNumber: true },
        },
      },
    });

    const data = rows.map((r) => ({
      ...r,
      credit: Number(r.paidAmount) - Number(r.totalAmount),
    }));

    res.json({
      success: true,
      data,
      count: data.length,
      totals: { credit: data.reduce((s, r) => s + r.credit, 0) },
    });
  }

  /**
   * GET /fees/payments/pending-reversals
   *
   * Payments that have been flagged for reversal but not yet actioned.
   * A reversal is not a status on FeePayment — it is recorded as an
   * accounting-period adjustment — so "pending" means the payment was made
   * after the last closed accounting period and is therefore still reversible.
   * Reversed payments are excluded by matching the reversal ledger entries.
   */
  async getPendingReversals(req: AuthRequest, res: Response) {
    // A reversal is posted to the same journal as the receipt, so any entry
    // sharing a receipt's reference is either that receipt or its reversal.
    // Two entries on one reference means the pair is already netted off.
    const entriesByRef = await prisma.journalEntry.groupBy({
      by: ['reference'],
      where: { reference: { not: null } },
      _count: { _all: true },
    });
    const reversedSet = new Set(
      entriesByRef
        .filter((e) => e.reference && (e._count._all || 0) > 1)
        .map((e) => e.reference as string),
    );

    const invoiceScope: any = { archived: false };
    applyInvoiceInstitutionScope(req, invoiceScope);

    const payments = await prisma.feePayment.findMany({
      where: {
        archived: false,
        invoice: invoiceScope,
      },
      orderBy: { paymentDate: 'desc' },
      take: 500,
      include: {
        invoice: {
          select: {
            id: true,
            invoiceNumber: true,
            term: true,
            academicYear: true,
            totalAmount: true,
            paidAmount: true,
            learner: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                admissionNumber: true,
                grade: true,
              },
            },
          },
        },
        recorder: { select: { id: true, firstName: true, lastName: true } },
        refunds: { select: { id: true, status: true, amount: true } },
      },
    });

    const pending = payments.filter((p) => {
      const ref = p.referenceNumber || p.receiptNumber;
      if (ref && reversedSet.has(ref)) return false;
      // A payment already refunded is settled elsewhere — not a reversal.
      if (p.refunds.some((r) => r.status === 'DISBURSED' || r.status === 'MANUAL')) return false;
      return true;
    });

    res.json({
      success: true,
      data: pending,
      count: pending.length,
      totals: { amount: pending.reduce((s, p) => s + Number(p.amount || 0), 0) },
    });
  }

  /**
   * GET /fees/payments/track
   *
   * Payment ledger grouped by one of three dimensions:
   *   by-term     — term × academic year (the bursar's reconciliation view)
   *   by-tdate    — the date the money was received
   *   by-pdate    — the due date of the invoice the money was applied to
   *
   * The distinction between the last two matters: a parent can pay a Term 2
   * invoice in Term 3, and the two reports answer different questions
   * ("how much came in this week" vs "how much of what was due this week has
   * been paid").
   */
  async trackPayments(req: AuthRequest, res: Response) {
    const { groupBy = 'by-term', term, academicYear, grade, startDate, endDate } = req.query;

    const invoiceScope: any = { archived: false };
    if (term && term !== 'all' && term !== 'undefined') {
      invoiceScope.term = normalizeEnumValue(term as string) || term;
    }
    if (academicYear && academicYear !== 'all') {
      invoiceScope.academicYear = parseInt(academicYear as string, 10);
    }
    if (grade && grade !== 'all') {
      invoiceScope.learner = { grade: normalizeEnumValue(grade as string) || grade };
    }
    applyInvoiceInstitutionScope(req, invoiceScope);

    const paymentWhere: any = { archived: false, invoice: invoiceScope };
    if (startDate || endDate) {
      paymentWhere.paymentDate = {};
      if (startDate) paymentWhere.paymentDate.gte = new Date(startDate as string);
      if (endDate) {
        const end = new Date(endDate as string);
        end.setHours(23, 59, 59, 999);
        paymentWhere.paymentDate.lte = end;
      }
    }

    const payments = await prisma.feePayment.findMany({
      where: paymentWhere,
      orderBy: { paymentDate: 'asc' },
      select: {
        id: true,
        amount: true,
        transportAmount: true,
        paymentDate: true,
        paymentMethod: true,
        receiptNumber: true,
        referenceNumber: true,
        invoice: {
          select: {
            id: true,
            invoiceNumber: true,
            term: true,
            academicYear: true,
            dueDate: true,
            totalAmount: true,
            balance: true,
            learner: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                admissionNumber: true,
                grade: true,
              },
            },
          },
        },
      },
    });

    const isoDay = (d: Date) => new Date(d).toISOString().slice(0, 10);
    const buckets = new Map<string, any>();

    payments.forEach((p) => {
      let key: string;
      let sortKey: string;
      let label: string;

      if (groupBy === 'by-tdate') {
        key = isoDay(p.paymentDate);
        sortKey = key;
        label = key;
      } else if (groupBy === 'by-pdate') {
        key = isoDay(p.invoice.dueDate);
        sortKey = key;
        label = key;
      } else {
        const termValue = String(p.invoice.term || '');
        key = `${p.invoice.academicYear}|${termValue}`;
        sortKey = `${p.invoice.academicYear}-${termValue.replace(/\D/g, '').padStart(2, '0')}`;
        label = `${termValue.replace('_', ' ')} ${p.invoice.academicYear}`;
      }

      const existing = buckets.get(key) || {
        key,
        sortKey,
        label,
        term: p.invoice.term,
        academicYear: p.invoice.academicYear,
        count: 0,
        amount: 0,
        transportAmount: 0,
        methods: {} as Record<string, number>,
      };

      existing.count += 1;
      existing.amount += Number(p.amount || 0);
      existing.transportAmount += Number(p.transportAmount || 0);
      existing.methods[p.paymentMethod] = (existing.methods[p.paymentMethod] || 0) + Number(p.amount || 0);

      buckets.set(key, existing);
    });

    const data = Array.from(buckets.values()).sort((a, b) =>
      a.sortKey.localeCompare(b.sortKey),
    );

    res.json({
      success: true,
      groupBy,
      data,
      totals: {
        count: payments.length,
        amount: data.reduce((s, r) => s + r.amount, 0),
        transportAmount: data.reduce((s, r) => s + r.transportAmount, 0),
      },
    });
  }

  async getPaymentStats(req: AuthRequest, res: Response) {
    const { academicYear, term, grade, startDate, endDate } = req.query;
    const invoiceWhere: any = {};
    const paymentWhere: any = {};

    if (academicYear) invoiceWhere.academicYear = parseInt(academicYear as string);
    if (term && term !== 'all') invoiceWhere.term = term;
    if (grade && grade !== 'all') invoiceWhere.learner = { grade: grade as string };

    if (startDate) {
      invoiceWhere.createdAt = { gte: new Date(startDate as string) };
      paymentWhere.paymentDate = { gte: new Date(startDate as string) };
    }
    if (endDate) {
      const end = new Date(endDate as string);
      end.setHours(23, 59, 59, 999);
      invoiceWhere.createdAt = { ...invoiceWhere.createdAt, lte: end };
      paymentWhere.paymentDate = { ...paymentWhere.paymentDate, lte: end };
    }

    if (academicYear || (term && term !== 'all') || (grade && grade !== 'all')) {
      paymentWhere.invoice = {};
      if (academicYear) paymentWhere.invoice.academicYear = parseInt(academicYear as string);
      if (term && term !== 'all') paymentWhere.invoice.term = term;
      if (grade && grade !== 'all') paymentWhere.invoice.learner = { grade: grade as string };
    }

    // Active fee reporting: only invoices that still count toward the term's
    // fee roll. Without this the stats include invoices already retired to the
    // inactive-student-balances bucket (archived) and invoices held by learners
    // who have left the active roll — which is what made the card read
    // 339 invoices / KES 4,675,350 against the 324 / KES 4,658,550 fee roll.
    applyInvoiceInstitutionScope(req, invoiceWhere);
    invoiceWhere.archived = false;

    const [totalInvoices, invoicesByStatus] = await Promise.all([
      prisma.feeInvoice.count({ where: invoiceWhere }),
      prisma.feeInvoice.groupBy({
        by: ['status'],
        where: invoiceWhere,
        _count: true,
        _sum: { totalAmount: true, paidAmount: true, balance: true, transportBilled: true, transportPaid: true, transportBalance: true }
      })
    ]);

    const totalExpected  = invoicesByStatus.reduce((acc, curr) => acc + Number(curr._sum.totalAmount || 0), 0);
    const totalCollected = invoicesByStatus.reduce((acc, curr) => acc + Number(curr._sum.paidAmount  || 0), 0);
    const totalOutstanding = invoicesByStatus.reduce((acc, curr) => acc + Number(curr._sum.balance   || 0), 0);
    const collectionRate = totalExpected > 0 ? Math.round((totalCollected / totalExpected) * 100) : 0;

    const transportExpected  = invoicesByStatus.reduce((acc, curr) => acc + Number(curr._sum.transportBilled || 0), 0);
    const transportCollected = invoicesByStatus.reduce((acc, curr) => acc + Number(curr._sum.transportPaid   || 0), 0);
    const transportOutstanding = invoicesByStatus.reduce((acc, curr) => acc + Number(curr._sum.transportBalance || 0), 0);

    const paidInvoices    = invoicesByStatus.find(i => i.status === 'PAID')?._count    || 0;
    const partialInvoices = invoicesByStatus.find(i => i.status === 'PARTIAL')?._count || 0;
    const pendingInvoices = invoicesByStatus.find(i => i.status === 'PENDING')?._count || 0;
    const waivedInvoices  = invoicesByStatus.find(i => i.status === 'WAIVED')?._count  || 0;
    const cancelledInvoices = invoicesByStatus.find(i => i.status === 'CANCELLED')?._count || 0;
    const overdueInvoices = await prisma.feeInvoice.count({
      where: {
        ...invoiceWhere,
        status: { notIn: ['PAID', 'OVERPAID', 'CANCELLED', 'WAIVED'] },
        dueDate: { lt: new Date() }
      }
    });

    const paymentsByMethod = await prisma.feePayment.groupBy({
      by: ['paymentMethod'],
      where: paymentWhere,
      _count: true,
      _sum: { amount: true }
    });

    const paymentMethods = paymentsByMethod.map(p => ({
      method: p.paymentMethod,
      amount: Number(p._sum.amount || 0),
      count: p._count
    }));

    // Grade-wise breakdown (DB groupBy — no full table scan into JS)
    const gradeGroupRaw = await prisma.feeInvoice.groupBy({
      by: ['learnerId'] as any,
      where: invoiceWhere,
      _sum: { totalAmount: true, paidAmount: true, balance: true }
    });

    const learnerIds = gradeGroupRaw.map((r: any) => r.learnerId).filter(Boolean);
    const learnerGrades = learnerIds.length > 0
      ? await prisma.learner.findMany({
          where: { id: { in: learnerIds } },
          select: { id: true, grade: true }
        })
      : [];

    const gradeIdMap = new Map(learnerGrades.map(l => [l.id, l.grade || 'Unknown']));
    const gradeAgg: Record<string, { expected: number; collected: number; outstanding: number; studentIds: Set<string> }> = {};

    for (const row of gradeGroupRaw as any[]) {
      const g = gradeIdMap.get(row.learnerId) ?? 'Unknown';
      if (!gradeAgg[g]) gradeAgg[g] = { expected: 0, collected: 0, outstanding: 0, studentIds: new Set() };
      gradeAgg[g].studentIds.add(row.learnerId);
      gradeAgg[g].expected    += Number(row._sum.totalAmount || 0);
      gradeAgg[g].collected   += Number(row._sum.paidAmount  || 0);
      gradeAgg[g].outstanding += Number(row._sum.balance     || 0);
    }

    const gradeWiseCollection = Object.entries(gradeAgg).map(([g, gm]) => ({
      grade: g.replace(/_/g, ' '),
      studentCount: gm.studentIds.size,
      expected: gm.expected,
      collected: gm.collected,
      outstanding: gm.outstanding,
      collectionRate: gm.expected > 0 ? Math.round((gm.collected / gm.expected) * 100) : 0
    }));

    // Transport metrics
    //
    // A learner counts as a transport student only while they are on the active
    // roll. `isTransportStudent` is a sticky flag — it is set when the learner
    // is put on a route and is never cleared when they graduate or drop out —
    // so filtering on the flag alone counted 74 students against a billed
    // population of 68 (the 6 leavers still carried the flag).
    const transportLearnerIds = learnerIds.length > 0
      ? await prisma.learner.findMany({
          where: { id: { in: learnerIds }, isTransportStudent: true, status: 'ACTIVE', archived: false },
          select: { id: true }
        })
      : [];
    const transportStudentCount = transportLearnerIds.length;

    res.json({
      success: true,
      data: {
        totalExpected, totalCollected, totalOutstanding, collectionRate,
        totalInvoices, paidInvoices, partialInvoices, pendingInvoices,
        waivedInvoices, cancelledInvoices, overdueInvoices,
        paymentMethods, gradeWiseCollection,
        transport: {
          studentCount: transportStudentCount,
          expected: transportExpected,
          collected: transportCollected,
          outstanding: transportOutstanding,
          collectionRate: transportExpected > 0
            ? Math.round((transportCollected / transportExpected) * 100)
            : 0
        }
      }
    });
  }

  /**
   * Bulk generate invoices.
   *
   * FIX: transport amount now uses resolveTransportAmount() per-learner instead
   * of the binary totalWithTransport/totalWithoutTransport pre-calculation, so
   * route-specific pricing is honoured for each student individually.
   */
  /**
   * Inactive Student Balances report.
   *
   * Lists the carry-forward balances still owed by learners who have left the
   * active roll (graduated / dropped out / transferred out). These balances are
   * deliberately kept OUT of every active fee report — see
   * applyInvoiceInstitutionScope, which only counts ACTIVE learners — so this is
   * the single place they surface.
   *
   * Read-only: no ledger or invoice mutation happens here.
   */
  async getInactiveBalances(req: AuthRequest, res: Response) {
    const { academicYear, term, grade, status } = req.query;

    const filters: { academicYear?: number; term?: string; grade?: string; status?: string } = {};
    if (academicYear && academicYear !== 'all') filters.academicYear = parseInt(academicYear as string, 10);
    if (term && term !== 'all') filters.term = normalizeEnumValue(term as string) || (term as string);
    if (grade && grade !== 'all') filters.grade = grade as string;
    if (status && status !== 'all') filters.status = status as string;

    const result = await listInactiveBalances(filters);

    res.json({
      success: true,
      data: {
        ...result.summary,
        summary: result.summary,
        rows: result.rows,
      },
    });
  }

  async bulkGenerateInvoices(req: AuthRequest, res: Response) {
    const { feeStructureId, term, academicYear, dueDate, grade, stream, scope } = req.body;
    const userId = req.user!.userId;
    const normalizedTerm = normalizeEnumValue(term) || term;
    const normalizedYear = Number(academicYear);
    const normalizedScope = String(scope || '').toUpperCase();

    if (!normalizedTerm || !normalizedYear || !dueDate) {
      throw new ApiError(400, 'term, academicYear and dueDate are required');
    }

    let learners = await prisma.learner.findMany({
      where: {
        status: 'ACTIVE',
        archived: false,
        ...(normalizedScope === 'WHOLE_SCHOOL'
          ? {}
          : { grade, stream: stream || undefined })
      }
    });

    if (learners.length === 0) {
      if (normalizedScope === 'WHOLE_SCHOOL') {
        throw new ApiError(400, 'No active learners found in the school');
      }
      throw new ApiError(400, 'No active learners found for selected grade/stream');
    }

    // Resolve fee structure per learner (whole school) or single provided structure.
    let structureByGrade = new Map<string, any>();

    if (normalizedScope === 'WHOLE_SCHOOL') {
      const structures = await prisma.feeStructure.findMany({
        where: {
          active: true,
          archived: false,
          term: normalizedTerm,
          academicYear: normalizedYear
        },
        include: { feeItems: { include: { feeType: true } } } as any
      });

      for (const fs of structures) {
        if (fs.grade && !structureByGrade.has(fs.grade)) {
          structureByGrade.set(fs.grade, fs);
        }
      }

      learners = learners.filter((l) => structureByGrade.has(String(l.grade || '')));
      if (learners.length === 0) {
        throw new ApiError(400, 'No active learners have a matching active fee structure for the selected term/year');
      }
    } else {
      const feeStructure = await prisma.feeStructure.findUnique({
        where: { id: feeStructureId },
        include: { feeItems: { include: { feeType: true } } } as any
      });
      if (!feeStructure) throw new ApiError(404, 'Fee structure not found');
    }

    // Pre-fetch already-invoiced learners in one query. An opening-balance
    // placeholder (imported B/F only — no term fee yet) does NOT count as
    // invoiced: bulk invoicing converts that same row into the full term
    // invoice instead of skipping the learner.
    const learnerIds = learners.map(l => l.id);
    const periodInvoiceSelect = {
      id: true,
      learnerId: true,
      invoiceNumber: true,
      totalAmount: true,
      carryForwardAmount: true,
      paidAmount: true,
      sponsorAmount: true,
    };
    const alreadyInvoiced = await prisma.feeInvoice.findMany({
      where: {
        learnerId: { in: learnerIds },
        term: normalizedTerm,
        academicYear: normalizedYear,
        archived: false,
        status: { not: 'CANCELLED' as PaymentStatus },
        ...(normalizedScope === 'WHOLE_SCHOOL' ? {} : { feeStructureId })
      },
      select: periodInvoiceSelect
    });
    const placeholderByLearner = new Map<string, any>();
    const alreadyInvoicedSet = new Set<string>();
    for (const inv of alreadyInvoiced as any[]) {
      if (isOpeningBalancePlaceholder(inv)) {
        placeholderByLearner.set(inv.learnerId, inv);
      } else {
        alreadyInvoicedSet.add(inv.learnerId);
      }
    }
    const learnersToInvoice = learners.filter(l => !alreadyInvoicedSet.has(l.id));

    if (learnersToInvoice.length === 0) {
      return res.status(200).json({
        success: true,
        data: [],
        count: 0,
        message: 'All learners in this grade already have invoices for this period.'
      });
    }

    const prevCtx = getPreviousTermContext(normalizedTerm, normalizedYear);
    const carryForwardByLearner = new Map<string, number>();
    if (prevCtx) {
      const previousInvoices = await prisma.feeInvoice.findMany({
        where: {
          learnerId: { in: learnersToInvoice.map((l) => l.id) },
          term: prevCtx.term as any,
          academicYear: prevCtx.academicYear,
          archived: false,
          status: { not: 'CANCELLED' as PaymentStatus }
        },
        select: { learnerId: true, balance: true }
      });
      for (const inv of previousInvoices) {
        const current = carryForwardByLearner.get(inv.learnerId) || 0;
        // Use net prior-term balance so credits (negative balances) automatically reduce next-term billed amount.
        carryForwardByLearner.set(inv.learnerId, current + Number(inv.balance || 0));
      }
    }
    // A learner already holding an imported B/F placeholder carries exactly the
    // B/F that placeholder recorded — never a second sum of prior-term invoices.
    for (const [learnerId, placeholder] of placeholderByLearner.entries()) {
      carryForwardByLearner.set(learnerId, Math.max(0, Number(placeholder.carryForwardAmount || 0)));
    }

    // Resolve amounts per learner so structure/transport are accurate for each record.
    const invoiceDrafts = await mapWithConcurrency(
      learnersToInvoice,
      BULK_INVOICE_CALCULATION_CONCURRENCY,
      async (learner) => {
        const resolvedStructure = normalizedScope === 'WHOLE_SCHOOL'
          ? structureByGrade.get(String(learner.grade || ''))
          : { id: feeStructureId };

        if (!resolvedStructure?.id) return null;
        const carryForwardAmount = Number(carryForwardByLearner.get(learner.id) || 0);
        const structure = normalizedScope === 'WHOLE_SCHOOL'
          ? resolvedStructure
          : await prisma.feeStructure.findUnique({
              where: { id: resolvedStructure.id },
              include: { feeItems: { include: { feeType: true } } } as any,
            });
        if (!structure) return null;
        const calculation = await calculateLearnerInvoice({
          learner,
          feeStructure: structure,
          term: normalizedTerm,
          academicYear: normalizedYear,
          carryForwardAmount,
        });

        const placeholder = placeholderByLearner.get(learner.id);
        return {
          learner,
          feeStructureId: resolvedStructure.id,
          placeholderId: placeholder?.id ?? null,
          calculation,
        };
      }
    );
    const validDrafts = invoiceDrafts.filter(Boolean) as Array<any>;

    if (validDrafts.length === 0) {
      throw new ApiError(400, 'No eligible learners found for invoice generation');
    }

    let results: any[];
    let lastError: any;

    await accountingService.ensureDefaultAccountingSetup();
    for (let attempt = 1; attempt <= INVOICE_NUMBER_RETRY_COUNT; attempt++) {
      try {
        results = await prisma.$transaction(async (tx: any) => {
          await acquireInvoiceGenerationLock(tx, normalizedYear);
          const currentInvoices = await tx.feeInvoice.findMany({
            where: {
              learnerId: { in: validDrafts.map((draft) => draft.learner.id) },
              term: normalizedTerm,
              academicYear: normalizedYear,
              archived: false,
              status: { not: 'CANCELLED' as PaymentStatus },
              ...(normalizedScope === 'WHOLE_SCHOOL' ? {} : { feeStructureId }),
            },
            select: {
              id: true,
              learnerId: true,
              invoiceNumber: true,
              totalAmount: true,
              carryForwardAmount: true,
              paidAmount: true,
              sponsorAmount: true,
            },
          });

          // One active invoice per learner; prefer a genuine invoice over a
          // placeholder when both exist.
          const currentByLearner = new Map<string, any>();
          for (const invoice of currentInvoices as any[]) {
            if (!invoice?.learnerId) continue;
            const existing = currentByLearner.get(invoice.learnerId);
            if (!existing) {
              currentByLearner.set(invoice.learnerId, invoice);
            } else if (!isOpeningBalancePlaceholder(existing) && isOpeningBalancePlaceholder(invoice)) {
              currentByLearner.set(invoice.learnerId, invoice);
            }
          }

          const toCreate: any[] = [];
          const toConvert: any[] = [];
          for (const draft of validDrafts) {
            const existing = currentByLearner.get(draft.learner.id);
            if (!existing) {
              toCreate.push(draft);
            } else if (isOpeningBalancePlaceholder(existing)) {
              // Convert the placeholder in place: term fee + its carried B/F.
              toConvert.push({ draft, placeholder: existing });
            }
            // A genuine invoice keeps the learner skipped.
          }
          if (toCreate.length === 0 && toConvert.length === 0) return [];

          const invoices: any[] = [];
          let nextSequence = await getMaxStandardInvoiceSequence(tx, normalizedYear) + (toCreate.length > 0 ? 1 : 0);

          for (const { draft, placeholder } of toConvert) {
            const calculation = draft.calculation;
            const status = calculation.totalAmount === 0 && calculation.sponsorAmount === 0 ? 'PAID' : 'PENDING';
            const updated = await tx.feeInvoice.update({
              where: { id: placeholder.id },
              data: {
                totalAmount: calculation.totalAmount,
                balance: calculation.totalAmount,
                transportBilled: calculation.transportAmount,
                transportBalance: calculation.transportAmount,
                grossAmount: calculation.grossAmount,
                adjustmentAmount: calculation.adjustmentAmount,
                sponsorAmount: calculation.sponsorAmount,
                sponsorBalance: calculation.sponsorAmount,
                studentAmount: calculation.studentAmount,
                carryForwardAmount: calculation.carryForwardAmount,
                calculationSnapshot: calculation.calculationSnapshot,
                feeConfigurationId: calculation.feeConfigurationId,
                status,
              },
            });
            await accountingService.postFeeInvoiceToLedger(updated, tx);
            invoices.push(updated);
          }

          for (const draft of toCreate) {
            const learner = draft.learner;
            const invoiceNumber = `INV-${normalizedYear}-${String(nextSequence).padStart(6, '0')}`;
            nextSequence++;

            const invoice = await tx.feeInvoice.create({
              data: {
                invoiceNumber,
                learnerId: learner.id,
                feeStructureId: draft.feeStructureId,
                term: normalizedTerm,
                academicYear: normalizedYear,
                dueDate: new Date(dueDate),
                totalAmount: draft.calculation.totalAmount,
                paidAmount: 0,
                balance: draft.calculation.totalAmount,
                transportBilled: draft.calculation.transportAmount,
                transportPaid: 0,
                transportBalance: draft.calculation.transportAmount,
                grossAmount: draft.calculation.grossAmount,
                adjustmentAmount: draft.calculation.adjustmentAmount,
                sponsorAmount: draft.calculation.sponsorAmount,
                sponsorPaidAmount: 0,
                sponsorBalance: draft.calculation.sponsorAmount,
                studentAmount: draft.calculation.studentAmount,
                carryForwardAmount: draft.calculation.carryForwardAmount,
                calculationSnapshot: draft.calculation.calculationSnapshot,
                feeConfigurationId: draft.calculation.feeConfigurationId,
                status: draft.calculation.totalAmount === 0 && draft.calculation.sponsorAmount === 0 ? 'PAID' : 'PENDING',
                issuedBy: userId
              }
            });
            await accountingService.postFeeInvoiceToLedger(invoice, tx);
            invoices.push(invoice);
          }

          return invoices;
        }, {
          maxWait: BULK_INVOICE_TRANSACTION_MAX_WAIT_MS,
          timeout: BULK_INVOICE_TRANSACTION_TIMEOUT_MS,
          isolationLevel: 'Serializable',
        });
        break;
      } catch (error: any) {
        lastError = error;
        if (['P2002', 'P2034'].includes(error?.code) && attempt < INVOICE_NUMBER_RETRY_COUNT) continue;
        throw error;
      }
    }

    if (!results!) throw lastError;

    setImmediate(async () => {
      logger.info(`[BulkCompliance] Starting background tasks for ${results.length} invoices...`);
      for (const inv of results) {
        // Bell and push only: bulk runs must not spend SMS credits by surprise.
        await SchoolNotificationTriggerService.onInvoiceGenerated({
          learnerId: inv.learnerId, invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, totalAmount: Number(inv.totalAmount),
          dueDate: inv.dueDate, term: inv.term, academicYear: String(inv.academicYear), inAppOnly: true,
        });
        try {
          await complianceService.syncInvoiceToETIMS(inv.id);
        } catch (err) {
          logger.error(`[BulkCompliance] Failed for invoice ${inv.invoiceNumber}:`, err);
        }
      }
    });

    res.status(201).json({
      success: true,
      data: results,
      count: results.length,
      message: results.length === 0
        ? 'No new invoices were created because active invoices already exist for the selected period.'
        : normalizedScope === 'WHOLE_SCHOOL'
        ? `Bulk invoices created for ${results.length} learners (whole school scope).`
        : `Bulk invoices created for ${results.length} learners.`
    });
  }

  /**
   * Reset invoices (Super Admin only — scoped to a specific academicYear + term).
   */
  async resetInvoices(req: AuthRequest, res: Response) {
    if (req.user!.role !== 'SUPER_ADMIN') throw new ApiError(403, 'Global reset restricted to SUPER_ADMIN');

    const { academicYear, term, confirmToken } = req.body;
    if (!academicYear || !term) throw new ApiError(400, 'academicYear and term are required');
    if (confirmToken !== 'CONFIRM_RESET') throw new ApiError(400, 'confirmToken must equal "CONFIRM_RESET"');

    const targetInvoices = await prisma.feeInvoice.findMany({
      where: { academicYear: parseInt(academicYear, 10), term },
      select: { id: true }
    });
    const invoiceIds = targetInvoices.map((i: any) => i.id);

    const [paymentsResult, invoicesResult] = await prisma.$transaction([
      prisma.feePayment.deleteMany({ where: { invoiceId: { in: invoiceIds } } }),
      prisma.feeInvoice.deleteMany({ where: { id: { in: invoiceIds } } })
    ]);

    res.json({
      success: true,
      message: `Reset complete for ${academicYear} ${term}. Deleted ${invoicesResult.count} invoices and ${paymentsResult.count} payments.`
    });
  }

  // ─── Reminders ─────────────────────────────────────────────────────────────

  async sendInvoiceReminder(req: AuthRequest, res: Response) {
    const { id } = req.params;
    const { channel } = req.body;

    const invoice = await prisma.feeInvoice.findUnique({ where: { id }, include: { learner: true } });
    if (!invoice) throw new ApiError(404, 'Invoice not found');

    const learner = invoice.learner;
    const contactPhone = learner.primaryContactPhone || learner.guardianPhone;
    if (!contactPhone) throw new ApiError(400, 'Student has no contact phone number');

    const message = `Reminder: Fee Invoice ${invoice.invoiceNumber} for ${learner.firstName} is outstanding. Balance: KES ${Number(invoice.balance).toLocaleString()}. Please clear by the due date.`;
    const results: any = {};

    if (channel === 'SMS' || channel === 'BOTH') {
      try {
        const smsResult = await SmsService.sendSms(contactPhone, message);
        results.sms = smsResult.success ? 'Sent' : `Failed: ${smsResult.error}`;
      } catch (e: any) {
        results.sms = `Error: ${e.message}`;
      }
    }

    if (channel === 'WHATSAPP' || channel === 'BOTH') {
      try {
        const waResult = await whatsappService.sendMessage({ to: contactPhone, message });
        results.whatsapp = waResult.success ? 'Sent' : `Failed: ${waResult.message}${waResult.error ? ` (${waResult.error})` : ''}`;
      } catch (e: any) {
        results.whatsapp = `Error: ${e.message}`;
      }
    }

    const allFailed =
      (channel === 'SMS'      && results.sms?.startsWith('Failed'))    ||
      (channel === 'WHATSAPP' && results.whatsapp?.startsWith('Failed')) ||
      (channel === 'BOTH'     && results.sms?.startsWith('Failed') && results.whatsapp?.startsWith('Failed'));

    if (allFailed) {
      const errorDetail = Object.entries(results)
        .filter(([, v]) => (v as string).startsWith('Failed') || (v as string).startsWith('Error'))
        .map(([k, v]) => `${k.toUpperCase()}: ${v}`)
        .join('; ');
      return res.status(400).json({ success: false, message: `Reminder failed: ${errorDetail}`, data: results });
    }

    void this.tellParent(learner.id, 'Fee Reminder', message);
    res.json({ success: true, data: results });
  }

  async bulkSendReminders(req: AuthRequest, res: Response) {
    const { invoiceIds, channel } = req.body;
    if (!Array.isArray(invoiceIds) || invoiceIds.length === 0) throw new ApiError(400, 'No invoices selected');

    const invoices = await prisma.feeInvoice.findMany({
      where: { id: { in: invoiceIds } },
      include: { learner: true }
    });

    setImmediate(async () => {
      const outcomes: Array<{ invoiceNumber: string; learnerId: string; sms?: string; whatsapp?: string; skipped?: string }> = [];

      for (const invoice of invoices) {
        const learner = invoice.learner;
        void this.tellParent(learner.id, 'Fee Reminder', `Invoice ${invoice.invoiceNumber} has a balance of KES ${Number(invoice.balance).toLocaleString()}.`);
        const contactPhone = learner.primaryContactPhone || learner.guardianPhone;

        if (!contactPhone) {
          outcomes.push({ invoiceNumber: invoice.invoiceNumber, learnerId: learner.id, skipped: 'No contact phone' });
          continue;
        }

        const outcome: typeof outcomes[number] = { invoiceNumber: invoice.invoiceNumber, learnerId: learner.id };
        const message = `Reminder: Fee Invoice ${invoice.invoiceNumber} for ${learner.firstName} is outstanding. Balance: KES ${Number(invoice.balance).toLocaleString()}. Thank you.`;

        if (channel === 'SMS' || channel === 'BOTH') {
          outcome.sms = await SmsService.sendSms(contactPhone, message)
            .then(r => r.success ? 'Sent' : `Failed: ${r.error}`)
            .catch(e => `Error: ${e.message}`);
        }
        if (channel === 'WHATSAPP' || channel === 'BOTH') {
          outcome.whatsapp = await whatsappService.sendMessage({ to: contactPhone, message })
            .then(r => r.success ? 'Sent' : `Failed: ${r.message}`)
            .catch(e => `Error: ${e.message}`);
        }

        outcomes.push(outcome);
        await new Promise(r => setTimeout(r, 500));
      }

      const failed = outcomes.filter(o =>
        (o.sms && !o.sms.startsWith('Sent')) ||
        (o.whatsapp && !o.whatsapp.startsWith('Sent')) ||
        o.skipped
      );
      if (failed.length > 0) {
        logger.warn(`[BulkReminders] ${failed.length}/${outcomes.length} reminders failed or skipped:`, JSON.stringify(failed));
      }
    });

    res.json({ success: true, message: `Reminder process started for ${invoices.length} invoices.` });
  }

  // ─── Export / Email ─────────────────────────────────────────────────────────

  async exportInvoices(req: AuthRequest, res: Response) {
    const { status, term, academicYear, grade, learnerId } = req.query;
    // Same active fee roll as the reports it exports (Fee Reports → Export CSV):
    // archived rows (inactive balances, opening-balance source history) are out.
    const where: any = { archived: false };

    if (status)      where.status = status;
    if (term)        where.term = term;
    if (academicYear) where.academicYear = parseInt(academicYear as string);
    if (learnerId)   where.learnerId = learnerId;
    if (grade)       where.learner = { grade };
    applyInvoiceInstitutionScope(req, where);

    const invoices = await prisma.feeInvoice.findMany({
      where,
      include: {
        learner: { select: { firstName: true, lastName: true, admissionNumber: true, grade: true, stream: true } },
        feeStructure: { select: { name: true } }
      },
      orderBy: { updatedAt: 'desc' }
    });

    const headers = ['Invoice Number','Student Name','Admission No','Grade','Stream','Fee Structure','Total Amount','Paid Amount','Balance','Status','Due Date'];
    const rows = invoices.map((inv: any) =>
      [
        inv.invoiceNumber,
        `${inv.learner?.firstName || ''} ${inv.learner?.lastName || ''}`,
        inv.learner?.admissionNumber || '',
        inv.learner?.grade || 'N/A',
        inv.learner?.stream || 'N/A',
        inv.feeStructure?.name || 'N/A',
        inv.totalAmount,
        inv.paidAmount,
        inv.balance,
        inv.status,
        inv.dueDate ? new Date(inv.dueDate).toISOString().split('T')[0] : ''
      ].map(field => `"${String(field).replace(/"/g, '""')}"`).join(',')
    );

    const csvStr = [headers.join(','), ...rows].join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename=fee_invoices_report.csv');
    res.send(csvStr);
  }

  async emailStatement(req: AuthRequest, res: Response) {
    const { learnerId } = req.params;
    const { pdfBase64 } = req.body;

    if (!pdfBase64) throw new ApiError(400, 'PDF document is required');
    if (!pdfBase64.startsWith('data:application/pdf;base64,')) throw new ApiError(400, 'Invalid file type — only PDF documents are accepted');
    if (pdfBase64.length > 7 * 1024 * 1024) throw new ApiError(413, 'PDF file is too large — maximum size is 5 MB');

    const learner = await prisma.learner.findUnique({ where: { id: learnerId }, include: { parent: true } });
    if (!learner) throw new ApiError(404, 'Learner not found');

    const contactEmail = learner.guardianEmail || learner.parent?.email || (learner as any).email;
    if (!contactEmail) throw new ApiError(400, 'Student has no linked email address');

    const pdfBuffer = Buffer.from(pdfBase64.replace(/^data:application\/pdf;base64,/, ''), 'base64');
    const school = await prisma.school.findFirst({ select: { name: true } });

    await EmailService.sendFeeStatementEmail({
      to: contactEmail,
      schoolName: school?.name || 'School',
      parentName: learner.guardianName || learner.parent?.firstName || 'Parent/Guardian',
      learnerName: `${learner.firstName} ${learner.lastName}`,
      pdfBuffer
    });

    res.json({ success: true, message: 'Statement emailed successfully' });
  }

  async resetAllAccounting(req: AuthRequest, res: Response) {
    const { confirmToken } = req.body;
    if (confirmToken !== 'RESET_TOTAL_ACCOUNTING') {
      throw new ApiError(400, 'Invalid confirmation token for total reset');
    }

    logger.info('[SystemMaintenance] Starting Total Financial Reset...');

    try {
      await prisma.$transaction([
        // 1. Fee Relations
        prisma.feePayment.deleteMany({}),
        prisma.feeWaiver.deleteMany({}),
        prisma.feePledge.deleteMany({}),
        prisma.feeComment.deleteMany({}),
        prisma.feeInvoice.deleteMany({}),

        // 2. Ledger
        prisma.journalItem.deleteMany({}),
        prisma.journalEntry.deleteMany({}),

        // 3. Peripheral Financials
        prisma.expense.deleteMany({}),
        prisma.payrollRecord.deleteMany({}),
        prisma.bankStatementLine.deleteMany({}),
        prisma.bankStatement.deleteMany({})
      ]);

      logger.info('[SystemMaintenance] Total Reset Success.');
      res.json({ success: true, message: 'All financial data has been reset to zero successfully.' });
    } catch (error: any) {
      logger.error('[SystemMaintenance] Total Reset Failed:', error);
      throw new ApiError(500, `Reset failed: ${error.message}`);
    }
  }
}

export const feeController = new FeeController();
