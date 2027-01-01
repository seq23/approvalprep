#!/usr/bin/env node
// Brand social posts (Instagram @approvalprep via ApprovalPrep's own Buffer, shared with Threads). Fails if:
// 1. no carousel can be made from the pin copy, or one is not cover -> 2 checklist slides
//    -> (letter) -> Letter Studio close, or prints a price;
// 2. a credit carousel misses the self-help line on any slide or in its caption (R-ADV-13);
// 3. a hashtag set breaks the mix (2 broad, 3+ mid at 100k-2M posts), lacks a count or date,
//    or any post carries a banned credit-repair tag (R-ADV-13);
// 4. the Buffer queue rule lets a channel pass per_channel_queue_max or the organisation
//    pass its scheduled-post limit, re-posts a post, or passes the week's count, or a post
//    gone from Buffer before its time (the 18 Nov 2026 channel move) is not queued again;
// 5. switched off, the job does anything but print OUTPUT ... OFF; switched on with no
//    token, it is anything but the named stop BUFFER_TOKEN_MISSING;
// 6. the music generator gives silence or a different track for the same week.
// Run by validate:all (registered HARD_FAIL in _repo_validation_registry.json).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { forgetVanished, planWeek, postInput, readState } from '../brand_social/buffer_queue.mjs';
import { CREDIT_LINE, carouselFor, carouselSlugs, hashtagsFresh, postText, roomInQueue, videoFor } from '../brand_social/posts.mjs';
import { synth, concatSeconds } from '../brand_social/music.mjs';
import { softMin } from '../lib/soft-limit.mjs';

const plan = JSON.parse(fs.readFileSync('data/brand-social/plan.json', 'utf8'));
const tags = JSON.parse(fs.readFileSync('data/brand-social/hashtags.json', 'utf8'));
const fails = [];
const check = (name, fn) => { try { fn(); } catch (e) { fails.push(`${name}: ${e.message.split('\n')[0]}`); } };

