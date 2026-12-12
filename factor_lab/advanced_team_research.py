"""Chronological research panel for team strength, opponents, form and special teams."""

import argparse
from collections import defaultdict
import csv
from math import isfinite
import json
from pathlib import Path
from statistics import mean

from .multifactor_research import (START_LAG, XG_LAG, correlation, file_digest, fit,
                                   load_schedule, season_rows, summarize)

BASE = ("rating", "home")
GROUPS = {
    "07D_goals": ("gf", "ga"),
    "07D_shots": ("sf", "sa"),
    "07D_xg5v5": ("xgf", "xga"),
    "07D_goals5v5": ("gf5v5", "ga5v5"),
    "07D_finishing_defense": ("finishing", "defensive_residual"),
    "07E_schedule_adjustment": ("opponent_elo", "adjusted_gf", "adjusted_ga"),
    "07F_short_form": ("form5", "form10", "form20", "form_weighted"),
    "07G_special_teams": ("pp_pct", "pk_pct", "pp_chances", "pk_chances"),
}
FORMS = ("form5", "form10", "form20", "form_weighted", "form_season")
ALL = tuple(dict.fromkeys((*BASE, *(x for group in GROUPS.values() for x in group), *FORMS)))


def official_rows(paths, schedule):
    by_id = {g["id"]:g for g in schedule}
    values = {}
    fields = {
        "summary": ("shotsForPerGame", "shotsAgainstPerGame"),
        "powerplay": ("powerPlayGoalsFor", "ppOpportunities"),
        "penaltykill": ("ppGoalsAgainst", "timesShorthanded"),
    }
    for path in paths:
        kind = path.stem.split("-")[-1]
        for row in json.loads(path.read_bytes()):
            game = by_id.get(row["gameId"])
            if game is None or row["homeRoad"] not in {"H","R"}:
                continue
            side = "home" if row["homeRoad"] == "H" else "away"
            opponent = "away" if side == "home" else "home"
            if row["opponentTeamAbbrev"] != game[opponent] or row["gameDate"] != game["day"].isoformat():
                continue
            pair = tuple(row[k] for k in fields[kind])
            if not all(type(v) in (int,float) and isfinite(v) and v >= 0 for v in pair):
                continue
            if kind != "summary" and pair[0] > pair[1]:
                continue
            key = (game["id"],game[side],kind)
            if key in values:
                raise ValueError(f"duplicate official team row: {key}")
            values[key] = pair
    for g in schedule:
        # Never use an official special-teams row with inconsistent paired counts.
        for own, other in (("home","away"),("away","home")):
            pp,pk=(g["id"],g[own],"powerplay"),(g["id"],g[other],"penaltykill")
            if values.get(pp)!=values.get(pk):
                values.pop(pp,None)
                values.pop(pk,None)
    return values


def moneypuck_rows(path, schedule):
    ids = {str(g["id"]) for g in schedule}
    storage = {}
    with path.open(newline="") as stream:
        for row in csv.DictReader(stream):
            if row["situation"] != "5on5" or row["gameId"] not in ids:
                continue
            key=(int(row["gameId"]),row["team"])
            fields=("iceTime","xGoalsFor","xGoalsAgainst","goalsFor","goalsAgainst")
            values=tuple(float(row[f]) for f in fields)
            if not all(isfinite(v) and v>=0 for v in values) or not values[0]:
                continue
            if key in storage:
                raise ValueError(f"duplicate MoneyPuck row: {key}")
            storage[key]=values
    for game in schedule:
        home,away=(game["id"],game["home"]),(game["id"],game["away"])
        h,a=storage.get(home),storage.get(away)
        if not (h and a and abs(h[0]-a[0]) <= 1 and abs(h[1]-a[2]) <= .0011
                and abs(h[2]-a[1]) <= .0011 and (h[3],h[4]) == (a[4],a[3])):
            storage.pop(home,None)
            storage.pop(away,None)
    return storage


def team_metrics(team, history, cutoff, official, mp):
    scores = [item["score"] for item in history]
    if len(scores) < 20:
        return {}
    gf,ga = map(mean,zip(*scores))
    margins=[a-b for a,b in scores]
    weighted=[.5**(i/10) for i in range(len(margins))]
    result=dict(gf=gf,ga=ga,opponent_elo=mean(x["opponent_rating"] for x in history[-10:])/100,
                adjusted_gf=mean(x["adjusted"][0] for x in history[-20:]),
                adjusted_ga=mean(x["adjusted"][1] for x in history[-20:]),
                form_season=mean(margins),form_weighted=sum(w*v for w,v in zip(weighted,reversed(margins)))/sum(weighted))
    result.update({f"form{n}":mean(margins[-n:]) for n in (5,10,20)})
    for kind in ("summary","powerplay","penaltykill"):
        samples=[official.get((x["id"],team,kind)) for x in history]
        if all(samples):
            first,second=map(sum,zip(*samples))
            if kind=="summary":
                result.update(sf=first/len(samples),sa=second/len(samples))
            elif second:
                if kind=="powerplay":
                    result.update(pp_pct=first/second,pp_chances=second/len(samples))
                else:
                    result.update(pk_pct=1-first/second,pk_chances=second/len(samples))
    eligible=[x for x in history if x["start"]+XG_LAG<=cutoff]
    samples=[mp.get((x["id"],team)) for x in eligible]
    if len(samples)>=20 and all(samples):
        time,xgf,xga,gf5,ga5=map(sum,zip(*samples))
        rate=3600/time
        result.update(xgf=xgf*rate,xga=xga*rate,gf5v5=gf5*rate,ga5v5=ga5*rate,
                      finishing=(gf5-xgf)*rate,defensive_residual=(ga5-xga)*rate)
    return result


