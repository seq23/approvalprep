// THE DEVICE GATE's checks (scripts/device-gate/gate.ts, docs/device-gate.md at the repo root): ApprovalPrep's Release build on an
// iPhone Simulator, walked the way a person walks it, one check per journey of tap-through.json and per step of
// apps/mobile/store/app-review-notes.txt. Each check starts from a clean app state and ends on what a person sees (and,
// for a letter, the PDF the app wrote; for a delete, the app's own database after a relaunch).
// What each check expects comes from the app's own modules (the products, the letters, the Studio's questions and its
// letter builder), never a copy: a renamed kit or question changes the check with it.
// Throws AppFail when the app does the wrong thing, TestError when the harness or the Simulator could not do its part.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AppFail, run, TestError, find, norm, pause, type Layout, type Sim, type El, type Match, type Ui } from '@seq23/device-gate';

import { TABS } from '../../src/screens';
// The tab bar comes from the app's own TABS, never a copy: a tab added or renamed changes the gate with it.
export const LAYOUT: Layout = { tabs: TABS.map(t => t.label), header: /^(←\s*)?Back$/ };
import { PRODUCTS } from '../../src/offers';
import { LETTERS, EXPLANATION_LETTERS } from '../../src/letters';
import { situations, studioDraft } from '../../src/studio';
import { disputeQuestions, bureaus } from '../../src/letterQuestions';
import { SELF_HELP_LINE } from '../../src/copy';
import { KIT_ID, KIT_KINDS, parseKitTemplates, type KitTemplates } from '../../src/kitTemplates';

export interface Ctx { sim: Sim; ui: Ui; app: string; work: string; log: (s: string) => void; ocr: string; pdftext: string;
  /** Expectations missed on a screen the walk could go on from (her rule 28 Nov 2026: get every error in one go). The
   *  check walks on and fails at its end with all of them (gate.ts attempt). */
  misses: string[] }
/** min: the fewest taps, typed boxes and things seen a real walk of the journey takes (Rule 0: fewer = not walked). */
export interface Check { min: number; run(ctx: Ctx): string }
const fail = (why: string): never => { throw new AppFail(why); };
const words = (els: El[]) => els.map(e => e.text).filter(Boolean).slice(0, 40).join(' | ').slice(0, 600);

export const HOME = 'Open the free Letter Studio ›';
/** Whether this Simulator has already run the one-time settle() install + probe since boot. */
let settled = false;
export function markSettled(v = true) { settled = v; }
/** A clean app state (sim.ts cleanState: every file the app wrote deleted, no reinstall), opened: Home must show
 *  within 90 s (first launch loads its fonts). On the first check of a Simulator boot, runs settle(c) once so the
 *  app is installed and iOS's post-install clean-up is finished before any check is judged. */
export function open(c: Ctx, beforeLaunch?: () => void) {
  if (!settled) {
    c.log(settle(c));
    c.ui.steps = 0;
    settled = true;
  }
  c.sim.cleanState();
  beforeLaunch?.();
  c.sim.launch();
  if (!c.ui.waitFor(els => find(els, HOME), 90_000, 'Home', false)) fail(`Home never showed after launch; the screen says: ${words(c.ui.tree())}`);
}
/** How fast a settled Simulator answers the Home → Studio tap: the render came 0.2–0.5 s after the tap in every
 *  passing try of gate run 46330347142, and AXe reads the screen about once a second. */
export const READY_TAP_MS = 5_000;
/** How long the Simulator may take to settle before the run stops (iOS's clean-up after that run's first uninstall
 *  lasted ~70 s in gate run 46330347142). */
export const READY_DEADLINE_MS = 300_000;
/** The Simulator never settled: the run stops with nothing judged (NAMED STOP), never a pass. */
export class NotReady extends Error {}
/** The ready signal, once per Simulator boot, before any judged check (ap-studio-first-open, gate run 46330347142): the
 *  build's one real install, then the app relaunched and Home → Studio tapped until the Studio answers within
 *  READY_TAP_MS (then types one answer and taps Next: READY_TYPE): the measured signal that iOS has finished re-registering the app (searchd, assetsd, linkd, healthd,
 *  storekitd: about a minute after an uninstall) and that the first tap after a boot (iOS loading its accessibility
 *  code and PDFKit from a cold disk, gate run 46271888155) is behind us. Each probe is a relaunch, and the checks after
 *  it never reinstall (sim.ts cleanState), so nothing starts that clean-up again. Not settled by READY_DEADLINE_MS =
 *  NotReady. The checks' own limits and tries are unchanged: a slow screen after this is still the app's. */
/** The first typing after a boot is part of the ready signal too (gate run 48718553490, group D, studio-rental try 1):
 *  iOS loads its keyboard stack cold on the boot's first text box. In that try alone the device log shows a UIKit fault
 *  ("Keyboard queue task timeout detected"), the system gesture gate timing out twice and the app logging nothing for
 *  10 s; the end-typing tap and the Next tap after it reached the app late, 0.2 s apart, and did nothing (the box kept
 *  its cursor, Next never ran: no blur, no push), so "Question 2" never showed. The app holds nothing back: Next is never disabled, a blank is
 *  allowed and the answer was "Saved on this phone". Try 2, studio-loan and studio-business, on the same boot with a
 *  warm keyboard, show none of it and pass. So the probe also types one answer and needs Next to answer in READY_TAP_MS;
 *  the judged checks then never meet the cold keyboard. A situation with a second question, never the dispute letter. */
