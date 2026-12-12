"""Experimental sports research transform; no I/O or production integration."""
from math import isfinite

VERSION = "team_relative_goalie_v0"
COEFFICIENT = 0.025

def adjusted_sv(goals_against, shots_against):
    if (type(goals_against) not in (int, float) or type(shots_against) not in (int, float)
            or not isfinite(goals_against) or not isfinite(shots_against)
            or not 0 <= goals_against <= shots_against or shots_against <= 0):
        raise ValueError("invalid goalie sample")
    return 100 * (1 - (goals_against + 12) / (shots_against + 120))

def relative(starter_id, samples):
    """Samples must already be unique, team-matched and verified as-of cutoff."""
    if len(samples) < 2 or starter_id not in samples:
        raise ValueError("missing team or starter sample")
    for ga, sa in samples.values():
        adjusted_sv(ga, sa)
    ga, sa = samples[starter_id]
    team_ga = sum(v[0] for v in samples.values())
    team_sa = sum(v[1] for v in samples.values())
    return adjusted_sv(ga, sa) - adjusted_sv(team_ga, team_sa)

def transform(home, away, home_relative, away_relative):
    values = (home, away, home_relative, away_relative)
    if any(type(v) not in (int, float) or not isfinite(v) for v in values):
        raise ValueError("invalid input")
    if min(home, away) < 0 or max(abs(home_relative), abs(away_relative)) > 100:
        raise ValueError("out of range")
    return (max(0, home - COEFFICIENT * away_relative),
            max(0, away - COEFFICIENT * home_relative))
