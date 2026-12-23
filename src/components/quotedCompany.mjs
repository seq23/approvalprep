// A company quoted on the cost page (data/content/rival_promo_pages.json, `quoted`). The page and
// scripts/validate/rival-promo-pages.mjs both read the age from here. A date passing never fails the
// build: the validator warns ahead, and the page drops the dated price once the limit is past.
export const MAX_AGE_DAYS = 60;
export const WARN_AHEAD_DAYS = 30;
export const QUOTED_PAGE = "/questions/how-much-does-credit-repair-cost/";

export const ageInDays = (q, todayMs) => Math.floor((todayMs - Date.parse(q.readDateIso)) / 86400000);

export function isFresh(q, todayMs) {
  const age = ageInDays(q, todayMs);
  return age >= 0 && age <= MAX_AGE_DAYS;
}

export function quotedAnswer(q, todayMs) {
  const lead = `It can be worth it only if you would rather pay a company every month than send the dispute yourself, which is free apart from postage. No company can remove accurate information.`;
  const dated = isFresh(q, todayMs)
    ? `${q.sourceLabel}, read on ${q.readDate}, listed plans for one person at ${q.plans.join(", ")} a month, and for a couple at ${q.couplePlans.join(", ")}. It offers a ${q.refundDays}-day refund and says this does not promise a particular result.`
    : `Check ${q.rival}'s current prices and refund terms on its own website before you decide.`;
  return `${lead} ${dated} ApprovalPrep is not affiliated with ${q.rival}.`;
}
