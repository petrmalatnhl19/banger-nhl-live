"""Publication contract for historical NHL shift overlap reports.

Historical combinations are not projected lineups or official PP/PK assignments.
The report must cover every NHL club; an incomplete collection preserves the
last published snapshot instead of replacing it with partial data.
"""
from datetime import datetime, timedelta

CLUBS = frozenset("ANA BOS BUF CAR CBJ CGY CHI COL DAL DET EDM FLA LAK MIN MTL NJD NSH NYI NYR OTT PHI PIT SEA SJS STL TBL TOR UTA VAN VGK WPG WSH".split())
MODE = "historical_regulation_5v4_shift_overlap"
PATH = "data/historical-special-teams.json"

def _stamp(value):
    stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if stamp.tzinfo is None:
        raise ValueError("timezone required")
    return stamp

def _integer(value, low, high):
    return type(value) is int and low <= value <= high

def valid_historical_report(candidate, baseline, now, max_age_seconds=7200, *, added=False):
    try:
        if not isinstance(candidate, dict) or candidate["mode"] != MODE:
            return False
        stamp = _stamp(candidate["generatedAt"])
        if not -120 <= (now - stamp).total_seconds() <= max_age_seconds:
            return False
        if added:
            if baseline is not None:
                return False
        elif stamp <= _stamp(baseline["generatedAt"]):
            return False
        teams = candidate["teams"]
        if not isinstance(teams, dict) or set(teams) != CLUBS:
            return False
        if candidate["totalTeams"] != 32 or candidate["available"] != 32:
            return False
        games = set()
        for code, record in teams.items():
            if record["available"] is not True:
                return False
            game = record["gameId"]
            if not _integer(game, 2000000000, 2999999999):
                return False
            games.add(game)
            start = _stamp(record["startTimeUTC"])
            if not stamp - timedelta(days=8) <= start <= stamp:
                return False
            if not _integer(record["excludedShortIntervalSeconds"], 0, 3600):
                return False
            total = 0
            for field, size in (("powerplay", 5), ("penaltykill", 4)):
                group = record[field]
                seconds = group["observedSeconds"]
                combinations = group["combinations"]
                if not _integer(seconds, 0, 3600) or not isinstance(combinations, list) or len(combinations) > 5:
                    return False
                seen = set()
                represented = 0
                last = 3600
                for unit in combinations:
                    ids, names, duration = unit["playerIds"], unit["names"], unit["seconds"]
                    if not isinstance(ids, list) or len(ids) != size or any(not _integer(pid, 1, 2**53-1) for pid in ids):
                        return False
                    key = tuple(sorted(ids))
                    if len(set(ids)) != size or key in seen:
                        return False
                    seen.add(key)
                    if not isinstance(names, list) or len(names) != size or any(not isinstance(n, str) or not n.strip() for n in names):
                        return False
                    if not _integer(duration, 10, seconds) or duration > last:
                        return False
                    represented += duration
                    last = duration
                if represented > seconds:
                    return False
                total += seconds
            if total + record["excludedShortIntervalSeconds"] > 3600:
                return False
            if baseline and code in baseline.get("teams", {}):
                old = baseline["teams"][code]
                if start < _stamp(old["startTimeUTC"]):
                    return False
                if start == _stamp(old["startTimeUTC"]) and game != old["gameId"]:
                    return False
        return candidate["gamesRequested"] == len(games)
    except (KeyError, TypeError, ValueError, AttributeError, OverflowError):
        return False
