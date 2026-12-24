// The app's website unlock and "email me my link": when Stripe (or our own refunds table) cannot be
// asked, nobody is told "not found" or "emailed". Runs the real handlers. No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EMAIL_NOT_CHECKED } from '../../functions/_runtime/order-check.js';
import { onRequestPost as unlock } from '../../functions/api/app-website-unlock.js';
import { onRequestPost as resend } from '../../functions/api/resend-download-email.js';
import { emailDownloadLinks, ACCEPTED } from '../../functions/_runtime/resend-download.js';

const SITE = 'https://approvalprep.com';
const ORDER = 'cs_live_PAIDorder1234567890';
const PAID = { id: ORDER, payment_status: 'paid', status: 'complete', metadata: { sku: 'credit-letter-kit' }, customer_details: { email: 'buyer@example.com' } };
// The refunds table and the rate limiter; `broken` makes only the refunds read fail.
const d1 = (broken = false) => ({
  prepare(sql) {
    const stmt = {
      bind: () => stmt,
      run: async () => ({}),
      first: async () => {
        if (sql.includes('download_entitlements')) { if (broken) throw new Error('D1 is down'); return null; }
        return { count: 1 };
      },
    };
    return stmt;
  },
});
const assets = { get: async () => ({ json: async () => ({}) }), head: async () => ({ size: 1 }) };
const env = (db = d1(), r2 = assets) => ({ STRIPE_SECRET_KEY: 'sk_test_fake', DOWNLOAD_SIGNING_SECRET: 'fake-signing-secret', PRODUCT_ASSETS_R2: r2, PRODUCTS_DB: db, RESEND_API_KEY: 'k' });
const post = (path, body) => new Request(SITE + path, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.1' }, body: JSON.stringify(body) });
const answers = (status, body) => async () => new Response(JSON.stringify(body), { status });
// Runs a handler with this Stripe; returns the answer and every address that was fetched.
const run = async (stripe, handler) => {
  const fetch = globalThis.fetch, log = console.error, asked = [];
  globalThis.fetch = async (url, init) => { asked.push(String(url)); return stripe(url, init); };
  console.error = () => {};
  try { const res = await handler(); return { res, body: await res.json(), asked }; } finally { globalThis.fetch = fetch; console.error = log; }
};
const UNCHECKED = {
  'Stripe cannot be reached': async () => { throw new Error('socket hang up'); },
  'Stripe answers 500': answers(500, {}),
  'Stripe answers 429': answers(429, {}),
  'Stripe refuses our key': answers(401, {}),
  'Stripe answers 200 with an unreadable body': async () => new Response('<html>', { status: 200 }),
};
const open = (e) => unlock({ env: e, request: post('/api/app-website-unlock', { order: ORDER }) });
const email = (e) => resend({ env: e, request: post('/api/resend-download-email', { session_id: ORDER }) });

async function assertUnchecked(stripe, e = () => env()) {
  const app = await run(stripe, () => open(e()));
  assert.equal(app.res.status, 503);
  assert.equal(app.body.error, 'ORDER_UNCHECKED');
  assert.match(app.body.message, /could not check your order/);
  assert.equal(app.res.headers.get('retry-after'), '60');
  assert.equal(app.body.files, undefined);
}
async function assertNotEmailed(stripe, e = () => env()) {
  const mail = await run(stripe, () => email(e()));
  assert.equal(mail.res.status, 503);
  assert.equal(mail.body.message, EMAIL_NOT_CHECKED);
  assert.ok(!mail.asked.some((url) => new URL(url).hostname === 'api.resend.com'), 'an email was sent for an unchecked order');
}

for (const [name, stripe] of Object.entries(UNCHECKED)) {
  test(`app website unlock: ${name} is "could not check", never "not found"`, () => assertUnchecked(stripe));
  test(`resend link: ${name} says no email was sent`, () => assertNotEmailed(stripe));
}

test('a refunds table that cannot be read opens nothing and sends nothing', async () => {
  await assertUnchecked(answers(200, PAID), () => env(d1(true)));
  await assertNotEmailed(answers(200, PAID), () => env(d1(true)));
});

test('app website unlock: a file store that cannot be read is "could not check", never "not found"', async () => {
  const down = async () => { throw new Error('R2 is down'); };
  await assertUnchecked(answers(200, PAID), () => env(d1(), { get: down, head: down }));
});

test('an order Stripe does not have, or nobody paid for, is still refused exactly as before', async () => {
  for (const stripe of [answers(404, {}), answers(400, {}), answers(200, { ...PAID, payment_status: 'unpaid' })]) {
    const app = await run(stripe, () => open(env()));
    assert.deepEqual([app.res.status, app.body], [403, { error: 'ORDER_NOT_FOUND' }]);
    const mail = await run(stripe, () => email(env()));
    assert.deepEqual([mail.res.status, mail.body], [202, ACCEPTED]);
  }
});

test('email lookup: an order whose refund state cannot be read is not emailed', async () => {
  const stripe = async (url) => new Response(JSON.stringify(new URL(String(url)).hostname === 'api.resend.com' ? { id: 'm1' } : { data: [PAID] }), { status: 200 });
  const sends = async (db) => {
    const out = await run(stripe, () => emailDownloadLinks(post('/api/email-download-links', { email: 'buyer@example.com' }), env(db), globalThis.fetch));
    return out.asked.filter((url) => new URL(url).hostname === 'api.resend.com').length;
  };
  assert.equal(await sends(d1()), 1);
  assert.equal(await sends(d1(true)), 0);
});
