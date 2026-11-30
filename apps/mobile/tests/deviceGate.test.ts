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
import { attempt, decide, evidenced, notCaught, patchNames, type Attempt } from '../scripts/device-gate/gate';
import { AppFail, Sim, TestError, DATA, filesUnder } from '../scripts/device-gate/sim';
import { CHECKS, JOURNEYS, shareState, each, kitRow, pdfMissing, HOME, coldBoot, firstPdfSinceBoot, noSheet, afterFirstWait, settle, NotReady, READY_TAP_MS, READY_DEADLINE_MS, type Ctx } from '../scripts/device-gate/checks';
import { Ui, clear, elements, find, keyboard, matches, region, type AxNode, type El, type Match } from '../scripts/device-gate/ui';
import { PRODUCTS } from '../src/offers';
import { LETTERS, EXPLANATION_LETTERS } from '../src/letters';
import { situations, studioDraft } from '../src/studio';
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
  const ui = new FakeUi(next), work = mkdtempSync(join(tmpdir(), 'gate-test-'));
  const sim = { freshInstall() {}, cleanState() {}, launch() { ui.show('launch', ''); }, terminate() {}, openUrl(u: string) { ui.show('link', u); },
    screenshot(f: string) { writeFileSync(f, 'png'); }, pdfsSince: () => [] as string[], count: () => 1, ...extra };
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

test('PDF text: spacing, line wraps, curly quotes and soft hyphens never count; a missing answer is named', () => {
  const must = { 'What happened?': "TEST it's my \"first\" late payment", 'Your full name': 'TEST Jordan Avery', 'When did it happen?': 'TEST March' };
  assert.deepEqual(pdfMissing('TEST it’s my “first” late\npay­ment … TEST Jordan\nAvery … TEST March', must), []);
  assert.deepEqual(pdfMissing('TEST it’s my “first” late payment … TEST Jordan Avery', must), [['When did it happen?', 'TEST March']]);
  assert.deepEqual(pdfMissing('TEST Jordan Avery TEST March', must).map(([q]) => q), ['What happened?']);
});

test('a mutation is caught only when no try passed, and when the verdict names what the patch broke', () => {
  const f = (why: string): Attempt => ({ result: 'fail', why }), p: Attempt = { result: 'pass', why: 'ok' }, n: Attempt = { result: 'not-run', why: 'blind' };
  const verdict = (tries: Attempt[]) => { const d = decide(tries); return { result: d.result === 'again' ? 'not-run' as const : d.result, why: d.why }; };
  assert.equal(notCaught([f('x'), f('x')], verdict([f('x'), f('x')])), '');
  assert.equal(notCaught([n, f('x'), f('x')], verdict([n, f('x'), f('x')])), '', 'a harness try before two reds is still caught');
  assert.match(notCaught([f('x'), p], verdict([f('x'), p])), /1 of 2 tries passed/, 'unstable (fail then pass) is NOT caught');
  assert.equal(verdict([f('x'), p]).result, 'fail', 'the real gate still calls fail-then-pass a fail');
  assert.equal(notCaught([p], verdict([p])), 'pass');
  assert.equal(notCaught([n, n, n], verdict([n, n, n])), 'not-run');
  const both = [f('Rental Application Kit: no Restore purchase'), f('Rental Application Kit: no Restore purchase')];
  assert.equal(notCaught(both, verdict(both), ['Rental Application Kit']), '');
  assert.match(notCaught(both, verdict(both), ['Rental Application Kit', 'Complete ApprovalPrep Bundle']), /without naming "Complete ApprovalPrep Bundle"/);
  assert.deepEqual(patchNames('/w/apps/mut-one-kit-broken/ApprovalPrep.app'), ['Rental Application Kit']);
  assert.deepEqual(patchNames('/w/apps/app/ApprovalPrep.app'), []);
  // The new mutations' names are real titles the app shows: a kit's name, a Studio question.
  assert.ok(PRODUCTS.some(x => x.name === patchNames('/w/apps/mut-one-kit-broken/ApprovalPrep.app')[0]));
  assert.ok(situations.find(x => x.id === 'loan')!.fields.some(x => x.label === patchNames('/w/apps/mut-studio-pdf-answer/ApprovalPrep.app')[0]));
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
  const gate = readFileSync(join(__dirname, '../scripts/device-gate/gate.ts'), 'utf8');
  assert.ok(gate.indexOf('    warm();') > 0 && gate.indexOf('    warm();') < gate.indexOf('for (const name of names)'), 'the install and ready signal come before the first check');
  assert.match(gate, /sim\.reboot\(\); coldBoot\(\); warm\(\);/, 'and again after every reboot');
});

