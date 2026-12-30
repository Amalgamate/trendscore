/**
 * Recency ordering — "newest / most recently edited first".
 *
 * Product rule (applies to every record list in the system):
 *   - A record that was just created sits at the top of its list.
 *   - A record that was just edited (a payment recorded against an invoice,
 *     a learner's profile saved, a staff record changed) jumps to the top.
 *   - Therefore lists sort by `updatedAt desc`, not `createdAt desc`.
 *
 * `updatedAt` is a Prisma `@updatedAt` column on the models that carry it, so
 * every write — including the ones that only bump a counter (e.g. a payment
 * incrementing `paidAmount`) — moves the row to the top automatically.
 *
 * For records that have no `updatedAt` (pure append-only logs, join rows,
 * chat messages) use the model's own activity timestamp instead, e.g.
 * `newestFirst('paymentDate')`.
 *
 * Ordering that is *not* a record list must NOT use this helper:
 *   - lookup / option lists sorted by name or code (grades, streams, roles)
 *   - positional / structural order (sortOrder, weekNumber, day, period)
 *   - workflow queues that are deliberately oldest-first (FIFO retry workers,
 *     overdue sweeps, approval queues)
 */

export type SortDirection = 'asc' | 'desc';

/**
 * `{ updatedAt: 'desc' }` — the standard "most recently touched first" order.
 * Use for every record list backed by a model with an `updatedAt` column.
 */
export const newestFirst = (field = 'updatedAt'): Record<string, SortDirection> => ({
  [field]: 'desc',
});

/**
 * Newest first with a stable, human-friendly tie-breaker.
 *
 * Two rows written in the same millisecond (bulk imports, seeded data) would
 * otherwise come back in arbitrary order. Falls back to the given columns in
 * ascending order, which keeps lists deterministic.
 *
 * @example
 *   orderBy: newestFirstWithTiebreak(['lastName', 'firstName'])
 *   // → [{ updatedAt: 'desc' }, { lastName: 'asc' }, { firstName: 'asc' }]
 */
export const newestFirstWithTiebreak = (
  tiebreak: string[] = [],
  field = 'updatedAt',
): Record<string, SortDirection>[] => [
  { [field]: 'desc' },
  ...tiebreak.map((column) => ({ [column]: 'asc' as SortDirection })),
];
