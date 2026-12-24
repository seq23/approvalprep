// The header's Back, Android's Back and the iPhone's swipe all take a screen away. A box still being typed
// in ends typing first, so its last letters are saved (24 Dec 2026: only the tab bar did this).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as screens from '../src/screens';

const source = readFileSync(new URL('../src/nav.tsx', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const turn = () => new Promise<void>(done => setImmediate(done));

function nav(os: 'ios' | 'android') {
  const did: string[] = [];
  const box = { typing: false, finish: () => {} };
  const held: { prevent: boolean; go: (e: { data: { action: unknown }; repeat: () => void }) => void } = { prevent: false, go: () => {} };
  const exports: any = {};
  runInNewContext(code, { exports, require: (name: string) => {
    if (name === 'react') return { useEffect: () => {}, useSyncExternalStore: (_: unknown, read: () => unknown) => read(), default: {} };
    if (name === 'react/jsx-runtime') return { jsx: () => null, jsxs: () => null };
    if (name === 'react-native') return { BackHandler: {}, Platform: { OS: os }, Pressable: 'Pressable', Text: 'Text' };
    if (name === 'expo-router') return {
      router: { canDismiss: () => true, canGoBack: () => true, back: () => did.push('back'), navigate: () => did.push('navigate'), replace: () => did.push('replace') },
      useIsFocused: () => true, useLocalSearchParams: () => ({}), usePathname: () => '/letters/studio', Stack: {},
      usePreventRemove: (prevent: boolean, go: typeof held.go) => { held.prevent = prevent; held.go = go; },
    };
    if (name.endsWith('/theme')) return { color: {}, font: {}, type: {} };
    if (name.endsWith('/screens')) return screens;
    if (name.endsWith('/typing')) return {
      typing: () => box.typing, onTypingChange: () => () => {},
      flushFields: () => new Promise<void>(done => { box.finish = () => { box.typing = false; done(); }; }),
    };
    throw new Error(`Unexpected import: ${name}`);
  } });
  return { did, box, held, exports };
}

for (const os of ['ios', 'android'] as const) {
  test(`${os}: Back waits for the box's last letters, and a second press is not a second screen`, async () => {
    const { did, box, exports } = nav(os);
    box.typing = true;
    exports.goBack('/letters/studio');
    exports.goBack('/letters/studio');
    await turn();
    assert.deepEqual(did, [], 'the screen stays until typing has ended');
    box.finish(); await turn();
    assert.deepEqual(did, ['back']);
    exports.goBack('/letters/studio');
    assert.deepEqual(did, ['back', 'back'], 'with no box open, Back is immediate');
  });
}

test('iPhone swipe back is held while a box is being typed in, then let go once its letters are handed up', async () => {
  const { did, box, held, exports } = nav('ios');
  box.typing = true;
  exports.useBackKeys('/letters/studio');
  assert.equal(held.prevent, true);
  // As the router does: only `repeat` lets go of the screen. An action sent again by hand is held again.
  held.go({ data: { action: 'swipe' }, repeat: () => did.push('let go, then swipe') });
  await turn();
  assert.deepEqual(did, []);
  box.finish(); await turn();
  assert.deepEqual(did, ['let go, then swipe']);
});

test('the swipe is left alone when nothing is being typed, and on Android', () => {
  const quiet = nav('ios');
  quiet.exports.useBackKeys('/letters/studio');
  assert.equal(quiet.held.prevent, false);
  const android = nav('android');
  android.box.typing = true;
  android.exports.useBackKeys('/letters/studio');
  assert.equal(android.held.prevent, false);
});
