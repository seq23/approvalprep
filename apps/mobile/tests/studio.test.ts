import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { situations, studioDraft } from '../src/studio';
// @ts-ignore shared website module is JavaScript
import { studioSituations, buildLetter } from '../../../src/data/letterStudio';

test('Studio uses every website situation and produces the same first pass with copy/share only', () => {
  assert.equal(situations, studioSituations);
  assert.equal(situations.length, 9);
  const today = new Date(2026, 10, 11);
  for (const s of situations) {
    const answers = { name: 'Sample Writer', happened: 'My hours changed', now: 'My hours are steady' };
    const draft = studioDraft(s.id, answers, today);
    assert.equal(draft.text, buildLetter(s.id, answers, { today }).text);
    assert.deepEqual(draft.actions, ['copy', 'share']);
    assert.equal(draft.kitName, s.recommendationName);
    assert.ok(draft.moments.length > 0);
    assert.ok(draft.moments.every(m => m.items.length > 0));
    assert.match(draft.text, /Sample Writer/);
    assert.match(studioDraft(s.id, {}, today).text, /\[/);
  }
  assert.throws(() => studioDraft('unknown', {}));
});

test('free Studio screen saves or prints its draft but has no sent or reminder action, and dispute keeps its own path', () => {
  // Saving the draft and its PDF / print are free, as on the website ("to copy, share or print"; finding #5,
  // 14 Nov 2026); mark as sent and reminders stay with the kits.
  const screen = readFileSync(join(__dirname, '../app/(tabs)/letters/studio.tsx'), 'utf8');
  assert.doesNotMatch(screen, /letters\/sent|scheduleNotification|localReminders|markSent/);
  assert.match(screen, /saveOrPrintLetter\(letterHtml\(draft\.text, false, situation!\.label\), action, situation!\.label\)/);
  assert.match(screen, /letterHref\(store, 'bureau-dispute'\)/);
  assert.match(screen, /Clipboard.setStringAsync\(draft!\.text\)/);
  assert.match(screen, /Share.share\(\{ message: draft!\.text \}\)/);
});

test('Studio outputs do not contain private kit template sentences', t => {
  const file = process.env.APPROVALPREP_APP_TEMPLATES || join(homedir(), '.boss-os/approvalprep/app-templates/credit-letter-kit.json');
  if (!existsSync(file)) { t.diagnostic('NOTE [PRIVATE_TEMPLATES_ABSENT]: private wording comparison unavailable.'); return; }
  const kit = JSON.parse(readFileSync(file, 'utf8'));
  const sentences: string[] = kit.letters.flatMap((l: { template: string }) => l.template.split(/\{\{[^{}]*\}\}|\n|(?<=[.:?!])\s+/)).map((s: string) => s.trim()).filter((s: string) => s.length >= 60);
  assert.ok(sentences.length > 0);
  for (const s of situations) for (const sentence of sentences) assert.ok(!studioDraft(s.id, {}).text.includes(sentence), s.id);
});

// Each recommendation must reach that kit's own screen, sold on its own (her ruling 13 Nov 2026).
test('Studio recommendations reach the recommended kit itself, sold on its own in the app', async () => {
  const { PRODUCTS } = await import('../src/offers');
  let files = 0;
  for (const situation of situations) {
    const route = studioDraft(situation.id, {}).kitRoute;
    if (situation.recommendationSku === 'credit-letter-kit') {
      assert.deepEqual(route, { pathname: '/letters/unlock', params: { kit: 'credit-letter-kit' } });
    } else if (situation.recommendationSku === 'letter-of-explanation') {
      assert.deepEqual(route, { pathname: '/letters/unlock', params: { kit: 'letter-of-explanation-kit' } });
    } else { assert.deepEqual(route, { pathname: '/letters/files', params: { kit: situation.recommendationSku } }); files++; }
    // The screen it opens sells exactly the kit the Studio named, under the same name.
    const product = PRODUCTS.find(p => p.screen === route.pathname && p.params.kit === route.params.kit);
    assert.ok(product, situation.id);
    assert.equal(product!.name, studioDraft(situation.id, {}).kitName, situation.id);
  }
  assert.ok(files > 0, 'at least one Studio situation recommends a file kit');
  const screen = readFileSync(join(__dirname, '../app/(tabs)/letters/studio.tsx'), 'utf8');
  assert.match(screen, /pathname: '\/letters\/files', params: draft\.kitRoute\.params/);
  assert.match(screen, /pathname: '\/letters\/unlock', params: draft\.kitRoute\.params/);
});

// The website kits of the same name hold more documents than the kits sold in the app.
test('"What the kit adds" for a kit sold in the app lists only what that in-app kit holds', async () => {
  const { kitAdds } = await import('../src/studio');
  const { LETTERS, EXPLANATION_LETTERS } = await import('../src/letters');
  const { kindsForKit } = await import('../src/kitTemplates');
  const nameOf = new Map([...LETTERS, ...EXPLANATION_LETTERS].map(l => [l.name, l.kind]));
  for (const [sku, kit] of [['credit-letter-kit', 'credit-letter-kit'], ['letter-of-explanation', 'letter-of-explanation-kit']] as const) {
    const [letters, tracking, ...rest] = kitAdds(sku);
    assert.equal(rest.length, 0);
    assert.deepEqual(letters.items.map(name => nameOf.get(name)).sort(), [...kindsForKit(kit)].sort(), sku);
    assert.equal(tracking.items.length, 1);
  }
  for (const s of situations) {
    const inApp = s.recommendationSku === 'credit-letter-kit' || s.recommendationSku === 'letter-of-explanation';
    assert.equal(studioDraft(s.id, {}).kitRoute.pathname === '/letters/unlock', inApp, s.id);
  }
});

// "Read my draft now" (24 Dec 2026): with only the name and "what happened" answered, an explanation letter is whole:
// no blank in brackets, no line waiting on an answer that was skipped.
test('a draft read with the optional answers skipped has no blank brackets or half sentences', () => {
  const answers = { name: 'Sample Writer', happened: 'My pay stopped for two months' };
  const explanations = situations.filter(s => s.kind !== 'dispute');
  assert.equal(explanations.length, 8);
  for (const s of explanations) {
    const draft = studioDraft(s.id, answers, new Date(2026, 11, 24));
    assert.doesNotMatch(draft.text, /\[|\]|undefined|null/, s.id);
    // No line left dangling: a label with nothing after it ("Re:", "Dates:"), or a comma with nothing before or after.
    const dangling = draft.text.split('\n').filter(line => !/^(To whom it may concern:|Sincerely,)$/.test(line) && /:\s*$|,\s*$|^\s*,|\s,/.test(line));
    assert.deepEqual(dangling, [], s.id);
    assert.match(draft.text, /My pay stopped for two months\./, s.id);
  }
});
