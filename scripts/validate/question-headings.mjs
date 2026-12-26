#!/usr/bin/env node
// Page shape (Search Readiness b3/b5): on the guide pages, /resources and the letter checker every
// <h2> in the built page is a question, so a shared component cannot bring a statement or empty
// heading back, and each of those pages shows its FAQ.
import fs from 'node:fs';
import path from 'node:path';
import { Parser } from 'htmlparser2';

const root = process.cwd();
const dist = path.join(root, process.env.PAGES_OUT_DIR || 'dist');
const guides = JSON.parse(fs.readFileSync(path.join(root, 'data/content/demand_coverage_pages.json'), 'utf8')).pages.map((p) => p.path);
const routes = [...guides, '/resources', '/dispute-letter-checker'];
const failures = [];

// The text of every <h2>, and whether the page shows a FAQ block.
function read(html) {
  const headings = [];
  let open = null;
  let faq = false;
  const parser = new Parser({
    onopentag(name, attributes) {
      if (name === 'h2') open = '';
      if (attributes['data-content-block'] === 'faq') faq = true;
    },
    ontext(text) { if (open !== null) open += text; },
    onclosetag(name) {
      if (name === 'h2' && open !== null) { headings.push(open.trim()); open = null; }
    },
  });
  parser.end(html);
  return { headings, faq };
}

for (const route of routes) {
  const file = path.join(dist, route, 'index.html');
  if (!fs.existsSync(file)) { failures.push(`${route}: not built (${file})`); continue; }
  const { headings, faq } = read(fs.readFileSync(file, 'utf8'));
  for (const text of headings) {
    if (!text.endsWith('?')) failures.push(`${route}: <h2> is not a question: "${text}"`);
  }
  if (!faq) failures.push(`${route}: no visible FAQ`);
}

if (failures.length) {
  console.error(`question-headings FAILED (${failures.length}):\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log(`question-headings OK: ${routes.length} pages`);
