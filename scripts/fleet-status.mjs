#!/usr/bin/env node
/**
 * Fleet status: what is actually running, versus what main says should be.
 *
 * WHY THIS EXISTS
 * ---------------
 * Verifying a rollout by hand meant seventeen SSH round-trips and a dozen
 * ad-hoc greps. That is slow enough that it gets skipped, and skipping it is
 * how a school ends up silently running six-week-old code - which is exactly
 * what happened to demo, gamachu, memu and bluefalcon.
 *
 * One command, one table, no judgement calls.
 *
 * WHAT IT CHECKS, PER SCHOOL
 *   sha        running backend image vs origin/main
 *   health     public /api/health status code
 *   mig        applied migration count
 *   blocked    migrations recorded but never finished (these block all others)
 *   env        env-file mode; deploy-release.sh runs as `deploy`, so 600 root
 *              makes preflight read an empty ENCRYPTION_KEY and abort
 *
 * USAGE
 *   node scripts/fleet-status.mjs                # full check
 *   node scripts/fleet-status.mjs --fast         # skip health + migrations
 *   node scripts/fleet-status.mjs --school mck   # one school
 *   node scripts/fleet-status.mjs --json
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

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const valueOf = (f) => {
  const i = args.indexOf(f);
  return i === -1 ? null : args[i + 1];
};

const FAST = has('--fast');
const AS_JSON = has('--json');
const ONLY = valueOf('--school');

function ssh(script, timeout = 60_000) {
  return execFileSync('ssh', [SSH_HOST, script], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    timeout,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function git(...a) {
  return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

// ---------------------------------------------------------------------------
// What does main say?
// ---------------------------------------------------------------------------
git('fetch', 'origin', 'main', '--quiet');
const mainSha = git('rev-parse', 'origin/main').trim();
const mainShort = mainSha.slice(0, 7);

const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
let schools = (manifest.instances || []).filter((i) => i.active !== false && i.kind !== 'console');

if (ONLY) {
  schools = schools.filter(
    (s) => s.id === ONLY || (s.aliases || []).includes(ONLY) || s.compose_project === ONLY
  );
  if (!schools.length) {
    console.error(`No school matched: ${ONLY}`);
    process.exit(1);
  }
}

// ---------------------------------------------------------------------------
// One SSH call for everything on the host. Round-tripping per school is what
// made the manual process painful; batching keeps this under a few seconds.
// ---------------------------------------------------------------------------
const remoteScript = `
set -uo pipefail
for c in $(docker ps --format '{{.Names}}'); do
  img=$(docker inspect -f '{{.Config.Image}}' "$c" 2>/dev/null)
  case "$img" in
    *zawadi-backend*) echo "BACKEND|$c|$img" ;;
  esac
done
echo "---ENV---"
for f in /srv/zawadi/apps/env/.*.env /srv/zawadi/apps/.env.* /srv/zawadi/apps/*/.env; do
  [ -f "$f" ] || continue
  stat -c 'ENV|%n|%a|%U:%G' "$f" 2>/dev/null
