"""One-shot CORE 4.3 research collection, settlement and validation reporting."""

import argparse
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
import json
from math import isfinite
from pathlib import Path

from .core41_replay import COMPONENTS, replay
from .goalie_pilot_receipts import game_receipt, official_pregame
from .lineup_intelligence import LineupEvidence
from .multifactor_research import summarize, week
from .parsimonious_benchmark import metrics, paired, score_records
from .planner import digest, iso, utc
from .shadow_freeze import FREEZE_POLICIES, load_freeze
from .shadow_sources import (NHL, envelope, extract_features, get, public_day, read_record,
                             goalie_timeline, refresh, schedule_receipt, write_once)

MODELS = ("M0","M1","M2","M3")
READ_MAX_AGE = timedelta(seconds=120)


def now():
    return datetime.now(timezone.utc)


def within_window(kickoff, cutoff):
    lead=(utc(kickoff)-utc(cutoff)).total_seconds()/60
    return FREEZE_POLICIES["window_minutes"][0]<=lead<=FREEZE_POLICIES["window_minutes"][1]


def create_campaign(root,freeze,start):
    as_of=utc(start)
    if (as_of.weekday()!=0 or as_of.time()!=datetime.min.time() or
            as_of<=max(now(),utc(freeze["frozen_at"]))):
        raise ValueError("campaign_must_start_on_future_utc_monday")
    row=dict(freeze_sha256=freeze["sha256"],start=iso(as_of),
             end=iso(as_of+timedelta(weeks=FREEZE_POLICIES["weeks"])),created_at=iso(now()))
    if not write_once(root/"campaign.json",envelope(row)):
        raise ValueError("campaign_already_exists")
    return row


def campaign_check(campaign,freeze,kickoff,game_id):
    if (campaign["freeze_sha256"]!=freeze["sha256"] or
            utc(campaign["end"])-utc(campaign["start"])!=timedelta(weeks=FREEZE_POLICIES["weeks"])):
        raise ValueError("campaign_freeze_mismatch")
    if (not utc(campaign["start"])<=utc(kickoff)<utc(campaign["end"])
            or utc(kickoff)<=utc(freeze["frozen_at"]) or int(game_id) in freeze["excluded_game_ids"]):
        raise ValueError("game_not_in_independent_campaign")


def frozen_predictions(freeze,features):
    scored={}
    if any(type(n) not in (int,float) or not isfinite(n) for n in features.values()):
        raise ValueError("nonfinite_live_feature")
    for version in MODELS:
        p=freeze["model_parameters"][version]
        values=[p["intercepts"][i]+sum(v[i]*features[k] for k,v in p["shifts"].items()) for i in range(2)]
        if not all(isfinite(x) for x in values):
            raise ValueError("nonfinite_frozen_forecast")
        scored[version]=[max(0,x) for x in values]
    return scored


def core_read_select(game_id):
    if len(game_id)!=10 or not game_id.isascii() or not game_id.isdigit():
        raise ValueError("invalid_nhl_game_id")
    fields=["game_id","home_team","away_team","core42_home","core42_away","core42_version","core42_predicted_at","core42_goalie_review"]
    for _,prefix,_ in COMPONENTS:
        fields.extend(f"{prefix}_{name}" for name in ("home","away","predicted_at"))
    fields.append("goalie32_factors")
    return ("select statement_timestamp() as observed_at, to_jsonb(p) as prediction "
            f"from (select {', '.join(fields)} from nhl_prediction_archive "
            f"where game_id={game_id} and status='pending') p;")


def comparison_core(path,schedule,as_of):
    forecasts,rejected={},{}
    if path is None or not path.exists():
        return forecasts,{"CORE41":"no_readonly_export","CORE42":"no_readonly_export"},None
    export=json.loads(path.read_bytes())
    if not isinstance(export,list) or len(export)!=1:
        return forecasts,{"CORE41":"invalid_readonly_export","CORE42":"invalid_readonly_export"},None
    receipt=export[0]
    snapshot=receipt["prediction"]
    if (not timedelta(0)<=utc(as_of)-utc(receipt["observed_at"])<=READ_MAX_AGE
            or any(str(snapshot[k])!=str(schedule[k]) for k in ("game_id","home_team","away_team"))):
        return forecasts,{"CORE41":"stale_or_wrong_game_core_export","CORE42":"stale_or_wrong_game_core_export"},None
    try:
        version=replay(snapshot,schedule,as_of,receipt["observed_at"])["prediction"]
        forecasts["CORE41"]=[version["core41_home"],version["core41_away"]]
    except (ValueError,TypeError,KeyError) as exc:
        rejected["CORE41"]=str(exc)
    lead_stamp=snapshot.get("core42_predicted_at")
    values=[snapshot.get("core42_home"),snapshot.get("core42_away")]
    if (lead_stamp and snapshot.get("core42_version") and within_window(schedule["kickoff_at"],lead_stamp)
            and utc(lead_stamp)<=utc(receipt["observed_at"])
            and timedelta(0)<=utc(as_of)-utc(lead_stamp)<=timedelta(minutes=FREEZE_POLICIES["core42_max_gap_minutes"])
            and all(type(v) in (float,int) and isfinite(v) and v>=0 for v in values)):
        forecasts["CORE42"]=values
    else:
        rejected["CORE42"]="no_authentic_core42_at_comparable_horizon"
    return forecasts,rejected,dict(observed_at=receipt["observed_at"],sha256=digest(snapshot),
                                    core42_version=snapshot.get("core42_version"),core42_predicted_at=lead_stamp)


