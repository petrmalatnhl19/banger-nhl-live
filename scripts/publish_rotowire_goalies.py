"""Publish schedule-verified RotoWire goalie starts without losing full roster coverage."""
import datetime
import json
from pathlib import Path

try:
    from scripts.data_13_game_identity import reconcile_source_claims
except ModuleNotFoundError as exc:
    if exc.name != "scripts":
        raise
    from data_13_game_identity import reconcile_source_claims

ROOT = Path(__file__).resolve().parent.parent
def read(name):
    with (ROOT / name).open(encoding="utf-8") as file:
        return json.load(file)

def preserve_explicit_confirmation(record):
    """Never manufacture an explicit confirmation basis from a timestamp alone."""
    record = dict(record)
    if record.get("status") == "confirmed":
        if record.get("confirmationBasis") != "explicit_pregame_report" or not isinstance(record.get("confirmationEvidence"), str) or not record["confirmationEvidence"].strip():
            # A displayed status label without supporting evidence is a projection.
            record["status"] = "projected"
            record.pop("confirmationBasis", None)
            record.pop("confirmationEvidence", None)
    else:
        record.pop("confirmationBasis", None)
        record.pop("confirmationEvidence", None)
    return record


def is_upcoming(item, checked_at, now):
    """Use absolute kickoff, not a calendar-day cutoff."""
    try:
        start = datetime.datetime.fromisoformat(item["startTimeUTC"].replace("Z", "+00:00"))
        observed = datetime.datetime.fromisoformat(checked_at.replace("Z", "+00:00"))
        return all(t.tzinfo is not None for t in (start, observed, now)) and observed <= now < start
    except (KeyError, TypeError, ValueError, AttributeError):
        return False


def supersedes_older_projection(existing, incoming, checked_at):
    """Allow a dated explicit report to supersede an earlier public projection."""
    if (existing.get("status") != "projected" or existing.get("confirmationBasis")
            or existing.get("confirmationEvidence") or existing.get("gameId") != incoming["gameId"]
            or existing.get("date") != incoming["date"]):
        return False
    old_id = str(existing.get("goalieId", ""))
    new_id = str(incoming.get("goalieId", ""))
    if not (old_id.isdecimal() and new_id.isdecimal()) or int(old_id) <= 0 or int(new_id) <= 0 or int(old_id) == int(new_id):
        return False
    try:
        prior, current, observed = [
            datetime.datetime.fromisoformat(value.replace("Z", "+00:00"))
            for value in (existing.get("sourcePublishedAt"), incoming.get("sourcePublishedAt"), checked_at)
        ]
    except (AttributeError, TypeError, ValueError):
        return False
    return all(stamp.tzinfo is not None for stamp in (prior, current, observed)) and prior < current <= observed


