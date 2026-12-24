#!/usr/bin/env node
import fs from "node:fs";
import { env, readJson, fetchJson, writeJson, appendRun, statusOnly, now, checkBudget } from "./_lib.mjs";

const connectorId = "indexnow";
const LEDGER = "data/intelligence/indexnow_intelligence_receipts.json";
// An IndexNow key is not a secret: the protocol verifies ownership by requiring
// the same value to be readable at https://<host>/<key>.txt, so it is public by
// construction. Treating it as a secret is what kept this lane dead — the repo
// shipped the literal placeholder "INDEXNOW_KEY_CONFIGURED_IN_ENV" as the key
// file, no INDEXNOW_KEY was ever set, and every run recorded NOT_CONFIGURED
// with submittedUrlCount 0. The key now lives in public/indexnow-key.txt (and
// is published at public/<key>.txt), so the lane works with no secret plumbing.
// INDEXNOW_KEY still wins if set, for rotation.
const keyFromFile = (() => {
  try {
    const value = fs.readFileSync("public/indexnow-key.txt", "utf8").trim();
    return /^[A-Za-z0-9-]{8,128}$/.test(value) ? value : "";
  } catch {
    return "";
  }
})();
const key = env("INDEXNOW_KEY") || keyFromFile;
const site = (env("APPROVALPREP_SITE_URL") || "https://approvalprep.com").replace(/\/$/, "");
const mode = env("RUN_MODE") || env("INDEXNOW_MODE") || "dry_run";
const host = site.replace(/^https?:\/\//, "");

// The pages and their dates come from the sitemap (scripts/seo/generate-sitemap.mjs,
// run just before this in the workflow): the serving form of every indexable URL,
// each with the day its content last changed. No sitemap, no URLs: a named stop,
// never a quiet "nothing to send".
const pages = (() => {
  const xml = fs.existsSync("public/sitemap.xml") ? fs.readFileSync("public/sitemap.xml", "utf8") : "";
  const found = [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, block]) => ({
    url: block.match(/<loc>([^<]+)<\/loc>/)?.[1],
    lastmod: block.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1] || "",
  })).filter((page) => page.url);
  if (!found.length) throw new Error("NAMED STOP [SITEMAP_UNREADABLE] public/sitemap.xml is missing or lists no URL; run npm run seo:sitemap");
  return found;
})();
const urls = pages.map((page) => page.url);

const previous = readJson(LEDGER, { receipts: [] });
// `sent` is what IndexNow last accepted, per URL: { lastmod, sentAt }. It lives in
// the ledger beside the receipts, which are capped at 100 and so cannot remember.
// A ledger from before `sent` knows which URLs went but not at what date: each is
// seeded with today's sitemap date, so the whole site is not sent again.
const sent = previous.sent || (() => {
  const accepted = new Set((previous.receipts || []).filter((receipt) => receipt.status === "SUBMITTED").flatMap((receipt) => receipt.urls || receipt.urlList || []));
  return Object.fromEntries(pages.filter((page) => accepted.has(page.url)).map((page) => [page.url, { lastmod: page.lastmod, sentAt: null }]));
})();
// Owed: never sent, or the sitemap date is later than the one we last sent. Date is
// compared with date, not with the time of sending, so an edit dated after the one
// sent is never lost to a time zone.
const changedOnly = (env("INDEXNOW_CHANGED_ONLY") || "true") !== "false";
const owed = changedOnly ? pages.filter((page) => !sent[page.url] || page.lastmod > sent[page.url].lastmod) : pages;
const urlList = owed.map((page) => page.url);

// `preparedUrls` is recorded on every receipt, whatever is then owed: a receipt
// that sent nothing still shows the URL form it would have used.
const save = (receipt, runMode) => writeJson(LEDGER, { schemaVersion: "4.2.0", mode: runMode, sent, receipts: receipt.submittedAt ? [receipt, ...(previous.receipts || [])].slice(0, 100) : previous.receipts || [], latest: receipt });
const report = (receipt) => console.log(JSON.stringify({ connectorId, mode, status: receipt.status, preparedUrlCount: receipt.preparedUrlCount, submittedUrlCount: receipt.submittedUrlCount }, null, 2));

if (!key) {
  save({ submittedAt: null, preparedUrlCount: urls.length, preparedUrls: urls.slice(0, 250), submittedUrlCount: 0, status: "NOT_CONFIGURED", errors: [{ code: "NOT_CONFIGURED", message: "Set INDEXNOW_KEY to submit URLs." }] }, "unavailable");
  statusOnly(connectorId, "NOT_CONFIGURED", "INDEXNOW_KEY is required for live submission.");
} else {
  // submittedUrlCount and urls stay empty until IndexNow accepts the send: a held,
  // failed or refused run must never read as sent.
  const receipt = { submittedAt: now(), provider: "IndexNow", mode, host, keyLocation: `${site}/${key}.txt`, preparedUrlCount: urls.length, preparedUrls: urls.slice(0, 250), submittedUrlCount: 0, urls: [], dryRunPreparedUrls: mode === "live" ? [] : urlList.slice(0, 250), changedOnly, status: mode === "live" ? "READY" : "DRY_RUN", response: null, errors: [], claimsIndexed: false, rankingProof: false };
  const budget = mode === "live" ? checkBudget(connectorId) : { allowed: true };
  if (mode === "live" && urlList.length && !budget.allowed) {
    receipt.status = "BUDGET_HELD";
    receipt.errors.push({ code: "BUDGET_HELD", message: budget.reason });
    appendRun(connectorId, "BUDGET_HELD", { mode, reason: budget.reason, recordsImported: 0 });
    save(receipt, mode);
    report(receipt);
    process.exit(0);
  }
  if (mode === "live" && urlList.length) {
    try {
      receipt.response = await fetchJson("https://api.indexnow.org/indexnow", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ host, key, keyLocation: receipt.keyLocation, urlList }) });
    } catch (error) {
      receipt.status = "SOURCE_ERROR";
      receipt.errors.push({ code: "SOURCE_ERROR", message: error.message });
      appendRun(connectorId, "SOURCE_ERROR", { mode, reason: error.message, recordsImported: 0 });
      save(receipt, mode);
      throw error;
    }
    receipt.status = "SUBMITTED";
    receipt.urls = urlList;
    receipt.submittedUrlCount = urlList.length;
    for (const page of owed) sent[page.url] = { lastmod: page.lastmod, sentAt: receipt.submittedAt };
  } else if (mode === "live") {
    receipt.status = "NO_DATA";
  }
  save(receipt, mode);
  appendRun(connectorId, receipt.status === "NO_DATA" ? "NO_DATA" : "COMPLETE", { mode, recordsImported: receipt.submittedUrlCount, preparedUrlCount: receipt.preparedUrlCount });
  report(receipt);
}
