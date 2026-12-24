import { json } from './responses.js';

// What a buyer reads when Stripe could not be asked about a checkout or an order. These answer 503,
// never 502 or 504: on approvalprep.com the edge swaps the body of a 502 or 504 for its own bare
// "error code: 502". Nothing here says a payment went through or did not; we could not check.
export const ORDER_UNCHECKED = 'We could not check your order just now, so we could not open your files. Nothing is lost. Try again in a minute. If it keeps happening, email info@approvalprep.com with the receipt Stripe emailed you.';
export const CHECKOUT_NOT_OPENED = 'The payment page did not open, so you have not been charged. Press the button again in a minute. If it keeps happening, email info@approvalprep.com.';
export const EMAIL_NOT_CHECKED = 'We could not check your order just now, so no email was sent. Try again in a minute. If it keeps happening, email info@approvalprep.com with the receipt Stripe emailed you.';

// A download link is opened by the browser itself, so it gets a page; code that asks gets JSON.
// "Try again" has an empty href: it reloads this address, and no part of the address is printed.
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><title>We could not check your order | ApprovalPrep</title>
<style>body{margin:0;background:#F7F3EA;color:#1D1C21;font:18px/1.6 "Atkinson Hyperlegible Next","Atkinson Hyperlegible",system-ui,sans-serif}main{max-width:34rem;margin:0 auto;padding:40px 20px}section{background:#FFFDF8;border:1px solid #D9D0BE;border-radius:8px;padding:24px}h1{font:800 1.6rem/1.2 Archivo,system-ui,sans-serif;margin:0 0 12px}a{color:#9A3F12;overflow-wrap:anywhere}a.try{display:inline-flex;align-items:center;min-height:44px;padding:0 20px;border-radius:8px;background:#FF7A3D;color:#1D1C21;font-weight:700;text-decoration:none}</style></head>
<body><main><section><h1>We could not check your order just now</h1>
<p>So we could not open your file. Nothing is lost.</p>
<p><a class="try" href="">Try again</a></p>
<p>If it keeps happening, email <!--email_off--><a href="mailto:info@approvalprep.com">info@approvalprep.com</a><!--/email_off--> with the receipt Stripe emailed you.</p>
<p><a href="/">ApprovalPrep home</a></p></section></main></body></html>`;

export function orderUnchecked(request, error) {
  if ((request.headers.get('accept') || '').includes('text/html')) {
    return new Response(PAGE, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'retry-after': '60' } });
  }
  return json({ ok: false, error, message: ORDER_UNCHECKED }, 503, { 'retry-after': '60' });
}
