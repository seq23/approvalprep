#!/usr/bin/env node
// The free letter checker (/dispute-letter-checker; dispute, goodwill, letter of explanation): behaviour, not wording.
//  1. It stays $0 and browser-only: no network call, storage, upload, model or <form> in its code,
//     and the built page carries no session recorder (so "nothing you paste leaves this page" is true).
//  2. The grade is right on real letters of each type: a complete letter is "ready", each missing part
//     is named with its fix, and each known bad line is flagged, quoted back with a fix. The hand-made
//     samples in docs/samples/letter-check-*.md get exactly the marks they list. Too little text is never graded.
//  3. It promises nothing (R-ADV-13), shows the self-help line word for word, and links the
//     one-time Credit Letter Kit at its live price.
import fs from "node:fs";
import path from "node:path";
import { fail, readJson, requireBuildOutput } from "./_common.mjs";
import { letterCheckerProblems } from "../ops/letter-checker-live.mjs";
import { checkLetter, MIN_WORDS, SELF_HELP_LINE, GRADES, LETTER_TYPES } from "../../src/lib/letterCheckCore.mjs";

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

November 10, 2026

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

const expectGrade = (name, text, grade, type = "dispute") => { const r = checkLetter(text, type); if (r.grade !== grade) fail(`[letter-check] ${name}: expected "${grade}", got "${r.grade}" (missing: ${r.parts.filter((p) => !p.ok).map((p) => p.id).join(",") || "none"}; flags: ${r.flags.map((f) => f.id).join(",") || "none"})`); return r; };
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
  date: GOOD.replace("November 10, 2026\n\n", ""),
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
// Admitting the debt in a dispute is the accurate-item flag, quoted back with its fix.
const owes = expectGrade("dispute admits the debt", GOOD.replace("I am writing", "I know I owe this. I am writing"), "work");
if (owes.flags[0]?.id !== "accurate-item" || owes.flags[0].quote !== "I know I owe this.") fail(`[letter-check] dispute admits the debt: expected accurate-item quoting the line, got ${JSON.stringify(owes.flags)}`);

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

// Goodwill and letter of explanation: a clean letter of each type is ready and quiet.
const GOODWILL = `Dana Brooks
215 Cedar Lane
Memphis, TN 38117

December 1, 2026

Chase Card Services
Attn: Customer Care
P.O. Box 15298
Wilmington, DE 19850

Re: Goodwill request, Chase Freedom account ending in 9012

I am writing to ask for a goodwill adjustment on my Chase Freedom account ending in 9012. My payment for April 2025 was 30 days late. That month I was in the hospital after a car accident and missed the due date. I take responsibility for the late payment.

Since then my autopay has been on, and I have paid on time every month for 19 months. Before April 2025 I had never missed a payment in six years with Chase.

As a courtesy, would you consider removing the 30-day late payment from April 2025 from my credit reports?

Thank you for considering my request.

Sincerely,
Dana Brooks`;
const LOE = `Alicia Gomez
88 Pine Road, Apt 4
Columbus, OH 43215

December 1, 2026

Leasing Office, Maple Court Apartments

Re: Letter of explanation for my rental application

My credit report shows a medical collection from Riverside Hospital, reported in August 2024. It happened because I had emergency surgery in July 2024 while I was between insurance plans, and the bill went to collections before I knew the amount.

I paid the collection in full in March 2025. Since then I have paid every bill on time, including my rent for the last 20 months.

Enclosed are a copy of the paid-in-full letter and my last three pay stubs.

Sincerely,
Alicia Gomez`;
const clean = { goodwill: GOODWILL, loe: LOE };
for (const [type, text] of Object.entries(clean)) {
  const r = expectGrade(`clean ${type}`, text, "ready", type);
  if (r.flags.length || r.tone.length || r.tips.length || r.law) fail(`[letter-check] clean ${type}: must carry no flags, tone, tips or law line (got ${[...r.flags, ...r.tone, ...r.tips].map((x) => x.id).join(",")})`);
  if (!/not a promise of any result/.test(r.summary)) fail(`[letter-check] clean ${type}: "Ready to mail" must say it is not a promise of any result`);
}
// A goodwill letter is not graded as a dispute: the type changes what a letter needs.
if (checkLetter(GOODWILL, "dispute").grade === "ready") fail("[letter-check] a goodwill letter checked as a dispute must not be ready");
// An unknown type is read as a dispute, never as a type with fewer checks.
if (checkLetter(GOOD, "x").type !== "dispute" || checkLetter(GOOD, "__proto__").type !== "dispute") fail("[letter-check] an unknown letter type must be read as a dispute");
// Saying you were late is the honest core of a goodwill letter, never a flag.
if (checkLetter(GOODWILL.replace("I take responsibility", "I know I was late, and I take responsibility"), "goodwill").flags.length) fail("[letter-check] goodwill: admitting the late payment must not be flagged");

