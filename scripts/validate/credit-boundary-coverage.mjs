#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { requireBuildOutput } from "./_common.mjs";
import { removeElements, stripTags } from '../lib/html_text.mjs';

// --- Existing assertion, unchanged: the self-service credit boundary phrases -----
// must survive in the boundary data, the footer, and the catch-all page template.
const boundary = JSON.parse(fs.readFileSync("data/legal/self_service_boundary.json", "utf8"));
const footer = fs.readFileSync("src/components/SiteFooter.astro", "utf8");
const pages = fs.readFileSync("src/pages/[...slug].astro", "utf8");
for (const phrase of ["self-service tool", "do not repair credit", "do not contact", "promise any result"]) {
  const haystack = (boundary.footerBoundary + " " + boundary.creditBoundary + " " + footer + " " + pages).toLowerCase();
  if (!haystack.includes(phrase)) throw new Error(`Missing credit boundary phrase: ${phrase}`);
}

// --- Added assertion: the professional boundary block, per page ------------------
// The check above only proves some strings exist somewhere in the source. It
// passed while ~113 of 123 built pages carried no on-page statement that
// ApprovalPrep is not a lawyer or a licensed financial professional. What
// follows asserts that block route by route, so a new page cannot ship without
// it and the wording cannot quietly drop the parts that matter.

const data = JSON.parse(fs.readFileSync("data/legal/professional_boundary.json", "utf8"));

// Only genuinely authoritative, non-commercial sources may be cited here. A
// boundary block that sends people to a lead-generation site is worse than none.
const ALLOWED_HOSTS = new Set([
  "www.consumerfinance.gov",
  "consumer.ftc.gov",
  "www.ftc.gov",
  "www.sba.gov",
  "www.annualcreditreport.com",
  "www.hud.gov",
  "www.irs.gov",
]);

const familyNames = Object.keys(data.families || {});
if (!familyNames.includes("general")) throw new Error("[credit-boundary] professional_boundary.json needs a 'general' family as the fallback");

for (const [name, copy] of Object.entries(data.families)) {
  const where = `family '${name}'`;
  if (!copy.heading || copy.heading.trim().length < 8) throw new Error(`[credit-boundary] ${where} has no usable heading`);
  const body = String(copy.body || "");
  if (body.length < 120) throw new Error(`[credit-boundary] ${where} body is too thin to be a real boundary statement`);
  const lower = body.toLowerCase();
  if (!lower.includes("not a substitute")) throw new Error(`[credit-boundary] ${where} body must say it is not a substitute for a professional`);
  if (!/not a law firm|not a lawyer/.test(lower)) throw new Error(`[credit-boundary] ${where} body must say ApprovalPrep is not a law firm`);
  if (!/legal advice|legal or financial advice|legal, tax, or financial advice/.test(lower)) throw new Error(`[credit-boundary] ${where} body must disclaim legal/financial advice`);
  if (!Array.isArray(copy.resources) || copy.resources.length < 1) throw new Error(`[credit-boundary] ${where} must cite at least one authoritative resource`);
  for (const resource of copy.resources) {
    if (!resource.label || resource.label.trim().length < 8) throw new Error(`[credit-boundary] ${where} has a resource with no usable label`);
    let url;
    try { url = new URL(resource.url); } catch { throw new Error(`[credit-boundary] ${where} has an unparseable resource url: ${resource.url}`); }
    if (url.protocol !== "https:") throw new Error(`[credit-boundary] ${where} resource must be https: ${resource.url}`);
    if (!ALLOWED_HOSTS.has(url.hostname)) throw new Error(`[credit-boundary] ${where} cites a non-authoritative host: ${url.hostname}`);
  }
}

// The block has to hang off the shared layout, inside <main>. If it were left to
// each page to opt in, coverage would rot back to where it started.
const component = fs.readFileSync("src/components/ProfessionalBoundaryBlock.astro", "utf8");
const layout = fs.readFileSync("src/layouts/BaseLayout.astro", "utf8");
if (!layout.includes("ProfessionalBoundaryBlock")) throw new Error("[credit-boundary] BaseLayout must render ProfessionalBoundaryBlock");
const mainBlock = layout.slice(layout.indexOf("<main>"), layout.indexOf("</main>"));
if (!mainBlock.includes("<ProfessionalBoundaryBlock")) throw new Error("[credit-boundary] ProfessionalBoundaryBlock must render inside <main>, not in the footer chrome");
if (!component.includes('data-boundary-block')) throw new Error("[credit-boundary] boundary block must carry the data-boundary-block marker");
if (!component.includes('rel="noopener"')) throw new Error("[credit-boundary] boundary resource links must use rel=\"noopener\"");
if (/nofollow|sponsored/.test(component)) throw new Error("[credit-boundary] editorial boundary citations must not be nofollow/sponsored");

// Resolve the family for every route the site actually publishes, the same way
// the component does, and prove each one lands on real copy.
const familyForPath = (pathname) => {
  const clean = String(pathname || "/").replace(/\/+$/, "") || "/";
  for (const rule of data.rules || []) if (new RegExp(rule.pattern).test(clean)) return rule.family;
  return "general";
};

