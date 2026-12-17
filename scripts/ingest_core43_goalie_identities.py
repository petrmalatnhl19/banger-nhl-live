#!/usr/bin/env python3
"""Ingest observed goalie identities from MoneyPuck or the official NHL roster."""
import argparse
import datetime as dt
import csv
import json
import os
import re
import urllib.request
from pathlib import Path
from urllib.parse import urlencode, urlsplit

if __package__:
    from .core43_article_provenance import article_metadata
else:
    from core43_article_provenance import article_metadata


def live_roster_rows(catalog, feed, now):
    """Use a current team roster only for explicit, still-pregame source reports."""
    teams = {team["abbrev"]: team for team in catalog["teams"].values()}
    rows = {}
    for report in feed["games"]:
        team = teams.get(report.get("team"))
        metadata = article_metadata(report)
        if not team or not metadata:
            continue
        name = report.get("goalie")
        official_id = team.get("playerIds", {}).get(name)
        if (name not in team.get("goalies", []) or type(official_id) is not int
                or official_id <= 0 or str(official_id) != metadata["article_goalie_id"]):
            continue
        try:
            checked = dt.datetime.fromisoformat(team["updatedAt"])
            kickoff = dt.datetime.fromisoformat(report["startTimeUTC"])
            published = dt.datetime.fromisoformat(metadata["article_published_at"])
            if not now - dt.timedelta(minutes=15) <= checked <= now < kickoff or published > now:
                continue
        except (KeyError, TypeError, ValueError):
            continue
        code = team["abbrev"]
        if not re.fullmatch(r"[A-Z]{3}", code):
            continue
        rows[(code, official_id)] = {"goalie_id": str(official_id), "team_code": code,
                                     "goalie_name": name, "normalized_name": " ".join(name.lower().split()),
                                     "observed_at": now.isoformat(), "source": "official_nhl_roster"}
    return list(rows.values())


def current_roster_identities(catalog, now):
    """Record fresh roster identities without inferring starter status."""
    rows = {}
    for team in catalog.get("teams", {}).values():
        code = team.get("abbrev", "")
        if not isinstance(code, str) or not re.fullmatch(r"[A-Z]{3}", code):
            continue
        try:
            checked = dt.datetime.fromisoformat(team["updatedAt"])
            if not now - dt.timedelta(minutes=15) <= checked <= now:
                continue
        except (KeyError, TypeError, ValueError):
            continue
        for name in team.get("goalies", []):
            if not isinstance(name, str) or not name.strip():
                continue
            gid = team.get("playerIds", {}).get(name)
            if type(gid) is not int or gid <= 0:
                continue
            rows.setdefault((code, gid), []).append(name)
    clubs_by_id = {}
    for code, gid in rows:
        clubs_by_id.setdefault(gid, set()).add(code)
    return [{"goalie_id": str(gid), "team_code": code,
             "goalie_name": names[0], "normalized_name": " ".join(names[0].lower().split()),
             "observed_at": now.isoformat(), "source": "official_nhl_roster"}
            for (code, gid), names in rows.items() if len(set(names)) == 1 and len(clubs_by_id[gid]) == 1]


def absent_identities(url, key, rows):
    """Avoid adding the same name/ID/team mapping on every pregame tick."""
    for row in rows:
        params = urlencode({"select": "goalie_id", "limit": 1,
                            **{field: "eq." + row[field] for field in ("goalie_id", "team_code", "goalie_name", "source")}})
        request = urllib.request.Request(url + "/rest/v1/nhl_core43_goalie_identity_map?" + params,
                                         headers={"apikey": key, "Authorization": "Bearer " + key})
        with urllib.request.urlopen(request, timeout=15) as response:
            existing = json.load(response)
        if not isinstance(existing, list):
            raise ValueError("Invalid goalie identity response")
        if not existing:
            yield row

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--nhl-rosters", action="store_true")
    args = parser.parse_args()
    url=os.environ.get("SUPABASE_URL","").strip().rstrip("/")
    key=os.environ.get("SUPABASE_SERVICE_ROLE_KEY","").strip()
    if not url or not key:
        raise RuntimeError("Missing Supabase secrets")
    p=urlsplit(url)
    if p.scheme!="https" or not p.hostname or not p.hostname.endswith(".supabase.co") or p.path or p.query or p.fragment:
        raise ValueError("Unexpected Supabase URL")
    if args.nhl_rosters:
        roster = json.loads(Path("nhl_rosters.json").read_text(encoding="utf-8"))
        candidates = current_roster_identities(roster, dt.datetime.now(dt.timezone.utc))
        print(f"Fresh unambiguous NHL roster identities: {len(candidates)}")
        rows = list(absent_identities(url, key, candidates))
        if not rows:
            print("No new official NHL goalie identities")
            return
        label = "official NHL"
    else:
        label = "MoneyPuck"
        archives=sorted(Path("diagnostics/core43-goalie-snapshots").glob("*/metadata.json"))
        if not archives:
            raise ValueError("No archived MoneyPuck CSV")
        metadata=json.loads(archives[-1].read_text())
        rows=[]
        seen=set()
        with (archives[-1].parent/"goalies.csv").open(encoding="utf-8-sig",newline="") as f:
            for r in csv.DictReader(f):
                if r.get("situation")!="all":
                    continue
                name=r.get("name","").strip()
                gid=r.get("playerId","").strip()
                team=r.get("team","").strip()
                if not name or not gid.isdigit() or not re.fullmatch(r"[A-Z]{3}",team):
                    continue
                identity=(gid,team)
                if identity in seen:
                    continue
                seen.add(identity)
                rows.append({"goalie_id":gid,"goalie_name":name,
                             "normalized_name":" ".join(name.lower().split()),
                             "team_code":team,"observed_at":metadata["fetchedAt"],
                             "source":"moneypuck_season_csv"})
        if not rows:
            raise ValueError("No valid goalie identities")
    req=urllib.request.Request(url+"/rest/v1/nhl_core43_goalie_identity_map?on_conflict=goalie_id,team_code,observed_at",
       data=json.dumps(rows).encode(),method="POST",
       headers={"apikey":key,"Authorization":"Bearer "+key,"Content-Type":"application/json","Prefer":"resolution=ignore-duplicates,return=minimal"})
    with urllib.request.urlopen(req,timeout=35) as response:
        if response.status not in (200,201,204):
            raise RuntimeError("Identity insert failed")
    print(f"Archived {len(rows)} {label} goalie identities; no inferred starters")

if __name__=="__main__":
    main()
