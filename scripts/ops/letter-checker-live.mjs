// What the live Letter Checker page must offer: one choice for EVERY letter type the grader knows.
// One reader for the post-deploy live check (scripts/ops/post-deploy-live-check.mjs) and the
// letter-check validator that proves this reader goes red (scripts/validate/letter-check.mjs).
// Why it exists: PR 255 promised three letter types and its check was `grep -c data-letter-type`,
// which counts LINES; the served page is one minified line, so it said 1 with three types or with one.
import { LETTER_TYPES } from "../../src/lib/letterCheckCore.mjs";

/** Every way a served checker page fails to offer all letter types; [] = clean. */
export function letterCheckerProblems(html, types = Object.keys(LETTER_TYPES)) {
  const out = [];
  if (!types.length) return ["no letter types to check against: refusing to pass having looked at nothing"];
  const radios = [...String(html).matchAll(/<input\b[^>]*>/gi)].map((m) => m[0]).filter((t) => /\bdata-letter-type\b/.test(t));
  const offered = new Set(radios.map((t) => t.match(/\bvalue="([^"]*)"/)?.[1]).filter(Boolean));
  for (const type of types) if (!offered.has(type)) out.push(`no choice for letter type ${type}`);
  if (!/<textarea\b[^>]*data-letter-text/.test(html)) out.push("no letter box");
  return out;
}
