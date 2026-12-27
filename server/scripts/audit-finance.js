/* TrendSCORE finance audit. Reads the database (read-only transaction) and
 * updates the C1-C7 boxes in ../../FINANCE_CHECKLIST.md.
 * Run from server/:  npm run audit:finance */
const fs = require('fs');
const path = require('path');

const LIVE = `archived = false AND status::text <> 'CANCELLED'`;
const posted = (ref) => `EXISTS (SELECT 1 FROM journal_entries e WHERE e.status = 'POSTED' AND e.reference = ${ref})`;
const ledger = (code) => `(SELECT COALESCE(SUM(i.debit - i.credit), 0) FROM journal_items i
  JOIN journal_entries e ON e.id = i."entryId" JOIN accounts a ON a.id = i."accountId"
  WHERE e.status = 'POSTED' AND a.code = '${code}')`;
const WAIVED = `COALESCE((SELECT SUM(w."amountWaived") FROM fee_waivers w
  WHERE w."invoiceId" = f.id AND w.status::text = 'APPROVED' AND w.archived = false), 0)`;
const EARLIER = `EXISTS (SELECT 1 FROM fee_invoices p WHERE p."learnerId" = f."learnerId"
  AND p.archived = false AND p.status::text <> 'CANCELLED'
  AND (p."academicYear", p.term) < (f."academicYear", f.term))`;

// Each query returns the offending rows as (ref, amount). No rows = pass.
const CHECKS = {
  C1: [`SELECT COALESCE(e.reference, e.id) ref, SUM(i.debit - i.credit) amount FROM journal_entries e
        JOIN journal_items i ON i."entryId" = e.id WHERE e.status = 'POSTED'
        GROUP BY e.id, e.reference HAVING ABS(SUM(i.debit - i.credit)) > 0.01`],
  C2: [`SELECT 'books minus invoices' ref, d amount FROM (SELECT ${ledger('1100')} -
        (SELECT COALESCE(SUM(GREATEST(balance,0) + GREATEST("sponsorBalance",0)), 0) FROM fee_invoices WHERE ${LIVE}) d) x
        WHERE ABS(d) > 0.01`],
  C3: [`SELECT 'books minus credit held' ref, d amount FROM (SELECT -1 * ${ledger('2100')} -
        (SELECT COALESCE(SUM(GREATEST("paidAmount" - "totalAmount",0)), 0) FROM fee_invoices WHERE ${LIVE}) d) x
        WHERE ABS(d) > 0.01`],
  C4: [
    `SELECT 'invoice ' || "invoiceNumber" ref, "totalAmount" amount FROM fee_invoices f WHERE ${LIVE}
       AND "totalAmount" + COALESCE("sponsorAmount",0) > 0 AND NOT ${posted('f."invoiceNumber"')}`,
    `SELECT 'payment ' || "receiptNumber" ref, amount FROM fee_payments p WHERE archived = false
       AND "receiptNumber" NOT LIKE 'CREDIT-%' AND NOT ${posted('p."receiptNumber"')}`,
    `SELECT 'credit transfer ' || "receiptNumber" ref, amount FROM fee_payments p WHERE archived = false
       AND "receiptNumber" LIKE 'CREDIT-%' AND NOT EXISTS (SELECT 1 FROM journal_entries e
       WHERE e.status = 'POSTED' AND e.reference LIKE 'ALLOC/%/' || p.id)`,
    `SELECT 'waiver ' || LEFT(id, 8) ref, "amountWaived" amount FROM fee_waivers w WHERE archived = false
       AND status::text = 'APPROVED' AND NOT ${posted(`'WAV/' || LEFT(w.id, 8)`)}`,
    `SELECT 'reversed payment ' || "receiptNumber" ref, amount FROM fee_payments p WHERE archived = true
       AND ${posted('p."receiptNumber"')} AND NOT EXISTS (SELECT 1 FROM journal_entries e WHERE e.status = 'POSTED'
       AND (e.reference LIKE 'REVERSAL/' || p."receiptNumber" || '/%' OR e.reference LIKE 'REFUND/' || p."receiptNumber" || '/%'))`,
  ],
  C5: [`SELECT "invoiceNumber" ref, balance - ("totalAmount" - "paidAmount" - ${WAIVED}) amount FROM fee_invoices f
        WHERE ${LIVE} AND (balance < -0.01 OR ABS(balance - ("totalAmount" - "paidAmount" - ${WAIVED})) > 0.01)`],
  C6: [`SELECT UPPER(TRIM("referenceNumber")) ref, SUM(amount) amount FROM fee_payments
        WHERE archived = false AND "paymentMethod"::text = 'MPESA' AND TRIM(COALESCE("referenceNumber",'')) <> ''
        GROUP BY 1 HAVING COUNT(*) > 1`],
  C7: [`SELECT "invoiceNumber" ref, "carryForwardAmount" amount FROM fee_invoices f
        WHERE ${LIVE} AND COALESCE("carryForwardAmount",0) <> 0 AND ${EARLIER}`],
};

