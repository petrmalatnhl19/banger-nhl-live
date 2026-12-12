"""Bounded, offline adapters for existing SELECT exports. No database client."""
from collections import Counter
import math
from .planner import utc, digest
from .goalie_coverage import coverage_verified

CONTRACTS = {
    'schedules': ('game_id','fetched_at','kickoff_at','away_team','home_team'),
    'starters': ('game_id','team_code','goalie_id','evidence_status','source_published_at','verified_at','created_at'),
    'observations': ('game_id','team_code','observed_status','observed_at','created_at','source_snapshot_at','article_published_at','article_goalie_id'),
    'goalies': ('goalie_id','team_code','situation','fetched_at','source_sha256','x_goals_against','goals_against','shots_against','gsax','created_at'),
    'predictions': ('game_id','core41_predicted_at','core42_predicted_at','created_at'),
}
TIME_FIELDS = {'fetched_at','kickoff_at','source_published_at','verified_at','created_at','observed_at','source_snapshot_at','article_published_at','core41_predicted_at','core42_predicted_at'}
MAX_ROWS=5000

def positive_id(value):
    return type(value) in (str,int) and str(value).isascii() and str(value).isdigit() and int(value)>0

def valid_row(name, row):
    if not isinstance(row,dict) or not all(k in row for k in CONTRACTS[name]): return False
    try:
        for field in CONTRACTS[name]:
            if field in TIME_FIELDS and row[field] is not None: utc(row[field])
        if 'game_id' in row and not positive_id(row['game_id']): return False
        if 'team_code' in row and (not isinstance(row['team_code'],str) or not 2<=len(row['team_code'])<=3): return False
        if name=='goalies':
            h=row['source_sha256']
            if not positive_id(row['goalie_id']) or not isinstance(h,str) or len(h)!=64 or any(c not in '0123456789abcdef' for c in h): return False
            if not all(type(row[k]) in (int,float) and math.isfinite(row[k]) for k in ('x_goals_against','goals_against','shots_against','gsax')): return False
            if min(row[k] for k in ('x_goals_against','goals_against','shots_against'))<0: return False
            if utc(row['fetched_at'])>utc(row['created_at']): return False
        return True
    except (ValueError,TypeError,KeyError): return False

class ArchiveSources:
    def __init__(self, bundle=None):
        if bundle is not None and not isinstance(bundle,dict): raise ValueError('archive bundle must be object')
        bundle=bundle or {}; self.rows={}; self.diagnostics={}
        for name in CONTRACTS:
            supplied=bundle.get(name)
            if supplied is None:
                self.rows[name]=[]; self.diagnostics[name]={'status':'not_supplied','rows':0,'valid':0,'rejected':0}; continue
            if not isinstance(supplied,list) or len(supplied)>MAX_ROWS:
                self.rows[name]=[]; self.diagnostics[name]={'status':'invalid_or_oversize','rows':0,'valid':0,'rejected':0}; continue
            rows=[r for r in supplied if valid_row(name,r)]
            self.rows[name]=rows
            status='available' if rows else 'empty' if not supplied else 'invalid'
            self.diagnostics[name]={'status':status,'rows':len(supplied),'valid':len(rows),'rejected':len(supplied)-len(rows)}
        # Neither existing cumulative contract proves the end of the underlying
        # games used. Do not equate time of import with statistical coverage.
        self.diagnostics['goalies']['value_gate']='coverage_end_missing'
        verified=sum(coverage_verified(r) for r in self.rows['goalies'])
        self.diagnostics['goalies']['coverage_reconciled_rows']=verified
        self.diagnostics['goalies']['coverage_unverified_rows']=len(self.rows['goalies'])-verified
        if verified: self.diagnostics['goalies']['value_gate']='conditional_reconciled_coverage'
        self.diagnostics['predictions']['value_gate']='per_factor_provenance_missing'

    def goalie_observation(self,game_id,team,cutoff):
        eligible=[]
        for row in self.rows['observations']:
            if str(row['game_id'])!=str(game_id) or row['team_code']!=team or row['observed_status'] not in {'confirmed','projected'} or not positive_id(row['article_goalie_id']): continue
            try:
                pub,source,obs,created=(utc(row[k]) for k in ('article_published_at','source_snapshot_at','observed_at','created_at'))
                if not pub<=source<=obs<=created<=utc(cutoff): continue
            except (ValueError,TypeError): continue
            eligible.append(row)
        if not eligible: return None
        newest=max(utc(r['observed_at']) for r in eligible)
        latest=[r for r in eligible if utc(r['observed_at'])==newest]
        if len({(str(r['article_goalie_id']),r['observed_status']) for r in latest})!=1:
            return {'source':'rotowire','rejection':'conflicting_source_observations'}
        row=min(latest,key=digest)
        return dict(value={'goalie_id':int(row['article_goalie_id']),'status':row['observed_status']},source='rotowire',
            source_observed_at=row['created_at'],source_published_at=row['article_published_at'],source_sha256=digest(row))
