// THE STORE IMAGES from the real app's screens (capture.ts, .github/workflows/store-shots.yml on the store-shots/capture
// branch): the 10 App Store shots (1320 x 2868, Apple's 6.9" iPhone size), the 8 Google Play phone shots (1080 x 1920)
// and the Play feature graphic (1024 x 500), as storyboard.json lists them. Brand: design-approvalprep (paper, carbon,
// signal orange, a highlighter on the words that matter; Archivo 800 headings, IBM Plex Mono labels); wording R-ADV-13.
// Every image is written as an RGB PNG with no alpha channel (App Store Connect refuses transparency).
//   node scripts/store-shots/compose.mjs <screens dir>
// Needs playwright, sharp and the three @expo-google-fonts packages resolvable from apps/mobile, and Chrome installed.
import { chromium } from 'playwright';
import sharp from 'sharp';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const screens = process.argv[2];
if (!screens) { console.error('usage: compose.mjs <screens dir>'); process.exit(2); }
const board = JSON.parse(fs.readFileSync(here('./storyboard.json'), 'utf8'));
const store = here('../../store/');
const font = (pkg, f) => 'data:font/ttf;base64,' + fs.readFileSync(here(`../../node_modules/@expo-google-fonts/${pkg}/${f}`)).toString('base64');
const FONTS = `@font-face{font-family:Archivo;font-weight:800;src:url(${font('archivo', '800ExtraBold/Archivo_800ExtraBold.ttf')})}
@font-face{font-family:Plex;font-weight:500;src:url(${font('ibm-plex-mono', '500Medium/IBMPlexMono_500Medium.ttf')})}
@font-face{font-family:Atkinson;font-weight:400;src:url(${font('atkinson-hyperlegible-next', '400Regular/AtkinsonHyperlegibleNext_400Regular.ttf')})}`;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** "==words==" in a headline is marked with the highlighter, as the brand marks the line that matters. */
const head = (s) => esc(s).replace(/==(.+?)==/g, '<mark>$1</mark>');
/** A capture as a data URI; `crop` (pixels from the top) drops the iPhone status bar for Google Play. */
async function screen(name, crop = 0) {
  const f = `${screens}/${name}.png`;
  if (!fs.existsSync(f)) throw Error(`NO_SCREEN ${name}: not in ${screens}`);
  const img = sharp(f), m = await img.metadata();
  if (m.width !== 1320 || m.height !== 2868) throw Error(`SCREEN_SIZE ${name}: ${m.width}x${m.height}, want the 6.9" capture 1320x2868`);
  const buf = crop ? await img.extract({ left: 0, top: crop, width: m.width, height: m.height - crop }).png().toBuffer() : await img.png().toBuffer();
  return { uri: 'data:image/png;base64,' + buf.toString('base64'), h: m.height - crop };
}

// Size and layout per store. The phone is drawn whole (never cut by the canvas edge), centred under the words.
const LAYOUT = {
  appstore: { W: 1320, H: 2868, pad: 96, rule: 132, kick: 40, h1: 108, capTop: 182, capMax: 520, phoneW: 940, phoneTop: 752, bezel: 16, radius: 128, island: true, crop: 0 },
  play: { W: 1080, H: 1920, pad: 72, rule: 84, kick: 30, h1: 74, capTop: 120, capMax: 372, phoneW: 640, phoneTop: 540, bezel: 12, radius: 84, island: false, crop: 186 },
};
function page(L, s, img) {
  const scale = L.phoneW / 1320, screenH = Math.round(img.h * scale);
  const phoneH = screenH + 2 * L.bezel, left = Math.round((L.W - L.phoneW - 2 * L.bezel) / 2);
  return `<!doctype html><html><head><style>${FONTS}
  html,body{margin:0;width:${L.W}px;height:${L.H}px;overflow:hidden;background:#F7F3EA;color:#1D1C21}
  .rule{position:absolute;left:${L.pad}px;top:${L.rule}px;width:${Math.round(L.pad * 1.15)}px;height:${Math.round(L.h1 / 10)}px;background:#FF7A3D}
  .cap{position:absolute;left:${L.pad}px;top:${L.capTop}px;width:${L.W - 2 * L.pad}px;display:flex;flex-direction:column;gap:${Math.round(L.kick * 0.55)}px}
  .kicker{font:500 ${L.kick}px/1.1 Plex;letter-spacing:.08em;color:#9A3F12;text-transform:uppercase}
  h1{margin:0;font:800 ${L.h1}px/1.07 Archivo;letter-spacing:-.012em}
  mark{background:linear-gradient(transparent 52%,#FFE066 52%,#FFE066 94%,transparent 94%);color:inherit;padding:0 .06em;margin:0 -.06em}
  .phone{position:absolute;left:${left}px;top:${L.phoneTop}px;width:${L.phoneW}px;height:${screenH}px;border:${L.bezel}px solid #1D1C21;border-radius:${L.radius}px;overflow:hidden;background:#F7F3EA;
    box-shadow:0 ${Math.round(L.h1 * 0.4)}px ${Math.round(L.h1 * 1.1)}px rgba(60,45,20,.20),0 0 0 ${Math.max(2, Math.round(L.bezel / 5))}px #3A3940}
  .phone img{display:block;width:${L.phoneW}px;height:${screenH}px}
  .island{position:absolute;left:50%;top:${Math.round(11 * 3 * scale)}px;width:${Math.round(126 * 3 * scale)}px;height:${Math.round(37 * 3 * scale)}px;margin-left:-${Math.round(63 * 3 * scale)}px;background:#000;border-radius:999px}
  </style></head><body><div class="rule"></div><div class="cap">${s.kicker ? `<div class="kicker">${esc(s.kicker)}</div>` : ''}<h1>${head(s.head)}</h1></div>
  <div class="phone" data-h="${phoneH}"><img src="${img.uri}">${L.island ? '<div class="island"></div>' : ''}</div></body></html>`;
}
async function shoot(p, html, w, h, file, checks) {
  await p.setViewportSize({ width: w, height: h });
  await p.setContent(html); await p.evaluate(() => document.fonts.ready);
  if (checks) await checks(p);
  const png = await p.screenshot({ type: 'png' });
  await sharp(png).flatten({ background: '#F7F3EA' }).removeAlpha().png({ compressionLevel: 9 }).toFile(file);
}
/** The words must end above the phone, and no headline may run past the canvas: a failure names the shot. */
const fits = (L, name) => async (p) => {
  const r = await p.evaluate(() => { const c = document.querySelector('.cap').getBoundingClientRect(), ph = document.querySelector('.phone').getBoundingClientRect(), h = document.querySelector('h1');
    return { capBottom: c.bottom, phoneTop: ph.top, phoneBottom: ph.bottom, wide: h.scrollWidth > h.clientWidth + 1 }; });
  if (r.capBottom > L.phoneTop - 40) throw Error(`CAPTION_TOO_TALL ${name}: words end at ${Math.round(r.capBottom)}, the phone starts at ${L.phoneTop}`);
  if (r.wide) throw Error(`CAPTION_TOO_WIDE ${name}`);
  if (r.phoneBottom > L.H - 24) throw Error(`PHONE_CUT ${name}: phone ends at ${Math.round(r.phoneBottom)} of ${L.H}`);
};

