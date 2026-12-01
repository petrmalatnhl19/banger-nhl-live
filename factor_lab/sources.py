"""Read-only adapters for existing exports; live network limited to official schedule GET."""
import json
import time
import urllib.request
import urllib.error
from datetime import datetime, timezone
from pathlib import Path
from .planner import digest, utc, iso
from .archive_sources import ArchiveSources
from .goalie_intelligence import collect_goalie_stats

def now(): return iso(datetime.now(timezone.utc))

def fetch_schedule(day):
    if datetime.strptime(day,'%Y-%m-%d').date().isoformat() != day:
        raise ValueError('invalid schedule date')
    url = 'https://api-web.nhle.com/v1/schedule/' + day
    # Do not follow redirects to unrelated hosts.
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*args,**kwargs): return None
    opener = urllib.request.build_opener(NoRedirect())
    for attempt in range(2):
        try:
            with opener.open(urllib.request.Request(url,method='GET'),timeout=12) as result:
                raw = result.read(2_000_001)
            if len(raw)>2_000_000: raise ValueError('oversize source')
            payload=json.loads(raw)
            return normalize_schedule(payload,now())
        except urllib.error.HTTPError as error:
            if error.code not in {429,500,502,503,504} or attempt: raise
        except (urllib.error.URLError,TimeoutError):
            if attempt: raise
        time.sleep(1)

def normalize_schedule(payload, observed):
    utc(observed)
    found={}
    for day in payload['gameWeek']:
        for g in day['games']:
            if g.get('gameType')!=2: continue
            teams={side:{'team_id':g[side+'Team']['id'],'code':g[side+'Team']['abbrev']} for side in ('home','away')}
            row=dict(game_id=g['id'], scheduled_start_at=iso(utc(g['startTimeUTC'])),
                schedule_state=g['gameScheduleState'],game_state=g['gameState'],neutral_site=g.get('neutralSite'), teams=teams,
                observed_at=observed)
            if 'season' in g: row['season_id']=g['season']
            if row['game_id'] in found and found[row['game_id']]!=row: raise ValueError('schedule conflict')
            found[row['game_id']]=row
    return list(found.values())

TEAM_KEYS=dict(ANA='ducks',BOS='bruins',BUF='sabres',CAR='hurricanes',CBJ='blue jackets',CGY='flames',CHI='blackhawks',COL='avalanche',DAL='stars',DET='red wings',EDM='oilers',FLA='panthers',LAK='kings',MIN='wild',MTL='canadiens',NJD='devils',NSH='predators',NYI='islanders',NYR='rangers',OTT='senators',PHI='flyers',PIT='penguins',SEA='kraken',SJS='sharks',STL='blues',TBL='lightning',TOR='maple leafs',UTA='mammoth',VAN='canucks',VGK='golden knights',WPG='jets',WSH='capitals')

def evidence(value,source,observed,published,raw,**extra):
    return dict(value=value,source=source,source_observed_at=observed,
        source_published_at=published,source_sha256=digest(raw),**extra)

