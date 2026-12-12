# Letter checker sample: letter of explanation (denied renter)

Type: `loe`
Grade: `close`

Who wrote it: someone turned down for an apartment because of a collection, writing to the leasing
office. Hand-made before any code (brief, 11 Dec 2026); `scripts/validate/letter-check.mjs` reads this
file, so the checker must give exactly these marks.

```text
Marcus Hill
301 Birch Street
Memphis, TN 38111

December 2, 2026

Leasing Office, Oak Grove Apartments

Re: My rental application

I was turned down for the apartment because of a collection on my credit report. I had some problems back then, but everything is paid now and I am in a much better place. I would be a good tenant and I hope you will look at my application again.

Sincerely,
Marcus Hill
```

## Marks it must get

- part `dates`: no month and year for what happened. Fix: say when it happened and when it was
  settled ("The collection was reported in August 2024 and paid in full in March 2025").
- part `explanation`: "some problems" does not say what happened. Fix: name the event in one or two
  plain sentences (a job loss, a medical bill, a move) and why it led to the item.
- tip `renter-proof`: a landlord can check proof: enclose the paid-in-full letter and recent pay stubs
  or rent receipts.

Nothing else: name and address, the date and where things stand now ("everything is paid now") are there.
