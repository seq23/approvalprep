// The weekly brand social job for ApprovalPrep's Instagram (.github/workflows/brand-social-posts.yml, Mondays).
//
//   --render  draw the posts this week can use (this week's video + the next carousels)
//             into public/social, so the commit that follows deploys them
//   --queue   hand them to ApprovalPrep's Buffer, within the free plan's limits (shared with
//             Threads: Instagram up to 3 waiting, Threads up to 6, 10 in all), and record
//             each in data/brand-social/posted.json (never posted twice)
//
// Switched OFF until her yes to the sample page: data/brand-social/plan.json `enabled`.
// Off prints `OUTPUT brand-social ...: OFF` and does nothing else. On, every stage ends
// in an OUTPUT line with its count, or a NAMED STOP (scripts/brand_social/buffer_queue.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NamedStop, TOKEN_ENV, answersAi, bufferClient, createPost, forgetVanished, noteHold, planWeek, postInput, readState, waitLive } from './buffer_queue.mjs';
import { SITE, hashtagsFresh, postText, roomInQueue, weekIndex } from './posts.mjs';
import { allCarousels, loadHashtags, loadPlan, readAiAnswer, render, weekVideo } from './render_posts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LEDGER = path.join(ROOT, 'data', 'brand-social', 'posted.json');
const BRAND = 'ApprovalPrep';
const THREADS_AHEAD = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'threads', 'posts.json'), 'utf8')).days_ahead;

export const mediaUrl = (post, file) => `${SITE}/social/${post.id}/${file}`;
const mediaFiles = (post) => (post.type === 'video' ? ['video.mp4', 'cover.jpg'] : post.slides.map((_, i) => `${i + 1}.jpg`));
const readLedger = () => (fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, 'utf8')) : { posts: {} });
const writeLedger = (l) => fs.writeFileSync(LEDGER, `${JSON.stringify(l, null, 2)}\n`);

/** The posts any channel could take this week, before Buffer is asked. */
export function candidates(plan, ledger, week) {
  const carousels = allCarousels();
  const platforms = Object.keys(plan.channels);
  const unposted = carousels.filter((c) => platforms.some((p) => !ledger.posts?.[c.id]?.[p]));
  const video = weekVideo(week);
  return { carousels: unposted, video: { ...video, madeWithAI: readAiAnswer(video.id) }, all: carousels };
}

