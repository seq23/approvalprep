// Copied from: keepmyproof scripts/device-gate/ui.ts @ 50a866b. Changed: ApprovalPrep's app has no test ids and the
// app in review is not touched to add them, so elements are found by the words a person reads (the accessibility
// label iOS gives a button, a row or a line of text), never by position. The tab bar and the stack header are found
// by their own words ("Home", "☰ More", "← Back").
// THE DEVICE GATE's eyes and finger (scripts/device-gate/checks.ts). Every tap first reads the screen tree, makes the
// target's centre clear of the keyboard, the header and the tab bar (closing the keyboard or scrolling), checks it
// again, and taps that exact point. A target that cannot be made clear is a TestError (not-run), never an app failure.
// Driven by AXe (github.com/cameroncooke/AXe): one short command per read, tap or type, about a second each.
import { mkdirSync, writeFileSync } from 'node:fs';
import { pause, run, sleep, TestError, type Sim } from './sim';

export interface Box { x1: number; y1: number; x2: number; y2: number }
export interface El { text: string; type: string; box: Box; enabled: boolean; value: string }
export type Match = string | RegExp;

export interface AxNode { AXUniqueId?: string | null; AXLabel?: string | null; AXValue?: string | null; title?: string | null; type?: string | null;
  role?: string | null; enabled?: boolean; frame?: { x: number; y: number; width: number; height: number }; children?: AxNode[] }
/** Every element with a size, in tree order (AXe's describe-ui: frames in points). */
export function elements(root: AxNode | AxNode[]): El[] {
  const out: El[] = [];
  const walk = (n: AxNode, inKb: boolean) => {
    const f = n.frame, box = f && f.width > 0 && f.height > 0 ? { x1: Math.round(f.x), y1: Math.round(f.y), x2: Math.round(f.x + f.width), y2: Math.round(f.y + f.height) } : null;
    const kb = inKb || KEYBOARD_IDS.has(n.AXUniqueId ?? '');
    if (box) out.push({ text: norm(n.AXLabel || n.title || ''), type: kb ? 'Keyboard' : String(n.type ?? n.role ?? ''), box, enabled: n.enabled !== false, value: n.AXValue ?? '' });
    for (const c of n.children ?? []) walk(c, kb);
  };
  for (const r of Array.isArray(root) ? root : [root]) walk(r, false);
  return out;
}
/** The iOS keyboard as AXe's describe-ui gives it: a Group with one of these ids, its keys ("q", "shift", "return")
 *  as its children (gate run 46207052435, website-order-refused). Everything under it is the keyboard, never a target:
 *  a tap meant for a box under the keyboard once pressed its "g" key. */
export const KEYBOARD_IDS = new Set(['inputView', 'UIKeyboardLayoutStar Preview']);
export const norm = (s: string) => s.replace(/[ \s]+/g, ' ').trim();
/** A string matches the element's words exactly, or as their start (a row reads "title, sub"); a RegExp anywhere.
 *  Letter case never counts: the app draws its small labels in capitals with a style, so iOS reads "QUESTION 1 OF 9"
 *  where the code says "Question 1 of 9" (gate run 46207052435), and a person reads both as the same words. */
export function matches(e: El, m: Match): boolean {
  if (typeof m !== 'string') return caseless(m).test(e.text);
  const t = e.text.toLowerCase(), w = norm(m).toLowerCase();
  return t === w || t.startsWith(`${w},`) || t.startsWith(`${w} `) || t.startsWith(w) && w.endsWith('›');
}
const caseless = (m: RegExp) => m.flags.includes('i') ? m : new RegExp(m.source, `${m.flags}i`);
const FIELD = /Text(Field|Area|View)|SecureTextField|SearchField/i;
export type Kind = 'any' | 'field';
/** The element a person would mean: an exact match first, then a start; a field only when asked for one. */
export function find(els: El[], m: Match, kind: Kind = 'any'): El | undefined {
  const pool = els.filter(e => kind === 'field' ? FIELD.test(e.type) : !FIELD.test(e.type) && e.type !== 'Keyboard');
  const hits = pool.filter(e => matches(e, m));
  return hits.find(e => typeof m === 'string' && e.text.toLowerCase() === norm(m).toLowerCase()) ?? hits[0];
}
export const center = (b: Box) => ({ x: Math.round((b.x1 + b.x2) / 2), y: Math.round((b.y1 + b.y2) / 2) });
const overlaps = (a: Box, b: Box) => Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > 2 && Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > 2;
/** The keyboard's box on screen, or null. A closed keyboard stays in AXe's tree, moved below the screen (y 874 or 952
 *  on an 874 pt screen, gate run 46212349388), so only the part on screen counts. */