export const READY_TYPE = situations.find(x => x.kind !== 'dispute' && x.fields.length > 1)!;
export function settle(c: Ctx, now: () => number = Date.now, deadline = READY_DEADLINE_MS): string {
  const start = now(), seen: string[] = [];
  c.sim.freshInstall(c.app);
  for (let n = 1; ; n++) {
    try {
      c.sim.launch();
      if (!c.ui.waitFor(els => find(els, HOME), 90_000, 'Home', false)) seen.push(`probe ${n}: Home never showed`);
      else {
        c.ui.tap(HOME); const t0 = now();
        if (!c.ui.waitFor(els => find(els, 'What do you need to write?'), READY_TAP_MS, 'the Letter Studio (ready probe)', false))
          seen.push(`probe ${n}: the Studio did not answer within ${READY_TAP_MS / 1000} s`);
        else {
          const tap = (now() - t0) / 1000, s = READY_TYPE, q2 = `Question 2 of ${s.fields.length}`;
          c.ui.tap(s.label);
          if (!c.ui.waitFor(els => find(els, `Question 1 of ${s.fields.length}`), READY_TAP_MS, 'question 1 (ready probe)', false))
            seen.push(`probe ${n}: ${s.label} did not open within ${READY_TAP_MS / 1000} s`);
          else {
            c.ui.type(s.fields[0]!.label, 'TEST ready probe');
            c.ui.tap('Next question ›'); const t1 = now();
            if (c.ui.waitFor(els => find(els, q2), READY_TAP_MS, 'question 2 (ready probe)', false))
              return `ready: the Studio answered the tap in ${tap.toFixed(1)} s and Next after the first typing in ${((now() - t1) / 1000).toFixed(1)} s on probe ${n}, ${Math.round((now() - start) / 1000)} s after the clean install`;
            seen.push(`probe ${n}: "${q2}" did not answer Next after the first typing within ${READY_TAP_MS / 1000} s`);
          }
        }
      }
    } catch (e) { seen.push(`probe ${n}: ${(e as Error).message}`); }
    finally { c.sim.terminate(); }
    c.log(`not settled yet: ${seen.at(-1)}`);
    if (now() - start > deadline) throw new NotReady(`NAMED STOP [GATE_SIM_NOT_READY] the Simulator did not settle in ${Math.round(deadline / 1000)} s after the clean install; nothing was judged: ${seen.slice(-3).join(' · ')}`);
  }
}
/** Opens one of the app's links as another app would. iOS first asks "Open in “ApprovalPrep”?" (gate run 46207052435):
 *  that is iOS's prompt, not the app, so the harness answers Open; a prompt with no Open button is a TestError. */
function openLink(c: Ctx, url: string) {
  c.sim.openUrl(url);
  if (!c.ui.waitFor(els => find(els, /^Open in “ApprovalPrep”\?$/), 8_000, 'iOS\'s open-in prompt', false)) return;
  const open = c.ui.tree().find(e => e.type === 'Button' && e.text === 'Open');
  if (!open) throw new TestError('iOS asked to open the link but showed no Open button');
  c.ui.tapPoint(Math.round((open.box.x1 + open.box.x2) / 2), Math.round((open.box.y1 + open.box.y2) / 2), 'open-in-prompt');
}
/** The screen a link opened, by its own title (a heading that names this letter or kit), so a check never reads the
 *  screen the last link left behind. */
function titled(c: Ctx, name: string, what: string) {
  const want = norm(name).toLowerCase();
  if (!c.ui.waitFor(els => els.find(e => e.type === 'Heading' && e.text.toLowerCase() === want), 30_000, what, false)) fail(`${what}: no screen titled "${name}" (the screen says: ${words(c.ui.tree())})`);
  c.ui.steps++;
}
function see(c: Ctx, m: Match, what: string): El { return c.ui.seek(m) ?? fail(`${what}: "${String(m)}" is not on the screen (it says: ${words(c.ui.tree())})`); }
/** A miss the walk can go on from: noted, and the check fails at its end with every miss. A step the next one needs
 *  (the screen it is on, the button it taps) stays a stop: see, waitScreen, fail. */
function miss(c: Ctx, why: string) { c.misses.push(why); c.log(`miss: ${why}`); }
function want(c: Ctx, m: Match, what: string): El | undefined {
  const e = c.ui.seek(m); if (!e) miss(c, `${what}: "${String(m)}" is not on the screen (it says: ${words(c.ui.tree())})`); return e;
}
function absent(c: Ctx, m: Match, what: string) { const e = c.ui.anywhere(m); if (e) miss(c, `${what}: "${e.text.slice(0, 120)}" is on the screen`); }
/** Walks every item of a loop (kits, links) as its own expectation: an item the app gets wrong is a miss named by the
 *  item's visible title, and the walk goes on to the next one (`recover` first brings it back to where an item starts),
 *  so one run names every broken kit and link. A harness error (TestError) still stops the walk: it is not the app.
 *  Rule 0: a loop over fewer than `min` items fails, never passes empty. Returns how many items had no miss. */
export function each<T>(c: Ctx, items: readonly T[], min: number, what: string, title: (t: T) => string, body: (t: T) => void, recover: () => void = () => {}): number {
  if (items.length < min) fail(`${what}: ${items.length} to walk, under the minimum of ${min} (Rule 0: a loop over too few proves nothing)`);
  let clean = 0;
  for (const t of items) {
    const before = c.misses.length, name = title(t);
    try { body(t); }
    catch (e) {
      if (!(e instanceof AppFail)) throw e;
      miss(c, e.message.startsWith(name) ? e.message : `${name}: ${e.message}`);
      recover();
    }
    if (c.misses.length === before) clean++;
  }
  return clean;
}
export function waitScreen(c: Ctx, m: Match, what: string, ms = 30_000, now: () => number = Date.now): El {
  const t0 = now(), after = () => `after ${Math.round((now() - t0) / 1000)} s`;
  let e = c.ui.waitFor(els => find(els, m), ms, what, false);
  if (!e) {
    // Words that are on the screen by the time the verdict is written came late; they are not missing (gate run
    // 51521983303, studio-credit try 1: "never showed" about a screen its own final picture showed).
    const missed = () => `${what}: "${String(m)}" ${find(c.ui.tree(), m) ? `showed late (${after()}, expected within ${ms / 1000} s)` : 'never showed'}`;
    const stall = simStall(c, now, missed);
    if (stall === undefined) fail(`${missed()} (the screen says: ${words(c.ui.tree())})`);
    e = c.ui.waitFor(els => find(els, m), READY_TAP_MS, `${what} (after the Simulator stall)`, false);
    if (!e) fail(`${what}: "${String(m)}" never showed, not even after the Simulator stall cleared (the screen says: ${words(c.ui.tree())})`);
    c.log(`SIM STALL: "${String(m)}" showed late (${after()}), only once the Simulator answered again (the stall probe took ${(stall! / 1000).toFixed(1)} s, healthy is under ${STALL_SPAWN_MS / 1000} s)`);
  }
  c.ui.steps++; return e!;
}
/** A Simulator-wide stall, told apart from a dead button (gate runs 48712817503 studio-credit and 48913860278
 *  review-notes-free-letter, the first check after settle()): the tap reached the app (UIKit sent the touch down and
 *  up to its window) and the app acted on it, but its next screen came 30-55 s later, in the same 50 ms as the gate's
 *  own `log show` finally started in the Simulator, 9-11 s after it was asked for (1-2 s in a healthy try, 5.9 s at
 *  most). So no retap: the first tap is not lost, and a second one would land on the next screen once the stall clears.
 *  After a missed screen, a small process is started in the Simulator: it starts only once the stall is over. */
