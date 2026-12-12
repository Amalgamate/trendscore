#!/usr/bin/env node
/**
 * Branch hygiene: classify every remote branch, then archive + delete safely.
 *
 * WHY THIS EXISTS
 * ---------------
 * The repo had 123 remote branches, 80 of them unmerged. Telling them apart was
 * guesswork, and that guesswork has already cost us:
 *
 *   - `codex/driver-live-location` sat unmerged for two months holding an entire
 *     driver app (21 commits, 81 files, 8 migrations). IBSE's database ran those
 *     migrations while `main` never did, so IBSE's schema silently drifted from
 *     every other school's.
 *   - `b9a8684e` looked like a feature branch but was a stale snapshot whose
 *     work was already on main - 13 commits of pure noise.
 *
 * So: never delete blind. Classify first, and archive before deleting so a
 * branch can always be recovered.
 *
 * CLASSIFICATIONS
 *   MERGED      fully contained in main. Nothing to lose. Safe to delete.
 *   SUPERSEDED  not an ancestor of main, but every file it touches is already
 *               identical on main. Its commits are duplicated or replayed.
 *               Safe to delete.
 *   UNIQUE      has commits and file content that main does not have. DO NOT
 *               delete without deciding: merge it, or archive it deliberately.
 *
 * USAGE
 *   node scripts/branch-hygiene.mjs                 # report only (default)
 *   node scripts/branch-hygiene.mjs --json          # machine-readable
 *   node scripts/branch-hygiene.mjs --apply         # archive + delete safe ones
 *   node scripts/branch-hygiene.mjs --apply --include-unique
 *   node scripts/branch-hygiene.mjs --restore <name>
 *
 * `--apply` does two things per branch, in this order:
 *   1. creates tag `archive/<branch-name>` pointing at the branch tip
 *   2. deletes the remote branch
 * The tag is a permanent, cheap git ref. It never blocks anything, never shows
 * up in `git branch`, and restores the branch in one command (see --restore).
 */

import { execFileSync } from 'node:child_process';

const BASE = 'origin/main';
const ARCHIVE_PREFIX = 'archive/';

const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const valueOf = (flag) => {
  const i = args.indexOf(flag);
  return i === -1 ? null : args[i + 1];
};

const APPLY = has('--apply');
const INCLUDE_UNIQUE = has('--include-unique');
const AS_JSON = has('--json');
const RESTORE = valueOf('--restore');

