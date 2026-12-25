import { bureaus, BUREAU_ADDRESSES_CHECKED } from '../../src/lib/letterStudioCore.mjs';
// FREE SAMPLE -> EMAIL -> PAID, and the ONE post-purchase review ask (Growth playbook, 1 Nov 2026).
//
// A visitor types their own address to get the free Letter of Explanation sample
// (functions/api/sample.js). The sample goes out at once, then one email every 3 days: help,
// then one matching offer (the Letter of Explanation Kit, live price from D1), then a last
// email. The series stops for good when the address buys, unsubscribes, or the steps run out.
//
// On a paid checkout the Stripe webhook hands the buyer's address to recordPurchase(), which
// never writes it anywhere: the purchase is remembered as a SHA-256 of the address
// (purchaser_hashes) so the series stops, and the ONE review ask is handed to Resend at once
// with scheduled_at about 3 days out. ApprovalPrep itself stores no buyer address
// (scripts/validate/data-privacy.mjs and scripts/validate/email-nurture.mjs hold that).
//
// Rules enforced here, not in a document: one-click unsubscribe (link + List-Unsubscribe-Post)
// and the mailing address in every email; an opted-out address is never emailed again; at
// most one email per 3 days per address; no fake urgency, no invented reviews, no incentive.
//
// .github/workflows/email-nurture.yml calls /api/nurture-run three times a day. Each run only sends
// what is due, and every send is claimed first-time-only in email_sends, so extra calls are
// harmless.

export const MAILING_ADDRESS = '2055 Lombard St #471024, San Francisco, CA 94147';
export const SITE = 'https://approvalprep.com';
// Resend sends from the mail. subdomain (the root domain's DKIM is a null record), 7 Nov 2026.
export const DEFAULT_FROM = 'ApprovalPrep <hello@mail.approvalprep.com>';
export const REPLY_TO = 'hello@approvalprep.com';
export const SAMPLE_URL = `${SITE}/samples/letter-of-explanation-sample.pdf`;
export const SAMPLE_SOURCE = 'sample:letter-of-explanation';
export const CONSENT_TEXT = 'Email me the free sample, then a few short emails about the ApprovalPrep kits (one every few days at most). I can unsubscribe at any time.';
// The free credit starter (her yes, 7 Nov 2026: "1A yes"): "Before you pay a credit repair
// company", a checklist + one dispute letter frame, shown on the page at once and emailed.
// Its own short series (cs0-cs2), chosen by the signup's source; self-help only (R-ADV-13).
export const STARTER_SOURCE = 'starter:credit-repair';
export const STARTER_CONSENT_TEXT = 'Email me the free starter, then a few short emails about the ApprovalPrep kits (one every few days at most). I can unsubscribe at any time.';
export const STARTER_CHECKLIST = [
  'Get your credit reports free at annualcreditreport.com, the only official site for free reports.',
  'Disputing an error is free: the credit bureau must investigate it at no charge (15 U.S.C. 1681i).',
  'A credit repair company may not charge you before the promised work is done (15 U.S.C. 1679b).',
  'Accurate information can lawfully stay on your report (most negative items for up to 7 years, 15 U.S.C. 1681c), whatever a company charges.',
  'Use the letter below for one error at a time, attach a copy of your proof, and keep a copy of what you send.'
];
// The frame is a whole letter in letter order, with a bracket only where a fact of hers goes; the
// Letter Studio fills the same letter in from her answers and saves it as a PDF.
export const STARTER_LETTER = [
  '[Your full name]',
  '[Your street address, city, state and ZIP]',
  '[Today\'s date]',
  `Send it to the bureau that shows the error: ${bureaus.map((b) => b.lines.join(', ')).join(' · ')}. (Checked ${BUREAU_ADDRESSES_CHECKED}; check the bureau's site before you mail.)`,
  'Re: Dispute of an item on my credit report. Account: [company name and last 4 digits]',
  'To whom it may concern:',
  'I am writing to dispute one item in my credit file. I have circled it on the enclosed copy of my report.',
  'The report shows this for the account above: [what the report says]. This is not accurate. [What is true, in one or two sentences.]',
  'I ask that you investigate this item and correct it, or remove it, so that my report is accurate. Please send me the written results of your investigation.',
  'Sincerely, [your signature and printed name]',
  'Enclosures: copy of my credit report with the item circled; copy of [your proof]'
];
export const SELF_HELP_LINE = 'Self-help templates. Not legal or financial advice. We do not contact bureaus or creditors for you.';

