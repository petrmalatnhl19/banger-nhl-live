"""Read-only descriptive archive quality; no outcomes, forecasting or model calibration."""
import argparse
import json
import math
import statistics
from collections import Counter,defaultdict
from pathlib import Path
from .planner import utc,valid_value
from .readiness import archive_rows
from .registry import REGISTRY

MIN_GAMES=30
CATEGORIES=('AUTHENTIC','RECONSTRUCTED','SIMULATED')

def summarize(rows):
    groups=defaultdict(list); excluded=Counter()
    for r in rows:
        f=r.get('factor_id'); meta=REGISTRY.get(f)
        if not meta or r.get('factor_version')!=meta['factor_version']:
            excluded['unknown_or_other_factor_version']+=1; continue
        if r.get('data_category') not in CATEGORIES: excluded['unknown_category']+=1; continue
        if (utc(r['scheduled_start_at'])-utc(r['as_of'])).total_seconds()!=3600:
            excluded['not_reference_window']+=1; continue
        groups[f,r['data_category']].append(r)
    result={}
    for f,meta in REGISTRY.items():
        result[f]={}
        for category in CATEGORIES:
            cohort=groups[f,category]; unique={}; conflicts=set()
            for r in cohort:
                # Do not inflate the sample when a game-side appears in multiple runs or registries.
                key=(r['game_id'],r['side'])
                if key in unique:
                    a=unique[key]
                    fields=('value','unit','quality_status','missing_reason','source_sha256','as_of','team_id')
                    if any(a.get(k)!=r.get(k) for k in fields): conflicts.add(key)
                else: unique[key]=r
            sample=[r for k,r in unique.items() if k not in conflicts]
            good=[r for r in sample if r['quality_status']=='valid' and r['unit']==meta['unit'] and valid_value(meta,r['value'])]
            games=len({r['game_id'] for r in good}); total=len(unique)
            counts=Counter(r['missing_reason'] or 'invalid_contract' for r in sample if r not in good)
            if conflicts: counts['conflicting_game_side']=len(conflicts)
            detail=dict(expected_game_sides=total,valid_game_sides=len(good),distinct_valid_games=games,
                completeness=len(good)/total if total else None,missing_reasons=dict(counts),duplicate_rows=len(cohort)-total,
                descriptive_status='insufficient_sample' if games<MIN_GAMES else 'descriptive_only',distribution=None)
            if games>=MIN_GAMES and meta['data_type']=='number':
                values=[r['value'] for r in good if math.isfinite(r['value'])]
                detail['distribution']=dict(min=min(values),max=max(values),median=statistics.median(values),mean=statistics.fmean(values),sample_stdev=statistics.stdev(values))
            elif games>=MIN_GAMES and meta['data_type']=='boolean':
                detail['distribution']={'true_count':sum(r['value'] for r in good),'false_count':sum(not r['value'] for r in good)}
            result[f][category]=detail
    return dict(mode='descriptive_data_quality_only',reference_window_minutes=60,minimum_distinct_games=MIN_GAMES,
        registered_factors=len(REGISTRY),input_records=len(rows),excluded=dict(excluded),factors=result,
        statistical_prediction_validation=False,production_ready=False)

def main():
    p=argparse.ArgumentParser(description=__doc__); p.add_argument('--archive',type=Path,required=True)
    args=p.parse_args(); print(json.dumps(summarize(archive_rows(args.archive)),indent=2,ensure_ascii=False,allow_nan=False))

if __name__=='__main__': main()
