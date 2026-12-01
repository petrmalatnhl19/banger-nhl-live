# BANGER FACTOR LAB 01 — isolated research foundation

No imports from CORE, UI, production workflows or database writers. No new dependencies, credentials, migrations, triggers or schedules. CI is PR/manual only. The project is for NHL sports statistics research. It does not publish predictions or evaluate betting markets.

## Registry and coverage

40 stable identifiers in `registry.py`. Stage 01 implemented three extraction paths: nominal home-side indicator (non-neutral games only; not an estimated effect), starting-goalie identity/status, projected forward/defensive groups. Stage 02 adds five extractors (four using official slate history, one conditional on a reviewed venue catalog); the other 32 are explicitly `registered_only`. All are unvalidated research inputs. GSAx and other cumulative metrics remain unavailable until a source contract establishes the statistics coverage end; a receipt timestamp alone is not that proof. PP/PK units, player absences and goaltender workload require additional source contracts. No parallel scraping or import jobs are created.

## Source contracts

- Official NHL schedule API GET: bounded response, timeout, limited retries on transient errors, no redirects. Schedule IDs and team IDs are validated before planning. No odds fields are retained.
- Existing `lineups.json` (NHL.com and authorized existing pipeline exports), `starting_goalies.json`, `rotowire_goalies.json`; exact game/team matching for goalie identities. Missing publication timestamp remains null. Current files cannot establish historical immutable provenance, so manual run is reconstructed only.
- Optional local JSON export from existing Supabase read-only queries with keys `schedules` and `starters`. Schedule rows: `game_id`, `fetched_at`, `kickoff_at`, `home_team`, `away_team` and optional explicitly archived `neutral_site` (current Supabase schema lacks this last field; do not infer it). Starter rows from `core43_verified_starter_evidence`: `game_id`, `team_code`, `goalie_id`, `evidence_status`, `source_published_at`, `verified_at`, `created_at`. No database client or write credentials are needed. MoneyPuck snapshots and historical prediction factors are inventoried but not accepted as values yet. No source-specific licensing rights have been independently confirmed; review before redistribution.

Additional optional SELECT-export keys are `observations` (RotoWire archive), `goalies` (MoneyPuck snapshots), and `predictions` (historical prediction archive). Exact columns and validation are in `archive_sources.py`; maximum 5,000 rows per export. RotoWire archived identity is eligible only with exact game/team, article identity, and publication ≤ source snapshot ≤ observation ≤ creation ≤ cutoff; conflicting latest identities are rejected. MoneyPuck and prediction exports are inspected for availability/schema quality only: the existing columns don't establish cumulative coverage end or individual factor provenance. These values remain blocked. Diagnostics now report all 40 factors and all five archive contracts independently, including reasons, accepted-value ages, and zero counts for unused data categories.

## Planner, provenance and dry run

UTC five-window plan: 24h, 6h, 120m, 60m (reference), 15m. Due window is the five minutes **before** the cutoff, never after. A missed window cannot become authentic. A changed schedule start produces a different deterministic ID; conflicting schedule revisions in a batch are rejected. Schedule state other than `OK` blocks collection. No real-time scheduler or durable persistence is included. In-memory record identity includes data category and version; duplicates are reported, conflicts retain the first record and are flagged. Durable uniqueness enforcement belongs to stage 06.

```sh
python3 -m unittest -v factor_lab.test_factor_lab
python3 -m factor_lab --date 2026-12-01 --limit 5 --output /tmp/factor-report
```

If the live source is inaccessible, an existing official response can be provided using `--schedule-file` and the documented actual `--schedule-observed-at` UTC. `--archive` optionally supplies the local read-only export. JSON and Markdown outputs stay local; no automatic commit or upload. Outputs are reconstructed research, never authentic or statistically validated. Synthetic tests are isolated. A value with absent publication time can be reconstructed only when an independently observed source timestamp is at or before cutoff; it cannot be authentic. Future, stale, revised or postgame evidence is rejected. Hashes identify normalized source evidence, not proof of immutable storage.

## Audit and next stages

### Stage 02 — calendar workload research

The optional `--history-file` and `--history-observed-at` inputs enable an official NHL slate history adapter. Registry 1.1.0 adds three implemented extractors: complete calendar days without a game (zero for consecutive NHL slate dates), back-to-back, and three games across four NHL slate dates including the target. An exact rest count is unavailable if no prior completed game can be established in the contiguous history (up to seven preceding days). A missing or ambiguous slate is never treated as an empty one. Postponed, unfinished, conflicting, revised, or later-observed records fail closed. No result or score is used. It measures schedule-derived workload, not physiological fatigue.

Registry 1.2.0 adds signed venue timezone displacement and conditional straight-line venue distance. The timezone comparison uses the same target kickoff instant for both IANA zones, with the NHL-supplied offset independently checked at each game's kickoff. It does not confuse daylight-saving changes with a change of venue zone. Unknown or inconsistent zones are missing. Actual team itinerary, home base visits, travel mode and fatigue are not known.

Distance requires `--venue-catalog` with a reviewed JSON object `venues` array: exact `venue` and `zone` from NHL, numeric `latitude` and `longitude`, HTTPS `source_url`, `license`, UTC `observed_at`, and ISO date `valid_from`/`valid_to`. The optional bundled `factor_lab/venue_catalog.json` contains 32 venue identities reconciled against official NHL schedule responses for Nov 28 and Dec 5, 2026, and Wikidata P625 structured coordinates (CC0-1.0; https://www.wikidata.org/wiki/Wikidata:Licensing). Exact statement IDs are retained, preferred rank used where present, and coordinates rounded to 0.001 degree. Bell Centre/Centre Bell and SAP Center/SAP Center at San Jose are explicit name matches. Validity is conservatively limited to first and last observed slate dates for each venue; it is not a claim about historical naming or future availability. The catalog observation timestamp is the actual retrieval date, not backdated. No independent survey accuracy is claimed. Use explicitly with `--venue-catalog factor_lab/venue_catalog.json`. The value is great-circle arena-to-arena distance in km, not flight distance or actual route. Without both eligible entries it stays missing. Goalie minutes remain registered only. All CLI output remains reconstructed and local. No automatic data acquisition or production integration is added.

Base audit on 2026-12-01: archive 215; finalized 185; paired 132; goalie snapshots 1,844; RotoWire observations 37,819; schedule snapshots 2,409; starter evidence 1,064; V1 1; V2 0. Read-only catalog and aggregate queries only. PR #230/#258 and production CORE remain untouched.

Stage 02 rest/fatigue/schedule, 03 goalie metrics, 04 advanced team metrics, 05 player/lineup impact, 06 immutable archive/automation, 07 statistical validation, 08 experimental CORE integration. None enabled in this phase. Before stage 06, verify archival evidence, data rights, source completeness and persistent idempotency.
