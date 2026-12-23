// The owner's Pinterest pause (data/pinterest/queue.json config.paused_from, 23 Dec 2026).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { loadPinfeed, loadQueue, pinBoards, renderBoardFeedAt, renderFeedAt } from '../../src/lib/pinfeed.mjs';

const repo = path.resolve(import.meta.dirname, '../..');
const feed = loadPinfeed(repo);
const boards = pinBoards(JSON.parse(fs.readFileSync(path.join(repo, 'data/pinterest/boards.json'), 'utf8')));
const committed = loadQueue(repo);
const LATER = new Date('2027-06-01T18:00:00Z');

const sample = committed.items.find((v) => v.format === 'paper');
const pin = (n, releaseDate) => ({ ...sample, id: `${sample.slug}-v${n}`, releaseDate });
const fixture = (pausedFrom) => ({
  config: { ...committed.config, paused_from: pausedFrom },
  items: [pin(901, '2026-12-20'), pin(902, '2026-12-23'), pin(903, '2026-12-30')],
});
const guids = (xml) => [...xml.matchAll(/<guid isPermaLink="false">([^<]+)<\/guid>/g)].map((m) => m[1]);
/** Every guid any feed shows at `now`: the site feed and each board feed, each checked alone. */
const feeds = (queue, now) => [['site', guids(renderFeedAt(feed, queue, now))], ...boards.BOARDS.map((b) => [b.slug, guids(renderBoardFeedAt(feed, queue, boards, b, now))])];
const shown = (list, n) => list.filter(([, g]) => g.includes(`approvalprep-pin-${sample.slug}-v${n}`)).map(([name]) => name);

test('paused: nothing dated on or after paused_from is in the site or a board feed, earlier pins stay', () => {
  const out = feeds(fixture('2026-12-23'), LATER);
  assert.equal(shown(out, 901).length, 2, 'the released pin stays in the site feed and its board feed');
  assert.deepEqual(shown(out, 902), [], 'the pin dated on paused_from');
  assert.deepEqual(shown(out, 903), [], 'the pin dated after paused_from');
  const open = feeds(fixture(undefined), LATER);
  assert.equal(shown(open, 902).length, 2, 'control: without the setting the same pin is out');
  assert.equal(shown(open, 903).length, 2);
});

test('a paused_from that is not a date releases nothing', () => {
  const out = feeds(fixture('23 Dec 2026'), LATER);
  for (const n of [901, 902, 903]) assert.deepEqual(shown(out, n), []);
});

test('removing the setting releases none of the skipped backlog', () => {
  const resumed = { ...committed, config: { ...committed.config } };
  delete resumed.config.paused_from;
  assert.deepEqual(feeds(resumed, LATER), feeds(committed, LATER));
});

for (const [script, args, status] of [
  ['refill_queue.mjs', [], 0],
  ['refill_queue.mjs', ['--start-today', '--force'], 0],
  ['release_held.mjs', [], 1],
]) {
  test(`paused: ${script} ${args.join(' ')} schedules and writes nothing`, (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pin-pause-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.mkdirSync(path.join(dir, 'data/pinterest'), { recursive: true });
    const file = path.join(dir, 'data/pinterest/queue.json');
    const before = JSON.stringify({ config: { ...committed.config, paused_from: '2026-12-23' }, items: [pin(901, '2026-12-20')], held: [pin(902, null)] });
    fs.writeFileSync(file, before);
    const run = spawnSync(process.execPath, [path.join(repo, 'scripts/pinterest', script), ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, PINFEED_NOW: '2026-12-24T18:00:00Z', GITHUB_ACTIONS: '' } });
    assert.equal(run.status, status, run.stderr);
    assert.match(run.stdout + run.stderr, /PINTEREST_PAUSED_FROM/);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
  });
}

test('a batch added while pins wait in queue.held never reuses their ids', async () => {
  const { appendBatch, pinPages } = await import('../../scripts/pinterest/refill_queue.mjs');
  const queue = structuredClone(committed);
  delete queue.config.paused_from;
  const page = pinPages().find((p) => queue.items.some((v) => v.slug === p.slug));
  const last = queue.items.filter((v) => v.slug === page.slug).pop();
  const next = Number(last.id.split('-v').pop()) + 1;
  queue.held = [{ ...last, id: `${page.slug}-v${next}`, releaseDate: null }];
  appendBatch(queue, [page], new Date('2027-01-10T18:00:00Z'));
  const ids = [...queue.items, ...queue.held].map((v) => v.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(queue.items.some((v) => Number(v.id.split('-v').pop()) > next && v.slug === page.slug), 'the batch was added');
});
