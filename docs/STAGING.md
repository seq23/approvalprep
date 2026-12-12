# Staging

Every server change runs on a staging copy before production (same pattern as Dream Wedding's
`docs/STAGING.md`, built for Cloudflare Pages).

## What staging is

| | Production | Staging |
|---|---|---|
| Pages environment | production (`main`, approvalprep.com) | preview: the `staging` branch deployment, `https://staging.approvalprep.pages.dev`, and every branch preview |
| D1 `PRODUCTS_DB` | `approvalprep-products` | `approvalprep-products-staging` (its own; migrations applied on every release) |
| KV `PRODUCTS_KV` | `fef8ffa8…` | `4d834e23…` (preview namespace) |
| R2 `PRODUCT_ASSETS_R2` | `approvalprep-product-assets` | `approvalprep-product-assets-preview` |
| Stripe | live key | TEST key only (`STRIPE_MODE` `test`, preview secret `STRIPE_SECRET_KEY` = vault `STRIPE_APPROVALPREP_TEST_SECRET`) |
| Email, admin, review codes | set | not set: staging cannot email anyone or open the admin |
| Search | indexed | `X-Robots-Tag: noindex` on every `*.pages.dev` response (`functions/_middleware.js`) |

All of it is `[env.preview]` in `wrangler.toml`; `[env.production]` is production. $0 more.

**Stripe TEST only, enforced twice.** `functions/_middleware.js` refuses every request on staging
(`APP_ENV` `staging`) with a 503 `NAMED STOP [STAGING_STRIPE_NOT_TEST]` when the Stripe mode is not
`test` or the key is live. And the smoke fails on a `cs_live_` checkout session.

## The deploy path

`.github/workflows/release.yml` is the **only production deployer**. It runs on every push to `main`,
every 30 minutes (bot commits pushed with `GITHUB_TOKEN` start no workflow; a run whose commit
production already serves stops after one read), and by hand. It builds once (`npm run build`), then
`scripts/deploy/staging-release.mjs --production`:

1. applies every file in `migrations/` to the staging D1,
2. deploys `dist/` to the `staging` branch (preview environment, staging bindings), marked
   `STAGING_CANDIDATE:<sha>`,
3. runs the **TEST smoke** on that deployment: home page 200 with a title and `noindex`;
   `/api/products` answers with live products; `POST /api/create-checkout-session` for
   `letter-of-explanation` makes a Stripe **TEST** session (`cs_test_`). An unreachable host or any
   other answer is a failure. The smoke refuses any host that is not a `*.approvalprep.pages.dev`
   deployment, so it can never touch approvalprep.com.
4. only then deploys the **same** `dist/` to production (`STAGING_GREEN:<sha>`), keeps Pages'
   automatic production builds off, and runs a read-only live check (home and catalog; never a
   checkout on the live site).

Any failure before step 4 exits 1 with a named stop (`STAGING_TOKEN_MISSING`,
`STAGING_MIGRATE_FAILED`, `STAGING_DEPLOY_FAILED`, `STAGING_SMOKE_RED`, `STAGING_LIVE_CHECKOUT`,
...): production is not deployed and the run is red. There is no bypass flag.

**Pages can never deploy production around it.** Pages' automatic production builds are off, and
`npm run build` ends with `scripts/deploy/pages-build-guard.mjs`, which refuses a Pages build of
`main` (`PAGES_PRODUCTION_BUILD_REFUSED`). Branch previews still build on Pages as before.

**The token lives only in GitHub secrets** (`CF_RELEASE_API_TOKEN`, `CF_RELEASE_ACCOUNT_ID`, set from
the vault by name). It is never a Pages or Worker variable: the live server code can read those.

The order and every refusal are pinned by `tests/staging/staging-release.test.mjs`
(`npm run test:staging`, validator `staging-release` in `validate:all`).

## Previews

Every branch preview is a preview-environment deployment, so it reads and writes the staging D1,
KV and R2 with Stripe TEST, never production. (Until 11 Dec 2026 previews shared the production D1.)

## Run it by hand

```sh
npm run build
cd ~/GitHub/boss-os && npm run -s vault:run -- sh -c 'cd ~/GitHub/approvalprep && npm run deploy:staging'
```

That deploys and smokes staging only; production is never deployed from a Mac (`PRODUCTION_FROM_LOCAL`).

## Secrets

Set only from the vault, never typed or echoed. Pages preview (staging): `STRIPE_SECRET_KEY`
(vault `STRIPE_APPROVALPREP_TEST_SECRET`). GitHub Actions: `CF_RELEASE_API_TOKEN` (vault
`CLOUDFLARE_API_TOKEN`) and `CF_RELEASE_ACCOUNT_ID` (vault `CLOUDFLARE_ACCOUNT_ID`). Never put a
Cloudflare token in a Pages or Worker variable, and never copy a production payment, email or admin
secret to staging.
