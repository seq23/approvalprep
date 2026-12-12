// Staging release, the pure parts (docs/STAGING.md). staging-release.mjs wires them to wrangler and fetch;
// tests/staging/staging-release.test.mjs proves each one, including every way it must refuse.

export const PROJECT = 'approvalprep';
export const STAGING_BRANCH = 'staging';
export const STAGING_D1 = 'approvalprep-products-staging';
export const STAGING_ALIAS = `https://${STAGING_BRANCH}.${PROJECT}.pages.dev`;
export const SMOKE_SKU = 'letter-of-explanation';

/**
 * What this run may do. The release runs in GitHub Actions (.github/workflows/release.yml), never in a
 * Cloudflare runtime or build, so the Cloudflare token lives only in GitHub secrets. Production is
 * deployed only from main with --production; --local (a Mac, vault token) deploys staging only.
 * Anything else refuses: unknown is never "go".
 */
export function releasePlan(env = {}, argv = []) {
  if (argv.includes('--local')) {
    if (argv.includes('--production')) return { action: 'refuse', stop: 'PRODUCTION_FROM_LOCAL', reason: 'production is deployed only by the release workflow' };
    return { action: 'run', production: false, where: 'local' };
  }
  if (env.GITHUB_ACTIONS !== 'true') return { action: 'refuse', stop: 'RELEASE_OUTSIDE_ACTIONS', reason: 'run it from the release workflow, or with --local for staging only' };
  const production = argv.includes('--production');
  if (production && env.GITHUB_REF !== 'refs/heads/main') return { action: 'refuse', stop: 'PRODUCTION_NOT_MAIN', reason: `production deploys only from main, not ${env.GITHUB_REF || 'an unknown ref'}` };
  return { action: 'run', production, where: 'actions' };
}

/**
 * The last step of `npm run build`. A Cloudflare Pages build of the production branch would deploy
 * production without staging, so it is refused; branch previews (the staging environment) and every
 * non-Pages build pass. A Pages build that cannot name its branch refuses.
 */
export function pagesBuildGuard(env = {}) {
  if (env.CF_PAGES !== '1') return { ok: true, reason: 'not a Cloudflare Pages build' };
  const branch = String(env.CF_PAGES_BRANCH || '');
  if (!branch) return { ok: false, stop: 'STAGING_BRANCH_UNKNOWN', reason: 'CF_PAGES is set but CF_PAGES_BRANCH is empty' };
  if (branch === 'main') return { ok: false, stop: 'PAGES_PRODUCTION_BUILD_REFUSED', reason: 'production is deployed only by the release workflow, after staging is green' };
  return { ok: true, reason: `branch preview (${branch}) runs on the staging bindings` };
}

/** The token the release deploys with: GitHub secrets in Actions, the vault on a Mac. Never a runtime var. */
export function deployCredentials(env = {}) {
  const token = env.CLOUDFLARE_API_TOKEN;
  const account = env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !account) return { ok: false, stop: 'STAGING_TOKEN_MISSING', reason: `missing ${!token ? 'CLOUDFLARE_API_TOKEN' : 'CLOUDFLARE_ACCOUNT_ID'}` };
  return { ok: true, token, account };
}

/** Production is already serving this commit (the scheduled run then has nothing to do). */
export function productionIsAt(deployments, sha) {
  const prod = (deployments || []).find((d) => d.environment === 'production' && d.latest_stage?.status === 'success');
  if (!prod) return null;
  return prod.deployment_trigger?.metadata?.commit_hash === sha;
}

/** The deployment URL wrangler printed, only if it is a staging host of this project. */
export function deploymentUrlFrom(output = '') {
  const urls = String(output).match(/https:\/\/[a-z0-9-]+\.approvalprep\.pages\.dev\b/g) || [];
  return urls.find((u) => isStagingHost(u)) || null;
}

/** A host the smoke may hit: a preview deployment of this Pages project, never the live domain. */
export function isStagingHost(url) {
  let host;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return false; }
  return host.endsWith(`.${PROJECT}.pages.dev`) && host !== `${PROJECT}.pages.dev`;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The TEST smoke. Every check must answer exactly as expected; a network error, a timeout or any other
 * answer is a failure, never a pass. Returns { ok, checks: [{ name, ok, detail }] }.
 */