// The free employment verification letter (launch kit, 21 Nov 2026): "employment verification
// letter" is ApprovalPrep's top low-competition search (18,100 a month, KD 6). A checklist and a
// letter frame for the employer to fill in, shown on the page at once and emailed after the
// address is confirmed; its own 3-email series (ev0-ev2): two that help, one that sells.
export const EMPLOYMENT_SOURCE = 'starter:employment-verification';
export const EMPLOYMENT_CONSENT_TEXT = 'Email me the free employment verification letter, then two short emails about proving income (one every few days at most). I can unsubscribe at any time.';
export const EMPLOYMENT_CHECKLIST = [
  'An employment verification letter comes from your employer (HR or your manager), not from you. Handing them this frame makes it quick for them.',
  'Ask for only what the lender or landlord asked for: usually your job title, start date, hours and pay.',
  'It goes on company letterhead, signed, with a phone number or email the reader can use to check it.',
  'Self-employed? Nobody can sign it for you. Lenders and landlords usually ask for tax returns, 1099s or bank statements instead.',
  'Keep a copy of what you send.'
];
export const EMPLOYMENT_LETTER = [
  '[Company letterhead]',
  '[Date]',
  'To: [The landlord, lender or agency that asked]',
  'Re: Employment verification for [employee\'s full name]',
  'To whom it may concern:',
  'This letter confirms that [employee\'s full name] has worked for [company name] since [start date] as a [job title].',
  '[Employee\'s first name] works [full-time / part-time, about __ hours a week]. [Current pay: $__ a year / $__ an hour.]',
  'You can reach me at [phone or email] to confirm these details.',
  'Sincerely,',
  '[Signature]',
  '[Printed name and job title]',
  '[Company name, address and phone]'
];
export const EMPLOYMENT_PLAIN = 'Self-help templates. Not legal or financial advice.';

/** The employment letter series: the letter once confirmed, one email that helps, one that sells. */
export function employmentSequence(prices = {}) {
  return [
    {
      kind: 'ev0', subject: 'Your free employment verification letter',
      heading: 'Your employment verification letter',
      paragraphs: [
        ...EMPLOYMENT_CHECKLIST.map((line, i) => `${i + 1}. ${line}`),
        'The letter (your employer fills in each bracket and signs it on letterhead):'
      ],
      letter: EMPLOYMENT_LETTER,
      after: [EMPLOYMENT_PLAIN],
      cta: { label: 'Draft your own income letter free', url: `${SITE}/letter-writing-studio/` }
    },
    {
      kind: 'ev1', subject: 'Self-employed? What to send instead',
      heading: 'No employer to sign? What to send instead',
      paragraphs: [
        'If you work for yourself, nobody can sign an employment letter for you. Lenders and landlords usually take other proof instead: your last two years of tax returns, this year\'s 1099s, recent bank statements, or a profit and loss statement for this year.',
        'A short letter can tie them together: what you do, how long you have done it and how your income comes in. The free Letter Studio drafts one from your answers (choose "Income or employment").',
        'Send copies, never originals, and keep a copy of everything you send.'
      ],
      cta: { label: 'Draft it free in the Letter Studio', url: `${SITE}/letter-writing-studio/` }
    },
    {
      kind: 'ev2', subject: 'Every income and employment letter, ready to fill in',
      heading: `The Income + Employment Letter Kit${price(prices, 'income-employment-letter-kit')}`,
      paragraphs: [
        'The kit has seven documents: the employment verification letter for your employer to sign, a proof of income letter, a self-employment income letter, a bank statement explanation, a job change letter, an employment gap explanation and a sent-and-received log.',
        `Paid once, no monthly fee. You fill them in and send them yourself. ${EMPLOYMENT_PLAIN} This is the last email in this short series.`
      ],
      cta: { label: 'See the Income + Employment Letter Kit', url: `${SITE}/income-employment-letter-kit/` }
    }
  ];
}

