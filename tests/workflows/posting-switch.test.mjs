// The owner's posting switch on the pin feeds (src/lib/posting-switch.mjs), proven through the
// two real Pages Functions.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';

// The Functions import JSON the way the Pages bundler allows; plain node needs this.
registerHooks({
  load(url, context, nextLoad) {
    if (!url.endsWith('.json') || url.includes('/node_modules/')) return nextLoad(url, context);
    return { format: 'module', shortCircuit: true, source: `export default ${fs.readFileSync(new URL(url), 'utf8')}` };
  },
});

const repo = path.resolve(import.meta.dirname, '../..');
const { loadPinfeed, loadQueue, pinBoards } = await import('../../src/lib/pinfeed.mjs');
const { SWITCH_URL, readSwitch, holdQueue, switchedFeed } = await import('../../src/lib/posting-switch.mjs');
const main = await import('../../functions/pinfeed.xml.js');
const boardFn = await import('../../functions/pinfeed/[board].js');

const feed = loadPinfeed(repo);
const boards = pinBoards(JSON.parse(fs.readFileSync(path.join(repo, 'data/pinterest/boards.json'), 'utf8')));
const committed = loadQueue(repo);
const sample = committed.items.find((v) => v.format === 'paper');
const pin = (n, releaseDate, more = {}) => ({ ...sample, id: `${sample.slug}-v${n}`, releaseDate, ...more });
const config = { ...committed.config, paused_from: undefined };
const answer = (post, held) => async () => Response.json({ v: 1, post, held });
const guids = (xml) => [...xml.matchAll(/<guid isPermaLink="false">([^<]+)<\/guid>/g)].map((m) => m[1]);

/** Call a real Function with the switch answering `reply`. */
async function served(reply, call) {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = (url, init) => { asked.push([url, init]); return reply(url, init); };
  try {
    const res = await call();
    return { res, xml: await res.text(), asked };
  } finally {
    globalThis.fetch = real;
  }
}
const routes = [
  ['/pinfeed.xml', () => main.onRequestGet()],
  ...boards.BOARDS.slice(1).map((b) => [b.feed, () => boardFn.onRequestGet({ params: { board: b.feed.split('/').pop() } })]),
];

test('every feed route asks the switch and answers within a minute of a change', async () => {
  assert.ok(routes.length > 1, 'there are board feeds to check');
  for (const [name, call] of routes) {
    const { res, asked } = await served(answer(true, []), call);
    assert.equal(res.status, 200, name);
    assert.equal(asked[0]?.[0], SWITCH_URL, name);
    assert.ok(asked[0][1].signal, `${name}: the ask has a time limit`);
    assert.equal(res.headers.get('x-posting-switch'), 'on', name);
    assert.ok(Number(res.headers.get('cache-control').match(/max-age=(\d+)/)[1]) <= 60, name);
  }
  const head = await served(answer(false, [['2026-12-02', null]]), () => main.onRequestHead());
  assert.equal(head.res.headers.get('x-posting-switch'), 'held');
});

test('a switch that cannot be read empties every feed, launch items included', async () => {
  const bad = [
    ['network error', async () => { throw new TypeError('fetch failed'); }],
    ['410', async () => new Response('gone', { status: 410 })],
    ['500', async () => new Response('{"v":1,"post":true,"held":[]}', { status: 500 })],
    ['not JSON', async () => new Response('<html>')],
    ['post is not a boolean', async () => Response.json({ v: 1, post: 'yes', held: [] })],
    ['another version', async () => Response.json({ v: 2, post: true, held: [] })],
    ['a bad day', async () => Response.json({ v: 1, post: true, held: [['soon', null]] })],
    ['no held list', async () => Response.json({ v: 1, post: true })],
  ];
  const full = await served(answer(true, []), () => main.onRequestGet());
  assert.ok(guids(full.xml).length > 10, 'control: a readable switch shows pins');
  for (const [why, reply] of bad) for (const [name, call] of routes) {
    const { res, xml } = await served(reply, call);
    assert.equal(res.status, 200, `${why} ${name}`);
    assert.equal(res.headers.get('x-posting-switch'), 'unreadable', `${why} ${name}`);
    assert.deepEqual(guids(xml), [], `${why} ${name}`);
    assert.match(xml, /<rss version="2.0"[\s\S]*<channel><title>[\s\S]*<\/channel><\/rss>/, `${why} ${name}`);
  }
});

