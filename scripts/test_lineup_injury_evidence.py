import datetime as dt
import unittest
from scripts.lineup_injury_evidence import audit_report, has_injury_evidence

NOW = dt.datetime(2026, 12, 12, 16, tzinfo=dt.timezone.utc)
STAMP = NOW - dt.timedelta(days=1)
TEAMS = {"golden knights": "Vegas Golden Knights"}
SELECTED = {"golden knights": {"publishedAt": "2026-12-10T20:07:00+00:00",
    "forwards": [["Brett Howden", "Tomáš Hertl", "Victor Olofsson"]]}}
REPORT = "<h2>Vegas Golden Knights</h2><p><a>Tomas Hertl</a> (undisclosed) left the game. There was no update.</p>"

class InjuryEvidenceTests(unittest.TestCase):
    def audit(self, report=REPORT, selected=SELECTED, stamp=STAMP):
        return audit_report(report, selected, TEAMS, "https://www.nhl.com/news/example", stamp, NOW)

    def test_hertl_retained_projection(self):
        item = self.audit()["golden knights"][0]
        self.assertEqual(item["player"], "Tomáš Hertl")
        self.assertEqual(item["status"], "injury_reported_availability_unknown")
        self.assertEqual(SELECTED["golden knights"]["forwards"][0][1], "Tomáš Hertl")

    def test_wrong_team(self):
        self.assertEqual(self.audit(REPORT.replace("Vegas Golden Knights", "Toronto Maple Leafs")), {})

    def test_other_player(self):
        self.assertEqual(self.audit(REPORT.replace("Tomas Hertl", "Jack Eichel")), {})

    def test_newer_projection(self):
        self.assertEqual(self.audit(selected={"golden knights": dict(SELECTED["golden knights"],
            publishedAt=NOW.isoformat())}), {})

    def test_stale_report(self):
        self.assertEqual(self.audit(stamp=NOW-dt.timedelta(days=4)), {})

    def test_not_injury(self):
        self.assertEqual(self.audit(REPORT.replace("(undisclosed) left the game", "returned to practice")), {})

    def test_explicit_injury(self):
        self.assertTrue(self.audit(REPORT.replace("(undisclosed) left the game", "sustained a lower-body injury")))

    def test_questionable_hertl(self):
        item = self.audit(REPORT.replace("(undisclosed) left the game", "(undisclosed) is questionable for Saturday"))["golden knights"][0]
        self.assertEqual(item["status"], "questionable")

    def test_week_to_week(self):
        item = self.audit(REPORT.replace("(undisclosed) left the game", "is week to week with an upper-body injury"))["golden knights"][0]
        self.assertEqual(item["status"], "week_to_week")

    def test_explicit_out(self):
        item = self.audit(REPORT.replace("(undisclosed) left the game", "will be out at least two months"))["golden knights"][0]
        self.assertEqual(item["status"], "reported_out")

    def test_return_is_not_out(self):
        self.assertEqual(self.audit(REPORT.replace("(undisclosed) left the game", "will return after missing games with an injury")), {})

    def test_ir(self):
        item = self.audit(REPORT.replace("(undisclosed) left the game", "was placed on injured reserve"))["golden knights"][0]
        self.assertEqual(item["status"], "reported_ir")

    def test_heading_h3(self):
        self.assertTrue(self.audit(REPORT.replace("h2", "h3")))

    def test_return_report(self):
        item = self.audit(REPORT.replace("(undisclosed) left the game", "will return to the lineup on Saturday"))["golden knights"][0]
        self.assertEqual(item["status"], "reported_return")

    def test_practice_is_not_game_return(self):
        self.assertEqual(self.audit(REPORT.replace("(undisclosed) left the game", "will return to practice tomorrow")), {})

    def test_punctuated_team_heading(self):
        result = audit_report(REPORT.replace("Vegas Golden Knights", "St. Louis Blues"), SELECTED,
                              {"golden knights": "St Louis Blues"}, "https://www.nhl.com/news/example", STAMP, NOW)
        self.assertIn("golden knights", result)

    def test_injury_only_refresh_gate(self):
        self.assertFalse(has_injury_evidence({"golden knights": {"injuryEvidence": []}}))
        self.assertTrue(has_injury_evidence({"golden knights": {"injuryEvidence": self.audit()["golden knights"]}}))
        from pathlib import Path
        importer = (Path(__file__).parent / "update_lineups.py").read_text()
        self.assertIn("and not has_injury_evidence(source_diagnostics):raise SystemExit", importer)
