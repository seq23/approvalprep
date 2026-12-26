import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { feel, type HapticEngine } from '../src/feel';

// App feel, 23 Dec 2026: a main button answers the finger, a screen that throws shows our own words with a way
// back, and a letter that will not open offers Try again. react-native cannot load in node, so the real source
// is run here against stand-ins for it.
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(done => setTimeout(done, 0)); };

/** Runs one of the app's files; `stubs` answers its imports, and an import nobody named is inert. */
function load(path: string, stubs: Record<string, unknown>): any {
  const code = ts.transpileModule(readFileSync(resolve(path), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports: any = {};
  const jsx = (type: unknown, props: unknown) => ({ type, props });
  runInNewContext(code, { exports, console, Promise, Error, setTimeout, require: (id: string) => {
    if (id === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'Fragment' };
    const key = Object.keys(stubs).find(name => id === name || id.endsWith(`/${name}`));
    if (key) return stubs[key];
    return new Proxy({ __esModule: true } as any, { get: (target, name) => name in target ? (target as any)[name] : String(name) });
  } });
  return exports;
}
const nodes = (tree: any): any[] => {
  const out: any[] = [];
  const walk = (n: any) => { if (Array.isArray(n)) n.forEach(walk); else if (n && typeof n === 'object') { out.push(n); walk(n.props?.children); } };
  walk(tree);
  return out;
};

function engine(log: string[], fail?: 'reject' | 'throw'): HapticEngine {
  const call = (name: string) => () => {
    log.push(name);
    if (fail === 'throw') throw Error('no motor');
    return fail ? Promise.reject(Error('no motor')) : Promise.resolve();
  };
  return { android: kind => call(`android ${kind}`)(), impact: call('impact'), notify: kind => call(`notify ${kind}`)() };
}

test('iPhone uses the Taptic Engine, Android the system touch feedback (no vibrator call), the web nothing', () => {
  for (const [os, expected] of [
    ['ios', ['impact', 'notify success', 'notify error']],
    ['android', ['android tap', 'android success', 'android error']],
    ['web', []],
  ] as const) {
    const log: string[] = [], say = feel(engine(log), os);
    say.tap(); say.success(); say.error();
    assert.deepEqual(log, expected, os);
  }
});

test('a phone that cannot buzz never fails the action', async () => {
  for (const fail of ['reject', 'throw'] as const) {
    for (const os of ['ios', 'android']) { const say = feel(engine([], fail), os); say.tap(); say.success(); say.error(); }
  }
  await settle();   // a rejection nobody caught would fail this test here
});

test('a main button taps once per press and still does its work; quiet and plain buttons stay quiet', () => {
  const felt: string[] = [];
  const ui = load('src/ui.tsx', {
    'react-native': { Pressable: 'Pressable', View: 'View', Text: 'Text', Platform: { OS: 'ios' }, StyleSheet: { create: (s: unknown) => s } },
    haptics: { haptics: { tap: () => felt.push('tap') } },
  });
  for (const [props, expected] of [[{ primary: true }, ['tap', 'work']], [{}, ['work']], [{ quiet: true }, ['work']]] as const) {
    felt.length = 0;
    ui.Button({ label: 'Save', onPress: () => felt.push('work'), ...props }).props.onPress();
    assert.deepEqual(felt, expected, JSON.stringify(props));
  }
  assert.equal(ui.Button({ primary: true, label: 'Save' }).props.disabled, true, 'a button with nothing to do stays off');
});

test('no buzz is tied to scrolling, to a screen appearing or to a loop', () => {
  const files = ['app', 'src'].flatMap(dir => readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(f => /\.tsx?$/.test(f)).map(f => `${dir}/${f}`));
  let calls = 0;
  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
    const visit = (node: ts.Node) => {
      if (/\bhaptics\.(tap|success|error)\b/.test(node.getText(source)) && ts.isCallExpression(node) && /haptics\./.test(node.expression.getText(source))) {
        calls++;
        for (let up: ts.Node | undefined = node.parent; up; up = up.parent) {
          assert.ok(!ts.isForStatement(up) && !ts.isForOfStatement(up) && !ts.isForInStatement(up) && !ts.isWhileStatement(up) && !ts.isDoStatement(up), `${file}: buzz inside a loop`);
          if (ts.isCallExpression(up)) assert.doesNotMatch(up.expression.getText(source), /(^|\.)(use\w*Effect|setInterval|forEach|map)$/, `${file}: buzz inside ${up.expression.getText(source)}`);
          if (ts.isJsxAttribute(up)) assert.doesNotMatch(up.name.getText(source), /scroll|layout|change/i, `${file}: buzz on ${up.name.getText(source)}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  assert.ok(calls >= 8, `the main buttons are wired: ${calls} buzz calls found`);
});

test('saving a mailing date and filing an answer buzz success, and error when the phone cannot save', () => {
  // The two screens are large forms; what is checked is that each save names both endings.
  for (const file of ['app/(tabs)/letters/sent.tsx', 'app/(tabs)/mine/answer.tsx', 'src/KitFiles.tsx']) {
    const source = readFileSync(file, 'utf8');
    assert.match(source, /haptics\.success\(\)/, file);
    assert.match(source, /catch[^{]*\{[^}]*haptics\.error\(\)/, file);
  }
});

test('a screen that throws shows our own words and Try again, never the error text', () => {
  let retried = 0;
  const ErrorScreen = load('src/ErrorScreen.tsx', {}).ErrorScreen;
  const layout = load('app/_layout.tsx', {
    react: { useEffect: () => {}, useState: (v: unknown) => [v, () => {}] },
    'expo-splash-screen': { preventAutoHideAsync: async () => {}, hideAsync: async () => {} },
    ErrorScreen: { ErrorScreen },
  });
  const boundary = layout.ErrorBoundary({ retry: async () => { retried++; }, error: Error('account 4111-1111') });
  assert.equal(boundary.type, ErrorScreen);
  const shown = nodes(boundary.type(boundary.props));
  const words = shown.filter(n => n.type === 'Text').map(n => String(n.props.children)).join(' ');
  assert.match(words, /Something went wrong/);
  assert.doesNotMatch(JSON.stringify(shown.map(n => n.props.children)), /4111/);
  const button = shown.find(n => n.type === 'Button');
  assert.equal(button.props.label, 'Try again');
  button.props.onPress();
  assert.equal(retried, 1);
});

/** A screen with its state, its focus effect and that effect's dependencies, as React would run them. */
function screen(path: string, params: Record<string, string>, stubs: Record<string, unknown>) {
  const states: any[] = []; let at = 0;
  let focus: (() => unknown) | undefined, deps: unknown[] = [], ran: unknown[] | undefined;
  const react = {
    useState: (initial: unknown) => { const slot = at++; if (!(slot in states)) states[slot] = initial; return [states[slot], (v: any) => { states[slot] = typeof v === 'function' ? v(states[slot]) : v; }]; },
    useRef: (initial: unknown) => { const slot = at++; return (states[slot] ??= { current: initial }); },
    useEffect: () => {},
    useCallback: (fn: () => unknown, next: unknown[]) => { deps = next; return fn; },
  };
  const module = load(path, {
    react,
    'expo-router': { useLocalSearchParams: () => params, useFocusEffect: (fn: () => unknown) => { focus = fn; }, router: {} },
    'react-native': { Platform: { OS: 'ios' }, Text: 'Text', Share: {} },
    ui: { Button: 'Button', Field: 'Field', Row: 'Row', Screen: 'Screen', Sheet: 'Sheet', flushFields: async () => {} },
    ...stubs,
  });
  const render = () => { at = 0; return nodes(module.default()); };
  /** Draw, then run the focus effect if it is new or its dependencies changed, then draw again. */
  const show = async () => {
    render();
    if (!ran || deps.some((d, i) => !Object.is(d, ran![i]))) { ran = deps; focus!(); await settle(); }
    return render();
  };
  return { show };
}
const title = (shown: any[]) => shown.find(n => n.type === 'Screen')?.props.title;
const retry = (shown: any[]) => shown.find(n => n.type === 'Button' && n.props.label === 'Try again');

test('a letter that will not open says so and Try again opens it', async () => {
  let fail = true;
  const s = screen('app/(tabs)/letters/draft.tsx', { id: 'letter-1' }, {
    savedLetters: { savedLetters: async () => { if (fail) throw Error('database is locked'); return { get: async () => null }; } },
    kitTemplates: { ALL_KIT_KINDS: [], hasTrackingKit: async () => false, KIT_LOCKED_LINE: '' },
    prices: { usePrices: () => ({}) },
  });
  const words = (shown: any[]) => shown.filter(n => n.type === 'Text').map(n => String(n.props.children)).join(' ');
  let shown = await s.show();
  assert.match(words(shown), /Your letter could not be loaded\./);
  assert.ok(retry(shown));
  fail = false;
  retry(shown).props.onPress();
  shown = await s.show();
  assert.match(words(shown), /This draft could not be found/, 'it asked the phone again');
  assert.equal(retry(shown), undefined);
});

test('a Studio draft that will not open says so and Try again opens it', async () => {
  const studio = require('../src/studio');
  let fail = true;
  const s = screen('app/(tabs)/letters/studio.tsx', { situation: studio.situations[0].id, id: 'studio-1' }, {
    studio,
    studioDrafts: require('../src/studioDrafts'),
    letterQuestions: { draftWriter: () => async () => {} },
    letters: require('../src/letters'),
    mortgage: { showsUnderwriterGuide: () => false },
    seasonal: { seasonalTip: () => null },
    savedLetters: { savedLetters: async () => { if (fail) throw Error('database is locked'); return { get: async () => null }; } },
  });
  let shown = await s.show();
  assert.equal(title(shown), 'Your draft could not be opened');
  assert.equal(shown.filter(n => n.type === 'Field').length, 0, 'no empty question that would be typed over the draft she has');
  fail = false;
  retry(shown).props.onPress();
  shown = await s.show();
  assert.notEqual(title(shown), 'Your draft could not be opened');
  assert.equal(shown.filter(n => n.type === 'Field').length, 1, 'her question is back');
});