/** The one email that confirms the address before anything else is sent (double opt-in). */
export function confirmStep(source, url) {
  const what = source === STARTER_SOURCE ? 'free credit starter' : source === EMPLOYMENT_SOURCE ? 'free employment verification letter' : 'free letter of explanation sample';
  return {
    kind: 'confirm', subject: `Confirm your email to get your ${what}`,
    heading: 'Please confirm your email',
    paragraphs: [
      `Press the button to confirm this is your address. Then we email you the ${what}, and a few short emails after it, one every few days at most.`,
      'If you did not ask for this, ignore this email. Without a confirmation we send nothing more.'
    ],
    cta: { label: 'Confirm my email', url }
  };
}

/** The credit starter series: the starter at once, one kit email, then the last email, one every 3 days. */
export function starterSequence(prices = {}) {
  return [
    {
      kind: 'cs0', subject: 'Your free starter: before you pay a credit repair company',
      heading: 'Before you pay a credit repair company',
      paragraphs: [
        ...STARTER_CHECKLIST.map((line, i) => `${i + 1}. ${line}`),
        'Your dispute letter (fill in each bracket with your true facts, or let the free Letter Studio fill it in and save it as a PDF):',
        ...STARTER_LETTER,
        `You fill it in and you send it yourself. ${SELF_HELP_LINE}`
      ],
      cta: { label: 'Draft free in the Letter Studio', url: `${SITE}/letter-writing-studio/?situation=credit-dispute` }
    },
    {
      kind: 'cs1', subject: 'Every credit letter, ready to fill in',
      heading: `The Credit Letter Kit${price(prices, 'credit-letter-kit')}`,
      paragraphs: [
        'The starter covers one error. The Credit Letter Kit has templates for a dispute, a goodwill request, a debt validation request and a follow-up to the bureau, plus a credit report error checklist.',
        `Paid once, no monthly fee. You write and send them yourself; nothing is promised about what a bureau or creditor decides. ${SELF_HELP_LINE}`
      ],
      cta: { label: 'See the Credit Letter Kit', url: `${SITE}/credit-letter-kit/` }
    },
    {
      kind: 'cs2', ...LAST_EMAIL,
      paragraphs: [
        'If a lender or landlord is asking you to explain something, or wants proof of income, there is a separate kit for each. You can compare them on one page.',
        LAST_EMAIL.paragraphs[1]
      ]
    }
  ];
}

/** Which series an address gets, from the source it signed up with. */
export const sequenceFor = (source, prices = {}) => (source === STARTER_SOURCE ? starterSequence(prices) : source === EMPLOYMENT_SOURCE ? employmentSequence(prices) : sequence(prices));
const MAGNETS = { loe: [SAMPLE_SOURCE, CONSENT_TEXT], 'credit-starter': [STARTER_SOURCE, STARTER_CONSENT_TEXT], 'employment-letter': [EMPLOYMENT_SOURCE, EMPLOYMENT_CONSENT_TEXT] };

export const DAYS_BETWEEN = 3;
// Resend schedules at most 72 hours ahead; 71 hours keeps a margin.
export const REVIEW_ASK_AFTER_HOURS = 71;
const DAY = 86_400_000;
const MAX_PER_RUN = 50;

// Double opt-in (21 Nov 2026), added as columns so no existing row is rewritten: a row from before
// has confirm_required 0 and keeps its series; every new sign-up has 1 and gets nothing but the one
// confirm email until confirmed_at is set.
export const SIGNUP_COLUMNS = [['email_hash', 'TEXT'], ['confirm_required', 'INTEGER NOT NULL DEFAULT 0'], ['confirmed_at', 'TEXT']];
export const NURTURE_DDL = [
  `CREATE TABLE IF NOT EXISTS email_signups (email TEXT PRIMARY KEY, consent_text TEXT NOT NULL, source TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS email_sends (email_hash TEXT NOT NULL, kind TEXT NOT NULL, sent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, provider_message_id TEXT, PRIMARY KEY (email_hash, kind))`,
  `CREATE TABLE IF NOT EXISTS email_optouts (email_hash TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS purchaser_hashes (email_hash TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS email_signup_flags (email_hash TEXT PRIMARY KEY, flag TEXT NOT NULL, flagged_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`
];

