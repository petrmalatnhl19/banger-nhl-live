from datetime import date, datetime, timedelta, timezone
import json
import unittest
from unittest.mock import patch

from .goalie_live_pilot import run_live
from .goalie_pilot_receipts import MP, official_pregame, verify_money_puck_proof
from .planner import digest, iso
from .rest_replication import B2B, REST, evaluate


class PilotReceiptsTests(unittest.TestCase):
    def receipt(self, lead=60):
        now = datetime.now(timezone.utc)
        return dict(observed_at=iso(now), body=json.dumps(dict(
            id=2026020514, gameState="FUT", gameScheduleState="OK",
            startTimeUTC=iso(now+timedelta(minutes=lead)),
            homeTeam={"abbrev":"BOS"}, awayTeam={"abbrev":"NJD"})))

    @patch("factor_lab.goalie_live_pilot.acquire_live")
    @patch("factor_lab.goalie_live_pilot.game_receipt")
    def test_outside_window_skips_database(self, receipt, database):
        receipt.return_value = self.receipt(100)
        self.assertEqual(run_live("2026020514", [])["result"]["rejection_reason"],
                         "core41_outside_pregame_window")
        database.assert_not_called()

    def test_official_postponement_rejects(self):
        blob = self.receipt()
        body = json.loads(blob["body"])
        body["gameScheduleState"] = "PPD"
        blob["body"] = json.dumps(body)
        with self.assertRaisesRegex(ValueError, "nhl_game_not_in_pregame_state"):
            official_pregame("2026020514", blob)

    @patch("factor_lab.goalie_live_pilot.fetch_roster")
    @patch("factor_lab.goalie_live_pilot.acquire_live")
    @patch("factor_lab.goalie_live_pilot.game_receipt")
    def test_archive_conflict_stops_before_roster_fetch(self, receipt, database, roster):
        receipt.return_value = self.receipt()
        schedule = official_pregame("2026020514", receipt.return_value)
        recorded = dict(schedule, home_team="DAL")
        database.return_value = dict(schedules=[recorded], components_observed_at=schedule["fetched_at"])
        self.assertEqual(run_live("2026020514", [])["result"]["rejection_reason"],
                         "official_schedule_archive_mismatch")
        roster.assert_not_called()

    def test_reject_partial_or_mixed_source(self):
        url = MP + "8474596.csv"
        proof = dict(source_url=url, games=[dict(game_id="2026020500", shots_against=24, goals_against=3)])
        row = dict(goalie_id="8474596", team_code="NJD", coverage_manifest=proof,
                   coverage_source_sha256=digest(proof))
        raw = ("season,situation,playerTeam,gameId,playerId,ongoal,goals\n"
               "2026,all,NJD,2026020500,8474596,24,3\n")
        receipt = dict(url=url, body=raw, observed_at="2026-12-12T12:00:00Z", sha256="test")
        self.assertEqual(verify_money_puck_proof(row, 2026, receipt)["url"], url)
        with self.assertRaisesRegex(ValueError, "mixed_or_unbound"):
            verify_money_puck_proof(row, 2026, dict(receipt, url="https://api-web.nhle.com/"))
        with self.assertRaisesRegex(ValueError, "do_not_match"):
            verify_money_puck_proof(row, 2026, dict(receipt, body=raw.replace(",24,3",",25,3")))


class RestRegistryTests(unittest.TestCase):
    def test_nested_models_use_same_complete_test_games(self):
        data = []
        for year in (2024,2025):
            for i in range(10):
                features = dict.fromkeys(REST+B2B, i%2)
                features.update(rating=i-5,home=1)
                if i == 9:
                    features["rest"] = None
                data.append(dict(game=dict(id=year*10**6+20_001+i, neutral=False,
                                           day=date(year,10,1)+timedelta(days=i)),
                                 sides={"home":{"b2b":i%2},"away":{"b2b":0}},
                                 features=features,margin=i%4-1))
        result = evaluate(data,2024,2025)
        self.assertEqual(result["possible_test"],10)
        self.assertEqual(result["rest_increment"]["n"],9)
        self.assertEqual(result["back_to_back_increment"]["n"],9)
        self.assertEqual(sum(x["n"] for x in result["margin_residual_after_rest_by_b2b"].values()),9)
