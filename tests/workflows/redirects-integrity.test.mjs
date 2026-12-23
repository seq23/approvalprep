// A merged page must keep its URL: one 301 hop to a page that exists, never listed in the
// sitemap, and the Search Loop told the search is taken so it cannot publish a second page.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { followMoves, redirectTarget } from "../../src/lib/redirectTarget.mjs";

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
