#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { root, exists, fail } from "./_common.mjs";

if (exists("src/pages/api/create-checkout-session.ts") || exists("src/pages/api/verify-download.ts") || exists("src/pages/api/resend-download-email.ts")) {
  fail("[payment] static Astro POST API handlers are forbidden in output:static; use Cloudflare Pages Functions");
}

for (const file of ["functions/api/create-checkout-session.js", "functions/api/verify-download.js", "functions/api/resend-download-email.js"]) {
  if (!exists(file)) fail("[payment] missing Cloudflare Pages Function " + file);
}

const publicDownloads = path.join(root, "public/downloads");
if (exists("public/downloads")) {
  const publicFiles = [];
  function walkPublicDownloads(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walkPublicDownloads(full);
      else publicFiles.push(full);
    }
  }
  walkPublicDownloads(publicDownloads);
  for (const file of publicFiles) {
    const rel = path.relative(root, file);
    if (/\.(pdf|docx)$/i.test(file) || !rel.startsWith("public/downloads/free-checklists/")) {
      fail(`[payment] paid download assets must not be deployed from public/downloads: ${rel}`);
    }
  }
}
const verify = fs.readFileSync(path.join(root, "functions/api/verify-download.js"), "utf8");
if (!verify.includes("PAYMENT_NOT_COMPLETED") || !verify.includes("PAYMENT_PENDING")) fail("[payment] verify endpoint must distinguish unpaid sessions from pending Stripe verification");
if (!verify.includes("findPaidEntitlement") || !verify.includes('status: "VERIFIED"')) fail("[payment] verify endpoint must support paid entitlement lookup before releasing downloads");
if (!verify.includes("/api/download-file")) fail("[payment] verified downloads must use entitlement-protected API links");
const checkout = fs.readFileSync(path.join(root, "functions/api/create-checkout-session.js"), "utf8");
if (!checkout.includes("metadata[sku]")) fail("[payment] checkout must write sku metadata used by verification");
if (!checkout.includes("discount_code") || !checkout.includes("promotion_codes") || !checkout.includes("allow_promotion_codes")) fail("[payment] checkout must support Stripe promotion codes and optional customer-entered discount code");
const webhook = fs.readFileSync(path.join(root, "functions/api/stripe-webhook.js"), "utf8");
if (!webhook.includes("stripe-signature") || !webhook.includes("STRIPE_WEBHOOK_SECRET")) fail("[payment] Stripe webhook must verify signatures");
const layout = fs.readFileSync(path.join(root, "src/layouts/BaseLayout.astro"), "utf8");
// Rendered success-page check: run the actual BaseLayout download-panel script in a minimal DOM harness.
// An unpaid session must render a checkout link and zero file links; a verified session must render the
// file links (with PDF/Word labels) plus the optional Studio link.
{
  const slugHtml = fs.readFileSync(path.join(root, "src/pages/[...slug].astro"), "utf8");
  for (const attr of ["data-download-panel", "data-download-status", "data-download-links"]) {
    if (!slugHtml.includes(attr)) fail(`[payment] checkout success page missing required container attribute ${attr}`);
  }
  const marker = layout.indexOf("data-download-panel");
  const openStart = marker >= 0 ? layout.lastIndexOf("<script", marker) : -1;
  const openEnd = openStart >= 0 ? layout.indexOf(">", openStart) : -1;
  const closeStart = marker >= 0 ? layout.indexOf("</script>", marker) : -1;
  const panelScript = openStart >= 0 && closeStart > openEnd ? layout.slice(openEnd + 1, closeStart) : "";
  if (!panelScript) fail("[payment] BaseLayout.astro must include the download-panel client script");
  const makeEl = (tag) => {
    const el = {
      tagName: tag.toUpperCase(),
      className: "",
      href: "",
      type: "",
      disabled: false,
      attrs: {},
      children: [],
      _text: "",
      get textContent() { return this._text; },
      set textContent(v) { this._text = String(v ?? ""); },
      get innerHTML() { return ""; },
      set innerHTML(v) { if (v === "") { this.children = []; this._text = ""; } },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      addEventListener() {},
      appendChild(c) { this.children.push(c); return c; },
      append(...items) { for (const i of items) this.children.push(typeof i === "string" ? { tagName: "#TEXT", _text: i, children: [] } : i); },
      querySelector() { return null; },
    };
    return el;
  };
  const collectAnchors = (node, out = []) => {
    if (!node) return out;
    if (node.tagName === "A") out.push(node);
    for (const c of node.children || []) collectAnchors(c, out);
    return out;
  };
  const renderPanel = async (search, fetchResponse) => {
    const status = makeEl("p");
    const links = makeEl("div");
    const panel = {
      querySelector(sel) {
        if (sel === "[data-download-status]") return status;
        if (sel === "[data-download-links]") return links;
        return null;
      },
    };
    const listeners = [];
    const ctx = {
      URL,
      URLSearchParams,
      encodeURIComponent,
      setTimeout,
      Promise,
      window: { location: { origin: "https://approvalprep.com", search, pathname: "/credit-letter-kit-download" } },
      document: {
        createElement: makeEl,
        querySelector: (sel) => (sel === "[data-download-panel]" ? panel : null),
        querySelectorAll: () => [],
        addEventListener: (evt, fn) => { if (evt === "DOMContentLoaded") listeners.push(fn); },
      },
      fetch: async () => fetchResponse,
    };
    vm.runInNewContext(panelScript, ctx);
    for (const fn of listeners) await fn();
    return { status, links, anchors: collectAnchors(links) };
  };

  // 1. Unpaid session: shows a checkout link (/pricing) and NO file link.
  const unpaid = await renderPanel("?session_id=cs_unpaid_1&sku=credit-letter-kit", {
    ok: false,
    status: 403,
    json: async () => ({ status: "PAYMENT_NOT_COMPLETED", message: "Payment is not completed." }),
  });
  const hasCheckoutLink = unpaid.anchors.some((a) => /^\/pricing\b/.test(a.href));
  const unpaidFileLinks = unpaid.anchors.filter((a) => /\/api\/download-file|\/downloads\/|\.(pdf|docx)(\?|$)/i.test(a.href));
  if (!hasCheckoutLink) fail("[payment] unpaid success-page render must show a checkout link (/pricing)");
  if (unpaidFileLinks.length > 0) fail("[payment] unpaid success-page render must show no file link, got: " + unpaidFileLinks.map((a) => a.href).join(", "));
  if (!unpaid.status.textContent.trim()) fail("[payment] unpaid success-page render must display a status message");

  // 2. Verified session: shows protected file links (PDF + Word) and the optional Studio link.
  const verified = await renderPanel("?session_id=cs_paid_1&sku=credit-letter-kit", {
    ok: true,
    status: 200,
    json: async () => ({
      status: "VERIFIED",
      files: [
        "/api/download-file?session_id=cs_paid_1&type=pdf",
        "/api/download-file?session_id=cs_paid_1&type=docx",
      ],
    }),
  });
  const pdfLink = verified.anchors.find((a) => a.href.includes("type=pdf"));
  const docxLink = verified.anchors.find((a) => a.href.includes("type=docx"));
  const studioLink = verified.anchors.find((a) => a.href.startsWith("/letter-writing-studio"));
  if (!pdfLink || !/pdf/i.test(pdfLink.textContent)) fail("[payment] verified success-page render must label the PDF download link as PDF");
  if (!docxLink || !/word|docx/i.test(docxLink.textContent)) fail("[payment] verified success-page render must label the DOCX download link as Word");
  if (!studioLink) fail("[payment] verified success-page render must include the optional Studio prefill link");
}
// Buy buttons: the promo code is sent, and coming Back from Stripe leaves the button ready again.
{
  const { beginCheckout, restoreCheckoutButtons, OPENING_LABEL } = await import("../../src/lib/checkoutButtons.mjs");
  if (!fs.readFileSync(path.join(root, "src/lib/checkoutButtons.mjs"), "utf8").includes("discount_code")) fail("[payment] checkout JS must submit discount_code when present");
  if (!layout.includes("initCheckoutButtons")) fail("[payment] the layout must start the Buy buttons");
  const button = { dataset: {}, textContent: "Buy Credit Letter Kit — $19", disabled: false };
  beginCheckout(button); beginCheckout(button);
  if (!button.disabled || button.textContent !== OPENING_LABEL) fail("[payment] a pressed Buy button must show it is opening the payment page");
  restoreCheckoutButtons([button]);
  if (button.disabled || button.textContent !== "Buy Credit Letter Kit — $19" || "label" in button.dataset) fail("[payment] back from Stripe must restore the Buy button");
  // A checkout that cannot open tells the customer what happened and what to do, in a sentence.
  // A dropped connection used to print the browser's own "Failed to fetch" under the button.
  const { openCheckout } = await import("../../src/lib/checkoutButtons.mjs");
  const said = async (fetchImpl) => { try { await openCheckout(fetchImpl, {}); return ""; } catch (error) { return error.message; } };
  const dropped = await said(async () => { throw new TypeError("Failed to fetch"); });
  const serverDown = await said(async () => ({ ok: false, json: async () => { throw new Error("not json"); } }));
  const refused = await said(async () => ({ ok: false, json: async () => ({ message: "That promo code is not active." }) }));
  for (const text of [dropped, serverDown]) {
    if (/fetch|TypeError|undefined|not json/i.test(text) || !/not been charged/.test(text) || !/again/.test(text)) fail("[payment] a failed checkout must say plainly what happened and what to do, got: " + JSON.stringify(text));
  }
  if (refused !== "That promo code is not active.") fail("[payment] the server's own checkout message must reach the customer");
  if (await openCheckout(async () => ({ ok: true, json: async () => ({ checkoutUrl: "https://checkout.stripe.com/x" }) }), {}) !== "https://checkout.stripe.com/x") fail("[payment] a good checkout must return Stripe's page");
}
if (!layout.includes('fetch("/api/resend-download-email"')) fail("[payment] the verified download page must offer to email the download link again");
const slugPage = fs.readFileSync(path.join(root, "src/pages/[...slug].astro"), "utf8");
if (!slugPage.includes("data-discount-code")) fail("[payment] pricing page must keep the promo code field");
// Money leak guard: no test or 100%-off code is ever printed to customers. Scans every source that
// can reach a page or an API response, and the built site when it exists.
{
  const leak = /TEST100|test-mode|test mode fulfil/i;
  const walk = (dir) => fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]) : [];
  const sources = [...walk(path.join(root, "src")), ...walk(path.join(root, "functions")), ...walk(path.join(root, "public"))].filter((f) => /\.(astro|js|mjs|ts|json|md|mdx|html|txt)$/.test(f));
  const built = walk(path.join(root, "dist")).filter((f) => f.endsWith(".html"));
  if (sources.length < 20) fail("[payment] test-code leak guard read too few source files: " + sources.length);
  for (const file of [...sources, ...built]) {
    if (leak.test(fs.readFileSync(file, "utf8"))) fail("[payment] customer-visible test or 100%-off code text in " + path.relative(root, file));
  }
}
// The checkout E2E must never run a discount code against live Stripe.
{
  const { discountCheckDecision } = await import("../ops/checkout-e2e-discount-guard.mjs");
  if (discountCheckDecision({ code: "ANYCODE", fullPriceSessionId: "cs_live_abc" }).run !== false) fail("[payment] checkout E2E must refuse the discount path against live Stripe");
  if (discountCheckDecision({ code: "ANYCODE", fullPriceSessionId: "" }).run !== false) fail("[payment] checkout E2E must refuse the discount path when the Stripe mode is unknown");
  if (discountCheckDecision({ code: "", fullPriceSessionId: "cs_test_abc" }).run !== false) fail("[payment] checkout E2E must not invent a discount code");
  if (discountCheckDecision({ code: "ANYCODE", fullPriceSessionId: "cs_test_abc" }).run !== true) fail("[payment] checkout E2E must still run the discount path in Stripe test mode");
}

