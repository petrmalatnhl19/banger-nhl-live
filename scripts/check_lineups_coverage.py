import json,datetime,re,unicodedata
from pathlib import Path
now=datetime.datetime.now(datetime.timezone.utc)
def read(path):
 try:
  return json.loads(Path(path).read_text(encoding="utf-8")).get("teams",{})
 except (OSError,ValueError):
  return {}
rosters=read("nhl_rosters.json")
live=read("lineups.json")
archive=read("lineups_archive.json")
snapshots=read("lineups_verified_snapshot.json")
def fresh(record):
 if not isinstance(record,dict):return False
 raw=record.get("publishedAt")
 if not raw:return False
 try:
  stamp=datetime.datetime.fromisoformat(raw.replace("Z","+00:00"))
  if stamp.tzinfo is None:return False
  return 0 <= (now-stamp).total_seconds() <= 36*3600
 except (ValueError,TypeError):return False
teams={}
for name in sorted(set(rosters)|set(live)|set(archive)|set(snapshots)):
 sources=[label for label,entries in (("automatic",live),("archive",archive),("manual",snapshots)) if name in entries]
 record=live.get(name,{})
 is_fresh=fresh(record)
 teams[name]={"hasProjectedLines":bool(sources),"sources":sources,
              "currentProjection":is_fresh,
              "publishedAt":record.get("publishedAt") if isinstance(record,dict) else None,
              "source":record.get("source") if isinstance(record,dict) else None,
              "needsFreshProjection":not is_fresh,
              "status":("recent_verified" if is_fresh else "older_verified" if name in live or name in archive else "manual_snapshot" if name in snapshots else "missing")}
# Special units have independent provenance; identity verification is not freshness.
def special_verified(record,roster,field,size):
 if not isinstance(record,dict) or not isinstance(roster,dict):return False
 player_ids=roster.get("playerIds",{})
 if not isinstance(player_ids,dict):return False
 def name_key(name):
  folded=unicodedata.normalize("NFKD",name.casefold())
  return re.sub(r"[^a-z]","",folded)
 skaters={}
 for group in ("forwards","defense"):
  names=roster.get(group,[])
  if not isinstance(names,list):return False
  for name in names:
   if not isinstance(name,str):continue
   pid=player_ids.get(name)
   if type(pid) is int and pid>0:skaters.setdefault(name_key(name),set()).add(pid)
 units=record.get(field,[])
 ids=record.get(field+"PlayerIds",[])
 source=record.get(field+"Source",{})
 return (isinstance(source,dict) and source.get("status")=="undated_projection"
  and isinstance(units,list) and isinstance(ids,list) and len(units)==len(ids)==2
  and all(isinstance(u,list) and isinstance(i,list) and len(u)==len(i)==size
   and all(isinstance(n,str) and n.strip() for n in u)
   and all(type(pid) is int and pid>0 for pid in i) and len(set(i))==size
   and all(skaters.get(name_key(n),set())=={pid} for n,pid in zip(u,i))
   for u,i in zip(units,ids)))
for key,entry in teams.items():
 record=live.get(key,{})
 entry["specialTeams"]={"powerplayVerified":special_verified(record,rosters.get(key,{}),"powerplay",5),
  "penaltykillVerified":special_verified(record,rosters.get(key,{}),"penaltykill",4)}
out={"generatedAt":now.isoformat(),"totalTeams":len(teams),
     "withProjectedLines":sum(t["hasProjectedLines"] for t in teams.values()),
     "currentProjections":sum(t["currentProjection"] for t in teams.values()),
     "needsFreshProjection":[name for name,t in teams.items() if t["needsFreshProjection"]],
     "missing":[name for name,t in teams.items() if not t["hasProjectedLines"]],
     "olderVerified":[name for name,t in teams.items() if t["status"]=="older_verified"],
     "manualSnapshots":[name for name,t in teams.items() if t["status"]=="manual_snapshot"],
     "freshnessDefinition":"Publication within 36h; not a confirmed next-game lineup",
     "specialTeamsCoverage":{"powerplay":sum(t["specialTeams"]["powerplayVerified"] for t in teams.values()),
      "penaltykill":sum(t["specialTeams"]["penaltykillVerified"] for t in teams.values()),
      "both":sum(all(t["specialTeams"].values()) for t in teams.values()),
      "definition":"Name and NHL ID matched to published club skater roster; source publication date unknown"},
     "teams":teams}
Path("lineups_coverage.json").write_text(json.dumps(out,ensure_ascii=False,indent=2),encoding="utf-8")
print("SPECIAL TEAMS COVERAGE",json.dumps(out["specialTeamsCoverage"]))
print("COVERAGE",out["withProjectedLines"],"/",out["totalTeams"])
print("CURRENT (published within 36h)",out["currentProjections"],"/",out["totalTeams"])
print("NEEDS FRESH PROJECTION:",", ".join(out["needsFreshProjection"]) or "none")
print("MISSING:",", ".join(out["missing"]) or "none")
# Human-readable diagnostic for the eight teams previously shown as archive-only.
focus={"bruins":"BOS","hurricanes":"CAR","kings":"LAK","islanders":"NYI","rangers":"NYR","senators":"OTT","sharks":"SJS","jets":"WPG"}
report=["# NHL projection diagnostics","",f"Generated (UTC): {now.isoformat()}","",f"Available (including historical): {out['withProjectedLines']}/{out['totalTeams']}",f"Recent verified (source published within 36h): {out['currentProjections']}/{out['totalTeams']}","","> Recent does not mean confirmed for the next game.",""]
source_diag=read("lineups_source_diagnostics.json")
for key,abbr in focus.items():
 entry=teams.get(key,{})
 record=live.get(key,{})
 if entry.get("currentProjection"):
  status="FRESH"
 elif key not in live:
  status="NO VALIDATED LIVE PROJECTION"
 elif not record.get("publishedAt"):
  status="SOURCE PUBLICATION DATE MISSING"
 else:
  status="SOURCE PUBLICATION OLDER THAN 36 HOURS OR FUTURE-DATED"
 detail=source_diag.get(key,{})
 reason=detail.get("rosterValidation","unknown")
 report.append(f"- {abbr}: {status}; reason={reason}; candidate={detail.get('candidateFound','unknown')}; verified lines={detail.get('validatedForwardLines','?')}F/{detail.get('validatedDefensePairs','?')}D; publishedAt={record.get('publishedAt') or 'unknown'}; source={record.get('source') or 'unknown'}; archive={'yes' if key in archive else 'no'}")
Path("lineups_diagnostics.md").write_text("\n".join(report)+"\n",encoding="utf-8")
print("\n".join(report))
