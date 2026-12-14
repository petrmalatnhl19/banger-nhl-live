# CORE 4.3 first prospective archive pilot

The [manual pilot workflow](../.github/workflows/core43-manual-archive-pilot.yml) runs on `main` in the BANGER NHL LIVE repository. The default `confirm_write=false` checks eligibility and reports the SHA-256 when a capture is ready. The scheduled V2 monitor runs in read-only mode.

For a real insert, the repository owner starts a new manual run with the NHL game ID, selects `confirm_write`, and types `WRITE-<game ID>` in the confirmation field. A rerun requires a fresh manual dispatch with a new confirmation. The Actions summary records the approving account ID, game ID and run ID. The `core43-archive-pilot` environment restricts deployment to `main` and disallows administrator bypass of any configured environment protection.

Start the write run 75 to 45 minutes before kickoff after both starters are verified and the CORE 4.2 snapshot is available. The runner rechecks the timing immediately before calling the experimental V2 writer. A blocked or duplicate write is reported in the run artifact and fails the requested write.

The script refuses historical or started games, stale capture windows, missing baseline, missing goalie identity and GSAx source evidence. The archive is experimental and not calibrated. An archive row is evidence of a prospective computation, not evidence of predictive accuracy.

After a successful run, use Supabase to verify the game ID, serialization version, SHA-256, inputs, and experimental status against the run artifact.
