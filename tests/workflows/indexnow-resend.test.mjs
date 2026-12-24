// Runs the real IndexNow sender (scripts/intelligence/submit-indexnow.mjs) in a
// throwaway folder, with only the network replaced. It guards one promise: a new
// or edited page is sent, an unchanged page is not, and a page is recorded as
// sent only when IndexNow accepted it.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT = fileURLToPath(new URL("../../scripts/intelligence/submit-indexnow.mjs", import.meta.url));
const LEDGER = "data/intelligence/indexnow_intelligence_receipts.json";
const A = "https://approvalprep.com/a/";
const B = "https://approvalprep.com/b/";

function site({ ledger } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "indexnow-"));
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  write("public/indexnow-key.txt", "testkey-1234567890\n");
  write("fetch-stub.mjs", `import fs from "node:fs";
globalThis.fetch = async (url, options) => {
  fs.appendFileSync("posts.jsonl", options.body + "\\n");
  const status = Number(process.env.STUB_STATUS);
  return new Response(status === 200 ? "" : "refused", { status });
};`);
  if (ledger) write(LEDGER, JSON.stringify(ledger));
  const sitemap = (dates) => write("public/sitemap.xml", `<?xml version="1.0"?><urlset>\n${Object.entries(dates).map(([url, day]) => `  <url><loc>${url}</loc><lastmod>${day}</lastmod></url>`).join("\n")}\n</urlset>\n`);
  // Returns the URLs this run posted to IndexNow (empty when it posted nothing).
  const run = ({ status = 200, mode = "live" } = {}) => {
    fs.rmSync(path.join(dir, "posts.jsonl"), { force: true });
    const result = spawnSync(process.execPath, ["--import", pathToFileURL(path.join(dir, "fetch-stub.mjs")).href, SCRIPT], { cwd: dir, encoding: "utf8", env: { PATH: process.env.PATH, RUN_MODE: mode, STUB_STATUS: String(status) } });
    const posts = fs.existsSync(path.join(dir, "posts.jsonl")) ? fs.readFileSync(path.join(dir, "posts.jsonl"), "utf8") : "";
    return { code: result.status, stderr: result.stderr, posted: posts.trim().split("\n").filter(Boolean).flatMap((line) => JSON.parse(line).urlList) };
  };
  const ledgerNow = () => JSON.parse(fs.readFileSync(path.join(dir, LEDGER), "utf8"));
  return { sitemap, run, ledgerNow };
}

test("a new page is sent once; an unchanged page is not sent again", () => {
  const s = site();
  s.sitemap({ [A]: "2026-12-01" });
  assert.deepEqual(s.run().posted, [A]);
  assert.deepEqual(s.run().posted, []);
  s.sitemap({ [A]: "2026-12-01", [B]: "2026-12-02" });
  assert.deepEqual(s.run().posted, [B]);
});

test("an edited page is sent again, and only that page", () => {
  const s = site();
  s.sitemap({ [A]: "2026-12-01", [B]: "2026-12-01" });
  s.run();
  s.sitemap({ [A]: "2026-12-05", [B]: "2026-12-01" });
  assert.deepEqual(s.run().posted, [A]);
  assert.equal(s.ledgerNow().sent[A].lastmod, "2026-12-05");
  assert.deepEqual(s.run().posted, []);
});

test("a refused send is not recorded as sent and stays owed", () => {
  for (const status of [403, 429, 500]) {
    const s = site();
    s.sitemap({ [A]: "2026-12-01" });
    s.run();
    s.sitemap({ [A]: "2026-12-05", [B]: "2026-12-05" });
    const refused = s.run({ status });
    assert.notEqual(refused.code, 0, `HTTP ${status} must fail the run`);
    assert.deepEqual(refused.posted, [A, B]);
    const { sent, latest } = s.ledgerNow();
    assert.equal(sent[A].lastmod, "2026-12-01", `HTTP ${status}`);
    assert.equal(sent[B], undefined, `HTTP ${status}`);
    assert.deepEqual([latest.status, latest.urls, latest.submittedUrlCount], ["SOURCE_ERROR", [], 0]);
    assert.deepEqual(s.run().posted, [A, B], `owed again after HTTP ${status}`);
  }
});

test("a dry run posts nothing and records nothing as sent", () => {
  const s = site();
  s.sitemap({ [A]: "2026-12-01" });
  assert.deepEqual(s.run({ mode: "dry_run" }).posted, []);
  assert.deepEqual(s.ledgerNow().sent, {});
  assert.deepEqual(s.run().posted, [A]);
});

test("a ledger with no sent dates is seeded with today's dates, so the site is not sent again", () => {
  const C = "https://approvalprep.com/c/";
  // A was accepted before `sent` existed. C only ever appears in a failed send.
  const s = site({ ledger: { receipts: [{ status: "SOURCE_ERROR", urls: [C] }, { status: "SUBMITTED", urls: [A] }] } });
  s.sitemap({ [A]: "2026-12-01", [B]: "2026-12-01", [C]: "2026-12-01" });
  assert.deepEqual(s.run().posted, [B, C]);
  assert.deepEqual(s.ledgerNow().sent[A], { lastmod: "2026-12-01", sentAt: null });
  s.sitemap({ [A]: "2026-12-05", [B]: "2026-12-01", [C]: "2026-12-01" });
  assert.deepEqual(s.run().posted, [A]);
});

test("a missing or empty sitemap is a named stop, not an empty run", () => {
  const missing = site().run();
  assert.notEqual(missing.code, 0);
  assert.match(missing.stderr, /SITEMAP_UNREADABLE/);
  const s = site();
  s.sitemap({});
  const empty = s.run();
  assert.notEqual(empty.code, 0);
  assert.match(empty.stderr, /SITEMAP_UNREADABLE/);
});
