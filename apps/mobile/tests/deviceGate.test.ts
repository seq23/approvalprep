// The device gate's own logic (scripts/device-gate/, docs/device-gate.md): how tries add up, Rule 0 on a pass, how
// group results join, that every check is grouped and has a mutation that still applies, that every tap-through
// journey is walked, that a tap is refused where it cannot land, and that every in-app product id is in the
// StoreKit configuration at the same price.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, mkdtempSync, writeFileSync, chmodSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { attempt, caught, decide, evidenced, AppFail, Sim, TestError, filesUnder, Ui, clear, elements, find, keyboard, matches, region, type Attempt, type AxNode, type El, type Match } from '@seq23/device-gate';
import { CHECKS, largestText, JOURNEYS, LAYOUT, SEEDED_CREDIT_KIT, PAID_KIT_ANSWERS, shareState, each, kitRow, pdfMissing, HOME, coldBoot, markSettled, firstPdfSinceBoot, noSheet, afterFirstWait, settle, NotReady, READY_TAP_MS, READY_DEADLINE_MS, READY_TYPE, waitScreen, simStall, STALL_SPAWN_MS, STALL_DEADLINE_MS, STALL_PROBE, type Ctx } from '../scripts/device-gate/checks';
import { CHECKS as IPAD } from '../scripts/device-gate/ipad/checks';
import { parseKitTemplates, renderKitLetter } from '../src/kitTemplates';
import { PRODUCTS } from '../src/offers';
import { LETTERS, EXPLANATION_LETTERS } from '../src/letters';
import { situations, studioDraft } from '../src/studio';
import { disputeQuestions, bureaus } from '../src/letterQuestions';
// @ts-ignore plain JavaScript module
import { join as joinGroups, passed, groupsOf } from '../node_modules/@seq23/device-gate/src/result.mjs';
const GROUPS = JSON.parse(readFileSync(join(__dirname, '..', 'scripts', 'device-gate', 'groups.json'), 'utf8')) as Record<string, unknown>;
const DATA = ['Documents', 'Library', 'tmp'];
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
  // Gate run 46292303538 (studio-rental try 1): the sheet was up at the 30 s read and was failed as "no share sheet".
  const at30 = L('Rental application - November 29, 2...', 'PDF Document • 24 KB', 'Preview', 'More', 'Сору', 'Markup', 'Print', 'Save to Files');
  assert.equal(shareState(at30), 'sheet');
  assert.equal(afterFirstWait(shareState(at30)), 'sheet', 'a sheet at the 30 s read is a pass, never a miss');
  assert.equal(afterFirstWait('opening'), 'wait-more');
  assert.equal(afterFirstWait('none'), 'miss');
});

test('Rule 0: a pass with too few steps or no video/screenshot on disk is not-run', () => {
  const ok = { result: 'pass' as const, why: 'fine' };
  assert.equal(evidenced(ok, 20, 10, { 'screen.mp4': 10, 'final.png': 5 }).result, 'pass');
  assert.equal(evidenced(ok, 3, 10, { 'screen.mp4': 10, 'final.png': 5 }).result, 'not-run');
  assert.equal(evidenced(ok, 20, 10, { 'screen.mp4': 0, 'final.png': 5 }).result, 'not-run');
  assert.equal(evidenced({ result: 'fail', why: 'x' }, 0, 10, {}).result, 'fail');
});

