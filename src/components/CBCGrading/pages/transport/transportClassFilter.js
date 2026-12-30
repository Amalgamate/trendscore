/**
 * Class filtering for the Transport Fee Manager roster.
 *
 * A "class" is a learner's grade, plus the stream when the school splits a
 * grade into streams. The key keeps the raw enum (GRADE_1, or GRADE_1::A) so
 * matching is exact; the label is the human form ("Grade 1", "Grade 1 A").
 */

export const classKeyOf = (item) => {
  const grade = String(item?.learner?.grade || '').trim();
  const stream = String(item?.learner?.stream || '').trim();
  if (!grade) return '';
  return stream ? `${grade}::${stream}` : grade;
};

export const classLabelOf = (key) => {
  const [grade, stream] = String(key || '').split('::');
  // Enum values are uppercase (GRADE_1) — show them as "Grade 1" for people.
  const g = grade
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase());
  return stream ? `${g} ${stream}` : g;
};

/**
 * Count the roster by class, preserving only classes that actually appear.
 * Rows without a grade are skipped (they cannot be filtered by class).
 * Returned sorted naturally by key so Grade 2 precedes Grade 10.
 */
export const buildClassOptions = (rows = []) => {
  const counts = new Map();
  for (const item of rows) {
    const key = classKeyOf(item);
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
    .map(([key, count]) => ({ key, label: classLabelOf(key), count }));
};

/** Filter rows to one class key; 'all' (or anything falsy) returns everything. */
export const filterByClass = (rows = [], classKey = 'all') => {
  if (!classKey || classKey === 'all') return rows;
  return rows.filter((item) => classKeyOf(item) === classKey);
};