def main():
    diagnostic = read("rotowire_goalies_diagnostic.json")
    catalog = read("nhl_rosters.json")["teams"]
    if diagnostic.get("matchedCount", 0) < 10:
        raise SystemExit("RotoWire coverage too low; preserving existing data")
    names = {team["abbrev"]: {name.casefold() for name in team.get("goalies", [])}
             for team in catalog.values()}
    # NHL roster identity is independent of whether the goalie is confirmed to start.
    ids = {team["abbrev"]: {name.casefold(): str(team.get("playerIds", {}).get(name))
             for name in team.get("goalies", []) if team.get("playerIds", {}).get(name)}
           for team in catalog.values()}
    now = datetime.datetime.now(datetime.timezone.utc)
    # Shared starter feed is owned by the UTC-day collector.
    today = now.date().isoformat()
    by_game = {}
    for item in diagnostic["matches"]:
        if item["goalie"].casefold() not in names.get(item["team"], set()):
            continue
        if item["status"] not in ("confirmed", "projected"):
            continue
        if not is_upcoming(item, diagnostic.get("checkedAt"), now):
            continue
        key = (item["date"], item["team"], item["gameId"])
        by_game.setdefault(key, []).append(item)
    valid = []
    conflicts = [issue for issue in diagnostic.get("gameIdentityIssues", [])
                 if issue.get("reason") in ("conflicting_goalies", "conflicting_status") and issue.get("date")]
    for key, items in sorted(by_game.items()):
        distinct = {(item["goalie"], item["status"]) for item in items}
        if len(distinct) != 1:
            conflicts.append({"date": key[0], "team": key[1], "gameId": key[2],
                              "reason": "conflicting RotoWire rows"})
            continue
        record = dict(items[0])
        goalie_id = ids.get(record["team"], {}).get(record["goalie"].casefold())
        if goalie_id and goalie_id.isdecimal():
            record["goalieId"] = goalie_id
        # Preserve only explicitly sourced confirmation metadata. A timestamp alone
        # does not prove that the report explicitly confirmed a starter.
        record = preserve_explicit_confirmation(record)
        valid.append(record)
    output = {"updatedAt": now.isoformat(), "source": diagnostic["source"],
              "goalieCount": len(valid), "games": valid, "conflicts": conflicts}
    with (ROOT / "rotowire_goalies.json").open("w", encoding="utf-8") as file:
        json.dump(output, file, ensure_ascii=False, indent=2)
    starters = read("starting_goalies.json")
    if starters.get("date") != today:
        print("Starter feed date mismatch; only future RotoWire feed published")
        return
    entries = starters.setdefault("teams", {})
    for conflict in conflicts:
        if conflict.get("date") == today:
            entries.pop(conflict["team"], None)
    for item in valid:
        if item["date"] != today:
            continue
        abbr = item["team"]
        # Do not republish a projected goalie after the specialist/NHL collector
        # already rejected contradictory evidence for this team.
        prior_conflicts = [issue for issue in starters.get("conflicts", [])
                           if issue.get("team") == abbr and issue.get("date", today) == today
                           and issue.get("gameId", item["gameId"]) == item["gameId"]]
        evidenced_confirmation = (
            item["status"] == "confirmed"
            and item.get("confirmationBasis") == "explicit_pregame_report"
            and isinstance(item.get("confirmationEvidence"), str)
            and bool(item["confirmationEvidence"].strip())
        )
        if prior_conflicts and not (evidenced_confirmation and all(c.get("gameId") == item["gameId"] for c in prior_conflicts)):
            entries.pop(abbr, None)
            continue
        existing = entries.get(abbr)
        if (existing and evidenced_confirmation and not prior_conflicts
                and supersedes_older_projection(existing, item, diagnostic.get("checkedAt"))):
            existing = None
        # DATA-13: compare claims only when both reference the same verified game.
        # Older specialist records may lack gameId; retain legacy behavior for those.
        if existing and existing.get("gameId") is not None:
            previous = {"gameId": existing["gameId"], "date": existing.get("date"),
                        "team": abbr, "goalie": existing.get("name"),
                        "status": existing.get("status"),
                        "confirmationBasis": existing.get("confirmationBasis"),
                        "confirmationEvidence": existing.get("confirmationEvidence")}
            incoming = {"gameId": item["gameId"], "date": item["date"],
                        "team": abbr, "goalie": item["goalie"],
                        "status": item["status"],
                        "confirmationBasis": item.get("confirmationBasis"),
                        "confirmationEvidence": item.get("confirmationEvidence")}
            resolved, reason = reconcile_source_claims([previous, incoming])
            if reason:
                conflicts.append({"date": today, "team": abbr, "gameId": item["gameId"],
                                  "reason": "cross_source_" + reason,
                                  "previous": existing["name"], "rotowire": item["goalie"]})
                # Do not discard an already evidenced confirmation on disagreement.
                if (existing.get("status") == "confirmed" and existing.get("confirmationBasis") == "explicit_pregame_report" and existing.get("confirmationEvidence")):
                    continue
                entries.pop(abbr, None)
                continue
            if resolved["status"] == "confirmed" and existing.get("status") == "confirmed":
                # Keep the original source and its confirmation evidence.
                continue
            item = {**item, "status": resolved["status"],
                    **({"confirmationBasis": resolved["confirmationBasis"],
                        "confirmationEvidence": resolved["confirmationEvidence"]}
                       if resolved["status"] == "confirmed" else {})}
        # An existing evidenced confirmation must never be replaced by a projection.
        if existing and existing.get("status") == "confirmed" and existing.get("confirmationEvidence") and item["status"] != "confirmed":
            continue
        # A specialist confirmation takes precedence over a projection.
        # Conflicting unconfirmed projections are suppressed, not guessed.
        if existing and existing["name"].casefold() != item["goalie"].casefold():
            # A conflicting incoming confirmation must not override a different
            # projection without resolving the underlying source disagreement.
            # Keep only an already evidenced confirmation; otherwise fail closed.
            if not (existing.get("status") == "confirmed"
                    and existing.get("confirmationBasis") == "explicit_pregame_report"
                    and isinstance(existing.get("confirmationEvidence"), str)
                    and existing["confirmationEvidence"].strip()):
                entries.pop(abbr, None)
            conflicts.append({"date": today, "team": abbr, "gameId": item["gameId"], "reason": "source disagreement",
                              "rotowire": item["goalie"], "previous": existing["name"]})
            continue
        entries[abbr] = {"name": item["goalie"], "status": item["status"],
                         "date": today, "source": item.get("source") or diagnostic["source"],
                         **{k: item[k] for k in ("goalieId", "sourcePublishedAt") if k in item},
                         "sourceLabel": "RotoWire", "checkedAt": diagnostic.get("checkedAt", now.isoformat()),
                         "gameId": item["gameId"],
                         **({"confirmationBasis": item["confirmationBasis"],
                             "confirmationEvidence": item["confirmationEvidence"]}
                            if item["status"] == "confirmed" and item.get("confirmationEvidence")
                            and item.get("confirmationBasis") == "explicit_pregame_report" else {})}
    # The published source contains upcoming games only. A retained RotoWire
    # confirmation can otherwise outlive its source row after puck drop and
    # prevent the entire lineup and goalie update from passing publication CI.
    source_keys = {(item["team"], item["date"], str(item["gameId"]), item["goalie"].casefold())
                   for item in valid if item["date"] == today}
    for team, entry in list(entries.items()):
        is_rotowire = (entry.get("sourceLabel") == "RotoWire" or
                       str(entry.get("source", "")).startswith("https://www.rotowire.com/hockey/"))
        key = (team, entry.get("date"), str(entry.get("gameId")), str(entry.get("name", "")).casefold())
        if is_rotowire and key not in source_keys:
            del entries[team]
    confirmed_teams = {(item["team"], item["gameId"], item["date"]) for item in valid if item["date"] == today
                       and item["status"] == "confirmed"
                       and item.get("confirmationBasis") == "explicit_pregame_report"
                       and isinstance(item.get("confirmationEvidence"), str)
                       and item["confirmationEvidence"].strip()
                       and entries.get(item["team"], {}).get("name", "").casefold() == item["goalie"].casefold()}
    # A verified confirmation resolves older projection disagreements for that team.
    starters["conflicts"] = [issue for issue in starters.get("conflicts", [])
                             if (issue.get("team"), issue.get("gameId"), issue.get("date")) not in confirmed_teams] + [c for c in conflicts if c.get("date") == today and c not in starters.get("conflicts", [])]
    starters["updatedAt"] = now.isoformat()
    # DATA-12: do not reintroduce the deprecated "ok" state or imply complete coverage.
    starters["status"] = "partial" if entries else "unavailable"
    with (ROOT / "starting_goalies.json").open("w", encoding="utf-8") as file:
        json.dump(starters, file, ensure_ascii=False, indent=2)
    print("RotoWire verified future/current starts:", len(valid), "today:", sum(x["date"] == today for x in valid))

if __name__ == "__main__":
    main()
