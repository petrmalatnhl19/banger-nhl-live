"""One-shot isolated goalie pilot. The only persisted output is local/stdout."""

import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
import re
import subprocess
from tempfile import NamedTemporaryFile
from pathlib import Path
from urllib.request import Request, urlopen

from .core41_replay import audit_archived, replay
from .planner import digest, iso, utc
from .team_relative_goalie_capture import LEAD_MINUTES, capture
from .team_relative_goalie_identity import latest, require


def pilot(bundle, game_id, cutoff, mode):
    require(mode in {"SIMULATED", "RECONSTRUCTED", "LIVE_PILOT"}, "invalid_pilot_mode")
    game_id = str(game_id)
    as_of = utc(cutoff)
    if mode == "LIVE_PILOT":
        now = datetime.now(timezone.utc)
        require(0 <= (now - as_of).total_seconds() <= 15, "live_clock_required")
    result = dict(game_id=game_id, pilot_mode=mode, prediction_at=iso(as_of),
                  excluded_from_prospective=True, baseline=None, goalie=None, rejection_reason=None)
    try:
        schedules = [row for row in bundle["schedules"] if str(row["game_id"]) == game_id
                     and row["source"] == "official_nhl_schedule" and utc(row["fetched_at"]) <= as_of]
        schedule = latest(schedules, lambda row: utc(row["fetched_at"]),
                          lambda row: (utc(row["kickoff_at"]), row["home_team"], row["away_team"]),
                          "conflicting_schedule")
        require(schedule is not None, "missing_pregame_schedule")
        core = replay(bundle["core41_components"], schedule, cutoff,
                      bundle["components_observed_at"])
        result["baseline"] = core
        # The existing gate remains a dry-run, even when called with live pilot receipts.
        candidate = capture(dict(bundle, predictions=[core["prediction"]]), game_id,
                            "SIMULATED" if mode == "SIMULATED" else "RECONSTRUCTED")
        result["goalie"] = candidate
        result["rejection_reason"] = candidate["record"]["rejection_reason"]
    except (ValueError, KeyError, TypeError) as exc:
        result["rejection_reason"] = str(exc)
    return dict(result=result, sha256=digest(result))


def fetch_roster(team, game_id):
    require(re.fullmatch(r"[A-Z]{3}", team), "invalid_nhl_team")
    require(re.fullmatch(r"[0-9]{10}", game_id), "invalid_nhl_game_id")
    year = int(game_id[:4])
    url = f"https://api-web.nhle.com/v1/roster/{team}/current"
    season_url = f"https://api-web.nhle.com/v1/roster/{team}/{year}{year+1}"
    with urlopen(Request(url, headers={"Accept":"application/json", "User-Agent":"BangerNHL/1.0"}),
                 timeout=15) as response:
        effective_url = response.geturl()
        require(effective_url in {url, season_url}, "official_roster_redirect")
        raw = response.read()
    fetched = iso(datetime.now(timezone.utc))
    require(isinstance(json.loads(raw).get("goalies"), list), "invalid_official_roster")
    return dict(team_code=team, source_url=url, effective_url=effective_url, response_body=raw.decode(),
                fetched_at=fetched, verified_at=iso(datetime.now(timezone.utc)),
                source_sha256=hashlib.sha256(raw).hexdigest())


def acquire_live(game_id, coverage):
    """Fetch current rows via PostgreSQL in an explicit read-only transaction."""
    require(re.fullmatch(r"[0-9]{10}", game_id), "invalid_nhl_game_id")
    sql = Path(__file__).with_name("goalie_live_pilot_export.sql")
    process = subprocess.run(["psql", "-XAtq", "-v", "ON_ERROR_STOP=1",
                              "-v", f"game_id={game_id}", "-f", str(sql)],
                             capture_output=True, check=True, timeout=20)
    received = iso(datetime.now(timezone.utc))
    bundle = json.loads(process.stdout)
    bundle["components_observed_at"] = received
    proof_by_id = {str(item["id"]): item for item in coverage}
    require(len(proof_by_id) == len(coverage), "duplicate_coverage_evidence")
    for row in bundle["goalies"]:
        item = proof_by_id.get(str(row["id"]))
        if item:
            row.update(coverage_manifest=item["coverage_manifest"],
                       coverage_source_sha256=item["coverage_source_sha256"])
    return bundle


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle", type=Path)
    parser.add_argument("--coverage", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--game")
    parser.add_argument("--cutoff")
    parser.add_argument("--mode", choices=["SIMULATED", "RECONSTRUCTED", "LIVE_PILOT"])
    parser.add_argument("--audit-archived", action="store_true")
    args = parser.parse_args()
    bundle = json.loads(args.bundle.read_text(encoding="utf-8")) if args.bundle else None
    if args.audit_archived:
        if bundle is None:
            parser.error("--audit-archived requires --bundle")
        print(json.dumps(audit_archived(bundle), allow_nan=False))
        return
    if not args.game or not args.mode or (args.mode != "LIVE_PILOT" and not args.cutoff):
        parser.error("--game and --mode required; replay also requires --cutoff")
    if args.mode == "LIVE_PILOT":
        if args.cutoff or args.bundle:
            parser.error("live pilot obtains its own time and read-only database receipt")
        coverage = json.loads(args.coverage.read_text(encoding="utf-8")) if args.coverage else []
        bundle = acquire_live(args.game, coverage)
        now = datetime.now(timezone.utc)
        schedules = [row for row in bundle["schedules"] if str(row["game_id"]) == args.game
                     and row["source"] == "official_nhl_schedule" and utc(row["fetched_at"]) <= now]
        schedule = latest(schedules, lambda row: utc(row["fetched_at"]),
                          lambda row: (utc(row["kickoff_at"]), row["home_team"], row["away_team"]),
                          "conflicting_schedule")
        if schedule and LEAD_MINUTES[0] <= (utc(schedule["kickoff_at"]) - now).total_seconds()/60 <= LEAD_MINUTES[1]:
            bundle["official_rosters"] = [fetch_roster(schedule[side + "_team"], args.game) for side in ("home", "away")]
        args.cutoff = iso(datetime.now(timezone.utc))
    elif bundle is None:
        parser.error("replay requires --bundle")
    result = json.dumps(pilot(bundle, args.game, args.cutoff, args.mode), sort_keys=True, allow_nan=False)
    if args.output:
        with NamedTemporaryFile(dir=args.output.parent) as output:
            output.write((result + "\n").encode())
            output.flush()
            os.fsync(output.fileno())
            try:
                os.link(output.name, args.output)
            except FileExistsError:
                require(args.output.read_text(encoding="utf-8") == result + "\n",
                        "immutable_pilot_output_conflict")
    print(result)


if __name__ == "__main__":
    main()