test('results: a group that uploaded nothing, or an empty file, fails the run; not-run never passes', () => {
  const groups = groupsOf(GROUPS);
  const allPass = (g: string) => (groups[g] as string[]).map(c => `${c}\tpass\tok`).join('\n');
  const files = Object.fromEntries(Object.keys(groups).map(g => [g, g]));
  assert.equal(passed(joinGroups(groups, files, (g: string) => allPass(g)), files), true);
  assert.equal(passed(joinGroups(groups, { ...files, A: null }, (g: string) => allPass(g)), { ...files, A: null }), false);
  assert.equal(passed(joinGroups(groups, files, (g: string) => g === 'B' ? '' : allPass(g)), files), false);
  assert.equal(passed(joinGroups(groups, files, (g: string) => allPass(g).replace('\tpass\t', '\tnot-run\t')), files), false);
  assert.equal(passed(joinGroups(groups, {}, () => ''), {}), false);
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

// The gate reads "# check:", "# breaks:", "# build:" and "# expect:" and silently ignores any other header, so a
// misspelt "# expect:" lets a broken app count as caught whatever made it fail.
test('every patch header is one the gate reads, and the iPad fault says what the failure must name', () => {
  for (const folder of ['mutations', 'ipad/mutations']) {
    const patches = readdirSync(join(dir, folder)).filter(f => f.endsWith('.patch'));
    assert.ok(patches.length, `${folder}: no patches read`);
    for (const p of patches) {
      const head = readFileSync(join(dir, folder, p), 'utf8').split('\ndiff --git ')[0]!.split('\n');
      assert.deepEqual(head.filter(l => /^#\s*[\w-]+\s*:/.test(l) && !/^# (check|breaks|build|expect): \S/.test(l)), [], `${p}: a header the gate does not read`);
      if (folder === 'ipad/mutations') assert.ok(head.some(l => l.startsWith('# expect: ')), `${p}: no "# expect:" line`);
    }
  }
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
  assert.equal(clear(els, 'Next question ›', 'any', LAYOUT).ok, false);
  assert.equal(clear(els, 'Print ›', 'any', LAYOUT).ok, true);
  assert.equal(clear(els, 'Missing ›', 'any', LAYOUT).ok, false);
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
  assert.equal((clear(els, 'Under the header ›', 'any', LAYOUT) as { why: string }).why, 'above');
  assert.deepEqual([region(els, LAYOUT).y1, region(els, LAYOUT).y2], [116, 789]);
  const noScroll = elements({ ...tree, children: [tree.children![0]!, tree.children![2]!] });
  assert.equal(region(noScroll, LAYOUT).y1, 112, 'the "Back" button (as iOS reads it) bounds the page from above');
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

// ── A fake phone for the checks' own logic: screens are lists of words, a tap or a link shows the next one ─────────
const el = (text: string, type = 'StaticText'): El => ({ text, type, box: { x1: 0, y1: 0, x2: 10, y2: 10 }, enabled: true, value: '' });
class FakeUi {
  steps = 0; screen: El[] = []; taps: string[] = [];
  constructor(private next: (how: 'tap' | 'tab' | 'link' | 'launch', what: Match) => El[] | undefined) {}
  show(how: 'tap' | 'tab' | 'link' | 'launch', what: Match) { const s = this.next(how, what); if (s) this.screen = s; }
  tree() { return this.screen; }
  waitFor<T>(pick: (els: El[]) => T | undefined | false | null, _ms: number, what: string, must = true): T | undefined {
    const v = pick(this.screen); if (v) return v; if (must) throw new TestError(`waited for ${what}`); return undefined;
  }
  seek(m: Match) { const e = this.anywhere(m); if (e) this.steps++; return e; }
  anywhere(m: Match) { return this.screen.find(e => matches(e, m)); }
  tap(m: Match) { if (!this.anywhere(m)) throw new TestError(`"${String(m)}": could not be made clear to tap`); this.taps.push(String(m)); this.steps++; this.show('tap', m); }
  tab(l: string) { this.steps++; this.show('tab', l); }
  type() { this.steps++; }
  tapPoint() {} touchPoint() {} swipeRaw() {}
}
function fakeCtx(next: ConstructorParameters<typeof FakeUi>[0], extra: Partial<Record<string, unknown>> = {}) {
  markSettled(true);
  const ui = new FakeUi(next), work = mkdtempSync(join(tmpdir(), 'gate-test-'));
  const sim = { freshInstall() {}, cleanState() {}, launch() { ui.show('launch', ''); }, terminate() {}, openUrl(u: string) { ui.show('link', u); },
    screenshot(f: string) { writeFileSync(f, 'png'); }, pdfsSince: () => [] as string[], count: () => 1,
    udid: 'UDID', simctl: () => ({ status: 0, out: '', err: '' }), ...extra }; // a healthy Simulator: a missed screen is no stall
  return { ctx: { sim, ui, app: 'x.app', work, log: () => {}, ocr: '', pdftext: '/bin/cat', misses: [] } as unknown as Ctx, ui, work };
}
const run = (name: string, c: Ctx) => attempt(() => CHECKS[name]!.run(c), c.misses);
const homeScreen = () => [el(HOME), ...PRODUCTS.map(p => el(`${p.name} · $19.99 once`))];

test('each: every item the app gets wrong is its own miss by title, the loop goes on, a harness error stops, too few fails', () => {
  const { ctx } = fakeCtx(() => undefined);
  let recovered = 0; const walked: string[] = [];
  const clean = each(ctx, ['Kit A', 'Kit B', 'Kit C', 'Kit D'], 4, 'kits', t => t, t => { walked.push(t); if (t === 'Kit B' || t === 'Kit D') throw new AppFail(`${t}: no Restore purchase`); }, () => recovered++);
  assert.equal(clean, 2);
  assert.deepEqual(walked, ['Kit A', 'Kit B', 'Kit C', 'Kit D'], 'the walk goes on after a broken item');
  assert.deepEqual(ctx.misses, ['Kit B: no Restore purchase', 'Kit D: no Restore purchase']);
  assert.equal(recovered, 2);
  each(ctx, ['Kit E'], 1, 'kits', t => t, () => { throw new AppFail('the screen is wrong'); });
  assert.equal(ctx.misses.at(-1), 'Kit E: the screen is wrong', 'a miss without the title gets it');
  assert.throws(() => each(ctx, ['Kit A'], 1, 'kits', t => t, () => { throw new TestError('AXe blind'); }), TestError);
  assert.throws(() => each(ctx, [], 1, 'kits', t => t, () => {}), (e: Error) => e instanceof AppFail && /Rule 0/.test(e.message));
  assert.throws(() => each(ctx, ['a'], 8, 'kits', t => t, () => {}), AppFail, 'under the minimum count fails');
});

test('kits-open-unpaid: one run names every broken kit, and the kits after a broken one are still walked', () => {
  const broken = new Set(['Rental Application Kit', 'Complete ApprovalPrep Bundle']);
  const walk = () => fakeCtx((how, what) => {
    if (how === 'launch' || how === 'tab') return homeScreen();
    const p = PRODUCTS.find(x => what instanceof RegExp && String(what) === String(kitRow(x.name)));
    if (p) return [el(p.name, 'Heading'), ...(broken.has(p.name) ? [] : [el('Restore purchase')]), el('Get this kit, $19.99', 'Button')];
    return undefined;
  });
  const { ctx, ui } = walk(), a = run('kits-open-unpaid', ctx);
  assert.equal(a.result, 'fail');
  assert.match(a.why, /^2 misses: /);
  for (const k of broken) assert.ok(a.why.includes(`${k}: Restore purchase`), `the run names ${k}: ${a.why}`);
  assert.equal(ui.taps.filter(t => t.startsWith('/^')).length, PRODUCTS.length, 'every kit was opened');
  broken.clear();
  const ok = walk(); assert.equal(run('kits-open-unpaid', ok.ctx).result, 'pass');
});

test('paid-unreachable: one run names every broken link, each by its title', () => {
  const kitLetters = [...LETTERS, ...EXPLANATION_LETTERS].filter(l => l.access === 'kit');
  // Two broken letters and two broken kits: a loop that stopped at its first would leave the second unnamed.
  const broken = new Set([kitLetters[1]!.name, kitLetters[4]!.name, 'Loan Prep Letter Kit', 'Complete ApprovalPrep Bundle']);
  const walk = () => fakeCtx((how, what) => {
    if (how === 'launch') return homeScreen();
    if (how !== 'link') return undefined;
    const u = String(what), letter = kitLetters.find(l => u === `approvalprep://letters/${l.kind}`);
    if (letter) return [el(letter.name, 'Heading'), ...(broken.has(letter.name) ? [el('Question 1 of 5')] : [el('See the Credit Letter Kit ›')])];
    const p = PRODUCTS.find(x => u.startsWith(`approvalprep:/${x.screen}`) && u.includes(new URLSearchParams(x.params as Record<string, string>).toString()));
    return p ? [el(p.name, 'Heading'), ...(broken.has(p.name) ? [el('Open the PDF guide ›')] : [el('Restore purchase')])] : [el('Nothing')];
  });
  const a = run('paid-unreachable', walk().ctx);
  assert.equal(a.result, 'fail');
  assert.match(a.why, /^4 misses: /);
  for (const k of broken) assert.ok(a.why.includes(k), `the run names ${k}: ${a.why}`);
  broken.clear();
  assert.equal(run('paid-unreachable', walk().ctx).result, 'pass');
});

test('the Studio check reads every answer from the PDF: one middle answer missing fails and names its question', () => {
  const s = situations.find(x => x.id === 'loan')!;
  const answers = Object.fromEntries(s.fields.map(f => [f.name, `TEST ${f.name} ${s.id}`]));
  const draft = studioDraft(s.id, answers).text;
  const walk = (pdfText: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'gate-pdf-')), pdf = join(dir, 'letter.pdf'), ocr = join(dir, 'ocr');
    writeFileSync(pdf, `%PDF\nPAGES 1\n${pdfText}`);
    // The share sheet on the first screen read, then gone (closed).
    writeFileSync(ocr, `#!/bin/sh\nf="${dir}/read"; [ -f "$f" ] && exit 0; touch "$f"; printf '0.1 0.1 0.2 0.05\\tCopy\\n0.1 0.2 0.2 0.05\\tSave to Files\\n'\n`); chmodSync(ocr, 0o755);
    const screen = [el(HOME), el('What do you need to write?'), el(s.label), ...s.fields.map((_, i) => el(`Question ${i + 1} of ${s.fields.length}`)),
      el('Next question ›'), el('Read my draft ›'), el('Your first-pass draft'), el(draft), el('Save or share PDF ›'), el('✓ Saved in My letters as a draft.'),
      el('Open My letters ›'), el(`${s.label}, Draft · Continue writing`)];
    const { ctx } = fakeCtx(() => screen, { pdfsSince: () => [pdf] });
    (ctx as { ocr: string }).ocr = ocr;
    return run(`studio-${s.id}`, ctx);
  };
  // Line wraps inside answers (PDFKit gives a break, or nothing) still hold every answer.
  const wrapped = draft.replace(answers.dates!, 'TEST dates\nloan').replace(answers.now!, 'TEST now lo\nan');
  assert.equal(walk(wrapped).result, 'pass', walk(wrapped).why);
  const dates = s.fields.find(f => f.name === 'dates')!, now = s.fields.find(f => f.name === 'now')!;
  const noDates = walk(draft.split(answers.dates!).join(''));
  assert.equal(noDates.result, 'fail');
  assert.ok(noDates.why.includes(`the answer to "${dates.label}" ("${answers.dates}")`), noDates.why);
  const two = walk(draft.split(answers.dates!).join('').split(answers.now!).join(''));
  assert.ok(two.why.includes(dates.label) && two.why.includes(now.label), `both missing answers are named: ${two.why}`);
});

test('paid-kit-export: seeds a valid Credit Letter Kit in approvalprep-kit.db, verifies unlocked PDF answers, and names a missing answer', () => {
  assert.ok(parseKitTemplates(SEEDED_CREDIT_KIT), 'SEEDED_CREDIT_KIT passes the app validator');
  const goodwill = SEEDED_CREDIT_KIT.letters.find(l => l.kind === 'goodwill')!;
  const rendered = renderKitLetter(goodwill, PAID_KIT_ANSWERS).text;
  const walk = (pdfText: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'gate-paid-')), pdf = join(dir, 'letter.pdf'), ocr = join(dir, 'ocr');
    writeFileSync(pdf, `%PDF\nPAGES 1\n${pdfText}`);
    // 1st OCR read: share sheet; 2nd: share closed; 3rd: print sheet; 4th: print closed.
    writeFileSync(ocr, `#!/bin/sh
f="${dir}/n"; n=$(cat "$f" 2>/dev/null || echo 0); n=$((n + 1)); echo "$n" > "$f"
case "$n" in
  1) printf '0.1 0.1 0.2 0.05\\tCopy\\n0.1 0.2 0.2 0.05\\tSave to Files\\n' ;;
  3) printf '0.1 0.1 0.2 0.05\\tPrinter\\n0.1 0.2 0.2 0.05\\tPrint Options\\n' ;;
esac
`);
    chmodSync(ocr, 0o755);
    const creditLetters = LETTERS.filter(l => l.access === 'kit');
    const screen = [
      el(HOME), el('Credit Letter Kit · $19.99 once'), el('Your kit is on this device'),
      el('Write a kit letter ›'), el('Your files: the Credit Letter Kit'), el('Which letter do you need?'),
      ...creditLetters.map(l => el(`${l.name}, In your kit · ${l.when}`)),
      ...goodwill.questions.map((_, i) => el(`Question ${i + 1} of ${goodwill.questions.length}`)),
      el('Next question ›'), el('Read my draft ›'), el('Read it before you mail it'), el(rendered),
      el('Save or share PDF ›'), el('Print ›'), el('Mark as sent ›'), el('When did you send it?'),
      el('Remind me to follow up on May 1'),
    ];
    const { ctx } = fakeCtx(() => screen, { container: () => dir, pdfsSince: () => [pdf] });
    (ctx as { ocr: string }).ocr = ocr;
    return { res: run('paid-kit-export', ctx), dir };
  };
  const ok = walk(rendered);
  assert.equal(ok.res.result, 'pass', ok.res.why);
  assert.ok(existsSync(join(ok.dir, 'Documents', 'SQLite', 'approvalprep-kit.db')), 'seeded SQLite DB created at expo-sqlite path');
  const missingAcct = walk(rendered.split(PAID_KIT_ANSWERS.account).join(''));
  assert.equal(missingAcct.res.result, 'fail');
  assert.ok(missingAcct.res.why.includes('Account reference'), missingAcct.res.why);
});

test('PDF text: spacing, line wraps, curly quotes and soft hyphens never count; a missing answer is named', () => {
  const must = { 'What happened?': "TEST it's my \"first\" late payment", 'Your full name': 'TEST Jordan Avery', 'When did it happen?': 'TEST March' };
  assert.deepEqual(pdfMissing('TEST it’s my “first” late\npay­ment … TEST Jordan\nAvery … TEST March', must), []);
  assert.deepEqual(pdfMissing('TEST it’s my “first” late payment … TEST Jordan Avery', must), [['When did it happen?', 'TEST March']]);
  assert.deepEqual(pdfMissing('TEST Jordan Avery TEST March', must).map(([q]) => q), ['What happened?']);
});

test('a mutation is caught only when no try passed, and when the verdict names what the patch broke', () => {
  const f = (why: string): Attempt => ({ result: 'fail', why }), p: Attempt = { result: 'pass', why: 'ok' }, n: Attempt = { result: 'not-run', why: 'blind' };
  const verdict = (tries: Attempt[]) => { const d = decide(tries); return { result: d.result === 'again' ? 'not-run' as const : d.result, why: d.why }; };
  assert.equal(caught([f('x'), f('x')]), true);
  assert.equal(caught([n, f('x'), f('x')]), true, 'a harness try before two reds is still caught');
  assert.equal(caught([f('x'), p]), false, 'unstable (fail then pass) is NOT caught');
  assert.equal(verdict([f('x'), p]).result, 'fail', 'the real gate still calls fail-then-pass a fail');
  assert.equal(caught([p]), false);
  assert.equal(caught([n, n, n]), false);
  const both = [f('Rental Application Kit: no Restore purchase'), f('Rental Application Kit: no Restore purchase')];
  assert.equal(caught(both, ['Rental Application Kit']), true);
  assert.equal(caught(both, ['Rental Application Kit', 'Complete ApprovalPrep Bundle']), false);
});

test('no share sheet: the app still making the first PDF since boot is the Simulator warming WebKit (tried again); any other is a fail', () => {
  assert.equal(noSheet('opening', true), 'not-run', 'gate run 46264936391: first WebKit page on a fresh Simulator, still "Opening PDF…"');
  assert.equal(noSheet('opening', false), 'fail', 'a warm Simulator still making the PDF at 60 s is the app');
  assert.equal(noSheet('none', true), 'fail', 'no sheet and no "Opening PDF…" is the app, even first');
  assert.equal(noSheet('none', false), 'fail');
  coldBoot();
  assert.equal(firstPdfSinceBoot(), true);
  assert.equal(firstPdfSinceBoot(), false, 'only the first PDF after a boot is excused');
  coldBoot();
  assert.equal(firstPdfSinceBoot(), true, 'a reboot makes the next PDF the first again');
});

test('a check starts on a clean app state made without reinstalling: the build is installed once per boot (gate runs 46369587559, 46375413631)', () => {
  // Every check opens through open(): it wipes, never uninstalls. An uninstall per try set iOS re-registering the app
  // for over a minute, and studio-credit, the first check after the ready signal, was walked inside that storm.
  const calls: string[] = [];
  const { ctx } = fakeCtx(() => undefined, { freshInstall: () => calls.push('install'), cleanState: () => calls.push('clean'), launch: () => calls.push('launch') });
  attempt(() => CHECKS['studio-credit']!.run(ctx), ctx.misses);
  assert.deepEqual(calls.slice(0, 2), ['clean', 'launch'], 'the check wipes the app, then opens it');
  assert.ok(!calls.includes('install'), 'a check never reinstalls the app');
  const checks = readFileSync(join(__dirname, '../scripts/device-gate/checks.ts'), 'utf8');
  assert.equal((checks.match(/freshInstall\(/g) ?? []).length, 1, 'the one install is the ready signal\'s (settle)');
  assert.ok(checks.indexOf('c.sim.freshInstall(') > checks.indexOf('export function settle('));
  // On a cold Simulator boot, the first check installs & settles once, then subsequent checks only clean + launch.
  coldBoot();
  const coldCalls: string[] = [];
  const n = READY_TYPE.fields.length;
  const cold = fakeCtx((how, what) => how === 'launch' ? [el(HOME)] : what === HOME ? [el('What do you need to write?'), el(READY_TYPE.label)]
    : what === READY_TYPE.label ? [el(`Question 1 of ${n}`), el('Next question ›')] : what === 'Next question ›' ? [el(`Question 2 of ${n}`)] : [el('What do you need to write?')],
    { freshInstall: () => coldCalls.push('install'), cleanState: () => coldCalls.push('clean') });
  const origLaunch = cold.ctx.sim.launch;
  (cold.ctx.sim as { launch: () => void }).launch = () => { coldCalls.push('launch'); origLaunch(); };
  markSettled(false);
  attempt(() => CHECKS['studio-credit']!.run(cold.ctx), cold.ctx.misses);
  const afterFirst = [...coldCalls];
  assert.equal(afterFirst.filter(x => x === 'install').length, 1, 'cold boot installs once via settle()');
  attempt(() => CHECKS['studio-credit']!.run(cold.ctx), cold.ctx.misses);
  assert.equal(coldCalls.filter(x => x === 'install').length, 1, 'second check on same boot never reinstalls');
});

test('cleanState deletes every file the app wrote, keeps the container metadata, and never reinstalls', () => {
  const root = mkdtempSync(join(tmpdir(), 'gate-container-'));
  const put = (rel: string) => { mkdirSync(join(root, rel, '..'), { recursive: true }); writeFileSync(join(root, rel), 'x'); };
  ['Documents/SQLite/approvalprep.db', 'Documents/SQLite/approvalprep.db-wal', 'Library/Caches/letters/A late payment.pdf',
    'Library/Preferences/com.approvalprep.app.plist', 'Library/Application Support/RCTAsyncLocalStorage/manifest.json', 'tmp/share.pdf',
    '.com.apple.mobile_container_manager.metadata.plist'].forEach(put);
  const calls: string[][] = [];
  const sim = new Sim('UDID', { bundleId: 'com.approvalprep.app', process: 'ApprovalPrep' });
  sim.simctl = ((args: string[]) => { calls.push(args); return { status: 0, out: '', err: '' }; }) as never;
  sim.container = () => root;
  sim.cleanState();
  assert.deepEqual(DATA.flatMap(d => filesUnder(join(root, d), 32)), [], 'no file the app wrote is left');
  assert.ok(existsSync(join(root, '.com.apple.mobile_container_manager.metadata.plist')), 'the container\'s own metadata stays');
  assert.deepEqual(calls.map(c => c[0]), ['terminate'], 'the app is closed first, nothing uninstalled or installed');
});

test('ready signal: one clean install per boot, then relaunch probes until the Studio answers a tap fast; never settled is a NAMED STOP (ap-studio-first-open)', () => {
  // Fake Simulator: each probe costs 20 s; the Studio answers within the probe limit only from probe `readyAt` on.
  // The first typing answers Next only from probe `typedAt` on (a cold keyboard: gate run 48718553490, studio-rental try 1).
  const make = (readyAt: number, typedAt = 1) => {
    let t = 0, probe = 0, screen = 'home'; const calls: string[] = [], limits: number[] = [];
    const q = READY_TYPE.fields.length;
    const c = {
      sim: { freshInstall: () => calls.push('install'), launch: () => { probe++; t += 20_000; screen = 'home'; calls.push('launch'); }, terminate: () => calls.push('terminate') },
      ui: { waitFor: (pick: (els: unknown[]) => unknown, ms: number) => { limits.push(ms);
          const els = screen === 'home' ? [{ text: HOME, role: 'button' }] : screen === 'studio' ? [{ text: 'What do you need to write?' }]
            : [{ text: `Question ${screen === 'q2' ? 2 : 1} of ${q}` }];
          return pick(els) ?? undefined; },
        tap: (m: unknown) => { calls.push(`tap ${String(m)}`);
          if (m === HOME && probe >= readyAt) screen = 'studio';
          else if (m === READY_TYPE.label && screen === 'studio') screen = 'q1';
          else if (m === 'Next question ›' && screen === 'q1' && calls.includes(`type ${READY_TYPE.fields[0]!.label}`) && probe >= typedAt) screen = 'q2'; },
        type: (label: unknown, text: string) => { calls.push(`type ${String(label)}`); assert.match(text, /^TEST /, 'what the probe types is marked TEST'); },
        tree: () => [] },
      app: 'x.app', storeApp: 'x.app', gateApp: 'x.app', work: '', log: () => {}, ocr: '', pdftext: '', misses: [] as string[] } as unknown as Ctx;
    return { c, calls, limits, now: () => t };
  };
  const ok = make(3);
  assert.match(settle(ok.c, ok.now), /^ready: .* on probe 3/);
  assert.equal(ok.calls.filter(x => x === 'install').length, 1, 'one clean install, then relaunches only: another uninstall would start iOS\'s clean-up again');
  assert.equal(ok.calls[0], 'install');
  assert.equal(ok.calls.filter(x => x === 'launch').length, 3);
  assert.equal(ok.calls.at(-1), 'terminate', 'the app is closed before the first check');
  assert.ok(ok.limits.includes(READY_TAP_MS) && Math.max(...ok.limits.filter(l => l !== 90_000)) === READY_TAP_MS, 'the Studio must answer within the ready limit, never a longer wait');
  assert.ok(READY_TAP_MS <= 5_000, 'a settled Simulator answers in under a second; the ready limit stays tight');
  // Fail closed: a Simulator that never settles stops the run, it never passes on into the checks.
  const never = make(Infinity);
  assert.throws(() => settle(never.c, never.now), (e: Error) => e instanceof NotReady && /^NAMED STOP \[GATE_SIM_NOT_READY\]/.test(e.message) && /did not answer within 5 s/.test(e.message));
  assert.ok(never.now() > READY_DEADLINE_MS && never.now() <= READY_DEADLINE_MS + 40_000, 'it gives up just past the deadline, not forever');
  // The first typing is part of the signal: a Studio that answers while Next after the first typing does not is not ready.
  const cold = make(1, 2);
  assert.match(settle(cold.c, cold.now), /^ready: .*Next after the first typing.* on probe 2/);
  assert.ok(cold.calls.includes(`type ${READY_TYPE.fields[0]!.label}`) && cold.calls.includes('tap Next question ›'));
  assert.notEqual(READY_TYPE.kind, 'dispute'); assert.ok(READY_TYPE.fields.length > 1, 'the probe needs a second question to reach');
  const neverTyped = make(1, Infinity);
  assert.throws(() => settle(neverTyped.c, neverTyped.now), (e: Error) => e instanceof NotReady && /did not answer Next after the first typing within 5 s/.test(e.message));
  // A probe the harness could not make is not a ready signal either.
  const broken = make(1); (broken.c.sim as { launch: () => void }).launch = () => { throw new TestError('simctl launch failed'); };
  let t = 0; assert.throws(() => settle(broken.c, () => (t += 30_000)), /GATE_SIM_NOT_READY.*simctl launch failed/);
});

test('a missed screen during a Simulator stall waits the stall out and reads once more; a late screen on a healthy one fails as late, a dead one as never shown, a probe that cannot run is not-run; no retap (gate runs 48712817503, 48913860278, 51521983303)', () => {
  // Fake: the screen the tap asked for comes only while the probe runs (`shows`); the probe takes `spawnMs`.
  const make = (spawnMs: number, shows: boolean, status = 0) => {
    let t = 0, screen = [el(HOME)]; const logs: string[] = [], spawns: string[][] = [];
    const c = { sim: { udid: 'UDID', simctl: (args: string[], ok: boolean, timeout: number) => {
        spawns.push(args); assert.equal(ok, false, 'a failed probe is read here, never thrown by simctl');
        assert.equal(timeout, STALL_DEADLINE_MS); t += spawnMs; if (shows) screen = [el('Question 1 of 7')];
        return { status, out: '', err: status ? 'dyld: Library not loaded' : '' }; } },
      ui: { steps: 0, taps: [] as string[], tree: () => screen, waitFor: (pick: (els: El[]) => unknown) => pick(screen) ?? undefined,
        tap: (m: Match) => { throw new Error(`retap of ${String(m)}`); } },
      log: (s: string) => logs.push(s), misses: [] } as unknown as Ctx;
    return { c, logs, spawns, now: () => t };
  };
  // The real case: the tap was taken, the stall held the screen 30-55 s, a spawn took 9-13 s, then the screen came.
  const stalled = make(10_000, true);
  assert.equal(waitScreen(stalled.c, 'Question 1 of 7', 'the free dispute letter', 30_000, stalled.now).text, 'Question 1 of 7');
  // The probe is the runtime's own `log`, by bare name: a host path such as /usr/bin/true cannot load in the Simulator.
  assert.deepEqual(stalled.spawns, [['spawn', 'UDID', ...STALL_PROBE]]);
  assert.equal(STALL_PROBE[0], 'log'); assert.deepEqual(STALL_PROBE.slice(1, 2), ['show']);
  assert.ok(stalled.logs.some(l => /^SIM STALL: .*showed late \(after 10 s\).*10\.0 s/.test(l)), 'the stall is logged in the evidence');
  // No stall measured: the same late screen is a fail (a person would wait 30 s on a real phone too), named as late.
  const fast = make(STALL_SPAWN_MS - 1, true);
  assert.throws(() => waitScreen(fast.c, 'Question 1 of 7', 'q1', 30_000, fast.now), (e: Error) => e instanceof AppFail && /showed late \(after 7 s, expected within 30 s\) \(the screen says/.test(e.message));
  // A real app that never shows the screen stays red, stalled Simulator or healthy.
  const gone = make(STALL_SPAWN_MS - 1, false);
  assert.throws(() => waitScreen(gone.c, 'Question 1 of 7', 'q1', 30_000, gone.now), (e: Error) => e instanceof AppFail && /never showed \(the screen says/.test(e.message));
  const dead = make(10_000, false);
  assert.throws(() => waitScreen(dead.c, 'Question 1 of 7', 'q1', 30_000, dead.now), (e: Error) => e instanceof AppFail && /not even after the Simulator stall cleared/.test(e.message));
  // A probe that cannot run tells nothing: not-run with the reason, never an app bug and never a pass.
  for (const [shows, said] of [[true, /showed late \(after 1 s/], [false, /never showed/]] as const) {
    const broken = make(500, shows, 134);
    let caughtError: Error | undefined;
    try { waitScreen(broken.c, 'Question 1 of 7', 'q1', 30_000, broken.now); } catch (e) { caughtError = e as Error; }
    assert.ok(caughtError instanceof TestError, 'not-run, not an app fail and not a pass');
    assert.match(caughtError!.message, /^NAMED STOP \[GATE_STALL_CHECK_FAILED\]/);
    assert.match(caughtError!.message, said);
    assert.match(caughtError!.message, /simctl 134: dyld: Library not loaded/);
    const notRun = { result: 'not-run' as const, why: caughtError!.message };
    assert.equal(decide([notRun, notRun, notRun]).result, 'not-run');
  }
  // A Simulator that never answers the probe is a NAMED STOP: not-run, nothing judged.
  const hung = make(STALL_DEADLINE_MS, true, -1);
  assert.throws(() => simStall(hung.c, hung.now), (e: Error) => e instanceof TestError && /^NAMED STOP \[GATE_SIM_STALLED\]/.test(e.message));
  assert.ok(STALL_SPAWN_MS > 5_900 && STALL_SPAWN_MS < 9_000, 'between the slowest healthy spawn seen (5.9 s) and the fastest stall (9 s)');
});

test('website-order-refused pictures the kit screen, Home with the tab bar and Write a letter, only once the largest text has really grown', () => {
  const calls: string[] = [], shots: [string, number][] = [];
  let large = false, fresh = false, late = 0, grows = true, simctlStatus = 0;
  // As on the Simulator: an open screen keeps its size, and the line measured grows only in an app started after the
  // size was set, some reads later.
  const tall = () => { if (!large || !fresh || !grows) return 10; return late-- > 0 ? 10 : 30; };
  const intro = { ...el('Collector contacted you? Their notice gives you 30 days'), get box() { return { x1: 0, y1: 0, x2: 10, y2: tall() }; } };
  const next = (how: string, what: Match) => {
    if (calls.length && (how === 'launch' || how === 'link')) { calls.push(`${how} ${String(what)}`.trim()); fresh = large; }
    return how === 'launch' || (how === 'tab' && what === 'Home') ? homeScreen()
    : how === 'tab' && what === 'Write a letter' ? [el('Which letter do you need?')]
    : how === 'tab' ? [el('Bought on approvalprep.com?'), el('Open my website kit ›')]
    : String(what) === 'Open my website kit ›' ? [el('That does not look like an ApprovalPrep order link.')]
    : [el('Restore purchase'), intro];
  };
  const simctl = (args: string[]) => { if (args[0] === 'ui') { calls.push(args.slice(2).join(' ')); large = args.at(-1) !== 'large'; } return { status: simctlStatus, out: '', err: '' }; };
  const screenshot = (f: string) => { shots.push([f.split('/').at(-1)!, intro.box.y2]); writeFileSync(f, 'png'); };
  const up = 'content_size accessibility-extra-extra-extra-large', restart = ['terminate', 'launch'];
  // What happens around a failure: the size is set, then put back and the app started again.
  const sizes = [up, 'content_size large', ...restart];
  const terminate = () => { if (calls.length) calls.push('terminate'); };
  const reset = () => { calls.length = 0; shots.length = 0; large = false; fresh = false; late = 0; grows = true; simctlStatus = 0; };

  const ok = fakeCtx(next, { simctl, screenshot, terminate });
  late = 3;
  CHECKS['website-order-refused']!.run(ok.ctx);
  assert.deepEqual(ok.ctx.misses, []);
  assert.deepEqual(calls, [up, ...restart, 'link approvalprep://letters/unlock?from=%2F', 'content_size large', ...restart],
    'started again at the large size with the kit screen reopened, then the size put back and started again');
  assert.deepEqual(shots.map(s => s[0]), ['kit-screen-largest-1.png', 'kit-screen-largest-2.png', 'tab-bar-largest.png', 'write-a-letter-largest.png']);
  assert.equal(shots[0]![1], 30, 'the first picture is taken after the text grew, not before');

  const kit = () => { const f = fakeCtx(next, { simctl, screenshot, terminate }); f.ui.screen = [intro]; return f.ctx; };
  const largest = (c: Ctx) => largestText(c, 'kit-screen', /^Collector contacted you\?/, () => { fresh = true; }, [], () => {});
  reset(); grows = false;
  assert.throws(() => largest(kit()), (e: Error) => e instanceof AppFail && /did not grow/.test(e.message));
  assert.deepEqual([shots, calls], [[], sizes], 'no picture of text that never grew, and the size is put back');

  reset(); simctlStatus = 1;
  assert.throws(() => largest(kit()), (e: Error) => e instanceof TestError && /did not take/.test(e.message));
  assert.deepEqual([shots, calls], [[], sizes]);

  reset();
  assert.throws(() => largestText(kit(), 'kit-screen', /^Not on this screen/, () => {}, [], () => {}), (e: Error) => e instanceof TestError && /to measure/.test(e.message));
  assert.deepEqual(calls, [], 'nothing to measure by: the size is never changed');

  reset();
  const blind = fakeCtx(next, { simctl, screenshot() {}, terminate });
  blind.ui.screen = [intro];
  assert.throws(() => largest(blind.ctx), (e: Error) => e instanceof TestError && /no screenshot/.test(e.message));
  assert.deepEqual(calls, sizes, 'the size is put back when the picture fails');
});

// On an iPad the app is a short phone window: "Restore a purchase" starts below it on More (walk 53212705011 read the
// picture without scrolling and failed a screen that was fine).
test('the iPad walk scrolls to Restore before it reads the picture, and a Restore no finger can reach is red', async () => {
  const walk = (reachable: boolean, restoreSold = true) => {
    const more = 'Restore a purchase, Checks this store account', scrolled = new Set<string>();
    let bundle = false;
    const { ctx, ui, work } = fakeCtx((how, what) => {
      if (how === 'launch' || what === 'Home') return homeScreen();
      if (what === 'Write a letter') return [el('Which letter do you need?')];
      if (what === 'My letters') return [el('No saved letters yet.')];
      if (what === '☰ More') return [el('About ApprovalPrep'), el(more, 'Button')];
      if (how !== 'tap') return undefined;
      bundle = String(what).includes('Bundle');
      return [el(bundle ? 'Get the bundle, $39.99' : 'Get this kit, $14.99', 'Button'), ...(restoreSold ? [el('Restore purchase', 'Button')] : [])];
    }, { screenshot(f: string) {
      writeFileSync(f, 'png');
      const inView = ui.screen.filter(e => !e.text.startsWith('Restore') || scrolled.has(e.text));
      writeFileSync(join(work, 'picture.txt'), inView.map(e => `0 0 1 1\t${e.text}`).join('\n'));
    } });
    const seek = ui.seek.bind(ui);
    ui.seek = (m: Match) => { const e = !reachable && String(m).includes('Restore a') ? undefined : seek(m); if (e) scrolled.add(e.text); return e; };
    ctx.ocr = join(work, 'ocr.sh');
    writeFileSync(ctx.ocr, '#!/bin/sh\ncat "${2%/*}/picture.txt"\n'); chmodSync(ctx.ocr, 0o755);
    return attempt(() => IPAD['ipad-walk']!.run(ctx), ctx.misses);
  };
  const ok = await walk(true);
  assert.equal(ok.result, 'pass', ok.why);
  const lost = await walk(false);
  assert.equal(lost.result, 'fail');
  assert.match(lost.why, /ipad-more: .*a finger can reach/);
  // The broken build (ipad-walk.patch) is this one. The gate counts it only if the walk's own words match every
  // "# expect:" line, so they are judged here before a Mac is spent.
  const expects = readFileSync(join(dir, 'ipad/mutations/ipad-walk.patch'), 'utf8').split('\n').filter(l => l.startsWith('# expect: ')).map(l => l.slice('# expect: '.length));
  const broken = await walk(true, false);
  assert.ok(expects.length && caught([broken], expects), `the gate would not count this: ${broken.why}`);
});
