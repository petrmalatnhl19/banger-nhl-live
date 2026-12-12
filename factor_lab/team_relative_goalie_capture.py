"""Dry-run of the fixed goalie candidate from existing read-only archive exports."""

import argparse
import json
import os
import re
from datetime import timedelta
from pathlib import Path
from tempfile import NamedTemporaryFile

from .local_archive import canonical
from .planner import digest, iso, utc
from .team_relative_goalie_identity import latest, official_rosters, require, resolve_starter, timeline
from .team_relative_goalie_v0 import VERSION, adjusted_sv, relative, transform

SCHEMA = "team-relative-goalie-shadow-v1"
BASELINE = "banger-core-v4.1-quality-gated"
LEAD_MINUTES = (45, 75)
MAX_SNAPSHOT_AGE = timedelta(hours=48)
REPLAY_KINDS = {"SIMULATED", "RECONSTRUCTED"}


def coverage_is_valid(row, cutoff, target_game):
    """Require a reviewed, team-scoped pregame game ledger matching the row."""
    proof = row.get("coverage_manifest")
    if proof is None:
        return False
    if not (digest(proof) == row.get("coverage_source_sha256")
            and proof["snapshot_sha256"] == row["source_sha256"]
            and str(proof["goalie_id"]) == str(row["goalie_id"])
            and proof["team_code"] == row["team_code"]
            and proof["review_status"] == "complete_game_level_reconciliation"
            and proof["source_url"].startswith("https://")
            and timeline(proof, cutoff, "coverage_end_at", "source_published_at", "reviewed_at")
            and utc(proof["coverage_end_at"]) <= utc(row["fetched_at"])):
        return False
    seen = set()
    ga = sa = 0
    for game in proof["games"]:
        game_id = str(game["game_id"])
        if not (re.fullmatch(r"[0-9]{10}", game_id)
                and game_id not in seen and game_id != target_game
                and game["status"] == "final" and game["team_code"] == row["team_code"]
                and str(game["goalie_id"]) == str(row["goalie_id"])
                and timeline(game, utc(proof["source_published_at"]), "completed_at", "observed_at")
                and utc(game["completed_at"]) <= utc(proof["coverage_end_at"])
                and type(game["goals_against"]) is int and type(game["shots_against"]) is int
                and 0 <= game["goals_against"] <= game["shots_against"]):
            return False
        seen.add(game_id)
        ga += game["goals_against"]
        sa += game["shots_against"]
    return bool(seen) and (ga, sa) == (row["goals_against"], row["shots_against"])


def team_reference(rows, identities, starter, cutoff, membership, target_game):
    team = starter["team_code"]
    eligible = [row for row in rows if row["team_code"] == team and row["situation"] == "all"
                and timeline(row, cutoff, "fetched_at", "created_at")
                and cutoff - utc(row["fetched_at"]) <= MAX_SNAPSHOT_AGE]
    require(eligible, "missing_fresh_team_snapshot")
    newest = max(utc(row["fetched_at"]) for row in eligible)
    cohort = [row for row in eligible if utc(row["fetched_at"]) == newest]
    checksums = {row["source_sha256"] for row in cohort}
    require(len(checksums) == 1 and re.fullmatch(r"[a-f0-9]{64}", next(iter(checksums))),
            "conflicting_team_snapshot")
    roster_split_ids = {str(row["goalie_id"]) for row in identities
                        if row["team_code"] == team and row["source"] == "moneypuck_season_csv"
                        and utc(row["observed_at"]) == newest
                        and membership.get(str(row["goalie_id"])) == team}
    require(roster_split_ids == {str(row["goalie_id"]) for row in cohort
                                if membership.get(str(row["goalie_id"])) == team},
            "incomplete_or_unbound_team_snapshot")
    snapshots = {}
    for row in sorted(cohort, key=digest):
        goalie_id = str(row["goalie_id"])
        # A traded goalie can have a valid historical split for the old club.
        # The split is never attributed to the new club or included in its pool.
        if membership.get(goalie_id) != team:
            continue
        previous = snapshots.get(goalie_id)
        require(previous is None or previous == row, "conflicting_goalie_snapshot")
        snapshots[goalie_id] = row
        require(coverage_is_valid(row, cutoff, target_game), "unverified_team_game_coverage")
    samples = {key: (row["goals_against"], row["shots_against"]) for key, row in snapshots.items()}
    starter_id = starter["goalie_id"]
    require(len(samples) >= 2 and starter_id in samples, "missing_team_or_starter_sample")
    score = relative(starter_id, samples)
    ga = sum(value[0] for value in samples.values())
    sa = sum(value[1] for value in samples.values())
    return dict(relative=score, team_sv=adjusted_sv(ga, sa), goals_against=ga,
                shots_against=sa, goalie_count=len(samples), snapshots=list(snapshots.values()))


