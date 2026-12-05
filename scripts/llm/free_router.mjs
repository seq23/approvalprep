#!/usr/bin/env node
// The only door a model call may go through in this repo.
//
// Owner policy, 11 Oct 2026: "nothing should be paid". Which models run is the
// model plan (boss-os src/shared/models/chains.json, her yes 4 Dec 2026), read by
// the shared free reader (search-loop/free-reader): kind 4 (public_bulk), its $0
// lanes only, first to last. This file lists no models of its own. It refuses to
// load unless config/llm_routing.json keeps max_cost_usd 0 and no paid fallback.
// When no free model answers it returns the reader's named stop (nothing
// generated). A non-zero cost, or an answer from a model off the plan, throws
// PaidCostError and fails the run loudly.
//
// CLI (used by the scheduled cycle and by hand):
//   node scripts/llm/free_router.mjs --check          the plan reads and kind 4's OpenRouter models are still $0
//   node scripts/llm/free_router.mjs --check --ping   ...and one free model answers a marked TEST prompt
// Every CLI run prints exactly one `LLM_ROUTER_RECEIPT {...}` line.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { freeRead, checkFree, PaidCostError } from 'search-loop/free-reader';

export { PaidCostError };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CONFIG_PATH = path.join(ROOT, 'config', 'llm_routing.json');
export const OPENROUTER_BASE = 'https://openrouter.ai/api/v1';
export const PLAN_KIND = 4;

export function readConfig(file = CONFIG_PATH) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// Every reason the routing config is not a $0-only policy. Empty means it is.
// A model list here would be a second source of truth beside the plan: refused.
export function policyErrors(c) {
  const e = [];
  if (!c || typeof c !== 'object') return ['config/llm_routing.json is missing or not an object'];
  if (c.policy?.max_cost_usd !== 0) e.push(`policy.max_cost_usd must be exactly 0 (found ${JSON.stringify(c.policy?.max_cost_usd)})`);
  if (c.policy?.paid_fallback !== false) e.push('policy.paid_fallback must be false');
  if ('models' in c) e.push('config lists models: the model plan (boss-os chains.json) is the only model list; remove "models"');
  return e;
}

export function loadPolicy(config = readConfig()) {
  const errors = policyErrors(config);
  if (errors.length) {
    const err = new Error(`llm routing policy refused: ${errors.join('; ')}`);
    err.code = 'POLICY_REFUSED';
    throw err;
  }
  return config;
}

// Ask the plan's kind 4, $0 lanes only. Returns {status:'OK', model, lane, content,
// cost_usd:0} or {status:'NAMED_STOP', stop, reason, generated:false}. Throws
// PaidCostError on any reported cost or an answer from a model off the plan.
export async function routeChat({
  messages,
  maxTokens = 1024,
  temperature = 0,
  purpose = 'unspecified',
  env = process.env,
  fetchImpl = globalThis.fetch,
  config = readConfig(),
  plan,
  read = freeRead,
} = {}) {
  loadPolicy(config);
  if (!Array.isArray(messages) || !messages.length) throw new Error('routeChat: messages are required');
  const r = await read({ kind: PLAN_KIND, messages, maxTokens, temperature, env, fetchImpl, plan });
  if (!r?.ok) return { status: 'NAMED_STOP', stop: r?.stop || 'NO_FREE_MODEL', reason: r?.reason || 'the free reader returned no answer; nothing was generated', generated: false, cost_usd: 0, purpose, attempts: r?.attempts || [] };
  return { status: 'OK', purpose, model: r.model, lane: r.lane, kind: r.kind, content: r.text, cost_usd: 0, attempts: r.attempts };
}

// Keyless: the plan reads, kind 4 is known, and every OpenRouter model it runs is
// still listed at $0. A model that now costs money, or a plan that cannot be read,
// is FAIL; nothing here ever counts as free by default.
export async function checkLivePricing({ fetchImpl = globalThis.fetch, ping = false, env = process.env, check = checkFree } = {}) {
  let r;
  try { r = await check({ kind: PLAN_KIND, ping, env, fetchImpl }); } catch (err) { return { state: 'FAIL', problems: [String(err?.message || err)], notes: [] }; }
  return { state: r?.ok ? 'OK' : 'FAIL', problems: r?.problems || ['checkFree returned nothing'], notes: r?.notes || [], receipt: r?.receipt };
}

