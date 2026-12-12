from datetime import date
import unittest

from .goalie_ledger_audit import reconcile
from .planner import utc

GAME = "2026020003"


class GoalieLedgerTests(unittest.TestCase):
    def setUp(self):
        self.snapshot = dict(id=1, goalie_id="8480280", team_code="BOS", fetched_at="2026-09-30T12:00:00Z",
                             source_sha256="b"*64, shots_against=24, goals_against="2.0000")
        self.mp = dict(gameId=GAME, season="2026", playerTeam="BOS", playerId="8480280", situation="all",
                       ongoal="24.0", goals="2.0", opposingTeam="NYR", gameDate="20260929")
        self.nhl = dict(gameId=int(GAME), teamAbbrev="BOS", shotsAgainst=25, goalsAgainst=2,
                        opponentAbbrev="NYR", gameDate="2026-09-29")
        self.schedule = {GAME: dict(status="OFF", start=utc("2026-09-29T22:00:00Z"), home="BOS", away="NYR",
                                    day=date(2026, 9, 29))}

    def audit(self):
        return reconcile(self.snapshot, [self.mp], [self.nhl], self.schedule, 2026)

    def test_same_source_matches_without_issuing_provenance(self):
        audit = self.audit()
        self.assertTrue(audit["moneypuck_matches"])
        self.assertFalse(audit["nhl_matches"])
        self.assertEqual(audit["game_differences"][0]["nhl"], (25, 2))
        self.assertFalse(audit["coverage_manifest_issued"])

    def test_future_or_conflicting_game_cannot_match(self):
        self.mp["opposingTeam"] = "DAL"
        self.assertEqual(self.audit()["outside_or_unverified_schedule"], [GAME])
        self.mp["opposingTeam"] = "NYR"
        self.schedule[GAME]["start"] = utc("2026-10-01T22:00:00Z")
        self.assertFalse(self.audit()["moneypuck_matches"])

    def test_duplicate_rows_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "duplicate source game"):
            reconcile(self.snapshot, [self.mp, self.mp], [self.nhl], self.schedule, 2026)
