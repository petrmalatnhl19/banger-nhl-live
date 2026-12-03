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

## Shadow history diagnostics v2 (draft; separate rollout approval)
The observed 2026-12-02 10:00 CET production event only establishes that one history read failed;
the old code collapsed non-2xx, malformed data and exceptions. Rate limiting is a hypothesis,
not evidence. GitHub public history accepts unauthenticated GET; a fine-grained PAT restricted
to this repository with Actions: read (plus implicit metadata) is an optional secret
`GITHUB_HISTORY_TOKEN`; GitHub App installation tokens with Actions: read are a more maintainable
long-term alternative but need rotation/installation management. No write permission, no token
creation or deployment in this PR. Never put tokens into TOML, logs or source control.
Public API has lower limits (typically 60/hour per originating IP); authenticated user tokens
typically 5,000/hour, subject to secondary limits. The Worker makes at most two GETs per tick
and does not retry authentication, permissions, rate-limit or redirect responses. Transient network,
timeout and 5xx failures get one bounded retry unless rate headers prohibit it. Individual requests
timeout after 5 seconds. Numeric Retry-After and exhausted primary rate reset are persisted in the ledger;
subsequent slots observe the backoff across restart without another GitHub request. The response page is reduced to 30 recent runs; it is not a full historical census.
GitHub: https://docs.github.com/en/rest/actions/workflow-runs
Cloudflare: https://developers.cloudflare.com/durable-objects/platform/limits/

Existing state field remains compatible; reason, status, numeric rate headers, elapsed time,
run count, newest run update age, last successful history read, and diagnostic_ok are additive.
The latest successful run timestamp is NOT a RotoWire source snapshot timestamp. The existing
GitHub watchdog source receipt reader remains the authority for source age; the shadow Worker
explicitly reports source age as unmeasured. Use GitHub watchdog artifact for source freshness and
pregame readiness / V2 dry-run timelines separately. No production writes or dispatch calls.

For monitoring, retain original timestamps and canonicalize each scheduled time to its 15-minute
UTC bucket. Baseline provisional 2026-12-01 19:15 CET; verify first cron via Observability.
Count each canonical slot once; duplicate log events separately. Use 672 expected slots over
seven days, threshold 639. After approved deployment, start a separate 672-slot window:
count stored unique successful (diagnostic_ok=true and storage_ok=true) reads, failures by reason,
missing slots, duplicate events, late checks and observed history ages. Legacy records without
diagnostic_ok are unknown, not successes. New SQLite table preserves detailed receipts for eight
days without rewriting existing shadow_ticks rows. Logs are required to identify storage failures.
The full diagnostic readiness metric additionally requires actual source receipt evidence and
workflow handoff timing; do not infer these from GitHub history read success.

Manual validation: Cloudflare dashboard > Workers & Pages > core43-watchdog-shadow >
Observability > Logs; filter kind=core43_shadow_tick, inspect first cron after approved version
deployment and reason/http_status/rate_remaining/storage_ok/dispatch; export evidence for both
windows. Compare to GitHub watchdog artifact including source age and handoff. Confirm workers.dev
and preview URLs off, cron unchanged, dispatch false and V2 writes disabled. Roll back to previous
version without deleting SQLite namespace/ledger; disable cron if necessary. Do not approve rollout
until CI and outstanding source-age and production verification checks are reviewed.

## Independent metrics v1
Keep diagnostic_ok unchanged for compatibility. Count unique slot_ms for scheduler coverage, slot_delay_ms for timing, storage_ok for persistence, github_history_read_ok for validated history reads (null when skipped), and github_history_fresh for run-update freshness (null when unknown). Stale history is a successful read but not fresh. Report each denominator separately; legacy records lack the new metrics. rotowire_source_age_seconds remains null in the Worker: use the trusted watchdog source receipt separately. Do not equate history freshness with source freshness. The existing stricter diagnostic gate remains unchanged. No dispatch or deployment is enabled.

## Independent metrics v2
Freshness uses exact integer `history_age_ms` (inclusive 1,800,000 ms); the rounded `history_age_seconds` remains descriptive only. Historical receipts are immutable, and v1 freshness at a rounded 1,800 seconds is ambiguous: report it as unknown in retrospective analysis. Count the new schema separately from earlier coverage. `scheduler_tick_observed` means the scheduled handler was observed, not that GitHub ran or evidence was imported; durable receipt presence establishes persistence. `github_workflow_recent_success` concerns a successful workflow run, not source acquisition. `import_success` and RotoWire source age remain null until measured independently. No production dispatch, migration, or deployment is enabled.
