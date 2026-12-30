import prisma from '../config/database';

/**
 * Generates a unique, human-readable admission number.
 *
 * Admission numbers are plain numeric (sequence only) — no alpha prefix and
 * no year. The school's settings decide the width, starting number and
 * reset rule; any legacy {YEAR}/{BRANCH} pattern is ignored so the stored
 * number always stays numeric-only.
 */
export async function generateAdmissionNumber(
  branchCode: string = 'MC',
  academicYear: number = new Date().getFullYear()
): Promise<string> {
  try {
    const admissionNumber = await prisma.$transaction(async (tx) => {
      const settings = await getAdmissionSettings(tx);
      if (settings.mode === 'MANUAL') {
        throw new Error('Admission numbering is set to MANUAL. Provide admission number explicitly.');
      }
      return await findNextAvailableAdmissionNumber(tx, settings, {
        branchCode,
        academicYear,
        persistSequence: true
      });
    });

    return admissionNumber;
  } catch (error) {
    console.error('✗ Error generating admission number:', error);
    throw error;
  }
}

/**
 * Issues the next available admission number starting at (or after) a
 * specific value, bypassing the AUTO/MANUAL numbering-mode toggle — used
 * when an admin explicitly requests a starting point for a bulk import
 * batch (e.g. "start this batch at 1500").
 *
 * Persists the running sequence counter exactly like generateAdmissionNumber,
 * so subsequent rows in the same batch (and any later AUTO-generated number,
 * whether from another import or the single-add form) continue on from
 * wherever this call leaves off rather than colliding with it.
 */
export async function generateAdmissionNumberFrom(
  startValue: number,
  branchCode: string = 'MC',
  academicYear: number = new Date().getFullYear()
): Promise<string> {
  return prisma.$transaction(async (tx) => {
    const settings = await getAdmissionSettings(tx);
    return findNextAvailableAdmissionNumber(tx, settings, {
      branchCode,
      academicYear,
      persistSequence: true,
      minValue: Math.max(1, Math.floor(startValue))
    });
  });
}

export async function getCurrentSequenceValue(academicYear: number): Promise<number | null> {
  const settings = await getAdmissionSettings(prisma);
  const sequenceYear = settings.resetRule === 'YEARLY' ? academicYear : 0;
  const sequence = await prisma.admissionSequence.findUnique({ where: { academicYear: sequenceYear } });
  return sequence ? sequence.currentValue : null;
}

export async function getNextAdmissionNumberPreview(
  branchCode: string = 'MC',
  academicYear: number = new Date().getFullYear()
): Promise<string | null> {
  const settings = await getAdmissionSettings(prisma);
  return await findNextAvailableAdmissionNumber(prisma, settings, {
    branchCode,
    academicYear,
    persistSequence: false
  });
}

export async function resetSequence(academicYear: number, newValue: number = 0): Promise<void> {
  const settings = await getAdmissionSettings(prisma);
  const sequenceYear = settings.resetRule === 'YEARLY' ? academicYear : 0;
  await prisma.admissionSequence.upsert({
    where: { academicYear: sequenceYear },
    update: { currentValue: newValue },
    create: { academicYear: sequenceYear, currentValue: newValue }
  });
}

export function extractSequenceNumber(
  admissionNumber: string,
  formatType: string = 'NUMERIC',
  separator: string = '-'
): number | null {
  // Current format: plain digits only.
  if (/^\d+$/.test(String(admissionNumber || '').trim())) {
    return parseInt(String(admissionNumber).trim(), 10);
  }

  const escapedSeparator = separator === '.' ? '\\.' : separator;
  let pattern: RegExp;

  switch (formatType) {
    case 'NUMERIC':
      return null;
    case 'NO_BRANCH':
      pattern = new RegExp(`^ADM${escapedSeparator}\\d{4}${escapedSeparator}(\\d{3})$`);
      break;
    case 'BRANCH_PREFIX_START':
      pattern = new RegExp(`^[A-Z0-9]+${escapedSeparator}ADM${escapedSeparator}\\d{4}${escapedSeparator}(\\d{3})$`);
      break;
    case 'BRANCH_PREFIX_MIDDLE':
      pattern = new RegExp(`^ADM${escapedSeparator}[A-Z0-9]+${escapedSeparator}\\d{4}${escapedSeparator}(\\d{3})$`);
      break;
    case 'BRANCH_PREFIX_END':
      pattern = new RegExp(`^ADM${escapedSeparator}\\d{4}${escapedSeparator}(\\d{3})${escapedSeparator}[A-Z0-9]+$`);
      break;
    default:
      return null;
  }

  const match = admissionNumber.match(pattern);
  return match ? parseInt(match[1], 10) : null;
}

type AdmissionSettings = {
  mode: 'AUTO' | 'MANUAL';
  pattern: string;
  width: number;
  startNumber: number;
  resetRule: 'NEVER' | 'YEARLY';
};