function git(...cmdArgs) {
  return execFileSync('git', cmdArgs, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function gitQuiet(...cmdArgs) {
  try {
    return execFileSync('git', cmdArgs, {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

function isAncestor(commit, of) {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', commit, of], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Restore: recreate a branch from its archive tag.
// ---------------------------------------------------------------------------
if (RESTORE) {
  const tag = RESTORE.startsWith(ARCHIVE_PREFIX) ? RESTORE : `${ARCHIVE_PREFIX}${RESTORE}`;
  const branch = tag.slice(ARCHIVE_PREFIX.length);

  if (!gitQuiet('rev-parse', '--verify', '--quiet', `refs/tags/${tag}`)) {
    console.error(`No archive tag found: ${tag}`);
    console.error('');
    console.error('List available archives with:  git tag -l "archive/*"');
    process.exit(1);
  }

  const sha = git('rev-list', '-n', '1', tag).trim();
  console.log(`Restoring ${branch} from ${tag} (${sha.slice(0, 12)})`);
  git('push', 'origin', `${sha}:refs/heads/${branch}`);
  console.log(`Done. Check it out with:  git fetch origin && git checkout ${branch}`);
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Collect branches.
// ---------------------------------------------------------------------------
git('fetch', 'origin', '--prune', '--quiet');

const rawBranches = git('branch', '-r', '--format=%(refname:short)')
  .split('\n')
  .map((b) => b.trim())
  .filter(Boolean)
  .filter((b) => b !== 'origin' && b !== 'origin/HEAD' && !b.startsWith('origin/archive/'));

const baseSha = git('rev-parse', BASE).trim();

// ---------------------------------------------------------------------------
// Batched lookups.
//
// Every one of these used to be a per-branch subprocess. On Windows a git spawn
// costs on the order of a second, so 123 branches x 3 calls meant the script
// ran for many minutes and looked hung. One call each, then a map lookup.
// ---------------------------------------------------------------------------

// Branches already contained in the base: one for-each-ref, not 123 checks.
const mergedRefs = new Set(
  gitQuiet('for-each-ref', '--format=%(refname:short)', '--merged', BASE, 'refs/remotes/origin')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
);

// Last-commit dates for every branch in one pass.
const refMeta = new Map();
{
  const out = gitQuiet(
    'for-each-ref',
    '--format=%(refname:short)%09%(committerdate:iso-strict)',
    'refs/remotes/origin'
  ) || '';
  for (const line of out.split('\n')) {
    const [ref, date] = line.split('\t');
    if (!ref) continue;
    refMeta.set(ref.trim(), { lastCommit: (date || '').trim() });
  }
}

const results = [];

for (const ref of rawBranches) {
  const name = ref.replace(/^origin\//, '');

  if (ref === BASE) {
    results.push({ name, ref, status: 'BASE', ahead: 0, behind: 0, files: [] });
    continue;
  }

  const meta = refMeta.get(ref) || {};
  const lastCommit = meta.lastCommit || '';

  if (mergedRefs.has(ref)) {
    results.push({ name, ref, status: 'MERGED', ahead: 0, behind: 0, lastCommit, files: [] });
    continue;
  }

  const ahead = Number(git('rev-list', '--count', `${BASE}..${ref}`).trim() || 0);
  const behind = Number(git('rev-list', '--count', `${ref}..${BASE}`).trim() || 0);

  // Not an ancestor. Does it still carry content main lacks?
  //
  // Three-dot diff shows changes on the branch since the merge base, which is
  // the right question: "what does this branch introduce that main doesn't have?"
  const changedFiles = (gitQuiet('diff', '--name-only', `${BASE}...${ref}`) || '')
    .split('\n')
    .map((f) => f.trim())
    .filter(Boolean);

  results.push({
    name,
    ref,
    status: null,
    ahead,
    behind,
    lastCommit,
    changedFiles,
  });
}

// ---------------------------------------------------------------------------
// Phase two: resolve every `<ref>:<path>` to a blob id in ONE git call.
//
// A file only counts as "carried by this branch" if the branch's content is not
// reachable from main. Comparing blob ids is not enough on its own - main may
// hold the same change under a different commit - but it is the first filter,
// and it needs 2 ids per changed file. Doing that with one `rev-parse` per spec
// meant ~2000 subprocess spawns at roughly 140ms each on Windows: several
// minutes, during which the script looks hung. `cat-file --batch-check` answers
// all of them from a single process.
// ---------------------------------------------------------------------------
const specs = [];
for (const r of results) {
  if (!r.changedFiles) continue;
  for (const file of r.changedFiles) {
    specs.push(`${r.ref}:${file}`);
    specs.push(`${BASE}:${file}`);
  }
}

const resolved = new Map();
if (specs.length) {
  const out =
    execFileSync('git', ['cat-file', '--batch-check=%(objectname) %(objecttype)'], {
      input: specs.join('\n') + '\n',
      encoding: 'utf8',
      maxBuffer: 1 << 28,
      stdio: ['pipe', 'pipe', 'ignore'],
    }) || '';
  const lines = out.split('\n');
  for (let i = 0; i < specs.length; i += 1) {
    const line = (lines[i] || '').trim();
    // Missing paths come back as "<spec> missing".
    if (!line || line.endsWith('missing')) {
      resolved.set(specs[i], '');
      continue;
    }
    resolved.set(specs[i], line.split(' ')[0].trim());
  }
}

// ---------------------------------------------------------------------------
// Phase three: classify each branch.
//
// "Is this blob already on main?" is answered from one `rev-list --objects`
// walk of the base, then set membership. The earlier version asked
// `git log --find-object` per file, which walks history every time.
// ---------------------------------------------------------------------------
const reachableBlobs = new Set();
{
  const out = gitQuiet('rev-list', '--objects', BASE) || '';
  for (const line of out.split('\n')) {
    // Format is "<object-id> <path>" for blobs, and bare "<object-id>" for
    // commits. The object id is the FIRST field - taking the part after the
    // space yields the path, which silently makes every lookup miss and marks
    // every branch UNIQUE.
    const id = line.trim().split(' ')[0];
    if (id) reachableBlobs.add(id);
  }
}

for (const r of results) {
  if (!r.changedFiles) continue;
  const uniqueFiles = [];
  for (const file of r.changedFiles) {
    const branchBlob = resolved.get(`${r.ref}:${file}`) || '';
    const mainBlob = resolved.get(`${BASE}:${file}`) || '';

    // Absent on the branch (deleted there) -> nothing carried.
    if (!branchBlob) continue;
    // Absent on main but present on branch -> definitely unique.
    if (!mainBlob) {
      uniqueFiles.push(file);
      continue;
    }
    // Identical content -> not unique.
    if (branchBlob === mainBlob) continue;
    // Different content; unique unless main already holds this exact blob.
    if (!reachableBlobs.has(branchBlob)) uniqueFiles.push(file);
  }
  delete r.changedFiles;
  r.files = uniqueFiles;
  r.status = uniqueFiles.length === 0 ? 'SUPERSEDED' : 'UNIQUE';
}

results.sort((a, b) => {
  const order = { BASE: 0, MERGED: 1, SUPERSEDED: 2, UNIQUE: 3 };
  if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
  return b.ahead - a.ahead;
});

// ---------------------------------------------------------------------------
// Report.
// ---------------------------------------------------------------------------
if (AS_JSON) {
  console.log(JSON.stringify({ baseSha, branches: results }, null, 2));
  process.exit(0);
}

const counts = results.reduce((acc, r) => {
  acc[r.status] = (acc[r.status] || 0) + 1;
  return acc;
}, {});

const daysSince = (iso) => {
  if (!iso) return '?';
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
};

console.log('');
console.log('══════════════════════════════════════════════════════════════════');
console.log('  BRANCH HYGIENE REPORT');
console.log(`  base: ${BASE} @ ${baseSha.slice(0, 12)}`);
console.log('══════════════════════════════════════════════════════════════════');
console.log('');
console.log(`  total remote branches : ${results.length}`);
console.log(`  MERGED                : ${counts.MERGED || 0}   safe to delete`);
console.log(`  SUPERSEDED            : ${counts.SUPERSEDED || 0}   content already on main, safe to delete`);
console.log(`  UNIQUE                : ${counts.UNIQUE || 0}   carries work main does NOT have`);
console.log('');

if (counts.UNIQUE) {
  console.log('──────────────────────────────────────────────────────────────────');
  console.log('  UNIQUE — needs a decision before anything is deleted');
  console.log('──────────────────────────────────────────────────────────────────');
  console.log('');
  for (const r of results.filter((x) => x.status === 'UNIQUE')) {
    console.log(`  ${r.name}`);
    console.log(`      ${r.ahead} commit(s) ahead, ${r.behind} behind, last touched ${daysSince(r.lastCommit)}d ago`);
    console.log(`      ${r.files.length} file(s) differ from main:`);
    for (const f of r.files.slice(0, 6)) console.log(`        ${f}`);
    if (r.files.length > 6) console.log(`        ... and ${r.files.length - 6} more`);
    console.log('');
  }
}

const superseded = results.filter((x) => x.status === 'SUPERSEDED');
if (superseded.length) {
  console.log('──────────────────────────────────────────────────────────────────');
  console.log('  SUPERSEDED — commits are not in main, but the content is');
  console.log('──────────────────────────────────────────────────────────────────');
  console.log('');
  for (const r of superseded) {
    console.log(`  ${r.name}  (${r.ahead} commit(s), last touched ${daysSince(r.lastCommit)}d ago)`);
  }
  console.log('');
}

// ---------------------------------------------------------------------------
// Apply.
// ---------------------------------------------------------------------------
if (!APPLY) {
  const deletable = (counts.MERGED || 0) + (counts.SUPERSEDED || 0);
  console.log('══════════════════════════════════════════════════════════════════');
  console.log('  DRY RUN — nothing was changed.');
  console.log('');
  console.log(`  Would archive + delete ${deletable} branch(es).`);
  if (counts.UNIQUE) {
    console.log(`  Would LEAVE ${counts.UNIQUE} UNIQUE branch(es) alone.`);
    console.log('  Merge them, or re-run with --include-unique to archive them too.');
  }
  console.log('');
  console.log('  To apply:   node scripts/branch-hygiene.mjs --apply');
  console.log('  To restore: node scripts/branch-hygiene.mjs --restore <branch-name>');
  console.log('══════════════════════════════════════════════════════════════════');
  console.log('');
  process.exit(0);
}

// Guard: never delete main, and never delete something that has no archive tag.
const targets = results.filter((r) => {
  if (r.status === 'BASE') return false;
  if (r.status === 'MERGED' || r.status === 'SUPERSEDED') return true;
  if (r.status === 'UNIQUE' && INCLUDE_UNIQUE) return true;
  return false;
});

console.log('');
console.log(`Archiving and deleting ${targets.length} branch(es)...`);
console.log('');

const failures = [];

for (const r of targets) {
  const tag = `${ARCHIVE_PREFIX}${r.name}`;
  const sha = git('rev-parse', r.ref).trim();

  try {
    // 1. Archive. `--force` so a re-run is idempotent.
    git('tag', '--force', tag, sha);
    // 2. Push the tag BEFORE deleting the branch. If this fails we still have
    //    the branch, so the branch is never the only copy.
    git('push', 'origin', `refs/tags/${tag}`, '--force', '--quiet');
    // 3. Delete the remote branch.
    git('push', 'origin', '--delete', r.name, '--quiet');
    console.log(`  ✓ ${r.name}  ->  ${tag}`);
  } catch (error) {
    failures.push({ branch: r.name, error: String(error.message || error).split('\n')[0] });
    console.log(`  ✗ ${r.name}  FAILED (branch left in place)`);
  }
}

console.log('');
if (failures.length) {
  console.log(`${failures.length} failure(s):`);
  for (const f of failures) console.log(`  ${f.branch}: ${f.error}`);
  console.log('');
  console.log('Branches that failed were NOT deleted. Nothing was lost.');
  process.exit(1);
}

console.log('══════════════════════════════════════════════════════════════════');
console.log(`  ✅ Done. ${targets.length} branch(es) archived and removed.`);
console.log('');
console.log(`  Archives live at refs/tags/archive/* — list with: git tag -l "archive/*"`);
console.log(`  Restore any of them with:  node scripts/branch-hygiene.mjs --restore <name>`);
console.log('══════════════════════════════════════════════════════════════════');
console.log('');