export const STALL_SPAWN_MS = 7_000;
/** The longest stall waited out (seen: 43 s and 52 s, + margin); a Simulator still stalled past it is a NAMED STOP. */
export const STALL_DEADLINE_MS = 120_000;
/** The probe: the Simulator runtime's own `log`, by bare name, as the install-settle poll runs it (device-gate sim.ts).
 *  Never a host path: `simctl spawn UDID /usr/bin/true` starts the Mac's binary, which cannot load in the Simulator
 *  (simctl 134, "Library not loaded: /usr/lib/libSystem.B.dylib", gate run 51521983303). */
export const STALL_PROBE = ['log', 'show', '--style', 'compact', '--last', '1s', '--predicate', 'processID == 0'];
/** undefined: no stall (the probe answered in time), so the miss is the app's. The ms it took when it was a stall.
 *  Nothing is judged (TestError, not-run) when the probe never answered [GATE_SIM_STALLED] or could not run at all
 *  [GATE_STALL_CHECK_FAILED]: a slow machine and a slow app cannot then be told apart. */
export function simStall(c: Ctx, now: () => number = Date.now, missed: () => string = () => 'a screen was missed'): number | undefined {
  const t0 = now(), r = c.sim.simctl(['spawn', c.sim.udid, ...STALL_PROBE], false, STALL_DEADLINE_MS), took = now() - t0;
  if (r.status === 0) return took >= STALL_SPAWN_MS ? took : undefined;
  if (took >= STALL_DEADLINE_MS) throw new TestError(`NAMED STOP [GATE_SIM_STALLED] the Simulator started no process for ${Math.round(took / 1000)} s; nothing was judged`);
  throw new TestError(`NAMED STOP [GATE_STALL_CHECK_FAILED] ${missed()}, and the stall check could not run (simctl ${r.status}: ${(r.err || r.out).trim().slice(0, 200)}); nothing was judged`);
}

// ── Other processes' views, read with OCR (scripts/device-gate/ocr.swift) ───────────────────────────────────────────
export interface Line { x: number; y: number; w: number; h: number; text: string }
/** OCR of the screen now: each line with its box in points. */
export function readScreen(c: Ctx, name: string): Line[] {
  const png = join(c.work, `${name}.png`); c.sim.screenshot(png);
  if (!existsSync(png)) throw new TestError('the Simulator gave no screenshot');
  const r = run(c.ocr, ['--boxes', png], { timeout: 60_000 });
  if (r.status !== 0) throw new TestError(`OCR could not read the screen: ${r.err.slice(0, 200)}`);
  const root = c.ui.tree()[0]?.box ?? { x1: 0, y1: 0, x2: 402, y2: 874 }, W = root.x2 - root.x1, H = root.y2 - root.y1;
  const lines = r.out.split('\n').filter(Boolean).map(l => { const [b, text = ''] = l.split('\t'); const [x, y, w, h] = b!.split(' ').map(Number) as [number, number, number, number]; return { x: x * W, y: y * H, w: w * W, h: h * H, text: norm(text) }; });
  writeFileSync(join(c.work, `${name}.ocr.txt`), lines.map(l => `${Math.round(l.x)},${Math.round(l.y)}\t${l.text}`).join('\n'));
  return lines;
}
function waitLines(c: Ctx, name: string, ok: (lines: Line[]) => boolean, ms: number): Line[] | undefined {
  const end = Date.now() + ms; let n = 0;
  for (;;) { const lines = readScreen(c, `${name}-${++n}`); if (ok(lines)) { c.ui.steps++; return lines; } if (Date.now() > end) return undefined; }
}
// The share sheet's own actions (never the app's buttons, which end in ›).
const SHARE_ACTIONS = /^(Copy|Save to Files|AirDrop|Messages|Mail|Markup|Notes|Reminders|Freeform|Options|Print|Add to Shared Album|Assign to Contact)$/;
const PRINT_SHEET = /^(Printer|Print Options|Options|Copies|Select Printer|No Printer Selected|Range|Paper Size|Layout)$/;
const distinct = (lines: Line[], re: RegExp) => new Set(lines.filter(l => re.test(l.text)).map(l => l.text)).size;
/** The share sheet shows the PDF: two of its own actions on screen, read by OCR (another process's view). */
/** What a screen read shows after "Save or share PDF": the sheet (two of its own actions), the app still making the PDF
 *  (its button reads "Opening PDF…"), or neither. */
export function shareState(lines: Line[]): 'sheet' | 'opening' | 'none' {
  if (distinct(lines, SHARE_ACTIONS) >= 2) return 'sheet';
  return lines.some(l => /^Opening PDF/.test(l.text)) ? 'opening' : 'none';
}
/** Whether this Simulator has made a PDF since it booted (gate.ts calls coldBoot() on every boot). The first PDF after a
 *  boot is the first WebKit page on that Simulator: in gate run 46264936391 (group C, studio-credit try 1) its WebKit
 *  processes took 3.3 s to launch (0.9 s on try 2), the page got its navigation decision 39 s after the load began, and
 *  the app still said "Opening PDF…" at 72 s; try 2 on the same Simulator had the sheet in 4 s. */
let pdfSinceBoot = false;
export function coldBoot() { pdfSinceBoot = false; settled = false; }
/** True for this Simulator's first PDF since boot, false for every later one. */
export function firstPdfSinceBoot(): boolean { const first = !pdfSinceBoot; pdfSinceBoot = true; return first; }
/** The sheet never came. The app still making the PDF on this Simulator's first PDF since boot is the Simulator warming
 *  WebKit (not-run: tried again on a clean state, where it must come in time); every other miss is the app's fail. */
export function noSheet(state: 'sheet' | 'opening' | 'none', firstSinceBoot: boolean): 'fail' | 'not-run' {
  return state === 'opening' && firstSinceBoot ? 'not-run' : 'fail';
}
/** The read at 30 s: the sheet there is a pass (gate run 46292303538, studio-rental try 1: the sheet slid up between the
 *  last read of the first wait and this one, and was failed as "no share sheet"); the app still making the PDF earns
 *  30 s more; nothing at all is a miss. */
export function afterFirstWait(now: 'sheet' | 'opening' | 'none'): 'sheet' | 'wait-more' | 'miss' {
  return now === 'sheet' ? 'sheet' : now === 'opening' ? 'wait-more' : 'miss';
}
/** 30 s for the sheet, and 30 s more only while the app itself shows it is still making the PDF (gate run 46228160387:
 *  the sheet was sliding up at 30 s, "Opening PDF…" on screen the read before). 60 s at most; then noSheet(). */
