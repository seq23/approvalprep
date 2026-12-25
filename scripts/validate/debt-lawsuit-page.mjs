#!/usr/bin/env node
// The legal floor of /sued-by-debt-collector/, read off the built page (panel,
// 24 December 2026). Someone served with a lawsuit reads it: the court deadline
// and legal aid come before any sale, the safety lines are on the page word for
// word, and nothing on it can be taken as a promise, a deadline in days or a
// place to type case details.
import fs from "node:fs";
import path from "node:path";
import { requireBuildOutput } from "./_common.mjs";
import { removeElements, stripTags } from "../lib/html_text.mjs";

const dist = requireBuildOutput("debt-lawsuit-page");
const read = (...parts) => fs.readFileSync(path.join(dist, ...parts), "utf8");
const fail = (message) => {
  throw new Error(`[debt-lawsuit-page] ${message}`);
};

const ROUTE = "/sued-by-debt-collector/";
const html = read("sued-by-debt-collector", "index.html");
const start = html.indexOf("<main>");
const end = html.indexOf("</main>");
if (start < 0 || end < start) fail("the built page has no <main>");
const main = removeElements(html.slice(start, end), ["script", "style"]);
const squash = (s) => s.replace(/&#39;|&#x27;/g, "'").replace(/\s+/g, " ").trim();
const text = squash(stripTags(main));

if (!/<h1[^>]*>\s*Sued by a debt collector\? What to do first\s*<\/h1>/.test(main)) fail("the H1 changed");

// Safety texts: pinned word for word.
for (const line of [
  "Educational only. Not legal advice. ApprovalPrep is not a law firm.",
  "Your deadline is the date on your court papers. A letter to the collector does not answer the lawsuit.",
  "Self-help templates. Not legal or financial advice. We do not contact bureaus or creditors for you.",
]) {
  if (!text.includes(line)) fail(`missing legal floor line: ${line}`);
}

// The footer under the page carries the self-help line too.
if (!squash(stripTags(html.slice(end))).includes("Self-help templates. Not legal or financial advice. We do not contact bureaus or creditors for you.")) fail("the footer lost the self-help line");

// The header sales button is above everything, so this page renders none.
if (/class="[^"]*\bnav-cta\b/.test(html.slice(0, start))) fail("the header sales button is back above the next step");

// Order: the deadline, then all three legal-aid links, then every step, and only
// after that anything that is sold.
const at = (needle) => {
  const i = main.indexOf(needle);
  if (i < 0) fail(`missing from the page: ${needle}`);
  return i;
};
const deadline = at("Your deadline is the date on your court papers");
const aid = ["https://www.lsc.gov/find-legal-aid", "https://www.lawhelp.org/", "https://www.usa.gov/legal-aid"].map((url) => at(`href="${url}`));
const steps = at('id="steps"');
const sales = ['href="/letter-writing-studio/', 'href="/credit-letter-kit/"'].map(at);
if (!(deadline < Math.min(...aid))) fail("the court deadline must come before the legal-aid links");
if (!(Math.max(...aid) < steps)) fail("all three legal-aid links must come before the steps");
if (!(steps < Math.min(...sales))) fail("nothing is offered above the steps");
if (/data-checkout|<form\b|<input\b|<textarea\b|<select\b/i.test(main)) fail("no checkout button, form or field on this page: it collects no case details");

// No number of days to respond: the date on the court papers is the only deadline.
const days = text.match(/\b(\d+|one|two|three|five|seven|ten|fourteen|twenty|twenty-one|thirty|thirty-five|forty-five|sixty|ninety)[- ](calendar |business |court )?days?\b/i);
if (days) fail(`a day count is on the page: "${days[0]}"`);
// The only percentage is the Pew default-judgment figure (no win or dismissal rates).
const percents = text.match(/\d+(\.\d+)?\s*(%|percent)/gi) || [];
if (percents.length !== 1 || percents[0] !== "70%" || !text.includes("over 70% of debt lawsuits ended in default judgments")) fail(`unexpected percentage: ${percents.join(", ") || "none"}`);

// The answer about a letter and a lawsuit stays "No."
const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => [JSON.parse(m[1])].flat());
const faq = schemas.find((s) => s["@type"] === "FAQPage");
const stop = faq?.mainEntity.find((q) => q.name === "Does a debt validation letter stop the lawsuit?");
if (!stop?.acceptedAnswer.text.startsWith("No.")) fail('the FAQ must answer "No." to whether a letter stops the lawsuit');

// Found: in the sitemap, and linked from the debt validation letter page.
if (!read("sitemap.xml").includes(`${ROUTE}</loc>`)) fail("not in the sitemap");
if (!read("debt-validation-letter", "index.html").includes(`href="${ROUTE}"`)) fail("/debt-validation-letter/ does not link to it");

console.log("[debt-lawsuit-page] PASS");
