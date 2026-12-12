import copy
import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from tempfile import TemporaryDirectory
import unittest

from .planner import digest
from .team_relative_goalie_capture import archive_replay, capture

GAME = "2026020550"
BEFORE = "2026-12-13T16:00:00Z"
CUTOFF = "2026-12-13T17:00:00Z"
KICKOFF = "2026-12-13T18:00:00Z"
OLD = "2026-12-12T18:00:00Z"
ARTICLE = "https://www.rotowire.com/hockey/headlines/example-123"
IDS = {"DAL": (8475683, 8480056), "WPG": (8476945, 8478499)}
NAMES = {"DAL": ("Casey DeSmith", "Jake Oettinger"), "WPG": ("Connor Hellebuyck", "Eric Comrie")}


def bind_roster(receipt, goalies):
    raw = json.dumps({"goalies": goalies})
    receipt.update(response_body=raw, source_sha256=hashlib.sha256(raw.encode()).hexdigest())


def fixture():
    bundle = dict(predictions=[dict(game_id=GAME, home_team="DAL", away_team="WPG",
                                    core41_version="banger-core-v4.1-quality-gated",
                                    core41_predicted_at=CUTOFF, core41_home=3.0, core41_away=2.5)],
                  schedules=[dict(game_id=GAME, home_team="DAL", away_team="WPG",
                                  kickoff_at=KICKOFF, fetched_at=BEFORE, source="official_nhl_schedule")],
                  official_rosters=[], observations=[], identities=[], starters=[], goalies=[])
    for team in IDS:
        roster = [dict(goalie_id=id_, goalie_name=name) for id_, name in zip(IDS[team], NAMES[team])]
        receipt = dict(team_code=team, fetched_at=BEFORE, verified_at=BEFORE,
                       source_url=f"https://api-web.nhle.com/v1/roster/{team}/current")
        bind_roster(receipt, [dict(id=id_, firstName={"default": name.split()[0]},
                                  lastName={"default": name.split()[1]})
                              for id_, name in zip(IDS[team], NAMES[team])])
        bundle["official_rosters"].append(receipt)
        bundle["observations"].append(dict(game_id=GAME, team_code=team, observed_status="projected",
                                           goalie_name=NAMES[team][0], source_url="https://www.rotowire.com/hockey/starting-goalies.php",
                                           source_snapshot_at=BEFORE, observed_at=BEFORE, created_at=BEFORE))
        for index, goalie in enumerate(roster, 1):
            ident = dict(goalie, team_code=team)
            bundle["identities"].append(dict(ident, observed_at=BEFORE, source="moneypuck_season_csv"))
            game = dict(game_id="2026020549", goalie_id=goalie["goalie_id"], team_code=team,
                        status="final", completed_at=OLD, observed_at=OLD, goals_against=index, shots_against=30)
            proof = dict(snapshot_sha256="a" * 64, goalie_id=goalie["goalie_id"], team_code=team,
                         review_status="complete_game_level_reconciliation", coverage_end_at=OLD,
                         source_published_at=OLD, reviewed_at=BEFORE,
                         source_url="https://api-web.nhle.com/", games=[game])
            bundle["goalies"].append(dict(ident, id=goalie["goalie_id"], situation="all",
                                          fetched_at=BEFORE, created_at=BEFORE, source_sha256="a" * 64,
                                          coverage_manifest=proof, coverage_source_sha256=digest(proof),
                                          goals_against=index, shots_against=30))
    return bundle


