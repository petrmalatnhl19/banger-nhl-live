"""Cross-season paired evaluation of rest and back-to-back over the same cohort."""

import argparse
from collections import defaultdict
import json
from pathlib import Path

from .multifactor_research import GROUPS, correlation, file_digest, fit, load_schedule, season_rows, summarize

BASE = ("rating", "home")
REST = GROUPS["07B_rest"]
B2B = GROUPS["07C_back_to_back"]


def evaluate(rows, train_year, test_year):
    if train_year >= test_year:
        raise ValueError("train_season_must_precede_test")
    by_year = defaultdict(list)
    for row in rows:
        if row["game"]["neutral"] is False:
            by_year[row["game"]["id"] // 10**6].append(row)
    def complete(data):
        return [r for r in data if all(r["features"][k] is not None for k in BASE + REST + B2B)]
    train, test = complete(by_year[train_year]), complete(by_year[test_year])
    if not train or not test:
        raise ValueError("no_common_train_test_coverage")
    margin = lambda x: x["margin"]
    models = [fit(train, columns, margin, True) for columns in (BASE, BASE + REST, BASE + REST + B2B)]
    paired = [[], []]
    strata = defaultdict(list)
    for row in test:
        day = row["game"]["day"]
        predictions = [model(row) for model in models]
        errors = [abs(margin(row) - value) for value in predictions]
        for j in range(2):
            paired[j].append((day, errors[j+1]-errors[j]))
        h, a = row["sides"]["home"]["b2b"], row["sides"]["away"]["b2b"]
        label = "both" if h and a else "home_only" if h else "away_only" if a else "neither"
        strata[label].append((day, margin(row)-predictions[1]))
    overlap = {}
    for first, second in [("rest","b2b_home"), ("rest","b2b_away"), ("rest","load3"),
                          ("load5","load7"), ("b2b_transit","b2b_away"), ("rating","rest")]:
        values = [(r["features"][first], r["features"][second]) for r in test]
        overlap[first+":"+second] = dict(n=len(values), r=correlation(values))
    return dict(train_year=train_year, test_year=test_year,
                eligible_train=len(train), eligible_test=len(test),
                possible_train=len(by_year[train_year]), possible_test=len(by_year[test_year]),
                rest_increment=summarize(paired[0]), back_to_back_increment=summarize(paired[1]),
                margin_residual_after_rest_by_b2b={k:summarize(v) for k,v in sorted(strata.items())},
                feature_overlap=overlap)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--schedule", nargs="+", required=True, type=Path)
    parser.add_argument("--train", required=True, type=int)
    parser.add_argument("--test", required=True, type=int)
    args = parser.parse_args()
    days, schedule = load_schedule(args.schedule)
    by_year = defaultdict(list)
    for game in schedule:
        by_year[game["id"]//10**6].append(game)
    rows = [r for games in by_year.values() for r in season_rows(days, games,{})]
    result = evaluate(rows, args.train, args.test)
    result["mode"] = "retrospective_cross_season"
    result["source_sha256"] = {p.name:file_digest(p) for p in sorted(args.schedule)}
    print(json.dumps(result, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
