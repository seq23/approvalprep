import fs from 'node:fs';
import path from 'node:path';
const fail=(m)=>{console.error(`FAIL runtime-product-admin: ${m}`); process.exit(1)};
const need=(p)=>{if(!fs.existsSync(p)) fail(`missing ${p}`)};
['data/products/seed_product_registry.json','migrations/0001_runtime_product_admin.sql','functions/_runtime/admin.js','functions/_runtime/catalog.js','functions/api/admin/products.js','functions/api/admin/upload.js','functions/api/admin/product-revoke.js','functions/api/download-file.js','docs/products/LIVE_PRODUCT_CATALOG.md','docs/products/PRODUCT_ADMIN_RUNBOOK.md'].forEach(need);
const seed=JSON.parse(fs.readFileSync('data/products/seed_product_registry.json','utf8'));
if(seed.schemaVersion!=='4.3.0') fail('seed schemaVersion must be 4.3.0');
if(!Array.isArray(seed.products)||seed.products.length!==8) fail('seed must contain 8 paid products');
const slugs=new Set();
for(const p of seed.products){ if(slugs.has(p.slug)) fail(`duplicate slug ${p.slug}`); slugs.add(p.slug); if(p.status==='live'){ ['stripeLivePriceId','stripeTestPriceId','imageKey','pdfKey','docxKey'].forEach(k=>{ if(!p[k]) fail(`live product ${p.slug} missing ${k}`); }); }}
const admin=fs.readFileSync('src/pages/admin.astro','utf8');
['/api/admin/login','/api/admin/products','/api/admin/upload','revoke'].forEach(s=>{if(!admin.includes(s)) fail(`admin UI missing ${s}`)});
const wrangler=fs.readFileSync('wrangler.toml','utf8');
['PRODUCTS_DB','PRODUCTS_KV','PRODUCT_ASSETS_R2'].forEach(s=>{if(!wrangler.includes(s)) fail(`wrangler missing ${s}`)});
const catalog=fs.readFileSync('functions/_runtime/catalog.js','utf8');
['try {','catch','seedProducts().filter','return seedProducts().find'].forEach(s=>{if(!catalog.includes(s)) fail(`catalog missing runtime fallback ${s}`)});
// One price per kit everywhere (8 Oct 2026 repricing). The runtime fallback
// seed must carry the D1 seed's Stripe price ids; every price-like field in the
// data (products.json labels, catalogs, the runtime seed) is checked below.
const runtimeSrc=fs.readFileSync('functions/_runtime/seed-products.js','utf8');
const runtimeSeed=JSON.parse(runtimeSrc.slice(runtimeSrc.indexOf('{'), runtimeSrc.lastIndexOf('}')+1));
for(const p of seed.products){
  const r=runtimeSeed.products.find(x=>x.slug===p.slug);
  if(!r||r.stripeLivePriceId!==p.stripeLivePriceId||r.stripeTestPriceId!==p.stripeTestPriceId) fail(`${p.slug}: functions/_runtime/seed-products.js disagrees with seed_product_registry.json`);
  if(p.priceCents>4900) fail(`${p.slug}: $${p.priceCents/100} is above the $49 ceiling set on 8 Oct 2026`);
}
// ...and every surface a customer reads: the paid PDF/DOCX kit files, site
// source and content data, Functions copy (emails), public/ and, when built, the
// rendered pages with their JSON-LD. #41 left $39-$249 on the Amazon landing
// pages because nothing here looked past the three seeds.
const { sweepKitPrices, customerSurfaces, sweepStructuredPrices, structuredPriceDocs } = await import('./_kit_price_surfaces.mjs');
// Every price field in the data that names a kit: label, cents or a bare number.
const fields = sweepStructuredPrices(seed.products, structuredPriceDocs());
if (fields.fieldsChecked < seed.products.length * 2) fail(`structured price sweep checked ${fields.fieldsChecked} price fields, expected at least ${seed.products.length * 2}; it is not reading the product data`);
if (fields.problems.length) fail(`a price field in the data disagrees with the price charged:\n  ${fields.problems.slice(0, 40).join('\n  ')}`);
const { publishedDir } = await import('./_common.mjs');
const surfaces = customerSurfaces({ buildDir: publishedDir() });
// The rival pages' data types other companies' prices, which can equal one of ours.
const rivalData = JSON.parse(fs.readFileSync('data/content/rival_promo_pages.json', 'utf8'));
const ownPrice = seed.products.find((p) => p.slug === 'credit-letter-kit').priceCents / 100;
const sweep = sweepKitPrices(seed.products, surfaces, { data: rivalData, ownPrice });
// The kit files are private (APPROVALPREP_KITS_DIR). In CI they are absent; the
// same sweep runs on them at upload (scripts/ops/lib/upload-kits.mjs).
const { kitsMode, CI_NOTE } = await import('../lib/kits-dir.mjs');
const kitFilesMode = kitsMode('runtime-product-admin');
if (kitFilesMode === 'files' && sweep.downloadsRead < seed.products.length * 2) fail(`kit price sweep read ${sweep.downloadsRead} PDF/DOCX kit files, expected ${seed.products.length * 2}`);
if (kitFilesMode === 'contract') console.log(`runtime-product-admin: ${CI_NOTE}`);

// One source: a kit price is never typed into source. Code reads the product cards
// (priceLabel / kitPriceOf in src/data/content.ts); copy kept as data writes {price:<sku>},
// filled at build (src/lib/kitPrice.mjs). Only the built pages and the kit files may show "$N".
const buildRoot = path.resolve(publishedDir());
const inBuild = (m) => path.resolve(m.file).startsWith(buildRoot + path.sep);
const typed = sweep.mentions.filter((m) => !/\.(pdf|docx)$/.test(m.file) && !inBuild(m));
// Source now carries no typed price, so the matcher is proved on the built pages, where every
// price is rendered. dist/ is built before this validator in validate:all.
if (fs.existsSync(path.join(buildRoot, 'index.html'))) {
  if (!sweep.mentions.some(inBuild)) fail('kit price sweep matched no kit price on the built pages; the sweep is not reading what it governs');
  const unfilled = surfaces.filter((f) => path.resolve(f).startsWith(buildRoot + path.sep) && fs.readFileSync(f, 'utf8').includes('{price:'));
  if (unfilled.length) fail(`a {price:<sku>} token reached the built site unfilled (fill it with fillPrices, src/lib/kitPrice.mjs):\n  ${unfilled.slice(0, 20).join('\n  ')}`);
} else console.log('runtime-product-admin: dist/ not built here, so the built-page price sweep did not run (validate:all builds first)');
if (typed.length) fail(`a kit price is typed into source; read it from the cards or write {price:<sku>}:\n  ${typed.slice(0, 40).map((m) => `${m.file}:${m.line}: $${m.n} (${m.slug})`).join('\n  ')}`);
if (sweep.problems.length) fail(`kit price shown on a customer surface disagrees with the seed:\n  ${sweep.problems.slice(0, 40).join('\n  ')}`);
console.log(`PASS runtime-product-admin (kit prices: ${fields.fieldsChecked} data fields, ${sweep.mentionsChecked} mentions across ${sweep.filesRead} files, ${sweep.downloadsRead} kit downloads read)`);