def lineup_review(path,game,as_of):
    if path is None or not path.exists():
        return dict(status="no_game_specific_lineup_evidence")
    exports=json.loads(path.read_bytes())
    evidence=LineupEvidence(exports)
    eligible={}
    for side in ("home","away"):
        key=(int(game["game_id"]),game[side+"_id"])
        match=evidence.rows.get(key)
        if not match:
            continue
        row,sha=match
        if utc(row["reviewed_at"])>utc(as_of) or utc(row["scheduled_start_at"])!=utc(game["kickoff_at"]):
            continue
        replacements=row.get("injury_replacements",[])
        projected=set(row["skater_ids"])
        absent=set(row.get("key_absences",{}).get("player_ids",[]))
        removed,replacing=set(),set()
        for item in replacements:
            old,new=item["absent_player_id"],item["replacement_player_id"]
            if old not in absent or new not in projected or old in removed or new in replacing:
                raise ValueError("unverified_lineup_replacement")
            removed.add(old)
            replacing.add(new)
        allowed=("game_id","team_id","scheduled_start_at","published_at","observed_at","reviewed_at",
                 "source_url","license","review_status","skater_ids","even_strength_groups","pp_units","pk_units",
                 "key_absences","injury_replacements")
        eligible[side]=dict(source_manifest_sha256=sha,reviewed_fields={k:row[k] for k in allowed if k in row})
    return dict(status="verified" if len(eligible)==2 else "incomplete_verified_sides",sides=eligible,
                missing_replacements="not_inferred")


def capture_one(raw,day,cache,freeze,campaign,current,core_dir=None,lineup_dir=None):
    if raw["gameType"]!=2 or raw["gameState"] not in {"FUT","PRE"} or raw["gameScheduleState"]!="OK":
        raise ValueError("not_an_official_pregame_regular_season_fixture")
    g=dict(id=raw["id"],day=day,home=raw["homeTeam"]["abbrev"],away=raw["awayTeam"]["abbrev"],neutral=raw["neutralSite"])
    game_id=str(g["id"])
    initial=raw["startTimeUTC"]
    campaign_check(campaign,freeze,initial,game_id)
    receipt=game_receipt(game_id)
    schedule=official_pregame(game_id,receipt)
    if utc(schedule["kickoff_at"])!=utc(initial) or any(schedule[s+"_team"]!=g[s] for s in ("home","away")):
        raise ValueError("official_game_schedule_conflict")
    detail=json.loads(receipt["body"])
    schedule.update({s+"_id":detail[s+"Team"]["id"] for s in ("home","away")})
    cutoff=iso(now())
    if not within_window(schedule["kickoff_at"],cutoff):
        raise ValueError("outside_shadow_window")
    features=extract_features(cache,g,cutoff)
    forecasts=frozen_predictions(freeze,features)
    try:
        aux,rejections,proof=comparison_core(core_dir/f"{game_id}.json" if core_dir else None,schedule,cutoff)
    except (ValueError,TypeError,KeyError,OSError):
        aux,rejections,proof={},{"CORE41":"invalid_optional_core_receipt","CORE42":"invalid_optional_core_receipt"},None
    try:
        lineups=lineup_review(lineup_dir/f"{game_id}.json" if lineup_dir else None,schedule,cutoff)
    except (ValueError,TypeError,KeyError,OSError):
        lineups=dict(status="invalid_lineup_evidence")
    if not within_window(schedule["kickoff_at"],iso(now())):
        raise ValueError("processing_crossed_pregame_window")
    return dict(game_id=game_id,kickoff_at=schedule["kickoff_at"],cutoff=cutoff,home=g["home"],away=g["away"],
                freeze_sha256=freeze["sha256"],category="AUTHENTIC",features=features,
                forecasts=dict(forecasts,**aux),model_rejections=rejections,
                evidence=dict(slate=current,game={k:v for k,v in receipt.items() if k!="body"},
                              feature_cache_sha256=digest(cache),feature_receipts=cache["receipts"],core=proof),
                lineups=lineups,goalie=dict(status="separate_pilot_requires_verified_coverage"))


