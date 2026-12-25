#!/usr/bin/env node
// Owner ruling 23 Dec 2026: new search pages are paused. Citation OS Daily builds pages and commits
// them, so its run stops here while search-loop.config.json "_new_pages.paused" is true.
// A config that cannot be read, or has no clear answer, counts as paused.
import fs from "node:fs";

const file = process.argv[2] || "search-loop.config.json";
let paused = true;
try {
  paused = JSON.parse(fs.readFileSync(file, "utf8"))._new_pages?.paused !== false;
} catch {
  paused = true;
}
if (paused) {
  console.error(`NAMED STOP [NEW_PAGES_PAUSED] ${file} does not say new pages are on (_new_pages.paused is not false). Nothing is built or committed. To lift the pause, follow "_new_pages.way_back".`);
  process.exit(1);
}
console.log("[new-pages-pause] new pages are on");
