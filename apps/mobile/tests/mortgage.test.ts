// The mortgage moment and the paid-once line (audience research, 21 Nov 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MORTGAGE_SOURCE, UNDERWRITER_CONDITIONS, showsMortgageCaution, showsUnderwriterGuide } from '../src/mortgage';
import { EXPLANATION_KIT_ID, kitForKind } from '../src/kitTemplates';
import { LETTERS } from '../src/letters';
import { situations } from '../src/studio';
import * as offers from '../src/offers';

const screen = (f: string) => fs.readFileSync(path.join(__dirname, '..', 'app/(tabs)/letters', f), 'utf8');

test('every underwriter question opens a Letter of Explanation Kit letter, each a different one', () => {
  assert.ok(UNDERWRITER_CONDITIONS.length >= 5);
  for (const c of UNDERWRITER_CONDITIONS) {
    assert.equal(kitForKind(c.kind), EXPLANATION_KIT_ID, c.kind);
    assert.match(c.asks, /\?$/, 'each row is the underwriter’s own question');
  }
  assert.equal(new Set(UNDERWRITER_CONDITIONS.map(c => c.kind)).size, UNDERWRITER_CONDITIONS.length);
});

test('the guide shows on the mortgage situation’s first question only, and the caution before a dispute only', () => {
  assert.ok(situations.some(s => s.id === 'loan'), 'the Studio still has the loan situation the guide hangs on');
  assert.equal(showsUnderwriterGuide('loan', 0), true);
  assert.equal(showsUnderwriterGuide('loan', 1), false);
  assert.equal(showsUnderwriterGuide('rental', 0), false);
  assert.equal(showsUnderwriterGuide(undefined, 0), false);
  for (const l of LETTERS) assert.equal(showsMortgageCaution(l.kind, 0), l.kind === 'bureau-dispute' || l.kind === 'follow-up', l.kind);
  assert.equal(showsMortgageCaution('bureau-dispute', 1), false);
});

test('the dispute caution cites a dated https source', () => {
  assert.match(MORTGAGE_SOURCE.url, /^https:\/\/selling-guide\.fanniemae\.com\//);
  assert.match(MORTGAGE_SOURCE.read, /^\d{4}-\d{2}-\d{2}$/);
});

test('the screens a mortgage borrower meets draw the guide and the caution', () => {
  assert.match(screen('studio.tsx'), /showsUnderwriterGuide\(situation\.id, step\)[^\n]*<UnderwriterGuide \/>/);
  assert.match(screen('[kind].tsx'), /showsMortgageCaution\(kind, step\)[^\n]*<MortgageCaution \/>/);
  assert.match(screen('unlock.tsx'), /explanation \? <UnderwriterGuide open=\{owned\} caution=\{false\} \/>/, 'the LOE Kit has no dispute letter, so no dispute caution');
});

test('a Studio question’s box follows its title: the guide sits below the box and its Next button', () => {
  const s = screen('studio.tsx');
  const field = s.indexOf('<Field label={`Question ${step + 1}');
  const next = s.indexOf("'Next question ›'");
  const guide = s.indexOf('<UnderwriterGuide');
  assert.ok(field > 0 && next > field && guide > next, 'nothing may sit between the question title and its box');
  // Between the screen opening for a question and its box there is only the short honest-limit and save lines.
  const between = s.slice(s.indexOf(': field ? <>'), field);
  assert.doesNotMatch(between, /<(UnderwriterGuide|Sheet|MortgageCaution)\b/);
});

// Each of these screens sells one thing: its heading says "paid once", so the line under the button does
// not say it again. "Each is paid once" stays where several items are listed (Home).
test('every buy button is followed by the no-subscription line, and its heading says paid once', () => {
  assert.match(offers.BUNDLE_LINE, /paid once$/);
  assert.equal(offers.PAID_ONCE_LINE, `Each is paid once. ${offers.NO_SUBSCRIPTION_LINE}`);
  assert.doesNotMatch(offers.NO_SUBSCRIPTION_LINE, /paid once/i);
  for (const f of ['unlock.tsx', 'files.tsx', 'bundle.tsx']) {
    const lines = screen(f).split('\n');
    const buy = lines.findIndex(l => /<Button primary[^\n]*act\((?:'buy'|true)\)/.test(l));
    assert.ok(buy >= 0, `${f} has no buy button`);
    assert.match(lines[buy + 1], /\{NO_SUBSCRIPTION_LINE\}/, `${f}: the no-subscription line is not under the buy button`);
    const heading = lines.find(l => /<Screen route=[^\n]*title=/.test(l))!;
    assert.match(heading, /paid once|\$\{BUNDLE_LINE\}/, `${f}: the heading no longer says paid once`);
    const body = lines.filter(l => l !== heading && /<Text\b/.test(l)).join('\n');
    assert.doesNotMatch(body, /paid once|buy once|PAID_ONCE_LINE/i, `${f}: paid once is said again under the heading`);
  }
});
