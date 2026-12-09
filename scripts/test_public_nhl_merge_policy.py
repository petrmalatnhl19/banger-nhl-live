import unittest
from copy import deepcopy
from scripts.public_nhl_merge_policy import eligible, valid_public_file, POLICIES, REPO, REQUIRED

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
        self.assertFalse(self.ok())
        self.files.append({"filename":"data/nhl.json","status":"modified"})
        self.pr["changed_files"]=2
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

class PublicPayloadTests(unittest.TestCase):
    def setUp(self):
        from datetime import datetime, timezone, timedelta
        self.now = datetime(2026,12,9,12,tzinfo=timezone.utc)
        self.old = {"updatedAt":"2026-12-09T11:40:00Z"}
        self.new = "2026-12-09T11:55:00Z"
        rows = [{"name":"Example","value":2}]
        self.basic = {"updatedAt":self.new,
            "scores":{(self.now.date()+timedelta(days=i)).isoformat():[] for i in range(-3,4)},
            "standings":[{"teamAbbrev":"A"+chr(65+i//26)+chr(65+i%26)} for i in range(32)],
            "skaters":{k:rows for k in ("goals","assists","points")},
            "goalies":{k:rows for k in ("wins","savePctg","goalsAgainstAverage","shutouts")}}
        skater = {"id":1,"name":"A","team":"DAL","country":"CZE","gamesPlayed":1,
                  **{k:1 for k in ("points","goals","assists","shots","timeOnIcePerGame","hits","blockedShots")}}
        goalie = {"id":2,"name":"B","team":"COL","country":"CAN","gamesPlayed":1}
        self.season = {"season":20262027,"updatedAt":self.new,"countryDefinition":"birthCountry","skaters":[skater],"goalies":[goalie]}
        groups = {"forwards":[],"defense":[],"goalies":[]}
        self.game = {"id":2026020001,"updatedAt":self.new,"state":"FINAL",
                     "away":{"abbrev":"DAL","groups":groups},"home":{"abbrev":"COL","groups":groups},
                     "events":[{"type":"game-end"}]}
        self.game_path = "data/games/2026020001.json"
    def valid(self,path,data,old,**kwargs):
        return valid_public_file(path,data,old,self.now,1800,**kwargs)
    def test_valid_basic(self):
        self.assertTrue(self.valid("data/nhl.json",self.basic,self.old))
    def test_missing_leaderboard_and_club(self):
        del self.basic["skaters"]["assists"]
        self.assertFalse(self.valid("data/nhl.json",self.basic,self.old))
        self.basic["skaters"]["assists"]=[{"name":"A","value":1}]
        self.basic["standings"].pop()
        self.assertFalse(self.valid("data/nhl.json",self.basic,self.old))
    def test_invalid_schedule(self):
        self.basic["scores"]["2026-12-01"]=self.basic["scores"].pop("2026-12-06")
        self.assertFalse(self.valid("data/nhl.json",self.basic,self.old))
    def test_wrong_season_and_missing_players(self):
        baseline=deepcopy(self.season)
        baseline["updatedAt"]=self.old["updatedAt"]
        self.assertTrue(self.valid("data/player-stats.json",self.season,baseline))
        baseline["skaters"].append({**baseline["skaters"][0],"id":3})
        self.assertFalse(self.valid("data/player-stats.json",self.season,baseline))
        self.season["season"]=20252026
        self.assertFalse(self.valid("data/player-stats.json",self.season,self.old))
    def test_game_add_and_stale(self):
        self.assertTrue(self.valid(self.game_path,self.game,None,added=True))
        self.assertFalse(self.valid(self.game_path,self.game,self.old,added=True))
        self.game["updatedAt"]="2026-12-09T10:00:00Z"
        self.assertFalse(self.valid(self.game_path,self.game,None,added=True))
    def test_game_identity_and_final_regression(self):
        baseline={**deepcopy(self.game),**self.old}
        self.assertTrue(self.valid(self.game_path,self.game,baseline))
        self.assertFalse(self.valid("data/games/2026020002.json",self.game,baseline))
        self.game["state"]="LIVE"
        self.assertFalse(self.valid(self.game_path,self.game,baseline))
    def test_empty_game_events(self):
        self.game["events"]=[]
        self.assertFalse(self.valid(self.game_path,self.game,None,added=True))

class CollectorOutputTests(unittest.TestCase):
    def setUp(self):
        from datetime import datetime, timezone
        from scripts.check_public_nhl_output import validate_changes
        self.validate = validate_changes
        self.now = datetime(2026,12,9,12,tzinfo=timezone.utc)
        fixture = PublicPayloadTests()
        fixture.setUp()
        self.basic, self.old, self.game = fixture.basic, fixture.old, fixture.game
        self.game_path = fixture.game_path
    def test_working_tree_status_parser(self):
        from scripts.check_public_nhl_output import parse_changes
        self.assertEqual(parse_changes(" M data/nhl.json\0?? data/games/2026020001.json\0"),
                         {"data/nhl.json":False, self.game_path:True})
        for raw in (" D data/nhl.json\0", "M  data/nhl.json\0", "R  other.json\0old.json\0"):
            with self.assertRaises(ValueError):
                parse_changes(raw)
    def test_valid_collector_output(self):
        changes={"data/nhl.json":False,self.game_path:True}
        candidates={"data/nhl.json":self.basic,self.game_path:self.game}
        self.assertEqual(self.validate("basic",changes,candidates.__getitem__,
                         lambda path,added: None if added else self.old,self.now),2)
    def test_missing_baseline_or_required_snapshot(self):
        for changes in ({}, {self.game_path:True}, {"data/nhl.json":True}):
            with self.assertRaises(ValueError):
                self.validate("basic",changes,lambda p:self.basic,lambda p,a:self.old,self.now)
    def test_reject_unrelated_changes_before_read(self):
        for path in ("index.html","data/nhl.json.tmp","data/player-stats.json","data/games/../2026020001.json"):
            with self.assertRaises(ValueError):
                self.validate("basic",{"data/nhl.json":False,path:True},
                              lambda p:self.fail("unexpected read"),lambda p,a:self.fail("unexpected read"),self.now)
    def test_reject_stale_snapshot(self):
        self.basic["updatedAt"]=self.old["updatedAt"]
        with self.assertRaises(ValueError):
            self.validate("basic",{"data/nhl.json":False},lambda p:self.basic,lambda p,a:self.old,self.now)


class HistoricalPublicationTests(unittest.TestCase):
    def setUp(self):
        from datetime import datetime, timezone
        from scripts.historical_special_publication import CLUBS, MODE, PATH
        self.now = datetime(2026,12,9,12,tzinfo=timezone.utc)
        self.path = PATH
        self.data = {"mode": MODE, "generatedAt": "2026-12-09T11:55:00Z", "available":32,
                     "totalTeams":32, "gamesRequested":16, "teams":{}}
        for i, code in enumerate(sorted(CLUBS)):
            self.data["teams"][code] = {"available":True, "gameId":2026020001+i//2,
                "startTimeUTC":"2026-12-08T01:00:00Z","excludedShortIntervalSeconds":2,
                "powerplay":{"observedSeconds":100,"combinations":[{"playerIds":[1,2,3,4,5],"names":["A","B","C","D","E"],"seconds":75}]},
                "penaltykill":{"observedSeconds":50,"combinations":[]}}
        self.old = deepcopy(self.data)
        self.old["generatedAt"]="2026-12-09T11:40:00Z"
    def valid(self, baseline=None, added=True):
        return valid_public_file(self.path,self.data,baseline,self.now,7200,added=added)
    def test_initial_and_updated_historical_report(self):
        self.assertTrue(self.valid())
        self.assertTrue(self.valid(self.old,False))
        self.assertFalse(self.valid(self.old,True))
    def test_incomplete_or_unknown_club_rejected(self):
        team=self.data["teams"].pop("DAL")
        self.data["teams"]["XXX"]=team
        self.assertFalse(self.valid())
    def test_unavailable_team_rejected(self):
        self.data["teams"]["DAL"]["available"]=False
        self.assertFalse(self.valid())
    def test_duplicate_player_and_impossible_seconds(self):
        unit=self.data["teams"]["DAL"]["powerplay"]["combinations"][0]
        unit["playerIds"]=[1,1,3,4,5]
        self.assertFalse(self.valid())
        unit["playerIds"]=[1,2,3,4,5]
        unit["seconds"]=101
        self.assertFalse(self.valid())
    def test_older_game_rejected(self):
        self.data["teams"]["DAL"]["startTimeUTC"]="2026-12-07T01:00:00Z"
        self.assertFalse(self.valid(self.old,False))
    def test_stale_or_future_report_rejected(self):
        for stamp in ("2026-12-09T09:00:00Z","2026-12-09T12:05:00Z","2026-12-09T11:55:00"):
            self.data["generatedAt"]=stamp
            self.assertFalse(self.valid())
    def test_historical_only_output_path(self):
        from scripts.check_public_nhl_output import validate_changes
        self.assertEqual(validate_changes("historical",{self.path:True},lambda p:self.data,lambda p,a:None,self.now),1)
        with self.assertRaises(ValueError):
            validate_changes("historical",{self.path:True,"data/nhl.json":False},lambda p:self.data,lambda p,a:None,self.now)
    def test_historical_only_pr_scope(self):
        fixture=PublicMergePolicyTests()
        fixture.setUp()
        branch="automation/refresh-public-nhl-historical"
        fixture.pr["head"]["ref"]=branch
        fixture.pr["title"]=POLICIES[branch]
        fixture.files[0]={"filename":self.path,"status":"added"}
        self.assertTrue(fixture.ok())
        fixture.files[0]["filename"]="data/player-stats.json"
        self.assertFalse(fixture.ok())
