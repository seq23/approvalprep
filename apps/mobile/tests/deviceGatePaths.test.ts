// The device gate (.github/workflows/device-gate.yml) runs when the app changes, never on a timer (her ruling 10 Dec
// 2026). "The app" is every file that ends up in the build, read here from the app's own imports as TypeScript resolves
// them (tsconfig paths, .ios/.native files, JSON), plus every relative require() (images, fonts) and every local file
// app.config.ts names (the release gate, icons). Each must sit under the gate's build-paths, and both
// triggers must list every build path, or a change to it ships without the Simulator ever opening it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';

const APP = resolve(import.meta.dirname, '..');
const ROOT = resolve(APP, '../..');
const WF = readFileSync(join(ROOT, '.github/workflows/device-gate.yml'), 'utf8');
const BUILD_PATHS = WF.match(/^\s+build-paths: (.+)$/m)![1]!.split(/\s+/);

/** Every repo file the app's build reads: what its route files and app.config.ts import, followed through the repo. */
export function bundled(app = APP, root = ROOT): string[] {
  const parsed = ts.getParsedCommandLineOfConfigFile(join(app, 'tsconfig.json'), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: d => { throw new Error(String(d.messageText)); } })!;
  const walk = (d: string): string[] => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const entries = [...walk(join(app, 'app')).filter(f => /\.[jt]sx?$/.test(f)), join(app, 'app.config.ts')];
  const program = ts.createProgram(entries, { ...parsed.options, noEmit: true, allowJs: true, resolveJsonModule: true, moduleSuffixes: ['.ios', '.native', ''] });
  const out = new Set<string>();
  const local = (from: string, spec: string) => {
    const p = resolve(dirname(from), spec);
    const hit = [p, `${p}.js`, `${p}.ts`, join(p, 'index.js')].find(f => existsSync(f) && statSync(f).isFile());
    if (hit) out.add(hit);
  };
  for (const sf of program.getSourceFiles()) {
    if (sf.fileName.includes('/node_modules/')) continue;
    out.add(sf.fileName);
    const config = sf.fileName === join(app, 'app.config.ts');
    const visit = (n: ts.Node) => {
      if (config && ts.isStringLiteralLike(n) && /^\.\.?\//.test(n.text)) local(sf.fileName, n.text);
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'require' && n.arguments[0] && ts.isStringLiteral(n.arguments[0]) && /^\.\.?\//.test(n.arguments[0].text)) local(sf.fileName, n.arguments[0].text);
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return [...out].map(f => relative(root, f)).sort();
}
const under = (f: string, paths: string[]) => paths.some(p => f === p || f.startsWith(`${p}/`));

test('every file the app build reads is under the device gate\'s build-paths', () => {
  const files = bundled();
  // Rule 0: the walk must have seen the app, never pass on an empty list.
  for (const f of ['apps/mobile/app/_layout.tsx', 'apps/mobile/app.config.ts', 'apps/mobile/scripts/release-gate.mjs', 'data/products/products.json', 'apps/mobile/store/events/in-app-events.json', 'apps/mobile/assets/icon.png'])
    assert.ok(files.includes(f), `the walk never reached ${f}`);
  assert.ok(files.some(f => f.startsWith('src/lib/')), 'the walk never reached the site\'s shared src/lib/');
  assert.deepEqual(files.filter(f => !under(f, BUILD_PATHS)), [], 'bundled files outside build-paths');
});

test('the device gate runs on app changes, never on a timer: both triggers list every build path', () => {
  const on = WF.slice(WF.indexOf('\non:'), WF.search(/\n(permissions|concurrency|jobs):/));
  assert.doesNotMatch(on, /^\s*schedule:/m, 'no daily run of unchanged code');
  const pathsOf = (trigger: string) => {
    const block = on.split(new RegExp(`^  ${trigger}:\\n`, 'm'))[1]?.split(/^  \S/m)[0] ?? '';
    return { block, paths: [...block.matchAll(/^\s+- '([^']+)'/gm)].map(m => m[1]!) };
  };
  const covers = (paths: string[], p: string) => paths.includes(p) || paths.includes(`${p}/**`);
  for (const trigger of ['pull_request', 'push']) {
    const { paths } = pathsOf(trigger);
    for (const p of [...BUILD_PATHS, 'apps/mobile/scripts/device-gate', '.github/workflows/device-gate.yml'])
      assert.ok(covers(paths, p), `${trigger} paths miss ${p}`);
  }
  assert.match(pathsOf('push').block, /branches: \[main, 'device-gate\/mutate\*\*'\]/);
});

test('a store build waits for an iPad Air 11-inch walk; ordinary landings walk the iPhone only', () => {
  const store = readFileSync(join(ROOT, '.github/workflows/ios-store-build.yml'), 'utf8');
  const job = (name: string) => store.slice(store.indexOf('\njobs:\n')).split(/\n(?=  [a-z][\w-]*:\n)/).find(j => j.startsWith(`  ${name}:\n`))!;
  assert.match(job('ipad'), /^ +device: iPad Air 11-inch$/m);
  assert.match(job('ipad'), /^ +gate-dir: scripts\/device-gate\/ipad$/m);
  assert.equal(job('ipad').match(/^ +build-paths: (.+)$/m)![1], BUILD_PATHS.join(' '), 'the iPad walks the app the iPhone walks');
  assert.match(job('build'), /^ +needs: ipad$/m);
  assert.match(job('build'), /needs\.ipad\.result == 'success' \|\| \(needs\.ipad\.result == 'skipped' && \(inputs\.fixture_trace == 'true' \|\| inputs\.simulator\)\)/);
  assert.doesNotMatch(WF, /iPad/, 'device-gate.yml is the iPhone gate');
  assert.equal(new Set([...(WF + store).matchAll(/gate\.yml@([0-9a-f]{40})/g)].map(m => m[1])).size, 1, 'one release of device-gate');
});
