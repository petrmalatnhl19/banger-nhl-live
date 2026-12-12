"""Current NHL game receipts and source-isolated MoneyPuck ledger verification."""

import csv
from datetime import datetime, timezone
from hashlib import sha256
import io
import json
import re
from urllib.request import Request, urlopen

from .goalie_ledger_audit import counts
from .planner import digest, iso
from .team_relative_goalie_identity import require

NHL = "https://api-web.nhle.com/v1/gamecenter/"
MP = "https://moneypuck.com/moneypuck/playerData/careers/gameByGame/regular/goalies/"
MAX_BYTES = 3_000_000


def source_receipt(url):
    request = Request(url, headers={"User-Agent": "BangerNHLResearch/1.0"})
    with urlopen(request, timeout=12) as response:
        require(url == response.geturl(), "unexpected_source_redirect")
        content = response.read(MAX_BYTES + 1)
    require(len(content) <= MAX_BYTES, "pilot_source_response_too_large")
    return dict(url=url, observed_at=iso(datetime.now(timezone.utc)), sha256=sha256(content).hexdigest(),
                body=content.decode("utf-8-sig"))


def official_pregame(game_id, receipt):
    raw = json.loads(receipt["body"])
    require(str(raw["id"]) == game_id and raw["gameState"] in {"FUT", "PRE"}
            and raw["gameScheduleState"] == "OK", "nhl_game_not_in_pregame_state")
    return dict(game_id=game_id, fetched_at=receipt["observed_at"], kickoff_at=raw["startTimeUTC"],
                home_team=raw["homeTeam"]["abbrev"], away_team=raw["awayTeam"]["abbrev"],
                source="official_nhl_schedule")


def game_receipt(game_id):
    require(re.fullmatch(r"[0-9]{10}", game_id), "invalid_nhl_game_id")
    return source_receipt(f"{NHL}{game_id}/landing")


def verify_money_puck_proof(row, season, receipt):
    """Check quantities and complete game IDs without inferring proof timestamps."""
    proof = row["coverage_manifest"]
    goalie_id = str(row["goalie_id"])
    src = f"{MP}{goalie_id}.csv"
    require(receipt["url"] == src == proof["source_url"], "mixed_or_unbound_goalie_stat_source")
    require(digest(proof) == row["coverage_source_sha256"], "invalid_coverage_manifest_hash")
    ledger = {}
    for stat in csv.DictReader(io.StringIO(receipt["body"])):
        if (stat["season"], stat["situation"], stat["playerTeam"]) != (str(season), "all", row["team_code"]):
            continue
        game = stat["gameId"]
        require(stat["playerId"] == goalie_id and game not in ledger, "invalid_moneypuck_game_identity")
        ledger[game] = counts(stat["ongoal"], stat["goals"])
    declared = {str(g["game_id"]): (g["shots_against"], g["goals_against"]) for g in proof["games"]}
    require(ledger and len(declared) == len(proof["games"]) and ledger == declared,
            "moneypuck_game_rows_do_not_match_manifest")
    return {key: receipt[key] for key in ("url", "observed_at", "sha256")}


def money_puck_proofs(bundle, game_id):
    receipts, rejected = {}, {}
    season = int(game_id[:4])
    for row in bundle["goalies"]:
        if not row.get("coverage_manifest"):
            continue
        identifier = str(row["id"])
        goalie_id = str(row["goalie_id"])
        try:
            require(re.fullmatch(r"[1-9][0-9]{6}", goalie_id), "invalid_nhl_goalie_id")
            receipt = source_receipt(f"{MP}{goalie_id}.csv")
            receipts[identifier] = verify_money_puck_proof(row, season, receipt)
        except (ValueError, KeyError, TypeError, OSError, ArithmeticError) as exc:
            rejected[identifier] = str(exc)
            row.pop("coverage_manifest", None)
            row.pop("coverage_source_sha256", None)
    return dict(accepted=receipts, rejected=rejected)
