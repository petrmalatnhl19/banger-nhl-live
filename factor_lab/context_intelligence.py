"""Reviewed descriptive coaching and venue context; no inferred changes or elevations."""
import math
from .planner import utc,digest

class ContextEvidence:
    def __init__(self,exports):
        self.rows={}
        if not isinstance(exports,list) or len(exports)>5000: raise ValueError('invalid context bundle')
        for item in exports:
            p=item['manifest']; sha=item['manifest_sha256']
            if digest(p)!=sha or p['review_status']!='reviewed_game_context': raise ValueError('invalid context manifest')
            if not utc(p['observed_at'])<=utc(p['reviewed_at'])<utc(p['scheduled_start_at']): raise ValueError('invalid context chronology')
            if not isinstance(p['source_url'],str) or not p['source_url'].startswith('https://') or not p.get('license'): raise ValueError('missing provenance')
            if type(p['game_id']) is not int or p['game_id']<=0 or type(p['team_id']) is not int or p['team_id']<=0: raise ValueError('invalid identity')
            kind=p['kind']
            if kind=='coach_change':
                if not all(isinstance(p.get(k),str) and p[k].strip() for k in ('current_coach_id','previous_coach_id')) or not utc(p['previous_observed_at'])<=utc(p['observed_at']): raise ValueError('invalid coaching evidence')
                if type(p['previous_game_id']) is not int or p['previous_game_id']<=0 or p['previous_game_id']==p['game_id']: raise ValueError('invalid prior game')
            elif kind=='altitude':
                a=p['elevation_m']
                if type(a) not in (int,float) or not math.isfinite(a) or not 0<=a<=5000 or not p.get('venue') or not p.get('zone') or p.get('datum')!='mean_sea_level': raise ValueError('invalid elevation')
            else: raise ValueError('unknown context kind')
            key=(p['game_id'],p['team_id'],kind)
            if key in self.rows: raise ValueError('duplicate context')
            self.rows[key]=(p,sha)

    def collect(self,game,side,cutoff,form=None,history=None):
        result={}; team=game['teams'][side]['team_id']
        for kind,source in (('coach_change','nhl_com'),('altitude','venue_catalog')):
            def missing(reason): return {'source':source,'rejection':reason}
            entry=self.rows.get((game['game_id'],team,kind))
            if not entry: result[kind]=missing('source_unavailable'); continue
            p,sha=entry
            if utc(p['reviewed_at'])>utc(cutoff): result[kind]=missing('future_information'); continue
            if game.get('game_state') not in {'FUT','PRE'} or game['schedule_state']!='OK' or utc(p['scheduled_start_at'])!=utc(game['scheduled_start_at']) or utc(cutoff)>=utc(game['scheduled_start_at']): result[kind]=missing('schedule_target_unverified'); continue
            if kind=='coach_change':
                if not form or form.team_id!=team or form.season!=game.get('season_id') or utc(form.observed_at)>utc(cutoff): result[kind]=missing('coverage_unverified'); continue
                target=form.games.get(game['game_id'])
                if not target or target['gameState'] not in {'FUT','PRE'} or target['gameScheduleState']!='OK' or utc(target['startTimeUTC'])!=utc(game['scheduled_start_at']): result[kind]=missing('schedule_target_unverified'); continue
                prior=sorted((g for g in form.games.values() if utc(g['startTimeUTC'])<utc(game['scheduled_start_at'])),key=lambda g:utc(g['startTimeUTC']),reverse=True)
                if not prior or prior[0]['id']!=p['previous_game_id'] or prior[0]['gameState'] not in {'OFF','FINAL'} or prior[0]['gameScheduleState']!='OK' or utc(p['previous_observed_at'])>=utc(prior[0]['startTimeUTC']): result[kind]=missing('coverage_unverified'); continue
                value=p['current_coach_id']!=p['previous_coach_id']; extra=form.observed_at
            else:
                target=history.by_id.get(game['game_id']) if history else None
                if not target or utc(history.observed_at)>utc(cutoff) or target['state'] not in {'FUT','PRE'} or target['schedule_state']!='OK' or target['teams']!=tuple(game['teams'][s]['team_id'] for s in ('home','away')) or utc(target['start'])!=utc(game['scheduled_start_at']) or target['venue']!=p['venue'] or target['zone']!=p['zone']: result[kind]=missing('coverage_unverified'); continue
                value=p['elevation_m']; extra=history.observed_at
            result[kind]=dict(value=value,source=source,source_observed_at=max((p['reviewed_at'],extra),key=utc),source_published_at=None,source_sha256=digest([sha,extra]))
        return result
