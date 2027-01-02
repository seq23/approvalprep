import { json, readCapped, nowIso } from '../_runtime/responses.js';
import { DAY, clientIp, sha256, withinLimit } from '../_runtime/rate-limit.js';

// Flood guard: an event is a few hundred bytes, and the busiest real day so far had well under 100 events (23 Nov
// 2026, conversion_events), so these leave 50x room for real visitors while one script cannot fill the table.
// Over a limit, or with the limiter unreadable, nothing is written.
export const TRACK_LIMITS = { maxBody: 4096, perIpMinute: 30, perIpDay: 300, allDay: 5000 };

const allowedEvents = new Set(['page_view','related_link_click','studio_click','pricing_click','product_cta_click','checkout_start','checkout_success_seen','download_verified']);
const allowedKeys = new Set(['event','url','path','referrerPath','targetUrl','sku','source','sessionIdHash','createdAt']);
const blockedKeys = ['letterText','documentText','email','phone','name','address','ssn','dob','fullIp','userAgentRaw','freeText'];

// The address of the purchase page carries the Stripe order id, and that id opens the buyer's download. It is never
// saved: the parameter is dropped here whatever the page sent, and an order id anywhere else in the text is cut.
const ORDER_ID = /cs(?:_|%(?:25)*5f)+(?:live|test)(?:_|%(?:25)*5f)+[a-z0-9_%]*/gi;
const dropOrderId = (text) => text.replace(ORDER_ID, '[order]');
function cleanPath(value){
  const text = String(value || '').replace(/[\r\n\t]/g,'').slice(0, 1000);
  let out;
  try {
    const url = new URL(text, 'https://approvalprep.com');
    for (const key of [...url.searchParams.keys()]) if (/^session_?id$/i.test(key)) url.searchParams.delete(key);
    out = url.pathname + dropOrderId(url.search).slice(0,160);
  } catch { out = text.replace(/[^a-zA-Z0-9_\-/?=&.#%]/g,'').slice(0,1000); }
  return dropOrderId(out).slice(0,500);
}
function hashSession(value){
  const text = String(value || '');
  if (!text) return '';
  let hash = 2166136261;
  for (let i=0;i<text.length;i++){ hash ^= text.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  return `fnv1a_${(hash>>>0).toString(16)}`;
}
function sanitize(body){
  for (const key of blockedKeys) if (Object.prototype.hasOwnProperty.call(body, key)) throw new Error(`BLOCKED_FIELD_${key}`);
  const event = String(body.event || '').trim();
  if (!allowedEvents.has(event)) throw new Error('EVENT_NOT_ALLOWED');
  const out = { event, createdAt: nowIso() };
  for (const key of allowedKeys) {
    if (!(key in body) || key === 'event' || key === 'createdAt') continue;
    if (key === 'url' || key === 'path' || key === 'referrerPath' || key === 'targetUrl') out[key] = cleanPath(body[key]);
    else if (key === 'sessionIdHash') out[key] = /^fnv1a_[0-9a-f]{1,8}$/.test(String(body[key])) ? String(body[key]) : hashSession(body[key]);
    else out[key] = dropOrderId(String(body[key] || '').replace(/[\r\n\t]/g,'').slice(0,1000)).slice(0,120);
  }
  return out;
}

export async function onRequestPost({ request, env, now = Date.now() }){
  const raw = await readCapped(request, TRACK_LIMITS.maxBody).catch(() => null);
  if (raw === null) return json({ ok:false, error:'BODY_TOO_LARGE' }, 413);
  let event;
  try { event = sanitize(JSON.parse(raw || '{}') ?? {}); } catch (e) { return json({ ok:false, error:e instanceof SyntaxError ? 'INVALID_EVENT' : (e.message || 'INVALID_EVENT') }, 400); }
  if (!env.PRODUCTS_DB || typeof env.PRODUCTS_DB.prepare !== 'function') return json({ ok:true, recorded:false, mode:'no_d1_binding', acceptedEvent:event.event });
  const db = env.PRODUCTS_DB;
  try {
    const caller = `track:ip:${await sha256(clientIp(request))}`;
    const allowed = await withinLimit(db, `${caller}:m`, TRACK_LIMITS.perIpMinute, 60_000, now)
      && await withinLimit(db, `${caller}:d`, TRACK_LIMITS.perIpDay, DAY, now)
      && await withinLimit(db, 'track:all', TRACK_LIMITS.allDay, DAY, now);
    if (!allowed) return json({ ok:false, recorded:false, error:'TOO_MANY_REQUESTS' }, 429);
  } catch {
    return json({ ok:false, recorded:false, mode:'limit_unavailable' }, 503);
  }
  try {
    await env.PRODUCTS_DB.prepare('INSERT INTO conversion_events (id,event,path,target_url,sku,source,session_id_hash,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind(crypto.randomUUID(), event.event, event.path || event.url || '', event.targetUrl || '', event.sku || '', event.source || '', event.sessionIdHash || '', event.createdAt)
      .run();
    return json({ ok:true, recorded:true, acceptedEvent:event.event });
  } catch (e) {
    // The detail goes to the Worker log only; a public endpoint never returns error internals.
    console.error('track-event: D1 write failed', e);
    return json({ ok:true, recorded:false, mode:'d1_write_failed', acceptedEvent:event.event, warning:'D1_WRITE_FAILED' });
  }
}
export async function onRequestGet(){ return json({ ok:false, error:'POST_REQUIRED' }, 405); }
