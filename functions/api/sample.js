import { json } from '../_runtime/responses.js';
import { mailDomainOk, normalizeEmail, sendFailureStop, signUpForSample } from '../_runtime/nurture.js';
import { DAY, HOUR, clientIp, isTor, sha256, withinLimit } from '../_runtime/rate-limit.js';
import { fileLoop } from '../_runtime/review.js';

// The sample goes to any typed-in address, so sends are capped: 5 an hour per IP, 100 a day overall,
// and confirmFormDay confirmation emails per form per UTC day. Real sign-ups peaked at 13 a day on
// one form and are usually under 3; a bot moving off Tor stops at the ceiling.
export const SAMPLE_LIMITS = { perIpHour: 5, globalDay: 100, confirmFormDay: 25 };

// A form sent less than 3 seconds after its page opened was not typed by a person.
export const MIN_FILL_MS = 3000;

// Junk lead domains (owner ruling, 26 Oct 2026). The list lives only in the deployment's
// BLOCKED_LEAD_DOMAINS setting (comma-separated), never in this public repo. Unset or empty blocks
// nothing. A listed domain covers its subdomains.
function isBlockedLeadDomain(email, list) {
  const domain = email.split('@')[1];
  return String(list ?? '').split(/[\s,;]+/)
    .map((entry) => entry.trim().toLowerCase().replace(/^[@.]+|\.+$/g, ''))
    .filter((entry) => entry.includes('.')) // a stray "com" must never block every .com
    .some((entry) => domain === entry || domain.endsWith(`.${entry}`));
}

// One Open Loops row on Boss OS for all the forms; asked at most once an hour per form, so a flood
// does not become a flood of calls.
async function alertCeiling(env, magnet, fetchImpl) {
  try { if (!(await withinLimit(env.PRODUCTS_DB, `confirm-alert:${magnet}`, 1, HOUR))) return; } catch { return; }
  await fileLoop(env, fetchImpl, 'SIGNUP_CONFIRM_CEILING', `ApprovalPrep: more than ${SAMPLE_LIMITS.confirmFormDay} free-letter confirmation emails asked for in one day (${magnet})`,
    'Read POST /api/sample by country in Cloudflare analytics for a bot. Emails for that form start again at 00:00 UTC; the page still shows the free item.');
}

// The free sample, credit starter and employment letter sign-ups (src/components/*Signup.astro).
// The visitor types their own address and ticks consent; the page shows the free item at once, and
// the ONE email sent now asks them to confirm the address (double opt-in). The free item and the
// short series follow only after the confirm button (functions/api/confirm.js, nurture.js).
export async function onRequestPost(context, fetchImpl = fetch, dnsFetch = fetch) {
  const { request, env } = context;
  const body = await request.json().catch(() => null);
  if (!body) return json({ ok: false, error: 'Invalid request.' }, 400);
  if (body.company) return json({ ok: true }); // honeypot
  const email = normalizeEmail(body.email);
  if (!email) return json({ ok: false, error: 'Enter a valid email address.' }, 400);
  if (body.consent !== true) return json({ ok: false, error: 'Please tick the box so we can email it to you.' }, 400);
  // Tor: the page still shows the free item; nothing is sent, stored or counted (a bot posted
  // strangers' addresses from Tor, December 2026). No row means the nurture timer never mails them.
  if (isTor(request)) return json({ ok: true, emailed: false, state: 'no_email_tor' });
  // Too fast (24 Dec 2026): nothing is sent, stored or counted, and a person just presses again. The
  // page sends the number, so this stops a script that does not know about it, not one written for it.
  if (typeof body.elapsedMs !== 'number' || !(body.elapsedMs >= MIN_FILL_MS)) {
    return json({ ok: false, error: 'That was very fast. Wait a moment, then press the button again. If this message stays, reload the page.' }, 400);
  }
  const unavailable = () => json({ ok: false, error: 'Sign-up is unavailable right now. Please try again shortly.' }, 503);
  if (!env.PRODUCTS_DB) return unavailable();
  // The limit store down is a plain "try again shortly" (503), never an uncounted send and never a bare 500.
  const storeDown = () => {
    console.error(JSON.stringify({ event: 'SAMPLE_LIMIT_UNAVAILABLE', stop: 'NAMED STOP [SAMPLE_LIMIT_UNAVAILABLE] the rate-limit store failed' }));
    return unavailable();
  };
  let allowed;
  try {
    allowed = await withinLimit(env.PRODUCTS_DB, `sample:ip:${await sha256(clientIp(request))}`, SAMPLE_LIMITS.perIpHour, HOUR)
      && await withinLimit(env.PRODUCTS_DB, 'sample:global', SAMPLE_LIMITS.globalDay, DAY);
  } catch { return storeDown(); }
  if (!allowed) return json({ ok: false, error: 'Too many sign-ups right now. Please try again later.' }, 429);
  if (!(await mailDomainOk(email, dnsFetch))) return json({ ok: false, error: 'That email address cannot receive mail. Please check the part after the @.' }, 400);
  // A junk lead domain gets the usual answer, with nothing sent and nothing stored. It comes after
  // every refusal above, so a listed address is limited and refused like any other.
  if (isBlockedLeadDomain(email, env.BLOCKED_LEAD_DOMAINS ?? '')) return json({ ok: true, emailed: true, state: 'confirm_sent' });
  const magnet = ['credit-starter', 'employment-letter'].includes(body.magnet) ? body.magnet : 'loe';
  // Over the day's ceiling: the page still shows the free item, nothing is sent or stored (a stored,
  // unsent row would be mailed by the nurture timer), and Boss OS is told.
  let underCeiling;
  try { underCeiling = await withinLimit(env.PRODUCTS_DB, `confirm:${magnet}`, SAMPLE_LIMITS.confirmFormDay, DAY); } catch { return storeDown(); }
  if (!underCeiling) {
    console.error(JSON.stringify({ event: 'SIGNUP_CONFIRM_CEILING', form: magnet, stop: `NAMED STOP [SIGNUP_CONFIRM_CEILING] over ${SAMPLE_LIMITS.confirmFormDay} confirmation emails asked for today` }));
    const alert = alertCeiling(env, magnet, fetchImpl);
    if (typeof context.waitUntil === 'function') context.waitUntil(alert); else await alert;
    return json({ ok: true, emailed: false, state: 'no_email_today' });
  }
  const sent = await signUpForSample(env, email, fetchImpl, magnet);
  // state tells the page what really happened: a confirm email just sent, one sent earlier and
  // still waiting, an address already on the list, an unsubscribed address, or nothing sent.
  const state = { SENT: 'confirm_sent', PENDING: 'confirm_pending', SUBSCRIBED: 'already_subscribed', OPTED_OUT: 'opted_out' }[sent.status] ?? 'not_sent';
  const emailed = state !== 'not_sent' && state !== 'opted_out';
  // Not emailed is said, never hidden: the page tells the visitor plainly, and the stop is logged by
  // name. The claim was released, so the next nurture tick retries it and goes red if it fails again.
  const stop = emailed || sent.status === 'OPTED_OUT' ? null : (sent.stop ?? sendFailureStop(1));
  if (stop) console.error(JSON.stringify({ event: 'SAMPLE_NOT_SENT', stop }));
  return json({ ok: true, emailed, state, ...(stop ? { stop } : {}) });
}
export async function onRequestGet() { return json({ ok: false, error: 'POST_REQUIRED' }, 405); }
