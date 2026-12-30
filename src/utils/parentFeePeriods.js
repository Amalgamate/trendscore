export const invoicePeriod = invoice => [invoice.academicYear, invoice.term].filter(Boolean).join(' · ');
export const invoicesForPeriod = (invoices, period) => period === 'all' ? invoices : invoices.filter(invoice => invoicePeriod(invoice) === period);
