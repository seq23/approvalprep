#!/usr/bin/env node
// Behaviour guard for POST /api/track-event (functions/api/track-event.js): runs the real handler on an in-memory
// SQLite shaped like D1, with the repo's own migration for conversion_events, and fails if: a real event is not
// recorded, a body over TRACK_LIMITS.maxBody (by header or streamed with none) is read or recorded, one network
// (IPv6 counted by its /64) records more than its minute or day share, the whole site records more than its day
// share, or a limiter that cannot be read lets an event through. Hard-fails on zero events recorded (rule 0).
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { onRequestPost, TRACK_LIMITS } from '../../functions/api/track-event.js';

const fail = (m) => { console.error(`[track-event-limits] FAIL ${m}`); process.exit(1); };
const NOW = Date.parse('2026-11-23T12:00:30Z');
function fakeD1({ failOn } = {}) {
  const raw = new DatabaseSync(':memory:');
  raw.exec(fs.readFileSync('migrations/0001_runtime_product_admin.sql', 'utf8'));
  const stmt = (sql, args = []) => {
    const guard = () => { if (failOn && failOn.test(sql)) throw new Error('D1_UNAVAILABLE'); };
    return {
      async run() { guard(); const r = raw.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; },
      async all() { guard(); return { results: raw.prepare(sql).all(...args) }; },
      async first() { guard(); return raw.prepare(sql).get(...args) ?? null; },
    };
  };
  return { raw, prepare: (sql) => ({ ...stmt(sql), bind: (...v) => stmt(sql, v) }) };
}
const rows = (db) => Number(db.raw.prepare('SELECT COUNT(*) AS n FROM conversion_events').get().n);
const EVENT = { event: 'page_view', path: '/kits/credit-letter-kit', sessionIdHash: 'fnv1a_abc' };
const req = (ip, body = JSON.stringify(EVENT), headers = {}) => new Request('https://approvalprep.com/api/track-event', {
  method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, ...headers }, body, duplex: 'half',
});
const post = (db, ip, now = NOW, body, headers) => onRequestPost({ request: req(ip, body, headers), env: { PRODUCTS_DB: db }, now });
let recorded = 0;

