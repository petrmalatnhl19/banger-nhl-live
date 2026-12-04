# CORE43 controlled failover simulation

This isolated, offline model is not imported by the Worker, has no external endpoint, credentials, or live dispatch adapter, and does not change deployed storage. All inputs are synthetic observations, not live proof of readiness.

A simulation can reserve only if independent, trusted observations establish a missing scheduled run, stale source data, non-current import, a successful history read, no rate limit, no running or queued import, and healthy Cloudflare and Supabase. Missing or contradictory readings block the simulation. A healthy import is not inferred from successful GitHub history. A stale source without a missing scheduled run is blocked and diagnosed separately.

The disposable ledger serializes reservations and never reuses IDs. At most two successful/reserved attempts are permitted in a rolling 24-hour window, separated by 30 minutes. Any unresolved reservation or ambiguous outcome blocks every new request ID, even after restart and cooldown; manual reconciliation design is deferred. Emergency disable blocks the simulator without modifying history. This does not claim production exactly-once execution. A Cloudflare outage cannot be measured by the offline model itself; it must eventually be observed by an independent system.

Run `node --test failover/core43/controlled-simulation.test.mjs` with Node 24. No real dispatch, scheduling, production token, deployment setting, or archive activation is provided by this project stage.

## Stage E: decision validity and recovery gates

Synthetic GitHub, Supabase, Cloudflare and schedule check timestamps must each be nonnegative safe integers, no later than decision time, and at most 15 minutes old. These are check times, not source publication times. The 15-minute bound is experimental and must be validated against production observations. A trusted boolean alone is not proof of provenance.

## Proposed activation and rollback contract (not implemented)

Before any activation: require independent scheduler coverage evidence, complete paginated GitHub history, source freshness and import freshness measured separately, a verified common import identity and database idempotence, a fresh queue check, and explicit operator approval. Unknown or contradictory evidence blocks activation. Test ambiguous acceptance, concurrent dispatch and restart recovery with disposable storage and stub adapters first.

If a future pilot is authorized, any uncertain dispatch, missing evidence, unexpected duplicate, or monitoring outage must block new reservations. Disable dispatch independently of the scheduler, return to monitor-only mode, retain all ledger and audit records, and inspect outstanding runs and database evidence before any manual reconciliation. Never retry an ambiguous attempt merely because a timeout or cooldown elapsed. Re-enable only after a new review and explicit approval. Do not enable V2 archive writes as part of this procedure.

Current rollback is simply to leave the existing production Worker in shadow mode: this draft contains no production dispatch mechanism. No live rollback or activation has been performed.

## Stage F: read-only recovery classification

Synthetic recovery receipts must match the attempt, be trusted, complete, fresh and observed after reservation. Contradictory run/import evidence is blocked. Even apparent completion or absence of a run requires review; absence does not prove rejection. The classifier never mutates the ledger or permits retry. Production correlation and operator reconciliation remain unimplemented.
