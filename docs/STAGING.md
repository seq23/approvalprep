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

Cloudflare Pages builds `main` with `npm run build` (the project's build command). The last step of
that script is `scripts/deploy/staging-release.mjs`. In the Pages build of `main` only, it:

1. applies every file in `migrations/` to the staging D1,
2. deploys the same `dist/` to the `staging` branch (preview environment, staging bindings), marked
   `STAGING_CANDIDATE:<sha>`,
3. runs the **TEST smoke** on that deployment: home page 200 with a title and `noindex`;
   `/api/products` answers with live products; `POST /api/create-checkout-session` for
   `letter-of-explanation` makes a Stripe **TEST** session (`cs_test_`). An unreachable host or any
   other answer is a failure. The smoke refuses any host that is not a `*.approvalprep.pages.dev`
   deployment, so it can never touch approvalprep.com.

Any failure exits 1 with a named stop (`STAGING_TOKEN_MISSING`, `STAGING_MIGRATE_FAILED`,
`STAGING_DEPLOY_FAILED`, `STAGING_SMOKE_RED`, `STAGING_LIVE_CHECKOUT`, ...). The Pages build fails, so
**production is never deployed** and the "Cloudflare Pages" check on the commit turns red. There is no
bypass flag. Bot commits to `main` go through the same path, because it runs inside the Pages build.

The Pages build of `main` deploys with the production secret `STAGING_DEPLOY_CF_API_TOKEN` (and the
plain var `CLOUDFLARE_ACCOUNT_ID`); branch previews never see it. Branch builds and CI skip the
release (`[staging] skip: ...`); a Pages build that cannot name its branch refuses.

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

## Secrets

Set only from the vault, never typed or echoed. Preview (staging): `STRIPE_SECRET_KEY`
(vault `STRIPE_APPROVALPREP_TEST_SECRET`). Production: `STAGING_DEPLOY_CF_API_TOKEN`
(vault `CLOUDFLARE_API_TOKEN`). Never copy a production payment, email or admin secret to staging.