// Each part of a goodwill letter and a letter of explanation, removed alone, is named with its fix.
const withoutTyped = {
  goodwill: {
    "name-address": GOODWILL.replace("215 Cedar Lane\nMemphis, TN 38117\n", ""),
    date: GOODWILL.replace("December 1, 2026\n\n", ""),
    account: GOODWILL.replace(", Chase Freedom account ending in 9012", "").replace("my Chase Freedom account ending in 9012", "my Chase Freedom card"),
    reason: GOODWILL.replace(" That month I was in the hospital after a car accident and missed the due date.", ""),
    record: GOODWILL.replace("Since then my autopay has been on, and I have paid on time every month for 19 months. Before April 2025 I had never missed a payment in six years with Chase.\n\n", "Since then my autopay has been on.\n\n"),
    ask: GOODWILL.replace("I am writing to ask for a goodwill adjustment on my", "I am writing about my").replace("As a courtesy, would you consider removing the 30-day late payment from April 2025 from my credit reports?\n\n", ""),
  },
  loe: {
    "name-address": LOE.replace("88 Pine Road, Apt 4\nColumbus, OH 43215\n", ""),
    date: LOE.replace("December 1, 2026\n\n", ""),
    dates: LOE.replace(", reported in August 2024", "").replace(" in July 2024", "").replace(" in March 2025", ""),
    explanation: LOE.replace("It happened because I had emergency surgery in July 2024 while I was between insurance plans, and the bill went to collections before I knew the amount.", "It was a hard time.").replace("a medical collection from Riverside Hospital", "a collection from Riverside"),
    now: LOE.replace("I paid the collection in full in March 2025. Since then I have paid every bill on time, including my rent for the last 20 months.\n\n", ""),
  },
};
for (const [type, cases] of Object.entries(withoutTyped)) {
  for (const [id, text] of Object.entries(cases)) {
    const r = expectGrade(`${type} without ${id}`, text, "close", type);
    const missing = r.parts.filter((p) => !p.ok).map((p) => p.id);
    if (missing.join() !== id) fail(`[letter-check] ${type} without ${id}: expected only ${id} missing, got ${missing.join(",") || "none"}`);
    if (!r.parts.find((p) => p.id === id).fix) fail(`[letter-check] ${type} without ${id}: no fix given`);
  }
}

