#!/usr/bin/env node
// Staging before production (docs/STAGING.md). The last step of `npm run build`.
//
// In the Cloudflare Pages build of `main` (the production deploy) it:
//   1. applies every migration to the STAGING D1 (approvalprep-products-staging),
//   2. deploys this same dist/ to the `staging` branch (the Pages preview environment: staging D1,
//      preview KV and R2, Stripe TEST key),
//   3. runs the TEST smoke there (home 200 + noindex, catalog from D1, a Stripe TEST checkout).
// Any failure exits 1 with a named stop, so the Pages build fails and production is never deployed.
// Branch previews and every non-Pages run (CI, a laptop build) skip it. `--local` runs it from a Mac:
//   cd ~/GitHub/boss-os && npm run -s vault:run -- sh -c 'cd <repo> && node scripts/deploy/staging-release.mjs --local'
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { decide, deployCredentials, deploymentUrlFrom, smoke, PROJECT, STAGING_BRANCH, STAGING_D1, STAGING_ALIAS } from './staging-lib.mjs';

const stop = (code, why) => { console.error(`[staging] NAMED STOP [${code}] ${why}. Production is NOT deployed.`); process.exit(1); };

const plan = decide(process.env, process.argv.slice(2));
if (plan.action === 'skip') { if (process.env.CF_PAGES === '1') console.log(`[staging] PROBE build sees encrypted vars: ${process.env.STAGING_BUILD_PROBE ? 'yes' : 'no'}`); console.log(`[staging] skip: ${plan.reason}`); process.exit(0); }
if (plan.action === 'refuse') stop(plan.stop, plan.reason);

const creds = deployCredentials(process.env, plan.where);
if (!creds.ok) stop(creds.stop, creds.reason);
if (!fs.existsSync(path.join('dist', 'index.html'))) stop('STAGING_NO_BUILD', 'dist/index.html is missing; run the build first');

const sha = process.env.CF_PAGES_COMMIT_SHA
  || spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
  || 'unknown';
const env = { ...process.env, CLOUDFLARE_API_TOKEN: creds.token, CLOUDFLARE_ACCOUNT_ID: creds.account };
const wrangler = (args) => spawnSync('npx', ['--no-install', 'wrangler', ...args], { env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

console.log(`[staging] ${sha.slice(0, 12)}: migrate ${STAGING_D1}`);
const mig = wrangler(['d1', 'migrations', 'apply', STAGING_D1, '--remote', '--env', 'preview']);
if (mig.status !== 0) stop('STAGING_MIGRATE_FAILED', (mig.stderr || mig.stdout || '').trim().split('\n').slice(-3).join(' | '));

console.log(`[staging] deploy dist/ to ${PROJECT} branch ${STAGING_BRANCH}`);
const dep = wrangler(['pages', 'deploy', 'dist', '--project-name', PROJECT, '--branch', STAGING_BRANCH,
  '--commit-hash', sha, '--commit-message', `STAGING_CANDIDATE:${sha}`, '--commit-dirty=true']);
const out = `${dep.stdout || ''}\n${dep.stderr || ''}`;
if (dep.status !== 0) stop('STAGING_DEPLOY_FAILED', out.trim().split('\n').slice(-3).join(' | '));
const url = deploymentUrlFrom(out);
if (!url) stop('STAGING_URL_UNKNOWN', 'wrangler printed no staging deployment URL');

console.log(`[staging] TEST smoke on ${url} (alias ${STAGING_ALIAS})`);
const result = await smoke(url);
for (const c of result.checks) console.log(`[staging]   ${c.ok ? 'ok  ' : 'FAIL'} ${c.name}: ${c.detail}`);
if (!result.ok) stop(result.stop, `TEST smoke failed on ${url}`);
console.log(`[staging] STAGING_GREEN:${sha} ${url}`);
