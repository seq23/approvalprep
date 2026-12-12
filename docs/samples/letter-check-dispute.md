# Letter checker sample: dispute letter (denied card applicant)

Type: `dispute`
Grade: `work`

Who wrote it: someone just turned down for a credit card because of a late payment they say they
paid on time, writing to the bureau. Hand-made before any code (brief, 11 Dec 2026);
`scripts/validate/letter-check.mjs` reads this file, so the checker must give exactly these marks.

```text
Jordan Lee
12 Oak St
Memphis, TN 38104
Date of birth: April 2, 1990. Social Security number: 123-45-6789.

Experian
P.O. Box 4500
Allen, TX 75013

Re: Dispute of an inaccurate item on my credit report

I was denied a Discover card last week because of this item. The Capital One account ending in 4471 is reported as 60 days late in March 2026. That is incorrect: I paid on March 3, 2026, before the due date, as my bank statement shows. It should show the account as paid on time.

Please investigate this item and correct it so my credit score goes back up.

Enclosures: a copy of my bank statement for March 2026, a copy of my driver's license.

Sincerely,
Jordan Lee
```

## Marks it must get

- part `date`: no date on the letter. Fix: put the date you mail it under your address; keep a copy.
- flag `score-ask`: quotes "Please investigate this item and correct it so my credit score goes back up."
  Why: a bureau corrects what is reported; it does not set your score. Fix: ask for the item to be
  investigated and corrected, and leave the score out.
- tip `denied-free-report`: the denial notice names the bureau the lender used, and a free copy of that
  report can be asked for within 60 days (15 U.S.C. § 1681j(b)).

Nothing else: name and address, file details, the account, what is wrong, the ask and the enclosures
are all there.
