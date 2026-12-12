"""Research-only starter identity using official roster and CORE 4.3 evidence."""

import hashlib
import json
import re
import unicodedata
from datetime import timedelta
from urllib.parse import urlsplit

from .planner import digest, utc

MAX_ROSTER_AGE = timedelta(hours=24)
MAX_OBSERVATION_AGE = timedelta(hours=12)


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def name_key(name):
    decomposed = unicodedata.normalize("NFKD", name).casefold()
    return "".join(char for char in decomposed if char.isalpha())


def latest(rows, time_key, signature, reason):
    if not rows:
        return None
    stamps = [(time_key(row), row) for row in rows]
    newest = max(stamp for stamp, _ in stamps)
    tied = [row for stamp, row in stamps if stamp == newest]
    require(len({signature(row) for row in tied}) == 1, reason)
    return min(tied, key=digest)


def timeline(row, cutoff, *fields):
    """Check acquisition and archival availability separately from event times."""
    moments = [utc(row[field]) for field in fields]
    require(moments == sorted(moments), "invalid_source_timeline")
    return moments[-1] <= cutoff


def rotowire_url(url, *, article=False):
    parsed = urlsplit(url)
    return (parsed.scheme == "https"
            and parsed.netloc in {"rotowire.com", "www.rotowire.com"}
            and (not article or parsed.path.startswith("/hockey/headlines/")))


def same_game_team(rows, game_id, team):
    return [row for row in rows
            if str(row["game_id"]) == game_id and row["team_code"] == team]


def official_rosters(rows, teams, cutoff):
    """Use complete goalie lists from timestamped official NHL roster receipts.

    Require the original response bytes as a UTF-8 string and use the NHL IDs
    contained in the goalie section. Receipt times need trusted collection.
    """
    rosters = {}
    membership = {}
    for team in sorted({row["team_code"] for row in rows} | set(teams)):
        candidates = [row for row in rows if row["team_code"] == team
                      and timeline(row, cutoff, "fetched_at", "verified_at")
                      and cutoff - utc(row["fetched_at"]) <= MAX_ROSTER_AGE]
        roster = latest(candidates, lambda row: utc(row["fetched_at"]),
                        lambda row: row["source_sha256"], "conflicting_official_rosters")
        if roster is None:
            require(team not in teams, "missing_fresh_official_roster")
            continue
        require(roster["source_url"] == f"https://api-web.nhle.com/v1/roster/{team}/current"
                and hashlib.sha256(roster["response_body"].encode()).hexdigest() == roster["source_sha256"],
                "invalid_official_roster_provenance")
        by_name = {}
        for goalie in json.loads(roster["response_body"])["goalies"]:
            goalie_id = str(goalie["id"])
            key = name_key(goalie["firstName"]["default"] + " " + goalie["lastName"]["default"])
            require(re.fullmatch(r"[1-9][0-9]{6}", goalie_id) and key
                    and goalie_id not in membership and key not in by_name,
                    "ambiguous_official_roster_identity")
            membership[goalie_id] = team
            by_name[key] = goalie_id
        require(by_name, "empty_official_goalie_roster")
        rosters[team] = (roster, by_name)
    return rosters, membership


def resolve_starter(bundle, game_id, team, cutoff, roster):
    observed = [row for row in same_game_team(bundle["observations"], game_id, team)
                if timeline(row, cutoff, "source_snapshot_at", "observed_at", "created_at")
                and cutoff - utc(row["source_snapshot_at"]) <= MAX_OBSERVATION_AGE]
    observation = latest(
        observed, lambda row: utc(row["observed_at"]),
        lambda row: (name_key(row["goalie_name"] or ""), row["observed_status"],
                     str(row.get("article_goalie_id"))),
        "conflicting_latest_starter_observations")
    require(observation is not None, "missing_pregame_starter_observation")
    require(observation["observed_status"] in {"confirmed", "projected"}, "unknown_starter")
    require(rotowire_url(observation["source_url"]), "invalid_starter_observation_source")
    receipt, names = roster
    name = name_key(observation["goalie_name"])
    goalie_id = names.get(name)
    require(goalie_id is not None, "starter_not_on_official_roster")

    mappings = [row for row in bundle["identities"]
                if row["team_code"] == team and name_key(row["goalie_name"]) == name
                and row["source"] == "moneypuck_season_csv"
                and utc(row["observed_at"]) <= cutoff]
    mapping = latest(mappings, lambda row: utc(row["observed_at"]),
                     lambda row: str(row["goalie_id"]), "conflicting_identity_map")
    require(mapping is not None and str(mapping["goalie_id"]) == goalie_id,
            "official_roster_identity_map_mismatch")
    article_id = observation.get("article_goalie_id")
    require(article_id is None or str(article_id) == goalie_id, "observation_identity_conflict")

    verified = [row for row in same_game_team(bundle["starters"], game_id, team)
                if row["source_name"] == "RotoWire" and row["evidence_status"] == "confirmed"
                and row.get("article_text") and rotowire_url(row["source_url"], article=True)
                and all(row.get(field) for field in ("source_published_at", "source_snapshot_at",
                                                      "observed_at", "verified_at", "created_at"))
                and timeline(row, cutoff, "source_published_at", "source_snapshot_at",
                             "observed_at", "verified_at", "created_at")]
    require(all(str(row["goalie_id"]) == goalie_id for row in verified),
            "conflicting_verified_starters")
    evidence = latest(verified, lambda row: utc(row["verified_at"]),
                      lambda row: str(row["goalie_id"]), "conflicting_verified_starters")
    status = observation["observed_status"]
    if status == "confirmed":
        require(any(row["source_url"] == observation["source_url"]
                    and utc(row["source_published_at"]) == utc(observation["article_published_at"])
                    for row in verified if observation.get("article_published_at")),
                "confirmation_without_verified_pregame_article")
        evidence = latest([row for row in verified if row["source_url"] == observation["source_url"]
                           and utc(row["source_published_at"]) == utc(observation["article_published_at"])],
                          lambda row: utc(row["verified_at"]), lambda row: str(row["goalie_id"]),
                          "conflicting_verified_starters")
    for row in same_game_team(bundle.get("shadow_inputs", []), game_id, team):
        if (utc(row["prediction_at"]) == cutoff
                and timeline(row, cutoff, "prediction_at", "captured_at")
                and row.get("goalie_id") is not None):
            require(str(row["goalie_id"]) == goalie_id
                    and row.get("starter_status") in {None, status},
                    "shadow_input_identity_or_status_conflict")
    return dict(goalie_id=goalie_id, team_code=team, status=status,
                official_roster=receipt, identity_map=mapping,
                observation=observation, verified_confirmation=evidence)
