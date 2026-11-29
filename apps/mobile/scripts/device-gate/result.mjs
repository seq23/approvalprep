// Copied from: keepmyproof scripts/device-gate/result.mjs @ 50a866b. Changed: no release record or TestFlight row
// (ApprovalPrep's release gate reads none); the checks are every name in groups.json.
// THE DEVICE GATE's result (scripts/device-gate/gate.ts, .github/workflows/device-gate.yml): joins the checks.tsv of
// each group that ran into result.json. A check whose group did not run, or whose group's file is missing or holds no
// row for it, is "not-run", and not-run is never a pass.
// Usage: node result.mjs <out result.json> <group>=<checks.tsv> ...  Only the named groups are judged (one group's job
// names its own; the merge job names all five, so a group that uploaded nothing fails the run). Exit 1 when a named
// group's check is not "pass", or a named group's file is missing or empty.
import fs from 'node:fs';

export const GROUPS = JSON.parse(fs.readFileSync(new URL('./groups.json', import.meta.url), 'utf8'));

/** files: { A: 'path/checks.tsv' | null, ... } → { checks, problems } */
export function join(files, read = p => fs.readFileSync(p, 'utf8')) {
  const checks = {}; const problems = [];
  for (const [g, list] of Object.entries(GROUPS)) {
    if (g.startsWith('_')) continue;
    const rows = {};
    if (!(g in files)) { for (const c of list) checks[c] = { result: 'not-run', evidence: `group ${g} was not run here`, group: g }; continue; }
    const p = files[g];
    if (!p) problems.push(`group ${g}: no checks.tsv (did not run or uploaded nothing)`);
    else {
      let text = ''; try { text = read(p); } catch { problems.push(`group ${g}: ${p} unreadable`); }
      for (const l of text.split('\n').filter(Boolean)) { const [c, v, e] = l.split('\t'); if (list.includes(c)) rows[c] = { result: v, evidence: e, group: g }; }
      if (Object.keys(rows).length === 0) problems.push(`group ${g}: checks.tsv holds no row`);
    }
    for (const c of list) checks[c] = rows[c] ?? { result: 'not-run', evidence: `group ${g} never reached it`, group: g };
  }
  return { checks, problems };
}

/** The lines a run prints: only the checks of the groups it was given. */
export function lines({ checks, problems }, files) {
  const shown = Object.entries(checks).filter(([, r]) => r.group in files);
  return [...shown.map(([c, r]) => `${r.result.padEnd(7)} ${c}: ${r.evidence}`), ...problems.map(p => `problem ${p}`)];
}

/** True when the run passes: every check of a named group passed, at least one did, and no problem. */
export function passed({ checks, problems }, files) {
  const named = Object.values(checks).filter(r => r.group in files);
  return !problems.length && named.length > 0 && named.every(r => r.result === 'pass');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [out, ...pairs] = process.argv.slice(2);
  const files = Object.fromEntries(pairs.map(s => { const i = s.indexOf('='); return [s.slice(0, i), fs.existsSync(s.slice(i + 1)) ? s.slice(i + 1) : null]; }));
  const { checks, problems } = join(files);
  fs.writeFileSync(out, JSON.stringify({ commit: process.env.GITHUB_SHA ?? 'local', device: process.env.GATE_DEVICE, checks }, null, 2));
  for (const l of lines({ checks, problems }, files)) console.log(l);
  process.exit(passed({ checks, problems }, files) ? 0 : 1);
}
