"""Venue-to-venue displacement research, not actual travel or physiological fatigue."""
import math
import re
from datetime import date
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from .planner import utc,digest

ZONE_ALIASES={'US/Eastern':'America/New_York','US/Central':'America/Chicago',
              'US/Mountain':'America/Denver','US/Pacific':'America/Los_Angeles'}

def canonical_zone(name):
    return ZONE_ALIASES.get(name,name)

def zone_offset(row, instant):
    zone=ZoneInfo(canonical_zone(row['zone']))
    # Validate the source offset at its own scheduled kickoff; compare zones at
    # a common reference instant to avoid counting seasonal clock changes.
    actual=utc(row['start']).astimezone(zone).strftime('%z')
    if not isinstance(row.get('offset'),str) or not re.fullmatch(r'[+-]\d{2}:\d{2}',row['offset']) or row['offset'].replace(':','')!=actual:
        raise ValueError('venue offset mismatch')
    return instant.astimezone(zone).utcoffset().total_seconds()/3600

def timezone_change(previous,target):
    try:
        instant=utc(target['start'])
        return zone_offset(target,instant)-zone_offset(previous,instant)
    except (ValueError,TypeError,KeyError,ZoneInfoNotFoundError): return None

def great_circle_km(a,b):
    lat1,lon1,lat2,lon2=map(math.radians,(*a,*b))
    h=math.sin((lat2-lat1)/2)**2+math.cos(lat1)*math.cos(lat2)*math.sin((lon2-lon1)/2)**2
    return round(6371.0088*2*math.asin(math.sqrt(min(1,max(0,h)))),3)

class VenueCatalog:
    """Explicit locally supplied licensed coordinates; no geocoding or guesses."""
    def __init__(self,payload):
        if not isinstance(payload,dict) or not isinstance(payload.get('venues'),list) or len(payload['venues'])>200:
            raise ValueError('invalid venue catalog')
        self.rows={}
        for r in payload['venues']:
            key=(r['venue'],canonical_zone(r['zone'])); coords=(r['latitude'],r['longitude'])
            if not all(isinstance(v,str) and v.strip() for v in key) or key in self.rows: raise ValueError('duplicate or invalid venue')
            if not all(type(v) in (int,float) and math.isfinite(v) for v in coords) or not (-90<=coords[0]<=90 and -180<=coords[1]<=180): raise ValueError('invalid coordinates')
            if not isinstance(r.get('source_url'),str) or not r['source_url'].startswith('https://') or not isinstance(r.get('license'),str) or not r['license'].strip(): raise ValueError('missing source provenance')
            if date.fromisoformat(r['valid_from'])>date.fromisoformat(r['valid_to']): raise ValueError('invalid venue validity')
            utc(r['observed_at']); self.rows[key]=r

    def lookup(self,row,cutoff):
        r=self.rows.get((row.get('venue'),canonical_zone(row.get('zone'))))
        if r is None or utc(r['observed_at'])>utc(cutoff): return None
        if not date.fromisoformat(r['valid_from'])<=date.fromisoformat(row['day'])<=date.fromisoformat(r['valid_to']): return None
        return r

    def distance(self,previous,target,cutoff):
        a,b=self.lookup(previous,cutoff),self.lookup(target,cutoff)
        if a is None or b is None: return None
        return dict(value=great_circle_km((a['latitude'],a['longitude']),(b['latitude'],b['longitude'])),
            observed_at=max((a['observed_at'],b['observed_at']),key=utc),source_sha256=digest([a,b]))
