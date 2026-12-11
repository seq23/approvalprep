#!/usr/bin/env node
// The free dispute-letter checker (/dispute-letter-checker): behaviour, not wording.
//  1. It stays $0 and browser-only: no network call, storage, upload, model or <form> in its code,
//     and the built page carries no session recorder (so "nothing you paste leaves this page" is true).
//  2. The grade is right on real letters: a complete letter is "ready", each missing part is named
//     with its fix, and each known bad line is flagged. Too little text is never graded.
//  3. It promises nothing (R-ADV-13), shows the self-help line word for word, and links the
//     one-time Credit Letter Kit at its live price.
import fs from "node:fs";
import path from "node:path";
import { fail, readJson, requireBuildOutput } from "./_common.mjs";
import { checkLetter, MIN_WORDS, SELF_HELP_LINE, GRADES } from "../../src/lib/letterCheckCore.mjs";

const SELF_HELP = "Self-help templates. Not legal or financial advice. We do not contact bureaus or creditors for you.";
if (SELF_HELP_LINE !== SELF_HELP) fail("[letter-check] the self-help line changed (R-ADV-13 pins it word for word)");

const route = readJson("data/routes/route_manifest.json").routes.find((r) => r.path === "/dispute-letter-checker");
if (!route || !route.index || route.page_intent !== "free_tool") fail("[letter-check] /dispute-letter-checker must be an indexed free_tool route");

// 1. Browser-only.
const component = fs.readFileSync("src/components/DisputeLetterChecker.astro", "utf8");
const code = component + fs.readFileSync("src/lib/letterCheckCore.mjs", "utf8");
for (const blocked of ["fetch(", "/api/", "XMLHttpRequest", "sendBeacon", "WebSocket", "openai", "anthropic", "gemini", "type=\"file\"", "FormData", "localStorage", "sessionStorage", "indexedDB", "document.cookie", "history.pushState", "history.replaceState", "location.hash ="]) {
  if (code.includes(blocked)) fail(`[letter-check] the checker must stay browser-only with nothing kept; found ${blocked}`);
}
if (/<form\b/i.test(component)) fail("[letter-check] no <form>: with scripts off a form would put the letter in a URL");

// 2. Grading on real letters.
const GOOD = `Jordan Lee
12 Oak St
Memphis, TN 38104
Date of birth: April 2, 1990. Social Security number: 123-45-6789.

November 10, 2026

Experian
P.O. Box 4500
Allen, TX 75013

Re: Dispute of an inaccurate item on my credit report

I am writing to dispute an item on my credit report. The Capital One account ending in 4471 is reported as 60 days late in March 2026. That is incorrect: I paid on March 3, 2026, before the due date, as my bank statement shows. It should show the account as paid on time.

Please investigate this item and correct it or remove the late payment.

Enclosures: a copy of my bank statement for March 2026, a copy of my driver's license.

Sincerely,
Jordan Lee`;
// The FTC sample letter's own shape (consumer.ftc.gov), filled in.
const FTC = `Maria Ortiz
40 Elm Avenue
Dayton, OH 45402
Date of birth: 07/14/1985

Equifax Information Services LLC
P.O. Box 740256
Atlanta, GA 30374

I am writing to dispute the following information in my file. I have circled the items I dispute on the attached copy of the report I received.
This item, the Midland Credit collection account number xxxx8812, is inaccurate because it is not mine: I never opened an account with the original creditor.
I am requesting that the item be removed to correct the information.
Enclosed are copies of my driver's license and the report with the item circled. Please investigate this matter and delete the disputed item as soon as possible.
Sincerely,
Maria Ortiz`;
const TEMPLATE_609 = `To whom it may concern!!! Under Section 609 of the FCRA you must delete all negative items that are unverified. I demand the original signed contract with my wet ink signature for every account on my Equifax report or I will sue. You are crooks. All of the accounts listed are inaccurate and must be removed.`;

