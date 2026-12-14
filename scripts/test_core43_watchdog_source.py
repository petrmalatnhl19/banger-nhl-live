import datetime as dt
import hashlib
import unittest
import io
import json
import zipfile
from unittest.mock import patch
from scripts.core43_watchdog_source import trusted, receipt_age, read_receipt, REPO

NOW=dt.datetime.fromisoformat('2026-12-01T10:00:00+00:00')
RUN=dict(id=1,head_branch='main',head_repository={'full_name':REPO},event='schedule',
         conclusion='success',status='completed',head_sha='abc',run_attempt=1,
         updated_at='2026-12-01T09:10:00Z',run_started_at='2026-12-01T09:05:00Z')
RECEIPT=dict(schema='core43.source-freshness.v1',run_id=1,sha='abc',attempt=1,source_snapshot_at='2026-12-01T09:06:00Z')

class SourceTests(unittest.TestCase):
    def test_trusted(self): self.assertTrue(trusted(RUN,REPO))
    def test_fork(self): self.assertFalse(trusted(dict(RUN,head_repository={'full_name':'other/repo'}),REPO))
    def test_branch(self): self.assertFalse(trusted(dict(RUN,head_branch='feature'),REPO))
    def test_failed(self): self.assertFalse(trusted(dict(RUN,conclusion='failure'),REPO))
    def test_active(self): self.assertFalse(trusted(dict(RUN,status='in_progress'),REPO))
    def test_pr(self): self.assertFalse(trusted(dict(RUN,event='pull_request'),REPO))
    def test_age(self): self.assertEqual(receipt_age(RECEIPT,RUN,NOW)['age_seconds'],3240)
    def test_stale(self): self.assertEqual(receipt_age(RECEIPT,RUN,NOW)['state'],'stale_source')
    def test_repeated_attempt(self):
        with self.assertRaises(ValueError): receipt_age(dict(RECEIPT,attempt=2),RUN,NOW)
    def test_wrong_sha(self):
        with self.assertRaises(ValueError): receipt_age(dict(RECEIPT,sha='other'),RUN,NOW)
    def test_future(self):
        with self.assertRaises(ValueError): receipt_age(dict(RECEIPT,source_snapshot_at='2026-12-01T10:10:00Z'),RUN,NOW)
    def test_missing(self): self.assertEqual(read_receipt(REPO,[],NOW,'token')['state'],'not_measured')
    def test_artifact_integration(self):
        data=io.BytesIO()
        with zipfile.ZipFile(data,'w') as archive:
            archive.writestr('core43-source-freshness.json',json.dumps(RECEIPT))
        class Fake:
            def open(self, request, timeout):
                if '/runs/1/artifacts?' in request.full_url:
                    return io.BytesIO(json.dumps({'artifacts':[{'name':'core43-source-freshness','expired':False,'size_in_bytes':len(data.getvalue()),'id':9,'workflow_run':{'id':1},'digest':'sha256:'+hashlib.sha256(data.getvalue()).hexdigest()}]}).encode())
                self.assert_url=request.full_url
                return io.BytesIO(data.getvalue())
        fake=Fake()
        with patch('urllib.request.build_opener',return_value=fake):
            self.assertEqual(read_receipt(REPO,[dict(RUN,conclusion='failure'),RUN],NOW,'fixture')['state'],'stale_source')
        self.assertTrue(fake.assert_url.endswith('/artifacts/9/zip'))
