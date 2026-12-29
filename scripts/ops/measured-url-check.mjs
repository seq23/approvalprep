// Historical Search Console URLs may be retired by an explicit generated rule.
// Never bless an ad-hoc redirect, a wrong target, a chain or a noncanonical 200.
const ORIGIN = "https://approvalprep.com";

export function registered301s(rules) {
  const moves = new Map();
  for (const line of rules.split(/\r?\n/)) {
    const [from, to, code, ...extra] = line.trim().split(/\s+/);
    if (code === "301" && !extra.length && /^\/(?!\/)/.test(from) && /^\/(?!\/)/.test(to)
      && !/[\*:?]/.test(from)) moves.set(from, to);
  }
  return moves;
}

export function measuredRedirectTarget(source, moves) {
  const u = new URL(source);
  // Measured URLs here are canonical-origin page URLs, not tracking links.
  if (u.origin !== ORIGIN || u.search || u.hash || !moves.has(u.pathname)) return null;
  const target = new URL(moves.get(u.pathname), ORIGIN);
  if (target.origin !== ORIGIN || target.pathname === u.pathname) return null;
  return target.href;
}

/** A single expected 301, followed by a directly served, self-canonical HTML page. */
export async function measuredRedirectProblem(source, expected, get) {
  try {
    const first = await get(source);
    const loc = first.headers.get("location");
    const actual = loc ? new URL(loc, source).href : null;
    if (first.status !== 301 || actual !== expected) {
      return `${source} answered ${first.status}${loc ? ` -> ${loc}` : ""} (expected registered 301 -> ${expected})`;
    }
    const target = new URL(expected);
    // A registered redirect may land on a sourced section. Canonical is the page URL.
    target.hash = "";
    const final = await get(target.href);
    if (final.status !== 200 || !(final.headers.get("content-type") || "").toLowerCase().includes("text/html")) {
      return `${source} target ${target.href} is not directly served HTML 200 (status ${final.status})`;
    }
    const body = await final.text();
    // Match the canonical contract emitted by src/layouts/BaseLayout.astro.
    const canonical = body.match(/<link\s+rel=["']canonical["']\s+href=["']([^"']+)["']/i)?.[1];
    if (canonical !== target.href) return `${source} target ${target.href} has canonical ${canonical ?? "(missing)"}`;
    return null;
  } catch (error) {
    return `${source} registered redirect check failed (${String(error.message).slice(0, 120)})`;
  }
}
