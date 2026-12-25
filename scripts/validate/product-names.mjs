#!/usr/bin/env node
// One name per product (25 Dec 2026). The menu and footer said "Business Funding Kit", "Life Admin
// Kit" and "Income + Employment Kit" while the product page, search data and download were named
// differently. data/products/products.json is the catalogue; this fails when the checkout seed, the
// download email, the product data files or the built pages name a product differently.
//
// Read from the built pages: header menu, footer, comparison table, search (JSON-LD) Product data.
// Not read: running prose and button copy, the live database and Stripe's own product names.
import fs from 'node:fs';
import path from 'node:path';
import { readJson, fail } from './_common.mjs';
import { seed } from '../../functions/_runtime/seed-products.js';
import { KITS } from '../../functions/_runtime/resend-download.js';

// The free preview is not for sale and is named in none of these places.
const sold = readJson('data/products/products.json').products.filter((p) => p.stripe_enabled);
const catalogue = new Map(sold.map((p) => [p.sku, p.name]));
if (!catalogue.size) fail('[product-names] FAIL the catalogue holds no products');
const problems = [];
const check = (where, sku, name) => {
  if (name !== catalogue.get(sku)) problems.push(`${where}: ${sku} is "${name}", the catalogue says "${catalogue.get(sku)}"`);
};

const sources = [
  ['checkout seed (seed-products.js)', seed.products.map((p) => [p.slug, p.name])],
  ['download email (resend-download.js)', Object.entries(KITS)],
  ['seed_product_registry.json', readJson('data/products/seed_product_registry.json').products.map((p) => [p.slug, p.name])],
  ['full_offering_catalog.json', readJson('data/products/full_offering_catalog.json').categories.map((p) => [p.product_sku, p.product_name])],
  ['download_manifest.json', readJson('data/products/download_manifest.json').products.map((p) => [p.sku, p.name])]
];
for (const [where, rows] of sources) {
  const names = new Map(rows);
  for (const sku of catalogue.keys()) check(where, sku, names.get(sku));
}

const dist = path.resolve(process.argv[2] || 'dist');
const pages = fs.existsSync(dist) ? fs.readdirSync(dist, { recursive: true }).filter((file) => file.endsWith('.html')) : [];
if (!pages.length) fail(`[product-names] FAIL no built pages in ${dist}; run the build first`);

const PRODUCT_LINK = /^(?:https:\/\/approvalprep\.com)?\/(?:pricing\/?#)?([a-z0-9-]+)\/?$/;
const blocks = {
  'header menu': (html) => html.match(/<nav class="nav-links"[\s\S]*?<\/nav>/g),
  footer: (html) => html.match(/<nav class="footer-links"[\s\S]*?<\/nav>/g),
  'comparison table': (html) => html.match(/<table[\s\S]*?<\/table>/g)?.filter((table) => />Product<\/th>/.test(table))
};
const decode = (text) => text.replace(/&#38;|&#x26;|&amp;/g, '&').replace(/\s+/g, ' ').trim();
const read = Object.fromEntries([...Object.keys(blocks), 'search data'].map((place) => [place, new Set()]));

function visit(node, page) {
  if (!node || typeof node !== 'object') return;
  if (node['@type'] === 'Product' && catalogue.has(node.sku)) {
    read['search data'].add(node.sku);
    check(`${page} search data`, node.sku, node.name);
  }
  for (const value of Object.values(node)) visit(value, page);
}

for (const page of pages) {
  const html = fs.readFileSync(path.join(dist, page), 'utf8');
  for (const [place, find] of Object.entries(blocks)) {
    for (const block of find(html) || []) {
      for (const [, href, text] of block.matchAll(/<a\b[^>]*?\bhref="([^"]*)"[^>]*>([^<]*)<\/a>/g)) {
        const sku = href.match(PRODUCT_LINK)?.[1];
        if (!catalogue.has(sku)) continue;
        read[place].add(sku);
        check(`${page} ${place}`, sku, decode(text));
      }
    }
  }
  for (const [, json] of html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) visit(JSON.parse(json), page);
}

// A check that read nothing has proven nothing: every product must have been seen in every place.
for (const [place, seen] of Object.entries(read)) {
  const missing = [...catalogue.keys()].filter((sku) => !seen.has(sku));
  if (missing.length) problems.push(`${place}: no name read for ${missing.join(', ')}`);
}

if (problems.length) {
  // The same wrong menu label is on every page, so each distinct mismatch prints once.
  const distinct = [...new Map(problems.map((p) => [p.replace(/^\S+\.html /, ''), p])).values()];
  fail(`[product-names] FAIL ${problems.length} mismatches, ${distinct.length} distinct\n- ${distinct.slice(0, 30).join('\n- ')}`);
}
console.log(`[product-names] OK products=${catalogue.size} pages=${pages.length}`);
