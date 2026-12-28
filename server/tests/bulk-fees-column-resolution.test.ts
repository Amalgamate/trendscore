/// <reference types="jest" />

/**
 * Regression test for the "Nothing was imported — 0 failed, 0 skipped" bug.
 *
 * A Fee Balances sheet (Adm No. + Balance) was posted to /bulk/fees/upload-payments.
 * The handler did exact `row['Adm No']` / `row['Amount']` lookups, so:
 *   - the trailing-dot header "Adm No." never matched "Adm No";
 *   - there was no Amount column at all;
 *   - the pre-filter dropped all 110 rows and the summary reported 0/0/0.
 *
 * These tests pin the two fixes:
 *   1. resolveColumn is lenient (case / punctuation / substring tolerant);
 *   2. the payments column candidates detect the real-world header spellings.
 */

jest.mock('../src/services/accounting.service', () => ({
  accountingService: {
    ensureDefaultAccountingSetup: jest.fn(async () => undefined),
    postFeePaymentToLedger: jest.fn(async () => undefined),
  },
}));
jest.mock('../src/services/overpayment-credit.service', () => ({
  overpaymentCreditService: { detectAndPostOverpayment: jest.fn(async () => undefined) },
}));
jest.mock('../src/services/admissionNumber.service', () => ({
  buildLearnerMapFromAdmNos: jest.fn(async () => new Map()),
  resolveAdmissionNumber: jest.fn(async () => null),
}));
jest.mock('../src/config/database', () => ({ __esModule: true, default: {} }));

import { resolveColumn, normalizeHeaderKey } from '../src/routes/bulk/fees.bulk';

const ADM = ['Adm No', 'Admission Number', 'Admission No', 'Adm', 'AdmNo'];
const AMOUNT = ['Amount', 'Paid', 'Payment Amount', 'Amount Paid', 'Amount (KES)'];
const BALANCE = ['Balance', 'Balances', 'Outstanding', 'Bal', 'Arrears'];

describe('payments importer — lenient column resolution', () => {
  it('normalises header keys (trim, lowercase, collapse spaces)', () => {
    expect(normalizeHeaderKey('  Adm   No.  ')).toBe('adm no.');
    expect(normalizeHeaderKey('AMOUNT (KES)')).toBe('amount (kes)');
  });

  it('resolves "Adm No." (trailing dot) — the exact header that broke the import', () => {
    const row = { 'Adm No.': '1176', Balance: '5400' };
    expect(resolveColumn(row, ADM).value).toBe('1176');
    expect(resolveColumn(row, ADM).key).toBe('Adm No.');
  });

  it('resolves "AMOUNT (KES)" to the amount column', () => {
    const row = { 'Adm No.': '1176', 'AMOUNT (KES)': '5,400' };
    expect(resolveColumn(row, AMOUNT).value).toBe('5,400');
  });

  it('returns null when the column is genuinely absent', () => {
    const balancesSheet = { 'Adm No.': '1176', Balance: '5400' };
    expect(resolveColumn(balancesSheet, AMOUNT).key).toBeNull();
    // ...while the balance column is still found on the same row
    expect(resolveColumn(balancesSheet, BALANCE).key).toBe('Balance');
  });

  it('does not mistake Balance for Amount', () => {
    const balancesSheet = { 'Adm No.': '1176', Balance: '5400' };
    expect(resolveColumn(balancesSheet, AMOUNT).value).toBeNull();
  });

  it('prefers an exact match over a substring match', () => {
    const row = { 'Amount Paid': '100', Amount: '250' };
    expect(resolveColumn(row, AMOUNT).value).toBe('250');
  });
});