test('cleanState deletes every file the app wrote, keeps the folders and the container metadata, never reinstalls, and refuses a state it cannot prove', () => {
  const root = mkdtempSync(join(tmpdir(), 'gate-container-'));
  const put = (rel: string) => { mkdirSync(join(root, rel, '..'), { recursive: true }); writeFileSync(join(root, rel), 'x'); };
  ['Documents/SQLite/approvalprep.db', 'Documents/SQLite/approvalprep.db-wal', 'Library/Caches/letters/A late payment.pdf',
    'Library/Preferences/com.approvalprep.app.plist', 'Library/Application Support/RCTAsyncLocalStorage/manifest.json', 'tmp/share.pdf',
    '.com.apple.mobile_container_manager.metadata.plist'].forEach(put);
  const calls: string[][] = [];
  const sim = new Sim('UDID');
  sim.simctl = ((args: string[]) => { calls.push(args); return { status: 0, out: '', err: '' }; }) as never;
  sim.container = () => root;
  sim.cleanState();
  assert.deepEqual(DATA.flatMap(d => filesUnder(join(root, d), 32)), [], 'no file the app wrote is left');
  assert.ok(existsSync(join(root, 'Documents/SQLite')) && existsSync(join(root, 'Library/Caches/letters')), 'the folders stay, as a fresh install has them');
  assert.ok(existsSync(join(root, '.com.apple.mobile_container_manager.metadata.plist')), 'the container\'s own metadata stays');
  assert.deepEqual(calls.map(c => c[0]), ['terminate', 'privacy'], 'the app is closed first, its privacy answers reset, nothing uninstalled or installed');
  // A file that cannot be deleted is a harness stop, never a check run on an old state.
  const stuck = new Sim('UDID'); put('Documents/SQLite/approvalprep.db');
  stuck.simctl = (() => ({ status: 0, out: '', err: '' })) as never; stuck.container = () => root;
  chmodSync(join(root, 'Documents/SQLite'), 0o500);
  try { assert.throws(() => stuck.cleanState(), (e: Error) => e instanceof TestError && /could not be wiped: 1 file/.test(e.message)); }
  finally { chmodSync(join(root, 'Documents/SQLite'), 0o700); }
});

test('typing leaves the box open: no end-typing tap after the keys, so nothing can race the Next tap (gate run 46369587559)', () => {
  let value = ''; const acts: string[] = [];
  const ui = new Ui({ udid: 'U' } as never, join(mkdtempSync(join(tmpdir(), 'gate-')), 'try-1'), () => {});
  (ui as unknown as { axe: (a: string[]) => unknown }).axe = (args: string[]) => {
    if (args[0] === 'describe-ui') return { status: 0, err: '', out: JSON.stringify([{ type: 'Application', AXLabel: 'ApprovalPrep', frame: { x: 0, y: 0, width: 402, height: 874 }, children: [
      { type: 'Heading', AXLabel: 'Your full name', frame: { x: 16, y: 120, width: 370, height: 30 } },
      { type: 'TextField', AXLabel: 'Your full name', AXValue: value, frame: { x: 16, y: 200, width: 370, height: 48 } },
      { type: 'Button', AXLabel: 'Next question ›', frame: { x: 16, y: 300, width: 370, height: 48 } }] }]) };
    acts.push(args[0]!);
    if (args[0] === 'type') value += args[1];
    return { status: 0, out: '', err: '' };
  };
  ui.type('Your full name', 'TEST Jordan Avery');
  assert.equal(value, 'TEST Jordan Avery', 'the box holds exactly what was typed');
  assert.deepEqual(acts, ['tap', 'type', 'type'], 'one tap to focus the box, the keys, and no tap after them');
});

