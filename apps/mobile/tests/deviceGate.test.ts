// The device gate's own logic (scripts/device-gate/, docs/device-gate.md): how tries add up, Rule 0 on a pass, how
// group results join, that every check is grouped and has a mutation that still applies, that every tap-through
// journey is walked, that a tap is refused where it cannot land, and that every in-app product id is in the
// StoreKit configuration at the same price.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { attempt, decide, evidenced } from '../scripts/device-gate/gate';
import { AppFail, TestError } from '../scripts/device-gate/sim';
import { CHECKS, JOURNEYS, shareState } from '../scripts/device-gate/checks';
import { clear, elements, find, keyboard, matches, region, type AxNode } from '../scripts/device-gate/ui';
// @ts-ignore plain JavaScript module
import { join as joinGroups, passed, GROUPS } from '../scripts/device-gate/result.mjs';
import { ALL_KIT_IDS, COMPLETE_BUNDLE, UPGRADE_TIERS, kitPrice } from '../src/kit';
import { catalog } from '../scripts/revenuecat/setup';

const dir = join(__dirname, '..', 'scripts', 'device-gate');
const repo = join(__dirname, '..', '..', '..');

test('a check passes only on a clean pass; an app failure twice is a fail; harness errors are never a pass', () => {
  assert.equal(decide([{ result: 'pass', why: 'ok' }]).result, 'pass');
  assert.equal(decide([{ result: 'not-run', why: 'x' }, { result: 'pass', why: 'ok' }]).result, 'pass');
  assert.equal(decide([{ result: 'fail', why: 'a' }]).result, 'again');
  assert.match(decide([{ result: 'fail', why: 'a' }, { result: 'fail', why: 'a' }]).why, /SUSPECTED APP BUG/);
  assert.equal(decide([{ result: 'fail', why: 'a' }, { result: 'pass', why: 'ok' }]).result, 'fail');
  assert.equal(decide([1, 2, 3].map(() => ({ result: 'not-run' as const, why: 'blind' }))).result, 'not-run');
});

test('every miss in a check is reported in one go: misses fail the try with all of them, even after a later stop', () => {
  assert.deepEqual(attempt(() => 'walked', []), { result: 'pass', why: 'walked' });
  const two = attempt(() => 'walked', ['Home lists Kit A: missing', 'the self-help line: missing']);
  assert.equal(two.result, 'fail');
  assert.match(two.why, /^2 misses: Home lists Kit A: missing · the self-help line: missing$/);
  const thenStuck = attempt(() => { throw new TestError('waited 30 s for the draft'); }, ['the PDF does not hold "TEST name"']);
  assert.equal(thenStuck.result, 'fail', 'a miss seen before a harness stop is still the app failing');
  assert.match(thenStuck.why, /the PDF does not hold "TEST name".*then test error: waited 30 s/);
  assert.equal(attempt(() => { throw new TestError('AXe saw nothing'); }, []).result, 'not-run');
  const app = attempt(() => { throw new AppFail('no Restore purchase'); }, ['buy button missing']);
  assert.equal(app.result, 'fail'); assert.match(app.why, /buy button missing.*then no Restore purchase/);
});

test('the share sheet wait runs longer only while the app shows it is making the PDF', () => {
  const L = (...t: string[]) => t.map((text, i) => ({ x: 20, y: 100 + 60 * i, w: 200, h: 30, text }));
  assert.equal(shareState(L('Copy', 'Save to Files', 'Print')), 'sheet');
  assert.equal(shareState(L('Opening PDF...', 'Print ›', 'Copy draft')), 'opening', 'run 46228160387: the PDF still being made');
  assert.equal(shareState(L('Save or share PDF ›', 'Print ›', 'Copy draft', 'Share draft')), 'none', 'the app\'s own buttons are not the sheet');
  assert.equal(shareState(L('Copy')), 'none', 'one action is not the sheet');
});

test('Rule 0: a pass with too few steps or no video/screenshot on disk is not-run', () => {
  const ok = { result: 'pass' as const, why: 'fine' };
  assert.equal(evidenced(ok, 20, 10, { 'screen.mp4': 10, 'final.png': 5 }).result, 'pass');
  assert.equal(evidenced(ok, 3, 10, { 'screen.mp4': 10, 'final.png': 5 }).result, 'not-run');
  assert.equal(evidenced(ok, 20, 10, { 'screen.mp4': 0, 'final.png': 5 }).result, 'not-run');
  assert.equal(evidenced({ result: 'fail', why: 'x' }, 0, 10, {}).result, 'fail');
});

