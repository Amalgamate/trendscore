/**
 * Admission numbers are numeric only: the generator must never emit the
 * legacy "ADM-{YEAR}-{SEQ}" form, and existing prefixed numbers must still
 * resolve for imports.
 */
const mockTx: any = {};

jest.mock('../config/database', () => {
  const client: any = {
    $transaction: jest.fn((arg: any) => (typeof arg === 'function' ? arg(mockTx) : arg)),
    school: { findFirst: jest.fn() },
    learner: { findMany: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn() },
    admissionSequence: { upsert: jest.fn(), update: jest.fn(), findUnique: jest.fn() },
  };
  client.__esModule = true;
  client.default = client;
  return client;
});

import prisma from '../config/database';
import {
  stripAdmissionPrefix,
  getNextAdmissionNumberPreview,
  resolveAdmissionNumber,
} from '../services/admissionNumber.service';

const p = prisma as any;

function mockSettings(overrides: Record<string, any> = {}) {
  p.school.findFirst.mockResolvedValue({
    admissionNumberMode: 'AUTO',
    admissionPattern: 'ADM-{YEAR}-{SEQ}',
    admissionSequenceWidth: 4,
    admissionStartNumber: 1000,
    admissionResetRule: 'NEVER',
    ...overrides,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(mockTx, {
    school: { findFirst: p.school.findFirst },
    learner: { findMany: p.learner.findMany, findUnique: p.learner.findUnique },
    admissionSequence: { upsert: p.admissionSequence.upsert, update: p.admissionSequence.update },
  });
});

describe('stripAdmissionPrefix', () => {
  it('drops the alpha prefix and the year', () => {
    expect(stripAdmissionPrefix('ADM-2026-1036')).toBe('1036');
    expect(stripAdmissionPrefix('ADM-2026-0969')).toBe('0969');
    expect(stripAdmissionPrefix('MC-ADM-2026-1100')).toBe('1100');
  });

  it('leaves a plain numeric value untouched', () => {
    expect(stripAdmissionPrefix('1100')).toBe('1100');
    expect(stripAdmissionPrefix(' 0969 ')).toBe('0969');
  });

  it('leaves a value with no digits alone', () => {
    expect(stripAdmissionPrefix('kicd-verify')).toBe('kicd-verify');
  });
});

describe('next admission number preview', () => {
  it('is plain numeric even when the school still has a legacy pattern', async () => {
    mockSettings();
    p.admissionSequence.upsert.mockResolvedValue({ id: 's1', currentValue: 1035 });
    p.learner.findUnique.mockResolvedValue(null);

    const preview = await getNextAdmissionNumberPreview('ADM', 2026);

    expect(preview).toBe('1036');
    expect(preview).toMatch(/^\d+$/);
  });

  it('pads to the configured sequence width', async () => {
    mockSettings({ admissionSequenceWidth: 5 });
    p.admissionSequence.upsert.mockResolvedValue({ id: 's1', currentValue: 1035 });
    p.learner.findUnique.mockResolvedValue(null);

    expect(await getNextAdmissionNumberPreview('ADM', 2026)).toBe('01036');
  });

  it('continues after the highest number already issued (incl. legacy rows)', async () => {
    mockSettings();
    p.admissionSequence.upsert.mockResolvedValue({ id: 's1', currentValue: 0 });
    p.learner.findMany.mockResolvedValue([
      { admissionNumber: 'ADM-2026-1036' },
      { admissionNumber: '1020' },
    ]);
    p.learner.findUnique.mockResolvedValue(null);

    expect(await getNextAdmissionNumberPreview('ADM', 2026)).toBe('1037');
  });
});

describe('resolveAdmissionNumber', () => {
  const row = { id: 'l1', admissionNumber: '1100', firstName: 'A', lastName: 'B', grade: 'G5' };

  it('resolves a plain numeric row from a legacy prefixed input', async () => {
    p.learner.findUnique.mockResolvedValue(null);          // exact miss
    p.learner.findMany.mockResolvedValueOnce([row]);       // plain numeric hit

    const hit = await resolveAdmissionNumber('ADM-2026-1100');
    expect(hit).toEqual(row);
  });

  it('resolves a legacy prefixed row from a plain numeric input', async () => {
    p.learner.findUnique.mockResolvedValue(null);
    p.learner.findMany
      .mockResolvedValueOnce([]) // plain numeric miss
      .mockResolvedValueOnce([{ ...row, admissionNumber: 'ADM-2026-1100' }]); // year expansion hit

    const hit = await resolveAdmissionNumber('1100');
    expect(hit?.admissionNumber).toBe('ADM-2026-1100');
  });

  it('returns null for a value that cannot match', async () => {
    p.learner.findUnique.mockResolvedValue(null);
    p.learner.findMany.mockResolvedValue([]);
    expect(await resolveAdmissionNumber('not-a-number')).toBeNull();
  });
});
