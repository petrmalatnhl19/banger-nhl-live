"""Read-only sports workload research from complete official NHL slate observations.

Calendar days use the NHL schedule's gameWeek.date, not UTC date or estimated travel.
Only previously completed games count; uncertainty never becomes a negative flag.
"""
from datetime import date,timedelta
from .planner import utc,digest
from .venue_intelligence import timezone_change

FACTORS=('rest_days','back_to_back','three_in_four','timezones','travel')

class ScheduleHistory:
    def __init__(self,payload,observed_at,venue_catalog=None):
        self.observed_at=observed_at; utc(observed_at)
        self.venue_catalog=venue_catalog
        self.days={}; self.by_id={}
        for day in payload['gameWeek']:
            d=date.fromisoformat(day['date'])
            if d in self.days or not isinstance(day['games'],list): raise ValueError('conflicting or invalid slate')
            rows=[]
            for g in day['games']:
                # Keep preseason/playoff games too for actual prior workload.
                if type(g['id']) is not int or g['id']<=0: raise ValueError('invalid game id')
                teams=tuple(g[s+'Team']['id'] for s in ('home','away'))
                if any(type(t) is not int or t<=0 for t in teams) or teams[0]==teams[1]: raise ValueError('invalid teams')
                row=dict(game_id=g['id'],day=d.isoformat(),start=g['startTimeUTC'],teams=teams,
                    state=g['gameState'],schedule_state=g['gameScheduleState'],venue=(g.get('venue') or {}).get('default'),
                    zone=g.get('venueTimezone'),offset=g.get('venueUTCOffset')); utc(row['start'])
                if row['game_id'] in self.by_id: raise ValueError('duplicate game in history')
                self.by_id[row['game_id']]=row; rows.append(row)
            self.days[d]=rows
        if type(payload.get('numberOfGames')) is not int or payload['numberOfGames']!=len(self.by_id):
            raise ValueError('schedule game count missing or incomplete')
        self.sha=digest({'observed_at':observed_at,'days':{d.isoformat():rows for d,rows in sorted(self.days.items())}})

    def collect(self,game,side,cutoff):
        def missing(reason): return {f:{'source':'nhl_schedule','rejection':reason} for f in FACTORS}
        target=self.by_id.get(game['game_id']); obs=utc(self.observed_at)
        if obs>utc(cutoff): return missing('future_information')
        if not target or target['schedule_state']!='OK' or target['state'] not in {'FUT','PRE'}: return missing('schedule_target_unverified')
        if utc(target['start'])!=utc(game['scheduled_start_at']) or target['teams']!=tuple(game['teams'][s]['team_id'] for s in ('home','away')): return missing('schedule_revision_conflict')
        if obs>=utc(target['start']): return missing('future_information')
        team=game['teams'][side]['team_id']; d=date.fromisoformat(target['day'])
        known=[]; result={}
        def value(f,v):
            result[f]=dict(value=v,source='nhl_schedule',source_observed_at=self.observed_at,
                source_published_at=None,source_sha256=self.sha,coverage_end_at=self.observed_at)
        # Walk contiguous prior slates only. A missing day is not an empty slate.
        for offset in range(1,8):
            day=d-timedelta(days=offset)
            if day not in self.days: break
            previous=[r for r in self.days[day] if team in r['teams']]
            if any(r['schedule_state']!='OK' or r['state'] not in {'FINAL','OFF'} or utc(r['start'])>=obs for r in previous): break
            known.append(previous)
        # Same-slate games could mean a split squad or ambiguous schedule; fail closed.
        if any(team in r['teams'] and r['game_id']!=game['game_id'] for r in self.days[d]): return missing('schedule_target_unverified')
        if known: value('back_to_back',bool(known[0]))
        if len(known)>=3: value('three_in_four',sum(len(r) for r in known[:3])>=2)
        for i,rows in enumerate(known):
            if rows:
                value('rest_days',i)
                if len(rows)==1:
                    previous=rows[0]; change=timezone_change(previous,target)
                    if change is not None: value('timezones',change)
                    else: result['timezones']={'source':'nhl_schedule','rejection':'venue_timezone_unverified'}
                    distance=self.venue_catalog.distance(previous,target,cutoff) if self.venue_catalog else None
                    if distance is not None:
                        value('travel',distance['value']); result['travel']['source_observed_at']=max((self.observed_at,distance['observed_at']),key=utc)
                        result['travel']['source_sha256']=digest([self.sha,distance['source_sha256']])
                    else: result['travel']={'source':'nhl_schedule','rejection':'venue_coordinates_unverified'}
                break
        for f in FACTORS:
            if f not in result: result[f]={'source':'nhl_schedule','rejection':'schedule_history_incomplete'}
        return result
