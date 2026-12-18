import { cachedCheckoutHealth } from '../../_runtime/checkout-health.js';

// GET /api/health/checkout: 200 {"status":"OK"} only while every product on sale resolves to an active Stripe price
// in the configured mode; 503 {"status":"BROKEN","broken":[product ids]} otherwise. Read-only, no secrets or price
// ids in the body, result cached 60 s per isolate so a loop of requests is not a loop of Stripe calls.
// scripts/ops/post-deploy-live-check.mjs reads it after every deploy (NAMED STOP [CHECKOUT_NOT_CONFIGURED]).
export async function onRequestGet({ env }) {
  const health = await cachedCheckoutHealth(env);
  return new Response(JSON.stringify(health), {
    status: health.status === 'OK' ? 200 : 503,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}
