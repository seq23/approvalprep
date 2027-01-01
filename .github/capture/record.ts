// TEMPORARY, never merged: records the App Review walk on an iPad Simulator. Notes sections 1 and 7, in this order:
// the free dispute letter, saved as a PDF to Files; More > website order refused; the Letter of Explanation Kit up to
// Apple's sign-in box (last, so the recording ends there, as section 1 says). Made-up details only.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Ui, find, center, type El, type Match } from '../../gate/src/ui';
import { run, pause, type Sim } from '../../gate/src/sim';

const udid = process.env.SIM_UDID!;
const OUT = 'out';
mkdirSync(OUT, { recursive: true });
const log = (s: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${s}`);
const ui = new Ui({ udid } as unknown as Sim, OUT, log, { tabs: ['Home', 'Write a letter', 'My letters', '☰ More'], header: /^(←\s*)?Back$/ });

let n = 0;
function shot(name: string): string {
  const png = `${OUT}/${String(++n).padStart(3, '0')}-${name}.png`;
  run('xcrun', ['simctl', 'io', udid, 'screenshot', png]);
  return png;
}
// The app is iPhone-only, so on an iPad it runs in a compatibility window: AXe reports frames in the app's own points,
// while taps, drags and screenshots are in screen points. fit maps app to screen (1 and 0 on an iPhone).
const fit = { s: 1, ox: 0, W: 0, H: 0 };
function fitWindow() {
  const png = readFileSync(shot('fit'));
  fit.W = png.readUInt32BE(16) / 2; fit.H = png.readUInt32BE(20) / 2; // both simulators used are @2x
  const app = ui.tree()[0]!.box;
  fit.s = fit.H / (app.y2 - app.y1);
  fit.ox = (fit.W - (app.x2 - app.x1) * fit.s) / 2;
  log(`screen ${fit.W}x${fit.H}, app ${app.x2 - app.x1}x${app.y2 - app.y1}, scale ${fit.s.toFixed(3)}, left ${fit.ox.toFixed(1)}`);
}
// Every coordinate the shared driver sends goes through its act(); map them there.
const driver = ui as unknown as { act(name: string, args: string[]): void };
const send = driver.act.bind(ui);
driver.act = (name, args) => send(name, args.map((v, i) => {
  const flag = args[i - 1] ?? '';
  if (/^--?(start-|end-)?x$/.test(flag)) return String(Math.round(fit.ox + Number(v) * fit.s));
  if (/^--?(start-|end-)?y$/.test(flag)) return String(Math.round(Number(v) * fit.s));
  return v;
}));
// In the compatibility window a closed keyboard leaves an empty container on screen (run 53159397833: every key at
// y=667, one unlabelled box at y=407), which the driver reads as "still open". A keyboard with no labelled key on
// screen is closed.
const tree = ui.tree.bind(ui);
ui.tree = () => {
  const els = tree(), bottom = els[0]!.box.y2;
  const onScreen = (e: El) => e.type === 'Keyboard' && e.box.y1 < bottom - 1;
  return els.some(e => onScreen(e) && e.text) ? els : els.filter(e => !onScreen(e));
};
/** A finger-length touch at a screen point (what OCR reads), with no mapping. */
function screenTouch(x: number, y: number, name: string) {
  const r = run('axe', ['touch', '-x', String(x), '-y', String(y), '--down', '--up', '--delay', '0.15', '--udid', udid]);
  if (r.status !== 0) throw new Error(`touch ${name} failed: ${r.err.slice(0, 200)}`);
  pause(900);
}
interface Line { x: number; y: number; text: string }
/** The whole screen read by OCR (system sheets are another process: AXe does not see them). */
function ocr(name: string): Line[] {
  const r = run('./ocr', ['--boxes', shot(name)], { timeout: 90_000 });
  if (r.status !== 0) throw new Error(`OCR failed: ${r.err.slice(0, 200)}`);
  const { W, H } = fit;
  const lines = r.out.split('\n').filter(Boolean).map(l => {
    const [b, text = ''] = l.split('\t');
    const [x, y, w, h] = b!.split(' ').map(Number) as [number, number, number, number];
    return { x: Math.round((x + w / 2) * W), y: Math.round((y + h / 2) * H), text: text.trim() };
  });
  writeFileSync(`${OUT}/${String(n).padStart(3, '0')}-${name}.txt`, lines.map(l => `${l.x},${l.y}\t${l.text}`).join('\n'));
  return lines;
}
function waitOcr(re: RegExp, ms: number, name: string): Line | undefined {
  const end = Date.now() + ms;
  for (;;) {
    const hit = ocr(name).find(l => re.test(l.text));
    if (hit || Date.now() > end) return hit;
    pause(1000);
  }
}
const see = (m: Match, ms = 40_000): El => ui.waitFor(els => find(els, m), ms, String(m))!;

function walk() {
  see('Free credit bureau dispute letter ›', 90_000); fitWindow(); pause(3000); shot('home');
  ui.seek(/^Complete ApprovalPrep Bundle · /); pause(3000); shot('home-kits');
  ui.tap('Free credit bureau dispute letter ›');

  see('Who is sending this letter?'); pause(800);
  ui.type('Your full name', 'Jordan Sample');
  ui.type('Your mailing address', '100 Main Street, Springfield, IL 62701');
  ui.tap('Next question ›');
  see('Help the bureau find your file'); pause(1500); ui.tap('Next question ›');
  see('Which bureau shows the error?'); pause(800); ui.tap('Equifax'); pause(800); ui.tap('Next question ›');
  see('Which account is wrong?'); ui.type('Company name and last four account digits', 'Sample Bank card ending 1234'); ui.tap('Next question ›');
  see('What does your report say?'); ui.type('The entry you believe is wrong', 'A late payment in March'); ui.tap('Next question ›');
  see('Why is that wrong?'); ui.type('The true facts, in your own words', 'I paid on time. My bank statement shows it.'); ui.tap('Next question ›');
  see('What proof are you enclosing?'); pause(1500); ui.tap('Read my draft ›');

  see('Save or share PDF ›', 60_000); pause(4000); shot('letter');
  ui.tap('Save or share PDF ›');
  let save = waitOcr(/^Save to Files$/, 100_000, 'share');
  if (!save) throw new Error('no "Save to Files" on the share sheet');
  pause(3000);
  screenTouch(save.x, save.y, 'save-to-files');
  const confirm = waitOcr(/^Save$/, 45_000, 'files');
  if (!confirm) throw new Error('no "Save" in the Files picker');
  pause(3000);
  screenTouch(confirm.x, confirm.y, 'save');
  pause(5000);
  const after = ocr('after-save');
  const no = after.find(l => l.text === 'Not Now');
  if (no) screenTouch(no.x, no.y, 'not-now');
  if (after.some(l => /^(Save to Files|Save)$/.test(l.text))) throw new Error('a sheet is still open after Save');
  const saved = run('find', [`${process.env.HOME}/Library/Developer/CoreSimulator/Devices/${udid}/data/Containers/Shared/AppGroup`, '-path', '*File Provider Storage*', '-name', '*.pdf']);
  log(`PDF saved in Files: ${saved.out.trim().split('/').pop() || 'NONE'}`);
  if (!saved.out.trim()) throw new Error('no PDF in Files after Save');
  see('Save or share PDF ›'); pause(2000); shot('saved');

  // Section 7: More > "Bought on approvalprep.com?", any text, "Open my website kit": refused, nothing unlocks.
  ui.tab('☰ More'); see('About ApprovalPrep'); pause(2500);
  ui.type('Your order link', 'my order from last spring');
  ui.tap('Open my website kit ›');
  see(/^That does not look like an ApprovalPrep order link/);
  ui.seek(/^That does not look like an ApprovalPrep order link/); pause(5000); shot('refused');

  // The Letter of Explanation Kit, up to Apple's sign-in box.
  ui.tab('Home'); see('Free credit bureau dispute letter ›'); pause(1500);
  ui.seek(/^Letter of Explanation Kit · /); pause(2000);
  ui.tap(/^Letter of Explanation Kit · /);
  see(/^Get this kit, /, 60_000); pause(4000); shot('kit');
  ui.seek(/^Get this kit, /); pause(2500); shot('buy-button');
  // Only words that were not on the kit screen count as Apple's box.
  const before = new Set(ocr('before-buy').map(l => l.text));
  ui.tap(/^Get this kit, /);
  const end = Date.now() + 90_000;
  let box: Line | undefined;
  while (!box && Date.now() < end) { pause(1000); box = ocr('apple').find(l => !before.has(l.text) && /Sign.?In|Apple (Account|ID)/i.test(l.text)); }
  if (!box) throw new Error('no Apple sign-in box after the buy button');
  pause(7000);
  log(`Apple box says: ${ocr('end').map(l => l.text).join(' | ').slice(0, 600)}`);
}

const rec = spawn('xcrun', ['simctl', 'io', udid, 'recordVideo', '--codec=h264', '--force', `${OUT}/review.mov`], { stdio: ['ignore', 'inherit', 'inherit'] });
const closed = new Promise<void>(r => rec.on('close', () => r()));
pause(4000);
let failed: unknown;
try {
  const r = run('xcrun', ['simctl', 'launch', udid, 'com.approvalprep.app']);
  if (r.status !== 0) throw new Error(`launch failed: ${r.err}`);
  walk();
} catch (e) {
  failed = e;
  shot('failed'); ui.saveTree(`${OUT}/failed-tree.json`);
}
rec.kill('SIGINT');
await closed;
if (failed) { console.error(failed); process.exit(1); }
log(`recorded ${ui.steps} steps`);