test('ready signal: one clean install per boot, then relaunch probes until the Studio answers a tap fast; never settled is a NAMED STOP (ap-studio-first-open)', () => {
  // Fake Simulator: each probe costs 20 s; the Studio answers within the probe limit only from probe `readyAt` on.
  const make = (readyAt: number) => {
    let t = 0, probe = 0; const calls: string[] = [], limits: number[] = [];
    const c = {
      sim: { freshInstall: () => calls.push('install'), launch: () => { probe++; t += 20_000; calls.push('launch'); }, terminate: () => calls.push('terminate') },
      ui: { waitFor: (pick: (els: unknown[]) => unknown, ms: number) => { limits.push(ms);
          return pick([{ text: HOME, role: 'button' }, ...(probe >= readyAt ? [{ text: 'What do you need to write?' }] : [])]) ?? undefined; },
        tap: (m: unknown) => calls.push(`tap ${String(m)}`), tree: () => [] },
      app: 'x.app', work: '', log: () => {}, ocr: '', pdftext: '', misses: [] as string[] } as unknown as Ctx;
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
  // A probe the harness could not make is not a ready signal either.
  const broken = make(1); (broken.c.sim as { launch: () => void }).launch = () => { throw new TestError('simctl launch failed'); };
  let t = 0; assert.throws(() => settle(broken.c, () => (t += 30_000)), /GATE_SIM_NOT_READY.*simctl launch failed/);
  const gate = readFileSync(join(__dirname, '../scripts/device-gate/gate.ts'), 'utf8');
  assert.match(gate, /const warm = \(\) => \{[^]*?try \{ log\(settle\(ctx\)\); \}/, 'the gate waits for the ready signal before any check');
  assert.match(gate, /e instanceof NotReady\)\) throw e; console\.log\(e\.message\);[^\n]*process\.exit\(2\)/, 'never settled = the run exits 2 with the NAMED STOP');
});

test('a slow sample of the app never eats the wait: the screen that came meanwhile is read and found', () => {
  // Gate run 46288678190: `sample` hung past the whole 30 s wait, and the wait gave up without reading the screen again.
  const was = Ui.sampleAfterMs; Ui.sampleAfterMs = 0;
  let arrived = false;
  const sim = { sampleApp: (f: string) => { const t = Date.now(); while (Date.now() - t < 1500) { /* a slow sample */ } arrived = true; writeFileSync(f, 'sampled'); } };
  const ui = new Ui(sim as never, join(mkdtempSync(join(tmpdir(), 'gate-')), 'try-1'), () => {});
  ui.tree = () => (arrived ? [{ text: 'Question 1 of 7', type: 'StaticText', box: { x1: 0, y1: 0, x2: 1, y2: 1 } }] : [{ text: 'Back', type: 'Button', box: { x1: 0, y1: 0, x2: 1, y2: 1 } }, { text: 'Questions', type: 'StaticText', box: { x1: 0, y1: 0, x2: 1, y2: 1 } }]) as El[];
  try {
    const got = ui.waitFor(els => find(els, 'Question 1 of 7'), 500, 'the free dispute letter', false);
    assert.equal(got?.text, 'Question 1 of 7', 'the wait reads the screen again after the sample and finds it');
  } finally { Ui.sampleAfterMs = was; }
});
