#!/usr/bin/env node
// Behaviour guard for GET /api/health/checkout and its post-deploy reader (18 Dec 2026). Runs the real route with a
// fake Stripe (no network). Fails if: a fully configured site is not 200 OK; a missing price id, a missing key, a
// key of the wrong mode, an inactive price, a price of the wrong amount, currency or livemode, a Stripe 404/500 or
// a Stripe that cannot be reached is not 503 BROKEN naming the product; the body carries a price id, a key or
// Stripe's error text; one request makes more than one Stripe call per product inside a minute; a missing catalog
// passes; the live-check reader passes anything but 200 OK, or passes with zero products checked.
// Hard-fails if it made no assertion (rule 0). Run by validate:all (HARD_FAIL).
import { onRequestGet } from '../../functions/api/health/checkout.js';
import { seed } from '../../functions/_runtime/seed-products.js';
import { checkoutHealth, resetCheckoutHealthCache } from '../../functions/_runtime/checkout-health.js';
import { checkoutHealthProblem } from '../ops/checkout-health-live.mjs';

let assertions = 0;
const fail = (m) => { console.error(`[checkout-health] FAIL ${m}`); process.exit(1); };
const ok = (cond, m) => { assertions += 1; if (!cond) fail(m); };

const onSale = seed.products.filter((p) => p.status === 'live' && p.visibility === 'public');
ok(onSale.length >= 1, 'the seed has no product on sale; nothing to check');
const KEY = 'sk_test_SECRETSECRET';
const env = { STRIPE_MODE: 'test', STRIPE_SECRET_KEY: KEY };
const priceOf = (p, over = {}) => ({ id: p.stripeTestPriceId, active: true, livemode: false, currency: p.currency, unit_amount: p.priceCents, ...over });

function stripe(handler) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(url);
    const id = String(url).split('/prices/')[1];
    const p = seed.products.find((x) => x.stripeTestPriceId === id || x.stripeLivePriceId === id);
    const r = handler(p, id, init);
    if (r === 'throw') throw new Error('network down');
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
  };
  return { calls, fetchImpl };
}
// The route reads Stripe through global fetch; swap it per case.
async function run(e, handler) {
  resetCheckoutHealthCache();
  const s = stripe(handler);
  const real = globalThis.fetch; globalThis.fetch = s.fetchImpl;
  try {
    const res = await onRequestGet({ env: e });
    const text = await res.text();
    return { status: res.status, text, body: JSON.parse(text), calls: s.calls, cache: res.headers.get('cache-control') };
  } finally { globalThis.fetch = real; }
}
const good = (p) => ({ body: priceOf(p) });

