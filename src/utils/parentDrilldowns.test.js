import { describe, expect, it } from 'vitest';
import { isUnreadReceipt } from './messageReadState';
import { invoicePeriod, invoicesForPeriod } from './parentFeePeriods';

describe('parent drilldowns', () => {
  it('excludes read and archived receipts from unread counts', () => {
    expect(isUnreadReceipt({ status: 'SENT' })).toBe(true);
    expect(isUnreadReceipt({ status: 'READ' })).toBe(false);
    expect(isUnreadReceipt({ readAt: '2026-01-01' })).toBe(false);
    expect(isUnreadReceipt({ archivedAt: '2026-01-01' })).toBe(false);
  });
  it('keeps invoice periods separate across years', () => {
    const invoices = [{ academicYear: 2025, term: 'TERM_1' }, { academicYear: 2026, term: 'TERM_1' }];
    expect(invoicesForPeriod(invoices, invoicePeriod(invoices[1]))).toEqual([invoices[1]]);
    expect(invoicesForPeriod(invoices, 'all')).toEqual(invoices);
  });
});
