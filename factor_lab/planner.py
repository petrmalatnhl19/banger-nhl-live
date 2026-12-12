"""Pure planning and evidence validation; no database or network write path."""
import hashlib
import json
import math
from datetime import datetime, timedelta, timezone

from .registry import REGISTRY, REGISTRY_VERSION

WINDOWS = (1440, 360, 120, 60, 15)
SCHEMA_VERSION = '1.0.0'
CATEGORIES = {'AUTHENTIC','RECONSTRUCTED','SIMULATED'}

def utc(value):
    if not isinstance(value, str):
        raise ValueError('timestamp required')
    parsed = datetime.fromisoformat(value.replace('Z','+00:00'))
    if parsed.tzinfo is None or parsed.utcoffset() != timedelta(0):
        raise ValueError('UTC timestamp required')
    return parsed.astimezone(timezone.utc)

def iso(value):
    return value.isoformat().replace('+00:00','Z')

def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(',',':'),
        ensure_ascii=False, allow_nan=False).encode()).hexdigest()

def plan(game, now):
    current = utc(now)
    start = utc(game['scheduled_start_at'])
    if type(game['game_id']) is not int or game['game_id'] <= 0:
        raise ValueError('invalid game_id')
    if set(game['teams'])!={'home','away'} or game['teams']['home']['team_id']==game['teams']['away']['team_id']:
        raise ValueError('invalid teams')
    for minutes in WINDOWS:
        cutoff = start - timedelta(minutes=minutes)
        cancelled = game['schedule_state'] != 'OK'
        status = ('inactive' if cancelled else 'missed' if current > cutoff else
                  'inactive' if game['game_state'] not in {'FUT','PRE'} else
                  'due' if current >= cutoff-timedelta(minutes=5) else 'pending')
        identity = [SCHEMA_VERSION, REGISTRY_VERSION, game['game_id'], iso(start), minutes,
                    game['teams']['home']['team_id'],game['teams']['away']['team_id']]
        yield dict(snapshot_id=digest(identity), game_id=game['game_id'], game_state=game['game_state'],
            scheduled_start_at=iso(start), as_of=iso(cutoff), window_minutes=minutes,
            reference=minutes==60, window_status=status)

def valid_value(meta, value):
    kind = meta['data_type']
    if kind == 'boolean': return type(value) is bool
    if kind == 'object':
        if not isinstance(value,dict) or not value: return False
        if meta['factor_id']=='goalie_identity':
            return type(value.get('goalie_id')) is int and value['goalie_id']>0 and value.get('status') in {'confirmed','projected'}
        if meta['factor_id']=='lineup':
            return all(isinstance(value.get(key),list) and value[key] and all(isinstance(group,list) and group and all(isinstance(p,str) and p.strip() for p in group) for group in value[key]) for key in ('forwards','defense'))
        return True
    if type(value) not in (int,float) or not math.isfinite(value): return False
    bounds = meta['valid_range']
    return not bounds or ((bounds[0] is None or value >= bounds[0]) and
                          (bounds[1] is None or value <= bounds[1]))

def evaluate(snapshot, factor_id, team_id, side, evidence, captured_at, category, code_sha):
    if category not in CATEGORIES or side not in {'home','away'} or type(team_id) is not int or team_id <= 0:
        raise ValueError('invalid category or team')
    if len(code_sha)!=40 or any(c not in '0123456789abcdef' for c in code_sha):
        raise ValueError('invalid code SHA')
    meta = REGISTRY[factor_id]
    cutoff, capture = utc(snapshot['as_of']), utc(captured_at)
    reason = None
    source = None
    published = observed = source_hash = None
    value = None
    age = None
    if meta['implementation'] != 'implemented': reason = 'not_implemented'
    elif snapshot['window_status'] == 'inactive': reason = 'inactive_game'
    elif snapshot['window_status'] == 'pending': reason = 'window_pending'
    elif not evidence: reason = 'source_unavailable'
    elif evidence.get('rejection') in {'conflicting_source_observations','future_information','schedule_target_unverified','schedule_revision_conflict','schedule_history_incomplete','venue_timezone_unverified','venue_coordinates_unverified','goalie_identity_unverified','coverage_unverified','invalid_value','source_unavailable'}:
        source=evidence.get('source'); reason=evidence['rejection']
    else:
        source = evidence.get('source')
        published = evidence.get('source_published_at')
        observed = evidence.get('source_observed_at')
        source_hash = evidence.get('source_sha256')
        try:
            obs = utc(observed)
            pub = utc(published) if published else None
            coverage = utc(evidence['coverage_end_at']) if evidence.get('coverage_end_at') else obs
            age = (cutoff-(pub or obs)).total_seconds()/3600
            if source not in {meta['primary_source'],meta['fallback_source']}: reason = 'unexpected_source'
            elif (pub is not None and pub > obs) or obs > cutoff or coverage > cutoff or obs > capture or coverage > capture or coverage > obs: reason = 'future_information'
            elif evidence.get('postgame') or evidence.get('revised_after_cutoff'): reason = 'postgame_or_revision'
            elif not source_hash or len(source_hash)!=64 or any(c not in '0123456789abcdef' for c in source_hash): reason = 'invalid_source_hash'
            elif meta['factor_id'] in {'goalie_sv','gsax','gsax_100'} and not evidence.get('coverage_end_at'): reason = 'coverage_unverified'
            elif age > meta['max_age_hours']: reason = 'stale_source'
            elif category == 'AUTHENTIC' and (pub is None or snapshot['window_status'] != 'due' or not cutoff-timedelta(minutes=5)<=capture<=cutoff or not evidence.get('immutable_provenance')): reason = 'authentic_provenance_unverified'
            elif not valid_value(meta,evidence.get('value')): reason = 'invalid_value'
            else: value = evidence['value']
        except (ValueError,TypeError,KeyError): reason = 'timestamp_unverified'
    return dict(game_id=snapshot['game_id'],factor_id=factor_id,factor_version=meta['factor_version'],
        registry_version=REGISTRY_VERSION,team_id=team_id,side=side,as_of=snapshot['as_of'],
        scheduled_start_at=snapshot['scheduled_start_at'],source_published_at=published,
        source_observed_at=observed,captured_at=iso(capture),value=value,unit=meta['unit'],
        source=source,data_category=category,quality_status='valid' if reason is None else 'missing',
        missing_reason=reason,source_sha256=source_hash,code_sha=code_sha,
        snapshot_id=snapshot['snapshot_id'],schema_version=SCHEMA_VERSION,age_hours=age)

class RecordSet:
    """In-memory append-only uniqueness, category isolated. Never overwrites."""
    def __init__(self):
        self.records = {}
        self.duplicates = 0
        self.conflicts = 0

    def add(self, row):
        key = tuple(row[k] for k in ('snapshot_id','factor_id','factor_version','team_id','side','data_category'))
        if key in self.records:
            # Execution time is audit metadata, not a change to the input evidence.
            normalized = lambda r: {k:v for k,v in r.items() if k != 'captured_at'}
            if digest(normalized(self.records[key])) == digest(normalized(row)):
                self.duplicates += 1
                return 'duplicate'
            self.conflicts += 1
            return 'conflict'
        self.records[key] = row
        return 'added'
