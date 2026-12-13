#!/usr/bin/env node
/**
 * Backfill schools.driverCode across the fleet.
 *
 * WHY THIS EXISTS
 * ---------------
 * The driver app never sends a URL. It sends a short CODE and the server rebuilds
 * the origin from DEPLOYMENT_DOMAIN, so a tampered client cannot point the app at
 * an attacker's host. That only works if each tenant's school row carries the
 * code matching its own subdomain.
 *
 * The column is created by the driver-connection migration, so it does not exist
 * until that school has been deployed. Running this against an un-deployed school
 * is therefore reported as "not migrated", not as an error - the backfill is a
 * step that follows the rollout, not part of it.
 *
 * The code is derived from the tenant's public_domain (the same string nginx
 * routes on), never from SCHOOL_CODE in the env file: the two can disagree, and
 * the domain is what the app will actually resolve against.
 *
 * SAFETY
 *   * Only fills an EMPTY driverCode. An existing value is never overwritten.
 *   * Only touches the single active, non-archived school row. A tenant with
 *     zero or several such rows is skipped and reported, not guessed at.
 *   * Dry run by default; --apply is required to write.
 *
 * USAGE
 *   node scripts/backfill-driver-codes.mjs                 # report only
 *   node scripts/backfill-driver-codes.mjs --apply         # write
 *   node scripts/backfill-driver-codes.mjs --school mck    # one tenant
 *
 * Requires SSH access configured as host alias `production`.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const MANIFEST = path.join(ROOT, 'deploy', 'instances.manifest.json');
const SSH_HOST = process.env.DEPLOY_SSH_HOST || 'production';

// Mirrors server/src/config/schoolDomains.ts. Kept in sync deliberately: a code
// the server would reject must never be written into the database.
const RESERVED = (process.env.SUBDOMAIN_RESERVED_WORDS
  || 'www,api,mail,admin,support,blog,contact,help,docs,status')
  .split(',').map((w) => w.trim().toLowerCase()).filter(Boolean);
const CODE_PATTERN = /^[a-z0-9]([a-z0-9-]{1,30}[a-z0-9])$/;

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const valueOf = (f) => {
  const i = args.indexOf(f);
  return i === -1 ? null : args[i + 1];
};
const APPLY = has('--apply');
const ONLY = valueOf('--school');

function ssh(script) {
  return execFileSync('ssh', [SSH_HOST, 'bash -s'], {
    input: script,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
}

/** Container name -> credentials, read from the container itself. */
function dbCreds(container) {
  let env;
  try {
    env = ssh(`docker inspect ${container} --format '{{range .Config.Env}}{{println .}}{{end}}'`);
  } catch {
    return null;
  }
  const user = env.match(/^POSTGRES_USER=(.+)$/m)?.[1]?.trim();
  const db = env.match(/^POSTGRES_DB=(.+)$/m)?.[1]?.trim();
  return user && db ? { user, db } : null;
}

/**
 * The `main` (kind: "main") instance runs on the shared zawadijrn stack, so its
 * database container is `zawadi-db`, not `<compose_project>-db-1`. Stack tenants
 * all follow the compose-project convention.
 */
function dbContainerFor(instance) {
  return instance.kind === 'main' ? 'zawadi-db' : `${instance.compose_project}-db-1`;
}

function psql(container, creds, sql) {
  return ssh(
    `docker exec ${container} psql -U '${creds.user}' -d '${creds.db}' -At -F'|' -c ${JSON.stringify(sql)}`,
  ).trim();
}

/**
 * A Postgres string literal. The SQL reaches psql through JSON.stringify (so the
 * shell sees double quotes), therefore string values must use single quotes and
 * any embedded single quote must be doubled - never JSON.stringify, which yields
 * a double-quoted identifier.
 */
function sqlLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function deriveCode(instance) {
  const host = (instance.public_domain || '').split('.')[0].toLowerCase();
  if (!CODE_PATTERN.test(host)) return { code: null, reason: `invalid code "${host}"` };
  if (RESERVED.includes(host)) return { code: null, reason: `reserved word "${host}"` };
  return { code: host, reason: null };
}

