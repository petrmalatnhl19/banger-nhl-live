"""Checks that season-level holdout data does not influence fitted parameters."""

from datetime import date, timedelta
import unittest

from .home_advantage_replication import replicate


class HomeReplicationTests(unittest.TestCase):
    def fixtures(self):
        return [
            dict(game=dict(id=year*10**6+20_001+i, neutral=False,
                           day=date(year, 10, 1)+timedelta(days=i)),
                 features=dict(rating=i-2, home=1), margin=1 + (i-2)/2)
            for year in (2024, 2025) for i in range(5)
        ]

    def test_test_results_do_not_fit_home_effect(self):
        data = self.fixtures()
        first = replicate(data, train_seasons=[2024], test_season=2025)
        data[-1]["margin"] += 10
        second = replicate(data, train_seasons=[2024], test_season=2025)
        self.assertEqual(first["learned_equal_rating_home_goals"], second["learned_equal_rating_home_goals"])
        self.assertNotEqual(first["home_mae"], second["home_mae"])
        self.assertEqual(first["paired_home_minus_baseline_mae"]["n"], 5)

    def test_future_season_and_neutral_site_excluded(self):
        rows = self.fixtures()
        rows[-1]["game"]["neutral"] = True
        self.assertEqual(replicate(rows, train_seasons=[2024], test_season=2025)["home_mae"]["n"], 4)
        with self.assertRaisesRegex(ValueError, "must precede"):
            replicate(rows, train_seasons=[2025], test_season=2024)
