"""Descriptive 5v5 metrics from independently reviewed game-level exports.

No live source downloads; complete club schedule and explicit provenance required.
"""
import math
from .planner import utc,digest

FACTORS=('xg_5v5','corsi','fenwick','xg_long','xg_short','high_danger','finishing','special_xg')
FIELDS=('ice_seconds','xgf','xga','corsi_for','corsi_against','fenwick_for','fenwick_against','high_danger_for','goals_for')

class AdvancedTeam:
    def __init__(self,export):
        self.payload=export['manifest']; self.sha=export['manifest_sha256']
        if digest(self.payload)!=self.sha: raise ValueError('manifest checksum mismatch')
        p=self.payload
        if p['review_status']!='complete_game_level_reconciliation' or p['situation']!='5on5' or p['game_type']!=2: raise ValueError('unreviewed or wrong situation')
        self.observed=p['observed_at']; self.coverage=p['coverage_end_at']; self.reviewed=p['reviewed_at']
        if not utc(self.coverage)<=utc(self.observed)<=utc(self.reviewed): raise ValueError('invalid provenance chronology')
        if not isinstance(p['source_url'],str) or not p['source_url'].startswith('https://') or not p.get('license'): raise ValueError('missing source provenance')
        self.rows={}
        for r in p['games']:
            if type(r['game_id']) is not int or r['game_id'] in self.rows or r['status']!='final': raise ValueError('duplicate or nonfinal game')
            if not utc(r['completed_at'])<=utc(r['observed_at'])<=utc(self.observed) or utc(r['completed_at'])>utc(self.coverage): raise ValueError('future row')
            if any(type(r[k]) not in (int,float) or not math.isfinite(r[k]) or r[k]<0 for k in FIELDS): raise ValueError('invalid metric')
            if not 0<r['ice_seconds']<=3900 or r['fenwick_for']>r['corsi_for'] or r['fenwick_against']>r['corsi_against'] or r['high_danger_for']>r['fenwick_for'] or r['goals_for']>r['fenwick_for']: raise ValueError('inconsistent metric')
            if 'special_teams' in r:
                special=r['special_teams']
                for situation in ('pp','pk'):
                    s=special[situation]
                    if any(type(s[k]) not in (int,float) or not math.isfinite(s[k]) or s[k]<0 for k in ('ice_seconds','xgf','xga')) or s['ice_seconds']>3900 or (s['ice_seconds']==0 and (s['xgf'] or s['xga'])): raise ValueError('invalid special teams metrics')
                if r['ice_seconds']+sum(special[k]['ice_seconds'] for k in ('pp','pk'))>3900: raise ValueError('overlapping situation minutes')
            self.rows[r['game_id']]=r
        if not 1<=len(self.rows)<=84: raise ValueError('invalid manifest length')

    def collect(self,game,side,cutoff,form):
        def missing(reason): return {f:{'source':'moneypuck','rejection':reason} for f in FACTORS}
        p=self.payload; team=game['teams'][side]['team_id']
        if utc(self.reviewed)>utc(cutoff): return missing('future_information')
        if not form or form.team_id!=team or p['team_id']!=team or p['season_id']!=game.get('season_id') or form.season!=p['season_id']: return missing('coverage_unverified')
        if utc(form.observed_at)>utc(cutoff): return missing('future_information')
        target=form.games.get(game['game_id'])
        if not target or target['gameState'] not in {'FUT','PRE'} or target['gameScheduleState']!='OK' or utc(target['startTimeUTC'])!=utc(game['scheduled_start_at']): return missing('schedule_target_unverified')
        if utc(cutoff)>=utc(target['startTimeUTC']): return missing('future_information')
        previous=sorted((r for r in form.games.values() if utc(r['startTimeUTC'])<utc(target['startTimeUTC'])),key=lambda r:utc(r['startTimeUTC']))
        if not previous or any(r['gameState'] not in {'OFF','FINAL'} or r['gameScheduleState']!='OK' for r in previous): return missing('coverage_unverified')
        if set(self.rows)!={r['id'] for r in previous}: return missing('coverage_unverified')
        if any(utc(self.rows[r['id']]['completed_at'])<=utc(r['startTimeUTC']) for r in previous): return missing('coverage_unverified')
        rows=[self.rows[r['id']] for r in previous]
        def xg(rs):
            t=sum(r['ice_seconds'] for r in rs); return {'xgf':3600*sum(r['xgf'] for r in rs)/t,'xga':3600*sum(r['xga'] for r in rs)/t}
        def fraction(a,b):
            x=sum(r[a] for r in rows); y=sum(r[b] for r in rows); return x/(x+y) if x+y else None
        values={'xg_5v5':xg(rows),'corsi':fraction('corsi_for','corsi_against'),'fenwick':fraction('fenwick_for','fenwick_against'),
            'xg_long':xg(rows[-20:]) if len(rows)>=20 else None,'xg_short':xg(rows[-5:]) if len(rows)>=5 else None,
            'high_danger':sum(r['high_danger_for'] for r in rows),'finishing':sum(r['goals_for']-r['xgf'] for r in rows)}
        values['special_xg']=None
        if all('special_teams' in r for r in rows):
            pp=[r['special_teams']['pp'] for r in rows]; pk=[r['special_teams']['pk'] for r in rows]
            if sum(r['ice_seconds'] for r in pp)>0 and sum(r['ice_seconds'] for r in pk)>0:
                values['special_xg']={'pp':xg(pp),'pk':xg(pk)}
        common=dict(source='moneypuck',source_observed_at=max((self.reviewed,form.observed_at),key=utc),source_published_at=None,
            coverage_end_at=self.coverage,source_sha256=digest([self.sha,previous,form.observed_at]))
        return {f:dict(common,value=v) if v is not None else {'source':'moneypuck','rejection':'coverage_unverified'} for f,v in values.items()}