def generate_rows(days, schedule, official, mp):
    results=[]
    by_year=defaultdict(list)
    for game in schedule:
        by_year[game["id"]//10**6].append(game)
    for year,games in sorted(by_year.items()):
        panel=season_rows(days,games,{})
        history=defaultdict(list)
        rating=defaultdict(lambda:1500.0)
        pending=iter(panel)
        prior=next(pending,None)
        for old in panel:
            g=old["game"]
            cutoff=g["start"]-START_LAG/6
            while prior and prior["game"]["start"]+START_LAG<=cutoff:
                p=prior["game"]
                h,a=p["home"],p["away"]
                for team,opponent,gf,ga in ((h,a,p["hg"],p["ag"]),(a,h,p["ag"],p["hg"])):
                    past=[x["score"] for x in history[opponent] if x["start"]+START_LAG<=p["start"]-START_LAG/6]
                    op_gf,op_ga=map(mean,zip(*past)) if past else (3.,3.)
                    history[team].append(dict(id=p["id"],start=p["start"],score=(gf,ga),
                                              opponent_rating=rating[opponent],
                                              adjusted=(gf-op_ga,ga-op_gf)))
                chance=1/(1+10**((rating[a]-rating[h]-(35 if p["neutral"] is False else 0))/400))
                change=20*((p["hg"]>p["ag"])-chance)
                rating[h]+=change
                rating[a]-=change
                prior=next(pending,None)
            if g["neutral"] is not False:
                continue
            h,a=[team_metrics(g[side],history[g[side]],cutoff,official,mp) for side in ("home","away")]
            features={k:h[k]-a[k] if k in h and k in a else None for k in ALL if k not in BASE}
            features.update({k:old["features"][k] for k in BASE})
            results.append(dict(game=g,year=year,margin=old["margin"],features=features))
    return results


def holdout(rows, train_year, test_year):
    if train_year>=test_year:
        raise ValueError("training season must precede evaluation")
    train0,test0=([r for r in rows if r["year"]==y] for y in (train_year,test_year))
    availability={name:sum(all(r["features"][c] is not None for c in cols) for r in test0)
                  for name,cols in GROUPS.items()}
    train,test=([r for r in cohort if all(r["features"][c] is not None for c in ALL)]
                for cohort in (train0,test0))
    if not train or not test:
        raise ValueError(f"empty common cohort: train={len(train)},test={len(test)}, coverage={availability}")
    outcome=lambda r:r["margin"]
    def errors(columns):
        f=fit(train,tuple(columns),outcome,True)
        return [abs(outcome(r)-f(r)) for r in test]
    def delta(a,b):
        return summarize([(row["game"]["day"],y-x) for row,x,y in zip(test,a,b,strict=True)])
    base=errors(BASE)
    long=errors(BASE+GROUPS["07D_goals"])
    fullcols=tuple(dict.fromkeys((*BASE,*(x for group in GROUPS.values() for x in group))))
    full=errors(fullcols)
    groups={}
    for name,columns in GROUPS.items():
        anchor=BASE if name.startswith("07D") else BASE+GROUPS["07D_goals"]
        groups[name]=dict(addition=delta(base if name.startswith("07D") else long,errors(anchor+columns)),
                          ablation=delta(full,errors(c for c in fullcols if c not in columns)),
                          individual={c:delta(base if name.startswith("07D") else long,errors(anchor+(c,)))
                                      for c in columns})
    forms={name:delta(long,errors(BASE+GROUPS["07D_goals"]+(name,))) for name in FORMS}
    matrix={a:{b:correlation([(r["features"][a],r["features"][b]) for r in test]) for b in ALL}
            for a in ALL if a!="home"}
    for row in matrix.values():
        row.pop("home")
    return dict(train_year=train_year,test_year=test_year,train_n=len(train),test_n=len(test),
                possible_train=len(train0),possible_test=len(test0),available_by_group=availability,
                groups=groups,form_windows=forms,elo_vs_home_only=delta(errors(("home",)),base),
                all_groups_vs_base=delta(base,full),correlation_matrix=matrix)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--schedule",nargs="+",type=Path,required=True)
    parser.add_argument("--official",nargs="+",type=Path,required=True)
    parser.add_argument("--moneypuck",type=Path,required=True)
    args=parser.parse_args()
    days,games=load_schedule(args.schedule)
    rows=generate_rows(days,games,official_rows(args.official,games),moneypuck_rows(args.moneypuck,games))
    result=dict(mode="retrospective_cross_season_previously_exposed",
                holdouts=[holdout(rows,2024,2025),holdout(rows,2025,2026)],
                source_sha256={p.name:file_digest(p) for p in sorted([*args.schedule,*args.official,args.moneypuck])})
    print(json.dumps(result,indent=2,allow_nan=False))


if __name__=="__main__":
    main()
