import unittest
from datetime import datetime, timedelta, timezone
from scripts.lineups_team_selection import select_team, select_snapshot

NOW = datetime(2026, 12, 4, tzinfo=timezone.utc)

def record(hours=1, complete=True):
    return {"publishedAt": (NOW-timedelta(hours=hours)).isoformat(),
            "forwards": [["a","b","c"]]* (4 if complete else 3),
            "defense": [["d","e"]]*3}

class SelectionTests(unittest.TestCase):
    def test_newer(self):
        self.assertEqual(select_team(record(), record(2), NOW)[1], "accepted")
    def test_stale(self):
        old = record(80)
        self.assertEqual(select_team(record(73), old, NOW), (old,"candidate_historical"))
    def test_boundary(self):
        self.assertEqual(select_team(record(72), None, NOW)[1], "accepted")
    def test_older(self):
        self.assertEqual(select_team(record(2), record(), NOW)[1], "candidate_older")
    def test_missing(self):
        old = record()
        self.assertEqual(select_team(None, old, NOW), (old,"candidate_unavailable"))
    def test_undated(self):
        self.assertEqual(select_team({}, record(), NOW)[1], "candidate_timestamp_invalid")
    def test_future(self):
        self.assertEqual(select_team(record(-1), record(), NOW)[1], "candidate_timestamp_invalid")
    def test_regression(self):
        self.assertEqual(select_team(record(1,False), record(2), NOW)[1], "candidate_coverage_regression")
    def test_no_fallback(self):
        self.assertIsNone(select_team(None,None,NOW)[0])
    def test_copy(self):
        old = record()
        selected,_ = select_team(None,old,NOW)
        selected["forwards"].clear()
        self.assertEqual(len(old["forwards"]),4)
    def test_snapshot(self):
        keys = {str(i) for i in range(32)}
        baseline = {k:record(2) for k in keys}
        selected, decisions = select_snapshot({"0":record()},baseline,keys,NOW)
        self.assertEqual(set(selected),keys)
        self.assertEqual(decisions["0"],"accepted")
        self.assertEqual(decisions["1"],"candidate_unavailable")
    def test_unknown_team(self):
        with self.assertRaises(ValueError):
            select_snapshot({"unknown":record()}, {}, {str(i) for i in range(32)}, NOW)
    def test_missing_team(self):
        with self.assertRaises(ValueError):
            select_snapshot({}, {}, {str(i) for i in range(32)}, NOW)