test('results: a group that uploaded nothing, or an empty file, fails the run; not-run never passes', () => {
  const groups = Object.keys(GROUPS).filter(g => !g.startsWith('_'));
  const allPass = (g: string) => (GROUPS[g] as string[]).map(c => `${c}\tpass\tok`).join('\n');
  const files = Object.fromEntries(groups.map(g => [g, g]));
  assert.equal(passed(joinGroups(files, (g: string) => allPass(g)), files), true);
  assert.equal(passed(joinGroups({ ...files, A: null }, (g: string) => allPass(g)), { ...files, A: null }), false);
  assert.equal(passed(joinGroups(files, (g: string) => g === 'B' ? '' : allPass(g)), files), false);
  assert.equal(passed(joinGroups(files, (g: string) => allPass(g).replace('\tpass\t', '\tnot-run\t')), files), false);
  assert.equal(passed(joinGroups({}, () => ''), {}), false);
});

test('every check is in exactly one group, and every grouped name is a check', () => {
  const grouped = Object.entries(GROUPS).filter(([g]) => !g.startsWith('_')).flatMap(([, l]) => l as string[]);
  assert.deepEqual([...grouped].sort(), Object.keys(CHECKS).sort());
  assert.equal(new Set(grouped).size, grouped.length);
});

test('every check has a mutation patch naming it, and every patch still applies to the app', () => {
  const patches = readdirSync(join(dir, 'mutations')).filter(f => f.endsWith('.patch'));
  const covered = patches.flatMap(p => (/^# check: (.+)$/m.exec(readFileSync(join(dir, 'mutations', p), 'utf8'))?.[1] ?? '').split(',').map(s => s.trim()));
  for (const c of Object.keys(CHECKS)) assert.ok(covered.includes(c), `no mutation turns ${c} red`);
  for (const c of covered) assert.ok(CHECKS[c], `a mutation names ${c}, which is not a check`);
  for (const p of patches) execFileSync('git', ['apply', '--check', join(dir, 'mutations', p)], { cwd: repo });
});

test('every tap-through.json journey is walked by named checks', () => {
  const tt = JSON.parse(readFileSync(join(repo, 'tap-through.json'), 'utf8')) as { journeys: { name: string }[] };
  assert.ok(tt.journeys.length >= 10);
  for (const j of tt.journeys) {
    assert.ok(JOURNEYS[j.name]?.length, `journey ${j.name} has no native check`);
    for (const c of JOURNEYS[j.name]!) assert.ok(CHECKS[c], `journey ${j.name} names ${c}, which is not a check`);
  }
});

test('a tap is refused under the keyboard or the tab bar, and a word finds the button, not the box', () => {
  const tree: AxNode = { type: 'Application', frame: { x: 0, y: 0, width: 402, height: 874 }, children: [
    { type: 'Button', AXLabel: 'Next question ›', frame: { x: 16, y: 790, width: 370, height: 48 } },
    { type: 'Button', AXLabel: 'Home, current tab', frame: { x: 0, y: 800, width: 100, height: 50 } },
    { type: 'StaticText', AXLabel: 'Your full name', frame: { x: 16, y: 200, width: 370, height: 20 } },
    { type: 'TextField', AXLabel: 'Your full name', AXValue: 'TEST', frame: { x: 16, y: 230, width: 370, height: 48 } },
    { type: 'Button', AXLabel: 'Print ›', frame: { x: 16, y: 300, width: 370, height: 48 } },
  ] };
  const els = elements(tree);
  assert.equal(clear(els, 'Next question ›').ok, false);
  assert.equal(clear(els, 'Print ›').ok, true);
  assert.equal(clear(els, 'Missing ›').ok, false);
  assert.equal(find(els, 'Your full name', 'field')?.type, 'TextField');
  assert.equal(find(els, 'Your full name')?.type, 'StaticText');
  // The keyboard exactly as AXe gave it (gate run 46207052435): a Group by id, its keys as children. A key is never a
  // target, and a button under it is refused.
  const kb: AxNode = { type: 'Group', AXUniqueId: 'inputView', frame: { x: 0, y: 280, width: 402, height: 300 }, children: [
    { type: 'Group', AXUniqueId: 'UIKeyboardLayoutStar Preview', frame: { x: 0, y: 290, width: 402, height: 233 }, children: [
      { type: 'Button', AXLabel: 'P', frame: { x: 360, y: 300, width: 40, height: 54 } }] }] };
  const withKb = elements({ ...tree, children: [...tree.children!, kb] });
  assert.deepEqual((clear(withKb, 'Print ›') as { why: string }).why, 'keyboard');
  assert.equal(find(withKb, 'P'), undefined, 'a key of the keyboard is never a target');
  // A closed keyboard stays in the tree below the screen (gate run 46212349388): it covers nothing.
  const down = (n: AxNode): AxNode => ({ ...n, frame: { ...n.frame!, y: n.frame!.y + 594 }, children: n.children?.map(down) });
  const closed = elements({ ...tree, children: [...tree.children!, down(kb)] });
  assert.equal(keyboard(closed), null);
  assert.equal(clear(closed, 'Print ›').ok, true);
});

test('words match as a person reads them: capitals drawn by a style are the same words, and the header is not the page', () => {
  const tree: AxNode = { type: 'Application', frame: { x: 0, y: 0, width: 402, height: 874 }, children: [
    { type: 'Button', AXLabel: 'Back', frame: { x: 20, y: 60, width: 70, height: 48 } },
    { type: 'ScrollArea', frame: { x: 0, y: 116, width: 402, height: 675 }, children: [
      { type: 'StaticText', AXLabel: 'QUESTION 1 OF 9', frame: { x: 16, y: 275, width: 370, height: 16 } },
      { type: 'Button', AXLabel: 'Under the header ›', frame: { x: 16, y: 70, width: 370, height: 30 } }] },
    { type: 'Button', AXLabel: 'Home, current tab', frame: { x: 0, y: 791, width: 101, height: 49 } },
  ] };
  const els = elements(tree);
  assert.equal(find(els, 'Question 1 of 9')?.text, 'QUESTION 1 OF 9');
  assert.ok(matches(els.find(e => e.text === 'QUESTION 1 OF 9')!, /^Question \d+ of \d+/), 'a RegExp written in the code\'s case still sees the capitals');
  assert.equal(find(els, 'Question 2 of 9'), undefined);
  assert.equal((clear(els, 'Under the header ›') as { why: string }).why, 'above');
  assert.deepEqual([region(els).y1, region(els).y2], [116, 789]);
  const noScroll = elements({ ...tree, children: [tree.children![0]!, tree.children![2]!] });
  assert.equal(region(noScroll).y1, 112, 'the "Back" button (as iOS reads it) bounds the page from above');
});

test('every in-app product id is in the StoreKit configuration as a one-time product at its approved price', () => {
  const sk = JSON.parse(readFileSync(join(__dirname, '..', 'store', 'ApprovalPrep.storekit'), 'utf8')) as { products: { productID: string; displayPrice: string; type: string }[] };
  const want: Record<string, number> = { [COMPLETE_BUNDLE.productId]: COMPLETE_BUNDLE.approvedPriceUSD, ...Object.fromEntries(ALL_KIT_IDS.map(id => [id, kitPrice(id)])), ...Object.fromEntries(UPGRADE_TIERS.map(t => [t.id, t.price])) };
  assert.equal(Object.keys(want).length, 14);
  assert.deepEqual(Object.fromEntries(sk.products.map(p => [p.productID, Number(p.displayPrice)])), want);
  for (const p of sk.products) assert.equal(p.type, 'NonConsumable', p.productID);
  const rc = JSON.stringify(catalog);
  for (const id of Object.keys(want)) assert.ok(rc.includes(`"${id}"`), `${id} is not in the RevenueCat catalogue`);
  // Every product id written anywhere in the app's code is one of them.
  const src = execFileSync('git', ['grep', '-ohwE', 'ap_[a-z0-9_]+', '--', 'apps/mobile/app', 'apps/mobile/src', 'src/lib/appUpgrade.mjs'], { cwd: repo, encoding: 'utf8' });
  for (const id of new Set(src.split('\n').filter(Boolean))) assert.ok(id in want, `${id} is used by the app but is not in ApprovalPrep.storekit`);
});