const NOTES = {
  'Brought-forward amounts with NO earlier invoice (the only record of that debt: do not remove)':
    `SELECT COUNT(*) n, COALESCE(SUM("carryForwardAmount"),0) total FROM fee_invoices f
     WHERE ${LIVE} AND COALESCE("carryForwardAmount",0) <> 0 AND NOT ${EARLIER}`,
  'Successful M-Pesa collections with no fee payment':
    `SELECT COUNT(*) n, COALESCE(SUM(amount),0) total FROM "MpesaTransaction" m WHERE type::text = 'COLLECTION'
     AND status::text = 'SUCCESS' AND "invoiceId" IS NOT NULL AND NOT EXISTS
     (SELECT 1 FROM fee_payments p WHERE p."referenceNumber" = m."transactionId")`,
  'Unmatched M-Pesa money waiting':
    `SELECT COUNT(*) n, COALESCE(SUM(amount),0) total FROM unmatched_payments WHERE status::text = 'PENDING'`,
  'Baseline: live invoices / total billed': `SELECT COUNT(*) n, COALESCE(SUM("totalAmount"),0) total FROM fee_invoices WHERE ${LIVE}`,
  'Baseline: live invoices / total balance': `SELECT COUNT(*) n, COALESCE(SUM(balance),0) total FROM fee_invoices WHERE ${LIVE}`,
  'Baseline: active payments / total received': `SELECT COUNT(*) n, COALESCE(SUM(amount),0) total FROM fee_payments WHERE archived = false`,
};

async function runChecks(query) {
  const results = {};
  for (const [id, sqls] of Object.entries(CHECKS)) {
    const rows = [];
    for (const sql of sqls) rows.push(...await query(sql));
    results[id] = rows;
  }
  const notes = [];
  for (const [label, sql] of Object.entries(NOTES)) {
    const [r] = await query(sql);
    notes.push({ label, n: Number(r.n), total: Number(r.total) });
  }
  const hasData = notes.some((x) => x.label.startsWith('Baseline') && x.n > 0);
  return { results, notes, hasData };
}

// One result block per database; a box is ticked only if every recorded database passes.
function updateChecklist(markdown, db, { results, notes, hasData }, when) {
  const marks = Object.entries(results).map(([id, rows]) => `${id}=${hasData && !rows.length ? 'pass' : 'fail'}`);
  const lines = Object.entries(results).map(([id, rows]) => {
    if (!hasData) return `- ${id}: not tested (no fee data)`;
    if (!rows.length) return `- ${id}: pass`;
    const sample = rows.slice(0, 5).map((r) => `${r.ref} (${Number(r.amount).toFixed(2)})`).join(', ');
    return `- ${id}: FAIL, ${rows.length} item(s), e.g. ${sample}`;
  });
  const block = [`<!-- db:${db} ${marks.join(' ')} -->`, `### ${db}, ${when}`, ...lines,
    ...notes.map((x) => `- ${x.label}: ${x.n} / KES ${x.total.toFixed(2)}`), `<!-- end:${db} -->`].join('\n');
  const start = markdown.indexOf(`<!-- db:${db} `);
  const endTag = `<!-- end:${db} -->`;
  let out = start >= 0
    ? markdown.slice(0, start) + block + markdown.slice(markdown.indexOf(endTag) + endTag.length)
    : `${markdown.trimEnd()}\n\n${block}\n`;
  const recorded = [...out.matchAll(/<!-- db:\S+ (.*?) -->/g)].map((m) => m[1]);
  for (const id of Object.keys(results)) {
    const ok = recorded.every((r) => r.includes(`${id}=pass`));
    out = out.replace(new RegExp(`^- \\[[ x]\\] ${id} `, 'm'), `- [${ok ? 'x' : ' '}] ${id} `);
  }
  return out;
}

async function main() {
  require('dotenv').config();
  const { PrismaClient } = require('@prisma/client');
  const prisma = new PrismaClient();
  const url = new URL(process.env.DATABASE_URL);
  const db = `${url.hostname}/${url.pathname.slice(1)}`;
  try {
    const report = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return runChecks((sql) => tx.$queryRawUnsafe(sql));
    }, { isolationLevel: 'RepeatableRead', timeout: 300000, maxWait: 10000 });
    const file = path.resolve(__dirname, '../../FINANCE_CHECKLIST.md');
    fs.writeFileSync(file, updateChecklist(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), db, report,
      new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC'));
    console.log(`Audited ${db}`);
    for (const [id, rows] of Object.entries(report.results)) console.log(id, rows.length ? `FAIL (${rows.length})` : report.hasData ? 'pass' : 'not tested');
    for (const x of report.notes) console.log(`${x.label}: ${x.n} / KES ${x.total.toFixed(2)}`);
    if (!report.hasData || Object.values(report.results).some((r) => r.length)) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

module.exports = { runChecks, updateChecklist };
if (require.main === module) main().catch((e) => { console.error(e); process.exit(2); });
