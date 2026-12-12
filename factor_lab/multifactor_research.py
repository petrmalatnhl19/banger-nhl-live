"""Exploratory, reconstructed NHL game research with chronological holdouts."""

import argparse
from collections import Counter, defaultdict
import csv
from datetime import date, timedelta
from hashlib import sha256
import json
from math import isfinite, sqrt
from pathlib import Path
from random import Random
from statistics import mean

from .planner import utc

FINAL = {"OFF", "FINAL"}
GROUPS = {
    "07A_home": ("home",),
    "07B_rest": ("rest", "load3", "load5", "load7", "load14"),
    "07C_back_to_back": ("b2b_home", "b2b_away", "b2b_transit", "b2b_both"),
    "07D_strength": ("gf", "ga", "gf5", "ga5", "sf", "sa", "xgf", "xga", "xgf5", "xga5"),
    "07E_opponents": ("schedule_strength", "adjusted_form"),
}
ANCHOR = ("rating",)
START_LAG = timedelta(hours=6)
XG_LAG = timedelta(hours=48)


def load_schedule(paths):
    days, games = set(), {}
    for path in paths:
        payload = json.loads(path.read_bytes())
        slates = payload["gameWeek"]
        if sum(len(slate["games"]) for slate in slates) != payload["numberOfGames"]:
            raise ValueError(f"incomplete slate: {path.name}")
        for slate in slates:
            day = date.fromisoformat(slate["date"])
            days.add(day)
            for raw in slate["games"]:
                if raw["gameType"] != 2 or raw["gameScheduleState"] != "OK":
                    continue
                game = dict(id=raw["id"], day=day, start=utc(raw["startTimeUTC"]),
                            venue=(raw.get("venue") or {}).get("default"), neutral=raw.get("neutralSite"),
                            status=raw["gameState"], home=raw["homeTeam"]["abbrev"], away=raw["awayTeam"]["abbrev"],
                            hg=raw["homeTeam"].get("score"), ag=raw["awayTeam"].get("score"))
                if game["id"] in games and game != games[game["id"]]:
                    raise ValueError(f"conflicting official schedule: {game['id']}")
                games[game["id"]] = game
    if not days:
        raise ValueError("schedule missing")
    return days, sorted(games.values(), key=lambda row: (row["start"], row["id"]))


def load_moneypuck(path, game_ids):
    result = {}
    if path is None:
        return result
    with path.open(newline="") as stream:
        for row in csv.DictReader(stream):
            if row["gameId"] not in game_ids or row["situation"] not in {"all", "5on5"}:
                continue
            key = (int(row["gameId"]), row["team"], row["situation"])
            fields = ("shotsOnGoalFor", "shotsOnGoalAgainst") if row["situation"] == "all" else (
                "xGoalsFor", "xGoalsAgainst")
            values = tuple(float(row[field]) for field in fields)
            if not all(isfinite(value) and value >= 0 for value in values):
                continue
            if key in result and result[key] != values:
                raise ValueError(f"conflicting MoneyPuck row: {key}")
            result[key] = values
    return result


