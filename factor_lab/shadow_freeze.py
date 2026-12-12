"""Reproduce the CORE 4.3 research freeze from the already-exposed archives."""

import argparse
import json
from pathlib import Path

from .advanced_team_research import moneypuck_rows, official_rows
from .multifactor_research import file_digest, load_schedule
from .parsimonious_benchmark import VARIANTS, combine_features, estimate
from .planner import digest, utc

METHOD = "core43-factor-lab-09-v1"
FREEZE_POLICIES = {
    "window_minutes": [45, 75], "weeks": 16, "minimum_games": 400, "minimum_week_blocks": 12,
    "primary": "paired_goal_margin_mae:M2-M1", "minimum_margin_gain": .02,
    "secondary": ["home_mae", "away_mae", "score_mae", "winner_accuracy", "coverage", "weekly_stability"],
    "maximum_score_harm": .01, "core42_max_gap_minutes": 15, "goalie_coefficient": .025,
}
DEPENDENCIES = ("advanced_team_research.py", "multifactor_research.py", "parsimonious_benchmark.py",
                "shadow_freeze.py", "shadow_collection.py", "shadow_sources.py", "planner.py",
                "core41_replay.py", "goalie_pilot_receipts.py", "lineup_intelligence.py", "local_archive.py")


def freeze(days, games, nhl, mp, source_hashes, cutoff, additional_excluded):
    as_of = utc(cutoff)
    training_games = [g for g in games if g["id"]//10**6 == 2025 and g["start"] < as_of]
    panel = combine_features(days, training_games, nhl, mp)
    train = [r for r in panel if all(r["features"].get(c) is not None for c in VARIANTS["M4"])]
    if not train:
        raise ValueError("empty_frozen_training_cohort")
    params = {name:estimate(train, [], columns)[1] for name,columns in VARIANTS.items() if name!="M4"}
    # Exclude every fixture exposed by these input schedule responses, including
    # already inspected future dates. Any earlier scheduled kickoff is excluded separately.
    excluded = sorted({int(g["id"]) for g in games} | {int(v) for v in additional_excluded})
    result = dict(method=METHOD, frozen_at=cutoff, prospective_start=None, policy=FREEZE_POLICIES,
                  train_season=2025, training_game_ids=sorted(r["game"]["id"] for r in train),
                  excluded_game_ids=excluded, model_parameters=params,
                  inputs_sha256=source_hashes,
                  code_sha256={p:file_digest(Path(__file__).with_name(p)) for p in DEPENDENCIES})
    return dict(result, sha256=digest(result))


def load_freeze(path):
    data=json.loads(Path(path).read_bytes())
    proof={k:v for k,v in data.items() if k!="sha256"}
    if (digest(proof)!=data.get("sha256") or data["method"]!=METHOD
            or data["policy"]!=FREEZE_POLICIES or data["prospective_start"] is not None
            or set(data["code_sha256"])!=set(DEPENDENCIES)
            or any(file_digest(Path(__file__).with_name(p))!=h for p,h in data["code_sha256"].items())):
        raise ValueError("invalid_or_changed_research_freeze")
    return data


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--schedule",nargs="+",type=Path,required=True)
    parser.add_argument("--official",nargs="+",type=Path,required=True)
    parser.add_argument("--moneypuck",type=Path,required=True)
    parser.add_argument("--archive-game-ids",type=Path,required=True)
    parser.add_argument("--frozen-at",required=True)
    args=parser.parse_args()
    days,games=load_schedule(args.schedule)
    data=json.loads(args.archive_game_ids.read_bytes())
    hashes={p.name:file_digest(p) for p in sorted([*args.schedule,*args.official,args.moneypuck,args.archive_game_ids])}
    result=freeze(days,games,official_rows(args.official,games),moneypuck_rows(args.moneypuck,games),hashes,
                  args.frozen_at,[r["game_id"] for r in data]+[2026020514,2026020515])
    print(json.dumps(result,separators=(",",":"),allow_nan=False))


if __name__=="__main__":
    main()
