"""Read-only import of reviewed historical ratings, no rating engine or forecasts."""
import math
from .planner import utc,digest

class HistoricalRatings:
    def __init__(self,exports):
        self.rows={}
        if not isinstance(exports,list) or len(exports)>5000: raise ValueError('invalid rating bundle')
        for item in exports:
            p=item['manifest']; sha=item['manifest_sha256']
            if digest(p)!=sha or p['review_status']!='reviewed_historical_rating': raise ValueError('invalid rating manifest')
            if not utc(p['coverage_end_at'])<=utc(p['published_at'])<=utc(p['observed_at'])<=utc(p['reviewed_at'])<utc(p['scheduled_start_at']): raise ValueError('invalid rating chronology')
            if not isinstance(p['source_url'],str) or not p['source_url'].startswith('https://') or not p.get('license') or not p.get('methodology_id'): raise ValueError('missing methodology or provenance')
            if any(type(p[k]) is not int or p[k]<=0 for k in ('game_id','team_id','season_id')): raise ValueError('invalid rating identity')
            if type(p['rating']) not in (int,float) or not math.isfinite(p['rating']): raise ValueError('invalid rating')
            key=(p['game_id'],p['team_id'])
            if key in self.rows: raise ValueError('duplicate rating evidence')
            self.rows[key]=(p,sha)

    def collect(self,game,side,cutoff,form):
        def missing(reason): return {'source':'archive','rejection':reason}
        result={f:missing('source_unavailable') for f in ('elo','opponent_strength')}; team=game['teams'][side]['team_id']
        entry=self.rows.get((game['game_id'],team))
        if not entry: return result
        p,sha=entry
        if utc(p['reviewed_at'])>utc(cutoff): return {f:missing('future_information') for f in result}
        if game.get('game_state') not in {'FUT','PRE'} or game['schedule_state']!='OK' or p['season_id']!=game.get('season_id') or utc(p['scheduled_start_at'])!=utc(game['scheduled_start_at']) or utc(cutoff)>=utc(game['scheduled_start_at']): return {f:missing('schedule_target_unverified') for f in result}
        if (utc(cutoff)-utc(p['published_at'])).total_seconds()>48*3600: return {f:missing('coverage_unverified') for f in result}
        common=dict(source='archive',source_observed_at=p['reviewed_at'],source_published_at=p['published_at'],coverage_end_at=p['coverage_end_at'],source_sha256=sha)
        result['elo']=dict(common,value=p['rating'])
        if not form or form.team_id!=team or form.season!=p['season_id'] or utc(form.observed_at)>utc(cutoff): return result
        target=form.games.get(game['game_id'])
        if not target or target['gameState'] not in {'FUT','PRE'} or target['gameScheduleState']!='OK' or utc(target['startTimeUTC'])!=utc(game['scheduled_start_at']): return result
        prior=sorted((g for g in form.games.values() if utc(g['startTimeUTC'])<utc(target['startTimeUTC'])),key=lambda g:utc(g['startTimeUTC']),reverse=True)[:5]
        if len(prior)!=5: return result
        samples=[]
        for g in prior:
            if g['gameState'] not in {'OFF','FINAL'} or g['gameScheduleState']!='OK': return result
            other=g['awayTeam']['id'] if g['homeTeam']['id']==team else g['homeTeam']['id']
            item=self.rows.get((g['id'],other))
            if not item: return result
            r,h=item
            if r['season_id']!=p['season_id'] or r['methodology_id']!=p['methodology_id'] or utc(r['scheduled_start_at'])!=utc(g['startTimeUTC']) or utc(r['reviewed_at'])>utc(cutoff): return result
            if (utc(g['startTimeUTC'])-utc(r['published_at'])).total_seconds()>48*3600: return result
            samples.append((r,h))
        result['opponent_strength']=dict(common,value=sum(r['rating'] for r,h in samples)/5,source_observed_at=max((p['reviewed_at'],form.observed_at,*[r['reviewed_at'] for r,h in samples]),key=utc),source_sha256=digest([sha,[h for r,h in samples],prior,form.observed_at]))
        return result
