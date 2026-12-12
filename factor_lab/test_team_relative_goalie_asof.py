import unittest
from factor_lab.team_relative_goalie_asof import select_samples

class AsOfTests(unittest.TestCase):
    cutoff = "2026-12-12T12:00:00Z"
    kickoff = "2026-12-12T18:00:00Z"
    def row(self, **kw):
        return dict(dict(id=1, team_code="DAL", situation="all",
                         goalie_id="8470001", fetched_at=self.cutoff,
                         goals_against=10, shots_against=100), **kw)
    def select(self, rows):
        return select_samples(rows,"DAL",self.cutoff,self.kickoff)
    def test_future_excluded(self):
        self.assertEqual(self.select([self.row(fetched_at=self.kickoff)]),{})
    def test_team_and_situation(self):
        self.assertEqual(self.select([self.row(team_code="BUF"),self.row(situation="5on5")]),{})
    def test_latest_tie_break(self):
        rows=[self.row(),self.row(id=2,goals_against=11)]
        self.assertEqual(self.select(rows),{"8470001":(11,100)})
        self.assertEqual(self.select(rows[::-1]),self.select(rows))
    def test_conflict(self):
        with self.assertRaises(ValueError):
            self.select([self.row(),self.row(goals_against=11)])
    def test_invalid_identity(self):
        with self.assertRaises(ValueError):
            self.select([self.row(goalie_id="unknown")])
    def test_naive_timestamp(self):
        with self.assertRaises(ValueError):
            self.select([self.row(fetched_at="2026-12-12T12:00:00")])
    def test_late_prediction(self):
        with self.assertRaises(ValueError):
            select_samples([],"DAL",self.kickoff,self.kickoff)
    def test_conflict_in_superseded_snapshot(self):
        rows = [self.row(), self.row(id=2), self.row(goals_against=11)]
        for order in (rows, rows[::-1], [rows[1], rows[0], rows[2]]):
            with self.assertRaises(ValueError):
                self.select(order)
