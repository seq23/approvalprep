// A merged page must keep its URL: one 301 hop to a page that exists, never listed in the
// sitemap, and the Search Loop told the search is taken so it cannot publish a second page.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { followMoves, redirectTarget, stillOwnPage } from "../../src/lib/redirectTarget.mjs";
// The Search Loop's own duplicate gate (installed by npm ci), not a copy of its rules.
import { corpusFor, matchIntent } from "../../node_modules/search-loop/src/distinct.mjs";

const read = (p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const bare = (p) => p.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
const rules = read("public/_redirects").split("\n")
  .filter((l) => l.startsWith("/"))
  .map((l) => { const [from, to, code] = l.trim().split(/\s+/); return { from: bare(from), to, code }; });
const sources = new Set(rules.map((r) => r.from));
const sitemap = new Set([...read("public/sitemap.xml").matchAll(/<loc>https:\/\/approvalprep\.com([^<]*)<\/loc>/g)].map((m) => bare(m[1])));
const loop = JSON.parse(read("data/search-loop/pages.json")).pages;
const merged = loop.filter((p) => p.status === "merged");

test("the files read are real", () => {
  assert.ok(rules.length > 0, "no redirect rules read");
  assert.ok(sitemap.size > 0, "no sitemap URLs read");
});

test("no redirect points at another redirect (no chains, no loops)", () => {
  const chains = rules.filter((r) => r.to.startsWith("/") && sources.has(bare(r.to))).map((r) => `${r.from} -> ${r.to}`);
  assert.deepEqual(chains, []);
});

test("no redirected URL is still in the sitemap", () => {
  assert.deepEqual([...sources].filter((s) => sitemap.has(s)), []);
});

test("every merged question page 301s to a page in the sitemap", () => {
  const bad = [];
  for (const p of merged) {
    const rule = rules.find((r) => r.from === bare(p.route));
    if (!rule || rule.code !== "301" || !sitemap.has(bare(rule.to))) bad.push(`${p.route} -> ${rule ? rule.to : "nothing"}`);
  }
  assert.deepEqual(bad, []);
});

test("the Search Loop knows every merged search is already answered", () => {
  const config = JSON.parse(read("search-loop.config.json"));
  const file = config.reserved_titles ?? config.reservedTitles ?? "";
  const reserved = new Set(file ? JSON.parse(read(file)).items.map((i) => i.title.toLowerCase()) : []);
  assert.deepEqual(merged.filter((p) => !reserved.has(p.query.toLowerCase())).map((p) => p.query), []);
});

test("a link to a merged page is written as its destination", () => {
  const [from, to] = ["/goodwill-letter-credit", rules.find((r) => r.from === "/goodwill-letter-credit").to];
  assert.equal(bare(redirectTarget(from)), bare(to));
  assert.equal(bare(redirectTarget(`${from}/`)), bare(to));
  assert.equal(redirectTarget("/pricing/"), "/pricing/");
  // the site's one link helper resolves it
  assert.match(read("src/lib/schema.ts"), /redirectTarget\(path\)/);
});

test("a question page's related list drops pages that were merged away", () => {
  const out = followMoves('<ul><li><a href="/goodwill-letter-credit/">Old</a></li><li><a href="/pricing/">Kept</a></li></ul><a href="/goodwill-letter-credit/">text</a>');
  assert.ok(!out.includes(">Old<") && out.includes(">Kept<"));
  assert.ok(!out.includes("/goodwill-letter-credit"));
  assert.match(read("scripts/search-loop/fold-pages.mjs"), /followMoves\(article\)/);
});

test("a redirect to a section lands on a sourced section that page renders", () => {
  const sections = JSON.parse(read("data/content/answer_sections.json")).pages;
  for (const source of ["home-loan-documents-required-for-self-employed", "how-to-get-approved-for-apartment-self-employed", "how-to-get-approved-for-apartment-with-no-job"]) {
    assert.match(rules.find((r) => r.from === `/questions/${source}`).to, /\/#[a-z-]+$/, `${source} lands on a section`);
  }
  for (const r of rules.filter((x) => x.to.includes("#"))) {
    const [path, id] = r.to.split("#");
    const section = (sections[bare(path)] ?? []).find((s) => s.id === id);
    assert.ok(path.endsWith("/") && section?.items.length && section.sources.length, `${r.from} -> ${r.to}`);
  }
  assert.match(read("src/pages/[...slug].astro"), /id=\{section\.id\}/);
});

test("the feed and content index never list a merged page", () => {
  const published = JSON.parse(read("data/content/page_registry.json")).pages.filter((p) => p.status === "published_by_contract");
  const kept = published.filter(stillOwnPage);
  assert.ok(kept.length > 0 && kept.length < published.length, "the registry holds both kept and merged pages");
  assert.deepEqual(kept.filter((p) => sources.has(bare(p.path))), []);
  for (const file of ["src/pages/feed.xml.ts", "src/pages/content-index.json.ts"]) assert.match(read(file), /&& stillOwnPage\(page\)/, file);
});

test("the Search Loop's own matcher recognises every search we merged away, so it never writes one again", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const cfg = { ...JSON.parse(read("search-loop.config.json")), root, base_url: "https://approvalprep.com" };
  const corpus = corpusFor(cfg, [], { pages: loop });
  const moves = JSON.parse(read("data/routes/redirects.json")).redirects
    .filter((e) => e.owner === "search_loop" || e.owner === "search_consolidation");
  assert.ok(corpus.length > 0 && moves.length > 0, "nothing to compare");
  // A Search Loop page is asked for by its own query; an older page by the words of its URL.
  const asked = moves.map((e) => loop.find((p) => bare(p.route) === bare(e.source))?.query ?? bare(e.source).split("/").join(" ").replaceAll("-", " ").trim());
  assert.deepEqual(asked.filter((query) => !matchIntent(cfg, query, corpus)), []);
});

test("the cost page opens with the sourced price and names both columns on every table row", () => {
  const page = read("src/pages/questions/how-much-does-credit-repair-cost.astro");
  const lead = page.match(/<p class="lead">.*<\/p>/)?.[0] ?? "";
  assert.ok(lead.includes("${lowestPlans}") && lead.includes("${readDates}"), "the lead states the companies' dated prices");
  assert.ok(lead.indexOf("${lowestPlans}") < lead.indexOf("free apart from postage"), "price comes first");
  const table = page.match(/<table class="comparison-table ap-labelled">[\s\S]*?<\/table>/)?.[0] ?? "";
  const cells = table.match(/<td\b[^>]*>/g) ?? [];
  assert.ok(cells.length > 0 && cells.every((cell) => /data-label="(Do it yourself|Monthly company)"/.test(cell)), "every cell says which column it is");
});

test("the mortgage page carries its document list, the answer for the old URLs that now point at it", () => {
  const { pages } = JSON.parse(read("data/content/answer_sections.json"));
  const list = pages["/mortgage-document-checklist"].find((section) => section.id === "documents");
  assert.ok(list?.items.length && list.sources.length, "a sourced document list");
});