test('an answer that never comes is given up on', async () => {
  // Answers far too late. The timer also keeps node running while the read waits.
  const slow = (url, { signal }) => new Promise((resolve, reject) => {
    const late = setTimeout(() => resolve(Response.json({ v: 1, post: true, held: [] })), 2000);
    signal.addEventListener('abort', () => { clearTimeout(late); reject(signal.reason); });
  });
  assert.equal(await readSwitch(slow, 20), null);
});

const at = (day) => new Date(`${day}T18:00:00Z`);
const show = async (queue, held, post, day) => {
  const res = await switchedFeed({ feed, queue, boards, board: inBoard, now: at(day), fetchImpl: answer(post, held) });
  const xml = await res.text();
  return (n) => {
    const item = xml.split('<item>').find((i) => i.includes(`approvalprep-pin-${sample.slug}-v${n}<`));
    return item ? new Date(item.match(/<pubDate>([^<]+)/)[1]).toISOString().slice(0, 10) : null;
  };
};
// The board's own rule decides which feed a pin is in; take the board that holds the sample.
const inBoard = boards.BOARDS.find((b) => b.slug === boards.boardFor(sample.path, sample.headline).slug);

test('held: pins from the hold on stay out, however long ago the stop was pressed', async () => {
  const queue = { config, items: [pin(901, '2026-12-20'), pin(902, '2026-12-23'), pin(903, '2026-12-24'), pin(904, '2026-12-30')] };
  // Marketing has been off since 2 December: pins already out before these feeds read the switch stay.
  const out = await show(queue, [['2026-12-02', null]], false, '2027-03-01');
  assert.equal(out(901), '2026-12-20');
  assert.equal(out(902), '2026-12-23');
  assert.equal(out(903), null);
  assert.equal(out(904), null);
  const bare = await show(queue, [], false, '2027-03-01');
  assert.equal(bare(903), null, 'may not post, with no dates given, is still held');
});

test('lifted: held pins come out later by the length of the hold, never all at once', async () => {
  const queue = { config, items: [pin(901, '2026-12-20'), pin(903, '2026-12-26'), pin(904, '2026-12-28'), pin(905, '2027-01-05', { redated: '2027-01-03' })] };
  const held = [['2026-12-02', '2027-01-03']]; // ten days held after these feeds began reading it
  const liftDay = await show(queue, held, true, '2027-01-03');
  assert.equal(liftDay(901), '2026-12-20');
  assert.equal(liftDay(903), null, 'nothing bursts out on the day it lifts');
  const later = await show(queue, held, true, '2027-01-07');
  assert.equal(later(903), '2027-01-05');
  assert.equal(later(904), '2027-01-07');
  assert.equal(later(905), '2027-01-05', 'a pin dated again after the lift keeps its new day');
});

test('a second hold moves what the first one had already moved', () => {
  const out = holdQueue({ config, items: [pin(901, '2026-12-28')] }, { post: true, held: [['2026-12-26', '2026-12-31'], ['2027-01-01', '2027-01-08']] });
  assert.equal(out.items[0].outOn, '2027-01-09');
});

test('the build-time copy of the feed is rendered as held', () => {
  const page = fs.readFileSync(path.join(repo, 'src/pages/pinfeed.xml.ts'), 'utf8');
  assert.match(page, /holdQueue\(loadQueue\(\), \{ post: false, held: \[\] \}\)/);
});

test('held pins released by hand are marked with the day they were dated', () => {
  const script = fs.readFileSync(path.join(repo, 'scripts/pinterest/release_held.mjs'), 'utf8');
  assert.match(script, /v\.redated = today/);
});
