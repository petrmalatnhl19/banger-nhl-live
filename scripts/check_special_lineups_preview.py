"""Read-only validation of independently collected PP/PK units.

The preview writes only a report in the isolated checkout. It never publishes.
"""
import argparse
import datetime as dt
import json
from pathlib import Path
import re
import unicodedata

SPECIAL_SIZES = {"powerplay": 5, "penaltykill": 4}
SPECIAL_FIELDS = frozenset(field + suffix for field in SPECIAL_SIZES
                           for suffix in ("", "PlayerIds", "Source"))

def ordinary_projection(record):
    return {key: value for key, value in record.items() if key not in SPECIAL_FIELDS}

def name_key(name):
    return re.sub(r"[^a-z]", "", unicodedata.normalize("NFKD", name.casefold()))

def validate_special(record, roster, field, now):
    """Require complete independent source evidence and matching official identities."""
    keys = (field, field + "PlayerIds", field + "Source")
    present = [k in record for k in keys]
    if not any(present):
        return False
    if not all(present):
        raise ValueError("partial special-unit evidence")
    size = SPECIAL_SIZES[field]
    units, ids, source = (record[k] for k in keys)
    if not isinstance(source, dict) or source.get("status") != "undated_projection" or source.get("publishedAt") is not None:
        raise ValueError("invalid special-unit source status")
    if not isinstance(source.get("url"), str) or not re.fullmatch(r"https://www\.fsroundup\.com/nhl/line-combinations/[a-z-]+", source["url"]):
        raise ValueError("unexpected special-unit source")
    try:
        retrieved = dt.datetime.fromisoformat(source["retrievedAt"].replace("Z", "+00:00"))
        age = (now - retrieved).total_seconds()
    except (KeyError, AttributeError, TypeError, ValueError):
        raise ValueError("invalid special-unit retrieval time") from None
    if not -120 <= age < 1800:
        raise ValueError("stale or future-dated special-unit retrieval")
    if not isinstance(roster, dict) or not isinstance(roster.get("playerIds"), dict):
        raise ValueError("missing official roster")
    identities = {}
    for role in ("forwards", "defense"):
        if not isinstance(roster.get(role), list):
            raise ValueError("missing official skater group")
        for name in roster[role]:
            if isinstance(name, str):
                pid = roster["playerIds"].get(name)
                if type(pid) is int and pid > 0:
                    identities.setdefault(name_key(name), set()).add(pid)
    if not isinstance(units, list) or not isinstance(ids, list) or len(units) != 2 or len(ids) != 2:
        raise ValueError("incomplete special-unit pair")
    for unit, unit_ids in zip(units, ids):
        if not isinstance(unit, list) or not isinstance(unit_ids, list) or len(unit) != size or len(unit_ids) != size:
            raise ValueError("invalid special-unit size")
        if any(type(pid) is not int or pid <= 0 for pid in unit_ids) or len(set(unit_ids)) != size:
            raise ValueError("invalid special-unit player IDs")
        if any(not isinstance(name, str) or not name.strip() or identities.get(name_key(name)) != {pid}
               for name, pid in zip(unit, unit_ids)):
            raise ValueError("special-unit player not uniquely matched to same-club skater roster")
    return True

def preview(candidate, baseline, rosters, now):
    teams = candidate["teams"]
    if candidate.get("rosterValidated") is not True or len(teams) != 32 or set(teams) != set(baseline) or set(teams) != set(rosters):
        raise ValueError("lineup preview team coverage mismatch")
    result = {"totalTeams": len(teams), "powerplay": 0, "penaltykill": 0, "both": 0,
              "ordinaryChanged": 0, "specialOnlyChanged": 0, "teams": {}}
    for key, team in sorted(teams.items()):
        ordinary_changed = ordinary_projection(team) != ordinary_projection(baseline[key])
        special_changed = any(team.get(k) != baseline[key].get(k) for k in SPECIAL_FIELDS)
        flags = {field: validate_special(team, rosters[key], field, now) for field in SPECIAL_SIZES}
        for field, valid in flags.items():
            result[field] += int(valid)
        result["both"] += int(all(flags.values()))
        result["ordinaryChanged"] += int(ordinary_changed)
        result["specialOnlyChanged"] += int(special_changed and not ordinary_changed)
        result["teams"][key] = {**flags, "ordinaryChanged": ordinary_changed,
                                "specialChanged": special_changed}
    return result

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, required=True)
    args = parser.parse_args()
    def load(path):
        return json.loads(Path(path).read_text(encoding="utf-8"))
    report = preview(load("lineups.json"), load(args.baseline)["teams"],
                     load("nhl_rosters.json")["teams"], dt.datetime.now(dt.timezone.utc))
    Path("special_lineups_preview.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("SPECIAL LINEUPS PREVIEW", json.dumps({k:v for k,v in report.items() if k != "teams"}))

if __name__ == "__main__":
    main()