done
`;

let hostOutput = '';
try {
  hostOutput = ssh(remoteScript, 90_000);
} catch (error) {
  console.error(`Could not reach ${SSH_HOST}: ${String(error.message || error).split('\n')[0]}`);
  console.error('Check your SSH config, or set DEPLOY_SSH_HOST.');
  process.exit(1);
}

const backends = new Map(); // container name -> image
const envFiles = new Map(); // path -> {mode, owner}

for (const line of hostOutput.split('\n')) {
  const parts = line.trim().split('|');
  if (parts[0] === 'BACKEND' && parts.length >= 3) {
    backends.set(parts[1], parts[2]);
  } else if (parts[0] === 'ENV' && parts.length >= 4) {
    envFiles.set(parts[1], { mode: parts[2], owner: parts[3] });
  }
}

// ---------------------------------------------------------------------------
// Per-school checks.
// ---------------------------------------------------------------------------
async function httpStatus(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(url, { signal: controller.signal, redirect: 'manual' });
    return res.status;
  } catch {
    return 0;
  } finally {
    clearTimeout(timer);
  }
}

const rows = [];

for (const school of schools) {
  const project = school.compose_project || school.id;
  const domain = school.public_domain || '';

  // Backend container naming is inconsistent across the fleet: most are
  // <project>-backend-1, but JRN's root stack uses plain `zawadi-backend`.
  let image = backends.get(`${project}-backend-1`);
  if (!image) {
    for (const [name, img] of backends) {
      if (name.startsWith(project) && name.includes('backend')) {
        image = img;
        break;
      }
    }
  }
  if (!image && project === 'zawadijrn') image = backends.get('zawadi-backend');

  const runningSha = image ? (image.split(':sha-')[1] || image.split(':').pop()) : null;

  const row = {
    id: school.id,
    project,
    domain,
    runningSha,
    onMain: runningSha === mainSha,
    health: null,
    migrations: null,
    blocked: null,
    envMode: null,
    envOwner: null,
  };

  // env file
  //
  // Paths are not uniform: most schools use env/.zawadi-<slug>.env, kambigarba
  // uses env/.kambigarba-cs.env, and ighs still uses the legacy
  // apps/.env.ighs. JRN's manifest entry has no env_file at all because its
  // stack reads the root .env. Try the declared path, then fall back to a
  // glob by slug so an undeclared-but-present file is still reported.
  const declared = school.env_file || '';
  let envEntry = declared ? envFiles.get(declared) : null;

  if (!envEntry) {
    const needles = [school.id, project, ...(school.aliases || [])]
      .filter(Boolean)
      .map((s) => String(s).toLowerCase());
    for (const [file, info] of envFiles) {
      const base = path.basename(file).toLowerCase();
      if (needles.some((n) => base.includes(n.replace(/^zawadi-/, '')))) {
        envEntry = info;
        break;
      }
    }
  }
  if (!envEntry) envEntry = envFiles.get(`/srv/zawadi/apps/${project}/.env`);

  if (envEntry) {
    row.envMode = envEntry.mode;
    row.envOwner = envEntry.owner;
  }

  if (!FAST) {
    row.health = domain ? await httpStatus(`https://${domain}/api/health`) : 0;

    // Migration counts come from the school's own database container.
    try {
      const dbContainer = `${project}-db-1`;
      const out = ssh(
        `c="${dbContainer}"; docker ps --format '{{.Names}}' | grep -qx "$c" || c="zawadi-db"; ` +
          `u=$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$c" | grep '^POSTGRES_USER=' | cut -d= -f2); ` +
          `d=$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$c" | grep '^POSTGRES_DB=' | cut -d= -f2); ` +
          `docker exec "$c" psql -U "$u" -d "$d" -tAc ` +
          `"select count(*) filter (where finished_at is not null and rolled_back_at is null) || '/' || ` +
          `count(*) filter (where finished_at is null and rolled_back_at is null) from _prisma_migrations" 2>/dev/null`,
        45_000
      ).trim();
      if (out.includes('/')) {
        const [applied, blocked] = out.split('/');
        row.migrations = Number(applied);
        row.blocked = Number(blocked);
      }
    } catch {
      /* leave null - reported as unknown, not as failure */
    }
  }

  rows.push(row);
}

// ---------------------------------------------------------------------------
// Report.
// ---------------------------------------------------------------------------
if (AS_JSON) {
  console.log(JSON.stringify({ mainSha, schools: rows }, null, 2));
  process.exit(0);
}

const pad = (s, n) => String(s ?? '').padEnd(n);
const padL = (s, n) => String(s ?? '').padStart(n);

console.log('');
console.log('════════════════════════════════════════════════════════════════════════════════');
console.log(`  FLEET STATUS          main = ${mainShort}  (${rows.length} school${rows.length === 1 ? '' : 's'})`);
console.log('════════════════════════════════════════════════════════════════════════════════');
console.log('');
console.log(
  `  ${pad('SCHOOL', 32)} ${pad('SHA', 9)} ${pad('HEALTH', 7)} ${pad('MIG', 5)} ${pad('BLOCKED', 8)} ${pad('ENV', 5)} STATUS`
);
console.log(`  ${'-'.repeat(32)} ${'-'.repeat(9)} ${'-'.repeat(7)} ${'-'.repeat(5)} ${'-'.repeat(8)} ${'-'.repeat(5)} ${'-'.repeat(12)}`);

