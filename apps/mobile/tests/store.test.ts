import { test } from 'node:test';
import assert from 'node:assert/strict';
import listing from '../store/listing.json';
import fs from 'node:fs';
import path from 'node:path';
import { softMin } from '../../../scripts/lib/soft-limit.mjs';

const playFull = fs.readFileSync(path.join(__dirname, '../store/google-play/full-description.txt'), 'utf8');

test('the store listing fits Apple and Google limits', () => {
  assert.ok(listing.name.length <= 30, `name ${listing.name.length}`);
  assert.ok(listing.subtitle.length <= 30, `subtitle ${listing.subtitle.length}`);
  assert.ok(listing.keywords.length <= 100, `keywords ${listing.keywords.length}`);
  assert.ok(listing.play_short_description.length <= 80, `play short ${listing.play_short_description.length}`);
});

test('keywords: commas only, no repeats, nothing already in the name or subtitle, no competitor names', () => {
  assert.doesNotMatch(listing.keywords, /\s/);
  const words = listing.keywords.split(',');
  assert.ok(words.every(Boolean), 'no empty entry');
  assert.equal(new Set(words).size, words.length, 'no repeated word');
  const shown = new Set(`${listing.name} ${listing.subtitle}`.toLowerCase().match(/[a-z0-9]+/g));
  for (const w of words) assert.ok(!shown.has(w), `${w} is already indexed from the name or subtitle`);
  assert.doesNotMatch(listing.keywords, /lexington|saint|versio|dovly|kikoff|credit ?karma|experian|equifax|transunion|dispute ?beast/i);
  // R-ADV-13 and Apple 2.3.7 (store review 27 Nov 2026): no removal promise and nothing the app does not have
  // (there is no "609 letter"; ApprovalPrep has no collections tool).
  for (const w of words) assert.doesNotMatch(w, /^(delete|deletion|remove|removal|erase|609|collections|fix|repair)$/i, `${w} promises a result or names something the app lacks`);
});

test('the Play listing fits Google limits and carries no hashtags', () => {
  // 4,000 is Google's limit (hard); the 200 floor is our own length, so it only warns (no-petty-tests).
  assert.ok(playFull.trim().length > 0 && playFull.length <= 4000, `play full ${playFull.length}`);
  softMin(playFull.trim().length, 200, 'Play full description');
  for (const text of [playFull, listing.play_short_description]) assert.doesNotMatch(text, /#\w/, 'Play forbids hashtags (and never #creditrepair)');
});

// 500 characters a language is Google's limit (hard). The notes sit in a folder named for the version, so a version
// bump with no notes written for it fails here. The Play listing has one language, en-US.
test('this version has its What\'s New for the Play listing, within Google\'s 500', async () => {
  const { default: config } = await import('../app.config');
  const notes = fs.readFileSync(path.join(__dirname, `../store/google-play/whats-new/${config.version}/en-US.txt`), 'utf8').trim();
  assert.ok(notes.length > 0 && [...notes].length <= 500, `what's new ${notes.length}`);
});

test('Android build blocks permissions the app never uses (Play declarations stay true)', async () => {
  const { default: config } = await import('../app.config');
  const blocked = config.android?.blockedPermissions ?? [];
  for (const p of ['SYSTEM_ALERT_WINDOW', 'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE', 'RECORD_AUDIO', 'CAMERA', 'ACCESS_FINE_LOCATION', 'READ_CONTACTS'])
    assert.ok(blocked.includes(`android.permission.${p}`), `${p} must be blocked`);
});

// Every slot the stores allow is filled (her rule 29 Nov 2026), at the exact size, with no alpha channel (App Store
// Connect refuses transparency; Play wants 24-bit PNG). iPhone only (supportsTablet: false), English only.
for (const [what, dir, size, count] of [
  ['App Store screenshots (6.9-inch iPhone)', '../store/app-store', [1320, 2868], 10],
  ['Google Play phone screenshots', '../store/google-play/screenshots', [1080, 1920], 8],
] as const) {
  test(`${what}: all ${count} slots filled, ${size.join(' x ')} RGB PNGs`, () => {
    const d = path.join(__dirname, dir);
    const shots = fs.readdirSync(d).filter((f) => f.endsWith('.png'));
    assert.equal(shots.length, count, `${shots.length} ${what}, the store takes ${count}`);
    for (const f of shots) {
      const png = fs.readFileSync(path.join(d, f));
      assert.equal(png.subarray(1, 4).toString('latin1'), 'PNG', `${f} is not a PNG`);
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [...size], `${f} size`);
      assert.equal(png[25], 2, `${f} has an alpha channel or is not RGB (colour type ${png[25]})`);
    }
  });
}
test('Google Play feature graphic is a 1024 x 500 RGB PNG', () => {
  const png = fs.readFileSync(path.join(__dirname, '../store/google-play/feature-graphic.png'));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1024, 500]);
  assert.equal(png[25], 2, `colour type ${png[25]}`);
});

// Apple 2.3.7 (ApprovalPrep 1.0.1 rejected 10 Dec 2026): screenshots and Apple metadata other than the description
// name no price, fee, discount or "free". The screen list is the set captured without any price on screen.
const PRICE = /\$|\bfree\b|\bprice|\bfees?\b|\bdiscount|\bcheap|\bpay\b|\bpaid\b/i;
const PRICE_FREE_SCREENS = new Set(['dispute-q1', 'dispute-q3-bureau', 'dispute-q4-account', 'dispute-q5-shows', 'dispute-q6-why',
  'dispute-q7-proof', 'dispute-draft-top', 'my-letters-kit', 'my-letters-sent-detail', 'answer-record']);
test('store shots and Apple metadata carry no price reference (Apple 2.3.7)', async () => {
  const board = JSON.parse(fs.readFileSync(path.join(__dirname, '../scripts/store-shots/storyboard.json'), 'utf8'));
  for (const shot of [...board.appstore, ...board.play, board.feature]) {
    for (const text of [shot.kicker, shot.head, shot.sub].filter(Boolean)) assert.doesNotMatch(text, PRICE, `"${text}" names a price`);
    assert.ok(PRICE_FREE_SCREENS.has(shot.screen), `${shot.screen} shows a price or "free" on screen`);
  }
  for (const k of ['name', 'subtitle', 'keywords', 'promotional_text'] as const) assert.doesNotMatch(listing[k], PRICE, `${k} names a price`);
});