const slugs = carouselSlugs();
const carousels = slugs.map((s) => carouselFor(s, tags)).filter(Boolean);
// Counts of our own carousels and tags only warn (no-petty-tests); none at all still fails.
check('carousels exist', () => { assert.ok(carousels.length > 0, 'no carousels'); softMin(carousels.length, 10, 'carousels'); });
for (const c of carousels) {
  check(`${c.id} shape`, () => {
    const kinds = c.slides.map((s) => s.kind);
    assert.equal(kinds[0], 'cover'); assert.equal(kinds.at(-1), 'close');
    assert.deepEqual(kinds.filter((k) => k === 'list').length, 2);
    assert.match(c.slides.at(-1).primary, /^Draft free in the Letter Studio/);
    assert.equal((JSON.stringify(c).match(/\$\d/g) ?? []).length, 0, 'prints a price');
  });
  if (c.credit) check(`${c.id} credit line`, () => { for (const s of c.slides) assert.equal(s.credit, CREDIT_LINE); assert.ok(c.caption.includes(CREDIT_LINE)); });
  check(`${c.id} tags`, () => {
    const text = postText(c, 'instagram').toLowerCase();
    for (const b of tags.banned) assert.ok(!text.includes(b.toLowerCase()), `banned ${b}`);
    assert.ok(c.hashtags.length > 0, 'no hashtags');
    softMin(c.hashtags.length, 5, `${c.id} hashtags`);
  });
}
check('credit carousels exist', () => assert.ok(carousels.some((c) => c.credit)));
for (const [name, set] of Object.entries(tags.sets)) check(`hashtag set ${name}`, () => {
  assert.equal(set.filter((t) => t.tier === 'broad').length, 2);
  const mid = set.filter((t) => t.tier === 'mid');
  assert.ok(mid.length >= 3);
  for (const t of mid) assert.ok(t.posts >= 100_000 && t.posts <= 2_000_000, `${t.tag} ${t.posts}`);
  for (const t of set) { assert.match(t.tag, /^#[a-z0-9]+$/); assert.match(t.as_of, /^\d{4}-\d\d-\d\d$/); assert.ok(Number.isFinite(t.posts)); }
});
check('hashtags expire monthly', () => {
  assert.equal(hashtagsFresh(tags, tags.read_on), true);
  assert.equal(hashtagsFresh(tags, new Date(Date.parse(tags.refresh_by) + 86_400_000)), false);
});
// Staleness warns here (a month's refresh must not turn every PR red); the weekly run still stops (queue_posts.mjs).
if (!hashtagsFresh(tags, Date.now())) console.warn(`[brand-social] NAMED NOTE BRAND_SOCIAL_HASHTAGS_STALE: hashtags.json was due a refresh on ${tags.refresh_by}; the weekly post run will stop until it is re-read`);
check('a stale hashtag file warns in validate but still stops the weekly run', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bs-stale-')), 'plan.json');
  fs.writeFileSync(file, JSON.stringify({ ...plan, enabled: true }));
  const late = new Date(Date.parse(tags.refresh_by) + 86_400_000).toISOString();
  const go = (extra) => spawnSync('node', ['scripts/brand_social/queue_posts.mjs', '--render'], { encoding: 'utf8', env: { ...process.env, BRAND_SOCIAL_PLAN: file, BRAND_SOCIAL_DRY_RUN: '1', BRAND_SOCIAL_NOW: late, ...extra } });
  const weekly = go({ BRAND_SOCIAL_VALIDATE: '' });
  assert.equal(weekly.status, 1, 'weekly run must stop on a stale file');
  assert.match(weekly.stderr, /NAMED STOP: BRAND_SOCIAL_HASHTAGS_STALE/);
  assert.equal(weekly.stdout, '');
  const ci = go({ BRAND_SOCIAL_VALIDATE: '1' });
  assert.equal(ci.status, 0, ci.stderr);
  assert.match(ci.stderr, /NAMED NOTE BRAND_SOCIAL_HASHTAGS_STALE/);
  assert.match(ci.stdout, /dry run - would draw/);
});
check('queue limits', () => {
  assert.equal(roomInQueue({ channelScheduled: 0, orgScheduled: 9, perChannelMax: 3, orgLimit: 10 }), 1);
  assert.equal(roomInQueue({ channelScheduled: 3, orgScheduled: 3, perChannelMax: 3, orgLimit: 10 }), 0);
  // The video's AI answer is written when it is recorded; these shape checks give it one.
  const video = { ...videoFor(5, tags), madeWithAI: false };
  const state = { orgLimit: 10, orgScheduled: 0, channels: { instagram: { scheduled: 0 } } };
  const picks = planWeek({ plan, carousels, video, ledger: { posts: { [carousels[0].id]: { instagram: { week: 4 } } } }, week: 5, state, roomInQueue });
  assert.equal(picks.instagram.length, plan.posts_per_week);
  assert.equal(picks.instagram[0].id, video.id);
  assert.ok(!picks.instagram.some((p) => p.id === carousels[0].id), 're-posts');
  const input = postInput(carousels[0], 'instagram', 'ch', (p, f) => `https://approvalprep.com/social/${p.id}/${f}`, postText(carousels[0], 'instagram'));
  assert.equal(input.metadata.instagram.type, 'post', "Buffer refuses 'carousel' (18 Nov 2026 live run)");
  assert.equal(input.mode, 'addToQueue');
  const reel = postInput(video, 'instagram', 'ch', (p, f) => `https://approvalprep.com/social/${p.id}/${f}`, postText(video, 'instagram'));
  assert.deepEqual(Object.keys(reel.assets[0].video), ['url'], 'Buffer refuses thumbnailUrl (18 Nov 2026 live run)');
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-'));
const run = (enabled) => {
  const file = path.join(dir, `plan-${enabled}.json`);
  fs.writeFileSync(file, JSON.stringify({ ...plan, enabled }));
  return spawnSync('node', ['scripts/brand_social/queue_posts.mjs', '--queue'], {
    encoding: 'utf8',
    env: { ...process.env, BRAND_SOCIAL_PLAN: file, BUFFER_APPROVALPREP_ACCESS_TOKEN: '', BRAND_SOCIAL_VALIDATE: '1' },
  });
};
check('off says OFF', () => {
  const r = run(false);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^OUTPUT brand-social queue \(ApprovalPrep\): OFF/);
});
check('the real entrypoint loads and names the week', () => {
  const file = path.join(dir, 'plan-dry.json');
  fs.writeFileSync(file, JSON.stringify({ ...plan, enabled: true }));
  const out = execFileSync('node', ['scripts/brand_social/queue_posts.mjs', '--render'], { encoding: 'utf8', env: { ...process.env, BRAND_SOCIAL_PLAN: file, BRAND_SOCIAL_DRY_RUN: '1', BRAND_SOCIAL_VALIDATE: '1' } });
  assert.match(out, /^OUTPUT brand-social render \(ApprovalPrep\): dry run - would draw ap-studio-video-w\d+, ap-/);
});
check('on without a token is a named stop (red run) and reports no queue output', () => {
  const r = run(true);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /NAMED STOP: BUFFER_TOKEN_MISSING.*nothing queued/);
  assert.equal(r.stdout, '');
});
check('music', () => {
  const [a] = synth({ preset: 'approvalprep', seconds: 3, week: 0 });
  const [b] = synth({ preset: 'approvalprep', seconds: 3, week: 0 });
  assert.ok(Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length) > 0.01, 'silent');
  assert.deepEqual(Array.from(a.slice(0, 1000)), Array.from(b.slice(0, 1000)));
});

