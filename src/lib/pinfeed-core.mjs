// Pinterest feed core: pure functions only (no node:fs), so the same code runs in
// the Astro build (src/pages/pinfeed.xml.ts), the request-time Pages Function
// (functions/pinfeed.xml.js), the refill script and the validators.
//
// Two sources:
//   data/pinterest/pinfeed.json - the 11 launch items (16 Oct 2026), unchanged.
//   data/pinterest/queue.json   - the daily drip: per-page pin VARIANTS, each with
//                                 its own releaseDate (YYYY-MM-DD, America/Chicago).
// The feed shows the launch items plus every variant whose releaseDate <= today in
// America/Chicago, newest first, at most config.MAX_FEED_ITEMS.

export const SITE = "https://approvalprep.com";
export const FEED_PATH = "/pinfeed.xml";
export const PIN_WIDTH = 1000;
export const PIN_HEIGHT = 1500;
export const TIMEZONE = "America/Chicago";
// A drip item's pubDate: its release day at 11:00 UTC (~06:00 CT).
export const RELEASE_HOUR_UTC = 11;

export const pinImagePath = (slugOrId) => `/pins/${slugOrId}.png`;
export const previewImagePath = (sku) => `/assets/products/${sku}.png`;

const esc = (v) => String(v).replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c]));

