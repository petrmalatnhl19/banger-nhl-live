"""Read-only official NHL standings snapshot adapter for descriptive team totals."""
from .planner import utc,digest
import math

FACTORS=('season_gf','season_ga')

class TeamStandings:
    def __init__(self,payload,observed_at):
        self.observed_at=observed_at; self.snapshot_at=payload['standingsDateTimeUtc']
        if utc(self.snapshot_at)>utc(observed_at): raise ValueError('future standings timestamp')
        self.rows={}
        for r in payload['standings']:
            code=r['teamAbbrev']['default']; season=r['seasonId']
            if not isinstance(code,str) or not code.isalpha() or not 2<=len(code)<=3 or type(season) is not int or r['gameTypeId']!=2: raise ValueError('invalid standings identity')
            if (code,season) in self.rows: raise ValueError('duplicate standings team')
            if any(type(r[k]) is not int or r[k]<0 for k in ('gamesPlayed','goalFor','goalAgainst')): raise ValueError('invalid goals or games')
            if r['gamesPlayed']==0 and (r['goalFor'] or r['goalAgainst']): raise ValueError('goals without games')
            self.rows[code,season]=r
        if len(self.rows)!=32 or len({season for _,season in self.rows})!=1: raise ValueError('incomplete NHL standings snapshot')

    def collect(self,game,side,cutoff):
        def missing(reason): return {f:{'source':'nhl','rejection':reason} for f in FACTORS}
        if utc(self.observed_at)>utc(cutoff): return missing('future_information')
        if game.get('game_state') not in {'FUT','PRE'} or game.get('schedule_state')!='OK' or utc(self.observed_at)>=utc(game['scheduled_start_at']): return missing('schedule_target_unverified')
        r=self.rows.get((game['teams'][side]['code'],game.get('season_id')))
        if r is None: return missing('source_unavailable')
        common=dict(source='nhl',source_observed_at=self.observed_at,source_published_at=None,
            coverage_end_at=self.snapshot_at,source_sha256=digest({'row':r,'snapshot_at':self.snapshot_at,'observed_at':self.observed_at}))
        return {f:dict(common,value=r[k]) for f,k in zip(FACTORS,('goalFor','goalAgainst'))}

class TeamSummary:
    """Official regular-season team summary, explicitly observed before cutoff."""
    factors=('special_teams','shots','faceoffs')
    def __init__(self,payload,observed_at):
        self.observed_at=observed_at; utc(observed_at); self.rows={}
        if payload['total']!=32 or len(payload['data'])!=32: raise ValueError('incomplete summary')
        for r in payload['data']:
            key=(r['teamId'],r['seasonId'])
            if any(type(x) is not int or x<=0 for x in key) or key in self.rows: raise ValueError('invalid team summary identity')
            if type(r['gamesPlayed']) is not int or r['gamesPlayed']<=0: raise ValueError('invalid games played')
            self.rows[key]=r
        if len({s for _,s in self.rows})!=1: raise ValueError('mixed seasons')
    def collect(self,game,side,cutoff):
        def missing(reason): return {f:{'source':'nhl','rejection':reason} for f in self.factors}
        if utc(self.observed_at)>utc(cutoff): return missing('future_information')
        if game.get('game_state') not in {'FUT','PRE'} or game.get('schedule_state')!='OK' or utc(self.observed_at)>=utc(game['scheduled_start_at']): return missing('schedule_target_unverified')
        r=self.rows.get((game['teams'][side]['team_id'],game.get('season_id')))
        if not r: return missing('source_unavailable')
        common=dict(source='nhl',source_observed_at=self.observed_at,source_published_at=None,coverage_end_at=self.observed_at,source_sha256=digest([r,self.observed_at]))
        def number(k,maximum=None):
            x=r.get(k); return x if type(x) in (int,float) and math.isfinite(x) and x>=0 and (maximum is None or x<=maximum) else None
        pp,pk=number('powerPlayPct',1),number('penaltyKillPct',1)
        values={'special_teams':{'pp':pp,'pk':pk} if pp is not None and pk is not None else None,'shots':number('shotsForPerGame'),'faceoffs':number('faceoffWinPct',1)}
        return {f:dict(common,value=v) if v is not None else {'source':'nhl','rejection':'invalid_value'} for f,v in values.items()}