const problems = [];

for (const r of rows) {
  const issues = [];

  if (!r.runningSha) {
    issues.push('no backend container');
  } else if (!r.onMain) {
    issues.push(`behind main`);
  }

  if (r.health !== null && r.health !== 200) issues.push(`health ${r.health || 'unreachable'}`);
  if (r.blocked !== null && r.blocked > 0) issues.push(`${r.blocked} blocked migration(s)`);

  // env: deploy-release.sh runs as `deploy`; anything not group/other-readable
  // makes preflight read an empty ENCRYPTION_KEY.
  if (r.envMode && !['644', '664', '640', '755'].includes(r.envMode)) {
    issues.push(`env ${r.envMode}`);
  }

  const shaCell = r.runningSha ? (r.onMain ? `${mainShort} ✓` : r.runningSha.slice(0, 7)) : '-';
  const status = issues.length ? issues.join(', ') : 'ok';

  console.log(
    `  ${pad(r.id, 32)} ${pad(shaCell, 9)} ${padL(r.health ?? '-', 7)} ${padL(r.migrations ?? '-', 5)} ${padL(r.blocked ?? '-', 8)} ${padL(r.envMode ?? '-', 5)} ${status}`
  );

  if (issues.length) problems.push({ school: r.id, issues });
}

console.log('');

const onMain = rows.filter((r) => r.onMain).length;
const healthy = rows.filter((r) => r.health === 200).length;
const blocked = rows.filter((r) => (r.blocked || 0) > 0).length;

// Migration counts should converge across the fleet: same code, same history.
// They do not, and the reasons matter:
//   HIGHER than the mode  -> this school has migrations main does not have.
//                            That is schema drift in production; find out what
//                            was applied and why before trusting it.
//   LOWER than the mode   -> usually harmless duplicate _prisma_migrations rows
//                            from replayed merges (Prisma keys on name, so a
//                            name recorded twice counts twice). Confirm by
//                            comparing distinct names, not counts.
const migCounts = rows.map((r) => r.migrations).filter((m) => typeof m === 'number');
let modalMig = null;
if (migCounts.length) {
  const freq = new Map();
  for (const m of migCounts) freq.set(m, (freq.get(m) || 0) + 1);
  modalMig = [...freq.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

const migOutliers = rows.filter(
  (r) => typeof r.migrations === 'number' && modalMig !== null && r.migrations !== modalMig
);

console.log('────────────────────────────────────────────────────────────────────────────────');
console.log(`  on main        : ${onMain}/${rows.length}`);
if (!FAST) {
  console.log(`  healthy (200)  : ${healthy}/${rows.length}`);
  console.log(`  blocked migs   : ${blocked} school(s)`);
  if (modalMig !== null) {
    console.log(`  migration count: ${modalMig} (modal across fleet)`);
  }
}
console.log('────────────────────────────────────────────────────────────────────────────────');

if (migOutliers.length && !FAST) {
  console.log('');
  console.log('  ⚠ Migration counts differ from the fleet mode:');
  for (const r of migOutliers) {
    const delta = r.migrations - modalMig;
    const note =
      delta > 0
        ? `${delta} more than the fleet - this database has migrations main does not`
        : `${Math.abs(delta)} fewer than the fleet - usually duplicate _prisma_migrations rows`;
    console.log(`      ${pad(r.id, 32)} ${padL(r.migrations, 4)}  ${note}`);
  }
}

if (!problems.length) {
  console.log('');
  console.log('  ✅ Fleet is consistent with main.');
  console.log('');
  process.exit(0);
}

console.log('');
console.log(`  ⚠ ${problems.length} school(s) need attention:`);
for (const p of problems) {
  console.log(`      ${p.school}: ${p.issues.join(', ')}`);
}
console.log('');
console.log('  To bring a school to main:');
console.log('    gh workflow run promote-release.yml \\');
console.log('      -f target=school -f school_slug=<slug> -f environment=production -f branch=main');
console.log('');
console.log('  Deploy only after Publish Docker Images has built this exact SHA.');
console.log('');

process.exit(1);
