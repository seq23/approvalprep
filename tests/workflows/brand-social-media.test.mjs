import assert from 'node:assert/strict';
import { test } from 'node:test';
import { waitLive } from '../../scripts/brand_social/buffer_queue.mjs';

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
