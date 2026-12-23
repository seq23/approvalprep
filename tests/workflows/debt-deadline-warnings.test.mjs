// Safety wording: an old-debt warning must never read as "do not write yet" when a
// collector's 30-day dispute window is running, and must say a lawsuit needs an answer.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { checkLetter } from "../../src/lib/letterCheckCore.mjs";

const read = (p) => JSON.parse(fs.readFileSync(new URL(`../../${p}`, import.meta.url), "utf8"));
const SUED = "what-should-i-do-if-im-sued-by-a-debt-collector-or-creditor-en-334";
const AID = "usa.gov/legal-aid";

// A lawsuit is answered in writing by its deadline: "respond or show up" can lose by default.
function assertSuedAdvice(text, where) {
  assert.match(text, /sued, file your answer by the deadline on the court papers \(some give a number of days from when you were served instead of a date\)/, where);
  assert.match(text, /also go to any hearing/, where);
  assert.match(text, /deadline has passed, the collector may ask for a default judgment: contact the court or a legal aid office right away/, where);
  assert.doesNotMatch(text, /or show up|by the date on the court papers|before you pay or write/i, where);
}

test("each old-debt section keeps the 30-day dispute, the lawsuit answer and a place to get help", () => {
  const pages = read("data/content/answer_sections.json").pages;
  const found = Object.entries(pages).flatMap(([route, list]) =>
    list.filter((s) => s.id === "old-debt-warning").map((s) => [route, s]));
  assert.ok(found.length >= 3, "expected the old-debt sections");
  for (const [route, s] of found) {
    const text = s.items.join(" ");
    assert.match(text, /dispute in writing within 30 days/, route);
    assertSuedAdvice(text, route);
    assert.doesNotMatch(text, /before you send anything/, route);
    assert.ok(s.sources.some((x) => x.url.includes(SUED)), `${route}: lawsuit source`);
    assert.ok(s.sources.some((x) => x.url.includes(AID)), `${route}: legal aid link`);
  }
});

test("the debt validation page says to send the dispute, apart from the payment warning", () => {
  const page = read("data/content/demand_coverage_pages.json").pages.find((p) => p.id === "debt-validation-letter");
  assert.ok(page, "debt validation page not found");
  assert.ok(page.keyFacts.some((f) => f.startsWith("Send a written dispute within the 30 days.")));
  assert.ok(!page.keyFacts.join(" ").includes("put it in writing"));
  const old = page.faq.find((f) => /old debt/.test(f.question));
  assertSuedAdvice(old.answer, "debt validation");
  assert.ok(page.sources.some((x) => x.url.includes(SUED)));
  assert.ok(page.sources.some((x) => x.url.includes(AID)));
});

test("no page heading says to wait before writing, and the dispute section leads to the next page", () => {
  const sections = Object.values(read("data/content/answer_sections.json").pages).flat();
  assert.ok(sections.every((s) => !/before you pay or write/i.test(s.title)));
  const after = sections.find((s) => s.id === "after-you-dispute");
  assert.equal(after?.link?.href, "/the-bureau-answered");
  const template = fs.readFileSync(new URL("../../src/pages/[...slug].astro", import.meta.url), "utf8");
  assert.match(template, /section\.link && <p><a href=\{internalHref\(section\.link\.href\)\}/);
});

test("the checker's settlement tip warns that paying can restart an old debt", () => {
  const letter = "Equifax, I dispute account 1234 on my report because it is wrong. I will pay this balance if you delete the item from my file within thirty days of this letter.";
  const flag = checkLetter(letter, "dispute").flags.find((f) => f.id === "pay-for-delete");
  assert.ok(flag, "pay-for-delete flag did not fire");
  assert.match(flag.fix, /can restart the time a collector has to sue/);
});