// Suspected bots (24 Dec 2026): the employment-letter form took 1,232 sign-ups from 22 Nov with none
// confirmed. They are marked in their own table, never changed or deleted. The end date is fixed, so
// nobody who signs up after it can ever be marked, and a marked address that confirms is not counted.
export const BOT_FLAG_WINDOW = { source: EMPLOYMENT_SOURCE, from: '2026-11-22 00:00:00', to: '2026-12-25 00:00:00' };
export async function flagSuspectedBots(db) {
  const { source, from, to } = BOT_FLAG_WINDOW;
  await db.prepare("INSERT OR IGNORE INTO email_signup_flags (email_hash, flag) SELECT email_hash, 'suspected_bot' FROM email_signups WHERE source = ? AND confirm_required = 1 AND confirmed_at IS NULL AND email_hash IS NOT NULL AND created_at >= ? AND created_at < ?").bind(source, from, to).run();
}

const price = (prices, slug) => (prices?.[slug] != null ? ` ($${(prices[slug] / 100).toFixed(0)})` : '');

// The last email of the free-sample series. The credit starter series reuses it with its own first
// line: those people were just offered the Credit Letter Kit, so it names the other kits.
const LAST_EMAIL = {
  subject: 'Last email: is your letter about something else?',
  paragraphs: [
    'If your question is about a credit report or a rental application, there is a separate kit for each. You can compare them on one page.',
    'This is the last email in this short series. Good luck with your application.'
  ],
  cta: { label: 'Compare the kits', url: `${SITE}/pricing/` }
};

/**
 * The free-sample series: the sample, help, one matching offer, last email (panel wording,
 * 24 Dec 2026). `prices` = slug -> cents from D1.
 * seq1-seq4 are the four kit emails this replaced: `retired` counts the ones an address already
 * got towards its three, and `replaces` stops the same kit being offered to it twice.
 */
export function sequence(prices = {}) {
  return [
    {
      kind: 'seq0', subject: 'Your free letter of explanation sample',
      heading: 'Here is your free sample.',
      paragraphs: [
        'Two pages: a filled-in sample letter of explanation (every detail made up) and the short list to read before you write yours (what happened, when, what changed, what you are sending).',
        'Keep it short, answer only the question you were asked, and attach real proof where it helps. ApprovalPrep is a self-service tool: you fill it in and you send it yourself.'
      ],
      cta: { label: 'Download the sample (PDF)', url: SAMPLE_URL },
      retired: ['seq1', 'seq2', 'seq3', 'seq4']
    },
    {
      kind: 'loe1', subject: 'Three things to check before you send your letter',
      paragraphs: [
        'Read your letter once as the person deciding.',
        '1. Does the first line answer the question they asked?',
        '2. Does it give dates, and say what is different now?',
        '3. Is there a document behind each important fact?',
        "Take out anything they didn't ask about. Extra detail often raises new questions."
      ]
    },
    {
      kind: 'loe2', replaces: 'seq1', subject: "If you'd rather start from a template",
      paragraphs: [
        `The Letter of Explanation Kit${price(prices, 'letter-of-explanation')} has editable templates for 9 situations, including late payments, large deposits and address history.`,
        "Each one has fill-in prompts and a list of what to attach. You write and send the letter yourself. We can't promise what anyone decides."
      ],
      cta: { label: 'See the Letter of Explanation Kit', url: `${SITE}/letter-of-explanation/` }
    },
    { kind: 'loe3', ...LAST_EMAIL }
  ];
}

export function reviewAsk(productName) {
  return {
    kind: 'review_ask', subject: 'A quick question about your ApprovalPrep kit',
    heading: 'Did the kit help?',
    paragraphs: [
      `If ${productName ? `the ${productName}` : 'the kit you bought'} helped, would you reply with a sentence or two about how? We would only ever show it with your first name, and only if you say yes in your reply.`,
      'If you would rather not, just ignore this. It is the only time we will ask.'
    ]
  };
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function emailHash(email) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(email).trim().toLowerCase())));
}