class Sources:
    def __init__(self, root, archive=None, history=None, workload=None, standings=None, summary=None, forms=None, advanced=None, events=None, lineup_evidence=None, player_history=None, context=None, ratings=None):
        self.data={}
        self.errors={}
        for name in ('lineups','starting_goalies','rotowire_goalies'):
            try: self.data[name]=json.loads((Path(root)/(name+'.json')).read_text())
            except (OSError,ValueError): self.errors[name]='unavailable'
        self.archive_source=ArchiveSources(archive)
        self.archive=self.archive_source.rows
        self.history=history
        self.workload=workload
        self.standings=standings
        self.summary=summary; self.forms=forms or {}
        self.advanced=advanced or {}
        self.events=events
        self.lineup_evidence=lineup_evidence
        self.player_history=player_history or {}
        self.context=context
        self.ratings=ratings

    def collect(self,game,side,cutoff):
        team=game['teams'][side]['code']; result={}
        if game.get('neutral_site') is False:
            result['home_advantage']=evidence(side=='home','nhl_schedule',game['observed_at'],None,game)
        # A recorded schedule observation can support retrospective venue identity only
        # if the scheduled time and teams match the current revision.
        matching=[r for r in (self.archive.get('schedules') or []) if r['game_id']==game['game_id'] and
            utc(r['kickoff_at'])==utc(game['scheduled_start_at']) and r['home_team']==game['teams']['home']['code'] and
            r['away_team']==game['teams']['away']['code'] and r.get('neutral_site') is False and utc(r['fetched_at'])<=utc(cutoff)]
        if matching:
            r=max(matching,key=lambda r:utc(r['fetched_at']))
            result['home_advantage']=evidence(side=='home','schedule_archive',r['fetched_at'],None,r)
        starters=[r for r in (self.archive.get('starters') or []) if r['game_id']==game['game_id'] and r['team_code']==team and
            r.get('source_published_at') and r.get('verified_at') and r.get('created_at') and
            r.get('evidence_status') in {'confirmed','projected'} and r.get('goalie_id') and
            all(utc(r[k])<=utc(cutoff) for k in ('verified_at','created_at','source_published_at'))]
        if starters:
            latest=max(utc(r['verified_at']) for r in starters)
            candidates=[r for r in starters if utc(r['verified_at'])==latest]
            if len({(r['goalie_id'],r['evidence_status']) for r in candidates})==1:
                row=candidates[0]
                result['goalie_identity']=evidence({'goalie_id':int(row['goalie_id']),'status':row['evidence_status']},
                    'starter_evidence',max((row['verified_at'],row['created_at']),key=utc),row['source_published_at'],row)
        else:
            archived=self.archive_source.goalie_observation(game['game_id'],team,cutoff)
            doc=self.data.get('starting_goalies',{}); row=doc.get('teams',{}).get(team,{})
            if archived:
                result['goalie_identity']=archived
            elif row.get('gameId')==game['game_id'] and row.get('goalieId') and row.get('status') in {'projected','confirmed'}:
                result['goalie_identity']=evidence({'goalie_id':int(row['goalieId']),'status':row['status']},'rotowire',doc.get('updatedAt'),None,{'row':row,'updatedAt':doc.get('updatedAt')})
            else:
                document=self.data.get('rotowire_goalies',{})
                candidates=[r for r in document.get('games',[]) if r.get('gameId')==game['game_id'] and r.get('team')==team and r.get('goalieId') and r.get('status') in {'projected','confirmed'}]
                if len({(r['goalieId'],r['status']) for r in candidates})==1:
                    row=candidates[0]
                    result['goalie_identity']=evidence({'goalie_id':int(row['goalieId']),'status':row['status']},'rotowire',document.get('updatedAt'),None,{'row':row,'updatedAt':document.get('updatedAt')})
        doc=self.data.get('lineups',{}); row=doc.get('teams',{}).get(TEAM_KEYS.get(team),{})
        if row.get('forwards') and row.get('defense') and not row.get('partialFormations'):
            result['lineup']=evidence({'forwards':row['forwards'],'defense':row['defense']},'lineups',doc.get('fetchedAt'),row.get('publishedAt'),{'row':row,'fetchedAt':doc.get('fetchedAt')})
        result.update(collect_goalie_stats(self.archive['goalies'],result.get('goalie_identity'),team,cutoff))
        if self.workload is not None: result['goalie_workload']=self.workload.collect(game,side,cutoff,result.get('goalie_identity'),self.history)
        if self.standings is not None: result.update(self.standings.collect(game,side,cutoff))
        if self.summary is not None: result.update(self.summary.collect(game,side,cutoff))
        form=self.forms.get(game['teams'][side]['team_id'])
        if form is not None:
            result['last5_form']=form.collect(game,side,cutoff)
            result['head_to_head']=form.head_to_head(game,side,cutoff)
        advanced=self.advanced.get(game['teams'][side]['team_id'])
        if advanced is not None: result.update(advanced.collect(game,side,cutoff,form))
        if self.events is not None: result.update(self.events.collect(game,side,cutoff))
        if self.lineup_evidence is not None: result.update(self.lineup_evidence.collect(game,side,cutoff,form))
        player=self.player_history.get(game['teams'][side]['team_id'])
        if player is not None: result.update(player.collect(game,side,cutoff,form,self.lineup_evidence))
        if self.history is not None: result.update(self.history.collect(game,side,cutoff))
        if self.context is not None: result.update(self.context.collect(game,side,cutoff,form,self.history))
        if self.ratings is not None: result.update(self.ratings.collect(game,side,cutoff,form))
        return result
