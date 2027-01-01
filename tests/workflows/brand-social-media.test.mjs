import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { noteHold, planWeek, postInput, waitLive } from '../../scripts/brand_social/buffer_queue.mjs';
import { aiRecord, carouselFor, carouselSlugs, postText, roomInQueue, videoFor } from '../../scripts/brand_social/posts.mjs';
import { readAiAnswer } from '../../scripts/brand_social/render_posts.mjs';

const urls = ['https://approvalprep.example/social/post/video.mp4'];
const answer = (status) => async () => new Response(null, { status });

test('brand social waits for deployed media and reports an expected hold only on the first pass', async () => {
  const options = { waitMs: 0, fetchImpl: answer(404) };
  await assert.rejects(waitLive(urls, { ...options, deferMissing: true }), {
    code: 'BRAND_SOCIAL_MEDIA_NOT_LIVE',
    exitCode: 0,
  });
  await assert.rejects(waitLive(urls, options), {
    code: 'BRAND_SOCIAL_MEDIA_NOT_LIVE',
    exitCode: 1,
  });
  await assert.rejects(waitLive(urls, { ...options, deferMissing: true, fetchImpl: answer(503) }), {
    exitCode: 1,
  });
  await assert.rejects(waitLive([], options), { code: 'BRAND_SOCIAL_NO_MEDIA', exitCode: 1 });
  await waitLive(urls, { ...options, fetchImpl: answer(200) });
});

test('a first pass held for the deploy skips the receipts step; any other stop still sends or fails', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hold-')), 'out');
  fs.writeFileSync(file, '');
  const stop = (options) => waitLive(urls, { waitMs: 0, fetchImpl: answer(404), ...options }).catch((e) => e);
  noteHold(await stop({ deferMissing: false }), file);
  noteHold({ code: 'BRAND_SOCIAL_ALREADY_QUEUED', exitCode: 0 }, file);
  assert.equal(fs.readFileSync(file, 'utf8'), '');
  noteHold(await stop({ deferMissing: true }), file);
  assert.equal(fs.readFileSync(file, 'utf8'), 'held=1\n');

  const workflow = fs.readFileSync(new URL('../../.github/workflows/brand-social-posts.yml', import.meta.url), 'utf8');
  const step = (name) => workflow.split('      - name: ').find((s) => s.startsWith(name));
  assert.match(step('Queue them in Buffer'), /^ {8}id: queue$/m);
  assert.match(step('Send confirmed receipts'), /if: .*steps\.queue\.outputs\.held != '1'/);
});

// Every video record answers "made with AI: yes or no"; no answer, no load (1 Jan 2027).
const mediaUrl = (p, f) => `https://approvalprep.example/social/${p.id}/${f}`;
const hashtags = JSON.parse(fs.readFileSync(new URL('../../data/brand-social/hashtags.json', import.meta.url), 'utf8'));
const plan = JSON.parse(fs.readFileSync(new URL('../../data/brand-social/plan.json', import.meta.url), 'utf8'));
const carousel = () => carouselFor(carouselSlugs()[0], hashtags);

test('Buffer is sent the answer on the record, and a post with no true or false answer is refused', () => {
  const video = videoFor(5, hashtags);
  for (const platform of ['instagram', 'tiktok']) {
    for (const madeWithAI of [true, false]) {
      assert.equal(postInput({ ...video, madeWithAI }, platform, 'ch', mediaUrl).metadata[platform].isAiGenerated, madeWithAI);
    }
    for (const madeWithAI of [undefined, null, 'no', 0]) {
      assert.throws(() => postInput({ ...video, madeWithAI }, platform, 'ch', mediaUrl), { code: 'BRAND_SOCIAL_NO_AI_ANSWER' });
    }
  }
  assert.equal(carousel().madeWithAI, false);
  assert.equal('madeWithAI' in video, false, 'a video has no answer until it is recorded');
});

test('only the unanswered post is held; the rest are planned', () => {
  const state = { orgLimit: 10, orgScheduled: 0, channels: { instagram: { scheduled: 0 } } };
  const video = videoFor(5, hashtags);
  const picks = planWeek({ plan, carousels: [carousel()], video, ledger: { posts: {} }, week: 5, state, roomInQueue });
  assert.deepEqual(picks.instagram.map((p) => p.id), [carousel().id]);
});

