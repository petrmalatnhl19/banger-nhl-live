"""Read-only goalie season statistics; requires separately documented coverage."""
import math
from .planner import utc,digest
from .goalie_coverage import coverage_verified

FACTORS=('goalie_sv','gsax','gsax_100')

def collect_goalie_stats(rows,identity,team,cutoff):
    def missing(reason): return {f:{'source':'goalie_archive','rejection':reason} for f in FACTORS}
    if not identity or identity.get('rejection') or not isinstance(identity.get('value'),dict): return missing('goalie_identity_unverified')
    try:
        obs=utc(identity['source_observed_at']); pub=utc(identity['source_published_at']) if identity.get('source_published_at') else obs
        if not pub<=obs<=utc(cutoff) or (utc(cutoff)-pub).total_seconds()>12*3600: return missing('goalie_identity_unverified')
        goalie=identity['value']['goalie_id']
        if type(goalie) is not int or goalie<=0 or identity['value'].get('status') not in {'confirmed','projected'}: return missing('goalie_identity_unverified')
    except (ValueError,TypeError,KeyError): return missing('goalie_identity_unverified')
    candidates=[]
    for r in rows:
        if str(r['goalie_id'])!=str(goalie) or r['team_code']!=team or r['situation']!='all': continue
        if utc(r['created_at'])<=utc(cutoff): candidates.append(r)
    if not candidates: return missing('source_unavailable')
    latest=max(utc(r['fetched_at']) for r in candidates)
    selected=[r for r in candidates if utc(r['fetched_at'])==latest]
    if len({digest(r) for r in selected})!=1: return missing('conflicting_source_observations')
    row=selected[0]
    # Existing archive does not have these fields. A separately reviewed export
    # must explicitly establish the underlying coverage and its provenance.
    try:
        coverage=utc(row['coverage_end_at']); published=utc(row['source_published_at']); verified=utc(row['coverage_verified_at'])
        if not coverage<=published<=latest<=utc(row['created_at'])<=utc(cutoff) or not latest<=verified<=utc(cutoff): return missing('future_information')
        proof=row['coverage_source_sha256']
        if not isinstance(proof,str) or len(proof)!=64 or any(c not in '0123456789abcdef' for c in proof): return missing('coverage_unverified')
    except (KeyError,ValueError,TypeError): return missing('coverage_unverified')
    shots,goals,expected=(row[k] for k in ('shots_against','goals_against','x_goals_against'))
    if shots<=0 or goals>shots or expected>shots or not math.isclose(row['gsax'],expected-goals,abs_tol=0.01): return missing('invalid_value')
    if not coverage_verified(row): return missing('coverage_unverified')
    # The source identity evidence is part of the resulting provenance.
    observed=max((row['created_at'],row['coverage_verified_at'],identity['source_observed_at']),key=utc)
    common=dict(source='goalie_archive',source_observed_at=observed,source_published_at=row['source_published_at'],coverage_end_at=row['coverage_end_at'],source_sha256=digest([row,identity]))
    return {f:dict(common,value=v) for f,v in zip(FACTORS,((shots-goals)/shots,expected-goals,100*(expected-goals)/shots))}
