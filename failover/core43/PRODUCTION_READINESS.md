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

## Scoped observer implementation (not deployed)

New function: supabase/functions/core43-observer/index.ts. The function accepts GET only, checks an independent CORE43_OBSERVER_TOKEN (random at least 256 bits), then reads a fixed three-column projection from the existing view. The service credential stays inside Supabase. Responses are not cacheable; no arbitrary filters, writes or URLs are accepted. Authentication is checked before any DB access. The Worker client uses only the dedicated token and refuses any claim of starter import completion.

After separate deployment approval, set CORE43_OBSERVER_TOKEN directly in Supabase secrets and as the corresponding Worker secret; never commit or paste it in chat. Deploy only the new function with gateway JWT verification disabled for this explicitly authenticated service-to-service endpoint. Check unauthenticated GET returns 401, POST returns 405, authenticated GET returns only the documented projection, and verify no modification to other functions or schema.

This endpoint alone does not authorize dispatch. It does not solve independent ordinary-import evidence or lack of complete active-run discovery.

## Integrated branch candidate

The Worker now has a controlled_failover mode routed exclusively through the internal Durable Object. Public HTTP remains a 404. The committed isolated configuration is disabled with no cron. A controlled tick requires all three explicit settings (MODE=controlled_failover, CORE43_FAILOVER_ENABLED=yes, CORE43_FAILOVER_POLICY=core43-pilot-v1), plus a dedicated Actions write credential, a separate read credential, known dispatch actor ID, and the scoped observer token. These values are not configured in production by this PR.

Proposed pilot policy: 45 minutes since last schedule creation AND verified ordinary execution, source older than 60 minutes, observation age at most 5 minutes, valid Cloudflare slot within 5 minutes, independent complete active-run checks immediately before reservation, at least 30 minutes from last verified closure and at most 2 reservations in a rolling 24-hour window. The policy requires a verified ordinary receipt as a baseline; if no baseline exists it remains blocked. Schedule and dispatch can still race after the final check; retain workflow concurrency and existing database idempotence. The new mode neither changes prediction mathematics nor enables V2 archival.

Deployment/activation are separate:
- Merge only after all isolated tests and reviewed CI logs pass.
- Deploy the observer function separately and set its dedicated secret; verify the fixed read-only contract.
- Deploy the Worker in shadow with controlled switch off. Preserve its existing Durable Object namespace and state; inspect existing bindings and version before deploying.
- Verify ordinary receipt artifact identity, actual download host/layout and digest with existing regular runs, plus history pagination/status coverage. No dispatch needed to verify these.
- Verify configured credentials are scoped to this repository and the dispatch actor matches the expected dedicated identity.
- Review proposed policy with the operator; obtain separate approval for a controlled pilot before changing any activation flags.
- Stop by setting CORE43_FAILOVER_ENABLED=no or MODE=disabled, without deleting evidence; canceling a running import is a separate operator decision.
- If a request outcome is uncertain, investigate the exact run/artifact and never manually clear the ledger just to retry.