class CaptureTests(unittest.TestCase):
    def setUp(self):
        self.bundle = fixture()

    def run_capture(self):
        return capture(self.bundle, GAME, "SIMULATED")

    def assert_rejection(self, reason):
        result = self.run_capture()
        self.assertEqual(result["record"]["rejection_reason"], reason)
        self.assertEqual(result["record"]["quality"], "rejected")
        self.assertIsNone(result["record"]["candidate"])
        self.assertEqual(result["sha256"], digest(result["record"]))

    def test_paired_score_and_reproducibility(self):
        result = self.run_capture()
        record = result["record"]
        self.assertEqual(record["quality"], "accepted")
        self.assertEqual(record["prediction_at"], CUTOFF)
        self.assertEqual(record["kickoff_at"], KICKOFF)
        self.assertFalse(record["prospective_eligible"])
        side = record["goalies"]["home"]
        self.assertEqual(side["status"], "projected")
        self.assertEqual(side["team_reference"]["goalie_count"], 2)
        self.assertAlmostEqual(record["candidate"]["home"], 3.008333333333333)
        for rows in self.bundle.values():
            rows.reverse()
        self.bundle["predictions"][0].update(actual_home=99, actual_away=1, status="final")
        self.assertEqual(self.run_capture(), result)

    def test_invalid_baseline(self):
        self.bundle["predictions"][0]["core41_home"] = float("nan")
        self.assert_rejection("invalid input")

    def test_duplicate_baseline_conflict(self):
        self.bundle["predictions"].append(dict(self.bundle["predictions"][0], core41_home=4))
        self.assert_rejection("missing_or_conflicting_core41_baseline")

    def test_predictions_outside_window(self):
        for at in (BEFORE, KICKOFF):
            self.bundle["predictions"][0]["core41_predicted_at"] = at
            self.assert_rejection("core41_outside_pregame_window")

    def test_schedule_conflict(self):
        self.bundle["schedules"].append(dict(self.bundle["schedules"][0], kickoff_at="2026-12-13T19:00:00Z"))
        self.assert_rejection("conflicting_schedule")

    def test_later_roster_and_postgame_observation_cannot_leak(self):
        result = self.run_capture()
        self.bundle["observations"].append(dict(self.bundle["observations"][0], source_snapshot_at=KICKOFF,
                                                observed_at=KICKOFF, created_at=KICKOFF, observed_status="confirmed"))
        self.bundle["official_rosters"].append(dict(self.bundle["official_rosters"][0], fetched_at=KICKOFF,
                                                    verified_at=KICKOFF, response_body="{}"))
        self.assertEqual(self.run_capture(), result)

    def test_observation_archived_late(self):
        self.bundle["observations"][0]["created_at"] = KICKOFF
        self.assert_rejection("missing_pregame_starter_observation")

    def test_same_time_goalie_conflict(self):
        self.bundle["observations"].append(dict(self.bundle["observations"][0], goalie_name="Jake Oettinger"))
        self.assert_rejection("conflicting_latest_starter_observations")

    def test_unknown_starter(self):
        self.bundle["observations"][0].update(observed_status="unknown", goalie_name=None)
        self.assert_rejection("unknown_starter")
        self.assertEqual(self.run_capture()["record"]["starter_status"]["home"], "unknown")

    def test_format_valid_id_does_not_prove_identity(self):
        self.bundle["identities"][0]["goalie_id"] = "8471234"
        self.assert_rejection("official_roster_identity_map_mismatch")

    def test_roster_body_checksum_is_verified(self):
        self.bundle["official_rosters"][0]["response_body"] += " "
        self.assert_rejection("invalid_official_roster_provenance")

    def test_trade_binds_current_team(self):
        first, second = self.bundle["official_rosters"]
        former = json.loads(first["response_body"])["goalies"]
        current = json.loads(second["response_body"])["goalies"]
        current.append(former.pop(0))
        bind_roster(first, former)
        bind_roster(second, current)
        self.assert_rejection("starter_not_on_official_roster")

    def test_reject_same_id_on_two_teams(self):
        first, second = self.bundle["official_rosters"]
        bind_roster(second, json.loads(second["response_body"])["goalies"]
                    + json.loads(first["response_body"])["goalies"][:1])
        self.assert_rejection("ambiguous_official_roster_identity")

    def confirmed(self):
        self.bundle["observations"][0].update(observed_status="confirmed", article_published_at=OLD,
                                              article_goalie_id=IDS["DAL"][0], source_url=ARTICLE)
        self.bundle["starters"].append(dict(id=1, game_id=GAME, team_code="DAL", goalie_id=IDS["DAL"][0],
                                            evidence_status="confirmed", source_name="RotoWire", source_url=ARTICLE,
                                            article_text="Explicit pregame confirmation.", source_published_at=OLD,
                                            source_snapshot_at=BEFORE, observed_at=BEFORE,
                                            verified_at=BEFORE, created_at=BEFORE))

    def test_verified_confirmation_and_mixed_stratum(self):
        self.confirmed()
        self.assertEqual(self.run_capture()["record"]["starter_status"], {"home": "confirmed", "away": "projected"})

    def test_late_confirmation(self):
        self.confirmed()
        self.bundle["starters"][0].update(verified_at=KICKOFF, created_at=KICKOFF)
        self.assert_rejection("confirmation_without_verified_pregame_article")

    def test_different_confirmation_article(self):
        self.confirmed()
        self.bundle["starters"][0]["source_url"] += "-other"
        self.assert_rejection("confirmation_without_verified_pregame_article")

    def test_conflicting_confirmation(self):
        self.confirmed()
        self.bundle["starters"].append(dict(self.bundle["starters"][0], id=2, goalie_id=IDS["DAL"][1]))
        self.assert_rejection("conflicting_verified_starters")

    def test_stats_imported_late(self):
        self.bundle["goalies"][0]["created_at"] = KICKOFF
        self.assert_rejection("incomplete_or_unbound_team_snapshot")

    def test_coverage_hash_does_not_prove_club(self):
        snapshot = self.bundle["goalies"][0]
        snapshot["coverage_manifest"]["games"][0]["team_code"] = "WPG"
        snapshot["coverage_source_sha256"] = digest(snapshot["coverage_manifest"])
        self.assert_rejection("unverified_team_game_coverage")

    def test_target_game_never_allowed_in_snapshot(self):
        snapshot = self.bundle["goalies"][0]
        snapshot["coverage_manifest"]["games"][0]["game_id"] = GAME
        snapshot["coverage_source_sha256"] = digest(snapshot["coverage_manifest"])
        self.assert_rejection("unverified_team_game_coverage")

    def test_only_one_complete_snapshot_used(self):
        older = self.bundle["goalies"].pop(0)
        self.bundle["goalies"].append(dict(older, created_at=OLD, fetched_at=OLD))
        self.assert_rejection("incomplete_or_unbound_team_snapshot")

    def test_incomplete_upload_does_not_silently_change_team_reference(self):
        self.bundle["goalies"][2]["coverage_manifest"] = None
        self.assert_rejection("unverified_team_game_coverage")

    def test_latest_cohort_conflict(self):
        self.bundle["goalies"].append(dict(self.bundle["goalies"][0], source_sha256="c" * 64))
        self.assert_rejection("conflicting_team_snapshot")

    def test_replay_never_accepts_authentic_label(self):
        with self.assertRaisesRegex(ValueError, "authentic_capture_disabled"):
            capture(self.bundle, GAME, "AUTHENTIC")

    def test_atomic_idempotence_and_immutable_conflict(self):
        envelope = self.run_capture()
        with TemporaryDirectory() as temporary, ThreadPoolExecutor(max_workers=4) as threads:
            results = list(threads.map(lambda _: archive_replay(temporary, envelope), range(8)))
            self.assertEqual(results.count("added"), 1)
            self.assertEqual(results.count("duplicate"), 7)
            self.bundle["predictions"][0]["core41_home"] = 4
            with self.assertRaisesRegex(ValueError, "immutable_replay_conflict"):
                archive_replay(temporary, self.run_capture())
            reinjected = copy.deepcopy(envelope)
            reinjected["record"]["data_category"] = "AUTHENTIC"
            reinjected["sha256"] = digest(reinjected["record"])
            with self.assertRaisesRegex(ValueError, "invalid_replay_envelope"):
                archive_replay(temporary, reinjected)
            reconstructed = capture(self.bundle, GAME, "RECONSTRUCTED")
            self.assertEqual(archive_replay(temporary, reconstructed), "added")
            self.assertEqual(envelope, json.loads(json.dumps(envelope)))
