# Store screenshots (how they are made)

Every slot each store allows is filled (her rule 29 Nov 2026: "make as many screenshots as the app store allows for
all apps fill it up to max"), from the real iPhone app, never a mock-up:

| Store | Slot | Size | Count | Files |
|---|---|---|---|---|
| App Store | iPhone 6.9" (en-US; the app is iPhone only, `supportsTablet: false`) | 1320 x 2868 | 10 | `app-store/approvalprep-01..10.png` |
| Google Play | Phone, main listing (en-US; no custom store listing exists) | 1080 x 1920 | 8 | `google-play/screenshots/01..08-*.png` |
| Google Play | Feature graphic | 1024 x 500 | 1 | `google-play/feature-graphic.png` |

The app and both listings are English only, so there is one set per store. `tests/store.test.ts` fails when a slot is
empty, a size is wrong or an image has an alpha channel; `node scripts/store-shots/count.mjs` prints every image with
its size and the count against each store's maximum.

## 1. Capture (GitHub, never the Mac)

`scripts/store-shots/capture.ts` walks the app with the device gate's hands (`scripts/device-gate/sim.ts`, `ui.ts`) on
an iPhone Pro Max Simulator (1320 x 2868), status bar set to 9:41, full signal and battery, and saves each screen as
`<name>.png` with `<name>.txt` (what the screen says). The app is built in Release with `EXPO_PUBLIC_AP_PREVIEW=1`, the
preview switch that adds "Preview only: load sample letters and kits" (invented sample letters and pretend kits that
last until the app closes). A store build refuses that switch (`scripts/release-gate.mjs`), so nothing of it ships.
Every value typed is invented (Jordan Avery, 12 Elm Street, Springfield): no real person, address or account.

The workflow that runs it, `store-shots.yml`, lives on the `store-shots/capture` branch only (a change under
`.github/` needs its own review): push that branch with the current `capture.ts` and download the `store-screens`
artifact (`gh run download <run> -n store-screens -D <dir>`).

## 2. Compose (the Mac, light)

`npm run store:images -- <screens dir>` (`scripts/store-shots/compose.mjs`) reads `scripts/store-shots/storyboard.json`
(which screen, the label and the headline of each shot, in store order) and writes every image above plus the
512 px Play icon. One look for the set: paper background, orange rule, an IBM Plex Mono label, an Archivo 800
headline with the words that matter under the highlighter, and the real screen in a whole phone. It stops on a
headline that would run into the phone or off the canvas (`CAPTION_TOO_TALL`, `CAPTION_TOO_WIDE`) and on a screen of the
wrong size. Play shots drop the iPhone status bar.

## 3. Wording

Headlines follow R-ADV-13 (risk brain): self-help only, never "repair" or "fix", no promise of a removal or a score,
no competitor named, nothing the built app does not do. Apple 2.3.7 (1.0.1 rejected 10 Dec 2026): no shot names a price, a
fee, a discount or "free", in its headline or on the screen itself, so only screens with none on them are used (the
dispute questions, the letter, My letters, the answer); `tests/store.test.ts` holds that list. Prices and "free" go in
the description only. Shot 1 is her pick of 14-15 Nov 2026: "Dispute credit report
errors yourself. One question at a time."

## 4. Getting them to the stores (by hand, never by an agent without her yes)

- **App Store:** screenshots belong to a version. A version waiting for review cannot change them; the next version
  (1.0.1, `release/ap-1.0.1`) carries them: App Store Connect > the app > 1.0.1 > iPhone 6.9" Display, drag the ten
  files in order.
- **Google Play:** Play Console > Grow users > Store presence > Main store listing > Phone screenshots (the eight, in
  order) and Feature graphic; or the Play Developer API edits (`edits.images.upload`, imageType `phoneScreenshots` and
  `featureGraphic`) with the `GOOGLE_PLAY_UPLOAD_SA_JSON` service account, which needs "Manage store presence".
