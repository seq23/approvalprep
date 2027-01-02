# The device gate (iOS Simulator)

ApprovalPrep's real iPhone app, built in Release for the iOS Simulator from main's commit, walked by a
robot through every journey a person uses. It runs free on GitHub's macOS runners:
`.github/workflows/device-gate.yml` (on the newest iPhone), when the app changes (a pull request or a merge to main that touches the workflow's `paths`: the build paths, the gate's own folder and the workflow file), by hand before each store build, or a push to a `device-gate/mutate*` branch; never on a timer (her ruling 10 Dec 2026: no daily rerun of unchanged code). The build paths hold every file the app's build reads (its imports, JSON data, the release gate app.config.ts loads); `apps/mobile/tests/deviceGatePaths.test.ts` walks the imports and fails when one is outside them or a trigger misses one. The harness is copied from the KeepMyProof gate (keepmyproof `gate/rebuild` @ 50a866b) and lives in
`apps/mobile/scripts/device-gate/`.

An iPad Air 11-inch is walked only when a store build is being prepared: the `ipad` job of `.github/workflows/ios-store-build.yml` runs `apps/mobile/scripts/device-gate/ipad/` (one short walk: Home, Write a letter, My letters, More, the Letter of Explanation Kit and Complete Bundle purchase screens), and the store build does not start unless it passes. By hand on any branch: `gh workflow run ios-store-build.yml --ref <branch> -f ipad_only=true`. The walk stops before a purchase: the Simulator has no signed-in store account.

## What is built, and what it is not

| Build | What it is |
|---|---|
| `apps/app/ApprovalPrep.app` | `expo prebuild` + `xcodebuild -configuration Release -sdk iphonesimulator`, with no `EXPO_PUBLIC_AP_` switch: what ships, minus the RevenueCat key (it lives in EAS and is never in this repo or this workflow) |

There is no gate seam: the app is not changed for the gate. Elements are found by the words a person reads (iOS's
accessibility label of each button, row and line), the share and print sheets by OCR (`ocr.swift`, Apple Vision),
the PDFs by PDFKit (`pdftext.swift`), and the letters' database with the system `sqlite3`.

## The checks (`apps/mobile/scripts/device-gate/checks.ts`)

Every check starts from a clean app state: the build is installed once per Simulator boot (then the ready signal,
`checks.ts settle`), and each try wipes every file the app wrote instead of reinstalling it (`sim.ts cleanState`),
because an uninstall sets iOS re-registering the app for over a minute and a check walked inside that was judged on
the host, not the app (gate runs 46369587559, 46375413631). What it expects comes from the app's own modules (`src/offers.ts`
products, `src/letters.ts` letters, the Studio's situations and its shared letter builder), so a renamed kit or
question changes the check with it. Every value typed is marked TEST.

A screen that does not come after a tap is told apart from a Simulator stall (`checks.ts waitScreen`, `simStall`): the
gate starts a small process in the Simulator, the runtime's own `log show` (never a Mac path: `/usr/bin/true` cannot
load there, gate run 51521983303). Under 7 s means a healthy Simulator, and the miss stays a fail. Slower
means a stall (gate runs 48712817503 and 48913860278: the tap reached the app and its screen came 30-55 s later,
as soon as the Simulator started processes again). Then the screen is read once more, and it fails if the screen
still is not there. Words that are on the screen when a healthy Simulator's verdict is written are reported as
"showed late (after N s)", not "never showed". A probe that cannot run is `NAMED STOP [GATE_STALL_CHECK_FAILED]` and a
Simulator that starts nothing for 120 s is `NAMED STOP [GATE_SIM_STALLED]`: both not-run, never an app bug and never a
pass. The gate never taps again, because the first tap was taken and a second one would land on the next screen.

