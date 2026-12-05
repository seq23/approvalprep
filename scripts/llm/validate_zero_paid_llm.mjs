#!/usr/bin/env node
// Guard for the owner's zero-paid-LLM policy (11 Oct 2026: "nothing should be paid").
//
// Fails when:
//   1. config/llm_routing.json is not a $0-only policy (max_cost_usd 0, no paid
//      fallback, no model list of its own: models come from the model plan);
//   2. any code file calls a model/search provider endpoint other than the free
//      router or a declared paid lane (config.paid_lanes[].scripts);
//   3. any scheduled workflow reaches a paid-lane script (through `node`, `bash`
//      or `npm run`, followed through package.json and relative imports), or
//      hands a provider key to a step that is not the free router;
//   4. a paid-lane workflow has a schedule, or lacks a confirm_paid input
//      defaulting to false that gates the paid step and refuses otherwise;
//   5. a paid-lane entry script, run without CONFIRM_PAID, does anything but a
//      named stop with no network call;
//   6. the router, exercised with a stubbed provider, falls back to paid, keeps
//      a reported cost, or generates without a key.
// Hard-fails on zero items at every stage.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { policyErrors, readConfig, routeChat, loadPolicy, PaidCostError, describeKey, checkLivePricing, PLAN_KIND } from './free_router.mjs';
import { resetFreeReader } from 'search-loop/free-reader';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const errors = [];
const notes = [];
const config = readConfig();

// 1. Policy -------------------------------------------------------------------
for (const e of policyErrors(config)) errors.push(`policy: ${e}`);
const ROUTER = 'scripts/llm/free_router.mjs';
const SELF = 'scripts/llm/validate_zero_paid_llm.mjs';
const lanes = Array.isArray(config.paid_lanes) ? config.paid_lanes : [];
const laneScripts = new Set(lanes.flatMap((l) => l.scripts || []));
const markers = (config.provider_endpoint_markers || []).map((m) => new RegExp(m, 'i'));
if (markers.length < 5) errors.push('config.provider_endpoint_markers must list the provider endpoints (found fewer than 5)');

// 2. Every model/provider call site is the router or a declared paid lane -------
const CODE_EXT = /\.(m?js|cjs|ts|tsx|py|sh)$/;
const SKIP_DIRS = new Set(['node_modules', '.git', '.next', '.open-next', 'dist', '.wrangler', '.astro', 'playwright-report', 'test-results', 'product-builds']);
function walk(dir, out = []) {
  if (CODE_EXT.test(dir) && fs.existsSync(dir) && fs.statSync(dir).isFile()) { out.push(dir); return out; }
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const d of ents) {
    if (SKIP_DIRS.has(d.name)) continue;
    const p = path.join(dir, d.name);
    if (d.isDirectory()) walk(p, out);
    else if (CODE_EXT.test(d.name)) out.push(p);
  }
  return out;
}
const codeFiles = (config.scan_roots || ['scripts']).flatMap((r) => walk(path.join(ROOT, r)));
if (!codeFiles.length) errors.push('scan: zero code files scanned');
const callers = [];
for (const f of codeFiles) {
  const r = rel(f);
  if (r === SELF) continue;
  const text = fs.readFileSync(f, 'utf8');
  if (markers.some((m) => m.test(text))) callers.push(r);
}
for (const r of callers) {
  if (r === ROUTER || laneScripts.has(r)) continue;
  errors.push(`model/provider call outside the free router: ${r} (route it through ${ROUTER}, or declare it a paid lane)`);
}
for (const s of laneScripts) if (!fs.existsSync(path.join(ROOT, s))) errors.push(`paid lane script ${s} does not exist`);
if (!callers.includes(ROUTER)) errors.push(`scan did not find the router's own endpoint marker in ${ROUTER}; the scan is not reaching code`);

// 3/4. Workflows -----------------------------------------------------------------
const WF_DIR = path.join(ROOT, '.github', 'workflows');
const workflows = fs.readdirSync(WF_DIR).filter((f) => /\.ya?ml$/.test(f));
if (!workflows.length) errors.push('workflows: zero workflow files found');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const npmScripts = pkg.scripts || {};