async function getAdmissionSettings(db: any): Promise<AdmissionSettings> {
  const school = await db.school.findFirst({
    where: { archived: false },
    orderBy: [{ active: 'desc' }, { updatedAt: 'desc' }, { createdAt: 'desc' }],
    select: {
      admissionNumberMode: true,
      admissionPattern: true,
      admissionSequenceWidth: true,
      admissionStartNumber: true,
      admissionResetRule: true
    }
  });

  return {
    mode: school?.admissionNumberMode || 'AUTO',
    pattern: school?.admissionPattern || '{SEQ}',
    width: Math.max(1, Number(school?.admissionSequenceWidth || 4)),
    startNumber: Math.max(1, Number(school?.admissionStartNumber || 1000)),
    resetRule: school?.admissionResetRule || 'NEVER'
  };
}

function formatAdmissionNumber(
  settings: AdmissionSettings,
  value: number,
  _academicYear: number,
  _branchCode: string
): string {
  // Always the plain sequence — no alpha prefix, no year.
  const seq = String(value).padStart(settings.width, '0');
  return seq;
}

async function highestIssuedSequence(db: any): Promise<number> {
  const learners = await db.learner.findMany({ select: { admissionNumber: true } });
  return learners.reduce((highest: number, learner: { admissionNumber: string }) => {
    const value = String(learner.admissionNumber || '').trim();
    if (/^\d{1,9}$/.test(value)) return Math.max(highest, Number(value));
    // Legacy forms: "ADM-2026-1005", "MC-ADM-2026-1005", "ADM-2026-1005-MC"
    const match = value.match(/(?:^|[-/.])(\d{1,9})$/);
    return match ? Math.max(highest, Number(match[1])) : highest;
  }, 0);
}

async function findNextAvailableAdmissionNumber(
  db: any,
  settings: AdmissionSettings,
  options: { branchCode: string; academicYear: number; persistSequence: boolean; minValue?: number }
): Promise<string> {
  const sequenceYear = settings.resetRule === 'YEARLY' ? options.academicYear : 0;
  const sequence = await db.admissionSequence.upsert({
    where: { academicYear: sequenceYear },
    create: { academicYear: sequenceYear, currentValue: 0 },
    update: {}
  });

  let nextValue = sequence.currentValue > 0 ? sequence.currentValue + 1 : settings.startNumber;
  // Numbers are plain numeric now: on a fresh counter, carry on after the
  // highest number already issued (including legacy "ADM-2026-1005" style
  // ones) so a new "1005" can never collide with an existing learner.
  if (sequence.currentValue === 0) {
    nextValue = Math.max(nextValue, (await highestIssuedSequence(db)) + 1);
  }
  // A caller-supplied floor (e.g. "start this import batch at 1500") always wins,
  // but never lets the sequence go backwards once it has moved past that point —
  // so passing the same minValue on every row of a batch is safe and idempotent.
  if (options.minValue && options.minValue > nextValue) {
    nextValue = options.minValue;
  }

  while (true) {
    const candidate = formatAdmissionNumber(settings, nextValue, options.academicYear, options.branchCode);
    const exists = await db.learner.findUnique({ where: { admissionNumber: candidate } });
    if (!exists) {
      if (options.persistSequence) {
        await db.admissionSequence.update({
          where: { id: sequence.id },
          data: { currentValue: nextValue }
        });
      }
      return candidate;
    }
    nextValue += 1;
  }
}

/**
 * stripAdmissionPrefix
 * --------------------
 * Normalises an admission number to its plain numeric form — the alpha
 * prefix and the year are dropped. "ADM-2026-1100" → "1100",
 * "MC-ADM-2026-0969" → "0969", "1100" → "1100".
 *
 * Returns the original value unchanged when it holds no trailing digits.
 */
export function stripAdmissionPrefix(admissionNumber: string): string {
  const raw = String(admissionNumber || '').trim();
  if (!raw) return raw;
  if (/^\d+$/.test(raw)) return raw;
  const match = raw.match(/(\d+)$/);
  return match ? match[1] : raw;
}

/**
 * resolveAdmissionNumber
 * ----------------------
 * Resolves any admission number format variation to a canonical DB record.
 *
 * Handles the two populations that co-exist:
 *  - Plain numeric:           "1100", "0969"      (current format)
 *  - Legacy prefixed:         "ADM-2026-1100", "ADM-2026-0969"
 *
 * Strategy (in order):
 *  1. Exact match on the raw value (fastest, covers 99% of cases)
 *  2. If the raw value is purely numeric, try the legacy ADM-{YEAR}-{padded}
 *     expansions for the current year and the 2 preceding years
 *  3. If the raw value has a prefix, extract the trailing digits and try the
 *     plain numeric form and the same year expansions
 *  4. endsWith fallback for any other prefix pattern
 *
 * Returns the matched Learner row, or null if no match.
 */
