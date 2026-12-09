"""Fail-closed eligibility policy for public NHL data-only pull requests."""
import re
import math
from datetime import datetime, timedelta
from scripts.auto_merge_lineup_data import REPO, REQUIRED
from scripts.historical_special_publication import PATH as HISTORICAL_PATH, valid_historical_report
from scripts.public_nhl_metadata import META_BY_SOURCE

POLICIES = {
    "automation/refresh-public-nhl-basic": "Automated public NHL basic data refresh",
    "automation/refresh-public-nhl-season": "Automated public NHL season statistics refresh",
    "automation/refresh-public-nhl-historical": "Automated public NHL historical special teams refresh",
}

def eligible(pr, files, checks):
    head = pr.get("head", {})
    branch = head.get("ref")
    if branch not in POLICIES or pr.get("title") != POLICIES[branch]:
        return False
    if pr.get("state") != "open" or pr.get("draft") or pr.get("mergeable") is not True:
        return False
    if head.get("repo", {}).get("full_name") != REPO or pr.get("base", {}).get("ref") != "main":
        return False
    names = [f.get("filename", "") for f in files]
    if not names or len(names) != pr.get("changed_files") or len(set(names)) != len(names):
        return False
    if any(f.get("status") not in ("added", "modified") for f in files):
        return False
    if branch.endswith("-historical"):
        source = HISTORICAL_PATH
    elif branch.endswith("-season"):
        source = "data/player-stats.json"
    else:
        source = "data/nhl.json"
    allowed = {source, META_BY_SOURCE[source]}
    if source not in names or any(n not in allowed and not (
            source == "data/nhl.json" and re.fullmatch(r"data/games/[0-9]{10}\.json", n)) for n in names):
        return False
    good = {c.get("name") for c in checks if c.get("status") == "completed"
            and c.get("conclusion") == "success" and c.get("app", {}).get("slug") == "github-actions"}
    if not REQUIRED.issubset(good):
        return False
    return all(c.get("status") == "completed" and c.get("conclusion") in ("success", "skipped", "neutral") for c in checks)

def fresh_snapshot(candidate, baseline, now, max_age_seconds):
    """Require timezone-aware, strictly newer snapshots within the freshness window."""
    from datetime import datetime
    def stamp(record):
        value = datetime.fromisoformat(record["updatedAt"].replace("Z", "+00:00"))
        if value.tzinfo is None:
            raise ValueError("missing timezone")
        return value
    try:
        current = stamp(candidate)
        previous = stamp(baseline)
        age = (now - current).total_seconds()
        return current > previous and -120 <= age <= max_age_seconds
    except (KeyError, ValueError, TypeError, AttributeError):
        return False

def valid_public_file(path, candidate, baseline, now, max_age_seconds, *, added=False):
    """Validate published payload, not just its filename and JSON object type."""
    if path == HISTORICAL_PATH:
        return valid_historical_report(candidate, baseline, now, max_age_seconds, added=added)
    def number(x):
        return type(x) in (int, float) and math.isfinite(x)
    def stamp(record):
        value = datetime.fromisoformat(record["updatedAt"].replace("Z", "+00:00"))
        if value.tzinfo is None:
            raise ValueError("missing timezone")
        return value
    def club(x):
        return isinstance(x, str) and re.fullmatch(r"[A-Z]{3}", x) is not None
    def player_rows(rows):
        return (isinstance(rows, list) and bool(rows)
                and all(type(p["id"]) is int and p["id"] > 0
                        and isinstance(p["name"], str) and bool(p["name"].strip())
                        and isinstance(p["team"], str) and bool(p["team"])
                        and isinstance(p["country"], str) and bool(p["country"])
                        and number(p["gamesPlayed"]) and p["gamesPlayed"] >= 1 for p in rows)
                and len({p["id"] for p in rows}) == len(rows))
    try:
        if not isinstance(candidate, dict) or (added and baseline is not None):
            return False
        if added:
            if not -120 <= (now - stamp(candidate)).total_seconds() <= max_age_seconds:
                return False
        elif not fresh_snapshot(candidate, baseline, now, max_age_seconds):
            return False
        if path == "data/nhl.json":
            scores = candidate["scores"]
            days = sorted(scores)
            if not isinstance(scores, dict) or len(days) != 7:
                return False
            first = datetime.strptime(days[0], "%Y-%m-%d").date()
            if days != [(first + timedelta(days=i)).isoformat() for i in range(7)]:
                return False
            for games in scores.values():
                if not isinstance(games, list):
                    return False
                seen = set()
                for g in games:
                    if (type(g["id"]) is not int or g["id"] <= 0 or g["id"] in seen
                        or not club(g["awayTeam"]["abbrev"]) or not club(g["homeTeam"]["abbrev"])
                        or g["awayTeam"]["abbrev"] == g["homeTeam"]["abbrev"]):
                        return False
                    seen.add(g["id"])
            standings = candidate["standings"]
            if not isinstance(standings, list) or len(standings) != 32:
                return False
            if len({t["teamAbbrev"] for t in standings if club(t["teamAbbrev"])}) != 32:
                return False
            for group, fields in (("skaters", ("goals","assists","points")), ("goalies", ("wins","savePctg","goalsAgainstAverage","shutouts"))):
                for key in fields:
                    rows = candidate[group][key]
                    if not isinstance(rows, list) or not rows or any(not p["name"] or not number(p["value"]) for p in rows):
                        return False
            return True
        if path == "data/player-stats.json":
            if type(candidate["season"]) is not int or candidate["countryDefinition"] != "birthCountry":
                return False
            year = now.year - (now.month < 7)
            if candidate["season"] != year * 10000 + year + 1:
                return False
            if not all(player_rows(candidate[k]) for k in ("skaters","goalies")):
                return False
            if any(not number(p[k]) for p in candidate["skaters"] for k in ("points","goals","assists","shots","timeOnIcePerGame","hits","blockedShots")):
                return False
            if isinstance(baseline, dict) and baseline.get("season") == candidate["season"]:
                for key in ("skaters","goalies"):
                    # Reject missing previously observed season participants.
                    if not {p["id"] for p in baseline[key]}.issubset({p["id"] for p in candidate[key]}):
                        return False
            return True
        if re.fullmatch(r"data/games/[0-9]{10}\.json", path):
            if type(candidate["id"]) is not int or candidate["id"] != int(path.split("/")[-1][:-5]):
                return False
            if candidate["state"] not in ("LIVE","CRIT","FINAL","OFF"):
                return False
            if not isinstance(candidate["events"], list) or not candidate["events"]:
                return False
            for side in ("away","home"):
                team = candidate[side]
                if not club(team["abbrev"]) or not isinstance(team["groups"], dict):
                    return False
                if any(not isinstance(team["groups"][role], list) for role in ("forwards","defense","goalies")):
                    return False
            if candidate["away"]["abbrev"] == candidate["home"]["abbrev"]:
                return False
            if not added:
                if any(candidate[side]["abbrev"] != baseline[side]["abbrev"] for side in ("away","home")):
                    return False
                if baseline["state"] in ("FINAL","OFF") and candidate["state"] not in ("FINAL","OFF"):
                    return False
            return True
        return False
    except (KeyError, ValueError, TypeError, AttributeError, OverflowError):
        return False
