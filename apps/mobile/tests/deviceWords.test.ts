// The app runs on iPad too (App Review reads it there), so no on-screen line may call the device a phone.
// Reads the words the code puts on screen (string and JSX text, never comments) with TypeScript's own parser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const ROOT = join(import.meta.dirname, '..');

// "phone" that is true on any device: a phone number someone types or prints, a phone call, and the web
// preview's lines about the separate phone app.
const TRUE_USES = /\bphone (?:number|call)s?\b|\b(?:the|our) phone app\b/gi;
// A name in code, not words: one token with - _ . or / in it (a lock name, a file, an import path).
const CODE_NAME = /^\S*[-_./]\S+$/;

function screenWords(file: string): { line: number; words: string }[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const out: { line: number; words: string }[] = [];
  const visit = (node: ts.Node) => {
    const literal = ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node);
    if (literal) out.push({ line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, words: node.text.replace(/\s+/g, ' ') });
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

const files = ['app', 'src'].flatMap((dir) => readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
  .filter((name) => /\.tsx?$/.test(name)).map((name) => join(ROOT, dir, name)));

const captions = (JSON.parse(readFileSync(join(ROOT, 'scripts/store-shots/storyboard.json'), 'utf8')) as unknown);

function everyString(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap(everyString) : [];
}

test('no on-screen line or store screenshot caption calls the device a phone', () => {
  const lines = files.flatMap((file) => screenWords(file).map((w) => ({ at: `${relative(ROOT, file)}:${w.line}`, words: w.words })));
  assert.ok(lines.some((l) => l.words.includes('this device')), 'the screens were not read');
  const wrong = [...lines, ...everyString(captions).map((words) => ({ at: 'scripts/store-shots/storyboard.json', words }))]
    .filter((l) => !CODE_NAME.test(l.words) && /\bphones?\b/i.test(l.words.replace(TRUE_USES, '')))
    .map((l) => `${l.at}: ${l.words}`);
  assert.deepEqual(wrong, []);
});
