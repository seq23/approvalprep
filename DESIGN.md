# DESIGN.md — ApprovalPrep

Use this guide when working on ApprovalPrep’s website or app. The approved `design-approvalprep` skill defines the brand. The ApprovalPrep brain’s Voice and Settled decisions govern wording and product choices. The code links below show what each surface implements.

## Tokens

### Colour

Light only. Start with Paper, Carbon and ruled surfaces. Reserve the signal-orange fill for the primary action.

| Role | Value | Web CSS / native theme |
|---|---|---|
| Page background | `#F7F3EA` | `--paper` / `paper` |
| Cards, fields and sheets | `#FFFDF8` | `--paper-raised` / `paperRaised` |
| Main text, focus and text on orange | `#1D1C21` | `--carbon`, `--focus`, `--on-signal` / `carbon`, `focus`, `onSignal` |
| Secondary text | `#57534C` | `--carbon-muted` / `carbonMuted` |
| Hairlines and borders | `#D9D0BE` | `--rule` / `rule` |
| Primary button | `#FF7A3D` | `--signal` / `signal` |
| Links | `#9A3F12` | `--signal-deep` / `signalDeep` |
| Highlighted phrase and wordmark accent | `#FFE066` | `--highlighter` / `highlighter` |
| Error and error surface | `#B42318`, `#FBE9E5` | `--stop`, `--stop-soft` / `stop`, `stopSoft` |
| Completion | `#2F6B3A` | `--done` / `done` |
| Tinted web surfaces | `#EFE8D8`, `#EAF2EA` | `--color-soft` (muted panels), `--done-soft` (success) |

Sources [web palette](src/styles/global.css#L3-L43) and [native palette](apps/mobile/src/theme.ts#L3-L7).

### Type

| Role | Family | Web and app usage |
|---|---|---|
| Headings | Archivo 800 | The skill specifies 112% width. Web H1 and the wordmark set that width. Native loads the 800 ExtraBold face and uses 30/33 for display, 21/26 for titles and 18/24 for section headings. |
| Body and buttons | Atkinson Hyperlegible Next 400 / 700 | Web body is 16px with 1.6 line height. Native body is 15/23. Buttons use 700 at 16/20 on both. |
| Labels and prices | IBM Plex Mono 500 | Eyebrows use uppercase at 12/16 with letter spacing. The web price styles use the mono face. |

Use the native system face for letters and entered answers so dates and account numbers show a plain zero. The native letter PDF uses Arial. Sources [web type](src/styles/global.css#L309-L336), [web font loading](src/layouts/BaseLayout.astro#L78-L80), [native type](apps/mobile/src/theme.ts#L10-L29) and [PDF font](apps/mobile/src/letterPdf.ts#L25).

### Spacing and radius

- **Spacing** — Steps 1–7 are 4, 8, 12, 16, 24, 32, 48 in CSS pixels or React Native layout units.
- **Corners** — Use the 4-unit small radius for fields and the 8-unit medium radius for buttons and cards.
- **Controls** — The shared button uses a 48-unit minimum height. Web fields use 44px and native fields use 48. Preserve the web’s visible Carbon focus outline.

Sources [web spacing and radius](src/styles/global.css#L19-L21), [web buttons](src/styles/global.css#L83-L90), [web fields](src/styles/global.css#L119-L120), [web focus](src/styles/global.css#L153), [native spacing, radius and tap size](apps/mobile/src/theme.ts#L8-L30) and [native field](apps/mobile/src/ui.tsx#L138).

## Components in use

- **Wordmark** — The orange checkbox has a Carbon tick. The wordmark puts “Prep” on a Highlighter block. Use the checkbox alone for the favicon and app icon. [Wordmark](src/components/Wordmark.astro) · [favicon](public/favicon.svg) · [app icon configuration](apps/mobile/app.config.ts#L8-L9).
- **Actions** — Use signal orange with Carbon text for the primary action, raised Paper with a Carbon outline for the secondary action, and the deeper signal colour for links. The web header CTA uses the outline. [Web actions](src/styles/global.css#L326-L332) · [native Button](apps/mobile/src/ui.tsx#L33-L57).
- **Cards and letter examples** — Use raised Paper and a Rule border for standard cards and native sheets. The web’s `.ap-sheet` pairs a soft shadow with ruled lines and `.ap-hl` for the highlighted phrase. [Web card](src/styles/global.css#L83) · [web letter example](src/styles/global.css#L361-L364) · [native Sheet](apps/mobile/src/ui.tsx#L161-L163).
- **Letter Studio** — Reuse the web form and letter preview. In native screens, use `Screen` for the Paper canvas and self-help footer, `Field` for inputs, and `Row` for lists and choices. Only choice rows get a selection marker. [Web Letter Studio](src/components/LetterStudio.astro) · [native primitives](apps/mobile/src/ui.tsx).

## Voice

Write calm, plain instructions that tell the reader what they can prepare and send themselves, one step at a time.

## Do / don’t

- **Do** lead the credit journey with “Draft free in the Letter Studio”, then offer the one-time DIY Credit Letter Kit. Use the catalogue price as the homepage does. Keep the free starter email alongside the free path. [Homepage](src/pages/index.astro#L52-L79) · [starter signup](src/components/CreditStarterSignup.astro).
- **Do** use the shared CSS variables or native theme and primitives. Highlight one short phrase per block.
- **Do** keep this line with credit content: “Self-help templates. Not legal or financial advice. We do not contact bureaus or creditors for you.”
- **Do** preserve existing H1s, H2s, definitions, FAQs and link wording during a restyle.
- **Don’t** add teal, dark mode, score dials, before/after numbers, stock photos or fake urgency.
- **Don’t** promise score changes, removals, approvals or credit repair. Quote competitor prices only with a dated source.
- **Don’t** use the cover, pin and bio tagline as a page heading.

## Where to look

- Approved brand and voice — `design-approvalprep` (`~/.claude/skills/design-approvalprep/SKILL.md`), ApprovalPrep brain (Voice and Settled decisions), and the [approved design system](https://claude.ai/artifact/BKh2xEmgb1wAitJ9Tq9N4T).
- Website — [live homepage](https://approvalprep.com/) and [live Letter Studio](https://approvalprep.com/letter-writing-studio/) for examples, [BaseLayout](src/layouts/BaseLayout.astro) and [global.css](src/styles/global.css) for shared implementation.
- App — [theme.ts](apps/mobile/src/theme.ts) for values, [ui.tsx](apps/mobile/src/ui.tsx) for primitives and [home screen](apps/mobile/app/%28tabs%29/index.tsx) for a screen example.
