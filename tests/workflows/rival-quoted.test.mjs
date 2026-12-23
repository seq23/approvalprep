import test from "node:test";
import assert from "node:assert/strict";
import { checkAll } from "../../scripts/validate/rival-promo-pages.mjs";

// Companies quoted on the cost page have no promo page of their own, so their read date is checked here.
const today = Date.parse("2026-12-22");
const run = (quoted) => checkAll({ pages: [], read: () => null, kit: "$1", todayMs: today, cfpbAmounts: [], quoted });
const entry = (readDateIso) => [{ rival: "Sky Blue Credit", readDate: readDateIso, readDateIso }];

test("a company read within 60 days passes", () => {
  assert.deepEqual(run(entry("2026-12-22")), []);
  assert.deepEqual(run(entry("2026-10-23")), []);
});

test("a company read 61 days ago, in the future or with no date fails", () => {
  for (const iso of ["2026-10-22", "2026-12-23", undefined]) assert.match(run(entry(iso))[0] ?? "", /days ago/, String(iso));
});

test("no quoted companies at all fails", () => {
  for (const quoted of [undefined, []]) assert.match(run(quoted)[0] ?? "", /no quoted companies/);
});
