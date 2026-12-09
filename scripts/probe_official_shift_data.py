"""Read-only NHL shift-chart availability probe for historical fan statistics.

Does not infer projected lineups or publish any data. Reports availability and
identity/clock integrity of official completed-game shift records.
"""
import argparse
import concurrent.futures
import datetime as dt
import json
from pathlib import Path
import re
import urllib.parse
import urllib.request

SCORE_ROOT = "https://api-web.nhle.com/v1/score/"
BOX_ROOT = "https://api-web.nhle.com/v1/gamecenter/"
SHIFT_ROOT = "https://api.nhle.com/stats/rest/en/shiftcharts"

def get(url):
    request = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "BangerNHL/1.0"})
    with urllib.request.urlopen(request, timeout=15) as response:
        return json.load(response)

def clock(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{1,2}:[0-5]\d", value):
        raise ValueError("invalid shift clock")
    minutes, seconds = map(int, value.split(":"))
    return minutes * 60 + seconds

def latest_games(scores, teams):
    """Select only the latest finished game per club, never a future projection."""
    result = {}
    for games in scores:
        for game in games:
            if game.get("gameState") not in ("OFF", "FINAL") or type(game.get("id")) is not int:
                continue
            stamp = dt.datetime.fromisoformat(game["startTimeUTC"].replace("Z", "+00:00"))
            if stamp.tzinfo is None:
                continue
            away, home = game["awayTeam"]["abbrev"], game["homeTeam"]["abbrev"]
            if away == home or away not in teams or home not in teams:
                continue
            for team in (away, home):
                if team not in result or stamp > result[team][0]:
                    result[team] = (stamp, game)
    return {team: game for team, (_, game) in result.items()}

def inspect(game, box, shifts):
    game_id = game["id"]
    if box.get("id") != game_id or box.get("gameState") not in ("OFF", "FINAL"):
        raise ValueError("not a matching completed boxscore")
    codes = [game[side]["abbrev"] for side in ("awayTeam", "homeTeam")]
    roles = {}
    for side, code in zip(("awayTeam", "homeTeam"), codes):
        if box.get(side, {}).get("abbrev") != code:
            raise ValueError("boxscore team mismatch")
        groups = box["playerByGameStats"][side]
        skaters = [p["playerId"] for field in ("forwards", "defense") for p in groups[field]]
        goalies = [p["playerId"] for p in groups["goalies"]]
        ids = skaters + goalies
        if not skaters or not goalies or len(ids) != len(set(ids)) or any(type(p) is not int or p <= 0 for p in ids):
            raise ValueError("invalid official player identity")
        for pid in ids:
            if pid in roles:
                raise ValueError("player appears on both teams")
            roles[pid] = (code, "goalie" if pid in goalies else "skater")
    rows = shifts.get("data")
    if not isinstance(rows, list) or not rows:
        raise ValueError("no shift chart")
    result = {code: {"skaterShifts": 0, "goalieShifts": 0, "periods": set()} for code in codes}
    seen = set()
    for row in rows:
        if row.get("typeCode") != 517:
            continue
        period = row.get("period")
        if type(period) is not int or not 1 <= period <= 3:
            continue
        pid = row.get("playerId")
        if row.get("gameId") != game_id or pid not in roles or row.get("teamAbbrev") != roles[pid][0]:
            raise ValueError("shift game, player or club mismatch")
        start, end = clock(row["startTime"]), clock(row["endTime"])
        if not 0 <= start <= end <= 1200:
            raise ValueError("shift outside regulation period")
        if start == end:
            continue
        key = (pid, period, start, end)
        if key in seen:
            continue
        seen.add(key)
        code, role = roles[pid]
        result[code][role + "Shifts"] += 1
        result[code]["periods"].add(period)
    for code, item in result.items():
        item["periods"] = sorted(item["periods"])
        item["available"] = item["skaterShifts"] > 0 and item["goalieShifts"] > 0 and item["periods"] == [1, 2, 3]
    return result

def run(snapshot, now, include_combinations=False):
    teams = {t["teamAbbrev"] for t in snapshot["standings"]}
    if len(teams) != 32:
        raise ValueError("expected 32 clubs")
    # A short lookback is for finished-game evidence only, not upcoming games.
    days = [(now.date() - dt.timedelta(days=i)).isoformat() for i in range(7)]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        scores = list(pool.map(lambda day: get(SCORE_ROOT + day)["games"], days))
        selected = latest_games(scores, teams)
        games = {game["id"]: game for game in selected.values()}
        def probe(game):
            try:
                box = get(BOX_ROOT + str(game["id"]) + "/boxscore")
                shifts = get(SHIFT_ROOT + "?" + urllib.parse.urlencode({"cayenneExp": "gameId=" + str(game["id"])}))
                if include_combinations:
                    from scripts.observed_special_teams import observed_units
                    return observed_units(game, box, shifts), None
                return inspect(game, box, shifts), None
            except (OSError, ValueError, KeyError, TypeError) as error:
                return {}, str(error)[:200]
        checked = dict(zip(games, pool.map(probe, games.values())))
    report = {}
    for team in sorted(teams):
        if team not in selected:
            report[team] = {"available": False, "reason": "no_completed_game_in_window"}
            continue
        game = selected[team]
        evidence, error = checked[game["id"]]
        report[team] = {"gameId": game["id"], "startTimeUTC": game["startTimeUTC"],
                        **evidence.get(team, {"available": False, "reason": error or "missing_shift_data"})}
    return {"generatedAt": now.isoformat(), "mode": "historical_regulation_5v4_shift_overlap" if include_combinations else "historical_availability_only",
            "available": sum(t["available"] for t in report.values()), "totalTeams": len(teams),
            "gamesRequested": len(games), "teams": report}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--combinations", action="store_true", help="Include historical regulation 5v4 overlap groups")
    args = parser.parse_args()
    snapshot = json.loads(Path("data/nhl.json").read_text(encoding="utf-8"))
    report = run(snapshot, dt.datetime.now(dt.timezone.utc), args.combinations)
    args.output.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("OFFICIAL HISTORICAL SHIFT PROBE", json.dumps({k:v for k,v in report.items() if k != "teams"}))
    if args.combinations:
        print("OBSERVED 5V4 COVERAGE", json.dumps({field: sum(bool(t.get(field, {}).get("combinations")) for t in report["teams"].values()) for field in ("powerplay", "penaltykill")}))
    for team, item in report["teams"].items():
        if not item["available"]:
            print("SHIFT UNAVAILABLE", team, item.get("reason", "incomplete regulation evidence"))

if __name__ == "__main__":
    main()
