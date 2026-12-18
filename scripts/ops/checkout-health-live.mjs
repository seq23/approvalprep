// The post-deploy live check's reader for GET /api/health/checkout (functions/api/health/checkout.js).
// One reader for the live check and the validator that proves it goes red (scripts/validate/checkout-health.mjs).

/** null when checkout is healthy, else the NAMED STOP line. Only 200 + status OK + at least one product passes. */
export function checkoutHealthProblem(base, status, body) {
  const b = body && typeof body === "object" ? body : {};
  if (status === 200 && b.status === "OK" && b.checked > 0) return null;
  const broken = Array.isArray(b.broken) ? b.broken.join(", ") : "";
  return `NAMED STOP [CHECKOUT_NOT_CONFIGURED] ${base}/api/health/checkout answered ${status || "nothing"} status=${b.status ?? "none"} checked=${b.checked ?? 0}${broken ? ` broken=${broken}` : ""}; fix the Stripe setting or price named, then redeploy`;
}