// BRAND_SOCIAL_NOW: another clock (ISO date), for tests only.
async function main(mode, now = Date.now()) {
  const plan = loadPlan();
  const label = `brand-social ${mode.replace('--', '')} (${BRAND})`;
  if (!plan.enabled) { console.log(`OUTPUT ${label}: OFF - plan.enabled is false until her yes to the sample page; nothing drawn or queued`); return; }
  const tags = loadHashtags();
  if (!hashtagsFresh(tags, now)) {
    const why = `data/brand-social/hashtags.json was due a refresh on ${tags.refresh_by}: re-read the counts and pick again`;
    // BRAND_SOCIAL_VALIDATE is set only by scripts/validate/brand-social.mjs (CI): a stale month warns there, so it
    // never turns every unrelated PR red. The weekly run never sets it, so posting still stops here.
    if (process.env.BRAND_SOCIAL_VALIDATE !== '1') throw new NamedStop('BRAND_SOCIAL_HASHTAGS_STALE', why);
    console.error(`NAMED NOTE BRAND_SOCIAL_HASHTAGS_STALE (validate only, the weekly run still stops): ${why}`);
  }
  const ledger = readLedger();
  const week = weekIndex(now);
  let { carousels, video } = candidates(plan, ledger, week);
  if (!carousels.length) throw new NamedStop('BRAND_SOCIAL_EXHAUSTED', 'every carousel the pin copy can make has posted; add angles to data/pinterest/angles.json or a second carousel per page');
  const need = [video, ...carousels.slice(0, plan.posts_per_week)];
  if (mode === '--render') {
    // BRAND_SOCIAL_DRY_RUN: everything up to drawing (the validator runs the real entrypoint this way).
    if (process.env.BRAND_SOCIAL_DRY_RUN) { console.log(`OUTPUT ${label}: dry run - would draw ${need.map((p) => p.id).join(', ')} for week ${week}`); return; }
    // A video not yet queued anywhere that lacks its AI answer is recorded again, so it gets one.
    const unanswered = (p) => p.type === 'video' && !answersAi(p) && !ledger.posts?.[p.id];
    const missing = need.filter((p) => unanswered(p) || !mediaFiles(p).every((f) => fs.existsSync(path.join(ROOT, 'public', 'social', p.id, f))));
    if (missing.length) await render(missing);
    const still = missing.filter((p) => !mediaFiles(p).every((f) => fs.existsSync(path.join(ROOT, 'public', 'social', p.id, f))));
    if (still.length) throw new NamedStop('BRAND_SOCIAL_RENDER_FAILED', still.map((p) => p.id).join(', '));
    console.log(`OUTPUT ${label}: ${missing.length} post(s) drawn, ${need.length} ready for week ${week}`);
    return;
  }
  const token = process.env[TOKEN_ENV];
  if (!token) throw new NamedStop('BUFFER_TOKEN_MISSING', `${TOKEN_ENV} is not set (repository secret); nothing queued`);
  const call = bufferClient(token);
  const state = await readState(call, plan);
  const gone = forgetVanished(ledger, state.pendingIds, now);
  if (gone.length) { writeLedger(ledger); console.log(`NAMED NOTE BRAND_SOCIAL_POST_VANISHED ${gone.join(', ')}: gone from Buffer before its time; queued again`); }
  if (gone.length) ({ carousels, video } = candidates(plan, ledger, week));
  for (const p of [video, ...carousels.slice(0, plan.posts_per_week)]) {
    if (answersAi(p) || Object.keys(plan.channels).every((c) => ledger.posts?.[p.id]?.[c])) continue;
    console.error(`NAMED STOP: BRAND_SOCIAL_NO_AI_ANSWER - ${p.id} held: no "made with AI: yes or no" on its record; the other posts still load`);
    process.exitCode = 1;
  }
  const picks = planWeek({ plan, carousels, video, ledger, week, state, roomInQueue });
  const total = Object.values(picks).flat().length;
  const thisWeek = Object.values(ledger.posts ?? {}).filter((v) => Object.values(v).some((x) => x.week === week)).length;
  if (!total && !thisWeek) {
    const full = Object.entries(state.channels).map(([p, c]) => `${p} ${c.scheduled} waiting`).join(', ');
    throw new NamedStop('BUFFER_QUEUE_FULL', `no room this week (${full}; organisation ${state.orgScheduled} of ${state.orgLimit}): last week's posts have not gone out - check the Buffer queue is not paused`);
  }
  if (!total) throw new NamedStop('BRAND_SOCIAL_ALREADY_QUEUED', `no additional posts were selected for week ${week}`, 0);
  const wanted = [...new Set(Object.values(picks).flat())];
  await waitLive(wanted.flatMap((p) => mediaFiles(p).map((f) => mediaUrl(p, f))), { deferMissing: process.env.BRAND_SOCIAL_DEFER_MEDIA === "1" });
  let queued = 0;
  for (const [platform, list] of Object.entries(picks)) {
    for (const post of list) {
      const made = await createPost(call, postInput(post, platform, state.channels[platform].id, mediaUrl, postText(post, platform, tags.tiktok_max)));
      ledger.posts[post.id] = { ...(ledger.posts[post.id] ?? {}), [platform]: { buffer_id: made.id, due_at: made.dueAt ?? null, week, queued_at: new Date(now).toISOString() } };
      writeLedger(ledger);
      queued += 1;
    }
  }
  const per = Object.entries(picks).map(([p, l]) => `${p} ${l.length}`).join(', ');
  console.log(`OUTPUT ${label}: ${queued} post(s) queued in Buffer for week ${week} (${per}); organisation ${state.orgScheduled + queued} of ${state.orgLimit} scheduled (split: Instagram up to ${plan.per_channel_queue_max}, Threads up to ${THREADS_AHEAD}, never past ${state.orgLimit})`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const mode = process.argv[2];
  if (!['--render', '--queue'].includes(mode)) { console.error('usage: queue_posts.mjs --render | --queue'); process.exit(2); }
  main(mode, process.env.BRAND_SOCIAL_NOW ? Date.parse(process.env.BRAND_SOCIAL_NOW) : Date.now()).catch((e) => {
    if (e instanceof NamedStop) {
      console.error(`NAMED STOP: ${e.message}`);
      noteHold(e);
      process.exit(e.exitCode || process.exitCode || 0);
    }
    throw e;
  });
}
