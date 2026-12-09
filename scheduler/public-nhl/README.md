# BANGER SCHEDULER 01 — public NHL data
Separate Cloudflare Worker using the existing account; no CORE, Supabase or existing Worker changes. This is a staged implementation, not a deployed service.

## Shadow behavior
The Worker only sends GET requests to the fixed repository API. It checks all four workflow histories and their active statuses, pins main, reads the three snapshot timestamps, reviews any existing data-only PR and its CI, then logs one decision or a block reason. No public HTTP endpoint, no write token, no POST. Incomplete API responses, uncertain activity, stale or multiple PRs, and changed main fail closed. Existing GitHub schedulers remain untouched.

Target intervals: basic 15 min, season 120 min, historical 360 min, review cooldown 10 min. These are decision thresholds, not guaranteed publication times. One public data PR at a time; stale ancestry or multiple PRs require resolution rather than risky concurrent publication. Shadow observation takes about 30–34 GitHub API requests per tick, authenticated; verify actual Workers and GitHub quotas and costs before deploying.

## Before deployment (separate approval)
1. Review exact-head CI and test locally in actual workerd/Wrangler; Node contract tests do not prove deployed runtime compatibility.
2. Check existing Cloudflare account limits and confirm the new Worker name, isolated root directory/config, and that repository builds cannot deploy the old Worker or automatically activate the new one. Do not edit the existing CORE43 Worker or its bindings.
3. Provision a separate narrowly scoped read token (Actions read, Contents read, Pull requests read, Checks read) for this repository only. Store as Worker secret GITHUB_READ_TOKEN; never place tokens in Git, config files, chat, logs, or frontend.
4. Only after approval, deploy the separate Worker in shadow with MODE=shadow and crons=["*/5 * * * *"]. Committed default is disabled with no cron. Verify at least 12 real slots, inspect reason and timestamp logs, API count/errors, and check that no dispatch occurs. Roll back by disabling MODE and removing this Worker's cron.
5. The isolated dispatch-pilot module maps only four allowed workflows to main inputs. It uses GitHub API version 2026-03-10 run ID acknowledgement; an unexpected response is uncertain, not a retry. It is deliberately not imported by the Worker. Before enabling any live dispatcher, implement and verify persistent atomic reservation/reconciliation (including crash and uncertain results), recheck current GitHub state immediately before each dispatch, dedicated scoped Actions write identity, strict branch protection, explicit kill switch, and independently disable native scheduled imports and review without disabling authorized merge policy. The existing review flag currently controls both scheduled review and merging, so a separate schedule gate is needed for exclusive ownership. Acknowledgement is not successful execution or Pages delivery. No write secret, pilot flag, production dispatch, or Cloudflare deployment is included in this stage.

## Test
node --test scheduler/public-nhl/scheduler.test.mjs

Do not deploy the isolated pilot module as an active dispatcher. The initial stage is only shadow observation plus tested request/reservation contract.

## Stage 02 — persistence contract
The separate SQLite-backed dispatch ledger now has atomic reserve/acknowledge/reconcile transitions and permanent history. Reopening the ledger preserves unresolved reservations and cooldown. Only independently verified exact run identity and terminal conclusion can close an acknowledged reservation. Unacknowledged or ambiguous dispatch remains locked, never expires automatically. Tested with Node's real SQLite engine; the Cloudflare adapter and controlled integration remain unbound and require runtime testing. A new optional PUBLIC_NHL_REVIEW_SCHEDULE_DISABLED repository variable lets the native review cron be suppressed without disabling authorized manual merge; absent or false preserves existing behavior. Do not set it until the replacement scheduler is approved. No production settings changed.

Test both suites: `node --test scheduler/public-nhl/scheduler.test.mjs scheduler/public-nhl/dispatch-ledger.test.mjs`.

## Stage 03 — integrated candidate
The dedicated configuration now selects integrated-worker.mjs and its own SQLite Durable Object. Disabled and shadow modes preserve read-only behavior. Controlled mode requires separate read and write credentials, exact actor ID, explicit approval policy, dispatch switch and an operator attestation that native schedules are disabled. Those settings are not enabled or verified in production. The Worker performs its first observation; the private coordinator independently repeats it before reserving and sending exactly one allowlisted POST. This splits the two observations across invocations (approximately 30–34 external calls each; coordinator adds at most one dispatch), below the documented 50 external subrequests per Free invocation. Actual workerd/runtime, CPU usage, binding behavior and account quotas still need verification. GitHub API 2026-03-10 dispatch returns a run ID on HTTP 200; an ambiguous outcome remains locked. A terminal receipt is not evidence of publication. No public dispatch endpoint, no bypass, no changes to native schedule settings. A stale/conflicting data PR or ambiguous reservation requires an explicit incident review; never clear locks or force a merge just to restore availability. The global 10-minute post-execution cooldown may extend real publication latency; measure before setting production cadence.

Test all three Node suites: `node --test scheduler/public-nhl/scheduler.test.mjs scheduler/public-nhl/dispatch-ledger.test.mjs scheduler/public-nhl/controlled-tick.test.mjs`.

References: https://docs.github.com/en/rest/actions/workflows?apiVersion=2026-03-10 ; https://developers.cloudflare.com/changelog/post/2026-02-11-subrequests-limit/ ; https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/
