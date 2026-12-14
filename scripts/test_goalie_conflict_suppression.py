"""Regression tests for fail-closed RotoWire publishing decisions."""
import datetime
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from scripts import publish_rotowire_goalies as publisher


class GoalieConflictSuppressionTests(unittest.TestCase):
    def run_case(self, existing, incoming, conflicts=None, now=None, return_both=False):
        now = now or datetime.datetime(2026, 11, 30, 0, 10, tzinfo=datetime.timezone.utc)
        today = now.date().isoformat()
        incoming = {"date": today, "team": "DAL", "gameId": 2026020001,
                    "goalie": "Goalie B", "status": "confirmed",
                    "startTimeUTC": "2026-11-30T03:00:00Z", **incoming}
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            fixtures = {
                "rotowire_goalies_diagnostic.json": {"matchedCount": 10,
                    "source": "https://example.org/goalies", "checkedAt": now.isoformat(), "matches": [incoming]},
                "nhl_rosters.json": {"teams": {"stars": {"abbrev": "DAL",
                    "goalies": ["Goalie A", "Goalie B"], "playerIds": {"Goalie A": 1, "Goalie B": 2}}}},
                "starting_goalies.json": {"date": today, "teams": {"DAL": {
                    "name": "Goalie A", "date": today, "status": "projected",
                    **existing}}, "conflicts": conflicts or []},
            }
            for name, data in fixtures.items():
                (root / name).write_text(json.dumps(data), encoding="utf-8")
            with patch.object(publisher, "ROOT", root), patch.object(publisher.datetime, "datetime", wraps=datetime.datetime) as clock:
                clock.now.return_value = now
                publisher.main()
            shared = json.loads((root / "starting_goalies.json").read_text(encoding="utf-8"))
            future = json.loads((root / "rotowire_goalies.json").read_text(encoding="utf-8"))
            return (shared, future) if return_both else shared

    def test_previous_nhl_day_stays_in_future_feed_not_shared_utc_day(self):
        for clock, day, kickoff in (
            ("2026-03-08T00:10:00Z", "2026-03-07", "2026-03-08T03:00:00Z"),
            ("2026-03-09T00:10:00Z", "2026-03-08", "2026-03-09T03:00:00Z"),
            ("2026-11-01T00:10:00Z", "2026-10-31", "2026-11-01T03:00:00Z"),
            ("2026-11-02T00:10:00Z", "2026-11-01", "2026-11-02T03:00:00Z"),
        ):
            with self.subTest(clock=clock):
                now = datetime.datetime.fromisoformat(clock)
                shared, future = self.run_case({}, {"date": day, "startTimeUTC": kickoff},
                                               now=now, return_both=True)
                self.assertEqual(shared["date"], now.date().isoformat())
                self.assertEqual(shared["teams"]["DAL"]["name"], "Goalie A")
                self.assertEqual(future["goalieCount"], 1)
                self.assertEqual(future["games"][0]["date"], day)
                self.assertEqual(future["games"][0]["status"], "projected")

    def test_conflicting_confirmed_incoming_does_not_override_projection(self):
        output = self.run_case({}, {"confirmationBasis": "explicit_pregame_report",
                                    "confirmationEvidence": "https://example.org/evidence"})
        self.assertNotIn("DAL", output["teams"])
        self.assertTrue(any(c.get("team") == "DAL" for c in output["conflicts"]))

    def test_explicit_report_supersedes_older_same_game_projection(self):
        existing = dict(goalieId=1, gameId=2026020001, sourcePublishedAt="2026-11-29T23:40:00Z")
        incoming = dict(confirmationBasis="explicit_pregame_report", confirmationEvidence="Goalie B will start",
                        sourcePublishedAt="2026-11-30T00:05:00Z")
        output = self.run_case(existing, incoming)
        self.assertEqual(output["teams"]["DAL"]["name"], "Goalie B")
        self.assertEqual(output["teams"]["DAL"]["status"], "confirmed")
        self.assertEqual(output["conflicts"], [])
        for date in (None, "2026-11-30", "2026-11-30T00:05:00Z", "2026-11-30T00:06:00Z"):
            with self.subTest(date=date):
                output = self.run_case({**existing, "sourcePublishedAt": date}, incoming)
                self.assertNotIn("DAL", output["teams"])
                self.assertTrue(output["conflicts"])

    def test_new_report_preserves_conflict_with_other_explicit_confirmation(self):
        existing = dict(goalieId=1, gameId=2026020001, sourcePublishedAt="2026-11-29T23:40:00Z",
                        status="confirmed", confirmationBasis="explicit_pregame_report",
                        confirmationEvidence="Goalie A will start")
        incoming = dict(confirmationBasis="explicit_pregame_report", confirmationEvidence="Goalie B will start",
                        sourcePublishedAt="2026-11-30T00:05:00Z")
        output = self.run_case(existing, incoming)
        self.assertEqual(output["teams"]["DAL"]["name"], "Goalie A")
        self.assertEqual(output["conflicts"][0]["reason"], "cross_source_conflicting_goalies")

    def test_existing_specialist_nhl_conflict_blocks_rotowire_projection(self):
        output = self.run_case({}, {"status": "projected"}, [
            {"team": "DAL", "specialist": "Goalie B", "nhl": "Goalie A",
             "nhlSource": "https://www.nhl.com/news/example"}
        ])
        self.assertNotIn("DAL", output["teams"])
        self.assertTrue(any(c.get("team") == "DAL" for c in output["conflicts"]))

    def test_unsupported_confirmed_label_does_not_override_projection(self):
        output = self.run_case({}, {})
        self.assertNotIn("DAL", output["teams"])

    def test_previous_evidenced_confirmation_is_preserved(self):
        output = self.run_case({"status": "confirmed", "confirmationBasis": "explicit_pregame_report",
                                "confirmationEvidence": "https://example.org/previous"}, {})
        self.assertEqual(output["teams"]["DAL"]["name"], "Goalie A")
        self.assertEqual(output["teams"]["DAL"]["status"], "confirmed")

    def test_retained_rotowire_confirmation_expires_after_puck_drop(self):
        existing = {
            "status": "confirmed", "sourceLabel": "RotoWire",
            "source": "https://www.rotowire.com/hockey/headlines/goalie-123",
            "gameId": 2026020001, "confirmationBasis": "explicit_pregame_report",
            "confirmationEvidence": "Goalie A will start",
        }
        incoming = {"goalie": "Goalie A", "confirmationBasis": "explicit_pregame_report",
                    "confirmationEvidence": "Goalie A will start"}
        before, future = self.run_case(existing, incoming, return_both=True)
        self.assertEqual(before["teams"]["DAL"]["status"], "confirmed")
        self.assertEqual(future["games"][0]["gameId"], 2026020001)

        kickoff = datetime.datetime(2026, 11, 30, 3, 0, tzinfo=datetime.timezone.utc)
        after, future = self.run_case(existing, incoming, now=kickoff, return_both=True)
        self.assertNotIn("DAL", after["teams"])
        self.assertEqual(future["games"], [])



