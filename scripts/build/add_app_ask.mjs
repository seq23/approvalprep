#!/usr/bin/env node
// The one ask a search reader meets right after the page's answer, and again at the end
// (task cta, 25 Dec 2026): a line about this page's topic, the buttons, then the Android
// app. Runs on the built site, after the search loop's pages are folded in, so every
// template and every engine page gets the same ask from one place. Where the page already
// has a button row at that spot, the ask joins that row: it never stacks a second one.
// Copy: data/content/app_ask.json (kit prices are {price:<sku>} tokens filled from the seed).
// The gate over every built sitemap page is scripts/validate/app-ask.mjs.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Parser } from "htmlparser2";
import { fillAppPrice } from "../../src/lib/appPrice.mjs";
import { fillPrices } from "../../src/lib/kitPrice.mjs";

export const PLAY = "https://play.google.com/store/apps/details?id=com.approvalprep.app";
export const TERMS = "The Letter Studio draft is free: no account, nothing uploaded. Kits are one-time purchases. The Android app costs nothing to install and writes a credit bureau dispute letter free.";

// Sections the ask must stay above: related links, the self-service boundary and the affiliate slot.
const TAIL = /<(?:section|aside|div)\b[^>]*(?:demand-guide-links|data-boundary-block|professional-boundary|credit-builder-slot)[^>]*>/;
const ROW = /<div\b[^>]*class="[^"]*\bhero-actions\b[^"]*"[^>]*>([\s\S]*?)<\/div>/g;
const ENGINE_ROW = /<p class="site-action">([\s\S]*?)<\/p>/;
const ANSWER = /<p\b[^>]*class="[^"]*\b(?:lead|direct-answer)\b[^"]*"[^>]*>[\s\S]*?<\/p>/;
const AFTER_H1 = /<\/h1>(?:\s*<p\b[^>]*>[\s\S]*?<\/p>)?/;

const escapeHtml = (value) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const words = (html) => html
  .replace(/<(script|style|nav|header|noscript)\b[\s\S]*?<\/\1>/gi, " ")
  .replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;

export const playHref = (place) => `${PLAY}&referrer=${encodeURIComponent(`utm_source=approvalprep.com&utm_medium=page&utm_campaign=ask-${place}`)}`;

export function askData(root) {
  const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
  return fillAppPrice(fillPrices(read("data/content/app_ask.json"), read("data/products/seed_product_registry.json").products));
}

const lineTag = (line, place) => `<p class="app-ask-line" data-app-ask="${place}">${escapeHtml(line)}</p>`;
const appButton = (place) => `<a class="button secondary secondary-button" data-app-ask-store="${place}" href="${escapeHtml(playHref(place))}" rel="noopener">Get the Android app</a>`;
const termsTag = `<p class="fine app-ask-terms">${escapeHtml(TERMS)}</p>`;
const webButtons = `<a class="button primary-button" href="/letter-writing-studio/">Draft free in the Letter Studio</a><a class="button secondary secondary-button" href="/pricing/">See the kits and prices</a>`;
// Keep each CTA's destination, including the pricing page's same-page kits anchor.
function tagWebButtons(html, place) {
  return html.replace(/(<a\b[^>]*\shref=")(\/(?:letter-writing-studio|pricing)\/?(?:\?[^"#]*)?(?:#[^"]*)?|#kits)"/g,
    (_, opening, href) => {
      const [destination, fragment] = href.split(/#(.*)/s);
      const queryStart = destination.indexOf("?");
      const pathname = queryStart < 0 ? destination : destination.slice(0, queryStart);
      const query = new URLSearchParams(queryStart < 0 ? "" : destination.slice(queryStart + 1).replace(/&amp;/g, "&"));
      query.set("utm_campaign", `ask-${place}`);
      return `${opening}${pathname}?${escapeHtml(query.toString())}${fragment === undefined ? "" : `#${fragment}`}"`;
    });
}

/** The whole ask block: a template that sets its own spot renders this, and addAsk then leaves the page alone. */
export const askBlock = (line, place, extra = "") => `<div class="app-ask${extra}">${lineTag(line, place)}<div class="hero-actions">${tagWebButtons(webButtons, place)}${appButton(place)}</div>${termsTag}</div>`;

/** Puts the line above an existing button row, the app inside it and the terms under it. */
function joinRow(body, match, line, place) {
  const whole = match[0];
  // Beside the last button, so a note inside the row stays under all of them.
  const link = whole.lastIndexOf("</a>");
  const close = link < 0 ? whole.lastIndexOf("</") : link + "</a>".length;
  const joined = `${lineTag(line, place)}${tagWebButtons(whole.slice(0, close), place)}${appButton(place)}${whole.slice(close)}${termsTag}`;
  return body.slice(0, match.index) + joined + body.slice(match.index + whole.length);
}

/** Is the spot inside a box a visitor does not see: hidden, a closed details, a dialog, a template? */
export function unseen(html, at) {
  const open = [];
  const parser = new Parser({
    onopentag(name, attribs) { open.push("hidden" in attribs || (name === "details" && !("open" in attribs)) || name === "dialog" || name === "template"); },
    onclosetag() { open.pop(); },
  });
  parser.write(html.slice(0, at)); // never ended, so the boxes still open stay on the list
  return open.includes(true);
}

/** The button rows a visitor can see: a row in the sign-up's hidden thank-you box never takes an ask. */
const seenRows = (body) => [...body.matchAll(ROW)].filter((m) => !unseen(body, m.index));

function addTop(body, line) {
  const answer = body.match(ANSWER) || body.match(AFTER_H1);
  if (!answer) throw new Error("no answer paragraph or heading to put the ask after");
  const after = answer.index + answer[0].length;
  const rows = seenRows(body);
  // A button row right under the heading, above the matched paragraph, means the heading block is the
  // answer (the home page): that row takes the ask.
  const heading = body.indexOf("</h1>");
  const hero = rows[0];
  if (hero && heading >= 0 && hero.index > heading && hero.index < answer.index
    && !body.slice(heading, hero.index).includes("</section>")) return joinRow(body, hero, line, "top");
  const row = rows.find((m) => m.index >= after);
  // Only a row in the same section as the answer is "right after" it.
  if (row && !body.slice(after, row.index).includes("</section>")) return joinRow(body, row, line, "top");
  return body.slice(0, after) + askBlock(line, "top") + body.slice(after);
}

function addEnd(body, line) {
  const engine = body.match(ENGINE_ROW);
  if (engine) {
    const html = `${lineTag(line, "end")}<div class="hero-actions site-action">${tagWebButtons(engine[1], "end")}${appButton("end")}</div>${termsTag}`;
    return body.slice(0, engine.index) + html + body.slice(engine.index + engine[0].length);
  }
  const topAt = body.indexOf('data-app-ask-store="top"');
  const tail = body.slice(topAt).match(TAIL);
  const tailAt = tail ? topAt + tail.index : body.length;
  // A button row near the end of the page's own content takes the ask; otherwise it gets its own.
  const row = seenRows(body).filter((m) => m.index > topAt && m.index < tailAt).pop();
  if (row && words(body.slice(row.index, tailAt)) <= words(body.slice(0, tailAt)) * 0.2) return joinRow(body, row, line, "end");
  return body.slice(0, tailAt) + askBlock(line, "end", " app-ask-end shell") + body.slice(tailAt);
}

export function addAsk(html, route, data) {
  if (data.excluded[route] || html.includes("data-app-ask=")) return html;
  const open = html.match(/<main\b[^>]*>/);
  const end = html.lastIndexOf("</main>");
  if (!open || end < 0) throw new Error(`${route}: no <main>`);
  const start = open.index + open[0].length;
  const line = data.lines[route] || data.default;
  let body;
  try { body = addEnd(addTop(html.slice(start, end), line), line); }
  catch (error) { throw new Error(`${route}: ${error.message}`); }
  return html.slice(0, start) + body + html.slice(end);
}

/** The routes the built sitemap lists: the pages a search reader can land on. */
export function sitemapRoutes(dist) {
  const xml = fs.readFileSync(path.join(dist, "sitemap.xml"), "utf8");
  const routes = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => new URL(m[1]).pathname.replace(/\/+$/, "") || "/");
  return [...new Set(routes)];
}

export function pageFile(dist, route) {
  const name = route.replace(/^\//, "");
  const files = [path.join(dist, name, "index.html"), path.join(dist, `${name || "index"}.html`)];
  return files.find((file) => fs.existsSync(file)) || null;
}

export function run(root, dist) {
  const data = askData(root);
  const routes = sitemapRoutes(dist);
  let changed = 0;
  for (const route of routes) {
    const file = pageFile(dist, route);
    if (!file) throw new Error(`${route}: in the sitemap but not built`);
    const before = fs.readFileSync(file, "utf8");
    const after = addAsk(before, route, data);
    if (after !== before) { fs.writeFileSync(file, after); changed += 1; }
  }
  if (changed === 0 && !routes.length) throw new Error("the sitemap lists no pages");
  return { pages: routes.length, changed };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { pages, changed } = run(process.cwd(), process.env.PAGES_OUT_DIR || "dist");
    console.log(`[add_app_ask] OK: ${pages} sitemap pages, ${changed} given the ask`);
  } catch (error) {
    console.error(`[add_app_ask] FAIL: ${error.message}`);
    process.exit(1);
  }
}