const routes = JSON.parse(fs.readFileSync("data/routes/route_manifest.json", "utf8")).routes.map((r) => r.path);
const slugify = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 100);
const answers = JSON.parse(fs.readFileSync("data/content/generated_answers.json", "utf8")).answers
  .filter((a) => a.status === "published_by_contract")
  .map((a) => `/blog/${slugify(a.title)}`);

// Search loop pages (seq23/search-loop): served inside the site shell, which carries
// the boundary block (scripts/search-loop/fold-pages.mjs); the built-page check below
// confirms it reached each one.
const searchLoopRoutes = fs.existsSync("data/search-loop/pages.json")
  ? (JSON.parse(fs.readFileSync("data/search-loop/pages.json", "utf8")).pages || []).filter((p) => p.status === "live").map((p) => p.route)
  : [];
if (searchLoopRoutes.length) searchLoopRoutes.push("/questions/");
const excluded = new Set(data.excludedPaths || []);
const covered = [];
for (const route of [...routes, ...answers, ...searchLoopRoutes]) {
  if (excluded.has(route.replace(/\/+$/, "") || "/")) continue;
  const family = familyForPath(route);
  if (!data.families[family]) throw new Error(`[credit-boundary] route ${route} resolves to unknown boundary family '${family}'`);
  covered.push(route);
}
// The floor used to be a fixed 100. Consolidation brief 3 (26 Oct 2026) folded
// 20 thin /blog/ answers into their hubs, so the published surface honestly
// shrank below it. A fixed number is the wrong pin either way: it passes when a
// published page silently loses coverage as long as enough others remain. The
// pins now are the surface itself: every URL in public/sitemap.xml must be a
// resolved route here AND a built page carrying the block (checked below), and
// the resolved set can never be smaller than the sitemap.
const sitemapPaths = [...fs.readFileSync("public/sitemap.xml", "utf8").matchAll(/<loc>https:\/\/approvalprep\.com([^<]*)<\/loc>/g)]
  .map((m) => m[1].replace(/\/+$/, "") || "/")
  .filter((route) => !excluded.has(route));
if (!sitemapPaths.length) throw new Error("[credit-boundary] public/sitemap.xml lists 0 URLs; nothing defines the published surface");
const coveredSet = new Set(covered.map((route) => route.replace(/\/+$/, "") || "/"));
const unresolved = sitemapPaths.filter((route) => !coveredSet.has(route));
if (unresolved.length) throw new Error(`[credit-boundary] ${unresolved.length} sitemap URL(s) resolved no boundary family: ${unresolved.slice(0, 10).join(", ")}`);
if (covered.length < sitemapPaths.length) throw new Error(`[credit-boundary] only ${covered.length} routes resolved a boundary family; the sitemap publishes ${sitemapPaths.length}`);

// Confirm the block really reached the HTML rather than trusting that the layout
// wiring did its job.
//
// This sweep used to be wrapped in `if (fs.existsSync("dist"))`. On a bare
// checkout it therefore did nothing and the validator still exited 0, printing
// `builtPagesChecked=0` - the number that says it verified no page at all, in a
// line whose first word is OK. With the build present the same sweep checks 118.
// The build is validator 1 of the registry, so the tree is there in every lane
// that runs it; requiring it turns a silent skip into a named failure.
const DIST = requireBuildOutput("credit-boundary-coverage");
// Risk rule R-ADV-13 (risk brain, 3 Nov 2026): every credit page carries this exact
// line (Credit Repair Organizations Act / FTC TSR self-help boundary). It ships from
// the shared footer, so every built page must carry it verbatim. Found missing on the
// live homepage and /credit-letter-kit/ on 6 Nov 2026.
const R_ADV_13_LINE = "Self-help templates. Not legal or financial advice. We do not contact bureaus or creditors for you.";
const missingRAdv13 = [];
let distChecked = 0;
const builtWithBlock = new Set();
{
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const next = path.join(dir, e.name);
    return e.isDirectory() ? walk(next) : next.endsWith(".html") ? [next] : [];
  });
  const missing = [];
  for (const file of walk(DIST)) {
    const route = "/" + path.relative(DIST, file).replace(/index\.html$/, "").replace(/\/$/, "");
    const clean = route.replace(/\/+$/, "") || "/";
    // 404.html is assembled from the index shell by scripts/build_404.mjs and is
    // not a content page; /admin is an internal tool, excluded by the data file.
    if (excluded.has(clean) || clean === "/404.html") continue;
    const html = fs.readFileSync(file, "utf8");
    if (!html.includes(R_ADV_13_LINE)) missingRAdv13.push(clean);
    if (!html.includes("data-boundary-block")) missing.push(clean);
    else { distChecked += 1; builtWithBlock.add(clean); }
  }
  for (const named of ["/", "/credit-letter-kit", "/letter-writing-studio", "/609-dispute-letter", "/goodwill-letter-to-remove-late-payment", "/the-bureau-answered"]) {
    if (!builtWithBlock.has(named)) throw new Error(`[credit-boundary] R-ADV-13 sweep did not reach ${named}; the credit pages it must cover were not built or were excluded`);
  }
  if (missingRAdv13.length) throw new Error(`[credit-boundary] ${missingRAdv13.length} built page(s) missing the R-ADV-13 line "${R_ADV_13_LINE}": ${missingRAdv13.slice(0, 10).join(", ")}`);
  if (missing.length) throw new Error(`[credit-boundary] ${missing.length} built page(s) missing the professional boundary block: ${missing.slice(0, 10).join(", ")}`);
  const sitemapUnbuilt = sitemapPaths.filter((route) => !builtWithBlock.has(route));
  if (sitemapUnbuilt.length) throw new Error(`[credit-boundary] ${sitemapUnbuilt.length} sitemap URL(s) have no built page carrying the boundary block: ${sitemapUnbuilt.slice(0, 10).join(", ")}`);
  if (distChecked === 0) throw new Error(`[credit-boundary] zero built pages carried the boundary block check in ${DIST}/ - the published tree is empty or entirely excluded, so this validator verified nothing`);
}