// Buffer answers a multi-status filter with nothing (18 Nov 2026: 0 while 6 were scheduled); the queue count must still see them.
try {
  const posts = [{ id: 'a', channelId: 'ig', status: 'scheduled' }, { id: 'b', channelId: 'ig', status: 'sending' }];
  const call = async (q) => {
    if (q.includes('account')) return { account: { organizations: [{ id: 'o', limits: { scheduledPosts: 10 } }] } };
    if (q.includes('channels')) return { channels: Object.values(plan.channels).map((c) => ({ id: 'ig', service: c.service, name: c.name })) };
    const wanted = q.match(/status:\[([^\]]*)\]/)[1].split(',').map((x) => x.trim());
    if (wanted.length !== 1) return { posts: { edges: [] } };
    return { posts: { edges: posts.filter((p) => p.status === wanted[0]).map((node) => ({ node })) } };
  };
  const state = await readState(call, plan);
  assert.equal(state.orgScheduled, 2);
  assert.equal(state.channels.instagram.scheduled, 2);
} catch (e) { fails.push(`queue read sees every scheduled post: ${e.message.split('\n')[0]}`); }

check('a post gone from Buffer before its time is queued again; a sent one is not', () => {
  const now = Date.parse('2026-11-19T03:00:00Z');
  const ledger = { posts: {
    v: { instagram: { buffer_id: 'sent', due_at: '2026-11-19T00:54:00Z', week: 45 } },
    c1: { instagram: { buffer_id: 'lost', due_at: '2026-11-19T16:21:00Z', week: 45 } },
    c2: { instagram: { buffer_id: 'kept', due_at: '2026-11-25T01:34:00Z', week: 45 } },
  } };
  assert.deepEqual(forgetVanished(ledger, new Set(['kept']), now), ['c1 instagram']);
  assert.deepEqual(Object.keys(ledger.posts).sort(), ['c2', 'v']);
  const state = { orgLimit: 10, orgScheduled: 7, channels: { instagram: { scheduled: 1 } } };
  const picks = planWeek({ plan, carousels: [{ id: 'c1', madeWithAI: false }, { id: 'c9', madeWithAI: false }], video: { id: 'v', madeWithAI: false }, ledger, week: 45, state, roomInQueue });
  assert.deepEqual(picks.instagram.map((p) => p.id), ['c1'], 'the lost carousel goes again, the sent video does not');
  assert.equal(forgetVanished({ posts: {} }, new Set(), now).length, 0);
});

check('the renderer needs only ffmpeg, and reads length from the concat list', () => {
  assert.ok(Math.abs(concatSeconds("file 'a'\nduration 2.6\nfile 'b'\nduration 3\nfile 'b'\n") - 5.6) < 1e-9);
  const src = fs.readFileSync('scripts/brand_social/render_posts.mjs', 'utf8');
  assert.deepEqual([...new Set([...src.matchAll(/exec(?:File)?Sync\('([^']+)'/g)].map((m) => m[1]))], ['ffmpeg'], 'static ffmpeg has no ffprobe (18 Nov 2026 run)');
});

if (fails.length) { for (const f of fails) console.error(`[brand-social] FAIL ${f}`); process.exit(1); }
console.log(`[brand-social] PASS ${carousels.length} carousels, ${Object.keys(tags.sets).length} hashtag sets, queue limits, OFF switch, music`);
