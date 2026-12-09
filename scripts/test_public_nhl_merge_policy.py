import unittest
from copy import deepcopy
from scripts.public_nhl_merge_policy import eligible, POLICIES, REPO, REQUIRED

class PublicMergePolicyTests(unittest.TestCase):
    def setUp(self):
        branch = "automation/refresh-public-nhl-basic"
        self.pr = {"state":"open","draft":False,"mergeable":True,"title":POLICIES[branch],"head":{"ref":branch,"repo":{"full_name":REPO}},"base":{"ref":"main"},"changed_files":1}
        self.files = [{"filename":"data/nhl.json","status":"modified"}]
        self.checks = [{"name":n,"status":"completed","conclusion":"success","app":{"slug":"github-actions"}} for n in REQUIRED]
    def ok(self):
        return eligible(self.pr,self.files,self.checks)
    def test_valid(self):
        self.assertTrue(self.ok())
    def test_game_file(self):
        self.files[0]["filename"]="data/games/2026020001.json"
        self.assertTrue(self.ok())
    def test_forbidden_paths(self):
        for name in ["index.html","data/games/test.json","data/player-stats.json",".github/workflows/test.yml"]:
            self.files[0]["filename"]=name
            self.assertFalse(self.ok())
    def test_delete(self):
        self.files[0]["status"]="removed"
        self.assertFalse(self.ok())
    def test_foreign_repo(self):
        self.pr["head"]["repo"]["full_name"]="other/repo"
        self.assertFalse(self.ok())
    def test_pending(self):
        self.checks[0]["status"]="in_progress"
        self.assertFalse(self.ok())
    def test_failure(self):
        self.checks.append({"name":"extra","status":"completed","conclusion":"failure"})
        self.assertFalse(self.ok())
    def test_missing_check(self):
        self.checks.pop()
        self.assertFalse(self.ok())
    def test_conflict(self):
        self.pr["mergeable"]=False
        self.assertFalse(self.ok())
    def test_incomplete_file_listing(self):
        self.pr["changed_files"]=2
        self.assertFalse(self.ok())
    def test_season_isolation(self):
        branch="automation/refresh-public-nhl-season"
        self.pr["head"]["ref"]=branch
        self.pr["title"]=POLICIES[branch]
        self.assertFalse(self.ok())
        self.files[0]["filename"]="data/player-stats.json"
        self.assertTrue(self.ok())

class FreshnessTests(unittest.TestCase):
    def test_freshness_cases(self):
        from datetime import datetime, timezone
        from scripts.public_nhl_merge_policy import fresh_snapshot
        now = datetime(2026,12,9,12,tzinfo=timezone.utc)
        baseline = {"updatedAt":"2026-12-09T11:45:00Z"}
        for stamp, expected in [
            ("2026-12-09T11:55:00Z",True),
            ("2026-12-09T11:45:00Z",False),
            ("2026-12-09T11:44:00Z",False),
            ("2026-12-09T12:05:00Z",False),
            ("2026-12-09T11:55:00",False),
            ("invalid",False)
        ]:
            with self.subTest(stamp=stamp):
                self.assertEqual(fresh_snapshot({"updatedAt":stamp},baseline,now,1800),expected)
        self.assertFalse(fresh_snapshot({"updatedAt":"2026-12-09T11:55:00Z"},baseline,now,60))
