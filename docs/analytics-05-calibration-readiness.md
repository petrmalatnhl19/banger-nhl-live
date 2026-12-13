# ANALYTICS 05 — Probability calibration readiness

Audit date: 2026-12-13. Status: BLOCKED — no archived original win probabilities identified. Read-only audit; no schema or production model changes.

## Evidence

- ANALYTICS 04 PR #772 merged at 1efcde3f757b2b277c1c0ed271981255161d46ea; all four post-merge workflows passed.
- Inspected live public schema via information_schema.columns. nhl_prediction_archive contains expected goals (core41_away/home, core42_away/home), model versions, prediction timestamps, final scores and factor JSON. No dedicated probability/calibration/Brier fields identified. Search across public column names for prob, brier, calibr, win_chance returned no rows.
- Inspected actual top-level keys in core41_factors (292 rows with method key), core42_factors (202 rows with method key) and core42_goalie_review (199 rows with source key). Recursively inspected JSON object key names for prob, chance, odds, win, brier and calibr; no matches. These counts describe stored metadata, not verified evaluated sample sizes.
- Repository search found no Brier metric and no dedicated core42 home-win probability field. This audit does not rule out an uninspected alternate encoding or source.

## Decision

Do not display calibration curves, probability reliability or Brier scores as existing CORE 4.1/4.2 results. Expected goals and observed winner accuracy are not archived win probabilities. Do not silently reconstruct historical probabilities from expected goals, apply an assumed distribution, or backfill current values as original predictions.

Future readiness requires a separately approved, documented probabilistic model with immutable pregame outputs, version, timestamps, outcome definition (including overtime/shootout), verified identity and kickoff, and independent prospective evaluation. Keep experimental results separate from production and use sample counts and uncertainty. No implementation or deployment of probability generation or archival changes is authorized by this audit.

The existing verified winner-accuracy, goal-MAE and per-game history remain valid within their stated evaluation rules. Continue UI research reporting independently of this blocked probability-calibration feature.
