import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkAll, quotedWarnings } from "../../scripts/validate/rival-promo-pages.mjs";
import { quotedAnswer } from "../../src/components/quotedCompany.mjs";
import { isRivalQuote, sweepKitPrices } from "../../scripts/validate/_kit_price_surfaces.mjs";

// Companies quoted on the cost page have no promo page of their own, so their read date is handled here.
const today = Date.parse("2026-12-22");
const run = (quoted) => checkAll({ pages: [], read: () => null, kit: "$1", todayMs: today, cfpbAmounts: [], quoted });
const entry = (readDateIso) => [{ rival: "Sky Blue Credit", readDate: readDateIso, readDateIso }];

const sky = (readDateIso) => ({ ...entry(readDateIso)[0], sourceLabel: "Its site", plans: ["$79"], couplePlans: ["$119"], refundDays: 90 });
const at = (iso) => Date.parse(`${iso}T12:00:00Z`);

test("a date passing never fails the build", () => {
  for (const iso of ["2026-12-22", "2026-10-23", "2025-01-01"]) assert.deepEqual(run(entry(iso)), [], iso);
});

test("a read date in the future or missing fails", () => {
  for (const iso of ["2026-12-23", undefined]) assert.match(run(entry(iso))[0] ?? "", /missing or in the future/, String(iso));
});

test("it warns from 30 days ahead and names the page", () => {
  const warn = (day) => quotedWarnings([sky("2026-12-22")], at(day));
  assert.deepEqual(warn("2027-01-20"), []);
  assert.match(warn("2027-01-21")[0], /^\/questions\/how-much-does-credit-repair-cost\/: .*hidden in 31 day/);
  assert.match(warn("2027-02-20")[0], /hidden in 1 day/);
  assert.match(warn("2027-02-21")[0], /now hidden/);
});

test("the dated price shows through day 60 and is hidden after it", () => {
  const q = sky("2026-12-22");
  assert.match(quotedAnswer(q, at("2027-02-20")), /^It can be worth it only if .*\$79 a month.*90-day refund/);
  const late = quotedAnswer(q, at("2027-02-21"));
  assert.doesNotMatch(late, /\$|90-day|2026/);
  assert.match(late, /current prices and refund terms on its own website/);
});

test("no quoted companies at all fails", () => {
  for (const quoted of [undefined, []]) assert.match(run(quoted)[0] ?? "", /no quoted companies/);
});

test("a rival's sourced price may equal ours in the rival data, and nothing else may", () => {
  const data = { pages: [{ sources: [{ amounts: ["$29", "$19"] }] }], sitePages: [] };
  const file = "data/content/rival_promo_pages.json";
  const quoted = (over) => isRivalQuote({ file, slug: null, n: 29, ...over }, data, 19);
  assert.equal(quoted({}), true);
  assert.equal(quoted({ n: 39 }), false, "an amount no source lists");
  assert.equal(quoted({ n: 19 }), false, "our own kit price on these pages");
  assert.equal(quoted({ slug: "credit-letter-kit" }), false, "a price that names a kit of ours");
  assert.equal(quoted({ file: "src/pages/pricing.astro" }), false, "any other file");
});

test("the price sweep skips a rival's sourced price in the rival data and still catches one elsewhere", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rival-sweep-"));
  const write = (name) => {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '"Their own toolkit kit is $29 and the plan is $99, beside our kit."');
    return file;
  };
  const rival = { data: { pages: [{ sources: [{ amounts: ["$29", "$99"] }] }] }, ownPrice: 19 };
  const seed = [{ slug: "credit-letter-kit", name: "Credit Letter Kit", priceCents: 1900 }, { slug: "budget-kit", name: "Budget Kit", priceCents: 2900 }];
  const inData = sweepKitPrices(seed, [write("data/content/rival_promo_pages.json")], rival);
  assert.deepEqual([inData.problems, inData.mentions], [[], []]);
  const elsewhere = sweepKitPrices(seed, [write("src/copy.json")], rival);
  assert.deepEqual([elsewhere.problems.length, elsewhere.mentions.map((m) => m.n)], [1, [29]]);
  fs.rmSync(dir, { recursive: true });
});