// Which key the repo secret is: GET /auth/key returns its label (OpenRouter's
// masked display form, never the key itself) and its limit and usage. Only these
// five fields leave this function; the key never appears in a receipt.
export async function describeKey({ apiKey = process.env.OPENROUTER_API_KEY || '', fetchImpl = globalThis.fetch } = {}) {
  if (!apiKey) return { key_state: 'ABSENT', key_label: null };
  try {
    const res = await fetchImpl(`${OPENROUTER_BASE}/auth/key`, { headers: { authorization: `Bearer ${apiKey}` } });
    const json = await res.json().catch(() => null);
    if (!res.ok) return { key_state: [401, 403].includes(res.status) ? 'REFUSED' : `HTTP_${res.status}`, key_label: null };
    const d = json?.data || {};
    const out = { key_state: 'LIVE', key_label: d.label ?? null, limit: d.limit ?? null, usage: d.usage ?? null, is_free_tier: d.is_free_tier ?? null, limit_remaining: d.limit_remaining ?? null };
    if (JSON.stringify(out).includes(apiKey)) return { key_state: 'LIVE', key_label: '[withheld: label contained the key]' };
    return out;
  } catch (err) {
    return { key_state: 'UNREACHABLE', key_label: null, error: String(err?.message || err) };
  }
}

function receipt(obj) {
  console.log(`LLM_ROUTER_RECEIPT ${JSON.stringify({ at: new Date().toISOString(), max_cost_usd: 0, ...obj })}`);
}

async function main(argv) {
  const ping = argv.includes('--ping');
  if (!argv.includes('--check')) {
    console.error('usage: free_router.mjs --check [--ping]');
    process.exit(2);
  }
  loadPolicy();
  const key = ping ? await describeKey() : undefined;
  if (key) console.log(`openrouter key: label=${key.key_label} limit=${key.limit ?? 'none'} usage=${key.usage ?? 'n/a'} is_free_tier=${key.is_free_tier ?? 'n/a'} limit_remaining=${key.limit_remaining ?? 'n/a'} state=${key.key_state}`);
  const r = await checkLivePricing();
  for (const n of r.notes) console.log(`note: ${n}`);
  if (r.state !== 'OK' || !ping) {
    receipt({ check: 'plan', kind: PLAN_KIND, ...(key ? { key } : {}), ...r });
    if (r.state !== 'OK') {
      console.error(`::error::NAMED STOP FREE_MODEL_CHECK: ${r.problems.join('; ')}`);
      process.exit(1);
    }
    console.log(`model plan kind ${PLAN_KIND} reads; its OpenRouter models are $0`);
    return;
  }
  let result;
  try {
    result = await routeChat({ purpose: 'router-health-ping', maxTokens: 64, messages: [{ role: 'user', content: 'TEST router health ping (an automated check, not a real request). Reply with the single word OK.' }] });
  } catch (err) {
    receipt({ check: 'plan+ping', kind: PLAN_KIND, key, pricing: r, state: 'FAIL', error: err.message, code: err.code });
    console.error(`::error::${err.message}`);
    process.exit(1);
  }
  const { content, ...rest } = result;
  receipt({ check: 'plan+ping', kind: PLAN_KIND, key_label: key?.key_label, key, pricing: r, ...rest, answer_chars: content ? content.length : 0 });
  // A missing or refused key is a named stop and the weekly lane stays green
  // (as before); a paid cost or an unreadable plan above fails it.
  if (result.status !== 'OK') console.log(`NAMED STOP ${result.stop}: ${result.reason}\n::warning::NAMED STOP ${result.stop}: ${result.reason}`);
  else console.log(`free model answered: ${result.lane} ${result.model} (cost $0)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err) => { console.error(err); process.exit(1); });
}

// Paid lanes (the citation probes) are off by owner policy. A lane may only run
// when a human dispatched it with confirm_paid=true, which the workflow passes
// through as CONFIRM_PAID=true. Anything else is a named stop: exit 0, a
// receipt, and nothing asked of any provider.
export function refuseUnlessPaidConfirmed(lane) {
  if (process.env.CONFIRM_PAID === 'true') return;
  console.log(`NAMED STOP PAID_LANE_REFUSED: ${lane} is disabled by owner policy (11 Oct 2026, "nothing should be paid"). Dispatch its workflow with confirm_paid=true to run it once; nothing was asked of any provider.`);
  receipt({ lane, state: 'NAMED_STOP', stop: 'PAID_LANE_REFUSED', disabled_by: 'owner policy 2026-10-11', generated: false });
  process.exit(0);
}