def tick(root, freeze, write=False, core_dir=None, lineup_dir=None):
    clock=now()
    today=public_day(clock)
    slate,receipt=schedule_receipt(today)
    selected=[]
    for day in slate["gameWeek"]:
        for g in day["games"]:
            if (g["gameType"]==2 and g["gameState"] in {"FUT","PRE"} and g["gameScheduleState"]=="OK"
                    and within_window(g["startTimeUTC"],receipt["observed_at"])):
                selected.append((date.fromisoformat(day["date"]),g))
    result=dict(mode="live_collect" if write else "read_only_preflight",observed_at=receipt["observed_at"],
                available_game_ids=[str(g["id"]) for _,g in selected],captured=[],rejected={})
    if not write:
        return result
    campaign=read_record(root/"campaign.json")
    for day in slate["gameWeek"]:
        for g in day["games"]:
            if (g["gameType"]!=2 or g["gameState"] not in {"FUT","PRE"}
                    or g["gameScheduleState"]!="OK" or int(g["id"]) in freeze["excluded_game_ids"]
                    or not utc(campaign["start"])<=utc(g["startTimeUTC"])<utc(campaign["end"])):
                continue
            fixture=dict(game_id=str(g["id"]),kickoff_at=g["startTimeUTC"],observed_at=receipt["observed_at"])
            write_once(root/"fixtures"/f"{g['id']}.json",envelope(fixture))
    for day,game in selected:
        key=str(game["id"])
        path=root/"forecasts"/f"{key}.json"
        if path.exists():
            read_record(path)
            continue
        try:
            cache=read_record(root/"cache"/f"{today}.json")
            record=capture_one(game,day,cache,freeze,campaign,receipt,core_dir,lineup_dir)
            if write_once(path,envelope(record)):
                result["captured"].append(key)
        except (ValueError,KeyError,TypeError,OSError) as exc:
            reason=exc.args[0] if isinstance(exc,ValueError) else type(exc).__name__
            result["rejected"][key]=reason
            stamp=utc(receipt["observed_at"])
            slot=stamp.replace(minute=stamp.minute//10*10,second=0,microsecond=0).strftime("%Y%m%dT%H%M")
            refusal=dict(game_id=key,at=receipt["observed_at"],reason=reason)
            write_once(root/"rejections"/f"{key}-{slot}.json",envelope(refusal))
    return result


def entries(root,kind):
    return [read_record(path) for path in sorted((root/kind).glob("*.json"))]


def settle(root):
    count=0
    failed=[]
    attempted=0
    for r in entries(root,"forecasts"):
        if now()-utc(r["kickoff_at"])<timedelta(hours=6):
            continue
        path=root/"outcomes"/f"{r['game_id']}.json"
        if path.exists():
            read_record(path)
            continue
        if attempted>=12:
            break
        attempted+=1
        try:
            raw,receipt=get(f"{NHL}gamecenter/{r['game_id']}/landing",2_000_000)
            game=json.loads(raw)
        except (OSError,ValueError):
            failed.append(r["game_id"])
            continue
        if (game["gameState"]!="OFF" or str(game["id"])!=r["game_id"]
                or utc(game["startTimeUTC"])!=utc(r["kickoff_at"])
                or any(game[s+"Team"]["abbrev"]!=r[s] for s in ("home","away"))):
            continue
        scores=[game[s+"Team"].get("score") for s in ("home","away")]
        if not all(type(v) is int and v>=0 for v in scores):
            continue
        count+=write_once(path,envelope(dict(game_id=r["game_id"],scores=scores,source=receipt)))
    return dict(settled=count,attempted=attempted,read_failures=failed)


def monitoring(root,freeze,at):
    campaign=read_record(root/"campaign.json") if (root/"campaign.json").exists() else None
    forecasts=entries(root,"forecasts")
    due={r["game_id"] for r in entries(root,"fixtures") if utc(r["kickoff_at"])<=utc(at)}
    outcomes={r["game_id"]:r for r in entries(root,"outcomes")}
    refusals=Counter(r["reason"] for r in entries(root,"rejections"))
    eligible=[]
    if campaign is not None:
        for record in forecasts:
            campaign_check(campaign,freeze,record["kickoff_at"],record["game_id"])
            if (record["freeze_sha256"]!=freeze["sha256"] or record["category"]!="AUTHENTIC"
                    or not within_window(record["kickoff_at"],record["cutoff"])):
                raise ValueError("forecast_not_bound_to_campaign")
            result=outcomes.get(record["game_id"])
            if result and utc(result["source"]["observed_at"])>utc(record["kickoff_at"]):
                h,a=result["scores"]
                eligible.append((record,dict(game=dict(day=utc(record["kickoff_at"]).date(),hg=h,ag=a))))
    weekly=Counter(str(week(x[1]["game"]["day"])) for x in eligible)
    core_pairs=sum("CORE42" in record["forecasts"] for record,_ in eligible)
    complete=bool(campaign and utc(at)>=utc(campaign["end"]))
    report=dict(method=freeze["method"],freeze_sha256=freeze["sha256"],campaign=campaign,
                phase="not_started" if not campaign else "complete" if complete else "collecting",
                forecast_count=len(forecasts),outcome_count=len(eligible),matches_with_core42=core_pairs,
                pregame_seen_due_fixtures=len(due),missing_forecasts=len(due-{r["game_id"] for r in forecasts}),
                coverage_on_seen_due_fixtures=(len(due & {r["game_id"] for r in forecasts})/len(due) if due else None),
                input_rejections=dict(refusals),optional_model_rejections=dict(Counter(
                    reason for x in forecasts for reason in x["model_rejections"].values())),
                settled_by_week=dict(sorted(weekly.items())),status="pending",
                models={},comparisons={},weekly_stability={},calibration="no_probability_outputs")
    if not complete:
        return report
    report["status"]="sample_ready" if (len(eligible)>=FREEZE_POLICIES["minimum_games"]
                    and len(weekly)>=FREEZE_POLICIES["minimum_week_blocks"]) else "insufficient_sample"
    for m in (*MODELS,"CORE41","CORE42"):
        exact=[(r,y) for r,y in eligible if m in r["forecasts"]]
        values=score_records([y for _,y in exact],[r["forecasts"][m] for r,_ in exact])
        report["models"][m]=metrics(values)
    for a,b in (("M1","M2"),("CORE42","M2"),("CORE41","M2")):
        exact=[(r,y) for r,y in eligible if {a,b}<=r["forecasts"].keys()]
        samples=[y for _,y in exact]
        left=score_records(samples,[r["forecasts"][a] for r,_ in exact])
        right=score_records(samples,[r["forecasts"][b] for r,_ in exact])
        comparison=paired(left,right)
        report["comparisons"][f"{b}_minus_{a}"]=comparison
        if (a,b)==("M1","M2"):
            perweek=defaultdict(list)
            for x,y in zip(left,right,strict=True):
                perweek[str(week(x["day"]))].append((x["day"],y["margin_mae"]-x["margin_mae"]))
            report["weekly_stability"]={k:summarize(v) for k,v in sorted(perweek.items())}
            margin,score=comparison["margin_mae"],comparison["score_mae"]
            report["primary_criteria_met"]=bool(report["status"]=="sample_ready" and margin["ci95"]
                and margin["mean"]<=-FREEZE_POLICIES["minimum_margin_gain"] and margin["ci95"][1]<0
                and score["mean"]<=FREEZE_POLICIES["maximum_score_harm"])
    return report


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command",choices=["refresh","tick","settle","monitor","prepare-campaign","print-core-select","goalie-timeline"])
    parser.add_argument("--root",type=Path)
    parser.add_argument("--freeze",type=Path,default=Path(__file__).with_name("shadow_freeze_09.json"))
    parser.add_argument("--start")
    parser.add_argument("--write",action="store_true")
    parser.add_argument("--game")
    parser.add_argument("--core-dir",type=Path)
    parser.add_argument("--lineup-dir",type=Path)
    parser.add_argument("--goalie-game-ids",type=Path)
    parser.add_argument("--snapshot-at")
    args=parser.parse_args()
    if args.command=="print-core-select":
        print(core_read_select(args.game or ""))
        return
    if not args.root:
        parser.error("--root is required")
    frozen=load_freeze(args.freeze)
    if args.command=="prepare-campaign" and args.start:
        result=create_campaign(args.root,frozen,args.start)
    elif args.command=="goalie-timeline" and args.goalie_game_ids and args.snapshot_at:
        result=goalie_timeline(args.root,json.loads(args.goalie_game_ids.read_bytes()),args.snapshot_at)
    elif args.command=="refresh":
        result=dict(cache=refresh(args.root))
    elif args.command=="tick":
        result=tick(args.root,frozen,args.write,args.core_dir,args.lineup_dir)
    elif args.command=="settle":
        result=settle(args.root)
    elif args.command=="monitor":
        result=monitoring(args.root,frozen,iso(now()))
    else:
        parser.error("prepare-campaign requires --start; goalie-timeline requires --goalie-game-ids and --snapshot-at")
    print(json.dumps(result,sort_keys=True,allow_nan=False))


if __name__=="__main__":
    main()