{
  const r = await run(env, good);
  ok(r.status === 200 && r.body.status === 'OK' && r.body.checked === onSale.length && r.body.broken.length === 0, `a fully configured site must be 200 OK, got ${r.status} ${r.text}`);
  ok(r.calls.length === onSale.length, `one Stripe read per product expected, got ${r.calls.length}`);
  ok(r.cache === 'no-store', 'the route must answer no-store');
  ok(!r.text.includes('price_') && !r.text.includes('sk_') && !r.text.includes('SECRET'), 'the body must carry no price id or key');
}
const target = onSale[0];
const cases = {
  'price missing at Stripe (404)': (e) => [e, (p) => (p === target ? { status: 404, body: { error: { message: 'No such price: price_x' } } } : good(p))],
  'Stripe 500': (e) => [e, (p) => (p === target ? { status: 500, body: {} } : good(p))],
  'Stripe unreachable': (e) => [e, (p) => (p === target ? 'throw' : good(p))],
  'Stripe refuses the key (401) with a price-shaped body': (e) => [e, (p) => (p === target ? { status: 401, body: priceOf(p) } : good(p))],
  'price inactive': (e) => [e, (p) => (p === target ? { body: priceOf(p, { active: false }) } : good(p))],
  'price of the wrong amount': (e) => [e, (p) => (p === target ? { body: priceOf(p, { unit_amount: p.priceCents + 100 }) } : good(p))],
  'price of the wrong currency': (e) => [e, (p) => (p === target ? { body: priceOf(p, { currency: 'eur' }) } : good(p))],
  'price in the wrong mode (livemode true under test)': (e) => [e, (p) => (p === target ? { body: priceOf(p, { livemode: true }) } : good(p))],
};
for (const [name, make] of Object.entries(cases)) {
  const [e, h] = make(env);
  const r = await run(e, h);
  ok(r.status === 503 && r.body.status === 'BROKEN' && r.body.broken.includes(target.id) && r.body.broken.length === 1, `${name}: want 503 BROKEN naming only ${target.id}, got ${r.status} ${r.text}`);
  ok(!r.text.includes('price_') && !r.text.includes('sk_') && !r.text.includes('No such price') && !r.text.includes('network down'), `${name}: the body leaked a price id, key or error text`);
}
// A product on sale in D1 with no price id for the mode (a new row has no seed row to fall back on).
{
  const row = { id: 'new-kit', slug: 'new-kit', name: 'New kit', price_cents: 1900, currency: 'usd', status: 'live', visibility: 'public', stripe_live_price_id: 'price_live', stripe_test_price_id: '' };
  const db = { prepare: () => ({ all: async () => ({ results: [...seed.products.filter((p) => p.status === 'live' && p.visibility === 'public').map((p) => ({ id: p.id, slug: p.slug })), row] }), bind: () => ({ first: async () => null }) }) };
  const r = await run({ ...env, PRODUCTS_DB: db }, good);
  ok(r.status === 503 && r.body.broken.length === 1 && r.body.broken[0] === 'new-kit', `a product with no test price id must be the one named, got ${r.status} ${r.text}`);
}
{
  const r = await run({ STRIPE_MODE: 'test' }, good);
  ok(r.status === 503 && r.body.broken.length === onSale.length && r.calls.length === 0, `no Stripe key: want 503 and no Stripe call, got ${r.status} calls=${r.calls.length}`);
  const w = await run({ STRIPE_MODE: 'live', STRIPE_SECRET_KEY: KEY }, good);
  ok(w.status === 503 && w.calls.length === 0, 'a test key under live mode must be 503 with no Stripe call');
}
{
  const live = { STRIPE_MODE: 'live', STRIPE_SECRET_KEY: 'sk_live_SECRETSECRET' };
  const r = await run(live, (p) => ({ body: { id: p.stripeLivePriceId, active: true, livemode: false, currency: p.currency, unit_amount: p.priceCents } }));
  ok(r.status === 503, 'live mode with a test-mode price (livemode false) must be 503');
  const g = await run(live, (p) => ({ body: { id: p.stripeLivePriceId, active: true, livemode: true, currency: p.currency, unit_amount: p.priceCents } }));
  ok(g.status === 200, `live mode with live prices must be 200, got ${g.status} ${g.text}`);
}
{
  // a flood of requests is not a flood of Stripe calls
  resetCheckoutHealthCache();
  const s = stripe(good); const real = globalThis.fetch; globalThis.fetch = s.fetchImpl;
  try { for (let i = 0; i < 20; i += 1) await onRequestGet({ env }); } finally { globalThis.fetch = real; }
  ok(s.calls.length === onSale.length, `20 requests inside a minute made ${s.calls.length} Stripe reads, want ${onSale.length}`);
}
{
  const empty = await run({ ...env, PRODUCTS_DB: { prepare: () => ({ all: async () => ({ results: [] }), bind: () => ({ first: async () => null }) }) } }, good);
  // an empty D1 falls back to the seed (same as /api/products), so it is checked, not skipped
  ok(empty.status === 200 && empty.body.checked === onSale.length, 'an empty D1 must check the seed catalog like /api/products does');
}
// no catalog, or a catalog that cannot be read, is BROKEN and never OK
{
  const none = await checkoutHealth(env, { listProducts: async () => [] });
  ok(none.status === 'BROKEN' && none.checked === 0, 'an empty catalog must be BROKEN');
  const boom = await checkoutHealth(env, { listProducts: async () => { throw new Error('D1 down'); } });
  ok(boom.status === 'BROKEN', 'a catalog that throws must be BROKEN');
}
// the post-deploy reader
ok(checkoutHealthProblem('https://x', 200, { status: 'OK', checked: 8, broken: [] }) === null, 'reader: 200 OK with products must pass');
for (const [s, b] of [[503, { status: 'BROKEN', checked: 8, broken: ['a'] }], [200, { status: 'OK', checked: 0, broken: [] }], [200, {}], [200, null], [0, {}], [404, { status: 'OK', checked: 8 }], [200, { status: 'BROKEN', checked: 8, broken: ['a'] }]]) {
  const p = checkoutHealthProblem('https://x', s, b);
  ok(p && p.includes('NAMED STOP [CHECKOUT_NOT_CONFIGURED]'), `reader: status ${s} ${JSON.stringify(b)} must be the NAMED STOP`);
}
ok(checkoutHealthProblem('https://x', 503, { status: 'BROKEN', checked: 8, broken: ['kit-a', 'kit-b'] }).includes('kit-a, kit-b'), 'reader: the stop must name the broken products');

if (assertions === 0) fail('zero assertions ran');
console.log(`[checkout-health] OK ${assertions} assertions`);
