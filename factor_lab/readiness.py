"""Read-only descriptive readiness audit, not a statistical validation or forecast."""
import argparse
import json
import sqlite3
from collections import Counter
from contextlib import closing
from pathlib import Path
from .planner import digest,evaluate,utc
from .local_archive import record_key,evidence_hash,SCHEMA
from .registry import REGISTRY

def archive_rows(path):
    # SQLite read-only URI: cannot create or mutate the supplied archive.
    uri=Path(path).resolve().as_uri()+'?mode=ro'
    with closing(sqlite3.connect(uri,uri=True)) as db:
        if db.execute('SELECT format FROM metadata').fetchall()!=[(SCHEMA,)]: raise ValueError('unknown archive')
        rows=[]
        for key,ev,sha,payload in db.execute('SELECT id,evidence_sha,payload_sha,payload FROM records'):
            row=json.loads(payload)
            if record_key(row)!=key or evidence_hash(row)!=ev or digest(row)!=sha: raise ValueError('archive integrity mismatch')
            rows.append(row)
        return rows

def audit(rows):
    factors={}; statuses=Counter(); categories=Counter(); ignored=0
    for row in rows:
        if row['factor_id'] not in REGISTRY: ignored+=1
    for f,meta in REGISTRY.items():
        related=[r for r in rows if r['factor_id']==f and r['factor_version']==meta['factor_version']]
        valid=[r for r in related if r['quality_status']=='valid']
        counts={c:sum(r['data_category']==c for r in valid) for c in ('AUTHENTIC','RECONSTRUCTED','SIMULATED')}
        if meta['implementation']!='implemented': status='registered_only'
        elif counts['AUTHENTIC']: status='authentic_example_only'
        elif counts['RECONSTRUCTED']: status='reconstructed_example_only'
        elif counts['SIMULATED']: status='simulated_example_only'
        else: status='implemented_no_accepted_archive_evidence'
        statuses[status]+=1; categories.update(counts)
        factors[f]=dict(name=meta['name'],status=status,implementation=meta['implementation'],priority=meta['priority'],primary_source=meta['primary_source'],
            records=len(related),valid_by_category=counts,missing_reasons=dict(Counter(r['missing_reason'] for r in related if r['quality_status']=='missing')),
            distinct_reconstructed_games=len({r['game_id'] for r in valid if r['data_category']=='RECONSTRUCTED'}))
    return dict(mode='read_only_readiness',registered=len(REGISTRY),records=len(rows),ignored_unknown_factor=ignored,
        statuses=dict(statuses),valid_categories=dict(categories),factors=factors,statistical_validation=False)

def preview(games,sources,observed_at,code_sha):
    """Current observation only. Returns aggregate availability, never archive rows."""
    now=utc(observed_at); factors={f:Counter() for f in REGISTRY}; games_seen=0
    for game in games:
        if game['game_state'] not in {'FUT','PRE'} or game['schedule_state']!='OK' or utc(game['scheduled_start_at'])<=now or utc(game['observed_at'])>now: continue
        games_seen+=1
        for side,team in game['teams'].items():
            try: values=sources.collect(game,side,observed_at)
            except (ValueError,TypeError,KeyError,AttributeError): values={}
            # Diagnostic cutoff is current time, not one of the five scheduled windows.
            diagnostic=dict(game_id=game['game_id'],scheduled_start_at=game['scheduled_start_at'],as_of=observed_at,
                snapshot_id=digest(['diagnostic-only',game['game_id'],observed_at]),window_status='due')
            for f in REGISTRY:
                row=evaluate(diagnostic,f,team['team_id'],side,values.get(f),observed_at,'RECONSTRUCTED',code_sha)
                factors[f][row['missing_reason'] or 'available']+=1
    return dict(mode='observed_time_diagnostic_only',archive_eligible=False,statistical_validation=False,games=games_seen,
        team_sides=games_seen*2,factors={f:dict(c) for f,c in factors.items()})

def main():
    p=argparse.ArgumentParser(description=__doc__); p.add_argument('--archive',type=Path,required=True)
    args=p.parse_args(); print(json.dumps(audit(archive_rows(args.archive)),indent=2,ensure_ascii=False))

if __name__=='__main__': main()
