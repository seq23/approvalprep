#!/usr/bin/env node
// Page shape (Search Readiness b3/b5): on the guide pages, the rival pages (promo code, compared, cost, alternative), /resources
// and the letter checker every <h2> in the built page is a question, so a shared component cannot
// bring a statement or empty heading back, and each of those pages shows its FAQ. A guide FAQ answer
// well under b5's 40 words is only a warning: the size of our own text never fails a build.
import fs from 'node:fs';
import path from 'node:path';
import { Parser } from 'htmlparser2';

const root = process.cwd();
const dist = path.join(root, process.env.PAGES_OUT_DIR || 'dist');
const readPages = (file) => JSON.parse(fs.readFileSync(path.join(root, 'data/content', file), 'utf8')).pages;
const guides = readPages('demand_coverage_pages.json');
const routes = [...[...guides, ...readPages('rival_promo_pages.json'), ...JSON.parse(fs.readFileSync(path.join(root, 'data/content/rival_promo_pages.json'), 'utf8')).sitePages].map((p) => p.path), '/resources', '/dispute-letter-checker'];
const failures = [];
const warnings = [];
const SHORT = 36; // 40 less a 10% cushion

for (const page of guides) {
  for (const { question, answer } of page.faq) {
    const count = answer.split(/\s+/).filter(Boolean).length;
    if (count < SHORT) warnings.push(`${page.path}: FAQ answer is ${count} words, aim for 40: "${question}"`);
  }
}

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

if (warnings.length) console.warn(`question-headings WARNING (${warnings.length}):\n- ${warnings.join('\n- ')}`);
if (failures.length) {
  console.error(`question-headings FAILED (${failures.length}):\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log(`question-headings OK: ${routes.length} pages`);