// A full refund closes the downloads: charge.refunded revokes the entitlement, and neither download
// path may reopen it through the Stripe fallback (a refunded session still says "paid").
{
  const rows = new Map();
  const db = { prepare(sql) { return { bind(...a) { return {
    async first() {
      const r = rows.get(a[0]);
      if (!r) return null;
      if (/revoked_at IS NULL/.test(sql) && r.revoked_at) return null;
      if (/revoked_at IS NOT NULL/.test(sql) && !r.revoked_at) return null;
      return r;
    },
    async run() {
      if (/^UPDATE download_entitlements SET revoked_at/.test(sql)) { const r = rows.get(a[1]); if (r) r.revoked_at = a[0]; }
      else if (/INSERT OR REPLACE INTO download_entitlements/.test(sql)) rows.set(a[1], { id: a[0], stripe_session_id: a[1], product_id: a[2], payment_status: a[4], expires_at: a[8], revoked_at: null });
      else if (/INSERT INTO download_entitlements/.test(sql)) rows.set(a[1], { id: a[0], stripe_session_id: a[1], product_id: a[2], payment_status: a[4], expires_at: a[8], revoked_at: a[9] });
      return { meta: { changes: 1 } };
    } }; } }; } };
  const r2 = { async get() { return { body: "file" }; } };
  const env = { PRODUCTS_DB: db, PRODUCT_ASSETS_R2: r2, STRIPE_SECRET_KEY: "sk_test_x", STRIPE_MODE: "test", STRIPE_WEBHOOK_SECRET: "whsec_test" };
  const sku = "credit-letter-kit";
  const session = (id) => ({ id, object: "checkout.session", status: "complete", payment_status: "paid", amount_total: 1900, currency: "usd", metadata: { sku }, client_reference_id: sku, payment_intent: "pi_" + id });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    const listed = u.match(/checkout\/sessions\?payment_intent=pi_([^&]+)/);
    const body = listed ? { data: [session(decodeURIComponent(listed[1]))] } : session(decodeURIComponent(u.split("/checkout/sessions/")[1]));
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const crypto = await import("node:crypto");
    const { onRequestPost: webhook } = await import("../../functions/api/stripe-webhook.js");
    const { onRequestPost: verifyPost } = await import("../../functions/api/verify-download.js");
    const { onRequestGet: downloadGet } = await import("../../functions/api/download-file.js");
    const deliver = async (event) => {
      const raw = JSON.stringify(event); const t = Math.floor(Date.now() / 1000);
      const sig = crypto.createHmac("sha256", env.STRIPE_WEBHOOK_SECRET).update(`${t}.${raw}`).digest("hex");
      return webhook({ env, request: new Request("https://x/api/stripe-webhook", { method: "POST", headers: { "stripe-signature": `t=${t},v1=${sig}` }, body: raw }) });
    };
    const verify = (sid) => verifyPost({ env, request: new Request("https://x/api/verify-download", { method: "POST", body: JSON.stringify({ sku, session_id: sid }) }) });
    const download = (sid) => downloadGet({ env, request: new Request(`https://x/api/download-file?session_id=${sid}&type=pdf`) });
    const refund = (sid, refunded = true) => deliver({ id: "evt_r_" + sid, type: "charge.refunded", data: { object: { id: "ch_" + sid, refunded, payment_intent: "pi_" + sid } } });

    // Paid, then fully refunded: both paths lock, and replaying the paid event does not reopen it.
    await deliver({ id: "evt_paid", type: "checkout.session.completed", data: { object: session("cs_test_paid") } });
    if ((await download("cs_test_paid")).status !== 200) fail("[payment] a paid purchase must download before any refund");
    if ((await refund("cs_test_paid")).status !== 200) fail("[payment] charge.refunded must be accepted by the webhook");
    // A test-mode event (signed with the TEST secret) is acknowledged with 200 but opens no download.
    {
      const tenv = { ...env, STRIPE_TEST_WEBHOOK_SECRET: "whsec_testmode" };
      const traw = JSON.stringify({ type: "checkout.session.completed", data: { object: { id: "cs_testmode_only", payment_status: "paid", amount_total: 999, currency: "usd", metadata: {} } } });
      const tt = Math.floor(Date.now() / 1000);
      const tsig = crypto.createHmac("sha256", tenv.STRIPE_TEST_WEBHOOK_SECRET).update(`${tt}.${traw}`).digest("hex");
      const tr = await webhook({ env: tenv, request: new Request("https://x/api/stripe-webhook", { method: "POST", headers: { "stripe-signature": `t=${tt},v1=${tsig}` }, body: traw }) });
      if (tr.status !== 200) fail("[payment] a test-mode webhook event must be acknowledged with 200");
      const row = await db.prepare("SELECT id FROM download_entitlements WHERE stripe_session_id=?").bind("cs_testmode_only").first();
      if (row) fail("[payment] a test-mode webhook event must never open a download");
      const bad = await webhook({ env: tenv, request: new Request("https://x/api/stripe-webhook", { method: "POST", headers: { "stripe-signature": `t=${tt},v1=deadbeef` }, body: traw }) });
      if (bad.status !== 400) fail("[payment] a webhook signed with neither secret must still be refused");
    }
    if ((await verify("cs_test_paid")).status !== 403) fail("[payment] verify-download must lock a fully refunded purchase");
    if ((await download("cs_test_paid")).status !== 403) fail("[payment] download-file must lock a fully refunded purchase, even though Stripe still says paid");
    await deliver({ id: "evt_paid", type: "checkout.session.completed", data: { object: session("cs_test_paid") } });
    if ((await download("cs_test_paid")).status !== 403) fail("[payment] a replayed paid event must not reopen a refunded purchase");
    // Refund when the paid webhook was never recorded: still locked.
    await refund("cs_test_missed");
    if ((await download("cs_test_missed")).status !== 403) fail("[payment] a refund must lock a purchase whose paid webhook was missed");
    // A partial refund keeps access.
    await deliver({ id: "evt_part", type: "checkout.session.completed", data: { object: session("cs_test_part") } });
    await refund("cs_test_part", false);
    if ((await download("cs_test_part")).status !== 200) fail("[payment] a partial refund must not close the downloads");
  } finally { globalThis.fetch = realFetch; }
}

