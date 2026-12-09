import unittest
from datetime import datetime, timezone, timedelta
from scripts.lineups_reliability import age, health, scope
class ReliabilityTests(unittest.TestCase):
    def test_thresholds(self):
        now=datetime(2026,11,28,tzinfo=timezone.utc)
        for minutes, expected in [(0,"healthy"),(29,"healthy"),(30,"backup_due"),(60,"alert")]:
            self.assertEqual(health((now-timedelta(minutes=minutes)).isoformat(),now),expected)
    def test_future_and_naive(self):
        now=datetime(2026,11,28,tzinfo=timezone.utc)
        for stamp in ["2026-11-29T00:00:00Z","2026-11-28T00:00:00"]:
            with self.assertRaises(ValueError): age(stamp,now)
    def test_scope(self):
        scope(["lineups.json"])
        for paths in [[],["lineups.json","index.html"],["scripts/update_lineups.py"],["other.json"]]:
            with self.assertRaises(ValueError): scope(paths)

import json
import tempfile
from pathlib import Path
from scripts.lineups_reliability import validate, backup_decision, merge_candidate

class SnapshotTests(unittest.TestCase):
    def setUp(self):
        self.snapshot=json.loads((Path(__file__).parent/"fixtures/lineups_reliability_snapshot.json").read_text())
        self.now=datetime.fromisoformat("2026-11-28T18:16:00+00:00")
        self.expected=set(self.snapshot["lineups"]["teams"])
    def run_gate(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            for filename,key in [("lineups.json","lineups"),("lineup_core_report.json","report"),("starting_goalies.json","goalies"),("rotowire_goalies.json","rotowire")]:
                (root/filename).write_text(json.dumps(self.snapshot[key]))
            return validate(root,self.now,self.expected)
    def test_real_snapshot(self):
        self.assertEqual(self.run_gate(),30)
        for key in ("jets","sabres"):
            self.assertEqual(self.snapshot["lineups"]["teams"][key]["projectedAlignment"]["forwards"],11)
            self.assertFalse(self.snapshot["report"]["teams"][key]["alternativeFormationVerified"])
    def test_missing_team(self):
        del self.snapshot["lineups"]["teams"]["jets"]
        with self.assertRaises(ValueError): self.run_gate()
    def test_duplicate_extra(self):
        t=self.snapshot["lineups"]["teams"]["jets"]
        t["projectedAlignment"]["extraDefenders"]=[t["forwards"][0][0]]
        self.snapshot["report"]["teams"]["jets"]["alternativeFormation"]=t["projectedAlignment"]
        with self.assertRaises(ValueError): self.run_gate()
    def test_stale(self):
        self.now+=timedelta(hours=1)
        with self.assertRaises(ValueError): self.run_gate()
    def test_false_completeness(self):
        self.snapshot["report"]["teams"]["jets"]["complete"]=False
        with self.assertRaises(ValueError): self.run_gate()
    def test_backup(self):
        stamp=(self.now-timedelta(minutes=31)).isoformat()
        self.assertEqual(backup_decision(stamp,True,self.now),"wait")
        self.assertEqual(backup_decision(stamp,False,self.now),"dispatch_candidate")

class MergeTests(unittest.TestCase):
    def setUp(self):
        self.policy=dict(verified=True,required_checks={"gate":123},actor_id=42,repository="owner/repo")
        self.pr=dict(draft=False,state="open",mergeable=True,actor_id=42,repository="owner/repo",branch="automation/refresh-nhl-lineups",base_branch="main",head="h",base="b",data_validated=True)
        self.paths=[dict(filename="lineups.json",status="modified")]
        self.checks=[dict(name="gate",app_id=123,head="h",conclusion="success")]
    def decision(self):
        return merge_candidate(self.pr,self.paths,self.checks,self.policy,"h","b")
    def test_positive(self):
        self.assertTrue(self.decision())
    def test_unverified_policy(self):
        self.policy["verified"]=False
        self.assertFalse(self.decision())
    def test_wrong_actor(self):
        self.pr["actor_id"]=43
        self.assertFalse(self.decision())
    def test_wrong_app(self):
        self.checks[0]["app_id"]=124
        self.assertFalse(self.decision())
    def test_old_head(self):
        self.checks[0]["head"]="old"
        self.assertFalse(self.decision())
    def test_rename(self):
        self.paths[0]["previous_filename"]="index.html"
        self.assertFalse(self.decision())
    def test_failed_check(self):
        self.checks[0]["conclusion"]="failure"
        self.assertFalse(self.decision())

class IntegrationTests(MergeTests):
    def test_observation_only(self):
        from scripts.lineups_reliability_plan import plan
        now=datetime(2026,11,28,18,16,tzinfo=timezone.utc)
        evidence=dict(pr=self.pr,paths=self.paths,checks=self.checks,policy=self.policy,head="h",base="b",runs=dict(complete=True,last_success=(now-timedelta(minutes=31)).isoformat(),active_or_queued=False))
        result=plan(evidence,now)
        self.assertEqual(result,dict(mode="observe_only",backup="dispatch_candidate",merge_candidate=True,actions_executed=0))
        evidence["runs"]["active_or_queued"]=True
        self.assertEqual(plan(evidence,now)["backup"],"wait")
        evidence["runs"]["complete"]=False
        self.assertEqual(plan(evidence,now)["backup"],"unknown")
    def test_workflow_gate_order(self):
        workflow=(Path(__file__).resolve().parents[1]/".github/workflows/lineups.yml").read_text()
        self.assertLess(workflow.index("Require successful goalie publication before opening data PR"),workflow.index("Validate generated data before opening data PR"))
        self.assertLess(workflow.index("Validate generated data before opening data PR"),workflow.index("Open or update lineup refresh pull request"))
        self.assertIn("cancel-in-progress: false",workflow)

class PublicationGateTests(SnapshotTests):
    def setUp(self):
        super().setUp()
        import copy
        self.baseline=copy.deepcopy(self.snapshot["lineups"]["teams"])
    def run_gate(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            for filename,key in [("lineups.json","lineups"),("lineup_core_report.json","report"),("starting_goalies.json","goalies"),("rotowire_goalies.json","rotowire")]:
                (root/filename).write_text(json.dumps(self.snapshot[key]))
            return validate(root,self.now,self.expected,self.baseline)
    def test_coverage_regression(self):
        t=self.snapshot["lineups"]["teams"]["jets"]
        del t["projectedAlignment"]
        d=self.snapshot["report"]["teams"]["jets"]
        d["complete"]=False
        del d["alternativeFormation"]
        self.snapshot["report"]["summary"].update(complete=29,incomplete=3)
        with self.assertRaisesRegex(ValueError,"coverage regression"): self.run_gate()
    def test_historical_unchanged(self):
        stamp=(self.now-timedelta(hours=73)).isoformat()
        self.snapshot["lineups"]["teams"]["jets"]["publishedAt"]=stamp
        self.baseline["jets"]["publishedAt"]=stamp
        self.snapshot["report"]["teams"]["jets"]["freshness"]="historical_over_72h"
        self.assertEqual(self.run_gate(),30)
    def test_historical_new(self):
        self.snapshot["lineups"]["teams"]["jets"]["publishedAt"]=(self.now-timedelta(hours=73)).isoformat()
        self.snapshot["report"]["teams"]["jets"]["freshness"]="historical_over_72h"
        with self.assertRaisesRegex(ValueError,"stale source"): self.run_gate()
    def test_shell_publication_barrier(self):
        import subprocess, os, sys
        workflow=(Path(__file__).resolve().parents[1]/".github/workflows/lineups.yml").read_text()
        command=workflow.split("Require successful goalie publication before opening data PR",1)[1].split("run: ",1)[1].splitlines()[0]
        for status, valid, expected in [("true",True,True),("false",True,False),("",True,False),("true",False,False)]:
            with tempfile.TemporaryDirectory() as tmp:
                marker=Path(tmp)/"published"
                env=dict(os.environ,CORE43_ROTOWIRE_PUBLISH_OK=status)
                result=subprocess.run(["bash","-e","-c",command+"\n"+("true" if valid else "false")+"\ntouch published"],cwd=tmp,env=env,capture_output=True)
                self.assertEqual(marker.exists(),expected)
                self.assertEqual(result.returncode==0,expected)


class SpecialPublicationGateTests(unittest.TestCase):
    def setUp(self):
        from copy import deepcopy
        self.snapshot=json.loads((Path(__file__).parent/"fixtures/lineups_reliability_snapshot.json").read_text())
        self.now=datetime.fromisoformat("2026-11-28T18:16:00+00:00")
        self.team="jets"
        stamp=(self.now-timedelta(hours=73)).isoformat()
        self.snapshot["lineups"]["teams"][self.team]["publishedAt"]=stamp
        self.snapshot["report"]["teams"][self.team]["freshness"]="historical_over_72h"
        self.baseline=deepcopy(self.snapshot["lineups"]["teams"])
        names=["Skater "+chr(65+i) for i in range(10)]
        self.rosters={self.team:{"forwards":names[:6],"defense":names[6:],"goalies":["Goalie Test"],"playerIds":{**dict(zip(names,range(1,11))),"Goalie Test":99}}}
        self.record=self.snapshot["lineups"]["teams"][self.team]
        self.record.update(powerplay=[names[:5],names[5:]],powerplayPlayerIds=[list(range(1,6)),list(range(6,11))],
            powerplaySource={"status":"undated_projection","url":"https://www.fsroundup.com/nhl/line-combinations/winnipeg-jets","publishedAt":None,"retrievedAt":self.now.isoformat()})
    def run_gate(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            for filename,key in [("lineups.json","lineups"),("lineup_core_report.json","report"),("starting_goalies.json","goalies"),("rotowire_goalies.json","rotowire")]:
                (root/filename).write_text(json.dumps(self.snapshot[key]))
            (root/"nhl_rosters.json").write_text(json.dumps({"teams":self.rosters}))
            return validate(root,self.now,set(self.baseline),self.baseline)
    def test_independent_special_update_on_historical_projection(self):
        self.assertEqual(self.run_gate(),30)
    def test_ordinary_change_still_rejected(self):
        self.record["source"]="https://example.invalid"
        with self.assertRaisesRegex(ValueError,"stale source"):
            self.run_gate()
    def test_wrong_identity_rejected(self):
        self.record["powerplayPlayerIds"][0][0]=999
        with self.assertRaisesRegex(ValueError,"same-club"):
            self.run_gate()
    def test_missing_evidence_rejected(self):
        del self.record["powerplaySource"]
        with self.assertRaisesRegex(ValueError,"partial special-unit"):
            self.run_gate()
    def test_stale_retrieval_rejected(self):
        self.record["powerplaySource"]["retrievedAt"]=(self.now-timedelta(minutes=31)).isoformat()
        with self.assertRaisesRegex(ValueError,"stale or future"):
            self.run_gate()
    def test_unexpected_source_rejected(self):
        self.record["powerplaySource"]["url"]="https://example.invalid"
        with self.assertRaisesRegex(ValueError,"unexpected special"):
            self.run_gate()
