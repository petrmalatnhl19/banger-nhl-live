"""Read-only official NHL standings snapshot adapter for descriptive team totals."""
from .planner import utc,digest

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
