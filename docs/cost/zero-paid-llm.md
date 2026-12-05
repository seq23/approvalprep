# Zero paid LLM — approvalprep

Owner policy, 11 Oct 2026: "nothing should be paid … cut the probes and make them free."

## What was paid

| Call site | Ran from | How often | Model | What it did |
|---|---|---|---|---|
| `scripts/llm_citation_probe.mjs` | `citation-os-weekly.yml` step "Observe whether answer engines cite us" | Every Saturday, 05:40 CT, 25 queries | `openai/gpt-4o-mini` + OpenRouter web plugin (parallel/turbo, about $0.00127 per call measured) | Citation probe: asked whether answer engines cite this site. Observes/scores the loop's own output. |

No content generation, rewriting, classification or outreach in this repo calls a model. The page factory, the atom expansion and self-heal are all deterministic. `citation-os-daily.yml` has no schedule; its cron is commented out.

## Now

- **The probe is off.** It is on no schedule. It moved to `citation-probe.yml` and runs only when someone dispatches it by hand with `confirm_paid: true`. Any other dispatch is the named stop `PAID_LANE_REFUSED`. The script also refuses on its own when `CONFIRM_PAID` is not `true` (exit 0, receipt, no network call).
- **Every model call goes through the free router**, `scripts/llm/free_router.mjs`. It is a thin call to the shared reader `search-loop/free-reader`, which walks the model plan (boss-os `src/shared/models/chains.json`, kind 4 `public_bulk`) first lane to last and runs only its $0 lanes (Gemini free keys, OpenRouter `:free` models with `provider.max_price` 0). `config/llm_routing.json` keeps `max_cost_usd: 0` as a hard policy and lists no models: a model list there is refused. If no free model answers, it returns a named stop (`NO_FREE_MODEL`, `FREE_MODEL_KEY_MISSING`, `MODEL_PLAN_UNREADABLE`) and generates nothing. A non-zero `usage.cost`, or an answer from a model that is not on the plan, throws and fails the run.
- **The weekly lane checks the router.** `citation-os-weekly.yml` runs `npm run llm:check`. It confirms the plan reads and kind 4's OpenRouter models are still listed at $0 (an unreadable plan or a model turned paid fails the lane), then sends one marked TEST ping. Its receipt is the log line `LLM_ROUTER_RECEIPT`. A missing or refused key gives a named stop, and the lane stays green.
- **The guard is `validate:zero-paid-llm`**, registered HARD_FAIL in `_repo_validation_registry.json` and run by `validate:all` on every PR.

## Refreshing the free list

The free list is the model plan's, not this repo's: change `models.openrouter_free` or `models.gemini_free` in boss-os `src/shared/models/chains.json` and every site picks it up on its next run. If a plan model turns paid, `llm:check` fails loudly.