async function hmac(secret, value, purpose = 'unsubscribe') {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${purpose}:${value}`))).slice(0, 32);
}

/** The confirm link: a hash of the address and its own signature (an unsubscribe token never confirms). */
export async function confirmUrl(secret, hash) {
  return `${SITE}/api/confirm?id=${hash}&t=${await hmac(secret, hash, 'confirm')}`;
}

export async function verifyConfirm(secret, hash, token) {
  if (!/^[0-9a-f]{64}$/.test(String(hash)) || !/^[0-9a-f]{32}$/.test(String(token))) return false;
  return (await hmac(secret, hash, 'confirm')) === token;
}

/** The link carries a hash of the address and a signature, never the address itself. */
export async function unsubscribeUrl(secret, hash) {
  return `${SITE}/api/unsubscribe?id=${hash}&t=${await hmac(secret, hash)}`;
}

export async function verifyUnsubscribe(secret, hash, token) {
  if (!/^[0-9a-f]{64}$/.test(String(hash)) || !/^[0-9a-f]{32}$/.test(String(token))) return false;
  return (await hmac(secret, hash)) === token;
}

export function normalizeEmail(raw) {
  const email = String(raw ?? '').trim().toLowerCase();
  if (email.length < 6 || email.length > 254) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : null;
}

export const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** One email, html + text, both with the unsubscribe link and the mailing address. */
export function renderEmail(step, unsubscribe) {
  const footer = 'You are getting this because you asked for a free sample, starter or letter, or bought from ApprovalPrep.';
  const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#1f2933;line-height:1.55">${step.heading ? `<h1 style="font-size:22px">${esc(step.heading)}</h1>` : ''}${step.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}${step.letter ? `<div style="border:2px solid #1D1C21;border-radius:8px;padding:16px 18px;margin:16px 0;background:#fff">${step.letter.map((l) => `<p style="margin:0 0 8px">${esc(l)}</p>`).join('')}</div>` : ''}${(step.after ?? []).map((p) => `<p>${esc(p)}</p>`).join('')}${step.cta ? `<p><a href="${esc(step.cta.url)}" style="display:inline-block;background:#1f2933;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:700">${esc(step.cta.label)}</a></p>` : ''}<hr style="border:none;border-top:1px solid #ddd;margin:28px 0 12px"><p style="font-size:12px;color:#777">${esc(footer)} <a href="${esc(unsubscribe)}">Unsubscribe</a> (one click).<br>ApprovalPrep, ${esc(MAILING_ADDRESS)}</p></div>`;
  const text = `${step.heading ? `${step.heading}\n\n` : ''}${step.paragraphs.join('\n\n')}${step.letter ? `\n\n------ letter ------\n${step.letter.join('\n')}\n------ end of letter ------` : ''}${(step.after ?? []).map((p) => `\n\n${p}`).join('')}${step.cta ? `\n\n${step.cta.label}: ${step.cta.url}` : ''}\n\n--\n${footer}\nUnsubscribe (one click): ${unsubscribe}\nApprovalPrep, ${MAILING_ADDRESS}\n`;
  return { html, text };
}

/** NAMED STOP when sending cannot work; null when it can. */
export function nurtureStop(env) {
  if (!env?.PRODUCTS_DB) return 'NAMED STOP [NO_DB] the PRODUCTS_DB binding is missing';
  if (!env.RESEND_API_KEY) return 'NAMED STOP [NO_RESEND_KEY] RESEND_API_KEY is not set on the Pages project';
  if (!env.DOWNLOAD_SIGNING_SECRET) return 'NAMED STOP [NO_SIGNING_SECRET] DOWNLOAD_SIGNING_SECRET is not set, so no unsubscribe link can be signed';
  return null;
}

export async function ensureTables(db) {
  for (const ddl of NURTURE_DDL) await db.prepare(ddl).run();
  const have = new Set(((await db.prepare('PRAGMA table_info(email_signups)').bind().all()).results ?? []).map((c) => c.name));
  for (const [name, type] of SIGNUP_COLUMNS) if (!have.has(name)) await db.prepare(`ALTER TABLE email_signups ADD COLUMN ${name} ${type}`).run();
}

const sqlTime = (ms) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
const parseSql = (v) => Date.parse(`${String(v).replace(' ', 'T')}Z`);

// Nobody gets more than this many emails after their free one, old series and new counted together.
export const MAX_FOLLOW_UPS = 3;

