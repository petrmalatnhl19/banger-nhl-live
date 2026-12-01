"""Prior-three-slate goalie minutes from complete final-game evidence."""
import re
from datetime import date,timedelta
from .planner import utc,digest

def minutes_seconds(value):
    if not isinstance(value,str) or not re.fullmatch(r'\d{1,2}:[0-5]\d',value): raise ValueError('invalid TOI')
    m,s=map(int,value.split(':')); total=m*60+s
    if total>65*60: raise ValueError('invalid regular season TOI')
    return total

class GoalieWorkload:
    def __init__(self,document,observed_at):
        if document.get('source')!='official_nhl_final_boxscore' or document.get('historicalPredictionMutation') is not False or utc(document['generatedAt'])>utc(observed_at): raise ValueError('invalid final evidence')
        self.observed_at=observed_at; self.games={}
        for g in document['games']:
            if type(g['gameId']) is not int or g['gameId'] in self.games: raise ValueError('duplicate or invalid game')
            self.games[g['gameId']]=g

    def collect(self,game,side,cutoff,identity,history):
        def missing(reason): return {'source':'nhl','rejection':reason}
        if not identity or not isinstance(identity.get('value'),dict) or identity.get('rejection'): return missing('goalie_identity_unverified')
        try:
            gid=identity['value']['goalie_id']; observed=utc(identity['source_observed_at']); pub=utc(identity['source_published_at']) if identity.get('source_published_at') else observed
            if type(gid) is not int or gid<=0 or identity['value'].get('status') not in {'projected','confirmed'}: return missing('goalie_identity_unverified')
            if not pub<=observed<=utc(cutoff) or (utc(cutoff)-pub).total_seconds()>43200: return missing('goalie_identity_unverified')
        except (ValueError,TypeError,KeyError): return missing('goalie_identity_unverified')
        if history is None: return missing('schedule_history_incomplete')
        if max(utc(history.observed_at),utc(self.observed_at))>utc(cutoff): return missing('future_information')
        target=history.by_id.get(game['game_id'])
        if not target or target['state'] not in {'FUT','PRE'} or target['schedule_state']!='OK' or utc(target['start'])!=utc(game['scheduled_start_at']) or target['teams']!=tuple(game['teams'][s]['team_id'] for s in ('home','away')): return missing('schedule_target_unverified')
        d=date.fromisoformat(target['day']); used=[]; total=0
        for offset in range(1,4):
            day=d-timedelta(days=offset)
            if day not in history.days: return missing('schedule_history_incomplete')
            for prior in history.days[day]:
                if prior['state'] not in {'OFF','FINAL'} or prior['schedule_state']!='OK' or utc(prior['start'])>=utc(self.observed_at): return missing('schedule_history_incomplete')
                box=self.games.get(prior['game_id'])
                if not box or box.get('gameDate')!=prior['day']: return missing('schedule_history_incomplete')
                seen=set()
                try:
                    for direction in ('home','away'):
                        participants=box[direction]['participants']
                        if not participants: raise ValueError('missing participants')
                        for p in participants:
                            player=p['playerId']; seconds=minutes_seconds(p['toi'])
                            if type(player) is not int or player in seen: raise ValueError('invalid participant')
                            seen.add(player)
                            if player==gid: total+=seconds
                    used.append(box)
                except (KeyError,ValueError,TypeError): return missing('invalid_value')
        return dict(value=total/60,source='nhl',source_observed_at=max((history.observed_at,self.observed_at,identity['source_observed_at']),key=utc),source_published_at=None,
            coverage_end_at=self.observed_at,source_sha256=digest([history.sha,self.observed_at,used,identity]))
