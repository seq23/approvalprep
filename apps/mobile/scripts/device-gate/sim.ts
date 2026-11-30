// Copied from: keepmyproof scripts/device-gate/sim.ts @ 50a866b (Face ID, the Keychain and the vault seam dropped;
// the app's databases, its PDF folder and deep links added).
// THE DEVICE GATE's Simulator hands (scripts/device-gate/gate.ts): install, wipe, the app's container, links, video.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const BID = 'com.approvalprep.app';
/** The folders of the app's data container it writes in (the container's own metadata file at its top stays). */
export const DATA = ['Documents', 'Library', 'tmp'];
export const PROCESS = 'ApprovalPrep';
/** A harness or system problem (a tap that cannot be made clear, a Simulator that does not answer): the check is
 *  not-run with this reason, never passed and never called an app failure. */
export class TestError extends Error { readonly kind = 'test'; }
/** The app did the wrong thing: the check fails. */
export class AppFail extends Error { readonly kind = 'app'; }

export function run(cmd: string, args: string[], { timeout = 120_000, input }: { timeout?: number; input?: string } = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout, input, maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status ?? -1, out: r.stdout ?? '', err: (r.stderr ?? '') + (r.error ? String(r.error) : '') };
}
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
export const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Every file under `dir` (depth-first), for finding the app's databases and PDFs inside its container. */
export function filesUnder(dir: string, depth = 6): string[] {
  if (!existsSync(dir) || depth < 0) return [];
  const out: string[] = [];
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    try { if (statSync(p).isDirectory()) out.push(...filesUnder(p, depth - 1)); else out.push(p); } catch { /* gone while reading */ }
  }
  return out;
}

