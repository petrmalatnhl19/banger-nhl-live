"""DATA-12: summarize source connectivity separately from usable starter evidence."""
import argparse
from datetime import datetime, timezone
from hashlib import sha1
import json
from pathlib import Path

def summarize(starters, probe=None, diagnostic=None):
    teams = starters.get("teams") or {}
    if not isinstance(teams, dict):
        teams = {}
    sources = []
    for item in (probe or {}).get("results", []):
        sources.append({"source": item.get("source", "unknown"),
                        "reachable": item.get("ok") is True,
                        "usableStarterClaims": "not_assessed",
                        "error": item.get("error")})
    matched = (diagnostic or {}).get("matchedCount")
    dated_games = (diagnostic or {}).get("matches", [])
    dated_games = dated_games if isinstance(dated_games,list) else []
    export_day = starters.get("date")
    today_matches = sum(isinstance(item,dict) and item.get("date")==export_day for item in dated_games) if export_day else "not_assessed"
    return {
        "exportStatus": starters.get("status", "unknown"),
        "publishedTeams": len(teams),
        "publishedProjected": sum(isinstance(v,dict) and v.get("status")=="projected" for v in teams.values()),
        "publishedConfirmed": sum(isinstance(v,dict) and v.get("status")=="confirmed" for v in teams.values()),
        "sourceErrors": starters.get("sourceErrors", []),
        "conflicts": len(starters.get("conflicts", [])),
        "rotowireScheduleMatchedCandidates": matched if isinstance(matched,int) else "not_assessed",
        "rotowireCandidatesForExportDay": today_matches,
        "sourceConnectivity": sources,
        "note": "HTTP reachability does not establish starter accuracy or reuse rights."
    }

def optional_json(path):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError,ValueError):
        return None

def measured_timestamp(value, now, max_age_minutes):
    try:
        stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
        seconds = int((now - stamp).total_seconds())
        if stamp.tzinfo is None or stamp > now:
            raise ValueError("Invalid source timestamp")
    except (AttributeError, TypeError, ValueError):
        return {"timestamp": None, "ageSeconds": None, "status": "unverified"}
    return {"timestamp": stamp.isoformat(), "ageSeconds": seconds,
            "status": "stale" if seconds >= max_age_minutes * 60 else "current"}


def reliability_snapshot(root, now):
    """Describe the supplied snapshot. Backend and Actions evidence are separate."""
    from scripts.public_nhl_metadata import SOURCES, valid_metadata

    snapshots = {}
    for key, minutes in (("basic", 15), ("season", 120), ("historical", 360)):
        path, meta, field = SOURCES[key]
        try:
            raw = (root / path).read_bytes()
            data = json.loads(raw)
        except (OSError, ValueError):
            data = None
        timestamp = None
        if isinstance(data, dict):
            blob = sha1(f"blob {len(raw)}\0".encode() + raw).hexdigest()
            if valid_metadata(optional_json(root / meta), path, data, blob):
                timestamp = data.get(field)
        snapshots[key] = {"snapshotGenerated": measured_timestamp(timestamp, now, minutes),
                          "lastSuccessfulImport": None, "lastSuccessfulPublication": None}

    coverage = optional_json(root / "lineups_coverage.json") or {}
    lineups = optional_json(root / "lineups.json") or {}
    checks = optional_json(root / "rotowire_goalies_diagnostic.json") or {}
    starters = optional_json(root / "starting_goalies.json")
    rotowire = optional_json(root / "rotowire_goalies.json") or {}
    teams = lineups.get("teams") or {}
    out_of_date = sorted(team for team, row in teams.items()
                         if not isinstance(row, dict) or
                         measured_timestamp(row.get("publishedAt"), now, 36 * 60)["status"] != "current")
    return {
        "schemaVersion": 1,
        "evaluatedAt": now.isoformat(),
        "snapshots": snapshots,
        "lineups": {
            "lastFetch": measured_timestamp(lineups.get("fetchedAt"), now, 30),
            "coverageEvaluatedAt": coverage.get("generatedAt"),
            "withProjection": len(teams) if teams else None,
            "currentSourceProjections": len(teams) - len(out_of_date) if teams else None,
            "staleOrUnverifiedTeams": out_of_date if teams else None,
            "rosterVerifiedSpecialTeams": coverage.get("specialTeamsCoverage"),
            "confirmedUpcomingSpecialTeams": {"status": "unverified"},
        },
        "goalies": {
            "published": summarize(starters, diagnostic=checks) if starters else None,
            "lastCheck": measured_timestamp(checks.get("checkedAt"), now, 30),
            "lastPublisherUpdate": measured_timestamp(rotowire.get("updatedAt"), now, 30),
        },
        "blockedCandidates": {"status": "unverified"},
        "supabaseArchive": {"status": "unverified"},
    }


if __name__=="__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reliability", type=Path, metavar="SNAPSHOT",
                        help="report from a directory containing a pinned public snapshot")
    args = parser.parse_args()
    if args.reliability is None:
        starters = optional_json("starting_goalies.json") or {}
        report = summarize(starters, optional_json("goalie_sources_probe.json"),
                           optional_json("rotowire_goalies_diagnostic.json"))
    else:
        report = reliability_snapshot(args.reliability, datetime.now(timezone.utc))
    print(json.dumps(report, indent=2, ensure_ascii=False))
