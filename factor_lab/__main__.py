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
from .schedule_intelligence import ScheduleHistory
from .venue_intelligence import VenueCatalog
from .goalie_workload import GoalieWorkload
from .team_intelligence import TeamStandings, TeamSummary, TeamForm, TeamEvents
from .team_advanced import AdvancedTeam
from .lineup_intelligence import LineupEvidence
from .player_intelligence import PlayerHistory
from .context_intelligence import ContextEvidence
from .historical_ratings import HistoricalRatings
from .local_archive import LocalArchive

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
    factor_quality={}
    for factor,meta in REGISTRY.items():
        selected=[r for r in rows if r['factor_id']==factor]
        accepted=[r for r in selected if r['quality_status']=='valid']
        ages=[r['age_hours'] for r in accepted if r['age_hours'] is not None]
        factor_quality[factor]={'implementation':meta['implementation'],'priority':meta['priority'],
            'expected':len(selected),'valid':len(accepted),'missing':len(selected)-len(accepted),
            'completeness':len(accepted)/len(selected) if selected else 0,
            'max_valid_age_hours':max(ages) if ages else None,
            'reasons':dict(Counter(r['missing_reason'] for r in selected if r['missing_reason']))}
    return dict(mode='read_only',production_writes=False,category=category,registered=len(REGISTRY),
        implemented=len(IMPLEMENTED),available=len(valid),missing=len(rows)-len(valid),
        available_factors=len({r['factor_id'] for r in valid}),missing_factors=len(REGISTRY)-len({r['factor_id'] for r in valid}),
        categories={c:sum(r['data_category']==c for r in valid) for c in ('AUTHENTIC','RECONSTRUCTED','SIMULATED')},
        factor_quality=factor_quality,archive_source_quality=sources.archive_source.diagnostics,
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
    lines.extend(['','## Archive source quality','','| Export | Status | Valid | Rejected | Value gate |','|---|---|---:|---:|---|'])
    lines.extend(f"| {name} | {d['status']} | {d['valid']} | {d['rejected']} | {d.get('value_gate','—')} |" for name,d in report['archive_source_quality'].items())
    lines.extend(['','## Factor quality','','| Factor | Implementation | Valid | Expected |','|---|---|---:|---:|'])
    lines.extend(f"| {name} | {d['implementation']} | {d['valid']} | {d['expected']} |" for name,d in report['factor_quality'].items())
    lines.extend(['','## Windows','', '| Game | Offset min | State | Available | Expected |','|---|---:|---|---:|---:|'])
    lines.extend(f"| {s['game_id']} | {s['window_minutes']} | {s['window_status']} | {s['available']} | {s['expected']} |" for s in report['snapshots'])
    return '\n'.join(lines)+'\n'

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--date',required=True); p.add_argument('--archive',type=Path)
    p.add_argument('--schedule-file',type=Path,help='Existing NHL API response, never treated as authentic')
    p.add_argument('--schedule-observed-at',help='Actual documented receipt time in UTC, required for file')
    p.add_argument('--history-file',type=Path,help='Complete official NHL slate response with prior days')
    p.add_argument('--history-observed-at',help='Documented actual UTC receipt time of history response')
    p.add_argument('--venue-catalog',type=Path,help='Optional independently reviewed, licensed venue coordinates')
    p.add_argument('--goalie-finals',type=Path,help='Existing official final goalie audit export')
    p.add_argument('--goalie-finals-observed-at',help='Documented UTC receipt/completion time of final export')
    p.add_argument('--standings-file',type=Path,help='Existing official NHL standings response')
    p.add_argument('--standings-observed-at',help='Documented UTC receipt time')
    p.add_argument('--team-summary-file',type=Path,help='Official regular-season team summary response')
    p.add_argument('--team-summary-observed-at')
    p.add_argument('--club-form-file',type=Path,help='JSON bundle of club schedules with team_id and observed_at')
    p.add_argument('--advanced-team-file',type=Path,help='Reviewed game-level 5v5 manifests, local only')
    p.add_argument('--team-events-file',type=Path,help='Official realtime, penalties and powerplay responses with observed_at')
    p.add_argument('--lineup-evidence-file',type=Path,help='Reviewed game-specific projection manifests, local only')
    p.add_argument('--player-history-file',type=Path,help='Reviewed game-level player and shared-unit manifests, local only')
    p.add_argument('--context-file',type=Path,help='Reviewed game-specific coach and elevation evidence')
    p.add_argument('--historical-ratings-file',type=Path,help='Reviewed historical rating observations, local only')
    p.add_argument('--local-archive',type=Path,help='Explicit opt-in local SQLite research archive; no authentic capture')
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
    if args.history_file and not args.history_observed_at: p.error('history file requires documented observation timestamp')
    catalog=VenueCatalog(json.loads(args.venue_catalog.read_text())) if args.venue_catalog else None
    history=ScheduleHistory(json.loads(args.history_file.read_text()),args.history_observed_at,catalog) if args.history_file else None
    if args.goalie_finals and not args.goalie_finals_observed_at: p.error('goalie finals require documented observation timestamp')
    workload=GoalieWorkload(json.loads(args.goalie_finals.read_text()),args.goalie_finals_observed_at) if args.goalie_finals else None
    if args.standings_file and not args.standings_observed_at: p.error('standings require observed timestamp')
    standings=TeamStandings(json.loads(args.standings_file.read_text()),args.standings_observed_at) if args.standings_file else None
    if args.team_summary_file and not args.team_summary_observed_at: p.error('team summary requires observed timestamp')
    summary=TeamSummary(json.loads(args.team_summary_file.read_text()),args.team_summary_observed_at) if args.team_summary_file else None
    forms={}
    if args.club_form_file:
        for row in json.loads(args.club_form_file.read_text()):
            if row['team_id'] in forms: p.error('duplicate club form')
            forms[row['team_id']]=TeamForm(row['payload'],row['observed_at'],row['team_id'])
    advanced={}
    if args.advanced_team_file:
        for row in json.loads(args.advanced_team_file.read_text()):
            adapter=AdvancedTeam(row); team=adapter.payload['team_id']
            if team in advanced: p.error('duplicate advanced team')
            advanced[team]=adapter
    event_bundle=json.loads(args.team_events_file.read_text()) if args.team_events_file else None
    events=TeamEvents(event_bundle['realtime'],event_bundle['penalties'],event_bundle['powerplay'],event_bundle['observed_at']) if event_bundle else None
    lineup=LineupEvidence(json.loads(args.lineup_evidence_file.read_text())) if args.lineup_evidence_file else None
    player_history={}
    if args.player_history_file:
        for row in json.loads(args.player_history_file.read_text()):
            adapter=PlayerHistory(row); team=adapter.payload['team_id']
            if team in player_history: p.error('duplicate player history')
            player_history[team]=adapter
    context=ContextEvidence(json.loads(args.context_file.read_text())) if args.context_file else None
    ratings=HistoricalRatings(json.loads(args.historical_ratings_file.read_text())) if args.historical_ratings_file else None
    report=run(games,Sources(root,archive,history,workload,standings,summary,forms,advanced,events,lineup,player_history,context,ratings),now(),code_sha)
    if args.local_archive:
        eligible={s['snapshot_id'] for s in report['snapshots'] if s['window_status']=='missed'}
        rows=[r for r in report['records'] if r['snapshot_id'] in eligible]
        if report['conflicts'] or report['schedule_conflicts']: p.error('conflicting dry-run; archive skipped')
        store=LocalArchive(args.local_archive)
        try: report['local_archive']=store.append(rows)
        finally: store.close()
    args.output.mkdir(parents=True,exist_ok=True)
    (args.output/'report.json').write_text(json.dumps(report,indent=2,ensure_ascii=False,allow_nan=False))
    (args.output/'report.md').write_text(markdown(report))
    print(markdown(report))

if __name__=='__main__': main()