export class Sim {
  constructor(readonly udid: string, private log: (s: string) => void = () => {}) {}
  simctl(args: string[], ok = true, timeout = 120_000) {
    const r = run('xcrun', ['simctl', ...args], { timeout });
    if (ok && r.status !== 0) throw new TestError(`simctl ${args[0]} failed (${r.status}): ${(r.err || r.out).trim().slice(0, 300)}`);
    return r;
  }
  terminate() { this.simctl(['terminate', this.udid, BID], false); }
  /** Shut the Simulator down and boot it again (apps, their data and settings stay). AXe's view of the app can go
   *  blank for the rest of a run (keepmyproof gate run 46188281479). */
  reboot() {
    this.log('rebooting the Simulator (AXe saw nothing on screen)');
    this.simctl(['shutdown', this.udid], false); this.simctl(['boot', this.udid]); this.simctl(['bootstatus', this.udid, '-b'], true, 300_000);
  }
  launch() { this.simctl(['launch', this.udid, BID]); }
  /** The build installed from nothing: the app deleted (its letters, kits and PDFs with it), then installed. Made ONCE
   *  per Simulator boot (checks.ts settle): every uninstall sets iOS's daemons re-registering the app for a minute or
   *  more (tccd, appprotectiond, linkd, storekitd), and a check walked inside that storm was judged on the host, not
   *  the app (gate run 46375413631: the Home tap reached the app at 08:11:05 and the Studio drew at 08:12:17, while
   *  storekitd was still handling the install; the same tap drew in 0.23 s on try 3). */
  freshInstall(app: string) {
    this.terminate(); this.simctl(['uninstall', this.udid, BID], false);
    this.install(app);
  }
  /** A clean app state for one check, without reinstalling: the app closed, every file it wrote deleted (its letters
   *  database under Documents/SQLite, its PDFs under Library/Caches, its settings and caches under Library, tmp), and
   *  its privacy answers reset: what an uninstall removes, without the install storm (see freshInstall). Folders stay,
   *  as a fresh install has them. A file left behind is a TestError: a check never starts on a state it cannot prove. */
  cleanState() {
    this.terminate();
    const c = this.container(), wiped = () => DATA.flatMap(d => filesUnder(join(c, d), 32));
    for (const f of wiped()) { try { rmSync(f, { force: true }); } catch { /* proven below */ } }
    const left = wiped();
    if (left.length) throw new TestError(`the app's data could not be wiped: ${left.length} file(s) left, first ${left[0]}`);
    this.simctl(['privacy', this.udid, 'reset', 'all', BID]);
  }
  install(app: string) { if (!existsSync(app)) throw new TestError(`no app at ${app}`); this.simctl(['install', this.udid, app]); }
  /** A link into the app, as a person's tap on an approvalprep:// link would open it. */
  openUrl(url: string) { this.simctl(['openurl', this.udid, url]); }
  container(): string {
    const r = this.simctl(['get_app_container', this.udid, BID, 'data']);
    const c = r.out.trim(); if (!c || !existsSync(c)) throw new TestError('the app has no data container');
    return c;
  }
  /** The app's own SQLite file by name (expo-sqlite keeps it under Documents/SQLite), or null when it was never made. */
  database(name: string): string | null { return filesUnder(this.container()).find(f => f.endsWith(`/${name}`)) ?? null; }
  /** One number from the app's database, read on the host with the system sqlite3 (WAL included). */
  count(name: string, sql: string): number {
    const db = this.database(name);
    if (!db) throw new TestError(`no ${name} in the app's container`);
    const r = run('sqlite3', ['-readonly', db, sql]);
    const n = Number(r.out.trim());
    if (r.status !== 0 || !Number.isInteger(n)) throw new TestError(`sqlite3 could not read ${name}: ${(r.err || r.out).trim().slice(0, 200)}`);
    return n;
  }
  /** The PDFs the app wrote since `since` (src/letterExport.ts names each after its letter, under Library/Caches/letters). */
  pdfsSince(since: number): string[] {
    return filesUnder(this.container()).filter(f => f.toLowerCase().endsWith('.pdf')).filter(f => statSync(f).mtimeMs >= since - 1000);
  }
  /** The Simulator's unified log for the last `secs` seconds about the app, written to `file`; never fails the try. */
  deviceLog(file: string, secs: number) {
    const r = spawnSync('xcrun', ['simctl', 'spawn', this.udid, 'log', 'show', '--style', 'compact', '--last', `${secs}s`, '--predicate',
      `process == "${PROCESS}" OR eventMessage CONTAINS[c] "${BID}"`],
      { encoding: 'utf8', timeout: 120_000, maxBuffer: 64 * 1024 * 1024 });
    try { writeFileSync(file, (r.stdout || '') + (r.stderr ? `\n[stderr] ${r.stderr}` : '')); } catch { /* evidence only */ }
  }
  /** Evidence only, never judged: every thread's stack of the app for 3 s (macOS `sample`; a Simulator app is a Mac
   *  process). Taken when a wait runs long, so a stall names the call it is stuck in. */
  sampleApp(file: string) {
    const pid = run('pgrep', ['-n', '-f', `${PROCESS}.app/${PROCESS}`]).out.trim().split('\n')[0];
    if (!pid) { writeFileSync(file, 'no app process to sample'); return; }
    // One plain try with a short limit: the runner owns the Simulator's processes, and `sudo` only ever timed out
    // (gate run 46288678190, "spawnSync sudo ETIMEDOUT"), so it is never tried.
    const r = run('sample', [pid, '2', '-mayDie', '-file', file], { timeout: 15_000 });
    if (r.status !== 0) writeFileSync(file, `sample of ${pid} failed (${r.status}): ${(r.err || r.out).slice(-300)}`);
  }
  screenshot(file: string) { this.simctl(['io', this.udid, 'screenshot', file], false); }
  /** Screen video of one check attempt; stop() finishes the file. */
  record(file: string): { stop(): Promise<void> } {
    const p: ChildProcess = spawn('xcrun', ['simctl', 'io', this.udid, 'recordVideo', '--codec=h264', '--force', file], { stdio: 'ignore' });
    return { stop: async () => {
      if (p.exitCode !== null) return;
      p.kill('SIGINT');
      await Promise.race([new Promise(r => p.once('exit', r)), sleep(15_000)]);
      if (p.exitCode === null) { p.kill('SIGKILL'); this.log(`video ${file}: recorder did not finish in 15 s`); }
    } };
  }
}
