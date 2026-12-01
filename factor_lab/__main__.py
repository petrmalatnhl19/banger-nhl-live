"""Manual dry-run: stdout/local report only, no secrets or production writes."""
import argparse
import json
import subprocess
from collections import Counter
from datetime import timedelta
from pathlib import Path
from .planner import plan, evaluate, RecordSet, utc, iso
from .registry import REGISTRY, IMPLEMENTED
from .sources import Sources, fetch_schedule, normalize_schedule, now

def run(games, sources, captured_at, code_sha, category='RECONSTRUCTED'):
    records=RecordSet(); snapshots=[]; errors=Counter()
    revisions={}
    for game in games:
        revisions.setdefault(game['game_id'],set()).add(game['scheduled_start_at'])
    for game in games:
        if len(revisions[game['game_id']])>1:
            errors['schedule_revision_conflict']+=1
            continue
        for snapshot in plan(game,captured_at):
            snapshots.append(snapshot)
            for side,team in game['teams'].items():
                try: values=sources.collect(game,side,snapshot['as_of'])
                except (KeyError,ValueError,TypeError,AttributeError):
                    errors['invalid_source_contract']+=1; values={}
                for factor in REGISTRY:
                    records.add(evaluate(snapshot,factor,team['team_id'],side,values.get(factor),captured_at,category,code_sha))
    rows=list(records.records.values()); valid=[r for r in rows if r['quality_status']=='valid']
    by_snapshot={}
    for s in snapshots:
        selected=[r for r in rows if r['snapshot_id']==s['snapshot_id']]
        available=sum(r['quality_status']=='valid' for r in selected)
        by_snapshot[s['snapshot_id']]={**s,'available':available,'expected':len(selected),
            'completeness':available/len(selected) if selected else 0}
    return dict(mode='read_only',production_writes=False,category=category,registered=len(REGISTRY),
        implemented=len(IMPLEMENTED),available=len(valid),missing=len(rows)-len(valid),
        available_factors=len({r['factor_id'] for r in valid}),missing_factors=len(REGISTRY)-len({r['factor_id'] for r in valid}),
        categories=dict(Counter(r['data_category'] for r in valid)),
        reasons=dict(Counter(r['missing_reason'] for r in rows if r['missing_reason'])),
        window_states=dict(Counter(s['window_status'] for s in by_snapshot.values())),
        source_quality={source:dict(Counter(r['quality_status'] for r in rows if r['source']==source)) for source in sorted({r['source'] for r in rows if r['source']})},
        source_errors={**sources.errors,**errors},duplicates=records.duplicates,conflicts=records.conflicts,
        schedule_conflicts=[gid for gid,starts in revisions.items() if len(starts)>1],
        snapshots=list(by_snapshot.values()),records=rows)

def markdown(report):
    lines=['# FACTOR LAB 01 — read-only dry-run','',f"Kategorie: {report['category']}",
        f"Registry: {report['registered']}; implemented: {report['implemented']}; available values: {report['available']}; missing: {report['missing']}",
        f"Duplicates: {report['duplicates']}; conflicts: {report['conflicts']}",'','## Missing reasons','']
    lines.extend(f'- {reason}: {count}' for reason,count in sorted(report['reasons'].items()))
    lines.extend(['','## Windows','', '| Game | Offset min | State | Available | Expected |','|---|---:|---|---:|---:|'])
    lines.extend(f"| {s['game_id']} | {s['window_minutes']} | {s['window_status']} | {s['available']} | {s['expected']} |" for s in report['snapshots'])
    return '\n'.join(lines)+'\n'

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--date',required=True); p.add_argument('--archive',type=Path)
    p.add_argument('--schedule-file',type=Path,help='Existing NHL API response, never treated as authentic')
    p.add_argument('--schedule-observed-at',help='Actual documented receipt time in UTC, required for file')
    p.add_argument('--output',type=Path,required=True); p.add_argument('--limit',type=int,default=5)
    args=p.parse_args()
    if not 1<=args.limit<=30: p.error('limit must be 1..30')
    root=Path(__file__).resolve().parents[1]
    archive=json.loads(args.archive.read_text()) if args.archive else None
    if args.schedule_file:
        if not args.schedule_observed_at: p.error('schedule file requires documented observation timestamp')
        games=normalize_schedule(json.loads(args.schedule_file.read_text()),args.schedule_observed_at)[:args.limit]
    else:
        try: games=fetch_schedule(args.date)[:args.limit]
        except (OSError,ValueError,KeyError) as exc: p.error('NHL schedule unavailable: '+type(exc).__name__)
    code_sha=subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip()
    report=run(games,Sources(root,archive),now(),code_sha)
    args.output.mkdir(parents=True,exist_ok=True)
    (args.output/'report.json').write_text(json.dumps(report,indent=2,ensure_ascii=False,allow_nan=False))
    (args.output/'report.md').write_text(markdown(report))
    print(markdown(report))

if __name__=='__main__': main()
