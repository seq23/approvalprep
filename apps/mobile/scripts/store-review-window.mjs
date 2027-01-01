#!/usr/bin/env node
// A store build is only made while the live server will honour the store reviewer's test purchase. Reviewers buy in the
// store's sandbox, and wrangler.toml is what production deploys. Apple rejected 1.0.1 (28 Dec 2026, 2.1(a): the files
// did not download after purchase) because the sandbox switch had only ever been a hand step and was never set.
// The rule is the server's own (acceptsSandbox): open today AND still open MIN_DAYS from now, so a review has room.
import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { acceptsSandbox } from '../../../functions/_runtime/app-bundle.js';

export const MIN_DAYS = 14;
const DAY = 86_400_000;
const BLOCKS = ['vars', 'env.production.vars'];

const varsOf = (toml, name) => {
  const out = {};
  let inside = false;
  for (const line of toml.split('\n')) {
    if (line.startsWith('[')) inside = line.trim() === `[${name}]`;
    else if (inside) {
      const found = line.match(/^([A-Z_]+) = "([^"]*)"\s*$/);
      if (found) out[found[1]] = found[2];
    }
  }
  return out;
};

export function reviewWindowStops(toml, now = Date.now()) {
  return BLOCKS.filter((name) => {
    const env = varsOf(toml, name);
    return !(acceptsSandbox(env, now) && acceptsSandbox(env, now + MIN_DAYS * DAY));
  }).map((name) => `NAMED STOP [STORE_REVIEW_WINDOW_SHUT] wrangler.toml [${name}]: the store reviewer's test purchase would open nothing. ` +
    `Set APPROVALPREP_ACCEPT_SANDBOX_PURCHASES = "1" and REVIEW_UNTIL to send day + 21 days, land it, then build (docs/APP_BUNDLE_DELIVERY.md).`);
}

// realpath: a symlinked checkout path must not turn this into a silent exit 0.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  let stops;
  try {
    stops = reviewWindowStops(readFileSync(new URL('../../../wrangler.toml', import.meta.url), 'utf8'));
  } catch (error) {
    stops = [`NAMED STOP [STORE_REVIEW_WINDOW_UNREAD] could not read wrangler.toml (${error.code ?? error.message}), so the window is unknown.`];
  }
  if (stops.length) { console.error(stops.join('\n')); process.exit(1); }
  console.log('Store review window: open, sandbox purchases accepted.');
}
