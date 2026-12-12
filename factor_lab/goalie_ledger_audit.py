"""Reconcile retrospective goalie club splits without granting pilot eligibility."""

import argparse
import csv
from decimal import Decimal
import json
from pathlib import Path
import re

from .multifactor_research import file_digest, load_schedule
from .planner import utc


def counts(shots, goals):
    values = tuple(Decimal(str(value)) for value in (shots, goals))
    if (any(not value.is_finite() or value != value.to_integral_value() for value in values)
            or not 0 <= values[1] <= values[0]):
        raise ValueError("invalid shots or goals against")
    return tuple(int(value) for value in values)


def put(ledger, game_id, value):
    game_id = str(game_id)
    if not re.fullmatch(r"[0-9]{10}", game_id) or game_id in ledger:
        raise ValueError("invalid or duplicate source game")
    ledger[game_id] = value


def reconcile(snapshot, mp_rows, nhl_rows, schedule, season):
    player, team = str(snapshot["goalie_id"]), snapshot["team_code"]
    as_of = utc(snapshot["fetched_at"])
    mp, nhl = {}, {}
    for row in mp_rows:
        if (row["season"], row["playerTeam"], row["situation"]) != (str(season), team, "all"):
            continue
        if row["playerId"] != player:
            raise ValueError("MoneyPuck player differs from snapshot")
        put(mp, row["gameId"], (counts(row["ongoal"], row["goals"]), row["opposingTeam"], row["gameDate"]))
    for row in nhl_rows:
        if row["teamAbbrev"] == team:
            put(nhl, row["gameId"], (counts(row["shotsAgainst"], row["goalsAgainst"]),
                                        row["opponentAbbrev"], row["gameDate"].replace("-", "")))
    candidates = {}
    unavailable = set()
    for game_id in set(mp) | set(nhl):
        game = schedule.get(game_id)
        if (game is None or game["status"] not in {"OFF", "FINAL"}
                or game["start"] >= as_of or team not in (game["home"], game["away"])):
            unavailable.add(game_id)
        else:
            opponent = game["away"] if game["home"] == team else game["home"]
            day = game["day"].strftime("%Y%m%d")
            if any(row[1:] != (opponent, day) for row in (mp.get(game_id), nhl.get(game_id)) if row):
                unavailable.add(game_id)
            else:
                candidates[game_id] = game
    mp_ids, nhl_ids = set(mp) & candidates.keys(), set(nhl) & candidates.keys()
    expected = counts(snapshot["shots_against"], snapshot["goals_against"])
    def total(ledger, ids):
        return counts(sum(ledger[g][0][0] for g in ids), sum(ledger[g][0][1] for g in ids))
    mp_total, nhl_total = total(mp, mp_ids), total(nhl, nhl_ids)
    return dict(snapshot_id=snapshot["id"], snapshot_source_sha256=snapshot["source_sha256"],
                goalie_id=player, team=team, fetched_at=snapshot["fetched_at"],
                cumulative=expected, moneypuck_total=mp_total, nhl_total=nhl_total,
                moneypuck_matches=bool(mp_ids) and mp_total == expected,
                nhl_matches=bool(nhl_ids) and nhl_total == expected,
                game_counts=dict(moneypuck=len(mp_ids), nhl=len(nhl_ids)),
                moneypuck_only=sorted(mp_ids-nhl_ids), nhl_only=sorted(nhl_ids-mp_ids),
                outside_or_unverified_schedule=sorted(unavailable),
                game_differences=[dict(game_id=g, moneypuck=mp[g][0], nhl=nhl[g][0])
                                  for g in sorted(mp_ids & nhl_ids) if mp[g][0] != nhl[g][0]],
                coverage_manifest_issued=False)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshots", type=Path, required=True)
    parser.add_argument("--schedule", nargs="+", type=Path, required=True)
    parser.add_argument("--moneypuck-dir", type=Path, required=True)
    parser.add_argument("--nhl-dir", type=Path, required=True)
    parser.add_argument("--season", type=int, required=True)
    args = parser.parse_args()
    _, schedule = load_schedule(args.schedule)
    by_id = {str(row["id"]): row for row in schedule}
    snapshots = json.loads(args.snapshots.read_bytes())
    audits, sources = [], {}
    for row in snapshots:
        player = str(row["goalie_id"])
        if not re.fullmatch(r"[1-9][0-9]{6}", player):
            raise ValueError("invalid NHL player ID")
        mp = args.moneypuck_dir / (player + ".csv")
        nhl = args.nhl_dir / (player + ".json")
        payload = json.loads(nhl.read_bytes())
        if payload["seasonId"] != args.season*10000 + args.season + 1 or payload["gameTypeId"] != 2:
            raise ValueError("NHL log season or game type differs from request")
        with mp.open(newline="", encoding="utf-8-sig") as file:
            audit = reconcile(row, csv.DictReader(file), payload["gameLog"], by_id, args.season)
        audits.append(audit)
        sources[player] = dict(moneypuck=file_digest(mp), nhl=file_digest(nhl))
    print(json.dumps(dict(mode="retrospective_audit_only", sources_sha256=sources,
                          snapshot_export_sha256=file_digest(args.snapshots),
                          schedule_sha256={p.name:file_digest(p) for p in sorted(args.schedule)},
                          audits=audits), indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
