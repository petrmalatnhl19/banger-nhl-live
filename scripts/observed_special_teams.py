"""Observed regulation 5-on-4/4-on-5 combinations from official NHL shifts.

Not a penalty clock, a prediction or a reconstructed PP1/PP2 depth chart.
Only count intervals with both goalies present and exactly five vs four
skaters. Ignore overtime, empty-net situations and ambiguous counts.
"""
from collections import Counter
from .probe_official_shift_data import clock, inspect

MIN_SECONDS = 10

def observed_units(game, box, shifts):
    evidence = inspect(game, box, shifts)
    codes = [game[side]["abbrev"] for side in ("awayTeam", "homeTeam")]
    names = {}
    roles = {}
    for side, code in zip(("awayTeam", "homeTeam"), codes):
        groups = box["playerByGameStats"][side]
        for field in ("forwards", "defense", "goalies"):
            for player in groups[field]:
                pid = player["playerId"]
                label = player.get("name")
                if isinstance(label, dict):
                    label = label.get("default")
                names[pid] = label if isinstance(label, str) and label.strip() else None
                roles[pid] = (code, field == "goalies")
    # If either side lacks regulation evidence, no numerical strength is reliable.
    if not all(item["available"] for item in evidence.values()):
        return {code: {"available": False, "reason": "incomplete_game_shift_evidence"} for code in codes}
    result = {code: {"powerplay": Counter(), "penaltykill": Counter(),
                     "excludedSeconds": 0} for code in codes}
    for period in (1, 2, 3):
        # Union duplicate or overlapping shifts of an individual player.
        # Half-open intervals avoid double-counting substitution boundaries.
        intervals = {}
        for row in shifts["data"]:
            if row.get("typeCode") != 517 or row.get("period") != period:
                continue
            start, end = clock(row["startTime"]), clock(row["endTime"])
            if end > start:
                intervals.setdefault(row["playerId"], set()).add((start, end))
        bounds = sorted({0, 1200, *(t for rows in intervals.values() for span in rows for t in span)})
        for start, end in zip(bounds, bounds[1:]):
            duration = end - start
            active = {code: {False: [], True: []} for code in codes}
            for pid, rows in intervals.items():
                if any(a <= start and end <= b for a, b in rows):
                    code, goalie = roles[pid]
                    active[code][goalie].append(pid)
            a, b = codes
            counts = tuple(len(active[code][False]) for code in codes)
            if any(len(active[code][True]) != 1 for code in codes) or counts not in ((5, 4), (4, 5)):
                continue
            pp, pk = (a, b) if counts == (5, 4) else (b, a)
            # Ignore tiny intervals of uncertain substitution timing.
            # Do not stitch different personnel groups into a single unit.
            if duration < 2:
                for code in codes:
                    result[code]["excludedSeconds"] += duration
                continue
            result[pp]["powerplay"][tuple(sorted(active[pp][False]))] += duration
            result[pk]["penaltykill"][tuple(sorted(active[pk][False]))] += duration
    output = {}
    for code, record in result.items():
        entry = {"available": evidence[code]["available"],
                 "excludedShortIntervalSeconds": record["excludedSeconds"]}
        for field in ("powerplay", "penaltykill"):
            counts = record[field]
            entry[field] = {
                "observedSeconds": sum(counts.values()),
                "combinations": [
                    {"playerIds": list(ids), "names": [names[pid] for pid in ids], "seconds": seconds}
                    for ids, seconds in sorted(counts.items(), key=lambda item: (-item[1], item[0]))
                    if seconds >= MIN_SECONDS and all(names[pid] for pid in ids)
                ][:5]
            }
        output[code] = entry
    return output
