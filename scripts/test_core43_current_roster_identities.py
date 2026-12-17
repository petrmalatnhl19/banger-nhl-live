import datetime as dt
import unittest
import io
import json
import os
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from unittest.mock import patch
from ingest_core43_goalie_identities import current_roster_identities, main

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

    def test_import_independent_of_starter_feed(self):
        for existing in ([], [{"goalie_id": "1234567"}]):
            with self.subTest(existing=existing):
                data = catalog(names=["Example Meriläinen"], ids={"Example Meriläinen": 1234567})
                data["teams"]["example"]["updatedAt"] = dt.datetime.now(dt.timezone.utc).isoformat()
                requests = []
                def response(req, **kwargs):
                    requests.append(req)
                    result = io.BytesIO(json.dumps(existing).encode() if req.get_method() == "GET" else b"")
                    result.status = 201
                    return result
                with patch.dict(os.environ, {"SUPABASE_URL": "https://fixture.supabase.co",
                                             "SUPABASE_SERVICE_ROLE_KEY": "fixture-only"}), \
                     patch("sys.argv", ["ingest", "--nhl-rosters"]), \
                     patch.object(Path, "read_text", autospec=True, return_value=json.dumps(data)) as read, \
                     patch("urllib.request.urlopen", side_effect=response):
                    main()
                read.assert_called_once_with(Path("nhl_rosters.json"), encoding="utf-8")
                self.assertEqual(len(requests), 1 if existing else 2)
                query = parse_qs(urlsplit(requests[0].full_url).query)
                self.assertEqual(query["source"], ["eq.official_nhl_roster"])
                if not existing:
                    rows = json.loads(requests[1].data)
                    self.assertEqual(len(rows), 1)
                    self.assertEqual(rows[0]["goalie_name"], "Example Meriläinen")
                    self.assertEqual(rows[0]["source"], "official_nhl_roster")
                    self.assertNotIn("confirmed", rows[0])

if __name__ == "__main__":
    unittest.main()
