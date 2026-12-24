// The owner's posting switch for the pin feeds. Boss OS answers whether this sender may post
// and which days were held; the feeds read it at request time. Runbook:
// docs/runbooks/pinterest-pins.md.
//   held: drip pins scheduled from the hold on stay out. Earlier pins stay.
//   lifted: those pins move later by the length of the hold, so none come out in a burst.
//   not readable (no answer in 3 s, an error, another shape): a valid feed with nothing in it.
import { addDays, renderBoardFeedAt } from "./pinfeed-core.mjs";

export const SWITCH_URL = "https://boss.sequoiataylor.com/api/public/posting/approvalprep-pins";
/** The day these feeds began reading the switch: a hold never reaches back before it. */
export const OBEYS_FROM = "2026-12-24";
export const TIMEOUT_MS = 3000;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isWindow = (w) => Array.isArray(w) && w.length === 2 && DAY.test(w[0]) && (w[1] === null || DAY.test(w[1]));
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** The switch's answer, or null when it could not be read. */
export async function readSwitch(fetchImpl = fetch, timeoutMs = TIMEOUT_MS) {
  try {
    const res = await fetchImpl(SWITCH_URL, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const a = await res.json();
    if (a?.v !== 1 || typeof a.post !== "boolean" || !Array.isArray(a.held) || !a.held.every(isWindow)) return null;
    return { post: a.post, held: a.held };
  } catch {
    return null;
  }
}

/** The held stretches that apply here, oldest first. "May not post" is held even with no open stretch. */
function windows(answer) {
  const out = answer.held
    .map(([from, to]) => [from > OBEYS_FROM ? from : OBEYS_FROM, to])
    .filter(([from, to]) => to === null || to > from)
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));
  if (!answer.post && !out.some(([, to]) => to === null)) out.push([OBEYS_FROM, null]);
  return out;
}

/**
 * The queue as the switch allows it: pins inside an open hold are left out, pins after a lifted
 * hold get `outOn`, their later day. A pin dated again on or after the lift (`redated`, set by
 * release_held) already has its real day and is not moved.
 */
export function holdQueue(queue, answer) {
  const holds = windows(answer);
  const items = [];
  for (const v of queue.items || []) {
    let day = v.releaseDate;
    let out = true;
    for (const [from, to] of holds) {
      if (day < from || (to !== null && v.redated >= to)) continue;
      if (to === null) { out = false; break; }
      day = addDays(day, daysBetween(from, to));
    }
    if (out) items.push(day === v.releaseDate ? v : { ...v, outOn: day });
  }
  return { ...queue, items };
}

/** One board's feed response at `now`, as the switch allows it. */
export async function switchedFeed({ feed, queue, boards, board, now = new Date(), fetchImpl, timeoutMs }) {
  const answer = await readSwitch(fetchImpl, timeoutMs);
  const state = !answer ? "unreadable" : windows(answer).some(([, to]) => to === null) ? "held" : "on";
  const xml = answer
    ? renderBoardFeedAt(feed, holdQueue(queue, answer), boards, board, now)
    : renderBoardFeedAt({ ...feed, items: [] }, { ...queue, items: [] }, boards, board, now);
  return new Response(xml, {
    headers: {
      "content-type": "application/rss+xml; charset=utf-8",
      // One minute, so a stop reaches the feed within it.
      "cache-control": "public, max-age=60",
      "x-pinfeed-mode": "request-time",
      "x-posting-switch": state,
    },
  });
}
