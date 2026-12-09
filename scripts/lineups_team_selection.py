"""Pure selection policy for roster-validated lineup candidates.

Retained records are historical evidence, not fresh roster verification.
The publication gate remains authoritative.
"""
from copy import deepcopy
from datetime import datetime, timedelta, timezone


def timestamp(record, now):
    try:
        value = datetime.fromisoformat(record["publishedAt"].replace("Z", "+00:00"))
        if value.tzinfo is None or value > now + timedelta(minutes=2):
            return None
        return value
    except (KeyError, AttributeError, TypeError, ValueError):
        return None


def complete(record):
    f, d = record.get("forwards", []), record.get("defense", [])
    a = record.get("projectedAlignment") or {}
    players = []
    for rows, size in ((f, 3), (d, 2)):
        if not isinstance(rows, list):
            return False
        for row in rows:
            if not isinstance(row, list) or len(row) != size or any(not isinstance(p, str) or not p.strip() for p in row):
                return False
            players.extend(p.strip().casefold() for p in row)
    if a:
        if not isinstance(a, dict) or (a.get("forwards"), a.get("defense")) != (11, 7) or (len(f), len(d)) != (3, 3) or record.get("partialFormations"):
            return False
        for field, count in (("extraForwardUnit", 2), ("extraDefenders", 1)):
            unit = a.get(field)
            if not isinstance(unit, list) or len(unit) != count or any(not isinstance(p, str) or not p.strip() for p in unit):
                return False
            players.extend(p.strip().casefold() for p in unit)
    elif (len(f), len(d)) != (4, 3):
        return False
    return len(players) == len(set(players))


def select_team(candidate, previous, now):
    """Return a copied record and decision; candidate must be roster-validated."""
    if now.tzinfo is None:
        raise ValueError("timezone-aware clock required")
    old_stamp = timestamp(previous or {}, now)
    new_stamp = timestamp(candidate or {}, now)
    reason = None
    if candidate is None:
        reason = "candidate_unavailable"
    elif new_stamp is None:
        reason = "candidate_timestamp_invalid"
    elif now - new_stamp > timedelta(hours=72):
        reason = "candidate_historical"
    elif old_stamp is not None and new_stamp < old_stamp:
        reason = "candidate_older"
    elif previous and complete(previous) and not complete(candidate):
        reason = "candidate_coverage_regression"
    if reason is None:
        return deepcopy(candidate), "accepted"
    if previous is not None and old_stamp is not None:
        return deepcopy(previous), reason
    return None, reason


def select_snapshot(candidates, baseline, expected_teams, now):
    """Fail closed on unknown teams or missing usable evidence."""
    expected = set(expected_teams)
    if len(expected) != 32 or (set(candidates) | set(baseline)) - expected:
        raise ValueError("unexpected team coverage")
    selected, decisions = {}, {}
    for key in sorted(expected):
        record, reason = select_team(candidates.get(key), baseline.get(key), now)
        if record is None:
            raise ValueError("no usable projection for " + key)
        selected[key] = record
        decisions[key] = reason
    return selected, decisions


def apply_special_units(selected, verified, baseline):
    """Update independent, roster-verified special units without changing 5v5.

    Missing or unverified units are removed from the selected snapshot.
    Removal alone does not authorize a new publication.
    """
    fields = tuple(field + suffix for field in ("powerplay", "penaltykill")
                   for suffix in ("", "PlayerIds", "Source"))
    changed = False
    for key, record in selected.items():
        incoming = {field: deepcopy(verified.get(key, {})[field])
                    for field in fields if field in verified.get(key, {})}
        previous = baseline.get(key, {})
        if any(field in incoming and incoming[field] != previous.get(field)
               for field in fields):
            changed = True
        for field in fields:
            record.pop(field, None)
        record.update(incoming)
    return changed