def season_rows(days, games, stats, starters=None):
    """Use only previously completed games with conservative reconstruction lags."""
    starters = starters or {}
    incomplete = defaultdict(set)
    completed = []
    for g in games:
        if g["status"] in FINAL and type(g["hg"]) is int and type(g["ag"]) is int:
            completed.append(g)
        else:
            for side in ("home", "away"):
                incomplete[g[side]].add(g["day"])
    games = completed
    history = defaultdict(list)
    ratings = defaultdict(lambda: 1500.0)
    # Delay score-derived inputs so earlier scheduled starts cannot imply a
    # final score was known. Availability is reconstructed, not authenticated.
    pending = iter(games)
    previous = next(pending, None)
    rows = []
    for g in games:
        cutoff = g["start"] - timedelta(hours=1)
        while previous and previous["start"] + START_LAG <= cutoff:
            h, a = previous["home"], previous["away"]
            ph = 1 / (1 + 10 ** ((ratings[a] - ratings[h] - (35 if previous["neutral"] is False else 0)) / 400))
            change = 20 * ((previous["hg"] > previous["ag"]) - ph)
            home_margin = previous["hg"] - previous["ag"]
            # Store the opponent rating and the expected margin proxy from
            # immediately before updating on this result.
            history[h].append((previous, True, ratings[a], home_margin - 3 * (2 * ph - 1)))
            history[a].append((previous, False, ratings[h], -home_margin + 3 * (2 * ph - 1)))
            ratings[h] += change
            ratings[a] -= change
            previous = next(pending, None)
        first = g["day"]
        covered = all(first - timedelta(days=i) in days for i in range(1, 15))
        sides = {side: team_features(
            g, side, history[g[side]], cutoff, stats,
            covered and not any(first-timedelta(days=14) <= d < first for d in incomplete[g[side]]),
            starters) for side in ("home", "away")}
        h, a = sides["home"], sides["away"]
        features = {"home": float(g["neutral"] is False) if g["neutral"] is not None else None,
                    "rating": (ratings[g["home"]] - ratings[g["away"]]) / 100}
        for key in ("rest", "load3", "load5", "load7", "load14", "gf", "ga", "gf5", "ga5",
                    "sf", "sa", "xgf", "xga", "xgf5", "xga5", "schedule_strength", "adjusted_form"):
            features[key] = h[key] - a[key] if h.get(key) is not None and a.get(key) is not None else None
        for key in ("b2b_home", "b2b_away", "b2b_transit", "b2b_both"):
            features[key] = None
        if h.get("b2b") is not None and a.get("b2b") is not None and g["neutral"] is False:
            features.update(b2b_home=h["b2b"], b2b_away=-a["b2b"], b2b_both=h["b2b"] * a["b2b"],
                            b2b_transit=(h["transit"] - a["transit"]
                                         if h["transit"] is not None and a["transit"] is not None else None))
        mp = [stats.get((g["id"], g[side], "5on5")) for side in ("home", "away")]
        xg = mp[0][0] - mp[1][0] if all(mp) and abs(mp[0][0]-mp[1][1]) <= .0011 and abs(mp[0][1]-mp[1][0]) <= .0011 else None
        rows.append(dict(game=g, features=features, sides=sides, margin=g["hg"]-g["ag"], xg_margin=xg))
    return rows


def team_features(game, side, history, cutoff, stats, covered, starters):
    out = {}
    day = game["day"]
    if covered and history:
        previous = history[-1][0]
        gap = (day - previous["day"]).days
        if gap > 0:
            b2b = int(gap == 1)
            out.update(rest=gap-1, b2b=b2b, transit=(
                int(previous["venue"] != game["venue"]) if b2b and previous["venue"] and game["venue"]
                else None if b2b else 0))
            if b2b:
                ids = [starters.get((g["id"],game[side])) for g in (previous,game)]
                out["retrospective_goalie_change"] = ids[0] != ids[1] if all(ids) else None
                if previous["neutral"] is False and game["neutral"] is False:
                    out["home_market_changed"] = previous["home"] != game["home"]
            out.update({f"load{n}": sum(1 <= (day - g["day"]).days <= n for g, *_ in history)
                        for n in (3, 5, 7, 14)})
    if len(history) >= 5:
        goals = [(g["hg"], g["ag"]) if home else (g["ag"], g["hg"]) for g, home, *_ in history]
        out.update(gf=mean(g[0] for g in goals), ga=mean(g[1] for g in goals),
                   gf5=mean(g[0] for g in goals[-5:]), ga5=mean(g[1] for g in goals[-5:]),
                   schedule_strength=mean(g[2] for g in history[-5:]) / 100,
                   adjusted_form=mean(g[3] for g in history[-5:]))
    for situation, names in (("all", ("sf", "sa")), ("5on5", ("xgf", "xga"))):
        # Require a full contiguous eligible history, so a missing stat stays missing.
        prior = [g for g, *_ in history if g["start"] + XG_LAG <= cutoff]
        samples = [stats.get((g["id"], game[side], situation)) for g in prior]
        if len(samples) >= 5 and all(samples):
            for i, key in enumerate(names):
                out[key] = mean(sample[i] for sample in samples)
                if situation == "5on5":
                    out[key + "5"] = mean(sample[i] for sample in samples[-5:])
    return out


def week(day):
    return day - timedelta(days=day.weekday())


