import { listD1Products } from './catalog.js';
import { assertStripeModeMatchesKey } from './stripe.js';

// Whether every product on sale can open a checkout, read from Stripe itself (18 Dec 2026: a site that sells must
// fail its own post-deploy check the same hour a product loses its checkout). Read-only: one GET /v1/prices/<id>
// per product, never a payment, never a write. Each product on sale is the same set /api/products shows
// (live + public); each must have a price id for the configured mode that Stripe resolves as active, in the
// product's currency and amount, with livemode matching the mode. Anything that cannot be read is BROKEN.
// Names only: the result never carries a price id, a key or Stripe's error text.
export const HEALTH_CACHE_MS = 60_000;
let cached = null;

export function priceIdFor(product, mode) {
  return mode === 'live' ? product.stripeLivePriceId : product.stripeTestPriceId;
}

/** Product ids that cannot check out. `fetchImpl` is injectable for tests. */
export async function checkoutHealth(env, { fetchImpl = fetch, listProducts = listD1Products } = {}) {
  let products;
  try { products = await listProducts(env, false); } catch { return { status: 'BROKEN', checked: 0, broken: ['catalog'] }; }
  if (!Array.isArray(products) || !products.length) return { status: 'BROKEN', checked: 0, broken: ['catalog'] };
  let mode;
  try { mode = assertStripeModeMatchesKey(env); } catch { return { status: 'BROKEN', checked: products.length, broken: products.map((p) => p.id) }; }
  const wantLive = mode === 'live';
  const verdicts = await Promise.all(products.map(async (p) => {
    const priceId = priceIdFor(p, mode);
    if (!priceId || !/^price_[A-Za-z0-9]+$/.test(priceId)) return false;
    try {
      const res = await fetchImpl(`https://api.stripe.com/v1/prices/${priceId}`, { headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}` } });
      if (!res.ok) return false;
      const price = await res.json();
      return price?.active === true && price.livemode === wantLive
        && String(price.currency || '').toLowerCase() === String(p.currency || 'usd').toLowerCase()
        && price.unit_amount === p.priceCents;
    } catch { return false; }
  }));
  const broken = products.filter((_, i) => !verdicts[i]).map((p) => p.id);
  return { status: broken.length ? 'BROKEN' : 'OK', checked: products.length, broken };
}

export async function cachedCheckoutHealth(env, opts = {}, now = Date.now()) {
  if (cached && now - cached.at < HEALTH_CACHE_MS) return cached.value;
  const value = await checkoutHealth(env, opts);
  cached = { at: now, value };
  return value;
}
export function resetCheckoutHealthCache() { cached = null; }
