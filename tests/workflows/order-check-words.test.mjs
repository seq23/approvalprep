// A buyer whose order could not be checked reads our words, never the edge's bare "error code: 502".
// Runs the real handlers and the real order-page script with a Stripe that fails. No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { ORDER_UNCHECKED, CHECKOUT_NOT_OPENED } from '../../functions/_runtime/order-check.js';
import { onRequestPost as checkout } from '../../functions/api/create-checkout-session.js';
import { onRequestPost as verify } from '../../functions/api/verify-download.js';
import { onRequestGet as download } from '../../functions/api/download-file.js';

const SITE = 'https://approvalprep.com';
const RAW = 'No such checkout.session: internal Stripe wording';
const env = { STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_MODE: 'test', PUBLIC_SITE_URL: SITE, PRODUCT_ASSETS_R2: { get: async () => { throw new Error('no file may be read for an unchecked order'); } } };
// Stripe unreachable, and Stripe answering with its own error.
const DOWN = {
  'Stripe cannot be reached': async () => { throw new Error(RAW); },
  'Stripe answers 500': async () => new Response(JSON.stringify({ error: { message: RAW } }), { status: 500 }),
};
const quiet = async (stripe, run) => {
  const fetch = globalThis.fetch, log = console.error;
  globalThis.fetch = stripe; console.error = () => {};
  try { return await run(); } finally { globalThis.fetch = fetch; console.error = log; }
};
const post = (path, body) => new Request(SITE + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const noClaim = (text) => {
  assert.doesNotMatch(text, /payment (failed|succeeded|was declined|went through|is complete)|you have been charged|you were charged|success/i);
  assert.ok(!text.includes(RAW), 'Stripe wording reached the buyer');
};

for (const [name, stripe] of Object.entries(DOWN)) {
  test(`checkout: ${name} answers 503 in our words`, async () => {
    for (const [code, hint] of [['', false], ['SAVE10', true]]) {
      const res = await quiet(stripe, () => checkout({ env, request: post('/api/create-checkout-session', { sku: 'letter-of-explanation', discount_code: code }) }));
      // A typed code is looked up first; without a limiter database that is already a 503 of its own.
      assert.equal(res.status, 503);
      const body = await res.json();
      noClaim(body.message);
      if (!hint) assert.equal(body.message, CHECKOUT_NOT_OPENED);
    }
  });

  test(`verify-download: ${name} answers 503 and says we could not check`, async () => {
    const res = await quiet(stripe, () => verify({ env, request: post('/api/verify-download', { session_id: 'cs_test_x', sku: 'letter-of-explanation' }) }));
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.message, ORDER_UNCHECKED);
    assert.equal(body.downloads, undefined);
    noClaim(JSON.stringify(body));
  });

  test(`download-file: ${name} answers 503, a page to a browser and JSON to code`, async () => {
    const ask = (accept) => quiet(stripe, () => download({ env, request: new Request(`${SITE}/api/download-file?session_id=cs_test_x&sku=letter-of-explanation&type=pdf`, { headers: { accept } }) }));
    const page = await ask('text/html,application/xhtml+xml,*/*;q=0.8');
    assert.equal(page.status, 503);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.match(page.headers.get('cache-control'), /no-store/);
    const html = await page.text();
    for (const words of ['We could not check your order just now', 'Nothing is lost', '<a class="try" href="">Try again</a>', 'mailto:info@approvalprep.com', 'name="viewport"']) assert.ok(html.includes(words), words);
    assert.ok(!html.includes('cs_test_x'), 'the order id is not printed');
    noClaim(html.replace(/<style>.*<\/style>/s, ''));
    const api = await ask('application/json');
    assert.equal(api.status, 503);
    assert.equal((await api.json()).message, ORDER_UNCHECKED);
  });
}

test('checkout: with a code typed and Stripe down for the session itself, the buyer may try without the code', async () => {
  const PRODUCTS_DB = { prepare: (sql) => { const s = { bind: () => s, run: async () => ({ meta: { changes: 1 } }), first: async () => (sql.includes('RETURNING count') ? { count: 1 } : null), all: async () => ({ results: [] }) }; return s; } };
  const stripe = async (url) => String(url).includes('/v1/promotion_codes')
    ? new Response(JSON.stringify({ data: [{ id: 'promo_1' }] }), { status: 200 })
    : new Response(JSON.stringify({ error: { message: RAW } }), { status: 500 });
  const res = await quiet(stripe, () => checkout({ env: { ...env, PRODUCTS_DB }, request: post('/api/create-checkout-session', { sku: 'letter-of-explanation', discount_code: 'SAVE10' }) }));
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.ok(body.message.startsWith(CHECKOUT_NOT_OPENED), body.message);
  assert.match(body.message, /clear the box and try without it/);
});

test('no buyer route answers 502 or 504 (the edge would swap the words for its own)', () => {
  const root = new URL('../../functions/', import.meta.url);
  const files = fs.readdirSync(root, { recursive: true }).filter((f) => f.endsWith('.js') && !f.includes('admin'));
  assert.ok(files.length > 10, `only ${files.length} route files read`);
  for (const f of files) assert.doesNotMatch(fs.readFileSync(new URL(f, root), 'utf8'), /(,\s*|status:\s*)50[24]\b/, f);
});

// The order page: the real script out of BaseLayout.astro, in a page small enough to read back.
const layout = fs.readFileSync('src/layouts/BaseLayout.astro', 'utf8');
const open = layout.indexOf('>', layout.lastIndexOf('<script', layout.indexOf('data-download-panel'))) + 1;
const SCRIPT = layout.slice(open, layout.indexOf('</script>', open));

