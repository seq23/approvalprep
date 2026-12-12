// Staging before production (docs/STAGING.md): the deploy order, the staging bindings, the smoke and the
// Stripe TEST guard. Run by `npm run test:staging` (validator "staging-release" in validate:all).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decide, deployCredentials, deploymentUrlFrom, isStagingHost, smoke } from '../../scripts/deploy/staging-lib.mjs';
import { stagingStripeRefusal } from '../../functions/_middleware.js';

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const toml = fs.readFileSync('wrangler.toml', 'utf8');

test('the production build ends with the staging release, so Pages deploys only after staging is green', () => {
  const steps = pkg.scripts.build.split('&&').map((s) => s.trim());
  assert.equal(steps.at(-1), 'node scripts/deploy/staging-release.mjs');
  assert.ok(steps[0].startsWith('astro build'));
});

test('preview (staging) has its own D1, KV and R2, never production\'s, and Stripe TEST mode', () => {
  const block = (name) => toml.split(/\n(?=\[)/).filter((b) => b.startsWith(name)).join('\n');
  const prodD1 = block('[[env.production.d1_databases]]').match(/database_id = "([^"]+)"/)[1];
  const stagD1 = block('[[env.preview.d1_databases]]').match(/database_id = "([^"]+)"/)[1];
  assert.notEqual(stagD1, prodD1);
  assert.match(block('[[env.preview.d1_databases]]'), /database_name = "approvalprep-products-staging"/);
  assert.notEqual(block('[[env.preview.kv_namespaces]]').match(/id = "([^"]+)"/)[1], block('[[env.production.kv_namespaces]]').match(/id = "([^"]+)"/)[1]);
  assert.notEqual(block('[[env.preview.r2_buckets]]').match(/bucket_name = "([^"]+)"/)[1], block('[[env.production.r2_buckets]]').match(/bucket_name = "([^"]+)"/)[1]);
  assert.match(block('[env.preview.vars]'), /STRIPE_MODE = "test"/);
  assert.match(block('[env.preview.vars]'), /APP_ENV = "staging"/);
});

test('only the Pages build of main runs the release; unknown branch refuses, never skips', () => {
  assert.equal(decide({ CF_PAGES: '1', CF_PAGES_BRANCH: 'main' }).action, 'run');
  assert.equal(decide({ CF_PAGES: '1', CF_PAGES_BRANCH: 'staging-env' }).action, 'skip');
  assert.equal(decide({}).action, 'skip');
  assert.equal(decide({ CF_PAGES: '1' }).action, 'refuse');
  assert.equal(decide({}, ['--local']).action, 'run');
});

test('a missing token or account stops the release; a Pages build never borrows CLOUDFLARE_API_TOKEN', () => {
  assert.equal(deployCredentials({ CLOUDFLARE_ACCOUNT_ID: 'a' }).stop, 'STAGING_TOKEN_MISSING');
  assert.equal(deployCredentials({ CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'a' }, 'pages').ok, false);
  assert.equal(deployCredentials({ STAGING_DEPLOY_CF_API_TOKEN: 't' }).stop, 'STAGING_TOKEN_MISSING');
  assert.equal(deployCredentials({ STAGING_DEPLOY_CF_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'a' }).ok, true);
  assert.equal(deployCredentials({ CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'a' }, 'local').ok, true);
});

test('the smoke only ever hits a staging deployment of this project', () => {
  assert.equal(isStagingHost('https://abc123.approvalprep.pages.dev'), true);
  assert.equal(isStagingHost('https://staging.approvalprep.pages.dev'), true);
  assert.equal(isStagingHost('https://approvalprep.pages.dev'), false);
  assert.equal(isStagingHost('https://approvalprep.com'), false);
  assert.equal(isStagingHost('https://x.approvalprep.pages.dev.evil.com'), false);
  assert.equal(deploymentUrlFrom('✨ Deployment complete! Take a peek over at https://1a2b3c.approvalprep.pages.dev'), 'https://1a2b3c.approvalprep.pages.dev');
  assert.equal(deploymentUrlFrom('https://approvalprep.pages.dev only'), null);
});

// Fake keys are built from parts so the repo's secret scanner (validate:security) never sees a key shape.
const LIVE_SK = ['sk', 'live', 'x'].join('_');
const LIVE_RK = ['rk', 'live', 'x'].join('_');
const page = (status, body, headers = {}) => new Response(body, { status, headers });
const fakeFetch = (over = {}) => async (url) => {
  const path = new URL(url).pathname;
  if (over[path]) return over[path]();
  if (path === '/') return page(200, '<html><title>ApprovalPrep</title></html>', { 'x-robots-tag': 'noindex, nofollow' });
  if (path === '/api/products') return page(200, JSON.stringify({ products: [{ status: 'live' }] }));
  if (path === '/api/create-checkout-session') return page(200, JSON.stringify({ ok: true, sessionId: 'cs_test_abc' }));
  return page(404, '');
};
const run = (over, base = 'https://abc.approvalprep.pages.dev') => smoke(base, { fetchImpl: fakeFetch(over), tries: 1, pauseMs: 0 });

test('a healthy staging passes the smoke', async () => {
  const r = await run({});
  assert.equal(r.ok, true, JSON.stringify(r.checks));
});

test('the smoke refuses the live domain without calling it', async () => {
  let called = false;
  const r = await smoke('https://approvalprep.com', { fetchImpl: async () => { called = true; }, tries: 1, pauseMs: 0 });
  assert.equal(r.ok, false);
  assert.equal(r.stop, 'STAGING_HOST_REFUSED');
  assert.equal(called, false);
});

test('every broken answer fails the smoke: outage, no noindex, empty catalog, failed or live checkout', async () => {
  const down = async () => { throw new Error('ECONNRESET'); };
  for (const over of [
    { '/': down },
    { '/': () => page(200, '<title>x</title>') },
    { '/api/products': () => page(200, JSON.stringify({ products: [] })) },
    { '/api/products': down },
    { '/api/create-checkout-session': () => page(502, JSON.stringify({ ok: false })) },
    { '/api/create-checkout-session': down },
  ]) {
    const r = await run(over);
    assert.equal(r.ok, false, JSON.stringify(Object.keys(over)));
  }
  const live = await run({ '/api/create-checkout-session': () => page(200, JSON.stringify({ ok: true, sessionId: 'cs_live_x' })) });
  assert.equal(live.ok, false);
  assert.equal(live.stop, 'STAGING_LIVE_CHECKOUT');
});

test('staging refuses every request when Stripe is live; production and TEST staging pass through', async () => {
  assert.equal(stagingStripeRefusal({ APP_ENV: 'staging', STRIPE_MODE: 'test', STRIPE_SECRET_KEY: 'sk_test_x' }), null);
  assert.equal(stagingStripeRefusal({ STRIPE_MODE: 'live', STRIPE_SECRET_KEY: LIVE_SK }), null);
  for (const env of [
    { APP_ENV: 'staging', STRIPE_MODE: 'test', STRIPE_SECRET_KEY: LIVE_SK },
    { APP_ENV: 'staging', STRIPE_MODE: 'test', STRIPE_SECRET_KEY: LIVE_RK },
    { APP_ENV: 'staging', STRIPE_MODE: 'live', STRIPE_SECRET_KEY: 'sk_test_x' },
    { APP_ENV: 'staging', STRIPE_SECRET_KEY: 'sk_test_x' },
  ]) {
    const r = stagingStripeRefusal(env);
    assert.equal(r?.status, 503, JSON.stringify(env));
    assert.match(await r.text(), /STAGING_STRIPE_NOT_TEST/);
  }
});
