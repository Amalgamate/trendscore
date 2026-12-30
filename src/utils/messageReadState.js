export const isUnreadReceipt = receipt => Boolean(receipt && !receipt.archivedAt && !receipt.readAt && receipt.status !== 'READ');
