import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { noteHold, waitLive } from '../../scripts/brand_social/buffer_queue.mjs';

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
