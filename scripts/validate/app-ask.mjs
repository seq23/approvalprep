#!/usr/bin/env node
// Every page in the built sitemap carries the ask right after its answer (inside the first
// 30% of its words) and again at the end, each with its own Google Play tag and before any
// link to anyone else; policy and help pages carry none. A run that reads no page fails.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { askData, pageFile, playHref, sitemapRoutes, unseen, words } from "../build/add_app_ask.mjs";

const OWN = /^(?:www\.)?(?:approvalprep\.com|play\.google\.com)$|\.gov$|^(?:www\.)?annualcreditreport\.com$/;

export function checkPage(html, route, excluded) {
  const failures = [];
  const count = (needle) => html.split(needle).length - 1;
  if (excluded[route]) {
    if (count("data-app-ask") > 0) failures.push(`${route}: a sales ask on an excluded page (${excluded[route]})`);
    return { failures, early: false };
  }
  for (const place of ["top", "end"]) {
    if (count(`data-app-ask="${place}"`) !== 1) failures.push(`${route}: ${count(`data-app-ask="${place}"`)} ${place} asks, expected 1`);
    if (!html.includes(`href="${playHref(place).replace(/&/g, "&amp;")}"`)) failures.push(`${route}: the ${place} ask has no tagged Google Play link`);
  }
  for (const place of ["top", "end"]) {
    const start = html.indexOf(`data-app-ask="${place}"`);
    const end = html.indexOf(`data-app-ask-store="${place}"`, start);
    if (start < 0 || end < 0) continue;
    const links = html.slice(start, end).matchAll(/<a\b[^>]*\shref="(\/(?:letter-writing-studio|pricing)\/?(?:\?[^"#]*)?(?:#[^"]*)?|(?:\?[^"#]*)?#kits)"/g);
    for (const [, href] of links) {
      const url = new URL(href.replace(/&amp;/g, "&"), `https://approvalprep.com${route}`);
      if (url.searchParams.get("utm_campaign") !== `ask-${place}`) {
        failures.push(`${route}: the ${place} ask has an untagged or incorrectly tagged web link (${href})`);
      }
    }
  }
  if (html.includes("{price:")) failures.push(`${route}: an unfilled price token`);
  if (/apps\.apple\.com/.test(html)) failures.push(`${route}: links the App Store, where the app is not listed`);
  const main = html.slice(Math.max(html.search(/<main\b/), 0), html.lastIndexOf("</main>"));
  const top = main.indexOf('data-app-ask="top"');
  const end = main.indexOf('data-app-ask="end"');
  let early = false;
  for (const place of ["top", "end"]) {
    const button = main.indexOf(`data-app-ask-store="${place}"`);
    if (button >= 0 && unseen(main, main.lastIndexOf("<", button))) failures.push(`${route}: the ${place} ask sits in a box the visitor does not see`);
  }
  if (top >= 0) {
    const before = main.slice(0, main.lastIndexOf("<", top));
    const share = words(before) / Math.max(words(main), 1);
    early = share <= 0.3;
    if (!early) failures.push(`${route}: the first ask is ${Math.round(share * 100)}% down the page`);
    for (const [, href] of before.matchAll(/<a\b[^>]*href="(https?:\/\/[^"]+)"/g)) {
      if (!OWN.test(new URL(href).hostname)) failures.push(`${route}: ${href} comes before our ask`);
    }
    if (end >= 0 && end < top) failures.push(`${route}: the end ask is above the top one`);
  }
  return { failures, early };
}

export function checkSite(root, dist) {
  const data = askData(root);
  const failures = [];
  let checked = 0;
  let excluded = 0;
  let early = 0;
  const generic = [];
  for (const route of sitemapRoutes(dist)) {
    const file = pageFile(dist, route);
    if (!file) { failures.push(`${route}: in the sitemap but not built`); continue; }
    const result = checkPage(fs.readFileSync(file, "utf8"), route, data.excluded);
    failures.push(...result.failures);
    if (data.excluded[route]) { excluded += 1; continue; }
    checked += 1;
    early += result.early ? 1 : 0;
    if (!data.lines[route]) generic.push(route);
  }
  if (checked === 0) failures.push("read no pages: the sitemap or dist is empty");
  return { failures, checked, excluded, early, generic };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dist = process.env.PAGES_OUT_DIR || "dist";
  if (!fs.existsSync(path.join(dist, "sitemap.xml"))) {
    console.error(`[validate:app-ask] FAIL ${dist}/sitemap.xml missing: build first`);
    process.exit(1);
  }
  const { failures, checked, excluded, early, generic } = checkSite(process.cwd(), dist);
  if (generic.length) console.warn(`[validate:app-ask] WARN ${generic.length} page(s) use the default line; give them their own in data/content/app_ask.json: ${generic.join(", ")}`);
  if (failures.length) {
    console.error(`[validate:app-ask] FAIL ${failures.length}\n${failures.slice(0, 20).join("\n")}`);
    process.exit(1);
  }
  console.log(`[validate:app-ask] OK: checked=${checked} excluded=${excluded} first ask in first 30% of words=${early}`);
}