// The new red flags, each on its own, in each type it applies to: quoted back word for word, with why and a fix.
const flaggedTyped = [
  ["dispute", "pay-for-delete", GOOD.replace("Please investigate", "I will pay the balance if you delete this account. Please investigate"), "I will pay the balance if you delete this account."],
  ["goodwill", "pay-for-delete", GOODWILL.replace("Thank you for", "I will pay a fee if you remove the late payment. Thank you for"), "I will pay a fee if you remove the late payment."],
  ["goodwill", "owes-debt", GOODWILL.replace("I take responsibility", "I know I owe this, and I take responsibility"), "I know I owe this, and I take responsibility for the late payment."],
  ["dispute", "score-ask", GOOD.replace("Please investigate", "I need my credit score raised. Please investigate"), "I need my credit score raised."],
  ["goodwill", "score-ask", GOODWILL.replace("Thank you for", "This would bring my score back up. Thank you for"), "This would bring my score back up."],
  ["loe", "score-ask", LOE.replace("Sincerely,", "Please help me fix my credit score.\nSincerely,"), "Please help me fix my credit score."],
  ["loe", "originals", LOE.replace("Enclosed are a copy of the paid-in-full letter", "I am attaching the original paid-in-full letter"), "I am attaching the original paid-in-full letter and my last three pay stubs."],
];
for (const [type, id, text, quote] of flaggedTyped) {
  const r = expectGrade(`${type} flag ${id}`, text, "work", type);
  if (r.flags.map((f) => f.id).join() !== id) fail(`[letter-check] ${type} flag ${id}: expected only ${id}, got ${r.flags.map((f) => f.id).join(",")}`);
  const f = r.flags[0];
  if (f.quote !== quote || !text.includes(f.quote)) fail(`[letter-check] ${type} flag ${id}: must quote the line "${quote}", got "${f.quote}"`);
  if (!f.note || !f.fix) fail(`[letter-check] ${type} flag ${id}: needs a why and a fix`);
}
// Every flag on the 609 template quotes a line from the letter itself.
for (const f of bad.flags) if (!f.quote || !TEMPLATE_609.includes(f.quote) || !f.fix) fail(`[letter-check] 609 template: flag ${f.id} must quote its line and give a fix`);
if (!bad.tone.some((t) => t.id === "demands" && t.quote && TEMPLATE_609.includes(t.quote))) fail("[letter-check] 609 template: \"I demand\" must get the demands note, quoted");
// Debt admission is a goodwill/dispute check; a letter of explanation may describe a debt plainly.
if (checkLetter(LOE.replace("I paid the collection in full", "I know I owed it, and I paid the collection in full"), "loe").flags.length) fail("[letter-check] loe: describing a debt that was owed must not be flagged");
// Goodwill too long reads as a warning at its own, shorter bound; a dispute of the same length does not.
const padded = (t) => t.replace("Sincerely,", `${"I value this account. ".repeat(80)}\nSincerely,`); // about 320 more words
if (!checkLetter(padded(GOODWILL), "goodwill").tone.some((t) => t.id === "too-long")) fail("[letter-check] goodwill over 450 words must get the too-long note");
if (checkLetter(padded(GOOD), "dispute").tone.some((t) => t.id === "too-long")) fail("[letter-check] a dispute under 700 words must not get the too-long note");

// The hand-made samples (docs/samples/letter-check-*.md, one per letter type) get exactly their marks.
const sampleDir = "docs/samples";
const samples = fs.readdirSync(sampleDir).filter((f) => /^letter-check-.+\.md$/.test(f));
const sampleTypes = new Set();
for (const f of samples) {
  const md = fs.readFileSync(path.join(sampleDir, f), "utf8");
  const type = md.match(/^Type: `(\w+)`/m)?.[1];
  const grade = md.match(/^Grade: `(\w+)`/m)?.[1];
  const letter = md.match(/```text\n([\s\S]*?)```/)?.[1];
  const marks = [...(md.split("## Marks it must get")[1] || "").matchAll(/^- (part|flag|tip) `([\w-]+)`/gm)].map((m) => `${m[1]}:${m[2]}`).sort();
  if (!LETTER_TYPES[type] || !grade || !letter || !marks.length) fail(`[letter-check] sample ${f}: needs Type, Grade, a text block and marks`);
  sampleTypes.add(type);
  const r = expectGrade(`sample ${f}`, letter, grade, type);
  const got = [...r.parts.filter((p) => !p.ok).map((p) => `part:${p.id}`), ...r.flags.map((x) => `flag:${x.id}`), ...r.tips.map((x) => `tip:${x.id}`)].sort();
  if (got.join() !== marks.join()) fail(`[letter-check] sample ${f}: expected marks ${marks.join(", ")}, got ${got.join(", ") || "none"}`);
}
for (const type of Object.keys(LETTER_TYPES)) if (!sampleTypes.has(type)) fail(`[letter-check] no hand-made sample for letter type ${type} in ${sampleDir}`);

