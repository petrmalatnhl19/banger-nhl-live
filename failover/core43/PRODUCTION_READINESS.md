# CORE 4.3 failover: integration readiness checkpoint

Date: 2026-12-04. Draft PR #498. No production dispatch, V2 archive, schema changes, deployment or merge authorized.

## Verified database contract

Read-only SQL inspected public.core43_rotowire_freshness_monitor. Its two latest timestamps are maxima of observed_at and source_snapshot_at in nhl_core43_rotowire_observations. They are NOT starter import completion or original publication times. anon and authenticated currently lack SELECT on this view. Do not copy the production service role into a Worker.

A sampled database read returned 413 snapshots, 38,219 observations, latest observation 09:48:22 UTC and stale_source. These are point-in-time diagnostics only.

Before dispatch authorization:
- provision a specifically scoped read-only identity or authenticated server-side read-only endpoint for only the needed aggregate values;
- verify access as the intended identity, not administrator;
- add independent evidence of ordinary scheduled starter import completion, including zero-report runs;
- verify the dedicated GitHub dispatch identity and use its numeric actor ID;
- validate actual GitHub ZIP artifact layout in an authorized controlled run.
No automatic action may be enabled merely because GitHub workflow conclusion is successful or the observation clock is fresh.

## Implemented branch contracts

The single-file ZIP reader validates bounds, expected member, digest and run identity, avoids forwarding bearer credentials on download redirects and never extracts to disk. The receipt contract separates execution from verified new rows. Terminal verified execution is eligible for another distinct attempt only after cooldown and attempt limits. Unknown results remain locked. The initial limits (30 min since verified closure, 2 attempts per rolling 24 h) are conservative proposals, not approved production settings.

The new history adapter reads a bounded time range and rejects incomplete or changing page sets. It must not be used as sole proof that no old active run exists. A complete active-run query independent of creation time is required.

## Rollout gates

1. Finalize read-only identity, independently authoritative ordinary-import evidence, complete active-run discovery and decision window.
2. Finish wiring the durable ledger and reconciliation into the worker with explicit disabled/shadow/controlled modes and emergency kill switch.
3. Run isolated Node and workerd tests, review full diff and CI logs.
4. Request separate merge approval, then shadow deployment approval, then one controlled production dispatch approval.
5. Keep V2 archival independently disabled.

Rollback: disable dispatch mode, revoke only the dedicated dispatch credential if needed, restore prior Worker deployment following separate approval. Preserve ledger and verified receipt history; never delete unresolved attempts to force a retry.