function shareSheet(c: Ctx, what: string) {
  const t0 = Date.now(), first = firstPdfSinceBoot();
  if (!waitLines(c, 'share', l => shareState(l) === 'sheet', 30_000)) {
    const now = shareState(readScreen(c, 'share-after-30s'));
    if (afterFirstWait(now) === 'miss' || (afterFirstWait(now) === 'wait-more' && !waitLines(c, 'share-slow', l => shareState(l) === 'sheet', 30_000))) {
      const end = now === 'opening' ? shareState(readScreen(c, 'share-end')) : now;
      const why = `${what}: no share sheet (OCR read no share actions in ${Math.round((Date.now() - t0) / 1000)} s${end === 'opening' ? '; the app still said "Opening PDF…"' : ''})`;
      if (noSheet(end, first) === 'not-run') throw new TestError(`${why}, on this Simulator's first PDF since boot (WebKit cold)`);
      fail(why);
    }
    c.log(`${what}: the share sheet came after ${Math.round((Date.now() - t0) / 1000)} s, the app making the PDF until then`);
  }
  closeSheet(c, 'share', SHARE_ACTIONS);
}
/** Closes a system sheet: a slow drag down from its top half, then Cancel/Close by OCR if it is still there. */
function closeSheet(c: Ctx, name: string, re: RegExp) {
  const root = c.ui.tree()[0]?.box ?? { x1: 0, y1: 0, x2: 402, y2: 874 }, H = root.y2 - root.y1, x = Math.round((root.x2 - root.x1) / 2);
  for (let k = 0; k < 3; k++) {
    const lines = readScreen(c, `${name}-close-${k}`);
    if (distinct(lines, re) === 0) return;
    const cancel = lines.find(l => /^(Cancel|Close|Done)$/.test(l.text));
    if (cancel) c.ui.touchPoint(Math.round(cancel.x + cancel.w / 2), Math.round(cancel.y + cancel.h / 2), `${name}-cancel`);
    else c.ui.swipeRaw(x, H * 0.45, H * 0.97, 0.4);
  }
  if (distinct(readScreen(c, `${name}-closed`), re) > 0) throw new TestError(`the ${name} sheet would not close`);
}
/** iOS's own rating prompt (SKStoreReviewController, src/ratingPrompt.ts) can follow a save: "Not Now" if it shows. */
function dismissRating(c: Ctx) {
  const lines = waitLines(c, 'rating', l => l.some(x => x.text === 'Not Now'), 4_000);
  const nn = lines?.find(l => l.text === 'Not Now');
  if (nn) c.ui.touchPoint(Math.round(nn.x + nn.w / 2), Math.round(nn.y + nn.h / 2), 'rating-not-now');
}
/** PDF text as compared: PDFKit gives a line break (or nothing) where the letter wraps, and may give curly quotes and
 *  soft hyphens, so spacing, quote shape and soft hyphens never count; every other character does. */
const flat = (s: string) => s.normalize('NFKC').replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'").replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"').replace(/\u00AD/g, '').replace(/\s+/g, '');
/** The answers (question as a person reads it → what was typed) the PDF text does not hold. */
export function pdfMissing(text: string, must: Record<string, string>): [string, string][] {
  const t = flat(text);
  return Object.entries(must).filter(([, v]) => !t.includes(flat(v)));
}
/** The PDF the app wrote since `since`: it exists, is a PDF, and holds every one of `must` (question → answer). */
function pdfHolds(c: Ctx, since: number, must: Record<string, string>, what: string): string {
  const files = c.sim.pdfsSince(since);
  if (!files.length) { miss(c, `${what}: the app wrote no PDF`); return 'no PDF'; }
  const f = files[files.length - 1]!;
  if (readFileSync(f).subarray(0, 4).toString() !== '%PDF') { miss(c, `${what}: ${f.split('/').pop()} is not a PDF`); return 'not a PDF'; }
  const r = run(c.pdftext, [f]);
  if (r.status !== 0) throw new TestError(`pdftext could not read the PDF: ${r.err.slice(0, 200)}`);
  writeFileSync(join(c.work, 'letter.pdf.txt'), r.out);
  const missing = pdfMissing(r.out, must);
  if (missing.length) miss(c, `${what}: the PDF does not hold ${missing.map(([q, v]) => `the answer to "${q}" ("${v}")`).join(', ')}`);
  return `${f.split('/').pop()} (${/PAGES (\d+)/.exec(r.out)?.[1] ?? '?'} pages)`;
}
/** The letter on screen: one block of text holding every answer that must be in it. */
function letterOnScreen(c: Ctx, must: string[], what: string): El | undefined {
  const e = c.ui.waitFor(els => els.find(x => x.text.length > 200 && must.every(m => x.text.includes(norm(m)))), 15_000, 'the letter', false);
  if (!e) {
    const longest = c.ui.tree().filter(x => x.text.length > 200).sort((a, b) => b.text.length - a.text.length)[0];
    miss(c, `${what}: no letter on screen holds ${must.join(' / ')}${longest ? `; missing ${must.filter(m => !longest.text.includes(norm(m))).join(', ')}` : ''}`);
    return undefined;
  }
  c.ui.steps++; return e;
}

// ── The free dispute letter (app-review-notes.txt section 3) ─────────────────────────────────────────────────────────
export const DISPUTE = { name: 'TEST Jordan Avery', address: '12 TEST Street, Memphis TN 38103', bureau: 'Equifax', account: 'TEST Bank card ending 1234',
  shows: 'TEST late payment in March', happened: 'TEST I paid on time every month', enclosures: 'TEST bank statement copy' };
const disputeLabel = (name: string) => disputeQuestions.flatMap(q => q.fields).find(f => f.name === name)?.label ?? name;
function writeDispute(c: Ctx, a: Partial<typeof DISPUTE> = DISPUTE, read = true) {
  const n = disputeQuestions.length;
  waitScreen(c, `Question 1 of ${n}`, 'the free dispute letter');
  disputeQuestions.forEach((q, i) => {
    waitScreen(c, `Question ${i + 1} of ${n}`, `dispute question ${i + 1}`);
    if (!q.fields.length) {
      const b = (bureaus as { id: string; name: string }[]).find(x => x.name === (a.bureau ?? 'Equifax'))!;
      c.ui.tap(b.name);
    }
    for (const f of q.fields) { const v = (a as Record<string, string>)[f.name]; if (v) c.ui.type(f.label, v); }
    if (i < n - 1) c.ui.tap('Next question ›'); else if (read) c.ui.tap('Read my draft ›');
  });
  if (read) waitScreen(c, 'Read it before you mail it', 'the finished letter');
}

