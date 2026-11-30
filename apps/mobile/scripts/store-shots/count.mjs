// Every store image, its pixel size and colour type, and the count per store and size against the store's maximum.
// Exit 1 when any slot is empty, any size is wrong or any image carries an alpha channel; 0 only when all are full.
//   node scripts/store-shots/count.mjs
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const store = fileURLToPath(new URL('../../store/', import.meta.url));
// The maximum each store takes (App Store Connect: 10 per device size; Google Play: 8 phone shots, 1 feature graphic).
// ApprovalPrep is iPhone only (app.config.ts supportsTablet: false), English only, and has no Play custom listing.
const SLOTS = [
  { what: 'App Store iPhone 6.9" (en-US)', dir: 'app-store', size: [1320, 2868], max: 10 },
  { what: 'Google Play phone (en-US, main listing)', dir: 'google-play/screenshots', size: [1080, 1920], max: 8 },
  { what: 'Google Play feature graphic', dir: 'google-play', only: 'feature-graphic.png', size: [1024, 500], max: 1 },
];
const TYPES = { 0: 'grey', 2: 'RGB', 3: 'palette', 4: 'grey+alpha', 6: 'RGBA' };
let bad = 0;
for (const s of SLOTS) {
  const files = fs.readdirSync(`${store}${s.dir}`).filter((f) => f.endsWith('.png') && (!s.only || f === s.only)).sort();
  for (const f of files) {
    const png = fs.readFileSync(`${store}${s.dir}/${f}`), w = png.readUInt32BE(16), h = png.readUInt32BE(20), t = png[25];
    const ok = w === s.size[0] && h === s.size[1] && t === 2;
    if (!ok) bad++;
    console.log(`${ok ? 'ok ' : 'BAD'} ${s.dir}/${f} ${w}x${h} ${TYPES[t] ?? t} ${Math.round(png.length / 1024)} KB`);
  }
  const full = files.length === s.max;
  if (!full) bad++;
  console.log(`${full ? 'FULL' : 'SHORT'} ${s.what}: ${files.length}/${s.max} at ${s.size.join('x')}\n`);
}
console.log(bad ? `NOT READY: ${bad} problem(s)` : 'ALL SLOTS FULL');
process.exit(bad ? 1 : 0);