test('an AI-made caption ends "Made with AI", one not made with AI does not', () => {
  const video = videoFor(5, hashtags);
  assert.equal(postText({ ...video, madeWithAI: true }, 'instagram').split('\n').at(-1), 'Made with AI');
  assert.doesNotMatch(postText({ ...video, madeWithAI: false }, 'instagram'), /Made with AI/);
});

test('the video answer comes from what the recorded tool said; no statement or no file is no answer', () => {
  const component = fs.readFileSync(new URL('../../src/components/LetterStudio.astro', import.meta.url), 'utf8');
  const statement = component.match(/<p class="ap-selfhelp">([^<]*)<\/p>/)[1];
  assert.deepEqual(aiRecord([statement]), { madeWithAI: false, readBy: 'tool-statement' }, 'the live tool still says what the recorder reads');
  assert.equal(aiRecord(['Self-help templates.']), null);
  assert.equal(aiRecord([]), null);

  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-'));
  const saved = (body) => { fs.mkdirSync(path.join(out, 'v'), { recursive: true }); fs.writeFileSync(path.join(out, 'v', 'ai.json'), body); return readAiAnswer('v', out); };
  assert.equal(readAiAnswer('v', out), undefined);
  assert.equal(saved('{"madeWithAI":false}'), false);
  assert.equal(saved('{"madeWithAI":true}'), true);
  assert.equal(saved('{"madeWithAI":"no"}'), undefined);
  assert.equal(saved('not json'), undefined);
});

// The real entrypoint, with Buffer and the media files stood in for: nothing leaves this machine, and
// createPost answers with an error so the ledger is never written.
test('the real queue run holds a video with no answer, says so, is red, and still loads the rest', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-'));
  const file = path.join(dir, 'plan.json');
  fs.writeFileSync(file, JSON.stringify({ ...plan, enabled: true }));
  const stub = path.join(dir, 'buffer-stub.mjs');
  fs.writeFileSync(stub, `
    let clock = Date.parse('2030-04-08T12:00:00Z');
    Date.now = () => clock;
    globalThis.fetch = async (url, init) => {
      if (!String(url).includes('api.buffer.com')) {
        clock += 3_600_000; // the media wait is over after one look
        return new Response(null, { status: Number(process.env.STUB_MEDIA) });
      }
      const { query, variables } = JSON.parse(init.body);
      const reply = (data) => new Response(JSON.stringify(data), { status: 200 });
      if (query.includes('account')) return reply({ data: { account: { organizations: [{ id: 'o', limits: { scheduledPosts: 10 } }] } } });
      if (query.includes('channels(')) return reply({ data: { channels: ${JSON.stringify(Object.values(plan.channels).map((c, i) => ({ id: `ch${i}`, ...c })))} } });
      if (query.includes('posts(')) return reply({ data: { posts: { edges: [], pageInfo: { hasNextPage: false } } } });
      console.log('SENT ' + JSON.stringify(variables));
      return reply({ errors: [{ message: 'stub stops here' }] });
    };
  `);
  const queue = (media) => spawnSync('node', ['--import', stub, 'scripts/brand_social/queue_posts.mjs', '--queue'], {
    encoding: 'utf8',
    // A date past every due date in the real ledger (so none reads as vanished), and a week with no recorded video.
    env: { ...process.env, BRAND_SOCIAL_PLAN: file, BUFFER_APPROVALPREP_ACCESS_TOKEN: 'stub', BRAND_SOCIAL_DEFER_MEDIA: '1', BRAND_SOCIAL_VALIDATE: '1', BRAND_SOCIAL_NOW: '2030-04-08', STUB_MEDIA: media, GITHUB_OUTPUT: '' },
  });
  const run = queue('200');
  assert.match(run.stderr, /NAMED STOP: BRAND_SOCIAL_NO_AI_ANSWER - ap-studio-video-w\d+ held/);
  assert.match(run.stdout, /^SENT .*"isAiGenerated":false/m);
  assert.doesNotMatch(run.stdout, /ap-studio-video/);
  assert.equal(run.status, 1);
  // A run that would otherwise end quietly (the files deploy later, exit 0) stays red while a post is held.
  const later = queue('404');
  assert.match(later.stderr, /NAMED STOP: BRAND_SOCIAL_MEDIA_NOT_LIVE/);
  assert.equal(later.status, 1);
});