const expectGrade = (name, text, grade) => { const r = checkLetter(text); if (r.grade !== grade) fail(`[letter-check] ${name}: expected "${grade}", got "${r.grade}" (missing: ${r.parts.filter((p) => !p.ok).map((p) => p.id).join(",") || "none"}; flags: ${r.flags.map((f) => f.id).join(",") || "none"})`); return r; };
const good = expectGrade("complete letter", GOOD, "ready");
if (good.flags.length || good.tone.length) fail("[letter-check] complete letter: a clean letter must carry no flags or tone notes");
expectGrade("FTC sample letter", FTC, "ready");
const bad = expectGrade("609 template", TEMPLATE_609, "work");
for (const id of ["section-609", "blanket-dispute", "original-contract"]) if (!bad.flags.some((f) => f.id === id)) fail(`[letter-check] 609 template: flag ${id} not raised`);
for (const id of ["exclamation", "threats", "insults"]) if (!bad.tone.some((t) => t.id === id)) fail(`[letter-check] 609 template: tone ${id} not raised`);
if (bad.law.ok) fail("[letter-check] 609 template: citing 609 to delete must fail the law line");
if (!checkLetter(TEMPLATE_609.toUpperCase()).tone.some((t) => t.id === "capitals")) fail("[letter-check] an all-capitals letter must get the shouting note");

// Each part, removed alone, is named as missing with its fix, and only that part.
const without = {
  "name-address": GOOD.replace("12 Oak St\nMemphis, TN 38104\n", ""),
  "file-details": GOOD.replace("Date of birth: April 2, 1990. Social Security number: 123-45-6789.\n", ""),
  account: GOOD.replace("The Capital One account ending in 4471 is", "Capital One is"),
  error: GOOD.replace(" That is incorrect: I paid on March 3, 2026, before the due date, as my bank statement shows. It should show the account as paid on time.", "").replace("reported as 60 days late in March 2026", "on my report").replace("an inaccurate item", "an item"),
  ask: GOOD.replace("Please investigate this item and correct it or remove the late payment.\n", ""),
  enclosures: GOOD.replace("Enclosures: a copy of my bank statement for March 2026, a copy of my driver's license.\n", ""),
};
for (const [id, text] of Object.entries(without)) {
  const r = expectGrade(`without ${id}`, text, "close");
  const missing = r.parts.filter((p) => !p.ok).map((p) => p.id);
  if (missing.join() !== id) fail(`[letter-check] without ${id}: expected only ${id} missing, got ${missing.join(",") || "none"}`);
  if (!r.parts.find((p) => p.id === id).fix) fail(`[letter-check] without ${id}: no fix given`);
}
// Three or more parts missing is "needs work", not "close".
expectGrade("three parts missing", without.ask.replace("Enclosures: a copy of my bank statement for March 2026, a copy of my driver's license.\n", "").replace("12 Oak St\nMemphis, TN 38104\n", ""), "work");

// Each red flag, on its own, makes the grade "needs work".
const flagged = {
  "accurate-item": GOOD.replace("I am writing", "Even though I was late that month, I am writing"),
  "fdcpa-to-bureau": GOOD.replace("Please investigate", "Under 15 U.S.C. 1692g, validate this debt. Please investigate"),
  originals: GOOD.replace("Enclosures: a copy of my bank statement", "I am enclosing the originals of my bank statement").replace(", a copy of my driver's license.", "."),
  "pseudo-legal": GOOD.replace("Sincerely,", "I am a secured party under the UCC.\nSincerely,"),
  "blanket-dispute": GOOD.replace("Please investigate", "All of the negative items on my report are inaccurate. Please investigate"),
};
for (const [id, text] of Object.entries(flagged)) {
  const r = expectGrade(`flag ${id}`, text, "work");
  if (r.flags.map((f) => f.id).join() !== id) fail(`[letter-check] flag ${id}: expected only ${id}, got ${r.flags.map((f) => f.id).join(",")}`);
}
// Owning the account is not admitting the disputed item is accurate (Codex review, #253).
expectGrade("own account, wrong late payment", GOOD.replace("I am writing", "Although this is my account, I am writing"), "ready");
// Only the bureau's address, even a numbered street one, is not the sender's (Codex review, #253).
const recipientOnly = without["name-address"].replace("Experian\nP.O. Box 4500\nAllen, TX 75013", "Experian\n475 Anton Blvd\nCosta Mesa, CA 92626");
if (checkLetter(recipientOnly).parts.find((p) => p.id === "name-address").ok) fail("[letter-check] a letter with only the bureau's street address must be told to add its own");
// The sender's address under the signature still counts.
if (!checkLetter(without["name-address"] + "\n12 Oak St\nMemphis, TN 38104").parts.find((p) => p.id === "name-address").ok) fail("[letter-check] a sender address under the signature must count");
// "copies, not originals" is the advice itself, never a flag.
if (checkLetter(GOOD.replace("Enclosures:", "I am sending copies, not originals. Enclosures:")).flags.length) fail("[letter-check] \"copies, not originals\" must not be flagged");
// A correct citation passes the law line; none is fine and says so.
if (!checkLetter(GOOD.replace("Please investigate", "Under section 611 of the Fair Credit Reporting Act (15 U.S.C. 1681i), please investigate")).law.ok) fail("[letter-check] a correct 1681i citation must pass");
if (!good.law.ok || !good.law.optional) fail("[letter-check] no law cited is fine and marked optional");
// Identity theft without the report gets the tip; with it, none.
const idt = GOOD.replace("That is incorrect:", "This account came from identity theft;");
if (!checkLetter(idt).tips.some((t) => t.id === "identity-theft-report")) fail("[letter-check] identity theft with no report must point to IdentityTheft.gov");
if (checkLetter(idt + "\nEnclosure: my Identity Theft Report").tips.some((t) => t.id === "identity-theft-report")) fail("[letter-check] identity theft with a report attached needs no tip");

