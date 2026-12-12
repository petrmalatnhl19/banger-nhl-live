"""Exploratory schedule geography using official venues, without inferred itineraries."""

import argparse
from collections import defaultdict
from datetime import timedelta
import json
from pathlib import Path

from .multifactor_research import correlation, file_digest, fit, load_schedule, season_rows, summarize
from .planner import iso, utc
from .venue_intelligence import VenueCatalog, canonical_zone, great_circle_km, timezone_change

BASE=("rating","rest","b2b_home","b2b_away")
GROUPS={"distance":("distance",), "time_zones":("zones",), "road_sequence":("away_run","return_home"),
        "away_run":("away_run",), "return_home":("return_home",), "travel_short_rest":("distance_short_rest",)}
TRAVEL=tuple(dict.fromkeys(k for group in GROUPS.values() for k in group))


def metadata(paths):
    by_id={}
    for path in paths:
        for slate in json.loads(path.read_bytes())["gameWeek"]:
            for game in slate["games"]:
                if game["gameType"]!=2 or game["gameScheduleState"]!="OK":
                    continue
                value=dict(zone=game.get("venueTimezone"),offset=game.get("venueUTCOffset"))
                if game["id"] in by_id and value!=by_id[game["id"]]:
                    raise ValueError("conflicting_historical_venue_metadata")
                by_id[game["id"]]=value
    return by_id


def coordinate_proxy(previous,target,catalog):
    locations=[catalog.rows.get((row["venue"],canonical_zone(row["zone"]))) for row in (previous,target)]
    if not all(locations):
        return None
    return great_circle_km(*[(row["latitude"],row["longitude"]) for row in locations])


def features_for_game(row, previous, road_run, catalog):
    result={}
    for side in ("home","away"):
        g=row["game"]
        team=g[side]
        old=previous.get(team)
        prior=road_run[team]
        if (old is not None and g["neutral"] is False and old["neutral"] is False
                and utc(old["start"])+timedelta(hours=6)<=utc(g["start"])-timedelta(hours=1)):
            rest=(g["day"]-old["day"]).days
            km=coordinate_proxy(old,g,catalog)
            zones=timezone_change(old,g)
            cutoff=iso_datetime_minus_hour(g)
            strict=catalog.distance(dict(old,day=old["day"].isoformat()),
                                    dict(g,day=g["day"].isoformat()),cutoff)
            result[side]=dict(distance=km/1000 if km is not None else None,
                              zones=abs(zones) if zones is not None else None,
                              away_run=prior if side=="away" else 0,
                              return_home=int(side=="home" and prior>0),
                              distance_short_rest=km/1000*int(rest==1) if km is not None else None,
                              strict_distance=strict is not None)
        road_run[team]=prior+1 if side=="away" and g["neutral"] is False else 0
        previous[team]=g
    if len(result)!=2:
        return {},False
    h,a=result["home"],result["away"]
    return ({k:h[k]-a[k] if h[k] is not None and a[k] is not None else None for k in TRAVEL},
            h["strict_distance"] and a["strict_distance"])


def iso_datetime_minus_hour(game):
    return iso(utc(game["start"])-timedelta(hours=1))


def panel(days,games,extra,catalog):
    years=defaultdict(list)
    for game in games:
        years[game["id"]//10**6].append(game)
    all_rows=[]
    for yr,subset in sorted(years.items()):
        previous,road={},defaultdict(int)
        for row in season_rows(days,subset,{}):
            g=row["game"]
            g=dict(g,start=iso(g["start"]),day=g["day"],**extra[g["id"]])
            row["game"]=g
            travel,strict=features_for_game(row,previous,road,catalog)
            if g["neutral"] is False:
                row["features"].update(travel)
                all_rows.append(dict(row,year=yr,strict_both_venue_coordinates=strict))
    return all_rows


def evaluate(rows,train_year,test_year):
    source=[r for r in rows if r["year"]==test_year]
    train,test=([r for r in rows if r["year"]==y and all(r["features"].get(c) is not None for c in BASE+TRAVEL)]
                for y in (train_year,test_year))
    if not train or not test:
        raise ValueError("missing_travel_complete_cases")
    outcome=lambda r:r["margin"]
    baseline=fit(train,BASE,outcome,True)
    base=[abs(outcome(r)-baseline(r)) for r in test]
    gains={}
    for name,cols in [*GROUPS.items(),("all_travel",TRAVEL)]:
        model=fit(train,BASE+cols,outcome,True)
        gains[name]=summarize([(r["game"]["day"],abs(outcome(r)-model(r))-old)
                               for r,old in zip(test,base,strict=True)])
    corr={f"{a}:{b}":correlation([(r["features"][a],r["features"][b]) for r in test])
          for a in TRAVEL for b in BASE[1:]}
    return dict(train_year=train_year,test_year=test_year,possible=len(source),train_n=len(train),test_n=len(test),
                strict_both_venue_coordinates=sum(r["strict_both_venue_coordinates"] for r in source),
                retrospective_proxy_coverage={c:sum(r["features"].get(c) is not None for r in source) for c in TRAVEL},
                gains=gains,overlap=corr)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--schedule",nargs="+",type=Path,required=True)
    parser.add_argument("--venues",type=Path,required=True)
    args=parser.parse_args()
    days,games=load_schedule(args.schedule)
    catalog=VenueCatalog(json.loads(args.venues.read_bytes()))
    rows=panel(days,games,metadata(args.schedule),catalog)
    result=dict(mode="retrospective_great_circle_proxy",actual_itinerary_available=False,
                evaluations=[evaluate(rows,2024,2025),evaluate(rows,2025,2026)],
                source_sha256={p.name:file_digest(p) for p in sorted([*args.schedule,args.venues])})
    print(json.dumps(result,indent=2,allow_nan=False))


if __name__=="__main__":
    main()