const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ deviceScaleFactor: 1 });
const made = [];
for (const [key, dir, name] of [['appstore', 'app-store', (i) => `approvalprep-${String(i + 1).padStart(2, '0')}.png`], ['play', 'google-play/screenshots', (i, s) => `${String(i + 1).padStart(2, '0')}-${s.slug}.png`]]) {
  const L = LAYOUT[key], list = board[key], out = `${store}${dir}`;
  for (const f of fs.readdirSync(out).filter((f) => f.endsWith('.png'))) fs.rmSync(`${out}/${f}`); // the set is replaced whole
  for (const [i, s] of list.entries()) {
    const file = `${out}/${name(i, s)}`;
    await shoot(p, page(L, s, await screen(s.screen, L.crop)), L.W, L.H, file, fits(L, `${key} ${i + 1}`));
    made.push(file.replace(store, ''));
  }
}

// Google Play feature graphic: the mark, the tagline, and the real finished letter on a phone at the right.
const fg = board.feature, logo = fs.readFileSync(here('../../assets/approvalprep-logo.svg'), 'utf8');
const fgImg = await screen(fg.screen, 186);
await shoot(p, `<!doctype html><html><head><style>${FONTS}
  html,body{margin:0;width:1024px;height:500px;overflow:hidden;background:#F7F3EA;color:#1D1C21}
  .l{position:absolute;left:64px;top:0;bottom:0;width:560px;display:flex;flex-direction:column;justify-content:center;gap:22px}
  .logo svg{width:330px;height:auto;display:block}
  h1{font:800 54px/1.06 Archivo;margin:0;letter-spacing:-.012em}
  mark{background:linear-gradient(transparent 52%,#FFE066 52%,#FFE066 94%,transparent 94%);color:inherit;padding:0 .06em;margin:0 -.06em}
  p{font:400 23px/1.35 Atkinson;margin:0}
  .phone{position:absolute;left:688px;top:46px;width:280px;height:569px;border:9px solid #1D1C21;border-radius:44px;overflow:hidden;box-shadow:0 18px 50px rgba(60,45,20,.22)}
  .phone img{display:block;width:280px}
  </style></head><body><div class="l"><div class="logo">${logo}</div><h1>${head(fg.head)}</h1><p>${esc(fg.sub)}</p></div>
  <div class="phone"><img src="${fgImg.uri}"></div></body></html>`, 1024, 500, `${store}google-play/feature-graphic.png`);
made.push('google-play/feature-graphic.png');
// The Play icon, 512 x 512, from the app icon (as scripts/make-play-assets.mjs made it before this script replaced it).
await sharp(here('../../assets/icon.png')).resize(512, 512).png().toFile(`${store}google-play/icon-512.png`);
made.push('google-play/icon-512.png');
await b.close();
console.log(`OUTPUT ${made.length} images:\n${made.join('\n')}`);
