// A tap on a button while a box is open reaches the button (gate run 46369587559: the Studio's "Next question ›" tap
// landed while the answer box was open and React Native's default page scroll view spent it on closing the keyboard,
// so "Question 3 of 9" never showed). Next, Save and Send finish the box's editing themselves (src/ui.tsx flushFields),
// so every scroll view a box can sit in takes the tap: keyboardShouldPersistTaps="handled".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');
const sources = (dir: string): string[] => readdirSync(join(root, dir), { recursive: true }).map(String)
  .filter(f => /\.tsx$/.test(f)).map(f => join(root, dir, f));

test('every scroll view in the app passes a tap on a button through while a box is open', () => {
  const views = [...sources('src'), ...sources('app')].flatMap(file =>
    [...readFileSync(file, 'utf8').matchAll(/<ScrollView\b[^>]*>/g)].map(m => ({ file: file.slice(root.length + 1), tag: m[0] })));
  assert.ok(views.length >= 2, `Rule 0: found ${views.length} scroll views; the page (Screen) and the bottom sheet at least`);
  const eating = views.filter(v => !/keyboardShouldPersistTaps="handled"/.test(v.tag));
  assert.deepEqual(eating, [], 'a scroll view without keyboardShouldPersistTaps="handled" spends the first tap on closing the keyboard');
  assert.ok(views.some(v => v.file === join('src', 'ui.tsx') && /contentContainerStyle=\{s\.body\}/.test(v.tag)), 'the page every screen uses (Screen) is among them');
});