const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
const tenants = manifest.instances
  .filter((i) => i.kind !== 'main' || true)
  .filter((i) => i.compose_project)
  .filter((i) => !ONLY || i.id === ONLY || (i.aliases || []).includes(ONLY));

const rows = [];

for (const instance of tenants) {
  const container = dbContainerFor(instance);
  const { code, reason } = deriveCode(instance);
  const row = { id: instance.id, container, code, status: '', detail: '' };

  if (!code) {
    row.status = 'SKIP';
    row.detail = reason;
    rows.push(row);
    continue;
  }

  const creds = dbCreds(container);
  if (!creds) {
    row.status = 'SKIP';
    row.detail = 'no database container / credentials';
    rows.push(row);
    continue;
  }

  let migrated;
  try {
    migrated = psql(container, creds,
      "SELECT count(*) FROM information_schema.columns WHERE table_name='schools' AND column_name='driverCode';");
  } catch {
    row.status = 'SKIP';
    row.detail = 'database unreachable';
    rows.push(row);
    continue;
  }
  if (migrated !== '1') {
    row.status = 'NOT MIGRATED';
    row.detail = 'deploy this school first (adds driverCode)';
    rows.push(row);
    continue;
  }

  // The tenant must have exactly one active, non-archived school row. Anything
  // else is a data problem to look at, not something to paper over with an
  // arbitrary UPDATE ... LIMIT 1.
  const active = psql(container, creds,
    'SELECT id || \'|\' || COALESCE("driverCode", \'\') FROM schools WHERE active = true AND archived = false;');
  const activeRows = active ? active.split('\n').filter(Boolean) : [];
  if (activeRows.length !== 1) {
    row.status = 'SKIP';
    row.detail = `${activeRows.length} active school rows (need exactly 1)`;
    rows.push(row);
    continue;
  }

  const [schoolId, current] = activeRows[0].split('|');
  if (current) {
    row.status = current === code ? 'OK' : 'CONFLICT';
    row.detail = `already "${current}"`;
    rows.push(row);
    continue;
  }

  // The column is UNIQUE, so a code already used by a different row in this
  // database cannot be written. Check before writing rather than catching 23505.
  //
  // NOTE: the SQL is passed through JSON.stringify (double quotes) into the shell,
  // so a Postgres *string literal* must be written with single quotes. Writing
  // ${JSON.stringify(code)} here produced "ighs", which Postgres reads as an
  // identifier and fails with: column "ighs" does not exist.
  const taken = psql(container, creds,
    `SELECT id FROM schools WHERE "driverCode" = ${sqlLiteral(code)};`);
  if (taken) {
    row.status = 'CONFLICT';
    row.detail = `"${code}" already held by ${taken}`;
    rows.push(row);
    continue;
  }

  if (APPLY) {
    psql(container, creds,
      `UPDATE schools SET "driverCode" = ${sqlLiteral(code)}, "updatedAt" = CURRENT_TIMESTAMP `
      + `WHERE id = ${sqlLiteral(schoolId)};`);
    row.status = 'SET';
    row.detail = `${schoolId} -> ${code}`;
  } else {
    row.status = 'WOULD SET';
    row.detail = `${schoolId} -> ${code}`;
  }
  rows.push(row);
}

const width = Math.max(...rows.map((r) => r.id.length), 4);
console.log(`\n${APPLY ? 'APPLYING' : 'DRY RUN (pass --apply to write)'}\n`);
for (const r of rows) {
  console.log(`  ${r.id.padEnd(width)}  ${r.status.padEnd(12)}  ${r.detail}`);
}

const counts = rows.reduce((acc, r) => ({ ...acc, [r.status]: (acc[r.status] || 0) + 1 }), {});
console.log(`\n  ${Object.entries(counts).map(([k, v]) => `${k}: ${v}`).join('   ')}\n`);

if (rows.some((r) => r.status === 'CONFLICT')) {
  console.error('  Resolve CONFLICT rows by hand - a code is already in use.\n');
  process.exit(1);
}
