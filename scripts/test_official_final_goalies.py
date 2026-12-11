from copy import deepcopy
import importlib.util
import unittest
from datetime import datetime, timezone
from pathlib import Path

spec = importlib.util.spec_from_file_location("audit", Path(__file__).with_name("audit_official_final_goalies.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)

class FinalGoaliesTest(unittest.TestCase):
    def test_final_and_explicit_starter(self):
        box = {"gameState": "OFF", "gameDate": "2026-11-07",
               "awayTeam": {"abbrev": "DAL"}, "homeTeam": {"abbrev": "BOS"},
               "playerByGameStats": {
                   "awayTeam": {"goalies": [{"playerId": 101, "name": {"default": "Goalie A"}, "starter": True, "toi": "60:00"}]},
                   "homeTeam": {"goalies": [{"playerId": 202, "starter": True}]}}}
        result = audit.final_goalies(box)
        self.assertEqual(result["awayTeam"]["startingGoalieId"], 101)
        self.assertTrue(result["homeTeam"]["starterVerified"])
        self.assertIsNone(audit.final_goalies({**box, "gameState": "LIVE"}))
        box["playerByGameStats"]["awayTeam"]["goalies"][0].pop("starter")
        self.assertIsNone(audit.final_goalies(box)["awayTeam"]["startingGoalieId"])

    def test_collection_does_not_modify_predictions(self):
        now = datetime(2026, 11, 8, tzinfo=timezone.utc)
        def fake(path):
            game = {"id": 42, "gameType": 2, "gameState": "OFF", "gameDate": "2026-11-07",
                    "awayTeam": {"abbrev": "DAL"}, "homeTeam": {"abbrev": "BOS"}}
            if path.startswith("score/"):
                return {"games": [game] if path.endswith(game["gameDate"]) else []}
            return {**game, "playerByGameStats": {"awayTeam": {"goalies": []}, "homeTeam": {"goalies": []}}}
        result = audit.collect(days=2, now=now, fetch=fake)
        self.assertEqual(result["summary"]["finalGames"], 1)
        self.assertEqual(result["summary"]["withBothVerifiedStarters"], 0)
        self.assertFalse(result["historicalPredictionMutation"])

if __name__ == "__main__":
    unittest.main()

    def test_incomplete_or_rescheduled_official_response(self):
        now = datetime(2026, 11, 8, tzinfo=timezone.utc)
        record = {"id": 42, "gameType": 2, "gameState": "OFF", "gameDate": "2026-11-07",
                  "awayTeam": {"abbrev": "DAL"}, "homeTeam": {"abbrev": "BOS"}}
        with self.assertRaises(KeyError):
            audit.collect(days=1, now=now, fetch=lambda _: {})
        result = audit.collect(days=1, now=now, fetch=lambda p: (
            {"games": [record]} if p.startswith("score/") else {**record, "gameDate": "2026-11-08"}))
        self.assertEqual(result["summary"]["fetchFailures"], 1)
        self.assertEqual(result["games"], [])

    def test_publication_requires_explicit_official_starter_and_monotonic_window(self):
        now = datetime(2026, 11, 8, tzinfo=timezone.utc)
        away = {"team": "DAL", "participants": [{"playerId": 10, "name": "Example", "starter": True}],
                "startingGoalieId": 10, "starterVerified": True}
        home = {**away, "team": "BOS"}
        game = {"gameId": 42, "gameDate": "2026-11-07", "away": away, "home": home,
                "sourceUrl": "https://www.nhl.com/gamecenter/42/boxscore"}
        previous = {"generatedAt": "2026-11-07T21:00:00Z", "games": [game]}
        candidate = {"generatedAt": "2026-11-07T23:00:00Z", "source": "official_nhl_final_boxscore",
                     "historicalPredictionMutation": False, "games": [game], "failures": [],
                     "summary": {"finalGames": 1, "withBothGoalieParticipants": 1, "fetchFailures": 0}}
        audit.validate_publication(candidate, previous, now)
        mismatch = deepcopy(candidate)
        mismatch["games"][0]["away"]["startingGoalieId"] = 20
        with self.assertRaisesRegex(ValueError, "explicit NHL evidence"):
            audit.validate_publication(mismatch, previous, now)
        with self.assertRaisesRegex(ValueError, "non-monotonic"):
            audit.validate_publication(candidate, candidate, now)
        changed = deepcopy(candidate)
        changed["games"][0]["gameDate"] = "2026-11-06"
        with self.assertRaisesRegex(ValueError, "dropped"):
            audit.validate_publication(changed, previous, now)
