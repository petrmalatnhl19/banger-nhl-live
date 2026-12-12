"""Research-only nested score models and same-horizon archived benchmarking."""

import argparse
from collections import defaultdict
import json
from pathlib import Path
from statistics import mean

from .advanced_team_research import generate_rows, moneypuck_rows, official_rows
from .multifactor_research import correlation, file_digest, fit, load_schedule, season_rows, summarize

VARIANTS = {
    "M0": (),
    "M1": ("rating",),
    "M2": ("rating", "xgf", "xga"),
    "M3": ("rating", "xgf", "xga", "rest"),
    "M4": ("rating", "xgf", "xga", "rest", "sf", "sa"),
}
HORIZONS = {"goalie_pilot_45_75m": (45,75), "pregame_75m_6h": (75,360),
            "pregame_6_12h": (360,720), "early_12_24h": (720,1440),
            "early_24_72h": (1440,4320), "very_early_over_72h": (4320,float("inf"))}
MAX_PAIR_GAP_MINUTES = 15
POLICY = "same_horizon_and_at_most_15_minutes_apart"


def sign(n):
    return (n > 0) - (n < 0)


def score_records(rows, predictions):
    result = []
    for row,(home,away) in zip(rows,predictions,strict=True):
        day=row["game"]["day"]
        h,a=row["game"]["hg"],row["game"]["ag"]
        pick=sign(home-away)
        result.append(dict(day=day,home_mae=abs(home-h),away_mae=abs(away-a),
                           score_mae=(abs(home-h)+abs(away-a))/2,
                           margin_mae=abs(home-away-h+a),called=bool(pick),
                           correct=bool(pick) and pick==sign(h-a)))
    return result


def metrics(values):
    counts=[x for x in values if x["called"]]
    return dict(n=len(values),called_n=len(counts),
                called_accuracy=summarize([(v["day"],int(v["correct"])) for v in counts]),
                **{name:summarize([(v["day"],v[name]) for v in values])
                   for name in ("home_mae","away_mae","score_mae","margin_mae")})


def paired(a,b):
    return {key:summarize([(x["day"],y[key]-x[key]) for x,y in zip(a,b,strict=True)])
            for key in ("score_mae","margin_mae")}


def predictors(train, columns):
    if not columns:
        goals=mean((r["game"]["hg"]+r["game"]["ag"])/2 for r in train)
        return (lambda _:goals,lambda _:goals)
    return tuple(fit(train,columns,lambda r:r["game"][side],True) for side in ("hg","ag"))


def estimate(train, test, cols):
    models=predictors(train,cols)
    forecasts=[tuple(max(0,model(r)) for model in models) for r in test]
    probes={c:0 for c in cols}
    zero={"features":probes}
    coefficients=dict(intercepts=[m(zero) for m in models],
                      shifts={c:[m({"features":dict(probes,**{c:1})})-m(zero) for m in models] for c in cols})
    return score_records(test,forecasts), coefficients


def experiment(panel, train_year, test_year):
    if train_year>=test_year:
        raise ValueError("non_chronological_model_split")
    train0,test0=([r for r in panel if r["year"]==y] for y in (train_year,test_year))
    require_cols=VARIANTS["M4"]
    train,test=([r for r in cohort if all(r["features"].get(c) is not None for c in require_cols)]
                for cohort in (train0,test0))
    if not train or not test:
        raise ValueError("missing_common_model_cohort")
    runs={name:estimate(train,test,cols) for name,cols in VARIANTS.items()}
    models={}
    prior="M0"
    for name in VARIANTS:
        values,params=runs[name]
        models[name]=dict(metrics=metrics(values),parameters_home_away=params,
                          vs_m0=paired(runs["M0"][0],values),vs_preceding=paired(runs[prior][0],values))
        prior=name
    full=runs["M4"][0]
    blocks={"elo":("rating",),"xg":("xgf","xga"),"rest":("rest",),"shots":("sf","sa")}
    ablation={k:paired(full,estimate(train,test,tuple(c for c in require_cols if c not in group))[0])
              for k,group in blocks.items()}
    correlations={a:{b:correlation([(r["features"][a],r["features"][b]) for r in test]) for b in require_cols}
                  for a in require_cols}
    return dict(train_year=train_year,test_year=test_year,possible_train=len(train0),possible_test=len(test0),
                train_n=len(train),test_n=len(test),models=models,ablation_remove_from_m4=ablation,
                common_feature_correlations=correlations)


