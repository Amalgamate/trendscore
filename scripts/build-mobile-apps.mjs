#!/usr/bin/env node
/**
 * Build the release APKs for the admin app and the driver app.
 *
 * Both apps are signed with the SAME keystore so that a driver or staff member
 * can install an update in place. Re-signing with a different key makes
 * Android reject the upgrade and force a reinstall, which loses the session and
 * any queued boarding events.
 *
 * Usage:
 *   node scripts/build-mobile-apps.mjs                # both apps, release
 *   node scripts/build-mobile-apps.mjs --app driver    # just the driver app
 *   node scripts/build-mobile-apps.mjs --app admin
 *   node scripts/build-mobile-apps.mjs --debug        # debug-signed, for local testing only
 *   node scripts/build-mobile-apps.mjs --dry-run      # print what would happen
 */
import { existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'build', 'mobile-apps');

const debug = process.argv.includes('--debug');
const dryRun = process.argv.includes('--dry-run');
const appArgIndex = process.argv.indexOf('--app');
const only = appArgIndex !== -1 ? process.argv[appArgIndex + 1] : null;

const keystore = process.env.TRENDS_KEYSTORE_PATH;

/**
 * Resolve how to invoke Flutter.
 *
 * On Windows `flutter` is a `.bat` wrapper. Node cannot spawn it without a
 * shell, and when it does, the wrapper's output goes to the console handle
 * rather than the pipe — so `flutter --version` is useless as a liveness probe.
 *
 * The reliable path is to skip the wrapper and run Flutter's Dart entrypoint
 * directly:
 *
 *     <sdk>/bin/cache/dart.exe <sdk>/bin/cache/flutter_tools.snapshot <args>
 *
 * That is exactly what the wrapper does, and it gives us a real exit code and
 * real stdout. We probe each candidate SDK by asking for its version.
 *
 * Returns `{ command, argsPrefix }`.
 */
function resolveFlutter() {
  const candidates = [];

  // An explicit SDK root wins: FLUTTER_SDK=/path/to/flutter
  const sdkOverride = process.env.FLUTTER_SDK;
  if (sdkOverride) candidates.push(sdkOverride);

  // A direct executable override: FLUTTER_BIN=/path/to/flutter.bat
  const binOverride = process.env.FLUTTER_BIN;
  if (binOverride) {
    if (!existsSync(binOverride)) throw new Error(`FLUTTER_BIN does not exist: ${binOverride}`);
    candidates.push(dirname(binOverride));
  }

  candidates.push(join(root, '.build-tools', 'flutter'));

  // Git-Bash style path for the SDK on this machine. Node runs on Windows, so
  // the drive letter form is what it can actually stat.
  candidates.push('C:/Amal programs/flutter');

  for (const sdk of candidates) {
    const dart = join(sdk, 'bin', 'cache', 'dart-sdk', 'bin', process.platform === 'win32' ? 'dart.exe' : 'dart');
    const snapshot = join(sdk, 'bin', 'cache', 'flutter_tools.snapshot');
    if (!existsSync(dart) || !existsSync(snapshot)) continue;

    // The snapshot can survive even when the SDK is only half-copied. Flutter
    // then fails with "Flutter SDK installation appears corrupted: expected to
    // find the directory .../packages/flutter_tools". Check for it up front so
    // we skip a broken SDK instead of failing the build.
    const flutterTools = join(sdk, 'packages', 'flutter_tools');
    if (!existsSync(flutterTools)) continue;

    try {
      const out = execFileSync(dart, [snapshot, '--version'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      if (/Flutter\s+\d+\./i.test(out)) {
        console.log(`Using Flutter SDK: ${sdk}`);
        return { command: dart, argsPrefix: [snapshot] };
      }
    } catch {
      // Stale SDK — try the next one.
    }
  }

  throw new Error(
    'No working Flutter SDK found. Set FLUTTER_SDK to the Flutter SDK root ' +
      '(the directory containing bin/cache/flutter_tools.snapshot).',
  );
}

const flutter = resolveFlutter();

/**
 * Both apps, in the order we want them built.
 *
 * `artifact` is where Flutter drops the APK; `destination` is the stable name
 * we publish from. The names deliberately carry the application id so nobody
 * confuses the two APKs in a shared folder.
 */
const APPS = [
  {
    key: 'driver',
    label: 'TrendsCORE Driver',
    dir: join(root, 'apps', 'driver_app'),
    artifact: join('build', 'app', 'outputs', 'flutter-apk', 'app-release.apk'),
    destination: 'driver-release.apk',
  },
  {
    key: 'admin',
    label: 'TrendSCORE Admin',
    dir: join(root, 'apps', 'admin_app'),
    artifact: join('build', 'app', 'outputs', 'flutter-apk', 'app-release.apk'),
    destination: 'admin-release.apk',
  },
];

const targets = only ? APPS.filter((app) => app.key === only) : APPS;

if (targets.length === 0) {
  console.error(`Unknown app "${only}". Known apps: ${APPS.map((a) => a.key).join(', ')}`);
  process.exit(1);
}

if (!debug && !keystore) {
  console.error(
    'Release builds require TRENDS_KEYSTORE_PATH and the release signing credentials.\n' +
      'Without them the APK is signed with debug keys and Android will refuse\n' +
      'in-place updates. Use --debug for a throwaway debug APK.',
  );
  process.exit(1);
}
if (!debug && !existsSync(keystore)) {
  console.error(`Keystore not found: ${keystore}`);
  process.exit(1);
}

for (const app of targets) {
  const artifact = join(app.dir, app.artifact);
  const destination = join(output, debug ? `${app.key}-debug.apk` : app.destination);
  const args = ['build', 'apk', debug ? '--debug' : '--release'];

  console.log(`\n== ${app.label} (${app.key})`);
  console.log(`   ${debug ? 'debug' : 'release'} build -> ${destination}`);

  if (dryRun) {
    console.log(`   Would run: flutter ${args.join(' ')} in ${app.dir}`);
    continue;
  }
  execFileSync(flutter.command, [...flutter.argsPrefix, ...args], {
    cwd: app.dir,
    stdio: 'inherit',
    env: process.env,
  });
  if (!existsSync(artifact)) throw new Error(`Flutter did not produce ${artifact}`);
  mkdirSync(output, { recursive: true });
  copyFileSync(artifact, destination);
  console.log(`   Created ${destination}`);
}

if (!dryRun) {
  console.log(`\nRelease APKs are in ${output}`);
}