// ── The checks ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** A product's row on Home or More ("Credit Letter Kit · $19.99 once"): its name, every RegExp character escaped. */
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const kitRow = (name: string) => new RegExp(`^${escapeRe(name)} · `);
const KIT_LETTERS = [...LETTERS, ...EXPLANATION_LETTERS].filter(l => l.access === 'kit');
/** TEST-only Credit Letter Kit payload matching parseKitTemplates(), seeded into the app's own SQLite DB
 *  (Documents/SQLite/approvalprep-kit.db) for paid-kit-export. Contains no real paid template copy. */
export const SEEDED_CREDIT_KIT: KitTemplates = {
  version: 1,
  kit: KIT_ID,
  letters: KIT_KINDS.map(kind => ({
    kind,
    name: LETTERS.find(l => l.kind === kind)!.name,
    questions: [
      { title: 'Who is writing?', fields: [{ name: 'sender', label: 'Your full name' }] },
      { title: 'Who receives this letter?', fields: [{ name: 'creditor', label: 'Creditor name' }] },
      { title: 'Which account?', fields: [{ name: 'account', label: 'Account reference' }] },
      { title: 'What happened?', fields: [{ name: 'reason', label: 'Brief explanation', multiline: true }] },
    ],
    template: '{{today}}\nFrom: {{sender|Your full name}}\nTo: {{creditor|Creditor name}}\nAccount: {{account|Account reference}}\n\nTEST seeded kit letter for device gate verification.\nDetails: {{reason|Brief explanation}}',
    honestLine: 'TEST seeded kit letter: they may say no.',
  })),
};
export const PAID_KIT_ANSWERS = {
  sender: 'TEST Jordan Avery',
  creditor: 'TEST Oakwood Card Services',
  account: 'TEST Acct ending 9876',
  reason: 'TEST one late payment after a hospital stay',
} as const;
/** Seeds the app's own delivered_kits table before launch, using the exact SQLite DB path expo-sqlite reads. */
export function seedCreditKit(c: Ctx) {
  const body = JSON.stringify(SEEDED_CREDIT_KIT);
  if (!parseKitTemplates(body)) throw new TestError('seeded Credit Letter Kit fixture failed parseKitTemplates');
  const dir = join(c.sim.container(), 'Documents', 'SQLite');
  mkdirSync(dir, { recursive: true });
  const db = join(dir, 'approvalprep-kit.db');
  const sql = `CREATE TABLE IF NOT EXISTS delivered_kits (kit TEXT PRIMARY KEY NOT NULL, body TEXT NOT NULL);\nINSERT INTO delivered_kits (kit, body) VALUES ('${KIT_ID}', '${body.replace(/'/g, "''")}') ON CONFLICT(kit) DO UPDATE SET body = excluded.body;\n`;
  const r = run('sqlite3', [db], { input: sql });
  if (r.status !== 0) throw new TestError(`sqlite3 could not seed ${db}: ${(r.err || r.out).trim().slice(0, 200)}`);
}
/** The file kits and the bundle, each with its own screen a link opens (the two letter kits open the letters above). */
const LINKED_KITS = PRODUCTS.filter(x => x.screen !== '/letters/unlock');
/** Rule 0 floors for the kit loops, from tap-through.json's kit journeys (JOURNEYS below) and the two letter kits. */
const KIT_JOURNEYS = ['credit-kit', 'explanation-kit', 'income-employment-kit', 'rental-application-kit', 'loan-prep-kit', 'business-funding-kit', 'life-admin-kit', 'bundle'];
const LETTER_KITS = PRODUCTS.filter(x => x.screen === '/letters/unlock').length;
const PAID_CONTENT: Match[] = ['Open the PDF guide ›', 'Open the Word file ›', 'Write a kit letter ›', 'Save or share documents ›', /: your files ›$/, /^Question \d+ of \d+/];
/** Back to Home's top: the Home tab (a tab press shows that tab's first page). */
function home(c: Ctx) { c.ui.tab('Home'); waitScreen(c, HOME, 'Home'); }
/** The kit as a link from outside opens it: no tab to return to, and alone in its tab. */
const KIT_LINK = 'approvalprep://letters/unlock?kit=credit-letter-kit';
/** The "Write a letter" tab shows its own letter list, whatever was opened in it from elsewhere. */
function writeTab(c: Ctx) { c.ui.tab('Write a letter'); waitScreen(c, 'Which letter do you need?', 'the Write a letter tab'); }
/** The header's own Back (ui.tap never reaches under the header). */
function headerBack(c: Ctx) {
  const b = c.ui.waitFor(els => els.find(e => LAYOUT.header!.test(e.text)), 10_000, 'Back in the header', false) ?? fail(`no Back in the header (the screen says: ${words(c.ui.tree())})`);
  c.ui.tapPoint(Math.round((b.box.x1 + b.box.x2) / 2), Math.round((b.box.y1 + b.box.y2) / 2), 'header-back');
}

/** Pictures of this screen (header and tab bar included) at the biggest accessibility text size, for a person to read:
 *  a cut word is read from the picture, never from the tree. `reopen` starts the app again and comes back to the screen:
 *  a screen already open kept its old size for 30 s on the Simulator (gate run 51571322500). Nothing is pictured until
 *  `grows`, a line of the screen's own text, has really got taller. `then` adds more pictures while the size is large.
 *  The size is put back and the app started again, so the next check begins at the normal size. */
export function largestText(c: Ctx, name: string, grows: Match, reopen: () => void, then: [picture: string, go: () => void][] = [], wait: (ms: number) => unknown = pause) {
  const size = (v: string) => c.sim.simctl(['ui', c.sim.udid, 'content_size', v]);
  const height = () => { const e = c.ui.anywhere(grows); return e ? e.box.y2 - e.box.y1 : 0; };
  const before = height();
  if (!before) throw new TestError(`${name}: "${String(grows)}" is not on the screen to measure the text size by`);
  const shot = (file: string) => {
    const png = join(c.work, `${file}.png`); c.sim.screenshot(png);
    if (!existsSync(png)) throw new TestError('the Simulator gave no screenshot at the largest text size');
  };
  try {
    if (size('accessibility-extra-extra-extra-large').status !== 0) throw new TestError('the Simulator did not take the largest text size');
    reopen();
    for (let s = 0; height() < before * 1.5; s++) {
      if (s === 30) fail(`${name}: the text did not grow at the largest text size (${before} pt high before, ${height()} pt after 30 s)`);
      wait(1_000);
    }
    wait(1_000);
    shot(`${name}-largest-1`);
    c.ui.swipeRaw(8, 650, 250);
    wait(1_000);
    shot(`${name}-largest-2`);
    for (const [picture, go] of then) { go(); wait(1_000); shot(picture); }
  } finally {
    size('large');
    wait(2_000);
    c.sim.terminate();
    c.sim.launch();
  }
}

