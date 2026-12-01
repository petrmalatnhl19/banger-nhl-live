# CORE 4.3 independent failover: operational gate

## Scope
The GitHub watchdog ships independently of the external worker. No CORE calculation, archive writer or Supabase migration changes. The worker has no dispatch endpoint, production token or active cron. Its SQLite reservation mechanism is exercised only with a simulated adapter.

## Source freshness
After a successful observation archive on main, publish a small receipt of the actual source snapshot timestamp, workflow run ID, attempt and SHA. The watchdog reads it with Actions read permission, verifies repository/branch/event/conclusion and receipt identity, bounds ZIP and JSON sizes, never extracts files or forwards its token to blob storage. Missing receipt stays unknown. No database credential is granted to the watchdog. A snapshot timestamp is not an individual goalie confirmation timestamp.

## Provider choice
- Cloudflare Cron + SQLite Durable Objects: independent of GitHub scheduling and Supabase; suitable for serializing reservations; free tier available within documented quotas; separate worker and operational account.
- Google Cloud Scheduler: independent at-least-once trigger; first three jobs free per billing account, then $0.10/job/31 days; target compute and durable state cost separately; duplicate delivery must be handled.
- Supabase Cron: external to GitHub but shares production database availability and resource budget; pg_cron recommended <=8 concurrent jobs and <=10 minute durations; excluded because no production DB changes are authorized.

Prefer Cloudflare for shadow testing, not as a guarantee of trigger delivery. References:
- https://developers.cloudflare.com/workers/configuration/cron-triggers/
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/durable-objects/
- https://cloud.google.com/scheduler/pricing
- https://docs.cloud.google.com/scheduler/docs/overview
- https://supabase.com/docs/guides/cron

## Isolated verification
Run `node --test failover/core43/worker.test.mjs` with Node 24. SQLite transactions persist reservations across restart, serialize duplicate attempts, enforce two attempts per rolling 24 hours and 30 minute cooldown. Ambiguous adapter errors consume the reservation; never retry the same ID. This is a local SQLite adapter test, not a deployed Durable Object integration test. The additional Miniflare workerd suite exercises actual local Cloudflare scheduled events, SQLite Durable Objects, persistence, duplicate reservations, limits, public route denial and disabled mode, using a stubbed outbound network. Run npm ci --prefix failover/core43 --ignore-scripts followed by npm --prefix failover/core43 run test:runtime. No test fixture is referenced by wrangler.toml. The shadow Worker only reads public GitHub history; it does not dispatch. No deployment or paid account is authorized by this change.

## Rollout and acceptance
1. Merge monitor changes only after review and green CI. Keep archive writer off. Confirm the first successful source receipt on main and that watchdog reports actual source age.
2. Collect at least 7 days: receipt availability >= 95% of successful observation runs; no erroneous fresh status; diagnostics after successful feed within 5 minutes p95 when Actions can run; zero archive writes. Track nominal misses separately from source staleness.
3. Separately authorize an isolated Cloudflare preview with no production token, enable shadow mode and one 15-minute cron only in that environment. Require >= 95% of expected shadow ticks over 7 days, no duplicate/uncertain simulated sends beyond budget, no sensitive log content, and test emergency disable.
4. Production failover remains NO-GO until separate review of a scoped repository credential, dispatch authorization, fresh preflight checks of active/queued runs, deduplication at the import entrypoint, persistent reservation reconciliation and actual Cloudflare runtime tests. Independent triggers do not eliminate GitHub service outages or a race with native scheduling.
5. Rollback: retain receipt and ledger logs, disable external cron and set MODE=disabled, revoke any future dispatch credential; revert workflow changes independently if necessary. Never delete or backfill V1/V2 archives.

## Shadow receipt collection
The default wrangler.toml stays disabled and has no cron. The separate wrangler.shadow.example.toml is an undeployed template for a dedicated shadow Worker, with a 15-minute cadence (96 nominal checks daily, 672 weekly), no public route, production credentials or dispatch capability. Cloudflare activation requires separate approval and an existing authorized account. Each tick records its scheduled and actual check timestamps, state and dispatch=false in structured logs and the isolated Durable Object. Duplicate scheduled timestamps count once in the SQLite ledger; an eight-day rolling retention covers the seven-day measurement window. Network errors record history_unavailable, never a successful import. For a seven-day observation, compare unique tick timestamps with the nominal 672; target at least 639, and report missing and late ticks separately. Rollback by disabling the shadow cron and setting MODE=disabled; preserve the evidence through the assessment. Do not deploy the test fixture.
