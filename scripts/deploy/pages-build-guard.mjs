#!/usr/bin/env node
// The last step of `npm run build` (docs/STAGING.md). A Cloudflare Pages build of `main` is refused:
// production is deployed only by .github/workflows/release.yml after staging is green. Branch previews
// and every non-Pages build (CI, a laptop) pass.
import { pagesBuildGuard } from './staging-lib.mjs';

const g = pagesBuildGuard(process.env);
if (!g.ok) {
  console.error(`[staging] NAMED STOP [${g.stop}] ${g.reason}. Production is NOT deployed by this build.`);
  process.exit(1);
}
console.log(`[staging] build guard ok: ${g.reason}`);
