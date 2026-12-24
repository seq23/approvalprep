// THE STORE SCREENS: ApprovalPrep's real iPhone app (Release, iOS Simulator, built by .github/workflows/store-shots.yml
// with EXPO_PUBLIC_AP_PREVIEW=1 so "Preview only: load sample letters and kits" exists; a store build refuses that
// flag, scripts/release-gate.mjs), walked with the device gate's hands (../device-gate/sim.ts, ui.ts) to every screen
// the store screenshots can use. Each screen is saved as <name>.png at the Simulator's own size plus <name>.txt (what
// the screen says), so the pick and the composer (compose.mjs) read words, never guess.
// Every value typed is invented: no real person, address or account.
//   npx tsx scripts/store-shots/capture.ts --udid <booted iPhone> --app <ApprovalPrep.app> --out <dir>
import { mkdirSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Sim, run, pause, Ui, find, region, norm, type El, type Match } from '@seq23/device-gate';

const { values: a } = parseArgs({ options: { udid: { type: 'string' }, app: { type: 'string' }, out: { type: 'string' } } });
if (!a.udid || !a.app || !a.out) { console.error('usage: capture.ts --udid <udid> --app <ApprovalPrep.app> --out <dir>'); process.exit(2); }
const out = resolve(a.out); mkdirSync(out, { recursive: true });
const log = (s: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${s}`);
const sim = new Sim(a.udid, { bundleId: 'com.approvalprep.app', process: 'ApprovalPrep' }, log);
const ui = new Ui(sim, join(out, '.flows'), log);
const app = resolve(a.app);
const HOME = 'Open the free Letter Studio ›';

// A clean status bar, as Apple's own marketing shots show it.
run('xcrun', ['simctl', 'status_bar', a.udid, 'override', '--time', '9:41', '--dataNetwork', 'wifi', '--wifiMode', 'active',
  '--wifiBars', '3', '--cellularMode', 'active', '--cellularBars', '4', '--batteryState', 'charged', '--batteryLevel', '100', '--operatorName', '']);

const wanted: string[] = []; const got: string[] = []; const missed: string[] = [];
function snap(name: string) {
  wanted.push(name);
  pause(1800);
  const f = join(out, `${name}.png`);
  sim.screenshot(f);
  let words = '';
  try { words = ui.tree().filter(e => e.text).map(e => `${e.type}: ${norm(e.text)}${e.value ? ` = ${norm(e.value)}` : ''}`).join('\n'); } catch (e) { words = `(screen not read: ${(e as Error).message})`; }
  writeFileSync(join(out, `${name}.txt`), words + '\n');
  if (existsSync(f) && statSync(f).size > 20_000) { got.push(name); log(`SHOT ${name}`); } else { missed.push(`${name}: no screenshot`); log(`MISSING ${name}`); }
}
const see = (m: Match, ms = 30_000) => ui.waitFor(els => find(els, m), ms, String(m));
/** Scrolls until `m` sits about `top` points below the top of the page's scroll area. */
function scrollTo(m: Match, top = 24) {
  const el = ui.seek(m); if (!el) throw Error(`not on the page: ${String(m)}`);
  for (let k = 0; k < 4; k++) {
    const els = ui.tree(), e = find(els, m), view = region(els);
    if (!e) return;
    const dy = e.box.y1 - (view.y1 + top);
    if (Math.abs(dy) < 30) return;
    const span = Math.min(Math.abs(dy), (view.y2 - view.y1) * 0.8), x = view.x1 + 8, mid = (view.y1 + view.y2) / 2;
    ui.swipeRaw(x, mid + Math.sign(dy) * span / 2, mid - Math.sign(dy) * span / 2, 1.6);
  }
}
function open() {
  sim.freshInstall(app); sim.launch();
  see(HOME, 120_000);
}
function session(name: string, walk: () => void) {
  log(`── ${name}`);
  try { walk(); } catch (e) { missed.push(`${name} stopped: ${(e as Error).message.slice(0, 300)}`); log(`STOPPED ${name}: ${(e as Error).message}`); }
  finally { sim.terminate(); }
}
/** Types an answer; one retry when a loaded CI Simulator garbles the box (run 46328524510: "...May 2026paid off"). */
const fill = (label: Match, text: string) => { try { ui.type(label, text); } catch (e) { log(`retry typing into ${String(label)}: ${(e as Error).message.slice(0, 160)}`); ui.type(label, text); } };
const next = () => ui.tap('Next question ›');

const ME = { name: 'Jordan Avery', address: '12 Elm Street, Springfield, IL 62701' };

// ── A: the free credit bureau dispute letter, start to print ──────────────────────────────────────────────────────
session('free dispute letter', () => {
  open();
  snap('home-first-open');
  ui.tab('Write a letter'); see('Which letter do you need?'); snap('write-a-letter');
  ui.tab('Home'); see(HOME);
  ui.tap('Thinking of paying a credit repair company?'); see(/^Before you pay a credit repair company$/); snap('ftc-sheet');
  // The sheet's own button sits below the fold of a sheet that does not scroll on CI (run 46328524510): close it and
  // start the same letter from Home.
  ui.tap('✕ Close'); see(HOME);
  ui.tap('Free credit bureau dispute letter ›'); see(/^Question 1 of 7/);
  fill('Your full name', ME.name); fill('Your mailing address', ME.address); snap('dispute-q1');
  next(); see(/^Question 2 of 7/);
  fill('Date of birth (optional)', 'March 14, 1990'); fill(/^Last 4 digits of your Social Security number/, '7364');
  next(); see(/^Question 3 of 7/);
  ui.tap('Equifax'); snap('dispute-q3-bureau');
  next(); see(/^Question 4 of 7/);
  fill('Company name and last four account digits', 'Credit card ending in 4821'); snap('dispute-q4-account');
  next(); see(/^Question 5 of 7/);
  fill('The entry you believe is wrong', 'Reported 30 days late in March 2026'); snap('dispute-q5-shows');
  next(); see(/^Question 6 of 7/);
  fill('The true facts, in your own words', 'I paid on March 2, 2026, before the due date. My bank statement shows the payment.'); snap('dispute-q6-why');
  next(); see(/^Question 7 of 7/);
  fill('Copies, never originals (optional)', 'My March 2026 bank statement and a copy of my ID'); snap('dispute-q7-proof');
  ui.tap('Read my draft ›'); see('Read it before you mail it', 60_000);
  // The letter is one block of text, so it cannot be scrolled to by its words (run 46332837950); the draft's first
  // screen already shows it from the address down.
  snap('dispute-draft-top');
  scrollTo('Save or share PDF ›', 300); snap('dispute-draft-actions');
  ui.tap('Print ›'); pause(9000); snap('dispute-print-sheet');
  sim.terminate(); sim.launch(); see(HOME, 60_000);
  ui.tab('My letters'); pause(2500); snap('my-letters-free');
});

// ── B: the Letter Studio, a rental application letter ─────────────────────────────────────────────────────────────
session('letter studio', () => {
  open();
  ui.tap(HOME); see('What do you need to write?'); snap('studio-list');
  ui.tap('Rental application');
  const answers: [Match, string][] = [
    ['Your full name', ME.name], ['Your mailing address', ME.address], ['Phone or email', '(555) 014-2290'],
    ['Who is the letter for?', 'Oak Park Apartments leasing office'], ['Property or unit you are applying for', 'Unit 4B, 220 Oak Park Lane'],
    ['When did it happen?', 'March to May 2025'],
    ['What should the landlord know?', 'I was between jobs for ten weeks and paid two months of rent late. Both were paid in full by June 2025.'],
    ['What is different now?', 'I have worked full time since June 2025, and my rent has been paid on time every month since.'],
    ['What can you offer?', 'Two months of rent as a deposit and a reference from my current landlord'],
    ['What are you sending with it?', 'Pay stubs from the last three months and my landlord reference'],
  ];
  answers.forEach(([label, text], i) => {
    see(new RegExp(`^Question ${i + 1} of ${answers.length}`));
    fill(label, text);
    if (i === 6) snap('rental-q7-landlord');
    if (i === 7) snap('rental-q8-now');
    ui.tap(i < answers.length - 1 ? 'Next question ›' : 'Read my draft ›');
  });
  // The draft's first screen already shows the letter from the top (the letter is one block, so it cannot be scrolled
  // to by its words: run 46328524510).
  see('Your first-pass draft', 60_000); snap('rental-draft-top');
});

// ── C: the sample letters and the pretend kits (preview build only): what the Credit Letter Kit adds ─────────────
session('kit and sample letters', () => {
  open();
  ui.tap(/^Credit Letter Kit · /); see('Restore purchase'); snap('kit-credit-unpaid');
  scrollTo(/Letters in this kit|What you get|Letters/, 40); snap('kit-credit-unpaid-more');
  ui.tab('Home'); see(HOME);
  scrollTo('Kits for what comes next, paid once', 40); snap('home-kits');
  ui.tap('Preview only: load sample letters and kits ›');
  pause(4000); snap('my-letters-kit');
  ui.tab('Home'); see(HOME); snap('home-returning');
  ui.tab('My letters'); pause(2000);
  const rows = ui.tree().filter((e: El) => /Sent · |Answered|answer/i.test(e.text));
  log(`my-letters rows: ${rows.map(r => r.text).join(' | ').slice(0, 400)}`);
  const sent = rows.find(r => /4821/.test(r.text)) ?? rows[0];
  if (sent) { ui.tapPoint(Math.round((sent.box.x1 + sent.box.x2) / 2), Math.round((sent.box.y1 + sent.box.y2) / 2)); pause(2500); snap('my-letters-sent-detail'); }
  if (ui.anywhere('Record or change answer ›')) { ui.tap('Record or change answer ›'); pause(2500); snap('answer-record'); }
  ui.tab('☰ More'); pause(2000); snap('more');
  ui.tab('Home'); see(HOME);
  ui.tap(/^Credit Letter Kit · /); pause(3000); snap('kit-credit-owned');
  // Mark as sent with the kit: the day count and the reminder.
  ui.tab('Home'); see(HOME);
  ui.tap('Free credit bureau dispute letter ›'); see(/^Question 1 of 7/);
  fill('Your full name', ME.name); fill('Your mailing address', ME.address);
  // Each question is waited for before typing: typing into a question still sliding in mixed two answers in one box
  // (run 46332837950: "Reported 60 days late in May 2026paid off").
  next(); see(/^Question 2 of 7/); next(); see(/^Question 3 of 7/); ui.tap('TransUnion'); next(); see(/^Question 4 of 7/);
  fill('Company name and last four account digits', 'Store card ending in 0937');
  next(); see(/^Question 5 of 7/); fill('The entry you believe is wrong', 'Reported 60 days late in May 2026');
  next(); see(/^Question 6 of 7/); fill('The true facts, in your own words', 'This account was paid in full in April 2026.');
  next(); see(/^Question 7 of 7/); ui.tap('Read my draft ›'); see('Read it before you mail it', 60_000);
  ui.tap('Mark as sent ›'); see('When did you send it?'); snap('mark-sent-kit');
  scrollTo(/^Remind me|Answer date/, 120); snap('mark-sent-kit-reminder');
});

const report = { device: run('xcrun', ['simctl', 'list', 'devices', a.udid]).out.match(/^\s*(.+?) \(/m)?.[1] ?? '', wanted: wanted.length, got, missed };
writeFileSync(join(out, 'capture.json'), JSON.stringify(report, null, 2));
log(`captured ${got.length}/${wanted.length}${missed.length ? `; MISSED: ${missed.join(' · ')}` : ''}`);
// Rule 0: a run that saved no screen, or lost one it walked to, is a failure, never a quiet success.
process.exit(got.length && !missed.length ? 0 : 1);
