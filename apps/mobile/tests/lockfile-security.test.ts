import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

type LockPkg = { version?: string };

const FLOORS: Record<string, (v: number[]) => boolean> = {
  'cross-spawn': ([a, b, c]) => a > 7 || (a === 7 && (b > 1 || (b === 1 && c >= 1))),
  glob: ([a, b, c]) => a > 14 || (a === 14 && (b > 0 || (b === 0 && c >= 6))),
  minimatch: ([a, b, c]) => a > 11 || (a === 11 && (b > 0 || (b === 0 && c >= 8))),
  'node-forge': ([a, b, c]) => a > 1 || (a === 1 && (b > 4 || (b === 4 && c >= 4))),
  plist: ([a, b, c]) => a > 5 || (a === 5 && (b > 0 || (b === 0 && c >= 1))),
  terser: ([a, b, c]) => a > 5 || (a === 5 && (b > 51 || (b === 51 && c >= 3))),
  ws: ([a, b, c]) =>
    a > 8 ||
    (a === 8 && (b > 23 || (b === 23 && c >= 0))) ||
    (a === 7 && (b > 5 || (b === 5 && c >= 14))),
};

function parseSemver(version: string): number[] {
  const parts = version.split('-')[0].split('.').map(Number);
  assert.equal(parts.length, 3, `unexpected semver: ${version}`);
  assert.ok(parts.every(Number.isFinite), `non-numeric semver: ${version}`);
  return parts;
}

function checkLockfile(packages: Record<string, LockPkg>): string[] {
  const entries = Object.entries(packages);
  assert.ok(entries.length > 0, 'Rule 0: lockfile must list installed packages');
  const violations: string[] = [];
  let examined = 0;
  for (const [key, pkg] of entries) {
    for (const [name, ok] of Object.entries(FLOORS)) {
      if (key === `node_modules/${name}` || key.endsWith(`/node_modules/${name}`)) {
        examined += 1;
        if (!pkg.version || !ok(parseSemver(pkg.version))) {
          violations.push(`${key}@${pkg.version ?? 'missing'}`);
        }
      }
    }
  }
  assert.ok(examined > 0, 'Rule 0: lockfile security check examined zero target packages');
  return violations;
}

test('mobile lockfile keeps Dependabot security floors patched', () => {
  const lock = JSON.parse(fs.readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8')) as {
    packages?: Record<string, LockPkg>;
  };
  assert.deepEqual(checkLockfile(lock.packages ?? {}), []);
  // Negative proofs: empty lockfile fails Rule 0, and a vulnerable version is caught.
  assert.throws(() => checkLockfile({}), /Rule 0/);
  assert.deepEqual(checkLockfile({ 'node_modules/cross-spawn': { version: '7.0.6' } }), [
    'node_modules/cross-spawn@7.0.6',
  ]);
  assert.deepEqual(checkLockfile({ 'node_modules/plist': { version: '3.1.1' } }), [
    'node_modules/plist@3.1.1',
  ]);
});