export async function resolveAdmissionNumber(
  admNo: string,
  db: any = prisma
): Promise<{ id: string; admissionNumber: string; firstName: string; lastName: string; grade: string } | null> {
  const raw = String(admNo || '').trim();
  if (!raw) return null;

  const select = { id: true, admissionNumber: true, firstName: true, lastName: true, grade: true };

  // 1. Exact match
  const exact = await db.learner.findUnique({ where: { admissionNumber: raw }, select });
  if (exact) return exact;

  // Extract numeric part — works for both "1100" and "ADM-2026-1100"
  const numericSuffix = raw.replace(/^.*?(\d+)$/, '$1');
  if (!numericSuffix || numericSuffix === raw && !/^\d+$/.test(raw)) return null;

  const padded = numericSuffix.padStart(4, '0');
  const currentYear = new Date().getFullYear();

  // 2. Plain numeric form first — "ADM-2026-1100" input finds a "1100" row.
  const plain = await db.learner.findMany({
    where: { admissionNumber: { in: Array.from(new Set([numericSuffix, padded])) } },
    select,
    take: 1
  });
  if (plain.length > 0) return plain[0];

  // 3. Legacy ADM-{YEAR}-{padded} expansions
  const candidates = [currentYear, currentYear - 1, currentYear - 2]
    .map(y => `ADM-${y}-${padded}`);

  const hits = await db.learner.findMany({
    where: { admissionNumber: { in: candidates } },
    select,
    take: 1
  });
  if (hits.length > 0) return hits[0];

  // 4. endsWith fallback for any other prefix pattern
  const suffix = await db.learner.findMany({
    where: { admissionNumber: { endsWith: `-${padded}` } },
    select,
    take: 1
  });
  if (suffix.length > 0) return suffix[0];

  return null;
}

/**
 * Convenience wrapper: given a list of raw admission numbers from an import file,
 * returns a Map<rawAdmNo → Learner> resolving all format variants in one pass.
 *
 * Uses bulk DB queries to avoid N+1.
 */
export async function buildLearnerMapFromAdmNos(
  rawAdmNos: string[],
  db: any = prisma
): Promise<Map<string, { id: string; admissionNumber: string; grade: string; firstName: string; lastName: string }>> {
  const unique = Array.from(new Set(rawAdmNos.map(a => String(a || '').trim()).filter(Boolean)));
  if (!unique.length) return new Map();

  const currentYear = new Date().getFullYear();
  const years = [currentYear, currentYear - 1, currentYear - 2];

  // Build the full candidate set:
  // For each raw value, add: exact, plain numeric (unpadded + padded),
  // legacy ADM-YYYY-NNNN (for 3 years).
  const exactCandidates = new Set<string>(unique);
  const numericMap = new Map<string, string>(); // padded → raw (for reverse lookup)

  for (const raw of unique) {
    const numPart = raw.replace(/^.*?(\d+)$/, '$1');
    if (!numPart) continue;
    const padded = numPart.padStart(4, '0');
    exactCandidates.add(numPart);
    exactCandidates.add(padded);
    for (const y of years) {
      const candidate = `ADM-${y}-${padded}`;
      exactCandidates.add(candidate);
      numericMap.set(candidate, raw);
    }
    // also map the plain padded form back to raw
    numericMap.set(padded, raw);
    numericMap.set(numPart, raw);
  }

  // Single bulk fetch
  const hits = await db.learner.findMany({
    where: { admissionNumber: { in: Array.from(exactCandidates) } },
    select: { id: true, admissionNumber: true, grade: true, firstName: true, lastName: true }
  });

  // Build reverse index: admissionNumber → learner
  const byAdmNo = new Map<string, any>(hits.map((l: any) => [l.admissionNumber, l]));

  // Map each raw input → learner
  const result = new Map<string, any>();
  for (const raw of unique) {
    if (byAdmNo.has(raw)) {
      result.set(raw, byAdmNo.get(raw));
      continue;
    }
    const numPart = raw.replace(/^.*?(\d+)$/, '$1');
    const padded = numPart.padStart(4, '0');

    // Plain numeric form — "ADM-2026-1100" input finds a "1100" row.
    if (byAdmNo.has(numPart)) {
      result.set(raw, byAdmNo.get(numPart));
      continue;
    }
    if (byAdmNo.has(padded)) {
      result.set(raw, byAdmNo.get(padded));
      continue;
    }

    // Try year expansions
    let found = false;
    for (const y of years) {
      const candidate = `ADM-${y}-${padded}`;
      if (byAdmNo.has(candidate)) {
        result.set(raw, byAdmNo.get(candidate));
        found = true;
        break;
      }
    }
    if (!found) {
      // endsWith fallback — individual query only for unresolved
      const suffix = await db.learner.findMany({
        where: { admissionNumber: { endsWith: `-${padded}` } },
        select: { id: true, admissionNumber: true, grade: true, firstName: true, lastName: true },
        take: 1
      });
      if (suffix.length > 0) result.set(raw, suffix[0]);
    }
  }
  return result;
}
