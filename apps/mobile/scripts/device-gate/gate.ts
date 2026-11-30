// Copied from: keepmyproof scripts/device-gate/gate.ts @ 50a866b. Changed: one build (no store/gate pair, no vault
// fixture), and Rule 0 on every pass: a check passes only with its minimum steps walked, a screen video and a final
// screenshot on disk.
// THE DEVICE GATE on an iOS Simulator (.github/workflows/device-gate.yml, docs/device-gate.md): runs checks of
// scripts/device-gate/checks.ts and writes <out>/checks.tsv (check, result, evidence) for result.mjs.
//   tsx scripts/device-gate/gate.ts --udid <udid> --app <ApprovalPrep.app> --out <dir> (--group <A-E> | --checks <a,b>) [--expect-fail]
// Each check runs on a clean app state of its own (the build installed once per boot, then wiped per try), with a screen video, the last screen tree, a screenshot and the
// device log saved per try under <out>/evidence/<check>/try-<n>/. Every check runs to its end whatever another did.
// Results: pass | fail | not-run. not-run = the harness or the Simulator could not do its part (never a pass).
// A failure is tried again on a clean state: failing twice is a SUSPECTED APP BUG (see decide()).
// --expect-fail (mutation proof, scripts/device-gate/mutations/): the app was broken on purpose for these checks, and
// the run exits 0 only if every one of them FAILS with no try passing (notCaught()), and names what its patch's
// "# names:" line says it must (the broken kit, link or answer by its visible title).
import { mkdirSync, readFileSync, writeFileSync, appendFileSync, readdirSync, statSync, copyFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { run, Sim } from './sim';
import { Ui, BLIND } from './ui';
import { CHECKS, coldBoot, settle, NotReady, type Ctx } from './checks';

export type Result = 'pass' | 'fail' | 'not-run';
export interface Attempt { result: Result; why: string }
/** What a check's tries add up to, or 'again' for one more try on a clean state.
 *  - a pass with no app failure before it: pass (a not-run before it was the harness, not the app);
 *  - an app failure: tried again; the same failure twice = fail, a SUSPECTED APP BUG; a pass after an app failure is
 *    still a fail (the app did the wrong thing once: unstable);
 *  - not-run: tried again, up to 3 tries; never a pass. */
export function decide(tries: Attempt[], max = 3): { result: Result | 'again'; why: string } {
  const fails = tries.filter(t => t.result === 'fail'), last = tries[tries.length - 1];
  if (!last) return { result: 'again', why: '' };
  if (last.result === 'pass') return fails.length
    ? { result: 'fail', why: `SUSPECTED APP BUG (unstable): failed on a clean state, then passed: ${fails.map(f => f.why).join(' | ')}` }
    : { result: 'pass', why: last.why };
  if (fails.length >= 2) return { result: 'fail', why: fails[0]!.why === fails[1]!.why
    ? `SUSPECTED APP BUG: failed twice the same way on a clean state: ${fails[0]!.why}`
    : `SUSPECTED APP BUG: failed twice on a clean state: ${fails.map(f => f.why).join(' | ')}` };
  if (tries.length >= max) return fails.length ? { result: 'fail', why: `failed once (${fails[0]!.why}); other tries not-run: ${tries.filter(t => t.result === 'not-run').map(t => t.why).join(' | ')}` }
    : { result: 'not-run', why: `test error on all ${tries.length} tries: ${tries.map(t => t.why).join(' | ')}` };
  return { result: 'again', why: '' };
}
/** One try of a check: its run, then every miss it noted on the way (Ctx.misses). Any miss is a fail with all of them
 *  in why, even when the walk later stopped on a test error: what the app got wrong was seen. */
export function attempt(run: () => string, misses: string[], log: (s: string) => void = () => {}): Attempt {
  let a: Attempt;
  try { a = { result: 'pass', why: run() }; }
  catch (e) {
    const err = e as Error & { kind?: string };
    a = { result: err.kind === 'app' ? 'fail' : 'not-run', why: `${err.kind === 'app' ? '' : 'test error: '}${err.message}` };
    if (!err.kind) log(String(err.stack));
  }
  if (!misses.length) return a;
  const all = `${misses.length} miss${misses.length > 1 ? 'es' : ''}: ${misses.join(' · ')}`;
  return { result: 'fail', why: a.result === 'pass' ? all : `${all}; then ${a.why}` };
}
/** Mutation proof for one check: caught only when its verdict is fail AND no try of it passed (a broken app that got
 *  through once was not caught), and its verdict names each of `names` (what the patch broke, as a person reads it).
 *  Returns why it was NOT caught, or '' when it was. */
export function notCaught(tries: Attempt[], final: { result: Result; why: string }, names: string[] = []): string {
  if (final.result !== 'fail') return final.result;
  const passed = tries.filter(t => t.result === 'pass').length;
  if (passed) return `${passed} of ${tries.length} tries passed`;
  const unnamed = names.filter(n => !final.why.includes(n));
  return unnamed.length ? `failed without naming ${unnamed.map(n => `"${n}"`).join(', ')}` : '';
}
/** The "# names:" line (" | " between names) of the patch a mutation app was built from (apps/mut-<patch>/…app). */
export function patchNames(app: string, dir = join(__dirname, 'mutations')): string[] {
  const m = /(?:^|\/)mut-([^/]+)\/[^/]+\.app\/?$/.exec(app), f = m ? join(dir, `${m[1]}.patch`) : '';
  if (!f || !existsSync(f)) return [];
  return (/^# names: (.+)$/m.exec(readFileSync(f, 'utf8'))?.[1] ?? '').split(' | ').map(x => x.trim()).filter(Boolean);
}
/** Rule 0 on a pass: the journey was walked (steps) and its evidence is on disk; otherwise the try is not-run. */
export function evidenced(a: Attempt, steps: number, min: number, files: Record<string, number>): Attempt {
  if (a.result !== 'pass') return a;
  if (steps < min) return { result: 'not-run', why: `Rule 0: the check passed after ${steps} steps, under its minimum of ${min}: it did not walk the journey` };
  const missing = Object.entries(files).filter(([, size]) => !(size > 0)).map(([f]) => f);
  if (missing.length) return { result: 'not-run', why: `Rule 0: no evidence on disk (${missing.join(', ')})` };
  return a;
}
const size = (f: string) => { try { return statSync(f).size; } catch { return 0; } };

function main() {
  const arg = (n: string) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
  const out = resolve(arg('--out') ?? 'gate-out'), udid = arg('--udid'), app = arg('--app');
  if (!udid || !app) { console.log('NAMED STOP [GATE_USAGE] --udid and --app are needed'); process.exit(2); }
  const groups = JSON.parse(readFileSync(join(__dirname, 'groups.json'), 'utf8')) as Record<string, string[]>;
  const names = arg('--checks')?.split(',') ?? groups[arg('--group') ?? ''] ?? [];
  const unknown = names.filter(n => !CHECKS[n]);
  if (!names.length || unknown.length) { console.log(`NAMED STOP [GATE_UNKNOWN_CHECK] ${unknown.join(', ') || 'no check named'}`); process.exit(2); }
  mkdirSync(out, { recursive: true });
  const logFile = join(out, 'gate.log'), tsv = join(out, 'checks.tsv'); writeFileSync(tsv, '');
  const log = (s: string) => { const line = `${new Date().toISOString().slice(11, 19)} ${s}`; console.log(line); appendFileSync(logFile, line + '\n'); };
  if (run('xcrun', ['simctl', 'list', 'devices', udid]).out.indexOf('Booted') < 0) { console.log(`NAMED STOP [GATE_NO_SIMULATOR] ${udid} is not a booted Simulator`); process.exit(2); }
  // Vision OCR (system sheets) and PDFKit (the letter PDFs), compiled once. Not built = every check that needs one is
  // not-run (run() fails on a missing binary), never a pass.
  const ocr = join(out, 'ocr'), pdftext = join(out, 'pdftext');
  for (const [src, bin] of [['ocr.swift', ocr], ['pdftext.swift', pdftext]] as const) {
    const built = run('swiftc', ['-O', join(__dirname, src), '-o', bin], { timeout: 300_000 });
    if (built.status !== 0) log(`${src} did not build: ${built.err.slice(0, 300)}`);
  }
  const sim = new Sim(udid, log);
  (async () => {
    const final: Record<string, { result: Result; why: string }> = {}, allTries: Record<string, Attempt[]> = {};
    // The build's one install and the ready signal (checks.ts settle): no check is judged on a Simulator still
    // re-registering the app. Never settled = NAMED STOP, the run judged nothing (fail closed).
    const warm = () => { const work = join(out, 'evidence', '_warm-up'); mkdirSync(work, { recursive: true });
      const ctx: Ctx = { sim, ui: new Ui(sim, join(work, 'flows'), log), app: resolve(app), work, log, ocr, pdftext, misses: [] };
      try { log(settle(ctx)); }
      catch (e) { if (!(e instanceof NotReady)) throw e; console.log(e.message); appendFileSync(logFile, e.message + '\n'); process.exit(2); } };
    warm();
    for (const name of names) {
      const tries: Attempt[] = [];
      let d = decide(tries);
      while (d.result === 'again') {
        const n = tries.length + 1, work = join(out, 'evidence', name, `try-${n}`); mkdirSync(work, { recursive: true });
        log(`── ${name}, try ${n}`);
        const ui = new Ui(sim, join(work, 'flows'), log);
        const video = sim.record(join(work, 'screen.mp4')), started = Date.now();
        const ctx: Ctx = { sim, ui, app: resolve(app), work, log, ocr, pdftext, misses: [] };
        let a = attempt(() => CHECKS[name]!.run(ctx), ctx.misses, log);
        ui.saveTree(join(work, 'final-tree.json')); sim.screenshot(join(work, 'final.png'));
        // A crash of the app during the try is an app failure, whatever the check was doing.
        sim.deviceLog(join(work, 'device.log'), Math.ceil((Date.now() - started) / 1000) + 5);
        const crashes = crashReports(started);
        crashes.forEach((f, k) => copyFileSync(f, join(work, `crash-${k + 1}.ips`)));
        if (crashes.length) { const head = crashSummary(crashes[0]!); log(`the app crashed: ${head}`); if (a.result !== 'fail') a = { result: 'fail', why: `the app crashed (crash-1.ips): ${head}; the check had said: ${a.why}` }; }
        await video.stop();
        a = evidenced(a, ui.steps, CHECKS[name]!.min, { 'screen.mp4': size(join(work, 'screen.mp4')), 'final.png': size(join(work, 'final.png')) });
        log(`${name}, try ${n}: ${a.result} (${ui.steps} steps) — ${a.why}`);
        tries.push(a); d = decide(tries);
        if (d.result === 'again' && a.why.includes(BLIND)) { sim.reboot(); coldBoot(); warm(); }
      }
      allTries[name] = tries;
      final[name] = { result: d.result as Result, why: `${d.why} (tries: ${tries.map(t => t.result).join(', ')}; evidence/${name}/)` };
      appendFileSync(tsv, `${name}\t${final[name]!.result}\t${final[name]!.why.replace(/[\t\n]/g, ' ')}\n`);
    }
    for (const [name, r] of Object.entries(final)) console.log(`${r.result.padEnd(7)} ${name}: ${r.why}`);
    if (process.argv.includes('--expect-fail')) {
      const must = patchNames(resolve(app));
      const notRed = Object.entries(final).map(([n, r]) => [n, notCaught(allTries[n]!, r, must)] as const).filter(([, why]) => why);
      console.log(notRed.length ? `MUTATION NOT CAUGHT: ${notRed.map(([n, why]) => `${n} ${why}`).join(', ')}`
        : `MUTATION CAUGHT: ${names.join(', ')} failed, no try passing${must.length ? `, naming ${must.join(', ')}` : ''}`);
      process.exit(notRed.length ? 1 : 0);
    }
    process.exit(Object.values(final).every(r => r.result === 'pass') ? 0 : 1);
  })().catch(e => { console.log(`NAMED STOP [GATE_CRASHED] ${(e as Error).stack}`); process.exit(2); });
}
/** ApprovalPrep crash reports macOS wrote for the Simulator since `since` (~/Library/Logs/DiagnosticReports). */
export function crashReports(since: number, dir = join(homedir(), 'Library', 'Logs', 'DiagnosticReports')): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => /^ApprovalPrep.*\.(ips|crash)$/i.test(f)).map(f => join(dir, f)).filter(f => statSync(f).mtimeMs >= since - 1000);
}
/** One line from a crash report: the exception and the first frames of the crashed thread. */
export function crashSummary(file: string): string {
  const raw = readFileSync(file, 'utf8'), nl = raw.indexOf('\n');
  try {
    const b = JSON.parse(raw.slice(nl + 1)) as { exception?: { type?: string; signal?: string }; asi?: Record<string, string[]>; termination?: { indicator?: string };
      faultingThread?: number; threads?: { frames?: { symbol?: string; imageIndex?: number }[] }[]; usedImages?: { name?: string }[] };
    const fr = (b.threads?.[b.faultingThread ?? 0]?.frames ?? []).slice(0, 6).map(f => f.symbol ?? b.usedImages?.[f.imageIndex ?? -1]?.name ?? '?');
    return [b.exception?.type, b.exception?.signal, b.termination?.indicator, Object.values(b.asi ?? {}).flat().join(' ').slice(0, 300), fr.join(' < ')].filter(Boolean).join(' | ');
  } catch { return raw.slice(0, 300).replace(/\s+/g, ' '); }
}
if (process.argv[1]?.endsWith('gate.ts')) main();