if __name__ == "__main__":
    unittest.main()


class CollectorRefreshTests(unittest.TestCase):
    def test_rejects_previous_opponent_preview_on_back_to_back(self):
        from scripts.update_starting_goalies import preview_matches_game
        url = "https://www.nhl.com/news/new-jersey-devils-st-louis-blues-game-preview-november-21-2026"
        game = {"awayTeam": {"commonName": {"default": "Devils"}},
                "homeTeam": {"commonName": {"default": "Blues"}}}
        self.assertTrue(preview_matches_game(url, "2026-11-21", game))
        self.assertFalse(preview_matches_game(url, "2026-11-22", game))
        game["awayTeam"]["commonName"]["default"] = "Blackhawks"
        self.assertFalse(preview_matches_game(url, "2026-11-21", game))

    def test_only_same_game_conflict_survives_refresh(self):
        from scripts.update_starting_goalies import retain_game_evidence
        day = "2026-11-21"
        previous = {"date": day, "conflicts": [{"team": "MTL", "gameId": 365}]}
        for game_id, blocked in [(365, True), (366, False)]:
            records, conflicts = {"MTL": {"name": "Jacob Fowler"}}, []
            retain_game_evidence(previous, day, {"MTL": {"id": game_id}}, records, conflicts)
            self.assertEqual(bool(conflicts), blocked)
            self.assertEqual("MTL" in records, not blocked)
