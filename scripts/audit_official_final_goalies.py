#!/usr/bin/env python3
"""Read-only official NHL final-game goalie audit; never changes prediction archives."""
import argparse
import json
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

BASE = "https://api-web.nhle.com/v1/"
MAX_BYTES = 3_000_000

def fetch_json(path):
    req = urllib.request.Request(BASE + path, headers={"User-Agent": "BangerNHLResearch/0.4"})
    with urllib.request.urlopen(req, timeout=25) as response:
        raw = response.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError("NHL response exceeded limit")
    return json.loads(raw)

def final_goalies(box):
    """Only explicitly final games; identify actual participants, not inferred starters."""
    if box.get("gameState") not in ("OFF", "FINAL"):
        return None
    stats = box.get("playerByGameStats") or {}
    result = {}
    for side in ("awayTeam", "homeTeam"):
        team = box.get(side) or {}
        abbrev = team.get("abbrev")
        rows = (stats.get(side) or {}).get("goalies") or []
        players = []
        for g in rows:
            if not isinstance(g, dict) or not isinstance(g.get("playerId"), int):
                continue
            name = g.get("name") or {}
            if isinstance(name, dict):
                name = name.get("default", "")
            players.append({
                "playerId": g["playerId"],
                "name": name if isinstance(name, str) else "",
                "starter": g.get("starter") if isinstance(g.get("starter"), bool) else None,
                "toi": g.get("toi"),
            })
        explicit = [p for p in players if p["starter"] is True]
        result[side] = {"team": abbrev, "participants": players,
                        "startingGoalieId": explicit[0]["playerId"] if len(explicit) == 1 else None,
                        "starterVerified": len(explicit) == 1}
    return result

def collect(days=10, now=None, fetch=fetch_json):
    now = now or datetime.now(timezone.utc)
    scheduled = {}
    for offset in range(days):
        date = (now.astimezone(ZoneInfo("America/New_York")).date() - timedelta(days=offset)).isoformat()
        score = fetch("score/" + date)
        for g in score["games"]:
            if g.get("gameType") not in (2, 3) or g.get("gameState") not in ("OFF", "FINAL"):
                continue
            if (type(g.get("id")) is not int or g.get("gameDate") != date
                    or not g.get("awayTeam", {}).get("abbrev")
                    or not g.get("homeTeam", {}).get("abbrev")):
                raise ValueError("Invalid final NHL schedule identity")
            if g["id"] in scheduled:
                raise ValueError("Duplicate final NHL game")
            scheduled[g["id"]] = g
    games = []
    failures = []
    for game_id, game in sorted(scheduled.items()):
        try:
            box = fetch(f"gamecenter/{game_id}/boxscore")
            result = final_goalies(box)
            if (result is None or box.get("id") != game_id or box.get("gameDate") != game["gameDate"]
                    or any(result[side]["team"] != game[side]["abbrev"] for side in ("awayTeam", "homeTeam"))):
                raise ValueError("Final boxscore identity differs from NHL schedule")
            games.append({"gameId": game_id, "gameDate": box.get("gameDate"),
                          "away": result["awayTeam"], "home": result["homeTeam"],
                          "sourceUrl": f"https://www.nhl.com/gamecenter/{game_id}/boxscore"})
        except (ValueError, KeyError, OSError, TimeoutError) as exc:
            failures.append({"gameId": game_id, "errorType": type(exc).__name__})
    return {"generatedAt": now.isoformat(), "source": "official_nhl_final_boxscore",
            "historicalPredictionMutation": False, "games": games, "failures": failures,
            "summary": {"finalGames": len(games),
                        "withBothVerifiedStarters": sum(g["away"]["starterVerified"] and g["home"]["starterVerified"] for g in games),
                        "withBothGoalieParticipants": sum(bool(g["away"]["participants"]) and bool(g["home"]["participants"]) for g in games),
                        "fetchFailures": len(failures)}}

def validate_publication(candidate, previous, now):
    generated = datetime.fromisoformat(candidate["generatedAt"].replace("Z", "+00:00"))
    prior = datetime.fromisoformat(previous["generatedAt"].replace("Z", "+00:00"))
    if generated.tzinfo is None or prior.tzinfo is None or not prior < generated <= now or now - generated > timedelta(hours=6):
        raise ValueError("Stale, future or non-monotonic official goalie export")
    games = candidate["games"]
    summary = candidate["summary"]
    if (candidate.get("source") != "official_nhl_final_boxscore"
            or candidate.get("historicalPredictionMutation") is not False
            or candidate["failures"] or not games or summary["fetchFailures"] != 0
            or len(games) != summary["finalGames"] or len(games) != summary["withBothGoalieParticipants"]):
        raise ValueError("Incomplete official goalie export")
    seen = set()
    for game in games:
        game_id = game["gameId"]
        if (type(game_id) is not int or game_id <= 0 or game_id in seen
                or game["away"]["team"] == game["home"]["team"]
                or game["sourceUrl"] != f"https://www.nhl.com/gamecenter/{game_id}/boxscore"):
            raise ValueError("Invalid official goalie game identity")
        seen.add(game_id)
        for side in (game["away"], game["home"]):
            participants = side["participants"]
            ids = [row["playerId"] for row in participants]
            if (not ids or len(ids) != len(set(ids)) or any(type(pid) is not int or pid <= 0 for pid in ids)
                    or not side["team"] or any(not row["name"] for row in participants)):
                raise ValueError("Invalid official goalie player identity")
            explicit = [row["playerId"] for row in participants if row["starter"] is True]
            expected = explicit[0] if len(explicit) == 1 else None
            if side["startingGoalieId"] != expected or side["starterVerified"] is not (expected is not None):
                raise ValueError("Official starter does not match explicit NHL evidence")
    first = (generated.astimezone(ZoneInfo("America/New_York")).date() - timedelta(days=9)).isoformat()
    old_games = [game for game in previous["games"] if game["gameDate"] >= first]
    candidate_by_id = {game["gameId"]: game for game in games}
    for old in old_games:
        new = candidate_by_id.get(old["gameId"])
        if not new or new["gameDate"] != old["gameDate"]:
            raise ValueError("Official goalie export dropped a previously verified game")
        for side in ("away", "home"):
            if new[side]["team"] != old[side]["team"] or (old[side]["starterVerified"] and not new[side]["starterVerified"]):
                raise ValueError("Official goalie evidence regressed")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--days", type=int, default=10)
    parser.add_argument("--output", default="diagnostics/official-final-goalies.json")
    args = parser.parse_args()
    if not 1 <= args.days <= 30:
        parser.error("--days must be 1..30")
    result = collect(args.days)
    path = Path(args.output)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result["summary"]))

if __name__ == "__main__":
    main()
