// Navigation map checks (make-it-calm section 7; the owner's tap-through of the sibling
// Dream Wedding app, 6 Nov 2026: "i cant go back or back to home or esc"). Back, Close and
// the tab bar are drawn from src/screens.ts, so the map being right is the app being navigable.
import { PRODUCTS } from '../src/offers';
import * as realOffers from '../src/offers';
import * as kits from '../src/kit';
import * as offers from '../src/purchases/bundleOffers';
import * as told from '../src/purchases/outcome';
import * as letterQuestions from '../src/letterQuestions';
import * as studioDrafts from '../src/studioDrafts';
import { situations, studioDraft } from '../src/studio';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { FIRST, HOME, SCREENS, TABS, backTarget, byRoute, screenForPath, shownTab, titleFor } from '../src/screens';

const root = path.join(__dirname, '..');
const routeOfFile = (f: string) => ('/' + f.replace(/^app\//, '').replace(/\(tabs\)\//, '').replace(/(^|\/)index\.tsx$|\.tsx$/, '')).replace(/\/$/, '') || '/';
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);

test('the map and the route files match both ways, and each route is the URL its file serves', () => {
  const files = walk(path.join(root, 'app')).map(f => path.relative(root, f)).filter(f => !path.basename(f).startsWith('_'));
  assert.deepEqual(files.sort(), SCREENS.map(s => s.file).sort());
  for (const s of SCREENS) assert.equal(routeOfFile(s.file), s.route, s.file);
});

test('every screen reaches Write a letter in one tap', () => {
  for (const s of SCREENS) assert.ok(s.kind === 'start' ? s.links.includes(HOME) : !!s.tab, `${s.id} ${s.route}`);
});

test('every sub-screen and sheet has Back or Close inside its own tab, so Android back never leaves the app', () => {
  for (const s of SCREENS.filter(x => x.kind === 'sub' || x.kind === 'sheet')) {
    assert.ok(s.tab && s.back, `${s.id} needs a tab and a back`);
    assert.equal(byRoute(s.back!).tab, s.tab, `${s.id} goes back out of its tab`);
    assert.ok(s.file.startsWith(`app/(tabs)/${s.tab}/`), `${s.id} must live in its tab's stack folder`);
    let p = byRoute(s.back!), hops = 0;
    while (p.back && hops++ < 10) p = byRoute(p.back);
    assert.equal(p.kind, 'tab', `${s.id}: back chain ends at ${p.route}`);
  }
  for (const t of SCREENS.filter(x => x.kind === 'tab')) assert.equal(t.back, undefined, `${t.id}: a tab root has no Back`);
  assert.equal(TABS.length <= 4, true);
});

test('no orphans: every screen is reachable from Start, and every link is a real button', () => {
  const seen = new Set(['/']), queue = ['/'];
  while (queue.length) {
    const s = byRoute(queue.shift()!);
    for (const r of [...s.links, ...(s.back ? [s.back] : []), ...(s.tab ? TABS.map(t => t.route) : [])]) if (!seen.has(r)) { byRoute(r); seen.add(r); queue.push(r); }
  }
  // The not-found page is the one screen no button leads to: it is where a wrong address lands.
  assert.deepEqual([...seen].sort(), SCREENS.filter(s => s.route !== '/+not-found').map(s => s.route).sort());
  for (const s of SCREENS) {
    const src = fs.readFileSync(path.join(root, s.file), 'utf8');
    assert.ok(src.includes(`<Screen route="${s.route}"`), `${s.file} does not draw <Screen> for ${s.route}`);
    // A screen that lists the products (src/offers.ts) opens each product's own screen from that list.
    const listsProducts = /\bPRODUCTS\.map\(|productRoute\(/.test(src);
    for (const l of s.links) assert.ok(src.includes(`'${l}'`) || src.includes(l.replace('[kind]', '${')) || (listsProducts && PRODUCTS.some(p => p.screen === l)), `${s.id}: no button goes to ${l}`);
  }
});

// Hostile review, 13 Nov 2026: the first screen had no tabs and nothing linked back to it.
test('the first screen is a tab: it shows the tab bar and every screen can reach it again', () => {
  const first = byRoute(FIRST);
  assert.equal(first.kind, 'tab');
  assert.equal(TABS[0].route, FIRST);
  assert.equal(TABS.find(t => t.route === FIRST)?.tab, first.tab);
  for (const s of SCREENS.filter(x => x.route !== FIRST)) assert.ok(s.tab || s.links.includes(FIRST), `${s.id} cannot reach the first screen`);
});

// Hostile review: a kit opened from More went "back" to Write a letter.
test('Back returns to the tab a screen was opened from, and never to an address outside the tab bar', () => {
  assert.equal(backTarget('/letters/unlock', '/more'), '/more');
  assert.equal(backTarget('/letters/bundle', '/more'), '/more');
  assert.equal(backTarget('/letters/studio', '/'), '/');
  assert.equal(backTarget('/letters/draft', '/mine'), '/mine');
  // Opened inside its own tab, or handed nonsense: the screen's parent in the map.
  assert.equal(backTarget('/letters/unlock'), '/letters');
  assert.equal(backTarget('/letters/unlock', '/letters'), '/letters');
  assert.equal(backTarget('/letters/unlock', 'https://example.com/'), '/letters');
  assert.equal(backTarget('/letters/unlock', '/letters/sent'), '/letters');
  assert.equal(backTarget('/letters/sent', ['/mine']), '/mine');
});

// Hostile review: Escape on "Mark as sent" went back two screens, because the screen under it answered too.
test('only the screen on show answers Back keys: each address belongs to exactly one screen', () => {
  assert.equal(screenForPath('/letters/sent').route, '/letters/sent');
  assert.equal(screenForPath('/letters/draft').route, '/letters/draft');
  assert.equal(screenForPath('/letters/goodwill').route, '/letters/[kind]');
  assert.equal(screenForPath('/letters/').route, '/letters');
  assert.equal(screenForPath('/').route, '/');
});

// Hostile review: a wrong address showed the developer page "Unmatched Route ... Sitemap".
test('an unknown address is the plain not-found page, with a way to the first screen and to Write a letter', () => {
  for (const wrong of ['/nope', '/letters/draft/extra', '/more/unlock', '/_sitemap']) assert.equal(screenForPath(wrong).route, '/+not-found', wrong);
  const lost = byRoute('/+not-found');
  assert.ok(fs.existsSync(path.join(root, lost.file)), 'expo-router serves app/+not-found.tsx for an unmatched address');
  assert.ok(lost.links.includes(FIRST) && lost.links.includes(HOME));
});

// Hostile review: the Letter of Explanation Kit screen was headed "Credit Letter Kit".
test('the kit screen is headed with the name of the kit it shows', () => {
  assert.equal(titleFor('/letters/unlock', { kit: 'letter-of-explanation-kit' }), 'Letter of Explanation Kit');
  assert.equal(titleFor('/letters/unlock', { kit: 'credit-letter-kit' }), 'Credit Letter Kit');
  assert.equal(titleFor('/letters/unlock'), 'Credit Letter Kit');
  assert.equal(titleFor('/letters/bundle', { kit: 'letter-of-explanation-kit' }), 'Complete ApprovalPrep Bundle');
  assert.equal(titleFor('/letters/files', { kit: 'rental-application-kit' }), 'Rental Application Kit');
});

test('a screen opened from Home keeps Home lit on the tab bar through the screens after it, until a tab page is reached', () => {
  let s = shownTab('/', undefined, null);
  assert.equal(s.tab, 'index');
  s = shownTab('/letters/[kind]'.replace('[kind]', 'bureau-dispute'), '/', s.origin);
  assert.equal(s.tab, 'index', 'the dispute questions opened from Home');
  s = shownTab('/letters/draft', undefined, s.origin);
  assert.equal(s.tab, 'index', '"Your letter", which carries no from');
  s = shownTab('/letters/unlock', '/more', null);
  assert.equal(s.tab, 'more', 'a kit opened from More');
  s = shownTab('/letters', undefined, s.origin);
  assert.deepEqual(s, { tab: 'letters', origin: null });
  assert.equal(shownTab('/letters/studio', undefined, null).tab, 'letters', 'opened inside Write a letter');
});

// At the largest text size the tab names were cut to "Write" and "My", and at a 1.2x cap still to "Write a lett" (four
// equal tabs). The labels do not grow, each tab is as wide as its words, and a long press shows the title large.
test('tab labels keep their words at large text sizes: no growth, tabs sized by their words, a title for the long press', () => {
  const compiled = ts.transpileModule(fs.readFileSync(path.join(root, 'app/(tabs)/_layout.tsx'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports: any = {};
  const element = (type: any, props: any) => ({ type, props });
  const Tabs = Object.assign(() => null, { Screen: 'TabsScreen' });
  runInNewContext(compiled, { exports, require: (name: string) => {
    if (name === 'react/jsx-runtime') return { jsx: element, jsxs: element };
    if (name === 'react') return { useRef: (current: any) => ({ current }) };
    if (name === 'react-native') return { Text: 'Text' };
    if (name === 'expo-router/tabs') return { Tabs };
    if (name === 'expo-router') return { useGlobalSearchParams: () => ({}), usePathname: () => '/' };
    if (name.endsWith('/theme')) return { color: {}, font: {} };
    if (name.endsWith('/screens')) return { TABS, shownTab };
    if (name.endsWith('/ui')) return { flushFields: async () => {} };
    throw Error(name);
  } });
  const tabs = exports.default().props, screens = tabs.children;
  const labels = screens.map((screen: any) => screen.props.options.tabBarLabel());
  assert.deepEqual(labels.map((l: any) => [l.props.children, l.props.allowFontScaling]), TABS.map(t => [t.label, false]));
  assert.deepEqual(screens.map((screen: any) => screen.props.options.title), TABS.map(t => t.label));
  assert.equal(JSON.stringify(tabs.screenOptions.tabBarItemStyle), '{"flexGrow":1,"flexShrink":1,"flexBasis":"auto"}');
});

// The header's height is fixed, so at the largest text size the word "Back" was cut in half (seen in the sibling Dream
// Wedding app, built the same way): the header button's label stops growing at 1.2x.
test('the header Back and Close labels are capped so they keep their words at large text sizes', () => {
  const compiled = ts.transpileModule(fs.readFileSync(path.join(root, 'src/nav.tsx'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports: any = {};
  const element = (type: any, props: any) => ({ type, props });
  runInNewContext(compiled, { exports, require: (name: string) => {
    if (name === 'react/jsx-runtime') return { jsx: element, jsxs: element };
    if (name === 'react') return { useEffect() {} };
    if (name === 'react-native') return { Text: 'Text', Pressable: 'Pressable', Platform: { OS: 'ios' }, BackHandler: {} };
    if (name === 'expo-router') return { router: {}, Stack: {} };
    if (name.endsWith('/theme')) return { color: {}, font: {}, type: { button: {} } };
    if (name.endsWith('/screens')) return { SCREENS, backTarget, byRoute, screenForPath, titleFor };
    if (name.endsWith('/typing')) return { typing: () => false, onTypingChange: () => () => {}, flushFields: async () => {} };
    throw Error(name);
  } });
  const seen = new Set<string>();
  for (const s of SCREENS.filter(x => x.back)) {
    const button = exports.headerFor(s.route).headerLeft();
    const label = button.type(button.props).props.children;
    seen.add(label.props.children);
    assert.equal(label.props.maxFontSizeMultiplier, 1.2, `${s.route}: "${label.props.children}"`);
  }
  assert.deepEqual([...seen].sort(), ['← Back', '✕ Close']);
});

const element = (type: any, props: any) => ({ type, props });
const jsxRuntime = { jsx: element, jsxs: element };
function load(file: string, modules: (name: string) => unknown) {
  const compiled = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports: any = {};
  runInNewContext(compiled, { exports, console, Date, Math, require: (name: string) => name === 'react/jsx-runtime' ? jsxRuntime : modules(name) });
  return exports;
}
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

// Seen on the web build: from the kit opened on Home, a tap on "Write a letter" did nothing. The kit was the only
// screen in that tab's stack, with no first page under it for the tap to go back to.
test('a tab tap shows that tab\'s first page, even when the stack was opened on one screen from elsewhere', async () => {
  const Tabs = Object.assign(() => null, { Screen: 'TabsScreen' });
  // flushFields: held until the test lets the box finish.
  let typingEnded: Promise<void> = Promise.resolve();
  const layout = load('app/(tabs)/_layout.tsx', name => {
    if (name.endsWith('/ui')) return { flushFields: () => typingEnded };
    if (name === 'react') return { useRef: (current: any) => ({ current }) };
    if (name === 'react-native') return { Text: 'Text' };
    if (name === 'expo-router/tabs') return { Tabs };
    if (name === 'expo-router') return { useGlobalSearchParams: () => ({}), usePathname: () => '/' };
    if (name.endsWith('/theme')) return { color: {}, font: {} };
    return { TABS, shownTab };
  });
  const press = (focused: boolean, names: string[] | undefined) => {
    const sent: any[] = [];
    const route = { state: names && { key: 'stack-key', index: names.length - 1, routeNames: ['index', 'unlock'], routes: names.map(name => ({ name })) } };
    layout.default().props.children[1].props.listeners({ navigation: { isFocused: () => focused, dispatch: (a: any) => sent.push(a) }, route }).tabPress();
    return sent;
  };
  const turn = () => new Promise(resolve => setImmediate(resolve));
  const tap = async (focused: boolean, names: string[] | undefined) => { const sent = press(focused, names); await turn(); return plain(sent); };
  // A half-typed box: nothing is taken off the stack until its last letters are handed up.
  for (const names of [['unlock'], ['index', 'unlock']]) {
    let finish!: () => void;
    typingEnded = new Promise<void>(done => { finish = done; });
    const sent = press(false, names);
    await turn();
    assert.equal(sent.length, 0, 'the screen stays until typing has ended');
    finish(); await turn();
    assert.equal(sent.length, 1);
  }
  typingEnded = Promise.resolve();
  for (const focused of [true, false]) {
    const [action, ...more] = await tap(focused, ['unlock']);
    assert.deepEqual([action.type, action.target, action.payload.index, action.payload.routes, more], ['RESET', 'stack-key', 0, [{ name: 'index' }], []]);
    assert.equal((await tap(focused, ['unlock', '[kind]']))[0].type, 'RESET', 'a screen pushed on top of it is not a way back to the list');
  }
  // With the first page underneath, a tap stays as it was: the stack pops itself when the tab is already on show.
  assert.deepEqual(await tap(true, ['index', 'unlock']), []);
  assert.deepEqual(await tap(false, ['index', 'unlock']), [{ type: 'POP_TO_TOP', target: 'stack-key' }]);
  assert.deepEqual(await tap(false, ['index']), []);
  assert.deepEqual(await tap(true, undefined), []);
});

// A link can open a screen with nothing under it in its own tab: back() then jumps to the tab before (Home).
test('Back goes to the screen underneath, to the tab she came from, or to the screen\'s parent when a link opened it', () => {
  const back = (from: string | undefined, underneath: boolean) => {
    const did: string[] = [];
    const nav = load('src/nav.tsx', name => {
      if (name === 'expo-router') return { router: { canDismiss: () => underneath, canGoBack: () => true, back: () => did.push('back'), navigate: (to: string) => did.push(`navigate ${to}`), replace: (to: string) => did.push(`replace ${to}`) }, Stack: {} };
      if (name.endsWith('/screens')) return { SCREENS, backTarget, byRoute, screenForPath, titleFor };
      if (name.endsWith('/typing')) return { typing: () => false, onTypingChange: () => () => {}, flushFields: async () => {} };
      return {};
    });
    nav.goBack('/letters/unlock', from);
    return did;
  };
  assert.deepEqual(back(undefined, true), ['back']);
  assert.deepEqual(back(undefined, false), ['replace /letters']);
  assert.deepEqual(back('/', false), ['back', 'navigate /']);
});

// A screen that swaps itself for the next one must hand on where she came from, or Back after it leaves Home behind.
test('a screen that takes another\'s place keeps the tab she came from', async () => {
  const settle = () => new Promise(resolve => setTimeout(resolve, 5));
  const nodes = (node: any): any[] => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(nodes) : [node, ...nodes(node.props?.children)];
  const open = async (file: string, params: Record<string, string>, extra: Record<string, unknown>) => {
    const state: any[] = []; let cursor = 0; const effects: (() => void)[] = []; const replaced: any[] = []; const pushed: any[] = [];
    const screen = load(file, name => {
      if (name === 'react') return {
        useState: (initial: any) => { const i = cursor++; if (!(i in state)) state[i] = initial; return [state[i], (value: any) => { state[i] = typeof value === 'function' ? value(state[i]) : value; }]; },
        useRef: (current: any) => ({ current }), useEffect: (fn: () => void) => { effects.push(fn); }, useCallback: (fn: any) => fn,
      };
      if (name === 'expo-router') return { useLocalSearchParams: () => params, useFocusEffect: (fn: () => void) => { effects.push(fn); }, router: { replace: (to: any) => replaced.push(to), push: (to: any) => pushed.push(to) } };
      if (name === 'react-native') return { Text: 'Text', Platform: { OS: 'ios' }, Linking: {}, Share: {} };
      if (name.endsWith('/ui')) return { Screen: 'Screen', Button: 'Button', Field: 'Field', Row: 'Row', Sheet: 'Sheet', flushFields: async () => {} };
      const key = name.split('/').pop()!;
      return extra[key] ?? {};
    });
    const render = () => { cursor = 0; effects.length = 0; return screen.default(); };
    render();
    for (const effect of [...effects]) effect();
    await settle();
    return { replaced, pushed, buttons: () => nodes(render()).filter(n => n.type === 'Button').map(n => n.props.label), press: (label: RegExp) => { const button = nodes(render()).find(n => n.type === 'Button' && label.test(n.props.label)); assert.ok(button, `${file}: ${label}`); button.props.onPress(); } };
  };
  const theme = { type: {}, space: {}, color: {} };

  // "Start a blank one instead", under the dispute letter Home reopened.
  const saved = { id: 'saved', kind: 'bureau-dispute', answers: {}, status: 'draft' };
  const questions = await open('app/(tabs)/letters/[kind].tsx', { kind: 'bureau-dispute', id: 'saved', resumed: '1', from: '/' }, {
    theme, phoneDatabase: { storageDeadline: (work: Promise<unknown>) => work }, letterQuestions, studioDrafts,
    savedLetters: { savedLetters: async () => ({ get: async () => saved }) },
    letters: { LETTERS: [], EXPLANATION_LETTERS: [], isCreditLetter: () => true },
    kitTemplates: { kitForKind: () => 'credit-letter-kit', ALL_KIT_KINDS: [] }, mortgage: { showsMortgageCaution: () => false },
  });
  questions.press(/^Start a blank one instead$/);
  assert.equal(questions.replaced[0].params.from, '/');

  // "Write the … letter", on a kit screen that is hers.
  const kit = await open('app/(tabs)/letters/unlock.tsx', { letter: 'goodwill', from: '/' }, {
    theme, outcome: told, openSale: { openSale: async () => null, noteSale: async () => {} }, kitTemplates: { KIT_ID: 'credit-letter-kit', EXPLANATION_KIT_ID: 'letter-of-explanation-kit', loadDeliveredKit: async () => ({}) },
    letters: { LETTERS: [{ kind: 'goodwill', name: 'Goodwill letter', access: 'kit' }], EXPLANATION_LETTERS: [] },
    bundleFiles: { bundleFile: async () => null }, offers: realOffers, kit: kits, bundleOffers: offers,
    bundleAccount: { bundleAccount: async () => ({ ownership: async () => offers.NO_OWNERSHIP, products: async () => [] }) },
    purchases: { purchases: async () => ({ products: async () => [], mode: 'store' }) },
  });
  kit.press(/^Write the goodwill letter ›$/);
  assert.deepEqual(plain(kit.replaced[0].params), { kind: 'goodwill', from: '/' });

  // A Studio link that names only the situation swaps itself for the first question.
  const situation = situations.find(s => s.id !== 'credit-dispute')!;
  const studio = await open('app/(tabs)/letters/studio.tsx', { situation: situation.id, from: '/' }, {
    theme, studio: { situations, studioDraft }, studioDrafts, savedLetters: { savedLetters: async () => ({ list: async () => [] }) },
    letters: { isCreditLetter: () => false }, seasonal: { seasonalTip: () => null }, mortgage: { showsUnderwriterGuide: () => false }, MortgageMoment: {},
  });
  assert.deepEqual([studio.replaced[0].params.situation, studio.replaced[0].params.from], [situation.id, '/']);

  // One late payment asked nine questions: with the name and what happened typed, the rest can be skipped.
  const question = async (id: string, answers: Record<string, string>, extra: Record<string, string> = {}) => {
    const screen = await open('app/(tabs)/letters/studio.tsx', { situation: id, id: 'studio-t', step: '1', ...extra }, {
      theme, studio: { situations, studioDraft }, studioDrafts,
      savedLetters: { savedLetters: async () => ({ get: async () => ({ id: 'studio-t', kind: studioDrafts.studioKind(id), answers, status: 'draft' }), list: async () => [] }) },
      letterQuestions: { draftWriter: () => async () => {} }, letters: { isCreditLetter: () => false }, seasonal: { seasonalTip: () => null }, mortgage: { showsUnderwriterGuide: () => false }, MortgageMoment: {},
    });
    await settle();
    assert.ok(screen.buttons().includes('Next question ›') || screen.buttons().includes('Save and read my draft ›'), `${id}: the question is on screen`);
    return screen;
  };
  const both = { name: 'TEST Delete Me', happened: 'TEST one late payment' };
  const skippable = await question('credit', both);
  assert.ok(skippable.buttons().includes('Read my draft now ›'));
  skippable.press(/^Read my draft now ›$/);
  await settle();
  assert.equal(skippable.pushed.at(-1).params.view, 'draft');
  for (const [why, screen] of [
    ['nothing typed about what happened', await question('credit', { name: both.name })],
    ['no name', await question('credit', { happened: both.happened })],
    ['the first question', await question('credit', both, { step: '0' })],
    ['changing one answer from the draft', await question('credit', both, { edit: '1' })],
    ['the bureau dispute, which needs every answer', await question('credit-dispute', { ...both }, { step: '2' })],
  ] as const) assert.ok(!screen.buttons().includes('Read my draft now ›'), why);
  for (const s of situations.filter(x => x.id !== 'credit-dispute')) {
    assert.deepEqual(plain(s.fields.slice(0, 2).map(f => f.name)), ['name', 'happened'], s.id);
    assert.ok(!studioDraft(s.id, both).text.includes('['), `${s.id}: two answers make a letter with no blanks`);
  }
});
