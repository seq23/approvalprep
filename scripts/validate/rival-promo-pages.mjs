#!/usr/bin/env node
// The rival pages: "<rival> promo code" (panel 19 Dec 2026, her Legal call) and the compared, cost and
// alternative pages (panel 28 Dec 2026). Reads the BUILT pages in dist/ and the data in
// data/content/rival_promo_pages.json, and pins what the panels settled:
//   title and H1 from the data · the small "not affiliated / not a credit repair company" line inside the
//   first screen · our button right under the first table · every rival fact dated and linked, read within
//   60 days · money only ours, a dated source's, or checked arithmetic on it · no Coupon schema · a code only
//   when the rival publishes it, with its source and read date · a guarantee only the rival's own, sourced ·
//   no scam/fraud wording beside a rival name · no R-ADV-13 outcome words · no two pages sharing a third of
//   their sentences · the pages in the sitemap and llms-full.txt · the cost-page section · the home rows.
// The run also feeds each check a page broken exactly its way and fails unless the check goes red, so a check
// that sees nothing cannot pass (rule-zero-shapes).
import fs from "node:fs";
import { fail, requireBuildOutput } from "./_common.mjs";
import { APP_KIT_PRICE } from "../../src/lib/appPrice.mjs";
import { priceLabelFromCents } from "../../src/lib/kitPrice.mjs";
import { fill, kitContents } from "../../src/lib/rivalPage.mjs";
import { ageInDays, isFresh, MAX_AGE_DAYS, QUOTED_PAGE, WARN_AHEAD_DAYS } from "../../src/components/quotedCompany.mjs";

const FIRST_SCREEN_CHARS = 700; // text between the end of the H1 and the small line (about one phone screen)
const TWIN_LIMIT = 100 / 3; // the brief's line: under a third of one page's sentences on another