const homepage = fs.readFileSync(path.join(root, "src/pages/index.astro"), "utf8");
for (const token of ["After checkout, you choose", "Option A: Download now", "Option B: Use the free Studio", "replace the placeholders with your true facts"]) {
  if (!homepage.includes(token)) fail("[payment] homepage must clearly explain direct download versus Studio prefill option: " + token);
}

if (!verify.includes("no_payment_required") || !verify.includes("stripe_zero_dollar_promotion")) fail("[payment] verify endpoint must treat completed 100% off Stripe sessions as valid download unlocks");
const smoke = fs.readFileSync(path.join(root, "scripts/ops/stripe-test-checkout-smoke.mjs"), "utf8");
if (!smoke.includes("checkout_session_creation_only")) fail("[payment] Stripe smoke test must state that it proves checkout session creation, not completed payment/download delivery");
const packageJson = fs.readFileSync(path.join(root, "package.json"), "utf8");
if (!packageJson.includes("ops:local:checkout-download-e2e")) fail("[payment] package scripts must expose the local checkout/download E2E operator test");
const localE2E = fs.readFileSync(path.join(root, "scripts/ops/local-checkout-download-e2e.mjs"), "utf8");
for (const token of ["LOCAL_E2E_COMPLETED_SESSION_ID", "LOCAL_E2E_COMPLETED_SKU", "discountCheckDecision", "discount_code", "/api/verify-download", "/api/download-file", "PASS_COMPLETED_CHECKOUT_AND_PROTECTED_DOWNLOAD_PROOF", "PASS_CHECKOUT_CREATION_AND_SUCCESS_UI_ONLY", "LOCAL_E2E_FIXTURE_ONLY", "PASS_CHECKOUT_CREATION_SUCCESS_UI_AND_FIXTURE_FULFILLMENT", "reports/ops/local-checkout-download-e2e.json"]) {
  if (!localE2E.includes(token)) fail("[payment] local checkout/download E2E script missing required proof token: " + token);
}
const localE2EDoc = fs.readFileSync(path.join(root, "docs/products/LOCAL_CHECKOUT_DOWNLOAD_E2E.md"), "utf8");
for (const token of ["Checkout creation plus success-page UI proof", "Completed-session protected download proof", "Fixture fulfillment fallback proof", "LOCAL_E2E_FIXTURE_ONLY", "cs_test_", "That is not download proof"]) {
  if (!localE2EDoc.includes(token)) fail("[payment] local checkout/download E2E docs missing required operator guidance: " + token);
}
console.log("[payment] OK");
