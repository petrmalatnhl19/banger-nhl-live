"""Chronological cross-season replication of the NHL average home-goal effect."""

import argparse
from collections import defaultdict
import json
from pathlib import Path

from .multifactor_research import file_digest, fit, load_schedule, season_rows, summarize


def replicate(rows, *, train_seasons, test_season):
    """Fit on earlier seasons and freeze both score-margin predictors for testing."""
    train_seasons = set(train_seasons)
    if not train_seasons or any(y >= test_season for y in train_seasons):
        raise ValueError("training seasons must precede the test season")
    by_season = defaultdict(list)
    for row in rows:
        if row["game"]["neutral"] is False:
            by_season[row["game"]["id"] // 10**6].append(row)
    if not train_seasons <= by_season.keys() or test_season not in by_season:
        raise ValueError("missing requested season")
    train = [row for year in sorted(train_seasons) for row in by_season[year]]
    test = by_season[test_season]
    margin = lambda row: row["margin"]
    baseline = fit(train, ("rating",), margin, False)
    home_model = fit(train, ("rating", "home"), margin, False)
    same_rating = {"features": {"rating": 0.0, "home": 1.0}}
    points = []
    for row in test:
        day = row["game"]["day"]
        observed = margin(row)
        base = baseline(row)
        adjusted = home_model(row)
        points.append((day, abs(base-observed), abs(adjusted-observed), observed-base, observed))
    return dict(train_seasons=sorted(train_seasons), test_season=test_season,
                train_game_counts={year: len(by_season[year]) for year in sorted(train_seasons)},
                test_first_day=str(points[0][0]), test_last_day=str(points[-1][0]),
                learned_equal_rating_home_goals=home_model(same_rating),
                observed_margin=summarize([(d, actual) for d, _, _, _, actual in points]),
                residual_without_home=summarize([(d, resid) for d, _, _, resid, _ in points]),
                baseline_mae=summarize([(d, base) for d, base, _, _, _ in points]),
                home_mae=summarize([(d, home) for d, _, home, _, _ in points]),
                paired_home_minus_baseline_mae=summarize([(d, home-base) for d, base, home, _, _ in points]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--schedule", nargs="+", required=True, type=Path)
    parser.add_argument("--train", nargs="+", required=True, type=int)
    parser.add_argument("--test", required=True, type=int)
    args = parser.parse_args()
    days, schedule = load_schedule(args.schedule)
    by_season = defaultdict(list)
    for game in schedule:
        by_season[game["id"] // 10**6].append(game)
    # Reuse the earlier Elo and outcome-availability lag, resetting at each
    # season so the test uses only information within its own elapsed season.
    result = replicate([row for games in by_season.values() for row in season_rows(days, games, {})],
                       train_seasons=args.train, test_season=args.test)
    result["mode"] = "retrospective_cross_season"
    result["source_sha256"] = {p.name: file_digest(p) for p in sorted(args.schedule)}
    print(json.dumps(result, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
