import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { measuredRedirectTarget, registered301s, measuredRedirectProblem } from "../../scripts/ops/measured-url-check.mjs";

const source = "https://approvalprep.com/equifax-dispute-address/";
const target = "https://approvalprep.com/credit-bureau-dispute-addresses/";
const rules = registered301s(fs.readFileSync(new URL("../../public/_redirects", import.meta.url), "utf8"));
const redirect = (location = "/credit-bureau-dispute-addresses/", status = 301) => new Response(null, { status, headers: { location } });
const html = (canonical = target) => new Response(`<link rel="canonical" href="${canonical}">`, { status: 200, headers: { "content-type": "text/html" } });
const sequence = (...responses) => async () => responses.shift();

test("both retired measured URLs have an explicitly generated one-hop 301 rule", () => {
  assert.equal(measuredRedirectTarget(source, rules), target);
  assert.equal(measuredRedirectTarget("https://approvalprep.com/rental-application/cover-letter/", rules), "https://approvalprep.com/rental-application-letter/");
  assert.equal(measuredRedirectTarget("https://approvalprep.com/pricing/", rules), null);
  assert.equal(measuredRedirectTarget("https://example.invalid/equifax-dispute-address/", rules), null);
  assert.equal(measuredRedirectTarget(source + "?x=y", rules), null);
});

test("registered 301 with canonical final 200 passes", async () => {
  assert.equal(await measuredRedirectProblem(source, target, sequence(redirect(), html())), null);
  assert.equal(await measuredRedirectProblem(source, target, sequence(redirect(target), html())), null);
});

test("unexpected redirects, redirect chains, bad response and canonical drift still fail", async () => {
  for (const response of [redirect("/other/"), redirect(target, 302), redirect("https://example.invalid/"), html()]) {
    assert.match(await measuredRedirectProblem(source, target, sequence(response)), /expected registered 301/);
  }
  assert.match(await measuredRedirectProblem(source, target, sequence(redirect(), redirect("/another/"))), /not directly served/);
  assert.match(await measuredRedirectProblem(source, target, sequence(redirect(), new Response(null, { status: 404 }))), /not directly served/);
  assert.match(await measuredRedirectProblem(source, target, sequence(redirect(), html(source))), /has canonical/);
});

// Exercise the actual operational entry point without live network or checkout access.
test("post-deploy entry point passes registered moves and rejects a wrong live move", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const fixture = String.raw`
    import fs from "node:fs";
    import { pathToFileURL } from "node:url";
    const read = (file) => fs.readFileSync(file, "utf8");
    const { LETTER_TYPES } = await import(pathToFileURL(process.cwd() + "/src/lib/letterCheckCore.mjs"));
    const rules = new Map(read("public/_redirects").split("\n").filter(line => line.startsWith("/")).map(line => line.split(" ")).filter(([, , code]) => code === "301"));
    const org = { ...JSON.parse(read("src/data/entity.json")), "@type": "Organization" };
    const graph = { "@graph": [org, { "@type": "WebSite" }, { "@type": "WebPage" }] };
    const response = (body, type = "text/html") => new Response(body, { headers: { "content-type": type } });
    const padding = "x".repeat(6000);
    globalThis.fetch = async (raw) => {
      const url = new URL(raw);
      if (url.origin !== "https://approvalprep.com") throw Error("fixture refused external network");
      const path = url.pathname;
      if (path === "/robots.txt") return response("User-agent: *\nAllow: /\nSitemap: https://approvalprep.com/sitemap.xml\n", "text/plain");
      if (path === "/sitemap.xml") return response("<urlset><url><loc>https://approvalprep.com/pricing/</loc></url><url><loc>https://approvalprep.com/</loc></url></urlset>", "text/xml");
      if (path === "/llms.txt") return response(padding, "text/plain");
      if (/^\/[0-9a-f]{32,}\.txt$/.test(path)) return response(read("public" + path), "text/plain");
      if (path === "/api/health/checkout") return response(JSON.stringify({ status: "OK", checked: 1 }), "application/json");
      if (path === "/dispute-letter-checker/") return response(Object.keys(LETTER_TYPES).map(t => '<input data-letter-type value="' + t + '">').join("") + "<textarea data-letter-text></textarea>" + padding);
      if (path === "/") return response('<script type="application/ld+json">' + JSON.stringify(graph) + "</script>" + padding);
      if (rules.has(path)) {
        const location = process.env.AP_FIXTURE_WRONG_MOVE === "yes" && path === "/equifax-dispute-address/" ? "/pricing/" : rules.get(path);
        return new Response(null, { status: 301, headers: { location } });
      }
      return response('<link rel="canonical" href="' + url.href + '">' + padding);
    };
  `;
  const args = ["--import", "data:text/javascript;base64," + Buffer.from(fixture).toString("base64"), "scripts/ops/post-deploy-live-check.mjs"];
  const run = (wrong) => spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", env: { ...process.env, AP_FIXTURE_WRONG_MOVE: wrong ? "yes" : "no" } });
  const good = run(false);
  assert.equal(good.status, 0, good.stdout + good.stderr);
  assert.match(good.stdout, /post-deploy-live-check.*OK/);
  const broken = run(true);
  assert.equal(broken.status, 1, broken.stdout + broken.stderr);
  assert.match(broken.stderr, /equifax-dispute-address.*expected registered 301/);
});
