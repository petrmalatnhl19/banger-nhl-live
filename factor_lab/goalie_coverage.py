"""Local reconciliation of reviewed game-level coverage with a season snapshot."""
import math
from .planner import utc,digest

def coverage_verified(row):
    """A bare checksum is not evidence. Require a bound, reconciled manifest.

    Source authenticity/completeness still needs independent review before use.
    Never construct a manifest from a season total or a receipt timestamp.
    """
    try:
        proof=row['coverage_manifest']
        if digest(proof)!=row['coverage_source_sha256']: return False
        if proof['snapshot_sha256']!=row['source_sha256'] or str(proof['goalie_id'])!=str(row['goalie_id']) or proof['team_code']!=row['team_code']: return False
        if proof['coverage_end_at']!=row['coverage_end_at'] or proof['source_published_at']!=row['source_published_at'] or proof['reviewed_at']!=row['coverage_verified_at']: return False
        if not isinstance(proof['source_url'],str) or not proof['source_url'].startswith('https://'): return False
        if proof['review_status']!='complete_game_level_reconciliation': return False
        games=proof['games']; seen=set(); totals=[0,0,0]
        if not isinstance(games,list) or not 1<=len(games)<=100: return False
        for g in games:
            gid=g['game_id']
            if type(gid) is not int or gid<=0 or gid in seen or g['status']!='final': return False
            seen.add(gid)
            if utc(g['completed_at'])>utc(proof['coverage_end_at']): return False
            if utc(g['observed_at'])>utc(proof['source_published_at']) or utc(g['completed_at'])>utc(g['observed_at']): return False
            values=[g[k] for k in ('shots_against','goals_against','x_goals_against')]
            if any(type(n) not in (int,float) or not math.isfinite(n) or n<0 for n in values): return False
            if values[1]>values[0] or values[2]>values[0]: return False
            totals=[a+b for a,b in zip(totals,values)]
        if not all(math.isclose(a,row[k],rel_tol=0,abs_tol=0.01 if k=='x_goals_against' else 0) for a,k in zip(totals,('shots_against','goals_against','x_goals_against'))): return False
        return True
    except (KeyError,ValueError,TypeError,AttributeError): return False