| Check | Journey (tap-through.json) / review note | What it proves |
|---|---|---|
| first-open | first-open; notes 3 "no account and no sign-in", "Kits (listed on Home)" | Home: the Studio, the free dispute letter, all 8 products by name with a price, the self-help line; no sign-in or preview text |
| kits-open-unpaid | credit-kit … bundle (opening); notes 1 "tap a kit on Home, then Get this kit", 3 "Restore purchase is on every kit screen" | each of the 8 kit screens opens with Restore purchase and its buy button, and shows no paid content |
| paid-unreachable | "nothing paid is reachable unpaid" | all 13 kit letters, the 5 file kits and the bundle opened straight by `approvalprep://` link: each locked, no question, file or document reachable |
| review-notes-free-letter | main-task, my-letters; notes 3 as written | "Free credit bureau dispute letter", the 7 questions, the letter with her details, "Save or share PDF" (the share sheet, and the PDF on the phone holds her name and account), "Print" (the print sheet), "Mark as sent" free (the kit line, no reminder switch), My letters lists the sent letter, More has "Restore a purchase" |
| website-order-refused | notes 7 | More › "Bought on approvalprep.com?", any text, "Open my website kit": the not-an-order-link line, and the Credit Letter Kit stays locked (nothing reaches the server: the link is read on the phone first). Then, at the largest accessibility text size: two pictures of that kit screen (`kit-screen-largest-1.png`, `-2.png`), one of Home with the tab bar (`tab-bar-largest.png`) and one of Write a letter (`write-a-letter-largest.png`), for a person to read. The app is closed and started again after the size is set, and the kit screen reopened by its link: a screen that was already open kept its old size for 30 s on the Simulator. No picture is taken until a line of the kit screen has grown to at least 1.5 times its height; text that has not grown after 30 s fails the check. Afterwards, pass or fail, the size is put back and the app is started again. Known limit, seen on the Simulator, not checked on a phone: a person who changes the text size while the app is open may see the old size until they scroll. A missing picture is not-run, and no code judges what is in them |
| settings-and-delete | settings-and-delete, really | a letter saved (the database counts it), More › Delete all my letters › Yes, delete, the app relaunched: My letters is empty and the database holds 0 letters |
| studio-list | letter-studio | the Studio lists all 9 situations; the credit-report one opens the free dispute letter |
| tab-after-home-row | (dead tab, 24 Dec 2026) | a clean install, the Credit Letter Kit row on Home, then the "Write a letter" tab: the letter list ("Which letter do you need?") |
| tab-after-link | (dead tab, 24 Dec 2026) | a clean install, the kit opened by a link with the app running, then the "Write a letter" tab: the letter list, then Home and the tab once more |
| back-from-linked-kit | (dead tab, 24 Dec 2026) | the header Back on the kit: opened from its Home row it goes to Home; opened by a link it goes to the letter list, not out to Home. Android's hardware Back runs the same code (`src/nav.tsx` `goBack`) and is not walked here: the gate is iOS only |
| studio-&lt;situation&gt; (8) | letter-studio | each question answered; the draft holds every answer as the shared builder writes it; the PDF holds her name and story; saved to My letters |
| paid-kit-export | credit-kit (unlocked) | seeds a TEST Credit Letter Kit into `Documents/SQLite/approvalprep-kit.db` (no gate seam in the app); verifies unlocked kit screen (buy button gone), unlocked letters in Write a letter, Goodwill letter answered and rendered, real PDF on disk holding every answer, native iOS Share + Print sheets, and unlocked reminder switch on Mark as sent |

