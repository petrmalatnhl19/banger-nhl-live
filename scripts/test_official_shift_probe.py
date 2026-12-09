import datetime as dt
import unittest
from copy import deepcopy
from scripts.probe_official_shift_data import clock, inspect, latest_games

class OfficialShiftProbeTests(unittest.TestCase):
    def setUp(self):
        self.game = {"id": 2026020001, "gameState": "OFF", "startTimeUTC": "2026-12-08T01:00:00Z",
                     "awayTeam": {"abbrev": "DAL"}, "homeTeam": {"abbrev": "BOS"}}
        self.box = {**self.game, "playerByGameStats": {
            "awayTeam": {"forwards": [{"playerId": 1}], "defense": [{"playerId": 2}], "goalies": [{"playerId": 3}]},
            "homeTeam": {"forwards": [{"playerId": 4}], "defense": [{"playerId": 5}], "goalies": [{"playerId": 6}]}}}
        self.shifts = {"data": [
            {"typeCode": 517, "gameId": self.game["id"], "playerId": pid, "teamAbbrev": "DAL" if pid < 4 else "BOS",
             "period": period, "startTime": "00:00", "endTime": "01:00"}
            for period in (1, 2, 3) for pid in range(1, 7)]}
    def test_valid_shift_evidence(self):
        result = inspect(self.game, self.box, self.shifts)
        self.assertTrue(all(v["available"] for v in result.values()))
        self.assertEqual(result["DAL"]["skaterShifts"], 6)
        self.assertEqual(result["DAL"]["goalieShifts"], 3)
    def test_wrong_game_club_and_player(self):
        for key, value in (("gameId", 1), ("teamAbbrev", "BOS"), ("playerId", 99)):
            rows = deepcopy(self.shifts)
            rows["data"][0][key] = value
            with self.assertRaises(ValueError):
                inspect(self.game, self.box, rows)
    def test_duplicate_rows_are_not_counted(self):
        self.shifts["data"].append(deepcopy(self.shifts["data"][0]))
        self.assertEqual(inspect(self.game, self.box, self.shifts)["DAL"]["skaterShifts"], 6)
    def test_missing_goalie_or_period_is_unavailable(self):
        self.shifts["data"] = [r for r in self.shifts["data"] if r["playerId"] != 3 and r["period"] != 3]
        self.assertFalse(any(v["available"] for v in inspect(self.game, self.box, self.shifts).values()))
    def test_invalid_clock(self):
        for value in ("01:99", "abc", None):
            with self.assertRaises(ValueError):
                clock(value)
        self.shifts["data"][0]["endTime"] = "21:00"
        with self.assertRaises(ValueError):
            inspect(self.game, self.box, self.shifts)
    def test_latest_finished_game_only(self):
        future = {**self.game, "id": 2026020002, "gameState": "FUT", "startTimeUTC": "2026-12-09T01:00:00Z"}
        selected = latest_games([[future, self.game]], {"DAL", "BOS"})
        self.assertEqual({g["id"] for g in selected.values()}, {self.game["id"]})
    def test_wrong_boxscore_rejected(self):
        self.box["id"] = 1
        with self.assertRaises(ValueError):
            inspect(self.game, self.box, self.shifts)
