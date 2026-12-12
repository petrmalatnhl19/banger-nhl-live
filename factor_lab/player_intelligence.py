"""Descriptive player and shared-unit history; no inferred chemistry or causal impact."""
import math
from .planner import utc,digest
from .lineup_intelligence import ids

FACTORS=('player_impact','new_line_performance')

def numeric(row,fields):
    return all(type(row.get(k)) in (int,float) and math.isfinite(row[k]) and row[k]>=0 for k in fields)

class PlayerHistory:
    def __init__(self,export):
        p=export['manifest']; self.sha=export['manifest_sha256']; self.payload=p
        if digest(p)!=self.sha or p['review_status']!='complete_game_level_reconciliation' or p['situation']!='5on5' or p['game_type']!=2: raise ValueError('unreviewed player history')
        if not utc(p['coverage_end_at'])<=utc(p['observed_at'])<=utc(p['reviewed_at']): raise ValueError('invalid coverage chronology')
        if not isinstance(p['source_url'],str) or not p['source_url'].startswith('https://') or not p.get('license'): raise ValueError('missing provenance')
        self.games={}
        for g in p['games']:
            gid=g['game_id']
            if type(gid) is not int or gid<=0 or gid in self.games or g['status']!='final' or not utc(g['completed_at'])<=utc(g['observed_at'])<=utc(p['observed_at']) or utc(g['completed_at'])>utc(p['coverage_end_at']): raise ValueError('invalid game evidence')
            players=g['players']; groups=g['groups']
            if not isinstance(players,list) or not 1<=len(players)<=18 or len(ids([r['player_id'] for r in players]))!=len(players): raise ValueError('invalid player set')
            roster={r['player_id'] for r in players}
            for r in players:
                if not numeric(r,('ice_seconds','goals','assists','shots','individual_xg')) or r['ice_seconds']>3900 or r['goals']>r['shots']: raise ValueError('invalid player metric')
                if r['ice_seconds']==0 and any(r[k] for k in ('goals','assists','shots','individual_xg')): raise ValueError('events without ice time')
            seen=set()
            for r in groups:
                members=ids(r['player_ids']); key=tuple(sorted(members))
                if len(members) not in (2,3) or not members<=roster or key in seen or not numeric(r,('ice_seconds','xgf','xga')) or not 0<r['ice_seconds']<=3900: raise ValueError('invalid shared unit')
                if any(r['ice_seconds']>next(x['ice_seconds'] for x in players if x['player_id']==i) for i in members): raise ValueError('shared minutes exceed player minutes')
                seen.add(key)
            self.games[gid]=g
        if not 1<=len(self.games)<=84: raise ValueError('invalid history size')

    def collect(self,game,side,cutoff,form,lineup):
        def missing(reason): return {f:{'source':'moneypuck','rejection':reason} for f in FACTORS}
        p=self.payload; team=game['teams'][side]['team_id']
        if utc(p['reviewed_at'])>utc(cutoff): return missing('future_information')
        if not form or not lineup or form.team_id!=team or p['team_id']!=team or p['season_id']!=game.get('season_id') or form.season!=p['season_id']: return missing('coverage_unverified')
        if utc(form.observed_at)>utc(cutoff): return missing('future_information')
        entry=lineup.rows.get((game['game_id'],team)); target=form.games.get(game['game_id'])
        if not entry or not target or game.get('game_state') not in {'FUT','PRE'} or game['schedule_state']!='OK' or target['gameState'] not in {'FUT','PRE'} or target['gameScheduleState']!='OK' or utc(target['startTimeUTC'])!=utc(game['scheduled_start_at']) or utc(entry[0]['scheduled_start_at'])!=utc(game['scheduled_start_at']) or utc(cutoff)>=utc(target['startTimeUTC']): return missing('schedule_target_unverified')
        projection,projection_sha=entry
        if utc(projection['reviewed_at'])>utc(cutoff): return missing('future_information')
        if (utc(cutoff)-utc(projection['published_at'])).total_seconds()>86400: return missing('coverage_unverified')
        prior=sorted((r for r in form.games.values() if utc(r['startTimeUTC'])<utc(target['startTimeUTC'])),key=lambda r:utc(r['startTimeUTC']))
        if not prior or any(r['gameState'] not in {'OFF','FINAL'} or r['gameScheduleState']!='OK' for r in prior) or set(self.games)!={r['id'] for r in prior}: return missing('coverage_unverified')
        if any(utc(self.games[r['id']]['completed_at'])<=utc(r['startTimeUTC']) for r in prior): return missing('coverage_unverified')
        common=dict(source='moneypuck',source_observed_at=max((p['reviewed_at'],form.observed_at,projection['reviewed_at']),key=utc),source_published_at=None,
            coverage_end_at=p['coverage_end_at'],source_sha256=digest([self.sha,projection_sha,prior,form.observed_at]))
        rows=[]
        for pid in projection['skater_ids']:
            history=[r for g in self.games.values() for r in g['players'] if r['player_id']==pid]
            seconds=sum(r['ice_seconds'] for r in history)
            if seconds==0: continue
            row={'player_id':pid,'games':len(history),'ice_seconds':seconds}
            for k in ('goals','assists','shots','individual_xg'): row[k]=sum(r[k] for r in history)
            rows.append(row)
        result=missing('coverage_unverified')
        if rows: result['player_impact']=dict(common,value={'players':rows,'eligible_players':18,'available_players':len(rows),'scope':'5on5 team history; descriptive'})
        old=lineup.rows.get((prior[-1]['id'],team))
        if not old or utc(old[0]['scheduled_start_at'])!=utc(prior[-1]['startTimeUTC']) or 'even_strength_groups' not in projection or 'even_strength_groups' not in old[0]: return result
        old_keys={tuple(sorted(g)) for g in old[0]['even_strength_groups']}; new=[tuple(sorted(g)) for g in projection['even_strength_groups'] if tuple(sorted(g)) not in old_keys]
        groups=[]
        for key in new:
            samples=[r for g in self.games.values() for r in g['groups'] if tuple(sorted(r['player_ids']))==key]
            seconds=sum(r['ice_seconds'] for r in samples)
            if seconds>0: groups.append({'player_ids':list(key),'games':len(samples),'ice_seconds':seconds,'xgf_per60':3600*sum(r['xgf'] for r in samples)/seconds,'xga_per60':3600*sum(r['xga'] for r in samples)/seconds})
        if groups: result['new_line_performance']=dict(common,source_sha256=digest([common['source_sha256'],old[1]]),value={'groups':groups,'eligible_groups':len(new),'available_groups':len(groups),'scope':'observed shared minutes only'})
        return result
