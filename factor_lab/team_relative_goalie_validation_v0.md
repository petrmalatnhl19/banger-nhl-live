# TEAM RELATIVE GOALIE v0 — proposed prospective protocol

Status: protocol recorded; capture not activated; final freeze pending.

- Fixed transform: coefficient 0.025, pooled team reference including starter, prior 12 goals / 120 shots. No tuning during evaluation.
- Exclude every game starting before final freeze and every game previously used in research. Development exclusion manifest is reconstructed, not proof of original membership.
- Require immutable pregame capture after final freeze, same game and cutoff for baseline and candidate, independently verified NHL identity and team membership, timestamped starter evidence and snapshot provenance. Missing or conflicting evidence is rejected, never imputed as valid.
- Primary endpoint: paired mean absolute error of home and away final goal totals, using the same official result convention for both models. Secondary: winner classification, margin error, coverage, confirmed/projected strata. Tied projections count as incorrect in winner accuracy.
- Proposed fixed evaluation: first 300 eligible completed games in kickoff order, game ID tie-break. Report all exclusions and coverage; no outcome-based exclusions or interim tuning. If season ends before target, report incomplete exploratory evidence.
- Report paired MAE difference and 95% uncertainty using calendar-week block bootstrap; report paired winner discordance and descriptive exact McNemar test, noting dependence. No probability scores without actual probabilities.
- Proposed practical threshold: candidate MAE at least 0.01 goals lower than baseline and upper confidence bound below zero; otherwise inconclusive or unfavorable. This is a research criterion, not a production release gate. Sample size is operational, not power-validated.
- Compare CORE 4.1 on identical inputs; CORE 4.2 separately only on matched eligible games and comparable horizons.
- Before activation: validate identity evidence, capture implementation, exact cutoff policy, hash of code and manifest, reproducible tests, and approved freeze timestamp. No production changes or archive writes authorized by this protocol.
