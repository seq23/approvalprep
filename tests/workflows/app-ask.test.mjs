// The ask after the answer and at the end (scripts/build/add_app_ask.mjs) and its gate
// (scripts/validate/app-ask.mjs). Runs before the build, so every page here is written here.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { addAsk, askData, playHref, run } from "../../scripts/build/add_app_ask.mjs";
import { checkPage, checkSite } from "../../scripts/validate/app-ask.mjs";

const data = askData(process.cwd());
const words = (n) => Array.from({ length: n }, () => "word").join(" ");
const page = (inner) => `<html><body><header><a href="/">Home</a></header><main id="main-content">${inner}</main><footer></footer></body></html>`;
const hero = `<section class="hero"><h1>H</h1><p class="lead">Answer.</p><div class="hero-actions"><a class="button primary-button" href="/x/">Existing</a></div></section>`;
const boundary = `<section class="band boundary-block" data-boundary-block><p>Boundary.</p></section>`;
const plain = page(`<h1>H</h1><p class="direct-answer">Answer.</p><p>${words(300)}</p>${boundary}`);
const count = (html, needle) => html.split(needle).length - 1;
const fails = (html, route = "/pricing", excluded = {}) => checkPage(html, route, excluded).failures;

test("a page with a button row gets the line above it and the app inside it, not a second row", () => {
  const out = addAsk(page(`${hero}<p>${words(300)}</p>${boundary}`), "/pricing", data);
  const top = out.slice(out.indexOf("<h1>"), out.indexOf("</section>"));
  assert.equal(count(top, 'class="hero-actions"'), 1);
  assert.ok(top.indexOf('data-app-ask="top"') < top.indexOf('class="hero-actions"'));
  assert.match(top, /Existing<\/a><a [^>]*data-app-ask-store="top"/);
  assert.ok(out.indexOf('data-app-ask="end"') < out.indexOf("data-boundary-block"), "the end ask stays above the boundary block");
  assert.deepEqual(fails(out), []);
});

test("a button row under the heading takes the ask when the first answer paragraph is in a later section", () => {
  const home = page(`<section><h1>Home</h1><p>Short.</p><div class="hero-actions"><a class="button primary" href="/letter-writing-studio/">Draft</a><p class="ap-free-note">No account.</p></div></section><section><p class="lead">${words(20)}</p></section>${boundary}`);
  const out = addAsk(home, "/pricing", data);
  assert.ok(out.indexOf('data-app-ask="top"') < out.indexOf('class="hero-actions"'));
  assert.match(out, /Draft<\/a><a [^>]*data-app-ask-store="top"[^>]*>[^<]*<\/a><p class="ap-free-note">/);
});

test("the home shape: the row under the heading takes the ask, above the answer paragraph in the same section", () => {
  const thanks = `<div data-starter-done hidden><div class="hero-actions"><a href="/h/">Thanks</a></div></div>`;
  const home = page(`<section><h1>Home</h1><p class="supporting-copy"><strong>Short.</strong></p><p>Price.</p><div class="hero-actions ap-hero-actions"><a class="button primary-button" href="/letter-writing-studio/">Draft</a><p class="ap-free-note">No account.</p></div><p class="lead">${words(20)}</p><p>${words(300)}</p>${thanks}</section>${boundary}`);
  const out = addAsk(home, "/pricing", data);
  assert.ok(out.indexOf('data-app-ask="top"') < out.indexOf('class="hero-actions ap-hero-actions"'));
  assert.match(out, /Draft<\/a><a [^>]*data-app-ask-store="top"[^>]*>[^<]*<\/a><p class="ap-free-note">/);
  assert.ok(out.includes(thanks), "the hidden thank-you row is left as it was");
  assert.deepEqual(fails(out), []);
});

test("a row the visitor cannot see, or one past another box, never takes an ask", () => {
  for (const [openTag, closeTag] of [["<div data-starter-done hidden>", "</div>"], ["<details><summary>More</summary>", "</details>"], ['<div class="cards">', "</div>"]]) {
    const box = `<section>${openTag}<div class="hero-actions"><a href="/h/">Later</a></div>${closeTag}</section>`;
    const out = addAsk(page(`<h1>H</h1><p class="direct-answer">A.</p>${box}<p>${words(300)}</p>${boundary}`), "/pricing", data);
    assert.match(out, /<p class="direct-answer">A\.<\/p><div class="app-ask">/, `${openTag}: the first ask follows the answer`);
    if (!openTag.includes("cards")) {
      assert.ok(out.includes(box), `${openTag}: the unseen row is left as it was`);
      assert.equal(count(out, "app-ask-end shell"), 1);
    }
    assert.deepEqual(fails(out), []);
  }
});

