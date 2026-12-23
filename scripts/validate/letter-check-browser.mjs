#!/usr/bin/env node
// The dispute-letter checker in a real browser, on the built page (dist/): the path a person uses.
// scripts/validate/letter-check.mjs proves the grader; this proves the page shows what it graded,
// fits a 320px phone, and that nothing the person pasted leaves the page.
//  - a bad letter shows "Needs work", every part line, its red flags and the kit link;
//  - a complete letter shows "Ready to mail" with all parts ticked;
//  - goodwill and letter-of-explanation samples (docs/samples) show their own parts, the flagged line
//    quoted with its fix, and the right kit; switching the type re-grades; ?type= preselects it;
//  - no request carries any of the letter's text, and nothing but the site's fonts loads from another site;
//  - no sideways scroll at 320px or 390px;
//  - a letter page's question cards clear both screen edges.
// Run after the build: `npm run build && npm run validate:letter-check-browser`.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { fail, requireBuildOutput } from "./_common.mjs";

const root = requireBuildOutput("letter-check-browser");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json" };
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  let f = path.join(root, p);
  if (!f.startsWith(root)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html");
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

const BAD = "To whom it may concern!!! Under Section 609 of the FCRA you must delete all negative items that are unverified. I demand the original signed contract with my wet ink signature for every account on my Equifax report or I will sue. You are crooks. All of the accounts listed are inaccurate and must be removed.";
const GOOD = `Jordan Lee
12 Oak St
Memphis, TN 38104
Date of birth: April 2, 1990. Social Security number: 123-45-6789.

November 10, 2026

Experian
P.O. Box 4500
Allen, TX 75013

I am writing to dispute an item on my credit report. The Capital One account ending in 4471 is reported as 60 days late in March 2026. That is incorrect: I paid on March 3, 2026, as my bank statement shows. It should show the account as paid on time.

Please investigate this item and correct it or remove the late payment.

Enclosures: a copy of my bank statement for March 2026, a copy of my driver's license.

Sincerely,
Jordan Lee`;
const sample = (name) => fs.readFileSync(`docs/samples/letter-check-${name}.md`, "utf8").match(/```text\n([\s\S]*?)```/)[1];
const GOODWILL = sample("goodwill");
const LOE = sample("loe");
const SECRETS = /Capital One|4471|123-45-6789|Jordan|wet ink|crooks|Dana Brooks|Cedar Lane|Marcus Hill|Birch Street/i;

const browser = await chromium.launch();
const problems = [];
try {
  for (const width of [320, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    const seen = [];
    await page.route("**/*", async (route) => {
      const r = route.request();
      const body = (r.postDataBuffer() || Buffer.alloc(0)).toString();
      seen.push({ url: r.url(), body });
      if (!r.url().startsWith(origin)) return route.abort();
      if (new URL(r.url()).pathname.startsWith("/api/")) return route.fulfill({ status: 204 });
      return route.continue();
    });
    await page.goto(`${origin}/dispute-letter-checker/`);
    const result = page.locator("#your-result");

    await page.fill("[data-letter-text]", BAD);
    await page.click("[data-check-letter]");
    const bad = await result.innerText();
    if (!/Needs work before you mail it/.test(bad)) problems.push(`${width}px bad letter: no "Needs work" grade`);
    const badParts = await page.locator("[data-parts] li").count();
    const badFixes = await page.locator("[data-parts] li.fix").count();
    if (badParts !== 8 || badFixes !== 8) problems.push(`${width}px bad letter: expected 8 part lines all to fix, got ${badParts} lines, ${badFixes} to fix`);
    const toFix = await page.locator("[data-parts] li.fix, [data-flags] li").count();
    if (!new RegExp(`^${toFix} things to fix`, "m").test(bad)) problems.push(`${width}px bad letter: the count of things to fix does not match the ${toFix} lines shown`);
    if (!(await page.locator("[data-flags-wrap]").isVisible()) || (await page.locator("[data-flags] li").count()) < 3) problems.push(`${width}px bad letter: red flags not shown`);
    if (!/Section 609/.test(bad) || !/not a right to have items deleted/.test(bad)) problems.push(`${width}px bad letter: the 609 fix is not shown`);
    const kit = page.locator('a[href="/pricing/#credit-letter-kit"]');
    if (!(await kit.isVisible()) || !/Get DIY credit letters — \$\d/.test(await kit.innerText())) problems.push(`${width}px: the kit link is not shown with its price`);
    if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) problems.push(`${width}px: the page scrolls sideways`);

    await page.fill("[data-letter-text]", GOOD);
    await page.click("[data-check-letter]");
    const good = await result.innerText();
    if (!/Ready to mail/.test(good) || !/not a promise of any result/.test(good)) problems.push(`${width}px good letter: no "Ready to mail" grade with its no-promise line`);
    if ((await page.locator("[data-parts] li.ok").count()) !== 8) problems.push(`${width}px good letter: not every part ticked`);
    if (await page.locator("[data-flags-wrap]").isVisible()) problems.push(`${width}px good letter: an empty red-flag list is shown`);

    // The self-help line sits inside the result card, beside the grade (R-ADV-13).
    if (!/Self-help templates\. Not legal or financial advice\. We do not contact bureaus or creditors for you\./.test(good)) problems.push(`${width}px: the self-help line is not beside the result`);
    // Nothing kept on the device either: no storage or cookie holds any of the letter.
    const kept = await page.evaluate(() => JSON.stringify({ l: { ...localStorage }, s: { ...sessionStorage }, c: document.cookie }));
    if (SECRETS.test(kept)) problems.push(`${width}px: the letter was stored on the device`);

    // Goodwill: its own parts, the debt line quoted with its fix, the credit kit (it holds the goodwill letter).
    await page.check('[data-letter-type][value="goodwill"]');
    await page.fill("[data-letter-text]", GOODWILL);
    await page.click("[data-check-letter]");
    const gw = await result.innerText();
    if (!/The parts a goodwill letter needs/.test(gw)) problems.push(`${width}px goodwill: parts heading is not the goodwill one`);
    if ((await page.locator("[data-parts] li").count()) !== 6 || (await page.locator("[data-parts] li.fix").count()) !== 1) problems.push(`${width}px goodwill: expected 6 parts with 1 to fix (the account)`);
    const quote = page.locator("[data-flags] li q.checker-quote");
    if ((await quote.count()) !== 1 || !/I know I owe this/.test(await quote.innerText()) || !/Fix:/.test(await page.locator("[data-flags] li").innerText())) problems.push(`${width}px goodwill: the debt line is not quoted with its fix`);
    if (!(await kit.isVisible()) || await page.locator('a[href="/pricing/#letter-of-explanation"]').isVisible()) problems.push(`${width}px goodwill: the wrong kit is shown`);
    if (await page.locator(".checker-timing").isVisible()) problems.push(`${width}px goodwill: the bureau 30-day note is shown on a goodwill letter`);
    if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) problems.push(`${width}px goodwill: the page scrolls sideways`);

    // Letter of explanation: switching the type re-grades the same box at once.
    await page.fill("[data-letter-text]", LOE);
    await page.click("[data-check-letter]");
    await page.check('[data-letter-type][value="loe"]');
    const loe = await result.innerText();
    if (!/The parts a letter of explanation needs/.test(loe) || !/When it happened: not found/.test(loe) || !/What happened, and why: not found/.test(loe)) problems.push(`${width}px loe: switching the type did not re-grade, or the missing dates and explanation are not named`);
    if (!/Landlords look for proof/.test(loe)) problems.push(`${width}px loe: the renter proof tip is not shown`);
    const loeKit = page.locator('a[href="/pricing/#letter-of-explanation"]');
    if (!(await loeKit.isVisible()) || (await kit.isVisible())) problems.push(`${width}px loe: the Letter of Explanation Kit is not the kit shown`);
    if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) problems.push(`${width}px loe: the page scrolls sideways`);

    await page.click("[data-clear-letter]");
    if (await page.locator("[data-check-output]").isVisible()) problems.push(`${width}px: Clear leaves the result on screen`);

    // The leak check is not empty: the page's own analytics beacon was seen, and it is checked too.
    if (!seen.some((s) => s.url.includes("/api/track-event"))) problems.push(`${width}px: no analytics beacon seen, so the leak check proved nothing`);
    const leaks = seen.filter((s) => SECRETS.test(s.body) || SECRETS.test(decodeURIComponent(s.url)));
    if (leaks.length) problems.push(`${width}px: letter text left the page: ${leaks.map((s) => s.url).join(", ")}`);
    // The site's fonts load from Google Fonts on every page (a GET for a stylesheet, before anything
    // is pasted); any other host is a fail.
    const offsite = seen.filter((s) => !s.url.startsWith(origin)).map((s) => new URL(s.url).host).filter((h) => !/^fonts\.(googleapis|gstatic)\.com$/.test(h));
    if (offsite.length) problems.push(`${width}px: requests to other sites: ${[...new Set(offsite)].join(", ")}`);
    if (!seen.some((s) => s.url.includes("/_astro/"))) problems.push(`${width}px: the checker script never loaded`);
    // ?type=goodwill picks the goodwill letter on arrival.
    await page.goto(`${origin}/dispute-letter-checker/?type=goodwill`);
    if (!(await page.isChecked('[data-letter-type][value="goodwill"]'))) problems.push(`${width}px: ?type=goodwill does not preselect the goodwill letter`);
    // The question cards on a letter page keep a side margin, like the rest of the page.
    await page.goto(`${origin}/debt-validation-letter/`);
    const cards = await page.locator('[data-content-block="faq"] .card').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return Math.min(r.left, window.innerWidth - r.right); }));
    if (!cards.length || Math.min(...cards) < 12) problems.push(`${width}px letter page: question cards touch the screen edge (${cards.length} cards, closest ${cards.length ? Math.min(...cards) : "none"}px)`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (problems.length) fail(`[letter-check-browser] ${problems.join(" | ")}`);
console.log("[letter-check-browser] OK 320px and 390px: dispute, goodwill and explanation letters graded on screen, quoted fixes, right kit, no text leaves the page, letter-page question cards clear the edges");
