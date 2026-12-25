#!/usr/bin/env node
// validate:publication-freeze - the new-page freeze is a config flag the cycle reads.
// (Behaviour - frozen holds unmeasured pages, a measured query releases exactly its
// page - is exercised against the real generator in validate:content-release.)
// Hard-fails when:
//   1. data/cadence/policy.json new_page_publication is missing or malformed;
//   2. scripts/content/generate-candidate.mjs no longer calls freezeDecision();
//   3. freezeDecision() itself lets an unmeasured query through while frozen, holds a
//      measured one, or holds anything when unfrozen (direct unit proof);
//   4. history: a release on or after frozen_at published a page whose query was not
//      a measured target in data/search_intelligence/target_query_set.json;
//   5. (since 1 Nov 2026) the scheduled publisher is the search loop, which publishes
//      straight away and never reads this flag (owner ruling); the flag now governs only
//      the hand-dispatched content:generate lane. Fails if search-loop.yml loses its
//      schedule or a workflow schedules content:generate again behind the flag.
//      (was: scheduled-content-release.yml has no schedule: the flag would then govern a
//      cycle that never runs, and a measured page would never publish by itself.)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { loadFreeze, measuredTargets, freezeDecision, RELEASE_RULES, norm, containsQuery } from "../lib/publication_freeze.mjs";

const errors = [];
const fail = (m) => errors.push(m);
const freeze = loadFreeze();
if (!freeze || typeof freeze !== "object") fail("data/cadence/policy.json has no new_page_publication block");
else {
  if (typeof freeze.frozen !== "boolean") fail("new_page_publication.frozen must be true or false");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(freeze.frozen_at || ""))) fail("new_page_publication.frozen_at must be YYYY-MM-DD");
  if (!RELEASE_RULES.has(freeze.release_rule)) fail(`new_page_publication.release_rule must be one of ${[...RELEASE_RULES].join(", ")}`);
}
const gen = fs.readFileSync("scripts/content/generate-candidate.mjs", "utf8");
if (!/freezeDecision\(candidate, freeze, targets\)/.test(gen) || !/if \(!decision\.allowed\)/.test(gen)) fail("generate-candidate.mjs no longer gates candidates through freezeDecision()");

const t = new Map([["measured question", { source: "gsc_search_analytics", measurement: { value: 3 } }]]);
const on = { frozen: true, frozen_at: "2026-10-09", release_rule: "measured_target_only" };
if (freezeDecision({ title: "Unmeasured question?" }, on, t).allowed) fail("freezeDecision allowed an unmeasured query while frozen");
if (!freezeDecision({ title: "Measured question?" }, on, t).allowed) fail("freezeDecision held a measured query while frozen");
if (!freezeDecision({ title: "Unmeasured question?" }, { ...on, frozen: false }, t).allowed) fail("freezeDecision held a page while unfrozen");
if (!freezeDecision({ title: "What should I know about a measured question?", measuredQuery: { query: "measured question" } }, on, t).allowed) fail("freezeDecision held a medium page built around a measured query");
if (freezeDecision({ title: "What should I know about something else?", measuredQuery: { query: "measured question" } }, on, t).allowed) fail("freezeDecision allowed a page whose title does not contain its declared measured query");
if (freezeDecision({ title: "What should I know about unmeasured question?", measuredQuery: { query: "unmeasured question" } }, on, t).allowed) fail("freezeDecision allowed a declared query that is not measured");

const targets = measuredTargets();
const answers = JSON.parse(fs.readFileSync("data/content/generated_answers.json", "utf8")).answers || [];
const byId = new Map(answers.map((a) => [a.id, a]));
const releases = JSON.parse(fs.readFileSync("data/release/release_ledger.json", "utf8")).releases || [];
let checked = 0;
for (const r of releases) {
  if (!freeze?.frozen || !(r.date >= freeze.frozen_at)) continue;
  for (const id of r.publishedIds || []) {
    checked += 1;
    const a = byId.get(id);
    const declared = a?.measuredQuery?.query;
    const measuredKey = declared && containsQuery(a.title, declared) ? norm(declared) : norm(a?.title);
    if (!a || !targets.has(measuredKey)) fail(`release ${r.id} published "${a?.title || id}" on or after frozen_at ${freeze.frozen_at} without a measured target`);
  }
}
const wf = fs.readFileSync(".github/workflows/search-loop.yml", "utf8");
if (!/^\s+schedule:\s*\n\s+- cron:/m.test(wf)) fail("search-loop.yml has no schedule: nothing publishes new pages on its own");
for (const f of fs.readdirSync(".github/workflows")) {
  const y = fs.readFileSync(`.github/workflows/${f}`, "utf8").replace(/^\s*#.*$/gm, "");
  if (/^\s+schedule:\s*\n\s+- cron:/m.test(y) && /content:(release|generate)\b/.test(y)) fail(`${f} schedules content:generate/content:release; the search loop is the one scheduled publisher since 1 Nov 2026`);
}
// New search pages paused (owner ruling 23 Dec 2026): while search-loop.config.json says paused,
// the scheduled run and the default hand run are stage "check", which builds no page.
const newPages = JSON.parse(fs.readFileSync("search-loop.config.json", "utf8"))._new_pages;
if (typeof newPages?.paused !== "boolean") fail('search-loop.config.json "_new_pages.paused" must be true or false');
else if (newPages.paused) {
  // The scheduled run and every hand start: only the stages that build no page pass through.
  const stageLine = `stage: \${{ github.event_name == 'pull_request' && 'validate' || contains(fromJSON('["find","report","check","validate"]'), inputs.stage) && inputs.stage || 'check' }}`;
  if (!wf.split("\n").some((l) => l.trim() === stageLine)) fail("new search pages are paused, but search-loop.yml's stage can build pages on the schedule or a hand start");
  const daily = fs.readFileSync(".github/workflows/citation-os-daily.yml", "utf8").replace(/^\s*#.*$/gm, "");
  const refuseAt = daily.indexOf("run: node scripts/workflows/refuse-while-new-pages-paused.mjs");
  const buildAt = daily.indexOf("run: npm run citation-os:daily");
  if (refuseAt < 0 || (buildAt >= 0 && refuseAt > buildAt)) fail("new search pages are paused, but citation-os-daily.yml does not refuse before it builds");
  if (!/^\s+default: check\s*$/m.test(wf)) fail("new search pages are paused, but search-loop.yml's hand-run stage default is not check");
}

// The refusal itself: only an explicit paused:false lets a run through.
const stopDir = fs.mkdtempSync(path.join(os.tmpdir(), "pause-"));
for (const [name, body, wantExit] of [["paused", '{"_new_pages":{"paused":true}}', 1], ["on", '{"_new_pages":{"paused":false}}', 0], ["no-flag", "{}", 1], ["broken", "{", 1], ["absent", null, 1]]) {
  const f = path.join(stopDir, `${name}.json`);
  if (body !== null) fs.writeFileSync(f, body);
  const got = spawnSync(process.execPath, ["scripts/workflows/refuse-while-new-pages-paused.mjs", f]).status;
  if (got !== wantExit) fail(`refuse-while-new-pages-paused exited ${got} on a ${name} config, wanted ${wantExit}`);
}

if (errors.length) { console.error(`[publication-freeze] FAIL\n- ${errors.join("\n- ")}`); process.exit(1); }
console.log(`[publication-freeze] OK frozen=${freeze.frozen} since=${freeze.frozen_at} rule=${freeze.release_rule} measuredTargets=${targets.size} postFreezePublicationsChecked=${checked}`);