/** Which step is due now for an address. Pure. */
export function dueStep(steps, sentKinds, lastSentAt, now) {
  const [first, ...followUps] = steps;
  let next = first;
  if (sentKinds.has(first.kind)) {
    const had = [...(first.retired ?? []), ...followUps.map((s) => s.kind)].filter((k) => sentKinds.has(k)).length;
    const room = MAX_FOLLOW_UPS - had;
    // With less room than emails left, the later ones go: the last email always closes the series.
    next = room > 0 && !sentKinds.has(followUps.at(-1).kind)
      ? followUps.filter((s) => !sentKinds.has(s.kind) && !sentKinds.has(s.replaces)).slice(-room)[0]
      : undefined;
  }
  if (!next) return null;
  if (!['seq0', 'cs0', 'ev0'].includes(next.kind) && lastSentAt != null && now - lastSentAt < DAYS_BETWEEN * DAY) return null;
  return next;
}

/** The last Resend refusal in this isolate, named for the stop line. */
let lastSendFailure = null;
export const sendFailureStop = (n) => `NAMED STOP [RESEND_SEND_FAILED] ${n} email(s) not sent (${lastSendFailure ?? 'unknown error'}); check RESEND_API_KEY and the sending domain on the approvalprep Pages project`;

async function sendOnce(env, email, hash, step, fetchImpl, scheduledAt = null) {
  const db = env.PRODUCTS_DB;
  const claim = await db.prepare('INSERT OR IGNORE INTO email_sends (email_hash, kind) VALUES (?, ?)').bind(hash, step.kind).run();
  if (claim?.meta?.changes === 0) return 'ALREADY';
  const unsubscribe = await unsubscribeUrl(env.DOWNLOAD_SIGNING_SECRET, hash);
  const { html, text } = renderEmail(step, unsubscribe);
  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: env.APP_FROM_EMAIL || env.EMAIL_FROM || DEFAULT_FROM, to: [email], reply_to: env.EMAIL_REPLY_TO || REPLY_TO, subject: step.subject, html, text,
      headers: { 'List-Unsubscribe': `<${unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      ...(scheduledAt ? { scheduled_at: scheduledAt } : {})
    })
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    await db.prepare('DELETE FROM email_sends WHERE email_hash = ? AND kind = ?').bind(hash, step.kind).run(); // retry next run
    // Rule 0 (7 Nov 2026: every send had failed with Resend 401 while the site said "on its way"):
    // the failure is named, with Resend's own words, so the run can go red on it.
    lastSendFailure = `Resend HTTP ${res.status}${body?.message ? `: ${String(body.message).slice(0, 160)}` : ''}`;
    console.error(JSON.stringify({ event: 'NURTURE_SEND_FAILED', kind: step.kind, status: res.status, message: body?.message ?? null }));
    return 'FAILED';
  }
  await db.prepare('UPDATE email_sends SET provider_message_id = ? WHERE email_hash = ? AND kind = ?').bind(body.id ?? null, hash, step.kind).run();
  return 'SENT';
}

async function livePrices(db) {
  try {
    const rows = (await db.prepare("SELECT slug, price_cents FROM products WHERE status = 'live'").bind().all()).results ?? [];
    return Object.fromEntries(rows.map((r) => [r.slug, Number(r.price_cents)]));
  } catch { return {}; }
}

/**
 * Store a typed-in sign-up and send ONE email: the confirm link (double opt-in). Nothing else goes
 * to the address until it is confirmed (confirmSignup). magnet: 'loe' | 'credit-starter' | 'employment-letter'.
 * The sign-up is stored before any send, so a Resend outage loses nothing: the next nurture run
 * sends the confirm email, and the claim in email_sends means it is never sent twice.
 */
export async function signUpForSample(env, email, fetchImpl = fetch, magnet = 'loe', now = Date.now()) {
  const [source, consent] = MAGNETS[magnet] ?? MAGNETS.loe;
  const stop = nurtureStop(env);
  if (stop && !env?.PRODUCTS_DB) return { status: 'STOPPED', stop };
  const db = env.PRODUCTS_DB;
  await ensureTables(db);
  const hash = await emailHash(email);
  await db.prepare('INSERT INTO email_signups (email, consent_text, source, email_hash, confirm_required) VALUES (?, ?, ?, ?, 1) ON CONFLICT(email) DO NOTHING').bind(email, consent, source, hash).run();
  if (stop) return { status: 'STOPPED', stop };
  if (await db.prepare('SELECT 1 FROM email_optouts WHERE email_hash = ?').bind(hash).first()) return { status: 'OPTED_OUT' };
  const row = await db.prepare('SELECT source, confirm_required, confirmed_at FROM email_signups WHERE email = ?').bind(email).first();
  if (!row?.confirm_required || row.confirmed_at) return { status: 'SUBSCRIBED' };
  // Lost the confirm email? Signing up again a day or more later sends it once more.
  const claim = await db.prepare("SELECT sent_at FROM email_sends WHERE email_hash = ? AND kind = 'confirm'").bind(hash).first();
  if (claim && now - parseSql(claim.sent_at) >= DAY) await db.prepare("DELETE FROM email_sends WHERE email_hash = ? AND kind = 'confirm'").bind(hash).run();
  const result = await sendOnce(env, email, hash, confirmStep(row.source, await confirmUrl(env.DOWNLOAD_SIGNING_SECRET, hash)), fetchImpl);
  return { status: result === 'ALREADY' ? 'PENDING' : result };
}

/**
 * The confirm button (POST /api/confirm): marks the address confirmed and sends the free item at
 * once. An unsubscribe always wins: an opted-out address is never confirmed or emailed.
 * A failed send is retried by the next nurture run (the claim is released).
 */
export async function confirmSignup(env, hash, fetchImpl = fetch, now = Date.now()) {
  const db = env.PRODUCTS_DB;
  await ensureTables(db);
  const row = await db.prepare('SELECT email, source, confirmed_at FROM email_signups WHERE email_hash = ?').bind(hash).first();
  if (!row) return { status: 'UNKNOWN' };
  if (await db.prepare('SELECT 1 FROM email_optouts WHERE email_hash = ?').bind(hash).first()) return { status: 'OPTED_OUT', source: row.source };
  if (!row.confirmed_at) await db.prepare('UPDATE email_signups SET confirmed_at = ? WHERE email_hash = ? AND confirmed_at IS NULL').bind(sqlTime(now), hash).run();
  const sent = await sendOnce(env, row.email, hash, sequenceFor(row.source, await livePrices(db))[0], fetchImpl);
  return { status: 'CONFIRMED', source: row.source, sent };
}

/** Counts only (no address), for the Boss OS scorecard: GET /api/nurture-run with the run secret. */
export async function signupCounts(db) {
  await ensureTables(db);
  const one = async (sql) => Number((await db.prepare(sql).bind().first())?.n ?? 0);
  const bySource = Object.fromEntries((((await db.prepare('SELECT source, COUNT(*) AS n FROM email_signups GROUP BY source').bind().all()).results) ?? []).map((r) => [r.source ?? 'unknown', Number(r.n)]));
  return {
    signups: await one('SELECT COUNT(*) AS n FROM email_signups'),
    confirmed: await one('SELECT COUNT(*) AS n FROM email_signups WHERE confirm_required = 0 OR confirmed_at IS NOT NULL'),
    awaiting_confirmation: await one('SELECT COUNT(*) AS n FROM email_signups WHERE confirm_required = 1 AND confirmed_at IS NULL'),
    unsubscribed: await one('SELECT COUNT(*) AS n FROM email_optouts'),
    suspected_bots: await one('SELECT COUNT(*) AS n FROM email_signups s JOIN email_signup_flags f ON f.email_hash = s.email_hash WHERE s.confirmed_at IS NULL'),
    by_source: bySource
  };
}

/**
 * Is there a mail server for this address's domain? Cloudflare DNS over HTTPS (free). A domain that
 * does not exist, or says it takes no mail (null MX, RFC 7505), is refused before anything is sent.
 * Any lookup failure lets the sign-up through: an outage never turns a real person away.
 */
export async function mailDomainOk(email, fetchImpl = fetch) {
  const domain = String(email).split('@')[1];
  const ask = async (type) => {
    const res = await fetchImpl(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=${type}`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(2500) });
    if (!res.ok) throw Error(`DoH ${res.status}`);
    return res.json();
  };
  try {
    const mx = await ask('MX');
    if (mx.Status === 3) return false; // NXDOMAIN
    if (mx.Status !== 0) return true; // SERVFAIL and the like: the lookup failed, not the address
    const answers = (mx.Answer ?? []).filter((a) => a.type === 15).map((a) => String(a.data).trim());
    if (answers.length) return !answers.every((a) => /^0\s+\.?$/.test(a));
    // No MX: mail goes to the domain's own address (RFC 5321 5.1), IPv4 or IPv6.
    for (const type of ['A', 'AAAA']) {
      const r = await ask(type);
      if (r.Status !== 0) return true;
      if ((r.Answer ?? []).some((x) => x.type === 1 || x.type === 28)) return true;
    }
    return false;
  } catch { return true; }
}

