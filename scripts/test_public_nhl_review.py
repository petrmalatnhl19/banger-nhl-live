import datetime as dt
import unittest
from copy import deepcopy
from scripts.preview_public_nhl_merge import review_one
from scripts.test_public_nhl_merge_policy import PublicMergePolicyTests, PublicPayloadTests

class PublicNHLReviewTests(unittest.TestCase):
    def setUp(self):
        fixture=PublicMergePolicyTests()
        fixture.setUp()
        self.pr=deepcopy(fixture.pr)
        self.pr["head"]["sha"]="candidate"
        self.pr["base"]["sha"]="baseline"
        self.branch=self.pr["head"]["ref"]
        self.files=fixture.files
        self.checks=fixture.checks
        payload=PublicPayloadTests()
        payload.setUp()
        self.baseline=payload.old
        self.candidate=payload.basic
        self.now=payload.now
        self.calls=[]
        self.responses={}
        self.merges=[]
    def fetch(self,path):
        self.calls.append(path)
        if path in self.responses:
            return self.responses[path]()
        if path=="/pulls/1": return deepcopy(self.pr)
        if path=="/branches/main": return {"commit":{"sha":"baseline"}}
        if path=="/compare/baseline...candidate": return {"status":"ahead","behind_by":0}
        if path=="/pulls/1/files?per_page=100": return deepcopy(self.files)
        if path=="/commits/candidate/check-runs?per_page=100":
            return {"total_count":len(self.checks),"check_runs":deepcopy(self.checks)}
        raise AssertionError(path)
    def read(self,sha,path):
        self.assertEqual(path,"data/nhl.json")
        return deepcopy({"baseline":self.baseline,"candidate":self.candidate}[sha])
    def merge(self,number,sha):
        self.merges.append((number,sha))
        return {"merged":True}
    def review(self,write=False):
        result=review_one(self.fetch,self.read,1,self.branch,lambda:self.now,self.merge if write else None)
        if result!="merged": self.assertEqual(self.merges,[])
        return result
    def test_preview_has_no_write(self):
        self.assertEqual(self.review(),"preview passed; no merge performed")
    def test_merge_uses_exact_reviewed_head(self):
        self.assertEqual(self.review(True),"merged")
        self.assertEqual(self.merges,[(1,"candidate")])
    def test_old_candidate_ancestry_blocks(self):
        self.responses["/compare/baseline...candidate"]=lambda:{"status":"diverged","behind_by":1}
        self.assertIn("blocked",self.review(True))
    def test_incomplete_check_listing_blocks(self):
        self.responses["/commits/candidate/check-runs?per_page=100"]=lambda:{"total_count":99,"check_runs":self.checks}
        self.assertIn("blocked",self.review(True))
    def test_wrong_path_blocks_before_read(self):
        self.files[0]["filename"]="index.html"
        self.assertIn("blocked",self.review(True))
    def test_stale_data_blocks(self):
        self.candidate["updatedAt"]="2026-12-09T10:00:00Z"
        self.assertIn("blocked",self.review(True))
    def test_base_change_during_review_blocks(self):
        def changed():
            return {"commit":{"sha":"baseline" if self.calls.count("/branches/main")==1 else "new-base"}}
        self.responses["/branches/main"]=changed
        self.assertIn("blocked",self.review(True))
    def test_head_change_during_review_blocks(self):
        def changed():
            value=deepcopy(self.pr)
            if self.calls.count("/pulls/1")>1: value["head"]["sha"]="new-head"
            return value
        self.responses["/pulls/1"]=changed
        self.assertIn("blocked",self.review(True))
    def test_ci_change_during_review_blocks(self):
        def changed():
            checks=deepcopy(self.checks)
            if self.calls.count("/commits/candidate/check-runs?per_page=100")>1:
                checks[0]["conclusion"]="failure"
            return {"total_count":len(checks),"check_runs":checks}
        self.responses["/commits/candidate/check-runs?per_page=100"]=changed
        self.assertIn("blocked",self.review(True))
    def test_github_rejection_not_reported_as_success(self):
        result=review_one(self.fetch,self.read,1,self.branch,lambda:self.now,lambda n,s:{"merged":False})
        self.assertIn("blocked",result)