export function keyboard(els: El[]): Box | null {
  const bottom = els[0]?.box.y2 ?? 874;
  const ks = els.filter(e => e.type === 'Keyboard' && e.box.y1 < bottom - 1).map(e => ({ ...e.box, y2: Math.min(e.box.y2, bottom) }));
  return ks.length ? { x1: Math.min(...ks.map(b => b.x1)), y1: Math.min(...ks.map(b => b.y1)), x2: Math.max(...ks.map(b => b.x2)), y2: Math.max(...ks.map(b => b.y2)) } : null;
}
/** The app's four tabs (src/screens.ts TABS), read as iOS says them ("Home, current tab"). */
export const TAB = /^(Home|Write a letter|My letters|☰ More)(, current tab)?$/;
/** The part of the screen a tap can reach: the page's scroll view (under the stack header, whose back button iOS reads
 *  as "Back", and the screen title), above the tab bar. With no scroll view: under the header or the status bar. */
export function region(els: El[]): Box {
  const screen = els[0]?.box ?? { x1: 0, y1: 0, x2: 402, y2: 874 }, h = screen.y2 - screen.y1;
  const tabs = els.filter(e => TAB.test(e.text) && e.box.y1 > h * 0.8);
  const head = els.filter(e => /^(← )?Back$|^(✕ )?Close$/.test(e.text) && e.box.y2 < h * 0.25);
  const page = els.filter(e => e.type === 'ScrollArea' && e.box.y1 >= screen.y1 && e.box.y2 <= screen.y2).sort((a, b) => (b.box.y2 - b.box.y1) - (a.box.y2 - a.box.y1))[0];
  const y1 = Math.max(head.length ? Math.max(...head.map(e => e.box.y2)) + 4 : 54, page ? page.box.y1 : 0);
  const y2 = Math.min(tabs.length ? Math.min(...tabs.map(e => e.box.y1)) - 2 : screen.y2 - 34, page ? page.box.y2 : screen.y2);
  return { x1: screen.x1, x2: screen.x2, y1, y2 };
}
export type Clear = { ok: true; x: number; y: number } | { ok: false; why: 'missing' | 'keyboard' | 'above' | 'below'; target?: Box; view: Box };
/** Can a tap at the target's centre reach it? Not under the keyboard, the header or the tab bar. */
export function clear(els: El[], m: Match, kind: Kind = 'any'): Clear {
  const view = region(els), t = find(els, m, kind);
  if (!t) return { ok: false, why: 'missing', view };
  const kb = keyboard(els);
  if (kb && overlaps(t.box, kb)) return { ok: false, why: 'keyboard', target: t.box, view };
  const c = center(t.box);
  if (t.box.y1 < view.y1 || t.box.y2 > view.y2) return { ok: false, why: c.y < (view.y1 + view.y2) / 2 ? 'above' : 'below', target: t.box, view };
  return { ok: true, ...c };
}

