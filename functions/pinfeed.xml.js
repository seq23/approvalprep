// /pinfeed.xml at REQUEST time (owner-approved daily Pinterest drip, 16 Oct 2026).
// Pinterest's RSS auto-publish polls this URL. The queue (data/pinterest/queue.json)
// carries every variant with its release date; this function shows the 11 launch
// items plus every variant due today in America/Chicago, newest 50 at most, so a
// pin goes live on its day with no daily deploy. Since 1 Nov 2026 this is the FIRST
// topic board's feed (data/pinterest/boards.json); the other boards are served by
// functions/pinfeed/[board].js, and every pin is in exactly one feed. The static
// dist/pinfeed.xml built by Astro is the same render at build time and is what
// validate:pinterest-launch reads. Guarded by validate:pinterest-drip.
// Every request asks the owner's posting switch first (src/lib/posting-switch.mjs).
import feed from "../data/pinterest/pinfeed.json";
import queue from "../data/pinterest/queue.json";
import boardsConfig from "../data/pinterest/boards.json";
import { pinBoards } from "../src/lib/pinfeed-core.mjs";
import { switchedFeed } from "../src/lib/posting-switch.mjs";

const boards = pinBoards(boardsConfig);

export const onRequestGet = () => switchedFeed({ feed, queue, boards, board: boards.MAIN_BOARD });

export const onRequestHead = async () => {
  const res = await onRequestGet();
  return new Response(null, { status: res.status, headers: res.headers });
};
