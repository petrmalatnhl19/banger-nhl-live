"""Fail-closed, read-only publication preflight. Never merges or dispatches."""
import argparse
import json
from datetime import datetime, timezone, timedelta
from pathlib import Path
if __package__:
    from .check_special_lineups_preview import ordinary_projection, validate_special, SPECIAL_SIZES, SPECIAL_FIELDS
else:
    from check_special_lineups_preview import ordinary_projection, validate_special, SPECIAL_SIZES, SPECIAL_FIELDS

ALLOWED = frozenset("""nhl_news.json lineups.json lineups_archive.json nhl_rosters.json lineups_coverage.json starting_goalies.json nhl_goalies.json rotowire_goalies.json rotowire_goalies_diagnostic.json lineups_changes.json lineups_source_diagnostics.json lineups_discovery_diagnostics.json lineup_free_sources_probe.json lineup_source_usage_report.json lineup_core_report.json lineup_rejections_report.json lineup_recovery_plan.json ottawa_game_roster_diagnostic.json dallas_game_roster_diagnostic.json utah_game_roster_diagnostic.json detroit_game_roster_diagnostic.json lineup_identity_audit.json tampa_source_excerpt.json""".split())

def age(value, now):
    stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if stamp.tzinfo is None or stamp > now + timedelta(minutes=2):
        raise ValueError("invalid timestamp")
    return max(0, (now-stamp).total_seconds()/60)

def health(value, now):
    minutes = age(value, now)
    return "alert" if minutes >= 60 else "backup_due" if minutes >= 30 else "healthy"

def validate(root, now, expected_teams, baseline=None):
    def load(name):
        return json.loads((root/name).read_text())
    lineup, report = load("lineups.json"), load("lineup_core_report.json")
    teams, diagnostics = lineup["teams"], report["teams"]
    if len(expected_teams) != 32 or set(teams) != expected_teams or set(diagnostics) != expected_teams:
        raise ValueError("team coverage mismatch")
    if lineup.get("rosterValidated") is not True:
        raise ValueError("roster validation missing")
    if any(age(v, now) >= 30 for v in (lineup["fetchedAt"], report["generatedAt"])):
        raise ValueError("stale export")
    complete = 0
    # PP/PK have separate evidence and cannot authorize a change to dated 5v5.
    rosters = load("nhl_rosters.json")["teams"] if any(SPECIAL_FIELDS.intersection(t) for t in teams.values()) else {}
    for key, team in teams.items():
        for field in SPECIAL_SIZES:
            validate_special(team, rosters.get(key), field, now)
        d = diagnostics[key]
        players = []
        for group, size in (("forwards",3), ("defense",2)):
            lines = team[group]
            for line in lines:
                if not isinstance(line,list) or len(line)!=size or any(not isinstance(p,str) or not p.strip() for p in line):
                    raise ValueError("malformed formation")
                players.extend(p.strip().casefold() for p in line)
        alignment = team.get("projectedAlignment")
        if alignment:
            if (alignment.get("forwards"), alignment.get("defense")) != (11,7) or len(team["forwards"]) != 3 or len(team["defense"]) != 3:
                raise ValueError("invalid alternative alignment")
            if alignment != d.get("alternativeFormation"):
                raise ValueError("alignment mismatch")
            for field, count in (("extraForwardUnit",2),("extraDefenders",1)):
                unit=alignment.get(field)
                if not isinstance(unit,list) or len(unit)!=count or any(not isinstance(p,str) or not p.strip() for p in unit):
                    raise ValueError("invalid extra unit")
                players.extend(p.strip().casefold() for p in unit)
        expected_complete = bool(alignment) or (len(team["forwards"])==4 and len(team["defense"])==3)
        if d["complete"] is not expected_complete or len(team["forwards"])>4 or len(team["defense"])>3:
            raise ValueError("incorrect completeness")
        if len(players)!=len(set(players)) or d.get("duplicatePlayers") or d.get("malformedForwardLines") or d.get("malformedDefensePairs"):
            raise ValueError("duplicate or malformed player")
        if d["forwardLines"] != len(team["forwards"]) or d["defensePairs"] != len(team["defense"]):
            raise ValueError("report mismatch")
        if age(team["publishedAt"],now) > 72*60:
            # Permit unchanged historical projections only; never accept newly
            # introduced stale data or silently upgrade their freshness.
            if baseline is None or ordinary_projection(team) != ordinary_projection(baseline.get(key, {})) or d.get("freshness") != "historical_over_72h":
                raise ValueError("new or mislabelled stale source")
        complete += d["complete"] is True
    if baseline is not None:
        previous_complete = sum(
            (len(t["forwards"]) == 4 and len(t["defense"]) == 3)
            or (len(t["forwards"]) == 3 and len(t["defense"]) == 3
                and t.get("projectedAlignment", {}).get("forwards") == 11
                and t.get("projectedAlignment", {}).get("defense") == 7)
            for t in baseline.values())
        if complete < previous_complete:
            raise ValueError("coverage regression")
    s=report["summary"]
    if (s["teams"],s["complete"],s["incomplete"],s["missing"]) != (32,complete,32-complete,0):
        raise ValueError("summary mismatch")
    for name in ("starting_goalies.json","rotowire_goalies.json"):
        if age(load(name)["updatedAt"],now)>=30:
            raise ValueError("stale goalie export")
    return complete

def scope(paths):
    if not paths or not set(paths) <= ALLOWED:
        raise ValueError("unexpected changed path")

def backup_decision(last_success, active, now):
    if active:
        return "wait"
    return "dispatch_candidate" if age(last_success,now)>=30 else "wait"

def merge_candidate(pr, paths, checks, policy, head, base):
    # Pure decision only. Policy must be independently verified by administrator.
    if not policy.get("verified") or not policy.get("required_checks") or not policy.get("actor_id"):
        return False
    if pr.get("draft") or pr.get("state")!="open" or pr.get("mergeable") is not True:
        return False
    if pr.get("actor_id")!=policy["actor_id"] or pr.get("repository")!=policy.get("repository") or pr.get("branch")!="automation/refresh-nhl-lineups" or pr.get("base_branch")!="main":
        return False
    if pr.get("head")!=head or pr.get("base")!=base or not pr.get("data_validated"):
        return False
    try:
        scope([p["filename"] for p in paths])
    except (ValueError, KeyError):
        return False
    if any(p.get("status")!="modified" or p.get("previous_filename") for p in paths):
        return False
    for name, app in policy["required_checks"].items():
        matches=[c for c in checks if c.get("name")==name]
        if len(matches)!=1 or matches[0].get("app_id")!=app or matches[0].get("head")!=head or matches[0].get("conclusion")!="success":
            return False
    return True

def main():
    p=argparse.ArgumentParser()
    p.add_argument("mode",choices=["health","validate"])
    p.add_argument("--root",type=Path,default=Path("."))
    p.add_argument("--baseline",type=Path)
    args=p.parse_args()
    now=datetime.now(timezone.utc)
    if args.mode=="health":
        stamp=json.loads((args.root/"lineup_core_report.json").read_text())["generatedAt"]
        print(health(stamp,now))
    else:
        if args.baseline is None:
            p.error("baseline required")
        baseline=json.loads(args.baseline.read_text())["teams"]
        print(validate(args.root,now,set(baseline),baseline))
if __name__=="__main__":
    main()