const stripComment = (l) => (/^\s*#/.test(l) ? '' : l);
export function isScheduled(text) {
  return text.split('\n').map(stripComment).some((l) => /^\s+schedule:\s*$/.test(l) || /^\s*schedule:\s*$/.test(l));
}
// Split a workflow into steps (text blocks) using indentation only.
export function steps(text) {
  const lines = text.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*steps:\s*$/.test(lines[i])) continue;
    let indent = null;
    let cur = null;
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j];
      if (!l.trim() || /^\s*#/.test(l)) { if (cur) cur.push(l); continue; }
      const ind = l.match(/^(\s*)/)[1].length;
      if (indent === null) { const m = l.match(/^(\s*)- /); if (!m) break; indent = m[1].length; }
      if (ind < indent || (ind === indent && !/^\s*- /.test(l))) { i = j - 1; break; }
      if (ind === indent && /^\s*- /.test(l)) { cur = [l]; out.push(cur); } else if (cur) cur.push(l);
    }
  }
  return out.map((b) => b.filter((l) => !/^\s*#/.test(l)).join('\n'));
}
// Files a shell command reaches: node/bash/sh paths and npm run expansions.
function reached(cmd, seen = new Set()) {
  const files = new Set();
  for (const m of cmd.matchAll(/(?:^|[\s;&|(])(?:node|bash|sh|python3?)\s+(?:-[^\s]+\s+)*([\w./-]+\.(?:m?js|cjs|sh|py))/g)) files.add(m[1].replace(/^\.\//, ''));
  for (const m of cmd.matchAll(/(?:^|[\s;&|(])(scripts\/[\w./-]+\.(?:sh|m?js|py))/g)) files.add(m[1]);
  for (const m of cmd.matchAll(/npm\s+(?:run(?:-script)?|run)\s+([\w:.-]+)/g)) {
    const name = m[1];
    if (seen.has(name) || !npmScripts[name]) continue;
    seen.add(name);
    for (const f of reached(npmScripts[name], seen)) files.add(f);
  }
  return files;
}
function withImports(files) {
  const out = new Set(files);
  const queue = [...files];
  while (queue.length) {
    const f = queue.shift();
    const abs = path.join(ROOT, f);
    if (!/\.(m?js|cjs)$/.test(f) || !fs.existsSync(abs)) continue;
    const text = fs.readFileSync(abs, 'utf8');
    for (const m of text.matchAll(/(?:import\s[^'"]*?from\s*|import\s*\(\s*|require\s*\(\s*|import\s+)['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const r = rel(path.resolve(path.dirname(abs), m[1]));
      if (!out.has(r)) { out.add(r); queue.push(r); }
    }
  }
  return out;
}
const KEY_RE = /secrets\.(OPENROUTER_API_KEY|GEMINI_API_KEY|GOOGLE_GEMINI_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|PERPLEXITY_API_KEY|SERPAPI_KEY|SERPAPI_API_KEY|SEMRUSH_API_KEY|AHREFS_API_KEY|APIFY_TOKEN|APIFY_API_TOKEN)/;
let scheduledCount = 0;
let routerSteps = 0;
for (const wf of workflows) {
  const text = fs.readFileSync(path.join(WF_DIR, wf), 'utf8');
  if (!isScheduled(text)) continue;
  scheduledCount++;
  for (const step of steps(text)) {
    const files = withImports(reached(step));
    const hits = [...files].filter((f) => laneScripts.has(f));
    if (hits.length) errors.push(`scheduled workflow ${wf} reaches paid lane script(s) ${hits.join(', ')}`);
    const viaRouter = files.has(ROUTER) && [...files].every((f) => !callers.includes(f) || f === ROUTER);
    if (KEY_RE.test(step) && !viaRouter) errors.push(`scheduled workflow ${wf} hands a provider key to a step that is not the free router:\n${step.split('\n').slice(0, 3).join('\n')}`);
    if (KEY_RE.test(step) && viaRouter) routerSteps++;
  }
}
if (!scheduledCount) errors.push('workflows: zero scheduled workflows found; the schedule scan is not reaching anything');
if (!routerSteps) errors.push('no scheduled workflow runs the free router check (npm run llm:check); the $0 routing is never proven live');

if (!lanes.length) errors.push('config.paid_lanes is empty; every probe must be declared');
for (const lane of lanes) {
  const file = path.join(WF_DIR, lane.workflow || '');
  if (!lane.workflow || !fs.existsSync(file)) { errors.push(`paid lane ${lane.id}: workflow ${lane.workflow} missing`); continue; }
  if (lane.status !== 'disabled_by_owner_policy') errors.push(`paid lane ${lane.id}: status must be disabled_by_owner_policy`);
  const text = fs.readFileSync(file, 'utf8');
  if (isScheduled(text)) errors.push(`paid lane ${lane.id}: ${lane.workflow} has a schedule; paid lanes are dispatch-only`);
  const noComments = text.split('\n').map(stripComment).join('\n');
  if (!/workflow_dispatch:/.test(noComments)) errors.push(`paid lane ${lane.id}: ${lane.workflow} has no workflow_dispatch`);
  const input = noComments.match(/\n(\s+)confirm_paid:\s*\n((?:\1\s+.*\n)+)/);
  if (!input) errors.push(`paid lane ${lane.id}: ${lane.workflow} has no confirm_paid input`);
  else {
    if (!/type:\s*boolean/.test(input[2])) errors.push(`paid lane ${lane.id}: confirm_paid must be type boolean`);
    if (!/default:\s*false/.test(input[2])) errors.push(`paid lane ${lane.id}: confirm_paid must default to false`);
  }
  const st = steps(text);
  const paidSteps = st.filter((s) => [...withImports(reached(s))].some((f) => laneScripts.has(f)));
  if (!paidSteps.length) errors.push(`paid lane ${lane.id}: ${lane.workflow} has no step reaching its scripts`);
  for (const s of paidSteps) {
    if (!/if:\s*.*inputs\.confirm_paid/.test(s)) errors.push(`paid lane ${lane.id}: a paid step in ${lane.workflow} is not gated by inputs.confirm_paid`);
    if (!/CONFIRM_PAID:\s*\$\{\{\s*inputs\.confirm_paid\s*\}\}/.test(s)) errors.push(`paid lane ${lane.id}: a paid step in ${lane.workflow} does not pass CONFIRM_PAID from the input`);
  }
  if (!st.some((s) => /if:\s*.*(!\s*inputs\.confirm_paid|inputs\.confirm_paid\s*!=\s*true)/.test(s) && /NAMED STOP/.test(s))) errors.push(`paid lane ${lane.id}: ${lane.workflow} has no refusal step that prints a NAMED STOP when confirm_paid is false`);

  // 5. Behaviour: the entry refuses without CONFIRM_PAID and touches no network.
  if (lane.entry) {
    const env = { ...process.env, OPENROUTER_API_KEY: 'sk-validator-dummy', GEMINI_API_KEY: 'validator-dummy', CONFIRM_PAID: '' };
    const preload = 'data:text/javascript,globalThis.fetch=()=>{process.stderr.write("FETCH_ATTEMPTED\\n");throw new Error("network blocked by validator")};';
    const r = spawnSync(process.execPath, ['--import', preload, lane.entry, ...(lane.entry_args || [])], { cwd: ROOT, env, encoding: 'utf8', timeout: 30000 });
    const out = `${r.stdout}\n${r.stderr}`;
    if (r.status !== 0) errors.push(`paid lane ${lane.id}: entry exited ${r.status} without CONFIRM_PAID (expected a named stop, exit 0)\n${out.slice(0, 400)}`);
    if (!/NAMED STOP PAID_LANE_REFUSED/.test(out)) errors.push(`paid lane ${lane.id}: entry did not print NAMED STOP PAID_LANE_REFUSED without CONFIRM_PAID`);
    if (/FETCH_ATTEMPTED/.test(out)) errors.push(`paid lane ${lane.id}: entry attempted a network call without CONFIRM_PAID`);
  } else errors.push(`paid lane ${lane.id}: no entry declared to prove the refusal`);
}

// 6. Router behaviour: the real shared reader, a stub plan, a stubbed provider ---
// Models come only from the model plan (boss-os chains.json); these cases pass a
// stub plan so they never depend on the network, and walk the real reader path.
const policy = (() => { try { return loadPolicy(config); } catch { return null; } })();
if (policy) {
  const FREE = 'test/free-model:free';
  const plan = {
    version: 1, cooldownMinutes: 1, geminiKeyPool: ['ZP_TEST_GEMINI_KEY'],
    models: { gemini_free: ['gemini-test'], openrouter_free: [FREE], workers_ai: '@cf/test' },
    lanes: { gemini_free: { pay: 'free' }, openrouter_free: { pay: 'free' }, claude_api: { pay: 'capped' } },
    kinds: { 4: { name: 'public_bulk', order: [{ lane: 'gemini_free' }, { lane: 'openrouter_free' }, { lane: 'claude_api' }] } },
  };
  const env = { OPENROUTER_API_KEY: 'k' };
  const msg = [{ role: 'user', content: 'x' }];
  const resp = (status, body) => async () => ({ ok: status < 300, status, headers: new Headers(), json: async () => body, text: async () => JSON.stringify(body) });
  const run = async (o) => { resetFreeReader(); return routeChat({ messages: msg, config, plan, env, ...o }); };
  const calls = [];
  const failing = async (url, init) => { calls.push(String(url)); return { ok: false, status: 503, headers: new Headers(), json: async () => ({ error: { message: 'down' } }), text: async () => '{}' }; };
  const r1 = await run({ fetchImpl: failing });
  if (r1.status !== 'NAMED_STOP' || r1.stop !== 'NO_FREE_MODEL' || r1.generated !== false) errors.push(`router: every free model down did not end in NAMED_STOP NO_FREE_MODEL (got ${r1.status} ${r1.stop})`);
  if (calls.some((u) => !u.includes('openrouter.ai'))) errors.push(`router: called something other than the plan's $0 lane: ${calls.join(', ')}`);
  let threw = false;
  try { await run({ fetchImpl: resp(200, { model: FREE, choices: [{ message: { content: 'hi' } }], usage: { cost: 0.0003 } }) }); } catch (e) { threw = e instanceof PaidCostError; }
  if (!threw) errors.push('router: a non-zero reported cost did not throw PaidCostError');
  threw = false;
  try { await run({ fetchImpl: resp(200, { model: 'openai/gpt-4o-mini', choices: [{ message: { content: 'hi' } }], usage: { cost: 0 } }) }); } catch (e) { threw = e instanceof PaidCostError; }
  if (!threw) errors.push('router: an answer from a model off the plan did not throw');
  const ok = await run({ fetchImpl: resp(200, { model: FREE, choices: [{ message: { content: 'hi' } }], usage: { cost: 0 } }) });
  if (ok.status !== 'OK' || ok.model !== FREE || ok.lane !== 'openrouter_free' || ok.content !== 'hi' || ok.cost_usd !== 0) errors.push('router: a $0 answer from the plan was not returned as OK');
  let fetched = false;
  const nokey = await run({ env: {}, fetchImpl: async () => { fetched = true; return {}; } });
  if (nokey.status !== 'NAMED_STOP' || nokey.stop !== 'FREE_MODEL_KEY_MISSING' || fetched) errors.push(`router: no key did not end in NAMED_STOP FREE_MODEL_KEY_MISSING without a network call (got ${nokey.stop}, fetched=${fetched})`);
  resetFreeReader({ plan: true });
  const noplan = await routeChat({ messages: msg, config, env, fetchImpl: async () => { throw new Error('offline'); } });
  if (noplan.status !== 'NAMED_STOP' || noplan.stop !== 'MODEL_PLAN_UNREADABLE') errors.push(`router: an unreadable model plan did not end in NAMED_STOP MODEL_PLAN_UNREADABLE (got ${noplan.status} ${noplan.stop})`);
  const priced = await checkLivePricing({ check: async () => { throw new Error('offline'); } });
  if (priced.state !== 'FAIL') errors.push('router: an unreadable pricing check counted as free');
  for (const bad of [{ ...config, policy: { ...config.policy, max_cost_usd: 0.01 } }, { ...config, policy: { ...config.policy, paid_fallback: true } }, { ...config, models: [{ id: 'openai/gpt-4o-mini' }] }]) {
    let refusedLoad = false;
    try { await routeChat({ messages: msg, apiKey: 'k', config: bad, plan, env, fetchImpl: failing }); } catch (e) { refusedLoad = e.code === 'POLICY_REFUSED'; }
    if (!refusedLoad) errors.push('router: a non-$0 policy, or a config with its own model list, was loaded instead of refused');
  }
  const secret = 'sk-or-v1-validator-secret-0123456789';
  const kinfo = await describeKey({ apiKey: secret, fetchImpl: resp(200, { data: { label: 'sk-or-v1-val...789', limit: 0, usage: 0, is_free_tier: false, limit_remaining: 0, extra: secret } }) });
  if (kinfo.key_label !== 'sk-or-v1-val...789' || JSON.stringify(kinfo).includes(secret)) errors.push('router: describeKey did not return the label alone, or leaked the key');
  const kref = await describeKey({ apiKey: secret, fetchImpl: resp(401, { error: { message: 'disabled' } }) });
  if (kref.key_state !== 'REFUSED') errors.push('router: a refused key was not described as REFUSED');
  notes.push(`router behaviour: 12 cases on the shared reader, kind ${PLAN_KIND}`);
}

// 7. The rule is written where the next agent reads it ------------------------
// A policy enforced only by this file is a policy an agent meets after it has
// already written the paid call. CLAUDE.md is the first file read in this
// repository, so the rule lives there too - and is asserted here, because a
// specification no code reads is a wish.
const RULE_DOC = 'docs/cost/zero-paid-llm.md';
const AGENT_DOC = 'CLAUDE.md';
for (const f of [RULE_DOC, AGENT_DOC]) if (!fs.existsSync(path.join(ROOT, f))) errors.push(`rule: ${f} is missing`);
if (fs.existsSync(path.join(ROOT, AGENT_DOC))) {
  const claudeMd = fs.readFileSync(path.join(ROOT, AGENT_DOC), 'utf8');
  if (!/nothing paid/i.test(claudeMd)) errors.push(`rule: ${AGENT_DOC} does not say "nothing paid"`);
  if (!claudeMd.includes(RULE_DOC)) errors.push(`rule: ${AGENT_DOC} does not point at ${RULE_DOC}`);
  if (!claudeMd.includes('free_router.mjs')) errors.push(`rule: ${AGENT_DOC} does not name the free router`);
  if (!claudeMd.includes('validate:zero-paid-llm')) errors.push(`rule: ${AGENT_DOC} does not name the guard that enforces it`);
  notes.push(`${AGENT_DOC} carries the rule, the doc, the router and this guard`);
}

if (errors.length) {
  console.error(`zero-paid-llm: FAIL (${errors.length})`);
  for (const e of errors) console.error(` - ${e}`);
  process.exit(1);
}
console.log(`zero-paid-llm: PASS — models from the model plan (kind ${PLAN_KIND}), ${codeFiles.length} code files scanned, provider callers: ${callers.join(', ')}; ${scheduledCount} scheduled workflows clear, ${routerSteps} free-router step(s); ${lanes.length} paid lane(s) dispatch-only behind confirm_paid and refusing without it; ${notes.join('; ')}`);