/** The words a try ends with when AXe cannot see the screen; gate.ts reboots the Simulator before the next try. */
export const BLIND = 'AXe saw nothing on screen';
export class Ui {
  static blankMs = 20_000;
  /** A wait this long takes one stack sample of the app. */
  static sampleAfterMs = 8_000;
  /** Taps, typing and things seen: a check that passes with fewer than its minimum did not walk its journey (Rule 0). */
  steps = 0;
  /** Stack samples taken this try (waitFor, a wait past 8 s). */
  samples = 0;
  constructor(private sim: Sim, private dir: string, private log: (s: string) => void) { mkdirSync(dir, { recursive: true }); }
  last = '';
  tree(): El[] {
    for (let k = 0; k < 3; k++) {
      const r = this.axe(['describe-ui']);
      const at = r.out.search(/[[{]/);
      if (r.status === 0 && at >= 0) { try { this.last = r.out.slice(at); return elements(JSON.parse(this.last)); } catch { /* retried */ } }
      this.log(`screen read failed (${r.status}): ${(r.err || r.out).trim().slice(-300)}`);
      pause(1000);
    }
    throw new TestError(`${BLIND}: AXe could not read the screen 3 times`);
  }
  private axe(args: string[]) { return run('axe', [...args, '--udid', this.sim.udid], { timeout: 60_000 }); }
  private act(name: string, args: string[]) {
    const r = this.axe(args);
    if (r.status !== 0) throw new TestError(`${name} failed (${r.status}): ${(r.err || r.out).trim().slice(-300)}`);
  }
  saveTree(file: string) { try { this.tree(); } catch { /* keep the last one read */ } writeFileSync(file, this.last || '{}'); }
  tapPoint(x: number, y: number, name = 'tap') { this.act(name, ['tap', '-x', String(x), '-y', String(y)]); this.steps++; pause(700); }
  /** A finger-length touch at a point, for views drawn by another process (the share sheet, the print sheet): they
   *  ignored AXe's simulator tap in the keepmyproof gate (run 46194572011); this one rests 0.15 s before it lifts. */
  touchPoint(x: number, y: number, name = 'touch') { this.act(name, ['touch', '-x', String(x), '-y', String(y), '--down', '--up', '--delay', '0.15']); this.steps++; pause(900); }
  swipeRaw(x: number, y1: number, y2: number, secs = 1.2) {
    this.act('swipe', ['swipe', '--start-x', String(x), '--start-y', String(Math.round(y1)), '--end-x', String(x), '--end-y', String(Math.round(y2)), '--duration', String(secs)]);
    pause(1200);
  }
  /** A slow drag in the left margin (the app's 16 pt page padding: no button there), moving the content by about dy. */
  private scroll(view: Box, dy: number) {
    const mid = (view.y1 + view.y2) / 2, half = Math.max(-((view.y2 - view.y1) / 2 - 20), Math.min((view.y2 - view.y1) / 2 - 20, dy / 2));
    this.swipeRaw(view.x1 + 8, mid + half, mid - half);
  }
  /** Closes an on-screen keyboard that covers the next target (clearPoint): a tap in the page margin, outside any
   *  button (the page's scroll view blurs the box), then proves no keyboard is on screen. Never tapped after typing
   *  as a habit: a person taps Next with the box still open, and the app's pages take that tap (src/ui.tsx Screen,
   *  keyboardShouldPersistTaps). The old end-typing tap raced the Next tap on a loaded host (gate run 46369587559:
   *  both reached the app 30 ms apart at 07:13:49, 9 s after AXe sent the second, and Next landed while the box
   *  was still open, so the page ate it and "Question 3 of 9" never showed). */
  closeKeyboard() {
    for (let k = 0; k < 3; k++) {
      const view = region(this.tree());
      this.tapPoint(view.x1 + 6, view.y1 + 12, 'end-typing');
      if (!keyboard(this.tree())) return;
    }
    throw new TestError('the keyboard would not close');
  }
  /** Makes the element's centre clear (see clear()) and returns the point to tap. */
  clearPoint(m: Match, kind: Kind = 'any'): { x: number; y: number } {
    let seen = '';
    for (let k = 0; k < 10; k++) {
      const els = this.tree(), c = clear(els, m, kind);
      if (c.ok) return c;
      seen += ` ${c.why}`;
      if (c.why === 'keyboard') this.closeKeyboard();
      else if (c.why === 'missing') this.scroll(c.view, (k < 5 ? 1 : -1) * (c.view.y2 - c.view.y1) * 0.6); // down five times, then up
      else this.scroll(c.view, center(c.target!).y - Math.round((c.view.y1 + c.view.y2) / 2));
    }
    throw new TestError(`"${String(m)}": could not be made clear to tap (${seen.trim()})`);
  }
  tap(m: Match) { const p = this.clearPoint(m); this.log(`tap "${String(m)}" at ${p.x},${p.y}`); this.tapPoint(p.x, p.y, `tap-${String(m).slice(0, 30)}`); }
  /** A tab of the tab bar (never scrolled: it is always on screen). */
  tab(label: 'Home' | 'Write a letter' | 'My letters' | '☰ More') {
    const els = this.tree(); if (keyboard(els)) this.closeKeyboard();
    const t = this.tree().find(e => TAB.test(e.text) && e.text.startsWith(label));
    if (!t) throw new TestError(`no "${label}" tab on screen`);
    const p = center(t.box); this.log(`tab ${label}`); this.tapPoint(p.x, p.y, `tab-${label}`);
  }
  /** Types into the box a person reads as `label` and checks the box holds it; the box stays open, as a person leaves
   *  it before tapping Next (the app's Next finishes the box's editing first: src/ui.tsx flushFields).
   *  One tap gives the box focus; the on-screen keyboard is not waited for: once AXe has typed, iOS treats the
   *  Simulator as having a hardware keyboard and stops showing it (gate run 46215500755: the box had its cursor and
   *  no keyboard came; a second tap only raised iOS's AutoFill menu). What the box holds afterwards is the proof. */
  type(label: Match, text: string) {
    const p = this.clearPoint(label, 'field'), had = find(this.tree(), label, 'field')?.value.length ?? 0;
    this.log(`type into "${String(label)}"`);
    this.tapPoint(p.x, p.y, 'focus');
    if (had) this.act('erase', ['key-sequence', '--keycodes', Array(had + 10).fill('42').join(',')]); // 42 = Delete
    // The first key alone, then the rest once its echo has come back: on a loaded CI Simulator the app's answer to the
    // first key lands late and puts the cursor back after it, so the keys typed meanwhile end up after the rest (gate
    // run 46220098016: "TEST name general" read "TralEST name gene", the cursor always at 1). A person's first key is
    // answered before the second; the box must still hold exactly what was typed.
    const first = text.slice(0, 1), rest = text.slice(1);
    this.act('type', ['type', first]);
    this.waitFor(els => { const e = find(els, label, 'field'); return e && e.value === first ? e : undefined; }, 10_000, `"${String(label)}" to show the first key`, false);
    pause(1500);
    if (rest) this.act('type', ['type', rest]);
    this.steps++; pause(400);
    const got = this.waitFor(els => { const e = find(els, label, 'field'); return e && norm(e.value) === norm(text) ? e : undefined; }, 20_000, `"${String(label)}" to hold what was typed`, false);
    if (!got) throw new TestError(`"${String(label)}": the box does not hold what was typed (it shows "${find(this.tree(), label, 'field')?.value ?? '—'}")`);
  }
  /** Polls the screen until `pick` returns something; undefined after `ms` (or a TestError when `must`). */
  waitFor<T>(pick: (els: El[]) => T | undefined | false | null, ms: number, what: string, must = true): T | undefined {
    const start = Date.now();
    let end = start + ms, blankSince = 0, sampled = false;
    for (;;) {
      const els = this.tree();
      const v = pick(els);
      if (v) return v;
      // A wait past 8 s: one stack sample of the app, as evidence of what it is stuck in (at most 3 a try). The time
      // the sample takes is added back to the wait and the screen is read again: evidence never eats the wait (gate
      // run 46288678190: a hung `sample` used the whole 30 s, and the screen that had come meanwhile was never read).
      if (!sampled && Date.now() - start > Ui.sampleAfterMs && this.samples < 3) {
        sampled = true; const f = `${this.dir}/../stall-${++this.samples}.txt`;
        this.log(`slow: ${what} not seen after ${Math.round((Date.now() - start) / 1000)} s; app sampled to ${f.split('/').slice(-2).join('/')}`);
        const t0 = Date.now(); this.sim.sampleApp(f); end += Date.now() - t0;
        continue;
      }
      // A screen with no element at all for 20 s is AXe gone blind, never the app (keepmyproof gate run 46188281479).
      if (els.length > 1) blankSince = 0; else if (!blankSince) blankSince = Date.now();
      else if (Date.now() - blankSince > Ui.blankMs) throw new TestError(`${BLIND}: AXe read no element for ${Math.round(Ui.blankMs / 1000)} s while waiting for ${what}`);
      if (Date.now() > end) { if (must) throw new TestError(`waited ${Math.round(ms / 1000)} s for ${what}`); return undefined; }
      pause(1000);
    }
  }
  /** Scrolls down (then up) until an element matching `m` lies in the reachable part of the screen; undefined when
   *  it is nowhere on the page. Counts as one step seen. */
  seek(m: Match): El | undefined {
    for (let k = 0; k < 12; k++) {
      const els = this.tree(), view = region(els), hit = els.find(e => e.type !== 'Keyboard' && matches(e, m) && e.box.y1 >= view.y1 - 1 && e.box.y2 <= view.y2 + 1);
      if (hit) { this.steps++; return hit; }
      const off = els.find(e => matches(e, m));
      if (off) this.scroll(view, center(off.box).y - Math.round((view.y1 + view.y2) / 2));
      else this.scroll(view, (k < 7 ? 1 : -1) * (view.y2 - view.y1) * 0.6);
    }
    return undefined;
  }
  /** Whether anything on the whole page (the tree holds the parts scrolled away) matches. */
  anywhere(m: Match): El | undefined { return this.tree().find(e => e.type !== 'Keyboard' && matches(e, m)); }
}
export { sleep };
