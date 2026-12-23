// Safety wording: an old-debt warning must never read as "do not write yet" when a
// collector's 30-day dispute window is running, and must say a lawsuit needs an answer.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { checkLetter } from "../../src/lib/letterCheckCore.mjs";

const read = (p) => JSON.parse(fs.readFileSync(new URL(`../../${p}`, import.meta.url), "utf8"));
const SUED = "what-should-i-do-if-im-sued-by-a-debt-collector-or-creditor-en-334";
const AID = "usa.gov/legal-aid";

test("each old-debt section keeps the 30-day dispute, the lawsuit answer and a place to get help", () => {
  const pages = read("data/content/answer_sections.json").pages;
  const found = Object.entries(pages).flatMap(([route, list]) =>
    list.filter((s) => s.id === "old-debt-warning").map((s) => [route, s]));
  assert.ok(found.length >= 3, "expected the old-debt sections");
  for (const [route, s] of found) {
    const text = s.items.join(" ");
    assert.match(text, /dispute in writing within 30 days/, route);
    assert.match(text, /sued, respond by the date on the court papers/, route);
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
  assert.match(old.answer, /If you are sued, respond by the date/);
  assert.ok(page.sources.some((x) => x.url.includes(SUED)));
  assert.ok(page.sources.some((x) => x.url.includes(AID)));
});

test("the checker's settlement tip warns that paying can restart an old debt", () => {
  const letter = "Equifax, I dispute account 1234 on my report because it is wrong. I will pay this balance if you delete the item from my file within thirty days of this letter.";
  const flag = checkLetter(letter, "dispute").flags.find((f) => f.id === "pay-for-delete");
  assert.ok(flag, "pay-for-delete flag did not fire");
  assert.match(flag.fix, /can restart the time a collector has to sue/);
});
