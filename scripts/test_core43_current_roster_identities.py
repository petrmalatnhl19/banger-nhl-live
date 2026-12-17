import datetime as dt
import unittest
from ingest_core43_goalie_identities import current_roster_identities

NOW = dt.datetime(2026, 12, 17, 8, tzinfo=dt.timezone.utc)

def catalog(names=None, ids=None, age=0, code="VAN"):
    names = ["Example Goalie"] if names is None else names
    ids = {"Example Goalie": 1234567} if ids is None else ids
    return {"teams": {"example": {"abbrev": code,
        "updatedAt": (NOW - dt.timedelta(minutes=age)).isoformat(),
        "goalies": names, "playerIds": ids}}}

class RosterIdentityTests(unittest.TestCase):
    def test_identity_without_starter_report(self):
        rows = current_roster_identities(catalog(), NOW)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["goalie_id"], "1234567")
        self.assertEqual(rows[0]["source"], "official_nhl_roster")
        self.assertNotIn("confirmed", rows[0])
        self.assertEqual(rows[0]["observed_at"], NOW.isoformat())

    def test_stale_and_future(self):
        for age in (16, -1):
            self.assertEqual(current_roster_identities(catalog(age=age), NOW), [])

    def test_invalid_ids(self):
        for gid in (None, True, 0, -1, "1234567"):
            self.assertEqual(current_roster_identities(catalog(ids={"Example Goalie": gid}), NOW), [])

    def test_conflicting_names(self):
        self.assertEqual(current_roster_identities(catalog(
            names=["Example Goalie", "Other Goalie"],
            ids={"Example Goalie": 1234567, "Other Goalie": 1234567}), NOW), [])

    def test_cross_club_conflict(self):
        data = catalog()
        data["teams"]["other"] = catalog(code="OTT")["teams"]["example"]
        self.assertEqual(current_roster_identities(data, NOW), [])

    def test_stale_previous_club(self):
        data = catalog()
        data["teams"]["other"] = catalog(code="OTT", age=16)["teams"]["example"]
        rows = current_roster_identities(data, NOW)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["team_code"], "VAN")

    def test_invalid_team(self):
        self.assertEqual(current_roster_identities(catalog(code="van"), NOW), [])

    def test_unicode_preserved(self):
        name = "Example Meriläinen"
        rows = current_roster_identities(catalog(names=[name], ids={name: 1234567}), NOW)
        self.assertEqual(rows[0]["goalie_name"], name)
        self.assertEqual(rows[0]["normalized_name"], name.lower())

if __name__ == "__main__":
    unittest.main()
