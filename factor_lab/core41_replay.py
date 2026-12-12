"""Research-only reproduction of the deployed quality-gated CORE 4.1 ensemble."""

from math import isfinite

from .planner import digest, iso, utc
from .team_relative_goalie_capture import BASELINE, LEAD_MINUTES

COMPONENTS = (("xg4", "xg4", .40), ("goalie32", "goalie32", .25),
              ("special33", "special33", .20), ("form31", "advanced", .15))


def number(value):
    return type(value) in (int, float) and isfinite(value)


def available(value, minimum):
    return number(value) and value >= minimum


def time_or_none(value):
    try:
        return utc(value)
    except (ValueError, TypeError):
        return None


def ensemble(inputs):
    weights = {model: weight for model, _, weight in COMPONENTS}
    names = {row["model"] for row in inputs}
    if len(names) != len(inputs) or not names <= weights.keys() or "xg4" not in names or len(names) < 2:
        raise ValueError("insufficient_or_duplicate_core41_components")
    ordered = sorted(inputs, key=lambda row: tuple(weights).index(row["model"]))
    total = sum(weights[row["model"]] for row in ordered)
    return {side: max(.4, min(6, sum(weights[row["model"]] * row[side]
                                    for row in ordered) / total)) for side in ("home", "away")}


def replay(snapshot, schedule, cutoff, observed_at):
    """Apply the original gates plus the research availability and window gates.

    observed_at is the actual receipt time for this version of the row. A
    retrospective export cannot be assigned a pregame receipt time.
    """
    as_of = utc(cutoff)
    kickoff = utc(schedule["kickoff_at"])
    receipt = utc(observed_at)
    ahead = (kickoff - as_of).total_seconds() / 60
    if not LEAD_MINUTES[0] <= ahead <= LEAD_MINUTES[1]:
        raise ValueError("core41_outside_pregame_window")
    if (str(snapshot["game_id"]) != str(schedule["game_id"])
            or any(snapshot[side + "_team"] != schedule[side + "_team"] for side in ("home", "away"))
            or schedule["home_team"] == schedule["away_team"]
            or schedule["source"] != "official_nhl_schedule"):
        raise ValueError("baseline_schedule_mismatch")
    if max(receipt, utc(schedule["fetched_at"])) > as_of:
        raise ValueError("source_receipt_after_prediction")
    goalie = snapshot.get("goalie32_factors") or {}
    goalie_quality = goalie.get("goalie_data_missing") is False and all(
        available((goalie.get(side + "_goalie") or {}).get("shots"), 30) for side in ("home", "away"))
    inputs, excluded = [], {}
    for model, prefix, _ in COMPONENTS:
        values = {side: snapshot.get(prefix + "_" + side) for side in ("home", "away")}
        stamp = snapshot.get(prefix + "_predicted_at")
        at = time_or_none(stamp)
        if model == "goalie32" and not goalie_quality:
            excluded[model] = "insufficient_goalie_evidence"
        elif at is None or at > receipt or not all(available(value, .4) for value in values.values()):
            excluded[model] = "component_missing_invalid_or_late"
        else:
            inputs.append(dict(model=model, predicted_at=iso(at), **values))
    scores = ensemble(inputs)
    prediction = {key: snapshot[key] for key in ("game_id", "home_team", "away_team")}
    prediction.update(core41_version=BASELINE, core41_predicted_at=iso(as_of),
                      core41_home=scores["home"], core41_away=scores["away"])
    result = dict(prediction=prediction, inputs=inputs, excluded=excluded, observed_at=iso(receipt),
                  source_sha256=digest(snapshot), schedule_sha256=digest(schedule))
    return dict(result, sha256=digest(result))


def audit_archived(rows, tolerance=1e-9):
    """Reproduce stored forecasts from the actual admitted components."""
    seen, missed = set(), []
    errors = []
    for row in rows:
        try:
            if row["game_id"] in seen:
                raise ValueError("duplicate archived game")
            seen.add(row["game_id"])
            scores = ensemble(row["inputs"])
            error = max(abs(scores[side] - row["core41_" + side]) for side in scores)
            errors.append(error)
            if error > tolerance:
                missed.append(row["game_id"])
        except (ValueError, TypeError, KeyError):
            missed.append(row.get("game_id"))
    return dict(rows=len(rows), matched=len(rows) - len(missed), mismatches=missed,
                max_absolute_difference=max(errors, default=None), tolerance=tolerance)