test("a page with no button row gets the whole ask, with the free draft before the app", () => {
  const out = addAsk(plain, "/pricing", data);
  assert.ok(out.indexOf("Draft free in the Letter Studio") < out.indexOf('data-app-ask-store="top"'));
  assert.equal(count(out, "app-ask-terms"), 2);
  assert.deepEqual(fails(out), []);
});

test("a button row at the end of the page takes the end ask", () => {
  const last = `<section class="final-cta"><h2>Next</h2><div class="hero-actions"><a href="/y/">Go</a></div></section>`;
  const out = addAsk(page(`${hero}<p>${words(300)}</p>${last}${boundary}`), "/pricing", data);
  assert.equal(count(out, "app-ask-end shell"), 0);
  assert.match(out, /Go<\/a><a [^>]*data-app-ask-store="end"/);
  assert.deepEqual(fails(out), []);
});

test("an engine page's own link stays, in the row with the app", () => {
  const out = addAsk(page(`<h1>H</h1><p class="direct-answer">A.</p><p>${words(300)}</p><p class="site-action"><a href="/z/">Step</a></p>${boundary}`), "/questions/q", data);
  assert.equal(count(out, '<p class="site-action">'), 0);
  assert.match(out, /class="hero-actions site-action"><a href="\/z\/">Step<\/a><a [^>]*data-app-ask-store="end"/);
});

test("the line is the page's own, prices filled, and the two Play links carry different tags", () => {
  const out = addAsk(plain, "/rental-application-kit", data);
  assert.match(out, /Found the place\? Send a complete packet: this kit is \$29 once/);
  assert.doesNotMatch(out, /\{price:/);
  assert.notEqual(playHref("top"), playHref("end"));
  assert.match(playHref("top"), /referrer=utm_source%3Dapprovalprep\.com%26utm_medium%3Dpage%26utm_campaign%3Dask-top$/);
});

test("an excluded page is left alone and a second run adds nothing", () => {
  assert.equal(addAsk(plain, "/contact", data), plain);
  const once = addAsk(plain, "/pricing", data);
  assert.equal(addAsk(once, "/pricing", data), once);
});

test("the gate fails a missing, late, lone, untagged or misplaced ask", () => {
  const out = addAsk(plain, "/pricing", data);
  assert.ok(fails(plain).some((f) => f.includes("0 top asks")));
  assert.ok(fails(out.replace('data-app-ask="end"', "")).some((f) => f.includes("0 end asks")));
  assert.ok(fails(out.replaceAll("utm_campaign%3Dask-end", "utm_campaign%3Dask-top")).some((f) => f.includes("no tagged Google Play link")));
  assert.ok(fails(out.replace("<h1>H</h1>", `<h1>H</h1><p>${words(400)}</p>`)).some((f) => f.includes("% down the page")));
  assert.ok(fails(out.replace("<h1>H</h1>", '<h1>H</h1><a href="https://rival.example/buy">Rival</a>')).some((f) => f.includes("comes before our ask")));
  assert.ok(fails(out.replace("</main>", '<a href="https://apps.apple.com/app/id1">x</a></main>')).some((f) => f.includes("App Store")));
  assert.ok(fails(out.replace("<h1>H</h1>", "<h1>H</h1><div hidden>")).some((f) => f.includes("does not see")));
  assert.ok(fails(out, "/contact", { "/contact": "contact page" }).some((f) => f.includes("excluded page")));
  assert.deepEqual(fails(plain, "/contact", { "/contact": "contact page" }), []);
});

function site(routes, pages) {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "app-ask-"));
  fs.writeFileSync(path.join(dist, "sitemap.xml"), `<urlset>${routes.map((r) => `<url><loc>https://approvalprep.com${r}</loc></url>`).join("")}</urlset>`);
  for (const [name, html] of Object.entries(pages)) {
    fs.mkdirSync(path.join(dist, name), { recursive: true });
    fs.writeFileSync(path.join(dist, name, "index.html"), html);
  }
  return dist;
}

test("the build step writes every sitemap page and the gate reads them all", () => {
  const dist = site(["/pricing/", "/contact/"], { pricing: plain, contact: plain });
  assert.deepEqual(run(process.cwd(), dist), { pages: 2, changed: 1 });
  const result = checkSite(process.cwd(), dist);
  assert.deepEqual([result.failures, result.checked, result.excluded, result.early], [[], 1, 1, 1]);
});

test("a run that read no page, or a page that was not built, does not pass", () => {
  assert.ok(checkSite(process.cwd(), site([], {})).failures.some((f) => f.includes("read no pages")));
  assert.throws(() => run(process.cwd(), site([], {})), /no pages/);
  const missing = site(["/pricing/"], {});
  assert.throws(() => run(process.cwd(), missing), /not built/);
  assert.ok(checkSite(process.cwd(), missing).failures.some((f) => f.includes("not built")));
});
