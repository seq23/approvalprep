// THE iPAD WALK (Apple rejected this app on an iPad Air 11-inch, guideline 2.1(a)): one short walk of the main
// screens and a purchase screen, on an iPad Simulator, before a store build (.github/workflows/ios-store-build.yml).
// The every-change gate is the iPhone one (../checks.ts); this adds no second copy of it, it borrows its eyes.
// Each screen must be read off the picture as well as off the screen tree, so a screen that draws nothing fails, and
// so does a finger that lands beside the app's window.
import { COMPLETE_BUNDLE } from '../../../src/kit';
import { PRODUCTS } from '../../../src/offers';
import { HOME, kitRow, LAYOUT, open, readScreen, waitScreen, type Check, type Ctx } from '../checks';
import { AppFail, type Match } from '@seq23/device-gate';

export { LAYOUT };

const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
/** Scrolls until a finger can reach it: on an iPad the app is a short phone window, so lower rows start off it. */
function reach(c: Ctx, m: Match, where: string) {
  if (!c.ui.seek(m)) throw new AppFail(`${where}: no "${String(m)}" a finger can reach`);
}
/** The screen is up (`shows`, in the screen tree) and its words are in the picture (`reads`). */
function screen(c: Ctx, picture: string, shows: Match, reads: string, below = false) {
  waitScreen(c, shows, picture);
  if (below) reach(c, shows, picture);
  const lines = readScreen(c, picture);
  if (!lines.some(l => flat(l.text).includes(flat(reads)))) throw new AppFail(`${picture}: "${reads}" is not in the picture (it reads: ${lines.map(l => l.text).join(' | ').slice(0, 300)})`);
}

const KIT = PRODUCTS.find(p => p.screen === '/letters/unlock')!;
const BUNDLE = PRODUCTS.find(p => p.productId === COMPLETE_BUNDLE.productId)!;

export const CHECKS: Record<string, Check> = {
  'ipad-walk': { min: 12, run(c) {
    open(c);
    const home = () => { c.ui.tab('Home'); waitScreen(c, HOME, 'Home'); };
    screen(c, 'ipad-home', HOME, 'Letter Studio');
    c.ui.tab('Write a letter');
    screen(c, 'ipad-write', 'Which letter do you need?', 'Which letter');
    c.ui.tab('My letters');
    screen(c, 'ipad-mine', /^No saved letters yet\./, 'No saved letters');
    c.ui.tab('☰ More');
    screen(c, 'ipad-more', /^Restore a purchase/, 'Restore', true);
    const buttons: string[] = [];
    for (const p of [KIT, BUNDLE]) {
      home();
      c.ui.tap(kitRow(p.name));
      waitScreen(c, 'Restore purchase', `${p.name}: its purchase screen`);
      const buy = c.ui.seek(/^(Get this kit, |Get the bundle, |Store price unavailable$)/);
      if (!buy) throw new AppFail(`${p.name}: no buy button a finger can reach`);
      screen(c, `ipad-buy-${p.productId.split('.').pop()}`, buy.text, buy.text.startsWith('Store') ? 'Store price' : 'Get ');
      reach(c, 'Restore purchase', `${p.name}: its purchase screen`);
      buttons.push(`${p.name}: "${buy.text}"`);
    }
    return `Home, Write a letter, My letters, More and two purchase screens drawn and reachable on the iPad; ${buttons.join('; ')}`;
  } },
};