// Boundaries: too little text is never graded; exactly MIN_WORDS is.
const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
if (checkLetter("").grade !== "empty" || checkLetter(null).grade !== "empty" || checkLetter(words(MIN_WORDS - 1)).grade !== "empty") fail("[letter-check] fewer than MIN_WORDS words must not be graded");
if (checkLetter(words(MIN_WORDS)).grade !== "work") fail("[letter-check] MIN_WORDS words of nothing must grade as needs work, never ready");
if (checkLetter(GOOD.replace(/\n/g, "\r\n")).grade !== "ready") fail("[letter-check] Windows line endings must grade the same");
if (checkLetter("x ".repeat(100000)).grade !== "work") fail("[letter-check] a huge paste must grade without hanging");

// 3. Promises nothing (R-ADV-13).
const promise = /\b(guarantee|will be removed|will remove|will raise|raise your score|boost|fix your credit|repair your credit|improve your (credit|score)|approved)\b/i;
const allCopy = JSON.stringify([GRADES, checkLetter(TEMPLATE_609), checkLetter(GOOD), ...Object.values(without).map(checkLetter), checkLetter(idt)]) + component + fs.readFileSync("src/pages/dispute-letter-checker.astro", "utf8");
if (promise.test(allCopy)) fail(`[letter-check] the checker promises an outcome (R-ADV-13): ${allCopy.match(promise)[0]}`);
if (!/not a promise of any result/.test(GRADES.ready.summary)) fail("[letter-check] \"Ready to mail\" must say it is not a promise of any result");

// The built page: the self-help line, the one-time kit link at its live price, no recorder.
const out = requireBuildOutput("letter-check");
const file = path.join(out, "dispute-letter-checker", "index.html");
if (!fs.existsSync(file)) fail(`[letter-check] built page missing: ${file}`);
const html = fs.readFileSync(file, "utf8");
const products = readJson("data/products/products.json").products;
const kit = products.find((p) => p.sku === "credit-letter-kit");
if (!kit) fail("[letter-check] no credit-letter-kit product");
if (!html.includes(SELF_HELP)) fail("[letter-check] built page lacks the self-help line word for word");
if (!/href="\/pricing\/#credit-letter-kit"/.test(html)) fail("[letter-check] built page lacks the link to the Credit Letter Kit");
const priceLabel = html.match(/Get DIY credit letters — (\$[\d.]+)/)?.[1];
if (!priceLabel) fail("[letter-check] built page lacks the kit price on its link");
if (!/data-no-session-recording/.test(html) || /data-clarity-loader|clarity\.ms/.test(html)) fail("[letter-check] a session recorder can load on the checker page");
if (!/<textarea\b[^>]*data-letter-text/.test(html)) fail("[letter-check] built page has no letter box");
console.log(`[letter-check] OK fixtures=${2 + 1 + Object.keys(without).length + Object.keys(flagged).length} kit=${priceLabel}`);
