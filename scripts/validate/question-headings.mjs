#!/usr/bin/env node
// Page shape (Search Readiness b3/b5): on the guide pages, /resources and the letter checker every
// <h2> in the built page is a question, so a shared component cannot bring a statement or empty
// heading back, and each of those pages shows its FAQ.
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const dist = path.join(root, process.env.PAGES_OUT_DIR || 'dist');
const guides = JSON.parse(fs.readFileSync(path.join(root, 'data/content/demand_coverage_pages.json'), 'utf8')).pages.map((p) => p.path);
const routes = [...guides, '/resources', '/dispute-letter-checker'];
const failures = [];

for (const route of routes) {
  const file = path.join(dist, route, 'index.html');
  if (!fs.existsSync(file)) { failures.push(`${route}: not built (${file})`); continue; }
  const html = fs.readFileSync(file, 'utf8').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ');
  for (const [, inner] of html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)) {
    const text = inner.replace(/<[^>]+>/g, '').trim();
    if (!text.endsWith('?')) failures.push(`${route}: <h2> is not a question: "${text}"`);
  }
  if (!/data-content-block="faq"/.test(html)) failures.push(`${route}: no visible FAQ`);
}

if (failures.length) {
  console.error(`question-headings FAILED (${failures.length}):\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log(`question-headings OK: ${routes.length} pages`);