// &amp; is decoded last so "&amp;quot;" stays "&quot;" (no double unescape).
const decode = (s) => s.replace(/&#39;|&#x27;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, "&");
const textOf = (html) => decode(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
// The free-starter sign-up block is shared with other pages and holds its own sample letter; it is not this page's copy.
const withoutStarter = (h) => h.replace(/<section(?:(?!<\/section>)[\s\S])*?data-starter-done[\s\S]*?<\/section>/i, " ");
const mainOf = (html) => { const m = html.match(/<main[\s\S]*?<\/main>/i); return withoutStarter(m ? m[0] : html.slice(html.indexOf("<body"))); };
const jsonLd = (html) => [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].flatMap((m) => { try { const v = JSON.parse(m[1]); return Array.isArray(v) ? v : v["@graph"] || [v]; } catch { return [{ "@type": "UNPARSEABLE" }]; } });
const types = (node) => [].concat(node?.["@type"] ?? []).map(String);
const amounts = (s) => [...s.matchAll(/\$\s?\d+(?:,\d{3})*(?:\.\d+)?/g)].map((m) => m[0].replace(/\s/g, ""));

const TITLE_MAX = 60;
const titleOf = (html) => textOf((html.match(/<title>([\s\S]*?)<\/title>/i) || [, ""])[1]);
const h1Of = (html) => textOf((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [, ""])[1]);

// The pages people reach from search (23 Dec 2026): what each title, H1 and first screen must still do.
export function checkRankPages({ read, kit, quoted = [], todayMs }) {
  const out = [];
  const need = (ok, message) => { if (!ok) out.push(message); };
  const page = (path) => { const html = read(`${path}${path ? "/" : ""}index.html`); if (html == null) out.push(`/${path}: not in the build`); return html; };
  const searched = (path, html, title, h1) => {
    const t = titleOf(html);
    for (const word of title) need(t.toLowerCase().includes(word.toLowerCase()), `/${path}: title lacks "${word}": "${t}"`);
    need(t.length <= TITLE_MAX, `/${path}: title is ${t.length} characters: "${t}"`);
    for (const word of h1) need(h1Of(html).toLowerCase().includes(word.toLowerCase()), `/${path}: H1 lacks "${word}": "${h1Of(html)}"`);
  };

  const kitPage = page("credit-letter-kit");
  if (kitPage) {
    searched("credit-letter-kit", kitPage, ["Credit Dispute Letter Template", kit], ["Credit dispute letter template", "free"]);
    const main = mainOf(kitPage);
    const letter = main.match(/<pre[^>]*data-letter-text[^>]*>([\s\S]*?)<\/pre>/i);
    const text = letter ? decode(letter[1]) : "";
    need(/Re: Dispute/.test(text) && /Sincerely,/.test(text) && /\[Your full name\]/.test(text), "/credit-letter-kit: the whole free letter is not on the page");
    need(letter && !amounts(textOf(main.slice(0, main.indexOf(letter[0]) + letter[0].length))).length, "/credit-letter-kit: a price stands above the free letter");
    need(main.includes('href="/dispute-letter-checker/"'), "/credit-letter-kit: no link to the letter checker");
  }

  const lex = page("lexington-law-alternative");
  if (lex) searched("lexington-law-alternative", lex, ["Lexington Law Alternative", kit], ["Lexington Law Alternative"]);

  const costPath = "questions/how-much-does-credit-repair-cost";
  const cost = page(costPath);
  if (cost) {
    searched(costPath, cost, ["How Much Does Credit Repair Cost"], ["How Much Does Credit Repair Cost"]);
    const rows = [...cost.matchAll(/<(li|tr)\b[^>]*>[\s\S]*?<\/\1>/gi)].map((m) => m[0]);
    for (const q of quoted.filter((q) => isFresh(q, todayMs))) need(rows.some((r) => r.includes(`href="${q.sourceUrl}"`) && textOf(r).includes(q.rival.replace(/^The /, "")) && amounts(textOf(r)).length), `/${costPath}: no priced, linked row for ${q.rival}`);
    need(cost.includes('href="/dispute-letter-checker/"'), `/${costPath}: no link to the letter checker`);
  }

  const home = page("");
  if (home) {
    const line = (home.match(/<p[^>]*data-compare-line[^>]*>([\s\S]*?)<\/p>/i) || [, ""])[1];
    for (const href of ["/credit-saint-promo-code/", "/the-credit-people-promo-code/", "/lexington-law-promo-code/", "/dispute-letter-checker/"]) need(line.includes(`href="${href}"`), `home page: the comparing-prices line lacks a link to ${href}`);
  }

  const pricing = page("pricing");
  if (pricing) {
    const line = textOf((pricing.match(/<p[^>]*data-price-line[^>]*>([\s\S]*?)<\/p>/i) || [, ""])[1]);
    need(/Kits are \$\d+ to \$\d+ each, paid once\. The Complete Bundle is \$\d+\./.test(line), `/pricing: the price line by the heading is missing or broken: "${line}"`);
  }
  return out;
}

// Each check above, on the real page broken exactly its way.
function selfTestRank(good) {
  const cases = [
    ["kit title loses the search", "credit-letter-kit/index.html", (h) => h.replace(/<title>[\s\S]*?<\/title>/, "<title>Credit Letter Kit</title>"), /title lacks "Credit Dispute/],
    ["kit H1 loses the search", "credit-letter-kit/index.html", (h) => h.replace(/<h1([^>]*)>[\s\S]*?<\/h1>/, "<h1$1>Credit letter kit</h1>"), /H1 lacks/],
    ["free letter removed", "credit-letter-kit/index.html", (h) => h.replace(/<pre[^>]*data-letter-text[\s\S]*?<\/pre>/, ""), /whole free letter/],
    ["free letter cut short", "credit-letter-kit/index.html", (h) => h.replace("Sincerely,", ""), /whole free letter/],
    ["a price above the free letter", "credit-letter-kit/index.html", (h) => h.replace("<pre", "<p>Only $19.</p><pre"), /price stands above/],
    ["kit page loses the checker link", "credit-letter-kit/index.html", (h) => h.split('href="/dispute-letter-checker/"').join('href="/"'), /letter checker/],
    ["Lexington alternative title changes", "lexington-law-alternative/index.html", (h) => h.replace(/<title>[\s\S]*?<\/title>/, "<title>Lexington Law Alternative</title>"), /title lacks/],
    ["a search title too long", "lexington-law-alternative/index.html", (h) => h.replace("</title>", " and a very long tail of extra words</title>"), /characters/],
    ["cost H1 changes", "questions/how-much-does-credit-repair-cost/index.html", (h) => h.replace(/<h1([^>]*)>[\s\S]*?<\/h1>/, "<h1$1>Prices</h1>"), /H1 lacks/],
    ["cost rows gone", "questions/how-much-does-credit-repair-cost/index.html", (h) => h.replace(/<li\b[\s\S]*?<\/li>/g, ""), /no priced, linked row/],
    ["home compare line gone", "index.html", (h) => h.replace(/<p[^>]*data-compare-line[\s\S]*?<\/p>/, ""), /comparing-prices line/],
    ["pricing line prints nothing", "pricing/index.html", (h) => h.replace(/Kits are \$\d+ to \$\d+/, "Kits are undefined to undefined"), /price line/]
  ];
  const stillGreen = [];
  for (const [name, rel, mutate, expect] of cases) {
    const failures = checkRankPages({ ...good, read: (r) => (r === rel ? mutate(good.read(r)) : good.read(r)) });
    if (!failures.some((f) => expect.test(f))) stillGreen.push(`${name} (expected ${expect}; saw ${failures[0] || "no failure"})`);
  }
  return { cases: cases.length, stillGreen };
}

// Six months of a plan plus its first fee: allowed only when the sum is right and both parts are sourced.
export function derivedAmounts(page, sourced, out) {
  const num = (a) => Number(String(a).replace(/[$,]/g, ""));
  return (page.derived || []).map((d) => {
    if (Math.abs(num(d.fee) + d.months * num(d.monthly) - num(d.amount)) > 0.005) out.push(`${page.path}: ${d.amount} is not ${d.fee} plus ${d.months} months of ${d.monthly}`);
    for (const part of [d.monthly, d.fee]) if (part !== "$0" && !sourced.has(part)) out.push(`${page.path}: ${d.amount} is built on ${part}, which no listed source gives`);
    return d.amount;
  });
}

// Returns a list of failure strings for one built page. `page` is the data record with {kit} filled.
export function checkPage({ html, page, kit, todayMs, cfpbAmounts = [] }) {
  const out = [];
  const where = page.path;
  const main = mainOf(html);
  const body = textOf(main);
  const rival = page.rival;
  const linked = (page.sources || []).filter((s) => s.link !== false && s.url.startsWith("https://"));

  // 1. what search shows
  const h1 = h1Of(html);
  if (h1 !== page.h1) out.push(`${where}: H1 is not the data's H1: "${h1}"`);
  if (["promo", "alternative"].includes(page.kind) && !(/free/i.test(h1) && h1.includes(`${kit} once`))) out.push(`${where}: H1 must say free and "${kit} once": "${h1}"`);
  const title = titleOf(html);
  const inTitle = {
    promo: [rival, "Promo Code?", kit, ...(page.lowestMonthly ? [`${page.lowestMonthly}/mo`] : [])],
    alternative: [rival, "Alternative", kit],
    cost: [rival, "Cost"],
    compared: ["Credit Repair Companies Compared"]
  }[page.kind] || ["(unknown page kind)"];
  for (const need of inTitle) if (!title.includes(need)) out.push(`${where}: title lacks "${need}": "${title}"`);
  if (title.length > TITLE_MAX) out.push(`${where}: title is ${title.length} characters (search shows about ${TITLE_MAX}): "${title}"`);
  if (!html.includes(`<link rel="canonical" href="https://approvalprep.com${where}/"`)) out.push(`${where}: canonical does not point at itself`);
  if (/<meta[^>]+name="robots"[^>]+noindex/i.test(html)) out.push(`${where}: the page is set to noindex`);

  // 2. the small line, in the first screen
  const small = html.match(/<p[^>]*data-promo-small-line[^>]*>([\s\S]*?)<\/p>/i);
  if (!small) out.push(`${where}: small line (data-promo-small-line) missing`);
  else {
    const t = textOf(small[1]);
    const needs = ["is not a credit repair company", rival ? `not affiliated with ${rival}` : "not affiliated with any of them"];
    if (page.kind !== "compared") needs.push(`We don't sell ${rival} codes.`);
    for (const need of needs) if (!t.includes(need)) out.push(`${where}: small line lacks "${need}": "${t}"`);
    const h1End = html.search(/<\/h1>/i);
    const at = html.indexOf(small[0]);
    const between = textOf(html.slice(h1End, at));
    if (at < h1End || between.length > FIRST_SCREEN_CHARS) out.push(`${where}: small line is ${between.length} characters after the H1 (limit ${FIRST_SCREEN_CHARS}): not in the first screen`);
    if (html.slice(h1End, at).search(/<section[^>]*class="[^"]*\bband\b/) !== -1) out.push(`${where}: small line sits below the hero band`);
  }
  if (!/Draft free in the Letter Studio/.test(body)) out.push(`${where}: no "Draft free in the Letter Studio" button`);
  if (!body.includes("Self-help templates. Not legal or financial advice. We do not contact bureaus or creditors for you.")) out.push(`${where}: credit boundary line missing`);

  // 3. the table, with our price in its section and our button right under it
  const table = main.indexOf("</table>");
  if (table === -1) out.push(`${where}: no comparison table`);
  else {
    const next = main.slice(table).search(/<h2[\s>]/i);
    if (!main.slice(table, next === -1 ? main.length : table + next).includes('data-app-ask="top"')) out.push(`${where}: no button right under the table`);
    const section = (main.match(/<section[^>]*id="compare"[\s\S]*?<\/table>/i) || [""])[0];
    if (!textOf(section).includes(kit)) out.push(`${where}: the comparison does not show our price ${kit}`);
  }

  // 4. every rival fact dated, linked and fresh
  const reads = [...html.matchAll(/<p[^>]*data-rival-read[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => m[0]);
  if (!reads.length) out.push(`${where}: no dated source paragraph (data-rival-read)`);
  if (!reads.map(textOf).join(" ").includes(page.readDate)) out.push(`${where}: source paragraph does not name the read date ${page.readDate}`);
  for (const source of linked) if (!reads.some((r) => r.includes(`href="${source.url.replace(/&/g, "&amp;")}"`))) out.push(`${where}: source paragraph does not link ${source.url}`);
  if (page.sourceUrl && page.plans?.length && !linked.some((s) => s.url === page.sourceUrl)) out.push(`${where}: ${page.sourceUrl} is not among the linked sources`);
  const age = (todayMs - Date.parse(page.readDateIso)) / 86400000;
  if (!(age >= 0 && age <= MAX_AGE_DAYS)) out.push(`${where}: rival facts were read ${page.readDate} (${Math.round(age)} days ago): re-read the rival's own pages (limit ${MAX_AGE_DAYS} days)`);
  if (page.factsFromPage) {
    const record = [...html.matchAll(/<p[^>]*data-cfpb-read[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => m[0]);
    if (!record.some((r) => /\b\d{1,2} [A-Z][a-z]+ 20\d\d\b/.test(textOf(r)) && /href="https:\/\/www\.consumerfinance\.gov\//.test(r))) out.push(`${where}: CFPB facts lack their date or source link`);
    if (!body.includes("30 August 2023")) out.push(`${where}: the CFPB judgment date (30 August 2023) is not on the page`);
  }
  // Lexington Law's price was never read from its own site: it may appear only on its alternative page.
  if (/139\.95/.test(body)) out.push(`${where}: quotes a Lexington Law price that was not read from its own site`);

  // 5. money: ours, a dated source's, checked arithmetic on those, the CFPB figures and $0
  const sourced = new Set((page.sources || []).flatMap((s) => s.amounts || []));
  const allowed = new Set([kit, APP_KIT_PRICE, "$0", ...sourced, ...derivedAmounts(page, sourced, out), ...(page.factsFromPage ? cfpbAmounts : [])]);
  for (const a of amounts(body)) if (!allowed.has(a)) out.push(`${where}: amount ${a} is not our kit price, a dated source's figure or $0`);

  // 6. schema: our Offer, never a Coupon
  const nodes = jsonLd(html);
  if (nodes.some((n) => types(n).includes("UNPARSEABLE"))) out.push(`${where}: JSON-LD does not parse`);
  if (nodes.some((n) => types(n).some((t) => /coupon|discount/i.test(t))) || /"@type"\s*:\s*"(Coupon|DiscountOffer)"/i.test(html)) out.push(`${where}: Coupon/discount schema present`);
  const offer = nodes.flatMap((n) => [].concat(n.offers ?? [])).find((o) => types(o).includes("Offer"));
  if (!offer || `$${Number(offer.price)}` !== kit) out.push(`${where}: no Offer for our kit at ${kit} (saw ${offer ? offer.price : "none"})`);

  // 7. codes: none, except one the rival publishes, shown with its source and read date
  let codeless = body;
  const code = page.publicCode;
  if (code) {
    const codeAge = (todayMs - Date.parse(code.readDateIso)) / 86400000;
    const sourcedCode = /^https:\/\//.test(code.sourceUrl || "") && code.readDate && codeAge >= 0 && codeAge <= MAX_AGE_DAYS && main.includes(`href="${code.sourceUrl}"`) && body.includes(code.readDate);
    if (sourcedCode) codeless = codeless.split(code.code).join("the published code");
    else out.push(`${where}: the code ${code.code} is shown without a linked source and a read date inside ${MAX_AGE_DAYS} days`);
  }
  if (/\b(?=[A-Z0-9-]*[A-Z])(?=[A-Z0-9-]*\d)[A-Z0-9-]{5,}\b/.test(codeless)) out.push(`${where}: a code-like token (uppercase and digits) is shown`);
  if (/coupon|\bcode\s*[:=]|\b(use|enter|apply|try|get)\b[^.]{0,24}\b(promo|coupon|discount)\b/i.test(codeless)) out.push(`${where}: offers or shows a code`);

  // 8. a guarantee: only the rival's own, on a page whose data names the source that states it, never ours
  if (/guarantee/i.test(body)) {
    const sources = page.guaranteeSources || [];
    if (!sources.length || sources.some((url) => !linked.some((s) => s.url === url))) out.push(`${where}: quotes a guarantee with no listed, linked source for it`);
    if (/\b(we|our|approvalprep)\b[^.?!]{0,40}\bguarantee/i.test(body)) out.push(`${where}: words a guarantee as ours`);
  }

  // 9. no scam/fraud words beside a rival name (the search-loop gate, applied here too)
  const rivals = "credit saint|the credit pros|credit pros|sky blue credit|lexington law|the credit people|creditrepair\\.com";
  const bad = "scams?|scammers?|fraud\\w*|rip-?offs?|illegal|crooks?";
  for (const sentence of body.split(/(?<=[.?!])\s+/)) if (new RegExp(`\\b(${rivals})\\b[^.?!]{0,160}\\b(${bad})\\b|\\b(${bad})\\b[^.?!]{0,160}\\b(${rivals})\\b`, "i").test(sentence)) out.push(`${where}: scam/fraud wording beside a rival name: "${sentence.slice(0, 90)}"`);

  // 10. R-ADV-13: no outcome words (a credit repair company is named only as the thing we replace)
  const stripped = body.replace(/credit repair/gi, " ").replace(/clean slate/gi, " ");
  const hit = stripped.match(/\b(fix|repair|improv|heal|boost|raise|rebuild|remov|delet|eras|clean|score)\w*/i);
  if (hit) out.push(`${where}: outcome wording "${hit[0]}" (R-ADV-13: no fix/repair/improve/heal, score or removal claim)`);
  return out;
}

// Share of one page's sentences (over six words) that are also on the other. Same count as the
// promo-code-hack skill's check.mjs --twin, so the two numbers can be compared.
const sentencesOf = (html) => new Set(textOf(((html.match(/<main\b[\s\S]*<\/main>/i) || [html])[0]).replace(/<(template|nav|footer)\b[\s\S]*?<\/\1>/gi, " ")).replace(/[\u2018\u2019]/g, "'").toLowerCase().split(/(?<=[.?!])\s+/).filter((s) => s.split(" ").length > 6));
export function twinShare(a, b) {
  const one = sentencesOf(a);
  const two = sentencesOf(b);
  return one.size ? (100 * [...one].filter((s) => two.has(s)).length) / one.size : 100;
}

export function checkTwins(built) {
  const out = [];
  let worst = { share: 0, pair: "" };
  for (const a of built) for (const b of built) {
    if (a === b) continue;
    const share = twinShare(a.html, b.html);
    if (share > worst.share) worst = { share, pair: `${a.path} on ${b.path}` };
    if (share >= TWIN_LIMIT) out.push(`${a.path}: ${Math.round(share)}% of its sentences are also on ${b.path} (limit: under a third)`);
  }
  return { out, worst };
}

// Companies quoted without a promo page of their own (the cost page). Bad data fails; a date passing
// only warns, because a build that fails on a date blocks every later change (the page hides the price).
export function checkQuoted(quoted, todayMs) {
  if (!quoted?.length) return ["rival_promo_pages.json: no quoted companies (the cost page quotes Sky Blue Credit)"];
  return quoted.flatMap((q) => (ageInDays(q, todayMs) >= 0 ? [] : [`${q.rival}: read date ${q.readDateIso} is missing or in the future`]));
}

export function quotedWarnings(quoted, todayMs) {
  return (quoted || []).flatMap((q) => {
    const age = ageInDays(q, todayMs);
    if (!(age >= MAX_AGE_DAYS - WARN_AHEAD_DAYS)) return [];
    const state = isFresh(q, todayMs) ? `its dated prices are hidden in ${MAX_AGE_DAYS - age + 1} day(s)` : "its dated prices are now hidden";
    return [`${QUOTED_PAGE}: ${q.rival} was read ${q.readDate} (${age} days ago) and ${state}. Re-read the company's own page and update data/content/rival_promo_pages.json.`];
  });
}

// The comparison on /lexington-law-alternative/: which to pick, a dated and linked row for every company
// that has compare facts, how to stop paying, and the cost page's links to both.
const COMPARE_PAGE = "lexington-law-alternative/index.html";
const COST_PAGE = "questions/how-much-does-credit-repair-cost/index.html";
export function checkCompare({ lex, cost, data, todayMs }) {
  const out = [];
  const records = [data.lexingtonReport, ...(data.pages || []), ...(data.quoted || [])].filter((r) => r?.compare);
  if (records.length < 5) out.push(`compare: only ${records.length} companies have compare facts (expected 5)`);
  if (lex == null || cost == null) return [...out, "compare: the comparison page or the cost page is not in the build"];
  for (const id of ["which-to-pick", "prices", "stop-paying"]) if (!lex.includes(`id="${id}"`)) out.push(`compare: section "${id}" is missing`);
  const rows = [...lex.matchAll(/<tr[^>]*data-option="([^"]+)"[\s\S]*?<\/tr>/g)];
  for (const r of records) {
    const row = rows.find((m) => m[1] === r.rival)?.[0];
    if (!row) { out.push(`compare: no table row for ${r.rival}`); continue; }
    if (!row.includes(`href="${r.sourceUrl}" rel="nofollow noopener"`)) out.push(`compare: ${r.rival} row has no nofollow link to ${r.sourceUrl}`);
    if (!textOf(row).includes(`read ${r.readDate}`)) out.push(`compare: ${r.rival} row has no read date`);
    if (isFresh(r, todayMs) && !textOf(row).includes(r.compare.price)) out.push(`compare: ${r.rival} row does not show its price`);
  }
  if (!cost.includes('id="yourself-or-company"')) out.push("compare: the cost page lost the do-it-yourself or company section");
  for (const href of ["/lexington-law-alternative/#prices", "/lexington-law-alternative/#stop-paying"]) if (!cost.includes(`href="${href}"`)) out.push(`compare: the cost page does not link ${href}`);
  return out;
}

export function selfTestCompare({ lex, cost, data, todayMs }) {
  const first = data.lexingtonReport;
  const cases = [
    ["which-to-pick removed", { lex: (h) => h.replace('id="which-to-pick"', 'id="gone"') }, /"which-to-pick" is missing/],
    ["price table removed", { lex: (h) => h.replace(/<tr[^>]*data-option="[\s\S]*?<\/tr>/g, "") }, /no table row/],
    ["a row loses its read date", { lex: (h) => h.split(`read ${first.readDate}`).join("read once") }, /no read date/],
    ["a row loses its nofollow link", { lex: (h) => h.split(`href="${first.sourceUrl}" rel="nofollow noopener"`).join(`href="${first.sourceUrl}"`) }, /no nofollow link/],
    ["stop-paying removed", { lex: (h) => h.replace('id="stop-paying"', 'id="gone"') }, /"stop-paying" is missing/],
    ["cost page loses its link", { cost: (h) => h.split('href="/lexington-law-alternative/#prices"').join('href="/"') }, /does not link/]
  ];
  const same = (h) => h;
  const stillGreen = [];
  for (const [name, mutate, expect] of cases) {
    const failures = checkCompare({ lex: (mutate.lex || same)(lex ?? ""), cost: (mutate.cost || same)(cost ?? ""), data, todayMs });
    if (!failures.some((f) => expect.test(f))) stillGreen.push(`${name} (expected ${expect}; saw ${failures[0] ?? "no failure"})`);
  }
  return { cases: cases.length, stillGreen };
}

export function checkAll({ pages, read, kit, todayMs, cfpbAmounts, quoted }) {
  const out = checkQuoted(quoted, todayMs);
  for (const page of pages) {
    const html = read(`${page.path.replace(/^\//, "")}/index.html`);
    if (html == null) { out.push(`${page.path}: not in the build`); continue; }
    out.push(...checkPage({ html, page, kit, todayMs, cfpbAmounts }));
  }
  return out;
}

// Every check must go red on a page broken exactly its way, and the real pages must pass.
function selfTest(pages, kit, todayMs, cfpbAmounts, built) {
  const get = (path) => ({ page: pages.find((p) => p.path === path), html: built.find((b) => b.path === path)?.html ?? "" });
  const credit = get("/credit-saint-promo-code");
  const lex = get("/lexington-law-promo-code");
  const coded = get("/the-credit-people-promo-code");
  const cost = get("/credit-saint-cost");
  const add = (text) => (h) => h.replace("</main>", `<p>${text}</p></main>`);
  const cases = [
    ["H1 changes", credit, (h) => h.replace(/<h1([^>]*)>[\s\S]*?<\/h1>/, "<h1$1>Credit Saint promo code</h1>"), /H1 is not/],
    ["title loses the rival's monthly price", credit, (h) => h.replace(/<title>[\s\S]*?<\/title>/, `<title>Credit Saint Promo Code? vs ${kit} Once</title>`), /title lacks/],
    ["title too long", credit, (h) => h.replace("</title>", " and a very long tail of extra words</title>"), /characters/],
    ["canonical points elsewhere", credit, (h) => h.replace('rel="canonical" href="https://approvalprep.com/', 'rel="canonical" href="https://example.com/'), /canonical/],
    ["small line removed", credit, (h) => h.replace(/<p[^>]*data-promo-small-line[\s\S]*?<\/p>/, ""), /small line .*missing/],
    ["small line loses not-affiliated", credit, (h) => h.replace("is not affiliated with", "is friends with"), /not affiliated with/],
    ["small line pushed below the first screen", credit, (h) => h.replace(/(<\/h1>)/, "$1<p>" + "filler words ".repeat(80) + "</p>"), /first screen/],
    ["button under the table removed", credit, (h) => h.replace('data-app-ask="top"', 'data-app-ask="later"'), /right under the table/],
    ["table removed", credit, (h) => h.replace(/<table[\s\S]*?<\/table>/g, ""), /no comparison table/],
    ["rival facts lose their date", credit, (h) => h.split(credit.page.readDate).join("sometime"), /read date/],
    ["rival source link lost", credit, (h) => h.split(`href="${credit.page.sourceUrl}"`).join('href="https://example.com/"'), /does not link/],
    ["rival read too long ago", { ...credit, page: { ...credit.page, readDateIso: "2026-01-01" } }, (h) => h, /days ago/],
    ["Lexington price quoted", lex, add("Lexington Law costs $139.95 a month."), /Lexington Law price/],
    ["CFPB source link removed", lex, (h) => h.split("https://www.consumerfinance.gov/").join("https://example.com/"), /CFPB facts lack/],
    ["an unlisted amount appears", credit, add("Join for $5 today."), /amount \$5/],
    ["a wrong six-month sum", { ...cost, page: { ...cost.page, derived: [{ amount: "$500", months: 6, monthly: "$79.99", fee: "$99" }] } }, (h) => h, /is not \$99 plus/],
    ["Coupon schema added", credit, (h) => h.replace("</head>", '<script type="application/ld+json">{"@type":"Coupon","name":"x"}</script></head>'), /Coupon/],
    ["Offer removed", credit, (h) => h.replace(/"Offer"/g, '"Thing"'), /no Offer/],
    ["a code of nobody's shown", credit, add("Code SAVE20 at checkout."), /code-like/],
    ["a second code beside the public one", coded, add("Also try SAVE20."), /code-like/],
    ["the public code with no source", { ...coded, page: { ...coded.page, publicCode: { ...coded.page.publicCode, sourceUrl: "" } } }, (h) => h, /without a linked source/],
    ["the public code with no read date", { ...coded, page: { ...coded.page, publicCode: { ...coded.page.publicCode, readDateIso: "" } } }, (h) => h, /without a linked source/],
    ["the public code on a page that does not declare it", { ...coded, page: { ...coded.page, publicCode: undefined } }, (h) => h, /code-like/],
    ["a code offered", credit, add("Use our promo code today."), /offers or shows a code/],
    ["a guarantee with no source", lex, add("A 90-day guarantee applies."), /no listed, linked source/],
    ["a guarantee worded as ours", credit, add("We give a guarantee."), /as ours/],
    ["scam word beside a rival", credit, add("Credit Saint is a scam."), /scam\/fraud/],
    ["outcome promise", credit, add("We help you improve your credit."), /outcome wording/],
    ["score claim", credit, add("See your score go up."), /outcome wording/],
    ["boundary line removed", credit, (h) => h.split("We do not contact bureaus or creditors for you.").join(""), /boundary line/]
  ];
  const stillGreen = [];
  for (const [name, base, mutate, expect] of cases) {
    const failures = checkPage({ html: mutate(base.html), page: base.page, kit, todayMs, cfpbAmounts });
    if (!failures.some((f) => expect.test(f))) stillGreen.push(`${name} (expected ${expect}; saw ${failures.length ? failures[0] : "no failure"})`);
  }
  if (!checkTwins([{ path: "/a", html: credit.html }, { path: "/b", html: credit.html }]).out.length) stillGreen.push("two copies of one page passed the shared-sentence check");
  return { cases: cases.length + 1, stillGreen };
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop());
if (isMain) {
  const dist = requireBuildOutput("rival-promo-pages");
  const raw = fs.readFileSync("data/content/rival_promo_pages.json", "utf8");
  const parsed = JSON.parse(raw);
  const records = [...parsed.pages, ...(parsed.sitePages || [])];
  if (parsed.pages.length < 3 || records.length < 6) fail(`[rival-promo-pages] FAIL: only ${parsed.pages.length} promo pages of ${records.length} in the data (expected 3 of the 6 the panels settled)`);
  const read = (rel) => { const f = `${dist}/${rel}`; return fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null; };
  // Our kit price: the seed registry's priceCents, the one place a price is typed.
  const seed = JSON.parse(fs.readFileSync("data/products/seed_product_registry.json", "utf8"));
  const cents = (seed.products || seed).find((p) => p.slug === "credit-letter-kit")?.priceCents;
  const kit = cents ? priceLabelFromCents(cents) : null;
  if (!kit) fail("[rival-promo-pages] FAIL: no credit-letter-kit price in data/products/seed_product_registry.json");
  const demand = JSON.parse(fs.readFileSync("data/content/demand_coverage_pages.json", "utf8")).pages.find((p) => p.path === "/lexington-law-alternative");
  const cfpbAmounts = amounts(`${demand.definition} ${demand.definitionDetail}`);
  const todayMs = Date.now();
  const products = JSON.parse(fs.readFileSync("data/products/products.json", "utf8"));
  const pages = fill(records, { kit, appKit: APP_KIT_PRICE, kitContents: kitContents(products.products || products) });
  const failures = checkAll({ pages, read, kit, todayMs, cfpbAmounts, quoted: parsed.quoted });
  const built = pages.map((page) => ({ path: page.path, html: read(`${page.path.slice(1)}/index.html`) || "" }));
  const twins = checkTwins(built);
  failures.push(...twins.out);
  for (const warning of quotedWarnings(JSON.parse(raw).quoted, todayMs)) console.log(`::warning::[rival-promo-pages] ${warning}`);

  // the data never types our own price
  if (new RegExp(kit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?!\\d)").test(raw)) failures.push(`data/content/rival_promo_pages.json types our kit price ${kit}: it must come from kitPriceOf`);

  // sitemap and llms-full.txt carry every page
  const sitemap = read("sitemap.xml") || "";
  const llms = read("llms-full.txt") || "";
  for (const page of pages) {
    const url = `https://approvalprep.com${page.path}/`;
    if (!sitemap.includes(`<loc>${url}</loc>`)) failures.push(`${page.path}: not in sitemap.xml`);
    if (!llms.includes(url)) failures.push(`${page.path}: not in llms-full.txt`);
  }

  // the cost page carries the generic "credit repair promo code" section, linking the three pages
  const cost = read("questions/how-much-does-credit-repair-cost/index.html") || "";
  if (!/<section id="credit-repair-promo-code"><h2>Is there a credit repair promo code\?<\/h2>/.test(cost)) failures.push("cost page: 'Is there a credit repair promo code?' section missing");
  for (const page of pages) if (["promo", "compared"].includes(page.kind) && !cost.includes(`href="${page.path}/"`)) failures.push(`cost page: no link to ${page.path}/`);

  // the home page's Credit Saint rows: one read date, the packages page, the middle plan
  const homeRaw = read("index.html") || "";
  const home = textOf(homeRaw);
  if (!home.includes("$109.99")) failures.push("home page: Credit Saint rows omit the $109.99 plan");
  if (!homeRaw.includes('href="https://www.creditsaint.com/packages/"')) failures.push("home page: Credit Saint rows do not link its packages page");
  const dates = new Set([...home.matchAll(/Credit Saint[^]{0,260}?read (?:it on )?(\d{1,2} \w+ 20\d\d)/g)].map((m) => m[1]));
  if (dates.size !== 1 || ![...dates][0].endsWith("December 2026")) failures.push(`home page: Credit Saint read dates are ${[...dates].join(", ") || "none"} (want one December 2026 date)`);

  const rank = { read, kit, quoted: JSON.parse(raw).quoted, todayMs };
  failures.push(...checkRankPages(rank));
  const rankTest = selfTestRank(rank);
  if (rankTest.stillGreen.length) failures.push(...rankTest.stillGreen.map((s) => `self-test: check stayed green: ${s}`));

  // the checks themselves go red on the exact failure they claim to catch
  const t = selfTest(pages, kit, todayMs, cfpbAmounts, built);
  if (t.stillGreen.length) failures.push(...t.stillGreen.map((s) => `self-test: check stayed green: ${s}`));

  const compare = { lex: read(COMPARE_PAGE), cost: read(COST_PAGE), data: JSON.parse(raw), todayMs };
  failures.push(...checkCompare(compare));
  const compareTest = selfTestCompare(compare);
  if (compareTest.stillGreen.length) failures.push(...compareTest.stillGreen.map((s) => `self-test: check stayed green: ${s}`));

  if (failures.length) fail(`[rival-promo-pages] FAIL (${failures.length}):\n- ${failures.slice(0, 12).join("\n- ")}`);
  console.log(`[rival-promo-pages] OK pages=${pages.length} most-shared=${Math.round(twins.worst.share)}% (${twins.worst.pair}) self-test-cases=${t.cases + rankTest.cases + compareTest.cases}`);
}