/**
 * Called by the Stripe webhook on a paid checkout. Stores only a hash of the address (the series
 * stops on purchase) and hands the ONE review ask to Resend, scheduled about 3 days out. The
 * address is used for that one request and never written to D1.
 */
export async function recordPurchase(env, email, productName, now = Date.now(), fetchImpl = fetch) {
  const clean = normalizeEmail(email);
  const db = env?.PRODUCTS_DB;
  if (!db || !clean) return { status: 'SKIPPED' };
  await ensureTables(db);
  const hash = await emailHash(clean);
  await db.prepare('INSERT OR IGNORE INTO purchaser_hashes (email_hash) VALUES (?)').bind(hash).run();
  const stop = nurtureStop(env);
  if (stop) return { status: 'STOPPED', stop };
  if (await db.prepare('SELECT 1 FROM email_optouts WHERE email_hash = ?').bind(hash).first()) return { status: 'OPTED_OUT' };
  const at = new Date(now + REVIEW_ASK_AFTER_HOURS * 3_600_000).toISOString();
  return { status: await sendOnce(env, clean, hash, reviewAsk(productName), fetchImpl, at) };
}

/** One run: the series emails that are due. */
export async function runNurture(env, now = Date.now(), fetchImpl = fetch) {
  const stop = nurtureStop(env);
  if (stop) return { stop, sent: 0 };
  const db = env.PRODUCTS_DB;
  await ensureTables(db);
  await flagSuspectedBots(db);
  const optouts =new Set(((await db.prepare('SELECT email_hash FROM email_optouts').bind().all()).results ?? []).map((r) => r.email_hash));
  const buyers = new Set(((await db.prepare('SELECT email_hash FROM purchaser_hashes').bind().all()).results ?? []).map((r) => r.email_hash));
  const byHash = new Map();
  for (const s of (await db.prepare('SELECT email_hash, kind, sent_at FROM email_sends').bind().all()).results ?? []) {
    const e = byHash.get(s.email_hash) ?? { kinds: new Set(), last: null };
    e.kinds.add(s.kind); e.last = Math.max(e.last ?? 0, parseSql(s.sent_at));
    byHash.set(s.email_hash, e);
  }
  const prices = await livePrices(db);
  let sent = 0; let failed = 0;
  for (const r of (await db.prepare('SELECT email, source, confirm_required, confirmed_at FROM email_signups ORDER BY created_at').bind().all()).results ?? []) {
    if (sent >= MAX_PER_RUN) break;
    const hash = await emailHash(r.email);
    if (optouts.has(hash) || buyers.has(hash)) continue; // stop on unsubscribe or purchase
    const e = byHash.get(hash) ?? { kinds: new Set(), last: null };
    // Not confirmed yet: only the one confirm email, resent here only if its first send failed.
    const step = r.confirm_required && !r.confirmed_at
      ? (e.kinds.has('confirm') ? null : confirmStep(r.source, await confirmUrl(env.DOWNLOAD_SIGNING_SECRET, hash)))
      : dueStep(sequenceFor(r.source, prices), e.kinds, e.last, now);
    if (!step) continue;
    const result = await sendOnce(env, r.email, hash, step, fetchImpl);
    if (result === 'SENT') { sent++; e.kinds.add(step.kind); e.last = now; byHash.set(hash, e); }
    else if (result === 'FAILED') failed++;
  }
  // A run where any due email failed is a named stop (the tick answers 503 and the workflow goes red).
  return { stop: failed ? sendFailureStop(failed) : null, sent, failed };
}

/** Unsubscribe: record the opt-out by hash. */
export async function optOut(db, hash) {
  await ensureTables(db);
  await db.prepare('INSERT OR IGNORE INTO email_optouts (email_hash) VALUES (?)').bind(hash).run();
}