def block_interval(pairs, seed=665007):
    blocks = defaultdict(list)
    for day, value in pairs:
        blocks[week(day)].append(value)
    if len(blocks) < 4:
        return None
    samples = list(blocks.values())
    rng = Random(seed)
    values = sorted(mean(v for group in rng.choices(samples, k=len(samples)) for v in group)
                    for _ in range(2000))
    return [values[50], values[1949]]


def summarize(pairs):
    return dict(n=len(pairs), weeks=len({week(day) for day, _ in pairs}),
                mean=mean(value for _, value in pairs) if pairs else None,
                ci95=block_interval(pairs))


def correlation(pairs):
    if len(pairs) <= 2:
        return None
    mx, my = map(mean, zip(*pairs))
    xy = [(x-mx, y-my) for x, y in pairs]
    scale = sqrt(sum(x*x for x, _ in xy) * sum(y*y for _, y in xy))
    return sum(x*y for x, y in xy) / scale if scale else None


def fit(rows, columns, target, intercept):
    """Small deterministic ridge solve on standardized training predictors."""
    data = [[r["features"][col] for col in columns] for r in rows]
    centers = [mean(values) if intercept else 0 for values in zip(*data)]
    scales = [max(1e-8, sqrt(mean((v-m)**2 for v in values))) or 1
              for values, m in zip(zip(*data), centers)]
    def vector(values):
        return ([1.0] if intercept else []) + [(v-m)/s for v,m,s in zip(values,centers,scales)]
    matrix = [vector(values) for values in data]
    y = [target(row) for row in rows]
    count = len(matrix[0])
    augmented = [[sum(x[i]*x[j] for x in matrix) + (1.0 if i==j else 0)
                  for j in range(count)] + [sum(x[i]*v for x,v in zip(matrix,y))] for i in range(count)]
    for i, pivot in enumerate(augmented):
        norm = pivot[i]
        pivot[:] = [v/norm for v in pivot]
        for j, row in enumerate(augmented):
            if i != j:
                weight = row[i]
                row[:] = [v-weight*p for v,p in zip(row,pivot)]
    return lambda r: sum(a[-1]*v for a,v in zip(augmented, vector([r["features"][c] for c in columns])))


def compare(rows, base, extra, *, target=lambda r:r["margin"], home=False):
    # Both arms have identical train and holdout IDs. Each holdout week uses
    # only labels from earlier NHL slates, with a six-hour outcome lag.
    cohort = [r for r in rows if target(r) is not None and all(r["features"][c] is not None for c in base+extra)]
    pairs = []
    for start in sorted({week(r["game"]["day"]) for r in cohort}):
        test = [r for r in cohort if week(r["game"]["day"]) == start]
        cutoff = min(r["game"]["start"] for r in test) - timedelta(hours=1)
        train = [r for r in cohort if r["game"]["start"] + START_LAG <= cutoff
                 and r["game"]["day"] < start]
        if len(train) < 100:
            continue
        baseline = fit(train, base, target, not home)
        adjusted = fit(train, base + extra, target, not home)
        for r in test:
            outcome = target(r)
            pairs.append((r["game"]["day"], abs(adjusted(r)-outcome)-abs(baseline(r)-outcome)))
    return dict(complete_cases=len(cohort), mae_delta=summarize(pairs))


