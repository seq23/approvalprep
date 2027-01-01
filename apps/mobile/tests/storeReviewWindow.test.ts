import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { MIN_DAYS, reviewWindowStops } from '../scripts/store-review-window.mjs';

const DAY = 86_400_000;
const NOW = Date.parse('2027-01-01T12:00:00Z');
const day = (n: number) => new Date(NOW + n * DAY).toISOString();
const vars = (name: string, until: string | null, flag: string | null = '1') =>
  `[${name}]\nPUBLIC_BRAND_NAME = "x"\n${flag === null ? '' : `APPROVALPREP_ACCEPT_SANDBOX_PURCHASES = "${flag}"\n`}${until === null ? '' : `REVIEW_UNTIL = "${until}"\n`}`;
const toml = (top: string, production: string) => `${top}\n${production}\n[env.preview.vars]\nSTRIPE_MODE = "test"\n`;
const both = (until: string | null, flag: string | null = '1') => toml(vars('vars', until, flag), vars('env.production.vars', until, flag));

test('the window must be open today and still open two weeks on, never past the server limit of 30 days', () => {
  assert.deepEqual(reviewWindowStops(both(day(21)), NOW), []);
  assert.deepEqual(reviewWindowStops(both(day(MIN_DAYS + 0.1)), NOW), []);
  assert.deepEqual(reviewWindowStops(both(day(30)), NOW), []);
  for (const until of [day(MIN_DAYS - 0.1), day(-1), day(30.1), 'soon', null])
    assert.equal(reviewWindowStops(both(until), NOW).length, 2, `REVIEW_UNTIL ${until}`);
});

test('a missing or switched-off sandbox flag stops the build, in either block alone', () => {
  for (const flag of [null, '0', 'true']) assert.equal(reviewWindowStops(both(day(21), flag), NOW).length, 2, `flag ${flag}`);
  const production = reviewWindowStops(toml(vars('vars', day(21)), vars('env.production.vars', day(21), null)), NOW);
  assert.equal(production.length, 1);
  assert.match(production[0]!, /^NAMED STOP \[STORE_REVIEW_WINDOW_SHUT\] wrangler\.toml \[env\.production\.vars\]/);
  // A flag that only preview carries does not count for production.
  assert.equal(reviewWindowStops(toml(vars('vars', day(21)), '[env.production.vars]\n') + 'APPROVALPREP_ACCEPT_SANDBOX_PURCHASES = "1"\n', NOW).length, 1);
});

// The script as the workflows run it, against a copy of the repo layout so the date never ages this test.
test('run as a step: exit 1 with a named stop when shut or unreadable, exit 0 when open', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'review-window-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'apps/mobile/scripts'), { recursive: true });
  cpSync('scripts/store-review-window.mjs', join(root, 'apps/mobile/scripts/store-review-window.mjs'));
  cpSync('../../functions', join(root, 'functions'), { recursive: true });
  cpSync('../../src/lib', join(root, 'src/lib'), { recursive: true });
  cpSync('../../package.json', join(root, 'package.json'));
  // Through a symlinked folder, as a checkout can be: the script must still run, never fall through to exit 0.
  symlinkSync(join(root, 'apps'), join(root, 'linked'));
  const run = () => spawnSync(process.execPath, [join(root, 'linked/mobile/scripts/store-review-window.mjs')], { encoding: 'utf8' });
  const soon = new Date(Date.now() + 21 * DAY).toISOString();

  assert.equal(run().status, 1);
  assert.match(run().stderr, /NAMED STOP \[STORE_REVIEW_WINDOW_UNREAD\]/);
  writeFileSync(join(root, 'wrangler.toml'), both(soon, null));
  assert.equal(run().status, 1);
  assert.match(run().stderr, /NAMED STOP \[STORE_REVIEW_WINDOW_SHUT\]/);
  writeFileSync(join(root, 'wrangler.toml'), both(soon));
  assert.deepEqual([run().status, run().stdout.trim()], [0, 'Store review window: open, sandbox purchases accepted.']);
});

test('the committed wrangler.toml accepts the reviewer in both blocks, and both store builds run the stop first', () => {
  const committed = readFileSync('../../wrangler.toml', 'utf8');
  assert.equal(committed.match(/^APPROVALPREP_ACCEPT_SANDBOX_PURCHASES = "1"$/gm)?.length, 2);
  // Preview (staging) never accepts sandbox purchases.
  assert.doesNotMatch(committed.split('[env.preview.vars]')[1]!.split('\n[')[0]!, /ACCEPT_SANDBOX/);
  for (const [file, build] of [['ios-store-build.yml', 'Build the store .ipa'], ['android-store-build.yml', 'Build the store .aab']]) {
    const yml = readFileSync(`../../.github/workflows/${file}`, 'utf8');
    const stop = yml.indexOf('run: node scripts/store-review-window.mjs');
    assert.ok(stop > 0 && stop < yml.indexOf(`- name: ${build}`), `${file} runs the stop before the build`);
  }
});
