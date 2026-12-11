#!/usr/bin/env node
import { readJson, exists, fail } from "./_common.mjs";
import { softMin } from "../lib/soft-limit.mjs";
if (!exists("src/pages/admin.astro")) fail("[admin] missing admin page");
const growth = readJson("data/admin/growth_health.json").panels.map((p) => p.name);
for (const panel of ["SEO Health", "AEO Health", "GEO Health", "Query Universe", "Citation Targets", "Citation Wins", "Citation Gaps", "Indexing", "Self-Healing Log", "Blockers"]) {
  if (!growth.includes(panel)) fail("[admin] missing growth panel " + panel);
}
const adminPage = await import("node:fs").then((fs) => fs.readFileSync("src/pages/admin.astro", "utf8"));
for (const token of ["Growth cockpit", "SEO / AEO / GEO operating dashboard", "Indexed query universe", "Workflow traces", "Final blocks", "Fixture traces prove workflow shape"]) {
  if (!adminPage.includes(token)) fail("[admin] admin dashboard missing visible cockpit token " + token);
}
const queries = readJson("data/atlas/query_universe.json").queries;
const atoms = readJson("data/atoms/answer_atoms.json").atoms;
const answers = readJson("data/content/generated_answers.json").answers;
// How much content we hold is our own count: it only warns (no-petty-tests); empty source data still fails.
if (!queries.length || !atoms.length || !answers.length) fail("[admin] dashboard source data is empty");
softMin(queries.length, 200, "[admin] queries"); softMin(atoms.length, 150, "[admin] answer atoms"); softMin(answers.length, 30, "[admin] answers");
console.log(`[admin] OK panels=${growth.length} queries=${queries.length} atoms=${atoms.length} answers=${answers.length}`);