class TeamForm:
    """Exact last five regular-season results from complete club schedule."""
    def __init__(self,payload,observed_at,team_id):
        self.observed_at=observed_at; self.team_id=team_id; utc(observed_at)
        self.season=payload['currentSeason']; self.games={}
        for g in payload['games']:
            if g.get('gameType')!=2: continue
            if g['season']!=self.season or g['id'] in self.games or team_id not in {g['homeTeam']['id'],g['awayTeam']['id']}: raise ValueError('invalid club schedule')
            utc(g['startTimeUTC']); self.games[g['id']]=g
        # 2026/27 is an expanded 84-game season. Do not silently assume 82.
        expected={20252026:82,20262027:84}.get(self.season)
        if expected is None or len(self.games)!=expected: raise ValueError('incomplete or unsupported regular season schedule')
    def collect(self,game,side,cutoff):
        def missing(reason): return {'source':'nhl','rejection':reason}
        if utc(self.observed_at)>utc(cutoff): return missing('future_information')
        target=self.games.get(game['game_id'])
        if not target or target['season']!=game.get('season_id') or self.team_id!=game['teams'][side]['team_id'] or target['gameState'] not in {'FUT','PRE'} or target['gameScheduleState']!='OK' or utc(target['startTimeUTC'])!=utc(game['scheduled_start_at']) or utc(self.observed_at)>=utc(target['startTimeUTC']): return missing('schedule_target_unverified')
        previous=sorted((g for g in self.games.values() if utc(g['startTimeUTC'])<utc(target['startTimeUTC'])),key=lambda g:utc(g['startTimeUTC']),reverse=True)[:5]
        if len(previous)!=5: return missing('schedule_history_incomplete')
        points=0
        for g in previous:
            if g['gameState'] not in {'OFF','FINAL'} or g['gameScheduleState']!='OK' or utc(g['startTimeUTC'])>=utc(self.observed_at): return missing('schedule_history_incomplete')
            a,b=g['homeTeam'],g['awayTeam']; ours,theirs=(a,b) if a['id']==self.team_id else (b,a)
            x,y=ours.get('score'),theirs.get('score'); period=g.get('gameOutcome',{}).get('lastPeriodType')
            if type(x) is not int or type(y) is not int or min(x,y)<0 or x==y or period not in {'REG','OT','SO'}: return missing('invalid_value')
            points+=2 if x>y else int(period in {'OT','SO'})
        return dict(value=points/10,source='nhl',source_observed_at=self.observed_at,source_published_at=None,coverage_end_at=self.observed_at,source_sha256=digest([previous,self.observed_at]))

    def head_to_head(self,game,side,cutoff):
        """Describe prior meetings in this regular season, not a forecast."""
        def missing(reason): return {'source':'nhl','rejection':reason}
        if utc(self.observed_at)>utc(cutoff): return missing('future_information')
        target=self.games.get(game['game_id']); opponent=game['teams']['away' if side=='home' else 'home']['team_id']
        if not target or self.team_id!=game['teams'][side]['team_id'] or self.season!=game.get('season_id') or game.get('game_state') not in {'FUT','PRE'} or game['schedule_state']!='OK' or target['gameState'] not in {'FUT','PRE'} or target['gameScheduleState']!='OK' or utc(target['startTimeUTC'])!=utc(game['scheduled_start_at']) or utc(cutoff)>=utc(target['startTimeUTC']) or {target['homeTeam']['id'],target['awayTeam']['id']}!={self.team_id,opponent}: return missing('schedule_target_unverified')
        prior=sorted((g for g in self.games.values() if utc(g['startTimeUTC'])<utc(target['startTimeUTC']) and opponent in {g['homeTeam']['id'],g['awayTeam']['id']}),key=lambda g:utc(g['startTimeUTC']))
        if not prior: return missing('source_unavailable')
        results=[]
        for g in prior:
            if g['gameState'] not in {'OFF','FINAL'} or g['gameScheduleState']!='OK' or utc(g['startTimeUTC'])>=utc(self.observed_at): return missing('schedule_history_incomplete')
            a,b=g['homeTeam'],g['awayTeam']; ours,theirs=(a,b) if a['id']==self.team_id else (b,a)
            x,y=ours.get('score'),theirs.get('score'); period=g.get('gameOutcome',{}).get('lastPeriodType')
            if type(x) is not int or type(y) is not int or min(x,y)<0 or x==y or period not in {'REG','OT','SO'}: return missing('invalid_value')
            results.append({'game_id':g['id'],'goals_for':x,'goals_against':y,'outcome':'win' if x>y else 'overtime_loss' if period in {'OT','SO'} else 'regulation_loss'})
        return dict(value={'games':results,'count':len(results),'scope':'current regular season'},source='nhl',source_observed_at=self.observed_at,source_published_at=None,coverage_end_at=self.observed_at,source_sha256=digest([prior,self.observed_at]))

