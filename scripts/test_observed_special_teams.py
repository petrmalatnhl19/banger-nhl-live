import unittest
from copy import deepcopy
from scripts.observed_special_teams import observed_units

class ObservedSpecialTests(unittest.TestCase):
    def setUp(self):
        self.game = {"id": 2026020001, "gameState": "OFF",
                     "awayTeam": {"abbrev":"DAL"}, "homeTeam":{"abbrev":"BOS"}}
        def player(pid):
            return {"playerId":pid,"name":{"default":"Player "+str(pid)}}
        self.box = {**self.game,"playerByGameStats":{
            "awayTeam":{"forwards":[player(i) for i in range(1,5)],"defense":[player(5)],"goalies":[player(6)]},
            "homeTeam":{"forwards":[player(i) for i in range(7,10)],"defense":[player(10),player(11)],"goalies":[player(12)]}}}
        self.shifts = {"data":[self.row(pid,p,"00:00","01:00") for p in (1,2,3) for pid in range(1,13) if pid!=11]}
    def row(self,pid,period,start,end):
        return {"typeCode":517,"gameId":self.game["id"],"teamAbbrev":"DAL" if pid<7 else "BOS",
                "playerId":pid,"period":period,"startTime":start,"endTime":end}
    def run_units(self):
        return observed_units(self.game,self.box,self.shifts)
    def test_exact_five_four_and_combinations(self):
        d=self.run_units()
        self.assertEqual(d["DAL"]["powerplay"]["observedSeconds"],180)
        self.assertEqual(d["BOS"]["penaltykill"]["observedSeconds"],180)
        self.assertEqual(d["DAL"]["powerplay"]["combinations"][0]["playerIds"],[1,2,3,4,5])
        self.assertEqual(d["BOS"]["penaltykill"]["combinations"][0]["playerIds"],[7,8,9,10])
        self.assertEqual(d["BOS"]["powerplay"]["observedSeconds"],0)
    def test_even_strength_not_counted(self):
        self.shifts["data"] += [self.row(11,p,"00:00","01:00") for p in (1,2,3)]
        self.assertEqual(self.run_units()["DAL"]["powerplay"]["observedSeconds"],0)
    def test_duplicate_and_overlapping_shifts_not_counted_twice(self):
        self.shifts["data"] += [self.row(1,1,"00:00","01:00"),self.row(1,1,"00:15","00:45")]
        self.assertEqual(self.run_units()["DAL"]["powerplay"]["observedSeconds"],180)
    def test_goalie_missing_and_overtime_not_counted(self):
        self.shifts["data"]=[r for r in self.shifts["data"] if not(r["playerId"]==12 and r["period"]==1)]
        self.shifts["data"] += [self.row(pid,4,"00:00","01:00") for pid in range(1,13) if pid!=11]
        self.assertEqual(self.run_units()["DAL"]["powerplay"]["observedSeconds"],120)
    def test_missing_period_for_either_team_rejects_both(self):
        self.shifts["data"]=[r for r in self.shifts["data"] if not(r["teamAbbrev"]=="BOS" and r["period"]==3)]
        self.assertFalse(any(t["available"] for t in self.run_units().values()))
    def test_unnamed_player_group_omitted(self):
        del self.box["playerByGameStats"]["awayTeam"]["forwards"][0]["name"]
        self.assertEqual(self.run_units()["DAL"]["powerplay"]["combinations"],[])
    def test_wrong_team_raises(self):
        self.shifts["data"][0]["teamAbbrev"]="BOS"
        with self.assertRaises(ValueError):
            self.run_units()