/** YYYY-MM-DD of `now` in America/Chicago. */
export function chicagoDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDays(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const variantPubDate = (releaseDate) => `${releaseDate}T${String(RELEASE_HOUR_UTC).padStart(2, "0")}:00:00Z`;

export function itemLink(feed, item) {
  return `${SITE}${item.path}?${feed.utm}`;
}

export function variantLink(feed, v) {
  return `${SITE}${v.path}?${feed.utm}&utm_content=${encodeURIComponent(v.id)}`;
}

/**
 * Is this drip pin out on `today`? Its date has come (`outOn` when a lifted hold of the posting
 * switch moved it later, src/lib/posting-switch.mjs), and it is not dated on or after
 * queue.config.paused_from (YYYY-MM-DD, America/Chicago), the owner's Pinterest pause.
 * A paused_from that is not a date releases nothing. Resume: docs/runbooks/pinterest-pins.md.
 */
export function isReleased(v, queue, today) {
  if (!((v.outOn ?? v.releaseDate) <= today)) return false;
  const from = queue?.config?.paused_from;
  if (!from) return true;
  return /^\d{4}-\d{2}-\d{2}$/.test(from) && v.releaseDate < from;
}

/** Normalised feed entries (launch + released variants) due at `now`, newest first. */
export function dueEntries(feed, queue, now = new Date()) {
  const today = chicagoDate(now);
  const max = Number(queue?.config?.MAX_FEED_ITEMS ?? 50);
  const launch = (feed.items || []).map((i) => ({
    guid: `approvalprep-pin-${i.slug}`, title: i.title, description: i.description,
    link: itemLink(feed, i), image: `${SITE}${pinImagePath(i.slug)}`, pubDate: i.pubDate,
  }));
  const drip = (queue?.items || []).filter((v) => isReleased(v, queue, today)).map((v) => ({
    guid: `approvalprep-pin-${v.id}`, title: v.title, description: v.description,
    link: variantLink(feed, v), image: `${SITE}${pinImagePath(v.id)}`, pubDate: variantPubDate(v.outOn ?? v.releaseDate),
  }));
  return [...drip, ...launch]
    .sort((a, b) => Date.parse(b.pubDate) - Date.parse(a.pubDate) || (a.guid < b.guid ? -1 : 1))
    .slice(0, max);
}

export function renderEntries(feed, entries) {
  const items = entries.map((e) => `<item><title>${esc(e.title)}</title><link>${esc(e.link)}</link><guid isPermaLink="false">${esc(e.guid)}</guid><pubDate>${new Date(e.pubDate).toUTCString()}</pubDate><description>${esc(e.description)}</description><enclosure url="${esc(e.image)}" length="0" type="image/png"/><media:content url="${esc(e.image)}" medium="image" type="image/png" width="${PIN_WIDTH}" height="${PIN_HEIGHT}"/></item>`).join("");
  const latest = entries.map((e) => Date.parse(e.pubDate)).reduce((a, b) => Math.max(a, b), 0);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${esc(feed.channel.title)}</title><link>${SITE}/</link><description>${esc(feed.channel.description)}</description><language>en-us</language><lastBuildDate>${new Date(latest).toUTCString()}</lastBuildDate><atom:link href="${SITE}${FEED_PATH}" rel="self" type="application/rss+xml"/>${items}</channel></rss>\n`;
}

/** The whole feed as served at `now`. */
export function renderFeedAt(feed, queue, now = new Date()) {
  return renderEntries(feed, dueEntries(feed, queue, now));
}

/** Unreleased variants at `now` (releaseDate > today, America/Chicago). */
export function unreleasedCount(queue, now = new Date()) {
  const today = chicagoDate(now);
  return (queue?.items || []).filter((v) => v.releaseDate > today).length;
}

export function needsRefill(queue, now = new Date()) {
  return unreleasedCount(queue, now) < Number(queue?.config?.REFILL_THRESHOLD ?? 14);
}

/**
 * Release dates for `variants` (each with .slug), PINS_PER_DAY a day starting at
 * `startDate`, never the same page on two consecutive days and never twice in a
 * day. `prevDaySlugs` are the pages released on the day before startDate. Greedy:
 * each day takes the pages with the most variants left, skipping yesterday's.
 * Returns a new array in release order.
 */
// Spread rule (6 Nov 2026 Pinterest review: one page had up to 9 queued pins and the 609 letter
// ran again and again): at most SPREAD_MAX pins of one page in any SPREAD_DAYS-day window.
export const SPREAD_MAX = 2;
export const SPREAD_DAYS = 7;
// first: slugs placed ahead of every other page whenever they can be (a page with no live pin
// yet, refill_queue.mjs discoveryPins), so a page nothing links to is not queued behind repeats.
export function scheduleVariants(variants, { startDate, perDay = 1, prevDaySlugs = [], history = [], first = new Set() }) {
  const byPage = new Map();
  for (const v of variants) {
    if (!byPage.has(v.slug)) byPage.set(v.slug, []);
    byPage.get(v.slug).push(v);
  }
  const order = [...byPage.keys()];
  const out = [];
  let yesterday = new Set(prevDaySlugs);
  let day = startDate;
  // history: pins already dated (slug + releaseDate) that count toward the spread window.
  const placed = history.map((v) => ({ slug: v.slug, releaseDate: v.releaseDate }));
  const inWindow = (slug, d) => placed.filter((p) => p.slug === slug && p.releaseDate > addDays(d, -SPREAD_DAYS) && p.releaseDate <= d).length;
  let idle = 0;
  while ([...byPage.values()].some((l) => l.length)) {
    const candidates = order
      .filter((s) => byPage.get(s).length && !yesterday.has(s) && inWindow(s, day) < SPREAD_MAX)
      .sort((a, b) => Number(first.has(b)) - Number(first.has(a)) || byPage.get(b).length - byPage.get(a).length || order.indexOf(a) - order.indexOf(b));
    // A day every page left is blocked on (by yesterday or the spread rule) stays empty:
    // fewer pins, never a page crowded. SPREAD_DAYS empty days in a row cannot happen unless
    // the rule is broken, so that throws.
    if (!candidates.length && ++idle > SPREAD_DAYS) throw new Error(`scheduleVariants: nothing placeable for ${SPREAD_DAYS} days from ${day} (pages left: ${order.filter((s) => byPage.get(s).length).join(", ")})`);
    if (candidates.length) idle = 0;
    const picked = candidates.slice(0, perDay);
    for (const s of picked) { out.push({ ...byPage.get(s).shift(), releaseDate: day }); placed.push({ slug: s, releaseDate: day }); }
    yesterday = new Set(picked);
    day = addDays(day, 1);
  }
  return out;
}

// Topic boards (owner-approved 1 Nov 2026): Pinterest maps one feed to one board, so
// every board in data/pinterest/boards.json has its own feed (/pinfeed.xml is the
// first board's) and every pin is in exactly one of them.
export function pinBoards(config) {
  const BOARDS = config.boards;
  const SPLIT_FROM = config.split_from;
  const MAIN_BOARD = BOARDS[0];
  if (!BOARDS?.length || !/^\d{4}-\d{2}-\d{2}$/.test(SPLIT_FROM ?? "")) throw new Error("boards.json needs boards[] and split_from YYYY-MM-DD");
  const rules = BOARDS.map((b) => ({ board: b, res: b.paths.map((p) => new RegExp(p)) }));
  function boardFor(pagePath, text = "") {
    if (!String(pagePath).startsWith("/questions/")) {
      for (const { board, res } of rules) if (res.some((re) => re.test(pagePath))) return board;
      return MAIN_BOARD;
    }
    const words = ` ${String(text).toLowerCase().replace(/[^a-z0-9 -]+/g, " ")} `;
    for (const board of BOARDS.slice(1)) if (board.words.some((w) => words.includes(` ${w} `) || words.includes(` ${w}s `))) return board;
    return MAIN_BOARD;
  }
  function inFeed(feedBoard, board, releaseDate) {
    if (feedBoard.slug === MAIN_BOARD.slug) return board.slug === MAIN_BOARD.slug || String(releaseDate) < SPLIT_FROM;
    return board.slug === feedBoard.slug && String(releaseDate) >= SPLIT_FROM;
  }
  const boardByFeedPath = (feedPath) => BOARDS.find((b) => b.feed === feedPath) ?? null;
  return { BOARDS, SPLIT_FROM, MAIN_BOARD, boardFor, inFeed, boardByFeedPath };
}

const clipText = (t, max) => (t.length <= max ? t : `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…`);

/** The pin title Pinterest indexes: led by a real search term when it names none of its board's. */
export function pinTitle(title, board) {
  const lower = String(title).toLowerCase();
  if (board.keywords.some((k) => lower.includes(k))) return clipText(title, 100);
  return clipText(`${board.keywords[0].replace(/^./, (c) => c.toUpperCase())}: ${title}`, 100);
}

/** The pin description, ending with what the click opens (a clear call to action). */
export function pinDescription(description, kind) {
  const cta = kind === "question" ? "Read the short answer and what to prepare next." : "See what is inside the kit before you buy.";
  return `${clipText(String(description), 500 - cta.length - 1)} ${cta}`;
}

/** One board's feed at `now`: its released drip pins (and, for the first board, the launch items). */
export function dueBoardEntries(feed, queue, boards, board, now = new Date()) {
  const today = chicagoDate(now);
  const max = Number(queue?.config?.MAX_FEED_ITEMS ?? 50);
  const main = board.slug === boards.MAIN_BOARD.slug;
  const launch = !main ? [] : (feed.items || []).map((i) => ({
    guid: `approvalprep-pin-${i.slug}`, title: i.title, description: i.description,
    link: itemLink(feed, i), image: `${SITE}${pinImagePath(i.slug)}`, pubDate: i.pubDate,
  }));
  const drip = (queue?.items || [])
    .filter((v) => isReleased(v, queue, today) && boards.inFeed(board, boards.boardFor(v.path, v.headline), v.releaseDate))
    .map((v) => ({
      // Paper pins carry a gated, search-led title and a finished description: used as written.
      guid: `approvalprep-pin-${v.id}`, title: v.format === "paper" || v.releaseDate < boards.SPLIT_FROM ? v.title : pinTitle(v.title, board),
      description: v.format === "paper" || v.releaseDate < boards.SPLIT_FROM ? v.description : pinDescription(v.description, v.kind),
      link: variantLink(feed, v), image: `${SITE}${pinImagePath(v.id)}`, pubDate: variantPubDate(v.outOn ?? v.releaseDate),
    }));
  return [...drip, ...launch]
    .sort((a, b) => Date.parse(b.pubDate) - Date.parse(a.pubDate) || (a.guid < b.guid ? -1 : 1))
    .slice(0, max);
}

/** One board's whole feed as served at `now`. */
export function renderBoardFeedAt(feed, queue, boards, board, now = new Date()) {
  const xml = renderEntries(feed, dueBoardEntries(feed, queue, boards, board, now));
  return board.slug === boards.MAIN_BOARD.slug ? xml : xml.replace(`href="${SITE}${FEED_PATH}"`, `href="${SITE}${board.feed}"`).replace(`<title>${esc(feed.channel.title)}</title>`, `<title>${esc(`ApprovalPrep: ${board.name}`)}</title>`);
}
