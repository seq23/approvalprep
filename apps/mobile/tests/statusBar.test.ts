// The app's screens are cream whatever the phone's setting, so the status bar must ask for dark icons.
// Android drew the clock and battery white on cream (24 Dec 2026), which could not be read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

test('the root layout asks for dark status bar icons on every screen', () => {
  const source = readFileSync(new URL('../app/_layout.tsx', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports: any = {};
  const jsx = (type: any, props: any) => ({ type, props });
  const shim: Record<string, unknown> = {
    'react': { useEffect: () => {} },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { Platform: { OS: 'android' }, StatusBar: 'StatusBar', View: 'View' },
    'expo-router': { Stack: 'Stack' },
    'expo-splash-screen': { preventAutoHideAsync: async () => {}, hideAsync: async () => {} },
    'react-native-safe-area-context': { SafeAreaProvider: 'SafeAreaProvider' },
    '@expo-google-fonts/archivo': { useFonts: () => [true, null] },
    '@expo-google-fonts/atkinson-hyperlegible-next': {},
    '@expo-google-fonts/ibm-plex-mono': {},
    '../src/theme': { color: {} },
    '../src/ErrorScreen': { ErrorScreen: 'ErrorScreen' },
    '../src/askForRating': { noteAppOpened: async () => {} },
  };
  runInNewContext(code, { exports, require: (name: string) => { assert.ok(name in shim, `unexpected import ${name}`); return shim[name]; }, Promise });
  const found: any[] = [];
  const walk = (node: any): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node?.props) return;
    if (node.type === 'StatusBar') found.push(node.props);
    walk(node.props.children);
  };
  walk(exports.default());
  assert.equal(found.length, 1, 'one status bar setting, at the root');
  assert.equal(found[0].barStyle, 'dark-content');
});
