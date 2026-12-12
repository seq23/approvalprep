#!/usr/bin/env node
// Staging, then production (docs/STAGING.md). Run by .github/workflows/release.yml on every push to
// main (and every 30 minutes, so bot commits pushed with GITHUB_TOKEN, which start no workflow, still
// go out). The Cloudflare token comes from GitHub secrets only; it is never put in a Pages runtime.
//
//   1. applies every migration to the STAGING D1 (approvalprep-products-staging),
//   2. deploys dist/ to the `staging` branch (preview environment: staging D1, preview KV and R2,
//      Stripe TEST key) and runs the TEST smoke there,
//   3. only if all of that is green and --production was given on main: deploys the SAME dist/ to
//      production, keeps Pages' automatic production builds OFF, then a read-only live check.
// Any failure exits 1 with a named stop before production is touched, and the run is red.
// From a Mac, staging only:
//   cd ~/GitHub/boss-os && npm run -s vault:run -- sh -c 'cd <repo> && npm run deploy:staging'
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  releasePlan, deployCredentials, deploymentUrlFrom, smoke, liveCheck, productionIsAt,
  PROJECT, STAGING_BRANCH, STAGING_D1, STAGING_ALIAS,
} from './staging-lib.mjs';

const argv = process.argv.slice(2);
const stop = (code, why) => { console.error(`[release] NAMED STOP [${code}] ${why}. Production is NOT deployed.`); process.exit(1); };

const plan = releasePlan(process.env, argv);
if (plan.action === 'refuse') stop(plan.stop, plan.reason);
const creds = deployCredentials(process.env);
if (!creds.ok) stop(creds.stop, creds.reason);

// The commit actually checked out and built (a queued run checks out the newest main, not GITHUB_SHA).
const sha = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
if (!/^[0-9a-f]{40}$/.test(sha)) stop('COMMIT_UNKNOWN', 'no 40-character commit sha');
const api = `https://api.cloudflare.com/client/v4/accounts/${creds.account}/pages/projects/${PROJECT}`;
const cf = async (pathname = '', init = {}) => {
  const res = await fetch(`${api}${pathname}`, { ...init, headers: { authorization: `Bearer ${creds.token}`, 'content-type': 'application/json', ...(init.headers || {}) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.success) throw new Error(`Cloudflare API ${res.status} ${JSON.stringify(body.errors || []).slice(0, 200)}`);
  return body.result;
};

// --check-only: does production already serve this commit? (The scheduled run stops here when it does.)
if (argv.includes('--check-only')) {
  let at = null;
  try { at = productionIsAt(await cf('/deployments?env=production&per_page=5'), sha); } catch (e) { console.log(`[release] production commit unreadable (${e.message}): releasing`); }
  const out = process.env.GITHUB_OUTPUT;
  if (out) fs.appendFileSync(out, `current=${at === true ? 'true' : 'false'}\n`);
  console.log(`[release] production ${at === true ? 'already serves' : 'does not serve'} ${sha.slice(0, 12)}`);
  process.exit(0);
}

if (!fs.existsSync(path.join('dist', 'index.html'))) stop('STAGING_NO_BUILD', 'dist/index.html is missing; run npm run build first');
const env = { ...process.env, CLOUDFLARE_API_TOKEN: creds.token, CLOUDFLARE_ACCOUNT_ID: creds.account };
const wrangler = (args) => spawnSync('npx', ['--no-install', 'wrangler', ...args], { env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const tail = (r) => `${r.stdout || ''}\n${r.stderr || ''}`.trim().split('\n').slice(-3).join(' | ');

console.log(`[release] ${sha.slice(0, 12)}: migrate ${STAGING_D1}`);
const mig = wrangler(['d1', 'migrations', 'apply', STAGING_D1, '--remote', '--env', 'preview']);
if (mig.status !== 0) stop('STAGING_MIGRATE_FAILED', tail(mig));

console.log(`[release] deploy dist/ to ${PROJECT} branch ${STAGING_BRANCH}`);
const dep = wrangler(['pages', 'deploy', 'dist', '--project-name', PROJECT, '--branch', STAGING_BRANCH,
  '--commit-hash', sha, '--commit-message', `STAGING_CANDIDATE:${sha}`, '--commit-dirty=true']);
if (dep.status !== 0) stop('STAGING_DEPLOY_FAILED', tail(dep));
const url = deploymentUrlFrom(`${dep.stdout || ''}\n${dep.stderr || ''}`);
if (!url) stop('STAGING_URL_UNKNOWN', 'wrangler printed no staging deployment URL');

console.log(`[release] TEST smoke on ${url} (alias ${STAGING_ALIAS})`);
const result = await smoke(url);
for (const c of result.checks) console.log(`[release]   ${c.ok ? 'ok  ' : 'FAIL'} ${c.name}: ${c.detail}`);
if (!result.ok) stop(result.stop, `TEST smoke failed on ${url}`);
console.log(`[release] STAGING_GREEN:${sha} ${url}`);
if (!plan.production) { console.log('[release] staging only: production not touched'); process.exit(0); }

console.log('[release] deploy the same dist/ to production');
const prod = wrangler(['pages', 'deploy', 'dist', '--project-name', PROJECT, '--branch', 'main',
  '--commit-hash', sha, '--commit-message', `STAGING_GREEN:${sha}`, '--commit-dirty=true']);
if (prod.status !== 0) { console.error(`[release] NAMED STOP [PRODUCTION_DEPLOY_FAILED] ${tail(prod)}`); process.exit(1); }
// Pages' own automatic production builds stay OFF: this workflow is the only production deployer
// (a Pages build of main is refused by pages-build-guard.mjs anyway, so left on it only shows red checks).
try {
  const project = await cf();
  if (project.source?.config?.production_deployments_enabled !== false) {
    await cf('', { method: 'PATCH', body: JSON.stringify({ source: { config: { production_deployments_enabled: false } } }) });
    console.log('[release] turned OFF Pages automatic production builds (this workflow deploys production)');
  }
} catch (e) { console.error(`[release] NAMED STOP [PAGES_SETTINGS_UNREADABLE] production is deployed, but Pages automatic production builds could not be checked: ${e.message}`); process.exit(1); }
const live = await liveCheck();
for (const c of live.checks) console.log(`[release]   ${c.ok ? 'ok  ' : 'FAIL'} ${c.name}: ${c.detail}`);
if (!live.ok) { console.error('[release] NAMED STOP [LIVE_CHECK_RED] production deployed but the live check failed'); process.exit(1); }
console.log(`[release] PRODUCTION_LIVE:${sha}`);