def combine_features(days,games,official,mp):
    simple={}
    years=defaultdict(list)
    for game in games:
        years[game["id"]//10**6].append(game)
    for values in years.values():
        simple.update({r["game"]["id"]:r["features"] for r in season_rows(days,values,{})})
    panel=generate_rows(days,games,official,mp)
    for r in panel:
        raw=simple[r["game"]["id"]]
        r["features"].update(rest=raw["rest"],b2b_home=raw["b2b_home"],b2b_away=raw["b2b_away"])
    return panel


def archive_benchmark(archive):
    from datetime import date
    from math import isfinite
    groups={}
    models=("c40","c41","c42","c43")
    eligible={model:defaultdict(dict) for model in models}
    seen=set()
    for row in archive:
        game_id=row["game_id"]
        if game_id in seen:
            raise ValueError("duplicate_archive_game")
        seen.add(game_id)
        if not row.get("kickoff_at") or not all(type(row.get(f)) is int and row[f]>=0
                                               for f in ("actual_home","actual_away")):
            continue
        game={"game":{"day":date.fromisoformat(row["game_date"]),"hg":row["actual_home"],
                      "ag":row["actual_away"]}}
        for model in models:
            candidate=row.get(model)
            if not candidate or not all(type(x) in (int,float) and isfinite(x) and x>=0 for x in candidate):
                continue
            h,a,lead=candidate
            for key,(left,right) in HORIZONS.items():
                if (left<=lead<right and (key!="pregame_75m_6h" or lead>left)) or (key=="goalie_pilot_45_75m" and lead==right):
                    eligible[model][key][game_id]=(game,(h,a),lead)
    for key in HORIZONS:
        rows={m:eligible[m][key] for m in models}
        comparisons={}
        for cohort in (("c40","c41"),("c41","c42"),("c42","c43"),("c40","c41","c42"),("c40","c41","c42","c43")):
            ids=sorted(set.intersection(*(set(rows[m]) for m in cohort)))
            ids=[i for i in ids if max(rows[m][i][2] for m in cohort)-min(rows[m][i][2] for m in cohort)
                 <=MAX_PAIR_GAP_MINUTES]
            if not ids:
                comparisons["+".join(cohort)]=dict(n=0)
                continue
            data={m:score_records([rows[m][i][0] for i in ids],[rows[m][i][1] for i in ids]) for m in cohort}
            comparisons["+".join(cohort)]=dict(n=len(ids),metrics={m:metrics(data[m]) for m in cohort},
                                               deltas_vs_first={m:paired(data[cohort[0]],data[m]) for m in cohort[1:]})
        groups[key]=dict(eligible_by_model={m:len(v) for m,v in rows.items()},comparisons=comparisons)
    return dict(mode="archived_pregame_separate_from_reconstructed", policy=POLICY,n_archive=len(archive),
                kickoff_preverified=sum(bool(r.get("kickoff_at")) for r in archive),horizons=groups)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--schedule",nargs="+",type=Path,required=True)
    parser.add_argument("--official",nargs="+",type=Path,required=True)
    parser.add_argument("--moneypuck",type=Path,required=True)
    parser.add_argument("--core-archive",type=Path)
    args=parser.parse_args()
    days,games=load_schedule(args.schedule)
    panel=combine_features(days,games,official_rows(args.official,games),moneypuck_rows(args.moneypuck,games))
    archived=archive_benchmark(json.loads(args.core_archive.read_bytes())) if args.core_archive else None
    result=dict(mode="retrospective_cross_season_previously_exposed",variants=VARIANTS,
                experiments=[experiment(panel,2024,2025),experiment(panel,2025,2026)],
                common_core_benchmark=archived,
                source_sha256={p.name:file_digest(p) for p in sorted([*args.schedule,*args.official,args.moneypuck,
                                                                     *([args.core_archive] if args.core_archive else [])])})
    print(json.dumps(result,indent=2,allow_nan=False))


if __name__=="__main__":
    main()
