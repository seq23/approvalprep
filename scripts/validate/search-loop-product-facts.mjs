#!/usr/bin/env node
// The search engine checks every question page it writes against the `product` block of
// search-loop.config.json. That block is typed by hand, so any fact in it that this repo also
// holds in machine-readable form can go stale without anyone noticing. It did: from 27 Nov 2026
// it said "there is no ApprovalPrep app in the App Store or Google Play today" while the Android
// app was live on Google Play by 11 Dec 2026 (live outcome repair of #213). This guard holds the
// two derivable kinds of fact to their sources:
//   1. whether there is an app      -> apps/mobile/release/store-metrics.json `launchedOn`
//   2. every kit price in the facts -> data/products/seed_product_registry.json `priceCents`
// It is a consistency check between files, never a date check, so it cannot turn main red on
// its own. Paths can be overridden (--config= --metrics= --registry=) for mutation proofs.
import fs from 'node:fs';
import path from 'node:path';
import { root, fail } from './_common.mjs';

const name = 'search-loop-product-facts';
const arg = (key, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${key}=`));
  return path.resolve(root, hit ? hit.slice(key.length + 3) : fallback);
};
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const config = read(arg('config', 'search-loop.config.json'));
const metrics = read(arg('metrics', 'apps/mobile/release/store-metrics.json'));
const registry = read(arg('registry', 'data/products/seed_product_registry.json'));

const facts = config.product?.facts ?? [];
const lacks = config.product?.lacks ?? [];
const products = (registry.products ?? []).filter((p) => p.status === 'live' && p.visibility === 'public');
if (!facts.length || !products.length) {
  fail(`[${name}] FAIL facts=${facts.length} liveKits=${products.length}; nothing meaningful checked`);
}
const failures = [];

// --- 1. the app ---------------------------------------------------------------------------
// A clause (split on ; and .) is about a store app when it names a store; it denies one when a
// negation comes before "app" or the store inside it. "No app to install" in a browser clause
// names no store and is not a denial.
const STORE = /\b(google play|play store|app store|android|iphone|ios)\b/i;
const NEGATED = /\b(no|not|never|isn't|aren't|doesn't|does not|has no|without)\b[^,;.]{0,60}\b(app|apps|google play|play store|app store)\b/i;
const NO_APP_AT_ALL = /\b(there is no|there's no|has no|does not have an?|doesn't have an?)\b[^,;.]{0,40}\bapp\b/i;
const clauses = [...facts, ...lacks].flatMap((line) => line.split(/[;.](?=\s|$)/).map((c) => c.trim()).filter(Boolean));
const denials = clauses.filter((c) => NO_APP_AT_ALL.test(c) || (STORE.test(c) && NEGATED.test(c) && /\b(google play|play store|android)\b/i.test(c)));
const claims = clauses.filter((c) => STORE.test(c) && /\bapp\b/i.test(c) && !NEGATED.test(c));
const launched = typeof metrics.launchedOn === 'string' && metrics.launchedOn.length > 0;
if (launched) {
  for (const c of denials) failures.push(`product says there is no app ("${c}"), but store-metrics.json launchedOn is ${metrics.launchedOn}`);
  if (!claims.length) failures.push(`store-metrics.json launchedOn is ${metrics.launchedOn}, but no product fact says where the app is`);
} else {
  for (const c of claims) failures.push(`product claims a store app ("${c}"), but store-metrics.json launchedOn is null`);
}

// --- 2. the prices ------------------------------------------------------------------------
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const text = facts.join('\n');
const attributed = new Set();
let pricesChecked = 0;
for (const p of products) {
  const re = new RegExp(`${escape(p.name)}[^$\\n.;,]{0,40}?\\$(\\d+(?:\\.\\d{2})?)`, 'g');
  const found = [...text.matchAll(re)];
  if (!found.length) failures.push(`${p.name} is a live public kit at $${p.priceCents / 100} but product.facts states no price for it`);
  for (const m of found) {
    pricesChecked++;
    attributed.add(m.index + m[0].length - m[1].length - 1);
    const cents = Math.round(Number(m[1]) * 100);
    if (cents !== p.priceCents) failures.push(`product.facts says ${p.name} costs $${m[1]}; seed_product_registry.json priceCents is ${p.priceCents}`);
  }
}
for (const m of text.matchAll(/\$(\d+(?:\.\d{2})?)/g)) {
  if (Number(m[1]) === 0 || attributed.has(m.index)) continue;
  failures.push(`product.facts states $${m[1]} near "${text.slice(Math.max(0, m.index - 40), m.index + 8).replace(/\n/g, ' ')}" without naming a kit from seed_product_registry.json`);
}

if (failures.length) fail(`[${name}] FAIL\n- ${failures.join('\n- ')}`);
console.log(`[${name}] OK launchedOn=${metrics.launchedOn ?? 'null'} appClaims=${claims.length} appDenials=${denials.length} liveKits=${products.length} pricesChecked=${pricesChecked}`);
