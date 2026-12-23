import test from "node:test";
import assert from "node:assert/strict";
import { checkAll, quotedWarnings } from "../../scripts/validate/rival-promo-pages.mjs";
import { quotedAnswer } from "../../src/components/quotedCompany.mjs";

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
