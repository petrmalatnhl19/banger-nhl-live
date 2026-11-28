import unittest
from datetime import datetime, timezone, timedelta
from scripts.lineups_reliability import age, health, scope
class ReliabilityTests(unittest.TestCase):
    def test_thresholds(self):
        now=datetime(2026,11,28,tzinfo=timezone.utc)
        for minutes, expected in [(0,"healthy"),(29,"healthy"),(30,"backup_due"),(60,"alert")]:
            self.assertEqual(health((now-timedelta(minutes=minutes)).isoformat(),now),expected)
    def test_future_and_naive(self):
        now=datetime(2026,11,28,tzinfo=timezone.utc)
        for stamp in ["2026-11-29T00:00:00Z","2026-11-28T00:00:00"]:
            with self.assertRaises(ValueError): age(stamp,now)
    def test_scope(self):
        scope(["lineups.json"])
        for paths in [[],["lineups.json","index.html"],["scripts/update_lineups.py"],["other.json"]]:
            with self.assertRaises(ValueError): scope(paths)
