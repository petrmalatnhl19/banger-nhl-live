"""Measure timestamped lineup coverage without reconstructing absences."""

from collections import Counter
import json
from pathlib import Path
import subprocess

def inventory(payload):
    rows=payload.get("teams",{})
    result=Counter(teams=len(rows))
    for team in rows.values():
        result["raw_publication_timestamp"] += bool(team.get("publishedAt"))
        result["game_key"] += type(team.get("gameId")) is int
        result["raw_injury_annotation"] += bool(team.get("injured"))
        result["both_full_even_strength"] += (
            sorted(map(len,team.get("forwards",[]))) == [3]*4
            and sorted(map(len,team.get("defense",[]))) == [2]*3)
        result["game_and_complete_nhl_ids"] += (
            type(team.get("gameId")) is int and isinstance(team.get("skater_ids"),list)
            and len({i for i in team["skater_ids"] if type(i) is int and i>0})==18)
    return dict(result)


def history_audit(ref, limit=60):
    cmd=["git","rev-list",f"--max-count={limit}",ref,"--","lineups.json"]
    commits=subprocess.check_output(cmd,text=True).splitlines()
    report=Counter()
    for commit in commits:
        payload=json.loads(subprocess.check_output(["git","show",f"{commit}:lineups.json"]))
        report.update(inventory(payload))
    return dict(ref=ref,first_scanned_commit=commits[0] if commits else None,
                oldest_scanned_commit=commits[-1] if commits else None,
                snapshots=len(commits),candidates=dict(report))


def main():
    report=history_audit("origin/main")
    report["current_sources"]={path:inventory(json.loads(Path(path).read_bytes()))
                               for path in ("lineups.json","lineups_archive.json","lineups_verified_snapshot.json")}
    path=Path("data/historical-special-teams.json")
    payload=json.loads(path.read_bytes())
    report["postgame_special_teams"]={k:payload[k] for k in ("generatedAt","mode","available","gamesRequested")}
    report["game_and_nhl_id_candidates_in_history"]=report["candidates"].get("game_and_complete_nhl_ids",0)
    report["mode"]="limited_archive_coverage_audit"
    print(json.dumps(report,indent=2))


if __name__=="__main__":
    main()