def capture(bundle, game_id, category):
    """Classify a replay. Authentic pregame capture is gated off in this release."""
    game_id = str(game_id)
    require(category in REPLAY_KINDS, "authentic_capture_disabled")
    require(re.fullmatch(r"[0-9]{10}", game_id), "invalid_nhl_game_id")
    record = dict(schema=SCHEMA, game_id=game_id, model_version=VERSION,
                  data_category=category, prospective_eligible=False,
                  prediction_at=None, kickoff_at=None, baseline=None, candidate=None,
                  schedule=None, goalies={}, starter_status={"home": "unknown", "away": "unknown"},
                  quality="rejected", rejection_reason=None)
    try:
        # Project onto the input contract so a final score or postgame status
        # can neither affect the candidate nor be copied to the shadow record.
        fields = ("game_id", "home_team", "away_team", "core41_version",
                  "core41_predicted_at", "core41_home", "core41_away")
        baselines = [{field: row[field] for field in fields} for row in bundle["predictions"]
                     if str(row["game_id"]) == game_id and row.get("core41_predicted_at")]
        for baseline in baselines:
            transform(baseline["core41_home"], baseline["core41_away"], 0, 0)
        require(baselines and len({digest(row) for row in baselines}) == 1,
                "missing_or_conflicting_core41_baseline")
        baseline = baselines[0]
        require(baseline["core41_version"] == BASELINE, "wrong_baseline_version")
        cutoff = utc(baseline["core41_predicted_at"])
        record.update(prediction_at=iso(cutoff), baseline=baseline)
        schedule = latest(
            [row for row in bundle["schedules"] if str(row["game_id"]) == game_id
             and row["source"] == "official_nhl_schedule" and utc(row["fetched_at"]) <= cutoff],
            lambda row: utc(row["fetched_at"]),
            lambda row: (utc(row["kickoff_at"]), row["home_team"], row["away_team"]),
            "conflicting_schedule")
        require(schedule is not None, "missing_pregame_schedule")
        kickoff = utc(schedule["kickoff_at"])
        record.update(kickoff_at=iso(kickoff), schedule=schedule)
        teams = {side: schedule[side + "_team"] for side in ("home", "away")}
        require(len(set(teams.values())) == 2 and all(
            re.fullmatch(r"[A-Z]{3}", team) and team == baseline[side + "_team"]
            for side, team in teams.items()), "schedule_baseline_team_mismatch")
        lead = (kickoff - cutoff).total_seconds() / 60
        require(LEAD_MINUTES[0] <= lead <= LEAD_MINUTES[1], "core41_outside_pregame_window")

        rosters, membership = official_rosters(bundle["official_rosters"], teams.values(), cutoff)
        for side, team in teams.items():
            goalie = resolve_starter(bundle, game_id, team, cutoff, rosters[team])
            record["goalies"][side] = goalie
            record["starter_status"][side] = goalie["status"]
            goalie["team_reference"] = team_reference(
                bundle["goalies"], bundle["identities"], goalie, cutoff, membership, game_id)
        home, away = transform(baseline["core41_home"], baseline["core41_away"],
                               record["goalies"]["home"]["team_reference"]["relative"],
                               record["goalies"]["away"]["team_reference"]["relative"])
        record.update(candidate=dict(home=home, away=away), quality="accepted")
    except (KeyError, TypeError, AttributeError, OverflowError):
        record["rejection_reason"] = "invalid_input_contract"
    except ValueError as exc:
        record["rejection_reason"] = str(exc)
    return dict(record=record, sha256=digest(record))


def archive_replay(directory, envelope):
    """Publish a complete file exclusively. A different payload cannot replace it."""
    record = envelope["record"]
    require(record["schema"] == SCHEMA and record["model_version"] == VERSION
            and record["data_category"] in REPLAY_KINDS and record["prospective_eligible"] is False
            and re.fullmatch(r"[0-9]{10}", record["game_id"])
            and digest(record) == envelope["sha256"], "invalid_replay_envelope")
    directory = Path(directory) / record["data_category"]
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / (record["game_id"] + "-" + VERSION + ".json")
    payload = (canonical(envelope) + "\n").encode()
    with NamedTemporaryFile(dir=directory) as pending:
        pending.write(payload)
        pending.flush()
        os.fsync(pending.fileno())
        try:
            os.link(pending.name, path)
        except FileExistsError:
            require(path.read_bytes() == payload, "immutable_replay_conflict")
            return "duplicate"
    return "added"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle", type=Path, required=True)
    parser.add_argument("--game", required=True)
    parser.add_argument("--category", choices=sorted(REPLAY_KINDS), required=True)
    parser.add_argument("--local-replay-archive", type=Path)
    args = parser.parse_args()
    envelope = capture(json.loads(args.bundle.read_text(encoding="utf-8")), args.game, args.category)
    result = dict(mode="isolated_replay", **envelope)
    if args.local_replay_archive is not None:
        result["local_archive"] = archive_replay(args.local_replay_archive, envelope)
    print(canonical(result))


if __name__ == "__main__":
    main()