export const CHECKS: Record<string, Check> = {
  /** tap-through first-open; review notes 3 "Open the app. There is no account and no sign-in." and "Kits (listed on
   *  Home)". */
  'first-open': { min: PRODUCTS.length + 3, run(c) { // seen: the dispute letter, the kits heading, each kit, the self-help line
    open(c);
    want(c, 'Free credit bureau dispute letter ›', 'Home');
    absent(c, /sign in|log in|create (an )?account|password/i, 'no account and no sign-in');
    absent(c, /^Preview only|sample sender|demonstration content/i, 'no preview content in a Release build');
    want(c, 'Kits for what comes next, paid once', 'Home');
    for (const p of PRODUCTS) want(c, kitRow(p.name), `Home lists ${p.name}`);
    want(c, SELF_HELP_LINE, 'the self-help line');
    return `Home: the Studio, the free dispute letter and all ${PRODUCTS.length} kits by name with a price; no sign-in, no preview text`;
  } },

  /** tap-through credit-kit … bundle (the opening of each); review notes 1 "tap a kit on Home, then Get this kit" and 3
   *  "Restore purchase is on every kit screen". Unpaid: nothing paid shows. */
  'kits-open-unpaid': { min: 40, run(c) {
    open(c);
    const seen: string[] = [];
    each(c, PRODUCTS, KIT_JOURNEYS.length, 'the kits on Home', p => p.name, p => {
      see(c, kitRow(p.name), `${p.name}: its row on Home`);
      c.ui.tap(kitRow(p.name));
      waitScreen(c, 'Restore purchase', `${p.name}: Restore purchase`);
      const buy = want(c, /^(Get this kit, |Get the bundle, |Store price unavailable$)/, `${p.name}: its buy button`);
      for (const m of PAID_CONTENT) absent(c, m, `${p.name}, not bought`);
      seen.push(`${p.name}: "${buy?.text ?? 'no buy button'}"`);
      home(c);
    }, () => home(c));
    return `${seen.length} kit screens open with Restore purchase and a buy button, no paid content: ${seen.join('; ')}`;
  } },

  /** "Nothing paid is reachable unpaid": every kit letter, file kit and the bundle opened straight by link. */
  'paid-unreachable': { min: 2 * (KIT_LETTERS.length + LINKED_KITS.length), run(c) { // each link: its title and its lock
    open(c);
    // Each link is its own expectation (each): the next link opens its own screen, so nothing needs undoing.
    each(c, KIT_LETTERS, LETTER_KITS, 'the kit letters by link', l => l.name, l => {
      openLink(c, `approvalprep://letters/${l.kind}`);
      titled(c, l.name, `${l.name} opened by link`);
      waitScreen(c, /^See the (Credit Letter Kit|Letter of Explanation Kit) ›$/, `${l.name} opened by link`);
      for (const m of PAID_CONTENT) absent(c, m, `${l.name} by link, not bought`);
    });
    each(c, LINKED_KITS, KIT_JOURNEYS.length - LETTER_KITS, 'the file kits and the bundle by link', p => p.name, p => {
      const q = new URLSearchParams(p.params as Record<string, string>).toString();
      openLink(c, `approvalprep:/${p.screen}${q ? `?${q}` : ''}`);
      titled(c, p.name, `${p.name} opened by link`);
      waitScreen(c, 'Restore purchase', `${p.name} opened by link`);
      for (const m of PAID_CONTENT) absent(c, m, `${p.name} by link, not bought`);
    });
    return `${KIT_LETTERS.length} kit letters and ${LINKED_KITS.length} file kits/bundle opened by link, each under its own title: each locked, no question, file or document reachable`;
  } },

  /** app-review-notes.txt section 3, as written: the free dispute letter, Save or share PDF, Print, Mark as sent (free:
   *  no day count or reminder), My letters, and "Restore a purchase" in More. */
  'review-notes-free-letter': { min: 30, run(c) {
    open(c);
    c.ui.tap('Free credit bureau dispute letter ›');
    writeDispute(c);
    letterOnScreen(c, [DISPUTE.name, DISPUTE.account, DISPUTE.shows, 'Equifax Information Services'], 'the letter appears at the end');
    const t0 = Date.now();
    c.ui.tap('Save or share PDF ›'); shareSheet(c, '"Save or share PDF"');
    const pdf = pdfHolds(c, t0, { [disputeLabel('name')]: DISPUTE.name, [disputeLabel('account')]: DISPUTE.account, 'Which bureau shows the error?': 'Equifax' }, 'the saved PDF');
    c.ui.tap('Print ›');
    if (!waitLines(c, 'print', l => distinct(l, PRINT_SHEET) >= 1, 30_000)) miss(c, '"Print": no print sheet (OCR read none of its lines in 30 s)');
    else closeSheet(c, 'print', PRINT_SHEET);
    c.ui.tap('Mark as sent ›');
    waitScreen(c, 'When did you send it?', 'Mark as sent');
    want(c, /^Know when day 30 arrives: the day count and a reminder come with the Credit Letter Kit/, 'Mark as sent, free: the kit line');
    absent(c, /^Remind me/, 'Mark as sent, free: no reminder switch');
    c.ui.tap('Save sent details ›');
    waitScreen(c, /^Saved as sent\.$/, 'Mark as sent keeps the mailing date');
    dismissRating(c);
    c.ui.tab('My letters');
    const row = c.ui.waitFor(els => els.find(e => /Equifax|dispute/i.test(e.text) && /Sent · /.test(e.text)), 20_000, 'the sent letter in My letters', false);
    if (!row) miss(c, `My letters does not list the sent letter (it says: ${words(c.ui.tree())})`);
    else c.ui.steps++;
    c.ui.tab('☰ More');
    want(c, /^Restore a purchase/, 'More: Restore a purchase');
    return `letter built with her details; PDF ${pdf}; share and print sheets shown; marked sent (free line, no reminder); My letters: "${row?.text.slice(0, 80) ?? ''}"`;
  } },

  /** app-review-notes.txt section 7: More > "Bought on approvalprep.com?", paste any text, "Open my website kit":
   *  the app says it is not an order link and nothing unlocks. Nothing reaches the server (the link is read first). */
  'website-order-refused': { min: 10, run(c) {
    open(c);
    c.ui.tab('☰ More');
    see(c, 'Bought on approvalprep.com?', 'More');
    c.ui.type('Your order link', 'TEST not an order link');
    c.ui.tap('Open my website kit ›');
    waitScreen(c, /^That does not look like an ApprovalPrep order link\./, 'the reply to a text that is not an order link');
    home(c);
    c.ui.tap(/^Credit Letter Kit · /);
    waitScreen(c, 'Restore purchase', 'Credit Letter Kit');
    for (const m of PAID_CONTENT) absent(c, m, 'after a refused order link');
    const intro = /^Collector contacted you\?/;
    largestText(c, 'kit-screen', intro, () => {
      c.sim.terminate();
      c.sim.launch();
      waitScreen(c, HOME, 'Home at the largest text size', 60_000);
      openLink(c, 'approvalprep://letters/unlock?from=%2F'); // from Home, so Home stays lit, as for a buyer
      waitScreen(c, intro, 'Credit Letter Kit at the largest text size');
    }, [
      ['tab-bar-largest', () => home(c)],
      ['write-a-letter-largest', () => { c.ui.tab('Write a letter'); waitScreen(c, 'Which letter do you need?', 'Write a letter'); }],
    ]);
    return 'refused with the not-an-order-link line; the Credit Letter Kit stays locked';
  } },

  /** A kit opened from elsewhere was the "Write a letter" tab's only screen, so tapping that tab did nothing (found
   *  by gate run on 32b86102). Each check starts from a clean install: the tab's own list was never opened. */
  'tab-after-home-row': { min: 4, run(c) {
    open(c);
    c.ui.tap(/^Credit Letter Kit · /);
    waitScreen(c, 'Restore purchase', 'Credit Letter Kit from its Home row');
    writeTab(c);
    return 'the kit from its Home row, then the Write a letter tab: the letter list';
  } },

  'tab-after-link': { min: 7, run(c) {
    open(c);
    openLink(c, KIT_LINK);
    waitScreen(c, 'Restore purchase', 'Credit Letter Kit from a link, the app already open');
    writeTab(c);
    home(c); writeTab(c); // a second visit still lands on the list; 7 steps even when iOS shows no open-in prompt
    return 'the kit by a link with the app open, then the Write a letter tab: the letter list, and again after Home';
  } },

  /** Back goes where the person came from: Home for the Home row, the letter list for a link (never out to Home). */
  'back-from-linked-kit': { min: 7, run(c) {
    open(c);
    c.ui.tap(/^Credit Letter Kit · /);
    waitScreen(c, 'Restore purchase', 'Credit Letter Kit from its Home row');
    headerBack(c);
    waitScreen(c, HOME, 'Back from the kit opened on Home');
    openLink(c, KIT_LINK);
    waitScreen(c, 'Restore purchase', 'Credit Letter Kit from a link');
    headerBack(c);
    waitScreen(c, 'Which letter do you need?', 'Back from the kit opened by a link');
    return 'Back from the Home row kit is Home; Back from the linked kit is the letter list';
  } },

  /** tap-through settings-and-delete, really: a letter saved, More › Delete all my letters › Yes, delete, then the app
   *  relaunched: My letters is empty and the app's own database holds no letter. */
  'settings-and-delete': { min: 14, run(c) {
    open(c);
    c.ui.tap('Free credit bureau dispute letter ›');
    waitScreen(c, `Question 1 of ${disputeQuestions.length}`, 'the free dispute letter');
    c.ui.type(disputeQuestions[0]!.fields[0]!.label, 'TEST Delete Me');
    c.ui.tap('Next question ›');
    waitScreen(c, `Question 2 of ${disputeQuestions.length}`, 'dispute question 2');
    c.ui.tab('My letters');
    waitScreen(c, /TEST Delete Me|Draft · Continue writing/, 'the draft in My letters');
    const before = c.sim.count('approvalprep-letters.db', 'select count(*) from letters');
    if (before < 1) throw new TestError(`the letter is on screen but the database counts ${before}: the check cannot prove a delete`);
    c.ui.tab('☰ More');
    c.ui.tap('Delete all my letters');
    c.ui.tap('Yes, delete');
    waitScreen(c, 'Your letters have been deleted from this device.', 'the delete');
    c.sim.terminate(); c.sim.launch();
    waitScreen(c, HOME, 'Home after relaunch', 60_000);
    c.ui.tab('My letters');
    waitScreen(c, '+ Write a letter ›', 'My letters after relaunch');
    absent(c, /TEST Delete Me|Draft · Continue writing/, 'My letters after delete and relaunch');
    const after = c.sim.count('approvalprep-letters.db', 'select count(*) from letters');
    if (after !== 0) miss(c, `after delete and relaunch the app's database still holds ${after} letter(s)`);
    return `1 saved letter (database ${before}); deleted; after relaunch My letters is empty and the database holds 0`;
  } },

  /** tap-through letter-studio: the Studio lists every situation; the credit one opens the free dispute letter. */
  'studio-list': { min: 12, run(c) {
    open(c);
    c.ui.tap(HOME);
    waitScreen(c, 'What do you need to write?', 'the Letter Studio');
    for (const s of situations) want(c, s.label, `the Studio lists "${s.label}"`);
    c.ui.tap(situations.find(s => s.kind === 'dispute')!.label);
    waitScreen(c, `Question 1 of ${disputeQuestions.length}`, 'the Studio\'s dispute opens the free dispute letter');
    return `${situations.length} situations listed; the credit-report one opens the ${disputeQuestions.length}-question dispute letter`;
  } },

  /** Seeded paid Credit Letter Kit: unlocked kit screen (buy button gone, Write a kit letter shown), unlocked kit
   *  letters in Write a letter, Goodwill letter answered and rendered, real PDF on disk holding every answer, native
   *  iOS Share + Print sheets, and unlocked reminder switch on Mark as sent. */
  'paid-kit-export': { min: 24, run(c) {
    open(c, () => seedCreditKit(c));
    c.ui.tap(kitRow('Credit Letter Kit'));
    waitScreen(c, 'Your kit is on this device', 'Credit Letter Kit unlocked');
    want(c, 'Write a kit letter ›', 'Credit Letter Kit unlocked: Write a kit letter');
    want(c, 'Your files: the Credit Letter Kit', 'Credit Letter Kit unlocked: Your files');
    absent(c, /^(Get this kit, |Store price unavailable$)/, 'Credit Letter Kit unlocked: no buy button');
    absent(c, 'Four more letters, paid once', 'Credit Letter Kit unlocked: unpaid title gone');
    c.ui.tap('Write a kit letter ›');
    waitScreen(c, 'Which letter do you need?', 'Write a letter (unlocked)');
    const creditLetters = LETTERS.filter(l => l.access === 'kit');
    for (const l of creditLetters) want(c, new RegExp(`^${escapeRe(l.name)}, In your kit · `), `${l.name} unlocked`);
    const goodwill = SEEDED_CREDIT_KIT.letters.find(l => l.kind === 'goodwill')!;
    c.ui.tap(new RegExp(`^${escapeRe(goodwill.name)}, In your kit · `));
    waitScreen(c, `Question 1 of ${goodwill.questions.length}`, 'unlocked Goodwill letter');
    absent(c, /^See the Credit Letter Kit ›$/, 'unlocked Goodwill letter: not locked');
    goodwill.questions.forEach((q, i) => {
      waitScreen(c, `Question ${i + 1} of ${goodwill.questions.length}`, `Goodwill question ${i + 1}`);
      for (const f of q.fields) c.ui.type(f.label, PAID_KIT_ANSWERS[f.name as keyof typeof PAID_KIT_ANSWERS]);
      c.ui.tap(i < goodwill.questions.length - 1 ? 'Next question ›' : 'Read my draft ›');
    });
    waitScreen(c, 'Read it before you mail it', 'unlocked Goodwill draft');
    letterOnScreen(c, Object.values(PAID_KIT_ANSWERS), 'the paid kit draft');
    const t0 = Date.now();
    c.ui.tap('Save or share PDF ›'); shareSheet(c, 'paid kit "Save or share PDF"');
    const must = Object.fromEntries(goodwill.questions.flatMap(q => q.fields.map(f => [f.label, PAID_KIT_ANSWERS[f.name as keyof typeof PAID_KIT_ANSWERS]])));
    const pdf = pdfHolds(c, t0, must, 'the paid kit PDF');
    c.ui.tap('Print ›');
    if (!waitLines(c, 'print', l => distinct(l, PRINT_SHEET) >= 1, 30_000)) miss(c, 'paid kit "Print": no print sheet (OCR read none of its lines in 30 s)');
    else closeSheet(c, 'print', PRINT_SHEET);
    c.ui.tap('Mark as sent ›');
    waitScreen(c, 'When did you send it?', 'paid kit Mark as sent');
    want(c, /^Remind me to follow up/, 'paid kit Mark as sent: reminder switch unlocked');
    absent(c, /^Know when day 30 arrives/, 'paid kit Mark as sent: free upsell gone');
    const saved = c.sim.count('approvalprep-letters.db', 'select count(*) from letters');
    if (saved !== 1) miss(c, `paid kit draft: expected 1 saved letter in database, got ${saved}`);
    return `Credit Letter Kit unlocked (${creditLetters.length} letters); Goodwill letter built with all ${goodwill.questions.length} answers; PDF ${pdf}; share and print sheets shown; paid reminder switch unlocked`;
  } },
};