// The credit-generation guardrail prompt keeps the self-service boundary (moved here from
// plain-language on 1 Nov 2026: a safety guardrail for model output, not a copy rule).
// The day-30 path (the Studio's dispute letter, its PDF page 2, and "The bureau answered") must
// read as her own free step, never as a paid round: no repeat-dispute or act-for-you wording, no
// recurring price, and exactly one paid product, the one-time credit kit.
{
  const core = await import("../../src/lib/letterStudioCore.mjs");
  const text = (html) => stripTags(removeElements(html, ["script", "style"]));
  const main = (file) => { const html = fs.readFileSync(path.join(DIST, file), "utf8"); return html.slice(html.indexOf("<main"), html.indexOf("</main>")); };
  const answered = main("the-bureau-answered/index.html");
  const studio = main("letter-writing-studio/index.html");
  const pdfPage2 = [...core.BEFORE_YOU_MAIL, core.ANSWER_WINDOW.text].join(" ");
  const banned = /round\s*(2|two)|next round|another round|keep disputing|until it is removed|until it(?:'|’)s removed|we follow up|we(?:'|’)ll follow up|on your behalf|subscription|per month|\/month|monthly plan|\\bper letter|\\bper round|guarantee/i;
  for (const [name, body] of [["/the-bureau-answered", text(answered)], ["the Studio dispute path", text(studio.slice(studio.indexOf("data-letter-studio")))], ["the dispute PDF page 2", pdfPage2]]) {
    const hit = body.match(banned);
    if (hit) throw new Error(`[credit-boundary] ${name} reads as a paid round or a service: "${hit[0]}" (R-ADV-13)`);
  }
  if (!/accurate information can lawfully stay/i.test(text(answered))) throw new Error("[credit-boundary] /the-bureau-answered lost the honest off-ramp: accurate information stays on a report");
  const skus = new Set([...answered.matchAll(/data-sku="([^"]+)"/g)].map((m) => m[1]));
  const priced = new Set([...answered.matchAll(/href="\/pricing\/?#([^"]+)"/g)].map((m) => m[1]));
  if (skus.size !== 1 || !skus.has("credit-letter-kit") || [...priced].some((s) => s !== "credit-letter-kit")) throw new Error(`[credit-boundary] the day-30 page must offer exactly one paid product, the credit kit; found ${[...skus, ...priced].join(", ") || "none"}`);
  if ((answered.match(/data-sku=/g) || []).length !== 1) throw new Error("[credit-boundary] the day-30 page must offer the kit once");
  const studioPriced = new Set([...studio.slice(studio.indexOf("data-timeline"), studio.indexOf("data-recommendation")).matchAll(/href="\/pricing\/?#([^"]+)"/g)].map((m) => m[1]));
  if (studioPriced.size !== 1 || !studioPriced.has("credit-letter-kit")) throw new Error("[credit-boundary] the dispute letter's timeline must hand off to the one credit kit only");
  const checkout = fs.readFileSync("functions/api/create-checkout-session.js", "utf8") + fs.readFileSync("functions/_runtime/stripe.js", "utf8");
  if (!checkout.includes("params.set('mode','payment')") || /subscription|recurring/i.test(checkout)) throw new Error("[credit-boundary] checkout must be a one-time payment: no subscription or recurring mode");
}

{
  const prompt = fs.readFileSync("prompts/system/credit_self_service_guardrails.md", "utf8");
  for (const phrase of ["We do not fix your credit for you", "We do not contact credit bureaus"]) {
    if (!prompt.includes(phrase)) throw new Error(`[credit-boundary] prompts/system/credit_self_service_guardrails.md lost its boundary: "${phrase}"`);
  }
}

console.log(`[validate:credit-boundary] OK routes=${covered.length} builtPagesChecked=${distChecked} rAdv13Pages=${distChecked} families=${familyNames.length}`);