// Boundaries: too little text is never graded; exactly MIN_WORDS is.
const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
if (checkLetter("").grade !== "empty" || checkLetter(null).grade !== "empty" || checkLetter(words(MIN_WORDS - 1)).grade !== "empty") fail("[letter-check] fewer than MIN_WORDS words must not be graded");
if (checkLetter(words(MIN_WORDS)).grade !== "work") fail("[letter-check] MIN_WORDS words of nothing must grade as needs work, never ready");
if (checkLetter(GOOD.replace(/\n/g, "\r\n")).grade !== "ready") fail("[letter-check] Windows line endings must grade the same");
if (checkLetter("x ".repeat(100000)).grade !== "work") fail("[letter-check] a huge paste must grade without hanging");

// 3. Promises nothing (R-ADV-13).
const promise = /\b(guarantee|will be removed|will remove|will raise|raise your score|boost|fix your credit|repair your credit|improve your (credit|score)|approved)\b/i;
// The reader's own quoted words are theirs, not our copy: they are left out of this scan.
const ours = (r) => ({ ...r, flags: r.flags.map(({ quote, ...f }) => f), tone: r.tone.map(({ quote, ...t }) => t) });
const typedResults = [...flaggedTyped.map(([type, , text]) => checkLetter(text, type)), ...Object.entries(withoutTyped).flatMap(([type, cases]) => Object.values(cases).map((t) => checkLetter(t, type))), checkLetter(GOODWILL, "goodwill"), checkLetter(LOE, "loe")];
const allCopy = JSON.stringify([GRADES, LETTER_TYPES, ...[checkLetter(TEMPLATE_609), checkLetter(GOOD), ...Object.values(without).map((t) => checkLetter(t)), checkLetter(idt), ...typedResults].map(ours)]) + component + fs.readFileSync("src/pages/dispute-letter-checker.astro", "utf8");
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
for (const type of Object.keys(LETTER_TYPES)) if (!new RegExp(`<input[^>]*value="${type}"[^>]*data-letter-type|<input[^>]*data-letter-type[^>]*value="${type}"`).test(html)) fail(`[letter-check] built page has no choice for letter type ${type}`);
// The live check reads the served page with letterCheckerProblems: the built page is clean, and it goes red on a missing type.
{
  const live = letterCheckerProblems(html);
  if (live.length) fail(`[letter-check] the live-page reader flags the built page: ${live.join("; ")}`);
  const oneLine = html.replace(/\n/g, " ");
  if (letterCheckerProblems(oneLine).length) fail("[letter-check] the live-page reader must not depend on line breaks (the served page is one line)");
  for (const type of Object.keys(LETTER_TYPES)) {
    const cut = oneLine.replace(new RegExp(`<input[^>]*value="${type}"[^>]*>`), "");
    if (!letterCheckerProblems(cut).some((p) => p.includes(`letter type ${type}`))) fail(`[letter-check] the live-page reader stays green with the ${type} choice missing`);
  }
  if (!letterCheckerProblems("").length || !letterCheckerProblems(oneLine, []).length) fail("[letter-check] the live-page reader passes an empty page or an empty type list");
  const live2 = fs.readFileSync("scripts/ops/post-deploy-live-check.mjs", "utf8");
  if (!live2.includes("letterCheckerProblems(html)") || !live2.includes("/dispute-letter-checker/")) fail("[letter-check] post-deploy-live-check does not run the letter-type check on the live page");
}
const loe = products.find((p) => p.sku === "letter-of-explanation");
if (!loe || !/href="\/pricing\/#letter-of-explanation"/.test(html)) fail("[letter-check] built page lacks the Letter of Explanation Kit link for explanation letters");
const typedCount = Object.values(withoutTyped).reduce((n, c) => n + Object.keys(c).length, 0) + flaggedTyped.length + 2;
console.log(`[letter-check] OK fixtures=${2 + 1 + Object.keys(without).length + Object.keys(flagged).length + typedCount} samples=${samples.length} types=${[...sampleTypes].join(",")} kit=${priceLabel}`);