def report(rows, archive):
    normal = [r for r in rows if r["game"]["neutral"] is False]
    target = lambda r: r["game"]["day"]
    by_team = defaultdict(list)
    for r in normal:
        by_team[r["game"]["home"]].append((target(r), r["margin"]))
    all_cols = ANCHOR + tuple(k for group in GROUPS.values() for k in group)
    pairs = {f"{a}:{b}": {"n": len(values), "r": correlation(values)}
             for i, a in enumerate(all_cols) for b in all_cols[i+1:]
             if (values := [(r["features"][a], r["features"][b]) for r in normal
                           if r["features"][a] is not None and r["features"][b] is not None])}
    overlap = {}
    for column in all_cols:
        values = [(r["features"][column], archive[r["game"]["id"]]) for r in normal
                  if r["features"][column] is not None and r["game"]["id"] in archive]
        overlap[column] = {"n": len(values), "r": correlation(values)}
    phases = {}
    for name, columns in GROUPS.items():
        base = ANCHOR if name == "07A_home" else ANCHOR + GROUPS["07A_home"]
        if name == "07C_back_to_back":
            base += GROUPS["07B_rest"]
        if name == "07E_opponents":
            base += ("gf5", "ga5", "gf", "ga")
        phases[name] = dict(paired_margin=compare(normal, base, columns, home=name=="07A_home"),
                            coverage={c:sum(r["features"][c] is not None for r in normal) for c in columns})
        if name in {"07B_rest", "07C_back_to_back"}:
            phases[name]["paired_home_goals"] = compare(normal, base, columns, target=lambda r:r["game"]["hg"])
            phases[name]["paired_away_goals"] = compare(normal, base, columns, target=lambda r:r["game"]["ag"])
    b2b = Counter()
    goalie_changes = Counter()
    for r in normal:
        h,a = r["sides"]["home"],r["sides"]["away"]
        for side, item in (("home", h), ("away", a)):
            if item.get("b2b"):
                b2b[side] += 1
                if item["transit"] == 1:
                    b2b[side+"_different_venue"] += 1
                if item.get("home_market_changed"):
                    b2b[side+"_different_home_market"] += 1
                if item.get("retrospective_goalie_change") is not None:
                    goalie_changes["verified_pairs"] += 1
                    goalie_changes["changes"] += item["retrospective_goalie_change"]
        if h.get("b2b") and a.get("b2b"):
            b2b["both"] += 1
    return dict(mode="exploratory_reconstruction", games=len(rows), standard_home_games=len(normal),
                first=min((target(r) for r in rows),default=None), last=max((target(r) for r in rows),default=None),
                home_win=summarize([(target(r),float(r["margin"]>0)) for r in normal]),
                home_goals=summarize([(target(r),r["game"]["hg"]) for r in normal]),
                away_goals=summarize([(target(r),r["game"]["ag"]) for r in normal]),
                home_goal_margin=summarize([(target(r),r["margin"]) for r in normal]),
                home_5v5_xg_margin=summarize([(target(r),r["xg_margin"]) for r in normal if r["xg_margin"] is not None]),
                home_margin_by_team={key:summarize(value) for key,value in by_team.items()},
                home_margin_by_week={str(w):summarize([(target(r),r["margin"]) for r in normal if week(target(r))==w])
                                     for w in sorted({week(target(r)) for r in normal})},
                b2b_counts=dict(b2b), retrospective_goalie_changes=dict(goalie_changes), phases=phases,
                factor_correlations=pairs, archived_core41_margin_correlations=overlap)


def verified_starters(path):
    if path is None:
        return {}
    payload = json.loads(path.read_bytes())
    if payload["source"] != "official_nhl_final_boxscore":
        raise ValueError("unverified starter source")
    starters = {}
    for g in payload["games"]:
        for side in ("home", "away"):
            row = g[side]
            explicit = [p["playerId"] for p in row["participants"] if p["starter"] is True]
            if explicit == [row["startingGoalieId"]] and row["starterVerified"] is True:
                key = (g["gameId"],row["team"])
                if key in starters and starters[key] != explicit[0]:
                    raise ValueError("conflicting official starters")
                starters[key] = explicit[0]
    return starters


def file_digest(path):
    with path.open("rb") as stream:
        checksum = sha256()
        for block in iter(lambda: stream.read(1024*1024), b""):
            checksum.update(block)
    return checksum.hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--schedule", nargs="+", required=True, type=Path)
    parser.add_argument("--moneypuck", type=Path)
    parser.add_argument("--core41-archive", type=Path)
    parser.add_argument("--official-starters", type=Path)
    args = parser.parse_args()
    days, games = load_schedule(args.schedule)
    stats = load_moneypuck(args.moneypuck, {str(g["id"]) for g in games})
    archive = ({int(r["game_id"]):r["core41_home"]-r["core41_away"]
                for r in json.loads(args.core41_archive.read_bytes())} if args.core41_archive else {})
    result = report(season_rows(days, games, stats, verified_starters(args.official_starters)), archive)
    result["source_sha256"] = {p.name:file_digest(p) for p in
                              [*args.schedule, args.moneypuck, args.core41_archive, args.official_starters] if p}
    print(json.dumps(result, indent=2, allow_nan=False, default=str))


if __name__ == "__main__":
    main()
