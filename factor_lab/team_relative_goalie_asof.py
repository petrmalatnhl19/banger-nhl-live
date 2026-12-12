"""Strict selection of supplied historical snapshots; no network or writes."""
from datetime import datetime
from factor_lab.team_relative_goalie_v0 import adjusted_sv, relative

def utc(value):
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if dt.tzinfo is None or dt.utcoffset() is None:
        raise ValueError("timezone required")
    return dt

def select_samples(rows, team, prediction_at, kickoff_at):
    cutoff = utc(prediction_at)
    if cutoff >= utc(kickoff_at):
        raise ValueError("prediction not pregame")
    chosen = {}
    seen = {}
    for row in rows:
        if row["team_code"] != team or row["situation"] != "all":
            continue
        stamp = utc(row["fetched_at"])
        if stamp > cutoff:
            continue
        gid = row["goalie_id"]
        if not isinstance(gid, str) or not gid.isascii() or not gid.isdigit():
            raise ValueError("invalid NHL goalie ID")
        sample = (row["goals_against"], row["shots_against"])
        adjusted_sv(*sample)
        key = (stamp, int(row["id"]))
        identity = (gid, key)
        if identity in seen and seen[identity] != sample:
            raise ValueError("conflicting snapshot")
        seen[identity] = sample
        old = chosen.get(gid)
        if old is None or key > old[0]:
            chosen[gid] = (key, sample)
    return {gid: value[1] for gid, value in chosen.items()}

def team_relative(rows, team, starter_id, prediction_at, kickoff_at):
    return relative(starter_id, select_samples(rows, team, prediction_at, kickoff_at))
