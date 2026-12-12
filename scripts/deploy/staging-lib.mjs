// Staging release, the pure parts (docs/STAGING.md). staging-release.mjs wires them to wrangler and fetch;
// tests/staging/staging-release.test.mjs proves each one, including every way it must refuse.

export const PROJECT = 'approvalprep';
export const STAGING_BRANCH = 'staging';
export const STAGING_D1 = 'approvalprep-products-staging';
export const STAGING_ALIAS = `https://${STAGING_BRANCH}.${PROJECT}.pages.dev`;
export const SMOKE_SKU = 'letter-of-explanation';

/**
 * What this build must do. Only the Cloudflare Pages build of the production branch runs the staging
 * release (branch previews already run on the staging bindings); --local runs it from a Mac with a vault
 * token. A Pages build that cannot say which branch it is refuses: unknown is never "skip".
 */
export function decide(env = {}, argv = []) {
  if (argv.includes('--local')) return { action: 'run', where: 'local' };
  if (env.CF_PAGES !== '1') return { action: 'skip', reason: 'not a Cloudflare Pages build' };
  const branch = String(env.CF_PAGES_BRANCH || '');
  if (!branch) return { action: 'refuse', stop: 'STAGING_BRANCH_UNKNOWN', reason: 'CF_PAGES is set but CF_PAGES_BRANCH is empty' };
  if (branch !== 'main') return { action: 'skip', reason: `branch preview (${branch}) already runs on the staging bindings` };
  return { action: 'run', where: 'pages' };
}

/** The token the release deploys with. In a Pages build it is only STAGING_DEPLOY_CF_API_TOKEN. */
export function deployCredentials(env = {}, where = 'pages') {
  const token = where === 'local' ? (env.STAGING_DEPLOY_CF_API_TOKEN || env.CLOUDFLARE_API_TOKEN) : env.STAGING_DEPLOY_CF_API_TOKEN;
  const account = env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !account) return { ok: false, stop: 'STAGING_TOKEN_MISSING', reason: `missing ${!token ? 'STAGING_DEPLOY_CF_API_TOKEN' : 'CLOUDFLARE_ACCOUNT_ID'}` };
  return { ok: true, token, account };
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

  // 1. Home page: 200, a title, noindex. A fresh deployment can take a few seconds to answer.
  let home;
  for (let i = 0; i < tries; i++) {
    home = await call('/', { redirect: 'manual' });
    if (home.res?.status === 200) break;
    if (i < tries - 1) await wait(pauseMs);
  }
  const robots = home.res?.headers.get('x-robots-tag') || '';
  checks.push({
    name: 'home',
    ok: home.res?.status === 200 && /<title>[^<]+<\/title>/i.test(home.text || '') && /noindex/i.test(robots),
    detail: home.error || `status ${home.res?.status}, title ${/<title>[^<]+<\/title>/i.test(home.text || '') ? 'yes' : 'no'}, x-robots-tag "${robots}"`,
  });

  // 2. The catalog API answers from the staging bindings with live products.
  const cat = await call('/api/products');
  let count = 0;
  try { count = (JSON.parse(cat.text || '{}').products || []).filter((p) => p.status === 'live').length; } catch {}
  checks.push({ name: 'catalog', ok: cat.res?.status === 200 && count > 0, detail: cat.error || `status ${cat.res?.status}, ${count} live products` });

  // 3. Checkout makes a Stripe TEST session. A live session is the worst answer there is.
  const co = await call('/api/create-checkout-session', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-approvalprep-smoke': 'TEST staging release' },
    body: JSON.stringify({ sku: SMOKE_SKU }),
  });
  let session = '';
  try { session = String(JSON.parse(co.text || '{}').sessionId || ''); } catch {}
  const live = session.startsWith('cs_live_');
  checks.push({
    name: 'checkout',
    ok: co.res?.status === 200 && session.startsWith('cs_test_'),
    detail: co.error || `status ${co.res?.status}, session ${session ? session.slice(0, 8) + '…' : 'none'}${live ? ' LIVE' : ''}`,
  });

  const ok = checks.every((c) => c.ok);
  return { ok, stop: ok ? null : live ? 'STAGING_LIVE_CHECKOUT' : 'STAGING_SMOKE_RED', checks };
}