function el(tag = 'div') {
  const e = {
    tag, className: '', textContent: '', hidden: false, attrs: {}, children: [], parts: {}, clicks: [],
    set innerHTML(v) { if (v === '') { e.children = []; e.textContent = ''; } },
    setAttribute(k, v) { e.attrs[k] = String(v); },
    addEventListener(_t, fn) { e.clicks.push(fn); },
    appendChild(c) { e.children.push(c); return c; },
    append(...items) { e.children.push(...items); },
    querySelector(sel) { return e.parts[sel] || null; },
  };
  return e;
}

async function orderPage(fetchImpl, search = '?session_id=cs_test_x&sku=letter-of-explanation') {
  const status = el('p'), links = el(), panel = el(), hero = el();
  panel.parts = { '[data-download-status]': status, '[data-download-links]': links };
  hero.parts = Object.fromEntries(['title', 'lead', 'eyebrow', 'badge'].map((k) => [`[data-order-${k}]`, el()]));
  hero.parts['[data-order-badge]'].hidden = true;
  let ready, reloads = 0;
  vm.runInNewContext(SCRIPT, {
    URL,
    URLSearchParams,
    setTimeout: (fn) => fn(),
    fetch: fetchImpl,
    window: { location: { search, origin: SITE, reload: () => { reloads += 1; } } },
    document: {
      createElement: el,
      addEventListener: (_t, fn) => { ready = fn; },
      querySelector: (sel) => (sel === '[data-download-panel]' ? panel : sel === '[data-order-hero]' ? hero : null),
    },
  });
  await ready();
  const all = (node) => [node, ...node.children.filter((c) => typeof c === 'object').flatMap(all)];
  const part = (k) => hero.parts[`[data-order-${k}]`];
  return { status: status.textContent, title: part('title').textContent, eyebrow: part('eyebrow').textContent, badgeHidden: part('badge').hidden, done: 'data-done' in hero.attrs, nodes: all(links), reloads: () => reloads };
}

const answers = (status, body) => async () => new Response(body, { status });
const UNKNOWN = {
  'the request never arrives': async () => { throw new TypeError('Failed to fetch'); },
  'the route answers 503': answers(503, JSON.stringify({ status: 'SOURCE_ERROR', message: 'x' })),
  "the edge answers its own 502 page": answers(502, 'error code: 502'),
  'the route answers 500': answers(500, JSON.stringify({ status: 'VERIFY_DOWNLOAD_EXCEPTION', message: RAW })),
};
for (const [name, fetchImpl] of Object.entries(UNKNOWN)) {
  test(`order page: when ${name}, it says we could not check and offers Try again`, async () => {
    const page = await orderPage(fetchImpl);
    assert.ok(page.status.startsWith(ORDER_UNCHECKED), page.status);
    assert.match(page.status, /Order reference: …test_x$/);
    assert.equal(page.title, 'Your files are not open');
    assert.equal(page.eyebrow, 'Your order');
    assert.equal(page.badgeHidden, true);
    assert.equal(page.done, false);
    assert.equal(page.nodes.filter((n) => n.tag === 'a').length, 0);
    const retry = page.nodes.find((n) => n.tag === 'button' && n.textContent === 'Try again');
    assert.ok(retry, 'no Try again button');
    retry.clicks[0]();
    assert.equal(page.reloads(), 1);
  });
}

test('order page: a payment still pending after eight tries is not promised an automatic retry', async () => {
  let asked = 0;
  const page = await orderPage(async () => { asked += 1; return new Response(JSON.stringify({ status: 'PAYMENT_PENDING', message: 'Payment is still pending. This page will retry automatically.' }), { status: 202 }); });
  assert.equal(asked, 8);
  assert.match(page.status, /Stripe has not confirmed this payment yet/);
  assert.doesNotMatch(page.status, /automatically/);
  assert.ok(page.nodes.some((n) => n.tag === 'button' && n.textContent === 'Try again'));
  assert.equal(page.done, false);
});

test('order page: only a verified order says the checkout is complete, and a file link can show our page', async () => {
  const page = await orderPage(answers(200, JSON.stringify({ status: 'VERIFIED', files: ['/api/download-file?type=pdf'] })));
  assert.equal(page.title, 'Success! Your checkout is complete.');
  assert.equal(page.eyebrow, 'Checkout complete');
  assert.equal(page.badgeHidden, false);
  assert.equal(page.done, true);
  const file = page.nodes.find((n) => n.tag === 'a' && n.href === '/api/download-file?type=pdf');
  assert.ok(file, 'no file link');
  // With "download" set, a browser saves the error answer as a failed file and shows no words.
  assert.equal(file.attrs.download, undefined);
});

test('order page: before the script answers it claims nothing, and an address without an order says so', async () => {
  const source = fs.readFileSync('src/pages/[...slug].astro', 'utf8');
  const hero = source.slice(source.indexOf('data-order-hero'), source.indexOf('data-download-panel'));
  assert.ok(hero.length > 100, 'the order hero was not found');
  assert.doesNotMatch(hero, /success!|checkout complete|checkout is complete/i);
  assert.match(hero, /data-order-badge hidden/);
  assert.match(fs.readFileSync('src/styles/global.css', 'utf8'), /\.success-badge\[hidden\] \{ display: none; \}/);
  const page = await orderPage(async () => { throw new Error('nothing to ask'); }, '');
  assert.equal(page.title, 'No order to open here');
  assert.equal(page.badgeHidden, true);
});
