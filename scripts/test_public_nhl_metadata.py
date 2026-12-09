import datetime as dt
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from copy import deepcopy

from scripts.public_nhl_metadata import SOURCES, record, valid_metadata, write_metadata, verify_metadata
from scripts.check_public_nhl_output import validate_changes
from scripts.public_nhl_merge_policy import eligible
from scripts.preview_public_nhl_merge import review_one
from scripts.test_public_nhl_merge_policy import PublicMergePolicyTests, PublicPayloadTests

SHA = "a" * 40
STAMP = "2026-12-09T11:55:00Z"

class MetadataContractTests(unittest.TestCase):
    def test_exact_record_for_all_three_sources(self):
        for path, meta, field in SOURCES.values():
            payload = {field: STAMP}
            expected = {"version":1,"path":path,"blobSha":SHA,"timestamp":STAMP}
            self.assertEqual(record(path,payload,SHA),expected)
            self.assertTrue(valid_metadata(expected,path,payload,SHA))
            for patch in ({"version":True},{"path":"wrong"},{"blobSha":"b"*40},
                          {"timestamp":"2026-12-09T11:56:00Z"},{"extra":1}):
                self.assertFalse(valid_metadata({**expected,**patch},path,payload,SHA))

    def test_bad_timezone_and_hash_rejected(self):
        path, _, field = SOURCES["basic"]
        for timestamp in ("2026-12-09","not-a-date","2026-12-09T11:55:00"):
            with self.assertRaises(ValueError):
                record(path,{field:timestamp},SHA)
        with self.assertRaises(ValueError):
            record(path,{field:STAMP},"main")

    def test_real_git_blob_identity_and_source_change(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp).resolve()
            subprocess.run(["git","init","-q"],cwd=root,check=True)
            (root/"data").mkdir()
            for mode,(path,meta,field) in SOURCES.items():
                source=root/path
                source.write_text(json.dumps({field:STAMP,"example":[1,2,3]}),encoding="utf-8")
                value=write_metadata(root,mode)
                self.assertEqual(value,verify_metadata(root,mode))
                self.assertLess((root/meta).stat().st_size,512)
                source.write_text(json.dumps({field:STAMP,"example":[1,2,4]}),encoding="utf-8")
                with self.assertRaises(ValueError):
                    verify_metadata(root,mode)

    def test_wrong_output_scope_and_hash_block_publication(self):
        fixture=PublicPayloadTests()
        fixture.setUp()
        path,meta,_=SOURCES["basic"]
        payload=fixture.basic
        values={path:payload,meta:record(path,payload,SHA)}
        changes={path:False,meta:False}
        read_old=lambda p,a: fixture.old
        self.assertEqual(validate_changes("basic",changes,values.__getitem__,read_old,fixture.now,lambda p:SHA),2)
        for bad in ({**values[meta],"blobSha":"b"*40},{**values[meta],"timestamp":fixture.old["updatedAt"]}):
            values[meta]=bad
            with self.assertRaises(ValueError):
                validate_changes("basic",changes,values.__getitem__,read_old,fixture.now,lambda p:SHA)
        with self.assertRaises(ValueError):
            validate_changes("basic",{meta:False},values.__getitem__,read_old,fixture.now,lambda p:SHA)

    def test_pr_metadata_only_and_cross_source_rejected(self):
        fixture=PublicMergePolicyTests()
        fixture.setUp()
        source,meta,_=SOURCES["basic"]
        files=[{"filename":source,"status":"modified"},{"filename":meta,"status":"modified"}]
        fixture.pr["changed_files"]=2
        self.assertTrue(eligible(fixture.pr,files,fixture.checks))
        files[1]["filename"]=SOURCES["season"][1]
        self.assertFalse(eligible(fixture.pr,files,fixture.checks))
        fixture.pr["changed_files"]=1
        self.assertFalse(eligible(fixture.pr,[{"filename":meta,"status":"modified"}],fixture.checks))

    def test_merge_still_validates_full_payload_and_exact_metadata(self):
        p=PublicMergePolicyTests()
        p.setUp()
        data=PublicPayloadTests()
        data.setUp()
        source,meta,_=SOURCES["basic"]
        p.pr["head"]["sha"]="candidate"
        p.pr["base"]["sha"]="baseline"
        p.pr["changed_files"]=2
        files=[{"filename":source,"status":"modified","sha":SHA},
               {"filename":meta,"status":"modified","sha":"b"*40}]
        values={source:data.basic,meta:record(source,data.basic,SHA)}
        old={source:data.old,meta:record(source,data.old,"c"*40)}
        merges=[]
        def fetch(path):
            if path=="/pulls/1":return deepcopy(p.pr)
            if path=="/branches/main":return {"commit":{"sha":"baseline"}}
            if path=="/compare/baseline...candidate":return {"status":"ahead","behind_by":0}
            if path=="/pulls/1/files?per_page=100":return deepcopy(files)
            if path=="/commits/candidate/check-runs?per_page=100":
                return {"total_count":len(p.checks),"check_runs":deepcopy(p.checks)}
            raise AssertionError(path)
        def read(sha,path):
            return deepcopy((values if sha=="candidate" else old)[path])
        def merge(number,sha):
            merges.append((number,sha))
            return {"merged":True}
        def review():
            return review_one(fetch,read,1,p.pr["head"]["ref"],lambda:data.now,merge)
        self.assertEqual(review(),"merged")
        self.assertEqual(merges,[(1,"candidate")])
        merges.clear()
        values[meta]["blobSha"]="d"*40
        self.assertIn("blocked",review())
        self.assertEqual(merges,[])
        values[meta]=record(source,values[source],SHA)
        values[source]["standings"].pop()
        self.assertIn("blocked",review())
        self.assertEqual(merges,[])