Results are `pass`, `fail` or `not-run`. A pass needs its minimum steps walked and a screen video and final
screenshot on disk (Rule 0, `gate.ts` `evidenced()`); a check that cannot reach its target, a Simulator that does not
answer, or an OCR or PDF tool that did not build is `not-run`, never a pass. A failure is tried again on a clean
install: failing twice is a SUSPECTED APP BUG. Every try keeps `screen.mp4`, `final.png`, `final-tree.json`,
`device.log` (and OCR text, PDF text, crash reports) under `evidence/<check>/try-<n>/` in the group's artifact.
Every error in one go (her rule 28 Nov 2026): every group runs (`fail-fast: false`) and every check in a group runs; inside a check, each independent expectation it misses is noted and the walk goes on, and the check fails at its end with every miss in its `why` (`gate.ts` `attempt()`). It stops early only when the next step cannot run (the wrong screen, a button it must tap, the app gone). The loops over kits and kit links (`kits-open-unpaid`, `paid-unreachable`) take each kit and each link as its own expectation (`checks.ts` `each()`): a broken one is a miss named by its title and the loop goes on, so one run names every broken kit and link; a loop over fewer kits than tap-through.json's 8 kit journeys fails (Rule 0). The Studio and dispute PDF checks read every answer from the PDF text (`pdfMissing()`: spacing, line wraps, curly quotes and soft hyphens never count) and name each missing one by its question. One harness exception, from gate run 46264936391: on a Simulator's first PDF since boot (its first WebKit page), the app still showing "Opening PDF…" at 60 s is not-run and tried again on a clean state, where the sheet must come in time; every later PDF, and a first one with no "Opening PDF…", is a fail (`checks.ts` `noSheet()`).

## Mutation proof

`apps/mobile/scripts/device-gate/mutations/<name>.patch` breaks the app for the checks in its `# check:` header. A
push to a `device-gate/mutate*` branch (or a manual run with `mutate=<name|all>`) builds one broken app per patch and
passes only when each broken app makes its checks fail with no try of them passing (a check that fails once and then passes is a fail in the real gate, but not a caught mutation: `gate.ts` `notCaught()`), and every name on the patch's `# names:` line (the broken kit or question, as a person reads it) is in the check's verdict. `tests/deviceGate.test.ts` fails when a check has no patch or
a patch no longer applies.

## Purchases: why the gate cannot buy (Not built)

`apps/mobile/store/ApprovalPrep.storekit` holds all 14 one-time products at their approved prices, and
`tests/deviceGate.test.ts` fails when an id the app uses is missing from it or from the RevenueCat catalogue, or a
price differs. The Buy, Restore and unlock journeys are not run, because none of the three things they need exists on
a Simulator today:

1. The app unlocks a kit only from RevenueCat's answer and then the kit's files from approvalprep.com. RevenueCat's
   server validates purchases from a StoreKit configuration only after the StoreKit test certificate is uploaded to
   the RevenueCat project (RevenueCat docs, "StoreKit testing framework"): an account change only the owner can make.
2. The build has no RevenueCat key (it lives in EAS), and using the live key would add test customers to the live
   RevenueCat project.
3. A StoreKit configuration is applied only by Xcode's own Run, or `xcodebuild test` with an XCUITest target, and
   the latter is broken on the iOS 26.5 Simulator (Apple FB22237318, developer.apple.com/forums/thread/826971).

## Store promises (every listing line about these features)

| Listing line (`apps/mobile/store/en.md`) | Reached by |
|---|---|
| the credit bureau dispute letter is free | review-notes-free-letter |
| one question at a time … a clear first draft. Save it as a PDF, print it or share it | review-notes-free-letter, studio-* |
| Free: the Letter Studio, a quick first draft for any of 9 situations | studio-list, studio-* |
| Eight products, each paid once | first-open, kits-open-unpaid |
| Each kit opens the website kit's PDF guide and editable Word file | Not built (needs a purchase) |
| goodwill, debt validation, settlement terms and follow-up letters, and nine explanation letters | Credit Letter Kit unlocked via seeded DB (paid-kit-export); locked unpaid by paid-unreachable; live IAP purchase Not built |
| Mark your free credit bureau dispute letter as sent | review-notes-free-letter |
| With the Credit Letter Kit, Letter of Explanation Kit or Complete Bundle, My Letters also counts the days to a credit bureau's answer and can remind you on day 30 | Not built (needs a purchase) |
| Already own a kit? The bundle upgrade means you never pay for it twice | Not built (needs a purchase) |
| No account and no upload. Your answers stay on this device | first-open (no account); "no upload" Not built (no network capture) |
