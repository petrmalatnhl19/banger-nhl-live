import datetime as dt
import unittest
from scripts.validate_goalie_display_refresh import validate


class DisplayRefreshTests(unittest.TestCase):
    def setUp(self):
        self.now = dt.datetime(2026, 12, 4, 21, tzinfo=dt.timezone.utc)
        self.previous = {'updatedAt': '2026-12-04T20:00:00Z'}
        self.diag = {'checkedAt': '2026-12-04T20:58:00Z', 'candidateCount': 12, 'matchedCount': 10}
        self.feed = {'updatedAt': '2026-12-04T20:59:00Z', 'goalieCount': 10,
                     'games': [{'gameId': i, 'team': 'ABC', 'goalie': 'Example', 'status': 'projected',
                                'startTimeUTC': '2026-12-04T22:00:00Z'} for i in range(10)]}

    def check(self):
        validate(self.feed, self.diag, self.previous, self.now)

    def test_valid(self):
        self.check()

    def test_stale(self):
        self.diag['checkedAt'] = '2026-12-04T19:00:00Z'
        with self.assertRaises(ValueError): self.check()

    def test_duplicate(self):
        self.feed['games'][1] = self.feed['games'][0]
        with self.assertRaises(ValueError): self.check()

    def test_unverified_status(self):
        self.feed['games'][0]['status'] = 'confirmed'
        with self.assertRaises(ValueError): self.check()

    def test_regression(self):
        self.previous['updatedAt'] = self.feed['updatedAt']
        with self.assertRaises(ValueError): self.check()

    def test_reused_diagnostic(self):
        self.previous['updatedAt'] = '2026-12-04T20:58:30Z'
        with self.assertRaises(ValueError): self.check()

    def test_low_coverage(self):
        self.diag['candidateCount'] = 100
        with self.assertRaises(ValueError): self.check()

    def test_partial_but_valid_source_cannot_drop_most_upcoming_teams(self):
        older = self.feed["games"] + [
            {**self.feed["games"][0], "gameId": number} for number in range(10, 25)]
        self.previous["games"] = older
        with self.assertRaisesRegex(ValueError, "omitted 15 still-upcoming goalie rows"):
            self.check()
        self.feed["conflicts"] = [{"gameId": str(row["gameId"]), "team": row["team"],
                                   "reason": "conflicting_status"} for row in older[10:]]
        self.check()
