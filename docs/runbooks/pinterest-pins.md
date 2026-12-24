# Pinterest pins: format, gate and the approval hold

How approvalprep.com pins are made, what stops a bad one, and the one command that releases
the redrawn pins once Sequoia approves them.

## What a pin looks like (since 6 Nov 2026)

- The pin shows the useful thing itself: the opening of a sample letter, or 5 to 8 checklist
  lines in large type, on a cream paper look with carbon text and its board's one accent colour
  (`data/pinterest/boards.json` `accent`). Drawn by `scripts/pinterest/paper_layouts.mjs` with the
  bundled OFL fonts in `scripts/pinterest/fonts/`, so it renders the same everywhere.
- Copy per page: `scripts/pinterest/pin_copy.mjs` (searched phrases, headlines, titles, letters,
  checklist). Pins are built by `scripts/pinterest/variants.mjs` `buildPaperVariant`.
- A photo layout (`photo-band`) exists but no photo is in use: the approved brand says no stock
  photos. A photo may only be added to `data/pinterest/photos.json` with a free licence
  (Unsplash free licence, never Unsplash+, Pexels or Pixabay), photographer, link, licence,
  `watermark: false`, and at least 1000 px wide.
- Pins released before 6 Nov keep their old product-box images (`scripts/build_pin_images.mjs`
  legacy layouts). Posted pins are never changed.

## The gate (every refill, every pull request)

`scripts/pinterest/quality.mjs` `pinIssue`, run by `npm run pinterest:refill` before it writes
and by `npm run validate:pinterest-drip` on every pull request. A new pin is refused when it:

- shows the product box (a legacy layout);
- has a sales word or price anywhere: self-service, instant download, one download, kit,
  bundle, truthful, downloadable, `$`;
- has a title with a `| Kit name` ending, a `Save this:` / `Read this first:` opener, or one
  that does not start with a searched phrase;
- links to a kit page without naming a template, or promises a guide and opens a kit page;
- uses a colour other than its board's accent, or text that is cut off or unreadable at 236 px.

The scheduler (`src/lib/pinfeed-core.mjs` `scheduleVariants`) never puts more than 2 pins of
one page in any 7 days. A day where every remaining page is blocked stays empty.

## Pages nothing else links to (since 15 Nov 2026)

Every live search-loop `/questions/` page and every published letter page in
`data/content/demand_coverage_pages.json` or `data/content/seo_recovery_pages.json` that has a
`template` gets one pin, built only from that page's own words (`scripts/pinterest/refill_queue.mjs`
`discoveryPins`, run by `npm run pinterest:refill`):

- a question page shows its own sub-question headings and FAQ questions in the
  `paper-questions` layouts (44 px type, 4 to 8 lines), headlined with its own query or `<h1>`,
  described with its own meta description;
- a letter page shows the opening of its own template (`Re:` line, greeting, first paragraphs,
  stopping before a sentence with a refused word); a form template shows its own field names
  as a checklist.

These pins are dated ahead of the queued repeat pins (`scheduleVariants` `first`), so a page no
pin links to gets one within days, not after the queue drains. A page that cannot make a pin is
named in a `DISCOVERY_PIN_SKIPPED` line. `npm run validate:pinterest-drip` fails when a question
page published 2+ days ago, or a published registry letter page, has no pin, or when
`discoveryPins` builds nothing from a queue without them.

## The approval hold

While `config.APPROVAL.state` in `data/pinterest/queue.json` is `"held"`:

- every unreleased pin sits in `queue.held` with no release date; no feed shows it;
- the daily refill redraws and gates them, holds new question pins too, and adds no batch;
- the refill log prints `HELD_FOR_APPROVAL` with the count.

Sample page for her look: the link in `config.APPROVAL.sample`.

### Release after her yes (one command)

```sh
gh workflow run pinterest-refill.yml -R seq23/approvalprep -f release_held=true
```

The Pinterest Refill workflow runs `npm run pinterest:release-held`: it dates every held pin
from tomorrow (America/Chicago) at `PINS_PER_DAY` with the spread rule, re-runs the gate, ends
the hold, builds, validates and pushes the queue to `main`. The first released pins appear in
the feeds at midnight Central. It stops with `NOTHING_HELD` if there is nothing to release.

## The owner's posting switch (Boss OS)

Both kinds of feed (`functions/pinfeed.xml.js`, `functions/pinfeed/[board].js`) ask
`https://boss.sequoiataylor.com/api/public/posting/approvalprep-pins` on every request
(`src/lib/posting-switch.mjs`). The answer is in the feed's `x-posting-switch` header.

| Header | When | What the feed holds |
|---|---|---|
| `on` | the switch says post | the released pins; after a lifted hold the later pins come out later by the length of the hold |
| `held` | the owner stopped marketing or everything | pins released before the hold, nothing scheduled from it on |
| `unreadable` | no answer in 3 seconds, an error, or another shape | a valid feed with no items |

Nothing already on Pinterest is touched in any of the three. The switch stops no refill, email
or page. It does not replace `config.paused_from`, the repository's own pause below: lifting the
switch leaves that pause in place.

## The pause (`config.paused_from`)

The owner's stop on Pinterest posting. `"paused_from": "YYYY-MM-DD"` (America/Chicago) in
`data/pinterest/queue.json` `config`:

- no drip pin dated on or after that day is in the site feed or any board feed; earlier pins and
  the launch items stay. Nothing already on Pinterest is touched;
- the refill script and `release_held` schedule and write nothing (`PINTEREST_PAUSED_FROM`);
- a value that is not a date releases no drip pin at all;
- the pins that were scheduled wait in `queue.held` with no date. `validate:pinterest-drip`
  fails if any pin keeps a date on or after `paused_from`, so removing the setting releases
  none of them.

The feed follows the deployed queue, so a change takes effect when `release.yml` has deployed it.

### Resume (only when she says social posting is back on)

1. Delete `config.paused_from` in a pull request and merge it. No held pin is released by this.
2. `gh workflow enable pinterest-refill.yml -R seq23/approvalprep`
3. Run the release command above (`release_held=true`). The held pins are dated from tomorrow at
   `PINS_PER_DAY`, so nothing goes out in a burst.

If step 3 is skipped, the daily refill adds a new batch from tomorrow at the same pace and the
held pins stay held.
