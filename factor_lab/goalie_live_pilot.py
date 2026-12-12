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
from .goalie_pilot_receipts import game_receipt, money_puck_proofs, official_pregame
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
    return attach_coverage(bundle, coverage)


def supabase_select(game_id):
    """Emit the same pure SELECT for a read-only Supabase connector."""
    require(re.fullmatch(r"[0-9]{10}", game_id), "invalid_nhl_game_id")
    sql = Path(__file__).with_name("goalie_live_pilot_export.sql").read_text(encoding="utf-8")
    stripped = [line for line in sql.splitlines()
                if line.strip() not in {"begin read only;", "commit;"} and not line.startswith("--")]
    return "\n".join(stripped).replace(":'game_id'", "'" + game_id + "'")


def acquire_supabase_export(path, game_id, coverage, now):
    """Consume the exact SELECT result immediately after a trusted connector read."""
    rows = json.loads(path.read_bytes())
    require(isinstance(rows, list) and len(rows) == 1, "invalid_supabase_export_shape")
    bundle = rows[0]["pilot_export"]
    require(str(bundle["target_game_id"]) == game_id, "supabase_export_game_mismatch")
    received = utc(bundle["database_observed_at"])
    require(0 <= (now-received).total_seconds() <= 120, "supabase_export_stale_or_future")
    # statement_timestamp bounds the MVCC read. The live cutoff still comes
    # from the real wall clock after source collection, not the export file.
    bundle["components_observed_at"] = iso(received)
    return attach_coverage(bundle, coverage)


def attach_coverage(bundle, coverage):
    proof_by_id = {str(item["id"]): item for item in coverage}
    require(len(proof_by_id) == len(coverage), "duplicate_coverage_evidence")
    for row in bundle["goalies"]:
        item = proof_by_id.get(str(row["id"]))
        if item:
            row.update(coverage_manifest=item["coverage_manifest"],
                       coverage_source_sha256=item["coverage_source_sha256"])
    return bundle


def run_live(game_id, coverage, supabase_export=None):
    try:
        receipt = game_receipt(game_id)
        schedule = official_pregame(game_id, receipt)
        lead = (utc(schedule["kickoff_at"]) - utc(receipt["observed_at"])).total_seconds() / 60
        if not LEAD_MINUTES[0] <= lead <= LEAD_MINUTES[1]:
            return live_refusal(game_id, "core41_outside_pregame_window", schedule)
        bundle = (acquire_supabase_export(supabase_export, game_id, coverage, datetime.now(timezone.utc))
                  if supabase_export else acquire_live(game_id, coverage))
        archived = latest(
            [x for x in bundle["schedules"] if str(x["game_id"]) == game_id
             and x["source"] == "official_nhl_schedule"
             and utc(x["fetched_at"]) <= utc(bundle["components_observed_at"])],
            lambda row: utc(row["fetched_at"]),
            lambda row: (utc(row["kickoff_at"]), row["home_team"], row["away_team"]),
            "conflicting_schedule")
        require(archived is not None and utc(archived["kickoff_at"]) == utc(schedule["kickoff_at"])
                and all(archived[k] == schedule[k] for k in ("home_team", "away_team")),
                "official_schedule_archive_mismatch")
        bundle["official_rosters"] = [fetch_roster(schedule[side + "_team"], game_id)
                                      for side in ("home", "away")]
        proof_audit = money_puck_proofs(bundle, game_id)
        # Recheck the live schedule after collecting potentially slow sources.
        confirmation = game_receipt(game_id)
        current = official_pregame(game_id, confirmation)
        require(all(current[k] == schedule[k] for k in ("kickoff_at", "home_team", "away_team")),
                "nhl_schedule_changed_during_receipt")
        bundle["schedules"].append(current)
        result = pilot(bundle, game_id, iso(datetime.now(timezone.utc)), "LIVE_PILOT")["result"]
        result["source_receipts"] = dict(initial_game=receipt, final_game=confirmation,
                                         goalies=proof_audit)
        return dict(result=result, sha256=digest(result))
    except FileNotFoundError:
        return live_refusal(game_id, "read_only_psql_missing")
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
        return live_refusal(game_id, "read_only_database_export_failed")
    except (ValueError, KeyError, TypeError, OSError) as exc:
        return live_refusal(game_id, str(exc))


def live_refusal(game_id, reason, schedule=None):
    result = dict(game_id=game_id, pilot_mode="LIVE_PILOT", prediction_at=None,
                  excluded_from_prospective=True, baseline=None, goalie=None,
                  rejection_reason=reason, schedule=schedule)
    return dict(result=result, sha256=digest(result))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle", type=Path)
    parser.add_argument("--coverage", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--game")
    parser.add_argument("--cutoff")
    parser.add_argument("--mode", choices=["SIMULATED", "RECONSTRUCTED", "LIVE_PILOT"])
    parser.add_argument("--audit-archived", action="store_true")
    parser.add_argument("--print-supabase-select", action="store_true")
    parser.add_argument("--supabase-export", type=Path)
    args = parser.parse_args()
    if args.print_supabase_select:
        if not args.game:
            parser.error("--print-supabase-select requires --game")
        print(supabase_select(args.game))
        return
    if args.supabase_export and args.mode != "LIVE_PILOT":
        parser.error("--supabase-export requires LIVE_PILOT")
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
        envelope = run_live(args.game, coverage, args.supabase_export)
    else:
        if bundle is None:
            parser.error("replay requires --bundle")
        envelope = pilot(bundle, args.game, args.cutoff, args.mode)
    result = json.dumps(envelope, sort_keys=True, allow_nan=False)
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
