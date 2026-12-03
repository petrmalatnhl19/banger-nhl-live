# CORE43 controlled failover simulation

This isolated, offline model is not imported by the Worker, has no external endpoint, credentials, or live dispatch adapter, and does not change deployed storage. All inputs are synthetic observations, not live proof of readiness.

A simulation can reserve only if independent, trusted observations establish a missing scheduled run, stale source data, non-current import, a successful history read, no rate limit, no running or queued import, and healthy Cloudflare and Supabase. Missing or contradictory readings block the simulation. A healthy import is not inferred from successful GitHub history. A stale source without a missing scheduled run is blocked and diagnosed separately.

The disposable ledger serializes reservations and never reuses IDs. At most two successful/reserved attempts are permitted in a rolling 24-hour window, separated by 30 minutes. Any unresolved reservation or ambiguous outcome blocks every new request ID, even after restart and cooldown; manual reconciliation design is deferred. Emergency disable blocks the simulator without modifying history. This does not claim production exactly-once execution. A Cloudflare outage cannot be measured by the offline model itself; it must eventually be observed by an independent system.

Run `node --test failover/core43/controlled-simulation.test.mjs` with Node 24. No real dispatch, scheduling, production token, deployment setting, or archive activation is provided by this project stage.
