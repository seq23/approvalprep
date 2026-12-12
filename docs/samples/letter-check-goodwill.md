# Letter checker sample: goodwill letter (late-payment goodwill asker)

Type: `goodwill`
Grade: `work`

Who wrote it: someone with one 30-day late payment on a card they have paid on time since, asking
the lender to take the late mark off as a courtesy. Hand-made before any code (brief, 11 Dec 2026);
`scripts/validate/letter-check.mjs` reads this file, so the checker must give exactly these marks.

```text
Dana Brooks
215 Cedar Lane
Memphis, TN 38117

December 1, 2026

Chase Card Services
Attn: Customer Care
P.O. Box 15298
Wilmington, DE 19850

Re: Goodwill request

I am writing to ask for a goodwill adjustment on my Chase Freedom card. My payment for April 2025 was 30 days late. That month I was in the hospital after a car accident and missed the due date. I know I owe this, and I take responsibility for the late payment.

Since then my autopay has been on, and I have paid on time every month for 19 months. Before April 2025 I had never missed a payment in six years with Chase.

As a courtesy, would you consider removing the 30-day late payment from April 2025 from my credit reports?

Thank you for considering my request.

Sincerely,
Dana Brooks
```

## Marks it must get

- flag `owes-debt`: quotes "I know I owe this, and I take responsibility for the late payment." Why: it
  says you owe a debt; a goodwill letter is for an account you have paid or brought current, and for an
  old unpaid debt a written admission can restart the time a collector has to sue in some states (CFPB).
  Fix: say where the account stands now ("The account has been current since May 2025") instead.
- part `account`: "Add the account number (the last four digits are enough), as it appears on your
  statement or report."

Nothing else: the reason (hospital, car accident), the on-time record (19 months, six years) and the
ask (goodwill adjustment, as a courtesy) are all there.

Note on the brief's wording: the brief's mark for this line reads "This admits the debt; say what is
wrong instead". That is right for a dispute letter (the dispute sample's `accurate-item` flag says it),
but a goodwill letter says nothing is wrong, so its fix is "say where the account stands now".
