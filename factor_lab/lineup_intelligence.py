"""Read-only reviewed, game-specific lineup evidence. Never infer units or injuries."""
from .planner import utc,digest

FACTORS=('pp_units','pk_units','key_absences','lineup_stability')

def ids(values):
    if not isinstance(values,list) or any(type(v) is not int or v<=0 for v in values) or len(values)!=len(set(values)):
        raise ValueError('invalid player identities')
    return set(values)

class LineupEvidence:
    def __init__(self,exports):
        self.rows={}
        if not isinstance(exports,list) or len(exports)>5000: raise ValueError('invalid lineup evidence bundle')
        for item in exports:
            p=item['manifest']; sha=item['manifest_sha256']
            if digest(p)!=sha or p['review_status']!='reviewed_game_specific_projection': raise ValueError('invalid reviewed manifest')
            if not utc(p['published_at'])<=utc(p['observed_at'])<=utc(p['reviewed_at'])<utc(p['scheduled_start_at']): raise ValueError('invalid lineup chronology')
            if not isinstance(p['source_url'],str) or not p['source_url'].startswith('https://') or not p.get('license'): raise ValueError('missing provenance')
            if any(type(p[k]) is not int or p[k]<=0 for k in ('game_id','team_id')): raise ValueError('invalid game or team')
            roster=ids(p['skater_ids'])
            if len(roster)!=18: raise ValueError('expected complete 18-skater projection')
            if 'even_strength_groups' in p:
                groups=p['even_strength_groups']; seen=set()
                if not isinstance(groups,list) or sorted(len(g) for g in groups)!=[2,2,2,3,3,3,3]: raise ValueError('invalid even-strength group count')
                for g in groups:
                    members=ids(g)
                    if seen&members or not members<=roster: raise ValueError('invalid even-strength group identity')
                    seen|=members
                if seen!=roster: raise ValueError('incomplete even-strength groups')
            for name,size in (('pp_units',5),('pk_units',4)):
                if name not in p: continue
                groups=p[name]
                if not isinstance(groups,list) or len(groups)!=2: raise ValueError('invalid unit count')
                sets=[ids(g) for g in groups]
                if any(len(s)!=size or not s<=roster for s in sets) or sets[0]&sets[1]: raise ValueError('invalid unit membership')
            if 'key_absences' in p:
                a=p['key_absences']; absent=ids(a['player_ids']); eligible=ids(a['key_player_ids'])
                if not absent<=eligible or absent&roster or not a.get('definition'): raise ValueError('invalid absence evidence')
            key=(p['game_id'],p['team_id'])
            if key in self.rows: raise ValueError('duplicate projection')
            self.rows[key]=(p,sha)

    def collect(self,game,side,cutoff,form=None):
        def missing(reason): return {f:{'source':'lineups','rejection':reason} for f in FACTORS}
        team=game['teams'][side]['team_id']; entry=self.rows.get((game['game_id'],team))
        if entry is None: return missing('source_unavailable')
        p,sha=entry
        if utc(p['reviewed_at'])>utc(cutoff): return missing('future_information')
        if game.get('game_state') not in {'FUT','PRE'} or game['schedule_state']!='OK' or utc(p['scheduled_start_at'])!=utc(game['scheduled_start_at']) or utc(cutoff)>=utc(game['scheduled_start_at']): return missing('schedule_target_unverified')
        common=dict(source='lineups',source_observed_at=p['reviewed_at'],source_published_at=p['published_at'],source_sha256=sha)
        result=missing('source_unavailable')
        for f in ('pp_units','pk_units','key_absences'):
            if f in p: result[f]=dict(common,value={'units':p[f]} if f!='key_absences' else p[f])
        if form and form.team_id==team and form.season==game.get('season_id') and utc(form.observed_at)<=utc(cutoff):
            target=form.games.get(game['game_id'])
            if not target or target['gameState'] not in {'FUT','PRE'} or target['gameScheduleState']!='OK' or utc(target['startTimeUTC'])!=utc(game['scheduled_start_at']): return result
            previous=sorted((g for g in form.games.values() if utc(g['startTimeUTC'])<utc(target['startTimeUTC'])),key=lambda g:utc(g['startTimeUTC']),reverse=True)
            if previous and previous[0]['gameState'] in {'OFF','FINAL'} and previous[0]['gameScheduleState']=='OK':
                old=self.rows.get((previous[0]['id'],team))
                if old and utc(old[0]['scheduled_start_at'])==utc(previous[0]['startTimeUTC']):
                    result['lineup_stability']=dict(common,value=len(ids(p['skater_ids'])&ids(old[0]['skater_ids']))/18,
                        source_observed_at=max((p['reviewed_at'],old[0]['reviewed_at'],form.observed_at),key=utc),source_sha256=digest([sha,old[1],previous[0]['id']]))
        return result
