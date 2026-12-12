"""Read-only publication freshness audit for existing public sports data exports."""
import argparse
import json
from collections import Counter
from pathlib import Path
from .planner import utc

def age_status(stamp,observed_at,limit):
    try: hours=(utc(observed_at)-utc(stamp)).total_seconds()/3600
    except (ValueError,TypeError): return {'status':'unverified_timestamp','age_hours':None}
    return {'status':'future_timestamp' if hours<0 else 'stale' if hours>limit else 'fresh','age_hours':round(hours,3)}

def audit_exports(lineups,starters,observations,observed_at):
    utc(observed_at)
    report={}; lineup_counts=Counter()
    for row in lineups.get('teams',{}).values():
        state=age_status(row.get('publishedAt'),observed_at,24)['status']
        lineup_counts[state]+=1
    report['lineups']={**age_status(lineups.get('fetchedAt'),observed_at,24),'teams':len(lineups.get('teams',{})), 'publication_status_counts':dict(lineup_counts)}
    report['starting_goalies']={**age_status(starters.get('updatedAt'),observed_at,12),'teams':len(starters.get('teams',{}))}
    report['rotowire_goalies']={**age_status(observations.get('updatedAt'),observed_at,12),'rows':len(observations.get('games',[]))}
    return {'mode':'read_only_feed_freshness','observed_at':observed_at,'feeds':report,'production_writes':False,'note':'Export freshness only; not proof of upstream failure, game coverage or validity.'}

def main():
    p=argparse.ArgumentParser(description=__doc__); p.add_argument('--root',type=Path,required=True); p.add_argument('--observed-at',required=True)
    args=p.parse_args(); docs=[json.loads((args.root/f).read_text()) for f in ('lineups.json','starting_goalies.json','rotowire_goalies.json')]
    print(json.dumps(audit_exports(*docs,args.observed_at),indent=2))

if __name__=='__main__': main()
