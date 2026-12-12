from datetime import date, timedelta
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from .core41_replay import audit_archived, replay
from .goalie_live_pilot import fetch_roster, pilot
from .goalie_pilot_statistics import planning_estimate
from .multifactor_research import load_schedule, season_rows
from .planner import utc
from .test_team_relative_goalie_capture import BEFORE, CUTOFF, GAME, KICKOFF, fixture


def pilot_fixture():
    bundle = fixture()
    bundle["components_observed_at"] = BEFORE
    bundle["core41_components"] = dict(game_id=GAME, home_team="DAL", away_team="WPG",
                                       xg4_home=3.0, xg4_away=2.5, xg4_predicted_at=BEFORE,
                                       special33_home=3.0, special33_away=2.5, special33_predicted_at=BEFORE)
    return bundle


class LiveReplayTests(unittest.TestCase):
    def run_replay(self, bundle):
        return replay(bundle["core41_components"], bundle["schedules"][0], CUTOFF,
                      bundle["components_observed_at"])

    def test_quality_gate_and_renormalization(self):
        bundle = pilot_fixture()
        snap = bundle["core41_components"]
        snap.update(goalie32_home=4, goalie32_away=4, goalie32_predicted_at=BEFORE,
                    goalie32_factors=dict(goalie_data_missing=False, home_goalie={"shots":30},
                                          away_goalie={"shots":29}), special33_home=4.5)
        first = self.run_replay(bundle)
        self.assertAlmostEqual(first["prediction"]["core41_home"], 3.5)
        self.assertEqual(first["excluded"]["goalie32"],"insufficient_goalie_evidence")
        snap["goalie32_factors"]["away_goalie"]["shots"] = 30
        second = self.run_replay(bundle)
        self.assertAlmostEqual(second["prediction"]["core41_home"],3.1/.85)
        self.assertNotEqual(first["sha256"],second["sha256"])

    def test_single_or_late_component_rejected(self):
        bundle = pilot_fixture()
        bundle["core41_components"]["special33_predicted_at"] = CUTOFF
        with self.assertRaisesRegex(ValueError,"insufficient_or_duplicate"):
            self.run_replay(bundle)
        bundle["components_observed_at"] = KICKOFF
        with self.assertRaisesRegex(ValueError,"source_receipt_after_prediction"):
            self.run_replay(bundle)

    def test_window_boundaries_and_game_team_binding(self):
        bundle = pilot_fixture()
        for cutoff in ("2026-12-13T16:45:00Z","2026-12-13T17:15:00Z"):
            replay(bundle["core41_components"],bundle["schedules"][0],cutoff,BEFORE)
        with self.assertRaisesRegex(ValueError,"core41_outside_pregame_window"):
            replay(bundle["core41_components"],bundle["schedules"][0],KICKOFF,BEFORE)
        bundle["core41_components"]["away_team"] = "SEA"
        with self.assertRaisesRegex(ValueError,"baseline_schedule_mismatch"):
            self.run_replay(bundle)

    def test_paired_pilot_deterministic_and_never_eligible(self):
        bundle = pilot_fixture()
        first = pilot(bundle,GAME,CUTOFF,"SIMULATED")
        second = pilot(bundle,GAME,CUTOFF,"SIMULATED")
        self.assertEqual(first,second)
        self.assertEqual(first["result"]["goalie"]["record"]["quality"],"accepted")
        self.assertTrue(first["result"]["excluded_from_prospective"])
        self.assertEqual(first["result"]["baseline"]["prediction"]["core41_predicted_at"],
                         first["result"]["goalie"]["record"]["prediction_at"])
        bundle["goalies"][0].pop("coverage_manifest")
        self.assertEqual(pilot(bundle,GAME,CUTOFF,"SIMULATED")["result"]["rejection_reason"],
                         "unverified_team_game_coverage")

    def test_archived_parity_uses_admitted_components_and_detects_duplicate(self):
        core = self.run_replay(pilot_fixture())
        item = dict(core["prediction"],inputs=core["inputs"])
        self.assertEqual(audit_archived([item])["matched"],1)
        self.assertEqual(audit_archived([item,item])["matched"],1)

    @patch("factor_lab.goalie_live_pilot.urlopen")
    def test_roster_redirect_must_preserve_team_and_season(self, urlopen):
        response = urlopen.return_value.__enter__.return_value
        response.read.return_value = b'{"goalies":[]}'
        response.geturl.return_value = "https://api-web.nhle.com/v1/roster/DAL/20262027"
        self.assertEqual(fetch_roster("DAL", GAME)["effective_url"], response.geturl.return_value)
        for link in ("https://api-web.nhle.com/v1/roster/WPG/20262027",
                     "https://api-web.nhle.com/v1/roster/DAL/20252026"):
            response.geturl.return_value = link
            with self.assertRaisesRegex(ValueError, "official_roster_redirect"):
                fetch_roster("DAL", GAME)

    def test_pilot_statistics_require_weeks_and_unique_pilot_games(self):
        self.assertIsNone(planning_estimate([])["final_validation_n"])
        day = date(2026,1,1)
        rows = [dict(game_id=i,nhl_date=str(day+timedelta(days=i//2)),
                     origin="LIVE_PILOT",prospective_eligible=False,mae_delta=(i%7-3)*.02)
                for i in range(168)]
        result = planning_estimate(rows)
        self.assertEqual(result["status"],"planning_estimate_only")
        self.assertGreater(result["approximate_n_80pct_vs_zero"],0)
        self.assertIsNone(result["final_validation_n"])
        with self.assertRaisesRegex(ValueError,"duplicate"):
            planning_estimate(rows+[rows[0]])


class FactorResearchTests(unittest.TestCase):
    def make_game(self, i, start="2026-10-01", home=4, away=2):
        return dict(id=i,day=date.fromisoformat(start),start=utc(start+"T20:00:00Z"),
                    venue="Arena",neutral=False,status="FINAL",home="DAL",away="WPG",hg=home,ag=away)

    def test_own_and_future_outcomes_cannot_change_inputs(self):
        first = date(2026,10,1)
        games = [self.make_game(i,str(first+timedelta(days=i))) for i in range(22)]
        days = {g["day"] for g in games}
        compute = lambda: season_rows(days,games,{})
        original = compute()
        games[19] = dict(games[19],hg=9)
        self.assertEqual(original[19]["features"],compute()[19]["features"])
        self.assertNotEqual(original[20]["features"],compute()[20]["features"])

    def test_incomplete_slates_do_not_infer_workload(self):
        first = date(2026,10,1)
        games = [self.make_game(i,str(first+timedelta(days=i))) for i in range(18)]
        days = {g["day"] for g in games}
        self.assertEqual(season_rows(days,games,{})[-1]["features"]["b2b_both"],1)
        days.remove(games[-2]["day"])
        self.assertIsNone(season_rows(days,games,{})[-1]["features"]["b2b_both"])

    def test_postgame_explicit_goalie_changes_are_descriptive(self):
        first = date(2026,10,1)
        games = [self.make_game(i,str(first+timedelta(days=i))) for i in range(18)]
        days = {g["day"] for g in games}
        ordinary = season_rows(days,games,{})[-1]
        goalie = season_rows(days,games,{}, {(16,"DAL"):1,(17,"DAL"):2})[-1]
        self.assertTrue(goalie["sides"]["home"]["retrospective_goalie_change"])
        self.assertEqual(goalie["features"],ordinary["features"])

    def test_schedule_validates_source_count(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/"schedule.json"
            path.write_text(json.dumps({"gameWeek":[{"date":"2026-10-01","games":[]}],"numberOfGames":1}))
            with self.assertRaisesRegex(ValueError,"incomplete slate"):
                load_schedule([path])