/** Which checks walk each journey of tap-through.json natively (tests/deviceGate.test.ts: every journey is here and
 *  every name is a check). The kit journeys' Buy and unlocked steps are not here: docs/device-gate.md, Not built. */
export const JOURNEYS: Record<string, string[]> = {
  'first-open': ['first-open'],
  'main-task': ['review-notes-free-letter'],
  'letter-studio': ['studio-list', ...situations.filter(x => x.kind !== 'dispute').map(x => `studio-${x.id}`)],
  ...Object.fromEntries(KIT_JOURNEYS.map(j => [j, j === 'credit-kit' ? ['kits-open-unpaid', 'paid-unreachable', 'paid-kit-export'] : ['kits-open-unpaid', 'paid-unreachable']])),
  'my-letters': ['review-notes-free-letter'],
  'settings-and-delete': ['settings-and-delete'],
};

/** One check per Studio situation: each question answered with her (marked TEST) details, the draft holds every
 *  answer as the shared letter builder writes it, the PDF holds them, and the draft is saved to My letters. */
for (const s of situations.filter(x => x.kind !== 'dispute')) {
  CHECKS[`studio-${s.id}`] = { min: s.fields.length * 2 + 8, run(c) {
    const answers = Object.fromEntries(s.fields.map(f => [f.name, `TEST ${f.name} ${s.id}`]));
    const expected = studioDraft(s.id, answers).text;
    const missingInBuilder = Object.values(answers).filter(v => !expected.includes(v));
    if (missingInBuilder.length) fail(`the shared letter builder drops ${missingInBuilder.join(', ')}`);
    open(c);
    c.ui.tap(HOME);
    waitScreen(c, 'What do you need to write?', 'the Letter Studio');
    c.ui.tap(s.label);
    s.fields.forEach((f, i) => {
      waitScreen(c, `Question ${i + 1} of ${s.fields.length}`, `${s.label}, question ${i + 1}`);
      c.ui.type(f.label, answers[f.name]!);
      c.ui.tap(i < s.fields.length - 1 ? 'Next question ›' : 'Read my draft ›');
    });
    waitScreen(c, 'Your first-pass draft', `${s.label}: the draft`);
    letterOnScreen(c, Object.values(answers), `${s.label}: the draft`);
    const t0 = Date.now();
    c.ui.tap('Save or share PDF ›'); shareSheet(c, `${s.label}: "Save or share PDF"`);
    const pdf = pdfHolds(c, t0, Object.fromEntries(s.fields.map(f => [f.label, answers[f.name]!])), `${s.label}: the PDF`);
    // The Studio saves the draft on its own once it is shown (studio.tsx: the button only shows while it is not
    // stored; gate run 46217106408 found it already saved), so Save is pressed only when it is offered.
    if (c.ui.anywhere('Save to My letters ›')) c.ui.tap('Save to My letters ›');
    waitScreen(c, '✓ Saved in My letters as a draft.', `${s.label}: saved to My letters`);
    const saved = c.sim.count('approvalprep-letters.db', 'select count(*) from letters');
    if (saved !== 1) miss(c, `${s.label}: the app says the draft is saved, but its database holds ${saved} letter(s) on a clean state`);
    c.ui.tap('Open My letters ›');
    waitScreen(c, /, Draft · Continue writing$/, `${s.label}: the draft listed in My letters`);
    return `${s.fields.length} answers typed; the draft and the PDF (${pdf}) hold all ${s.fields.length}; saved (database: 1 letter) and listed in My letters as a draft`;
  } };
}