class TeamEvents:
    """Independent official NHL realtime, penalties and powerplay reports."""
    def __init__(self,realtime,penalties,powerplay,observed_at):
        self.observed_at=observed_at; utc(observed_at); self.reports=[]
        for payload in (realtime,penalties,powerplay):
            if payload['total']!=32 or len(payload['data'])!=32: raise ValueError('incomplete event report')
            rows={}
            for r in payload['data']:
                key=(r['teamId'],r['seasonId'])
                if any(type(x) is not int or x<=0 for x in key) or key in rows or type(r['gamesPlayed']) is not int or r['gamesPlayed']<=0: raise ValueError('invalid report identity')
                rows[key]=r
            self.reports.append(rows)
        if any(set(r)!=set(self.reports[0]) for r in self.reports): raise ValueError('reports disagree on teams or season')

    def collect(self,game,side,cutoff):
        factors=('blocks','turnovers','penalties')
        def missing(reason): return {f:{'source':'nhl','rejection':reason} for f in factors}
        if utc(self.observed_at)>utc(cutoff): return missing('future_information')
        if game.get('game_state') not in {'FUT','PRE'} or game.get('schedule_state')!='OK' or utc(self.observed_at)>=utc(game['scheduled_start_at']): return missing('schedule_target_unverified')
        key=(game['teams'][side]['team_id'],game.get('season_id'))
        if key not in self.reports[0]: return missing('source_unavailable')
        a,b,c=(r[key] for r in self.reports)
        def counts(*values): return all(type(v) is int and v>=0 for v in values)
        common=dict(source='nhl',source_observed_at=self.observed_at,source_published_at=None,coverage_end_at=self.observed_at,source_sha256=digest([a,b,c,self.observed_at]))
        values={'blocks':a.get('blockedShots') if counts(a.get('blockedShots')) else None,
                'turnovers':{'giveaways':a['giveaways'],'takeaways':a['takeaways']} if counts(a.get('giveaways'),a.get('takeaways')) else None,
                'penalties':{'taken':b['penalties'],'drawn':b['totalPenaltiesDrawn'],'pp_opportunities':c['ppOpportunities']} if b['gamesPlayed']==c['gamesPlayed'] and counts(b.get('penalties'),b.get('totalPenaltiesDrawn'),c.get('ppOpportunities')) else None}
        return {f:dict(common,value=v) if v is not None else {'source':'nhl','rejection':'invalid_value'} for f,v in values.items()}