// 1. A real event is recorded, once.
{
  const db = fakeD1();
  const r = await post(db, '198.51.100.7');
  if (r.status !== 200 || (await r.json()).recorded !== true || rows(db) !== 1) fail(`a real event was not recorded (status ${r.status}, rows ${rows(db)})`);
  recorded += rows(db);
}
// 2. Bodies over the cap: refused with 413 whether the header says so or the stream runs over with no header.
{
  const db = fakeD1();
  // Fixed sizes, never derived from TRACK_LIMITS, so a raised cap cannot make its own test pass.
  if (TRACK_LIMITS.maxBody !== 4096) fail(`the body cap is ${TRACK_LIMITS.maxBody} bytes; this guard and the docs say 4096`);
  const big = JSON.stringify({ ...EVENT, source: 'x'.repeat(4096) });
  const byHeader = await post(db, '198.51.100.8', NOW, big);
  const chunk = new TextEncoder().encode('x'.repeat(1024));
  let sent = 0;
  const stream = new ReadableStream({ pull(c) { if (sent++ < 64) c.enqueue(chunk); else c.close(); } });
  const streamed = await post(db, '198.51.100.8', NOW, stream);
  if (byHeader.status !== 413 || streamed.status !== 413) fail(`an oversized body was accepted (header ${byHeader.status}, streamed ${streamed.status})`);
  if (sent > 8) fail(`the streamed body was read to ${sent} KB before refusing; the cap is ${TRACK_LIMITS.maxBody} bytes`);
  if (rows(db) !== 0) fail('an oversized body was recorded');
  const edge = JSON.stringify({ ...EVENT, source: 'y' }).padEnd(4096, ' ');
  const atCap = await post(db, '198.51.100.8', NOW, edge);
  if (atCap.status !== 200 || rows(db) !== 1) fail(`a body of exactly 4096 bytes was refused (${atCap.status})`);
  recorded += rows(db);
}
// 3. One network: the minute share, then refused; another network still records. IPv6 addresses in one /64 are one
// network, so rotating the low 64 bits buys nothing.
{
  const db = fakeD1();
  for (let i = 0; i < TRACK_LIMITS.perIpMinute; i++) await post(db, `2001:db8:1:2::${(i + 1).toString(16)}`);
  const over = await post(db, '2001:db8:1:2:ffff:ffff:ffff:ffff');
  if (over.status !== 429) fail(`a /64 recorded more than ${TRACK_LIMITS.perIpMinute} events in one minute (${over.status})`);
  if (rows(db) !== TRACK_LIMITS.perIpMinute) fail(`minute share recorded ${rows(db)} rows, want ${TRACK_LIMITS.perIpMinute}`);
  const other = await post(db, '2001:db8:1:3::1');
  if (other.status !== 200) fail(`a different /64 was refused (${other.status}): one network locked out the site's analytics`);
  recorded += rows(db);
}
// 4. One network across a day: spread over minutes, it still stops at the day share.
{
  const db = fakeD1();
  const dayStart = Date.parse('2026-11-23T00:00:30Z');
  for (let i = 0; i < TRACK_LIMITS.perIpDay; i++) await post(db, '203.0.113.9', dayStart + Math.floor(i / TRACK_LIMITS.perIpMinute) * 60_000);
  const over = await post(db, '203.0.113.9', dayStart + 23 * 3_600_000);
  if (over.status !== 429 || rows(db) !== TRACK_LIMITS.perIpDay) fail(`one network recorded ${rows(db)} events in a day (last ${over.status}), cap ${TRACK_LIMITS.perIpDay}`);
  const tomorrow = await post(db, '203.0.113.9', dayStart + 24 * 3_600_000);
  if (tomorrow.status !== 200) fail(`the day share did not reset the next UTC day (${tomorrow.status})`);
  recorded += rows(db);
}
// 5. The whole site: many networks together stop at the day share.
{
  const db = fakeD1();
  for (let i = 0; i < TRACK_LIMITS.allDay; i++) await post(db, `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`);
  const over = await post(db, '192.0.2.200');
  if (over.status !== 429 || rows(db) !== TRACK_LIMITS.allDay) fail(`the site recorded ${rows(db)} events in a day (last ${over.status}), cap ${TRACK_LIMITS.allDay}`);
  recorded += rows(db);
}
// 6. Outage: a limiter that cannot be read writes nothing and says so (503), never a silent insert.
{
  const db = fakeD1({ failOn: /email_rate_limits/ });
  const r = await post(db, '198.51.100.9');
  if (r.status !== 503 || (await r.json()).recorded !== false || rows(db) !== 0) fail(`a down limiter let an event through (status ${r.status}, rows ${rows(db)})`);
}
// 7. The privacy refusal still runs: a body carrying a blocked field is refused and not stored.
{
  const db = fakeD1();
  const r = await post(db, '198.51.100.10', NOW, JSON.stringify({ ...EVENT, email: 'a@b.test' }));
  if (r.status !== 400 || rows(db) !== 0) fail(`a body with an email field was stored (${r.status})`);
}
// 8. The Stripe order id opens the buyer's download, so no saved column ever holds it, whatever was sent and however it
// was written; the product and a pin's id beside it are kept.
{
  const db = fakeD1();
  const secret = 'a1B2c3D4e5F6';
  const id = `cs_live_${secret}`;
  const cases = [
    { path: `/checkout/success?session_id=${id}&sku=credit-letter-kit&utm_content=pin-7` },
    { path: `https://approvalprep.com/checkout/success/?sku=x&session%5Fid=${id}`, sessionIdHash: id },
    { path: '/kits', targetUrl: `/api/download-file?session_id=${id}&type=pdf`, source: `site ${id}`, sku: id },
    { path: `//[bad?session_id=${id}` },
    { path: '/kits', sessionIdHash: `fnv1a_${id}` },
    { path: `/kits?back=cs%5Flive%5F${secret}`, sku: `cs%5Flive%5F${secret}` },
    { path: `/kits?SESSION_ID=CS_LIVE_${secret}`, source: `CS_TEST_${secret}` },
    { path: '/kits', sku: `cs_li\nve_${secret}`, source: `cs_livecs_live__${secret}` },
    { path: `/kits?next=%2Fcheckout%2Fsuccess%3Fsession_id%3Dcs%255Flive%255F${secret}` },
  ];
  for (const c of cases) await post(db, '198.51.100.11', NOW, JSON.stringify({ ...EVENT, event: 'checkout_success_seen', ...c }));
  const saved = db.raw.prepare('SELECT * FROM conversion_events').all();
  if (saved.length !== cases.length) fail(`the order-id cases recorded ${saved.length} rows, want ${cases.length}`);
  const leaked = saved.filter((r) => JSON.stringify(r).toLowerCase().includes(secret.toLowerCase()));
  if (leaked.length) fail(`an order id was saved: ${JSON.stringify(leaked[0])}`);
  if (saved[0].path !== '/checkout/success?sku=credit-letter-kit&utm_content=pin-7') fail(`the rest of the address was lost: ${saved[0].path}`);
  if (saved[2].target_url !== '/api/download-file?type=pdf') fail(`the link clicked was lost: ${saved[2].target_url}`);
  recorded += saved.length;
}
// 9. The page does not send the id either: its own script, run on the live thank-you address (which ends in a slash),
// through the page opening and a click on a download button. It also counts the sale there.
{
  const page = fs.readFileSync('src/components/AnalyticsEvent.astro', 'utf8');
  const script = page.match(/<script is:inline define:vars=\{\{ surface \}\}>([\s\S]*?)<\/script>/)?.[1];
  if (!script) fail('the page script was not found');
  const href = 'https://approvalprep.com/checkout/success/?session_id=cs_live_a1B2c3&sku=kit';
  const sent = [];
  const on = {};
  class Element { constructor(a) { this.a = a; this.classList = { contains: (c) => (a.class || '').split(' ').includes(c) }; }
    closest(s) { return s === 'a,button' ? this : null; } getAttribute(k) { return this.a[k] ?? null; } }
  const run = new Function('window', 'document', 'navigator', 'localStorage', 'Element', 'Blob', 'fetch', 'surface', script);
  run({ location: new URL(href) },
    { referrer: href, addEventListener: (name, fn) => { on[name] = fn; } },
    { sendBeacon: (_, b) => { sent.push(b.text); return true; } },
    { getItem: () => null, setItem() {} }, Element, class { constructor(p) { this.text = p.join(''); } }, () => fail('no beacon'), 'site');
  on.DOMContentLoaded();
  on.click({ target: new Element({ class: 'button secondary secondary-button', href: '/api/download-file?session_id=cs_live_a1B2c3&type=pdf' }) });
  const events = sent.map((s) => JSON.parse(s));
  if (events.map((e) => e.event).join() !== 'page_view,checkout_success_seen,product_cta_click') fail(`the thank-you page sent ${events.map((e) => e.event).join() || 'nothing'}: a paid sale must be counted there`);
  if (sent.some((s) => s.includes('a1B2c3'))) fail(`the page sends the order id: ${sent.find((s) => s.includes('a1B2c3'))}`);
  if (events[2].targetUrl !== '/api/download-file?type=pdf') fail(`the page lost the link clicked: ${events[2].targetUrl}`);
}
// 10. The next page (and any tool on it) is never told the thank-you address: the layout sends the site name only.
{
  const layout = fs.readFileSync('src/layouts/BaseLayout.astro', 'utf8');
  const rule = layout.match(/\{\/(.+)\/\.test\(Astro\.url\.pathname\) && <meta name="referrer" content="strict-origin" \/>\}/);
  if (!rule) fail('the thank-you page tells the next page its full address, which holds the order id');
  for (const p of ['/checkout/success', '/checkout/success/', '/download/']) if (!new RegExp(rule[1]).test(p)) fail(`${p} tells the next page its full address`);
  if (new RegExp(rule[1]).test('/pricing/')) fail('the referrer rule reaches ordinary pages');
  if (/\$\{session_id\}`/.test(layout)) fail('the thank-you page prints the whole order id on screen');
}
if (recorded === 0) fail('zero events recorded: the guard examined nothing');
console.log(`[validate:track-event-limits] OK recorded=${recorded} limits=${JSON.stringify(TRACK_LIMITS)}`);