export async function smoke(baseUrl, { fetchImpl = fetch, tries = 6, pauseMs = 5000 } = {}) {
  if (!isStagingHost(baseUrl)) {
    return { ok: false, stop: 'STAGING_HOST_REFUSED', checks: [{ name: 'host', ok: false, detail: `${baseUrl} is not a staging host of ${PROJECT}` }] };
  }
  const base = baseUrl.replace(/\/$/, '');
  const checks = [];
  const call = async (path, init) => {
    try {
      const res = await fetchImpl(`${base}${path}`, { ...init, signal: AbortSignal.timeout(20000) });
      return { res, text: await res.text() };
    } catch (e) {
      return { error: String(e?.message || e) };
    }
  };

  // A fresh deployment can answer 404 on one route for a few seconds while another already works
  // (seen 11 Dec 2026: home and catalog 200, checkout 404, then 200), so each check gets its own tries.
  const retry = async (fn) => {
    let r;
    for (let i = 0; i < tries; i++) {
      r = await fn();
      if (r.ok) return r;
      if (i < tries - 1) await wait(pauseMs);
    }
    return r;
  };

  // 1. Home page: 200, a title, noindex.
  checks.push(await retry(async () => {
    const home = await call('/', { redirect: 'manual' });
    const robots = home.res?.headers.get('x-robots-tag') || '';
    const title = /<title>[^<]+<\/title>/i.test(home.text || '');
    return { name: 'home', ok: home.res?.status === 200 && title && /noindex/i.test(robots), detail: home.error || `status ${home.res?.status}, title ${title ? 'yes' : 'no'}, x-robots-tag "${robots}"` };
  }));

  // 2. The catalog API answers from the staging bindings with live products.
  checks.push(await retry(async () => {
    const cat = await call('/api/products');
    let count = 0;
    try { count = (JSON.parse(cat.text || '{}').products || []).filter((p) => p.status === 'live').length; } catch {}
    return { name: 'catalog', ok: cat.res?.status === 200 && count > 0, detail: cat.error || `status ${cat.res?.status}, ${count} live products` };
  }));

  // 3. Checkout makes a Stripe TEST session. A live session is the worst answer there is: never retried.
  let live = false;
  checks.push(await retry(async () => {
    if (live) return { name: 'checkout', ok: false, detail: 'LIVE session' };
    const co = await call('/api/create-checkout-session', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-approvalprep-smoke': 'TEST staging release' },
      body: JSON.stringify({ sku: SMOKE_SKU }),
    });
    let session = '';
    try { session = String(JSON.parse(co.text || '{}').sessionId || ''); } catch {}
    live = session.startsWith('cs_live_');
    return { name: 'checkout', ok: co.res?.status === 200 && session.startsWith('cs_test_'), detail: co.error || `status ${co.res?.status}, session ${session ? session.slice(0, 8) + '…' : 'none'}${live ? ' LIVE' : ''}` };
  }));

  const ok = checks.every((c) => c.ok);
  return { ok, stop: ok ? null : live ? 'STAGING_LIVE_CHECKOUT' : 'STAGING_SMOKE_RED', checks };
}

export const PRODUCTION_URL = 'https://approvalprep.com';

/**
 * Read-only check of production after the deploy: the home page and the catalog answer. It never makes
 * a checkout on the live site. Same rule as the smoke: an outage or a wrong answer is a failure.
 */
export async function liveCheck({ fetchImpl = fetch, tries = 6, pauseMs = 10000 } = {}) {
  const checks = [];
  for (const [name, path, test] of [
    ['live home', '/', (res, text) => res.status === 200 && /<title>[^<]+<\/title>/i.test(text)],
    ['live catalog', '/api/products', (res, text) => { try { return res.status === 200 && (JSON.parse(text).products || []).some((p) => p.status === 'live'); } catch { return false; } }],
  ]) {
    let ok = false; let detail = '';
    for (let i = 0; i < tries && !ok; i++) {
      try {
        const res = await fetchImpl(`${PRODUCTION_URL}${path}`, { signal: AbortSignal.timeout(20000) });
        const text = await res.text();
        ok = test(res, text); detail = `status ${res.status}`;
      } catch (e) { detail = String(e?.message || e); }
      if (!ok && i < tries - 1) await new Promise((r) => setTimeout(r, pauseMs));
    }
    checks.push({ name, ok, detail });
  }
  return { ok: checks.every((c) => c.ok), checks };
}
