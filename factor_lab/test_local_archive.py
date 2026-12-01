import sqlite3
import tempfile
import unittest
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from .planner import evaluate,plan
from .test_factor_lab import GAME,NOW,CUT,SHA
from .sources import evidence
from .local_archive import LocalArchive

class ArchiveTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.path=Path(self.tmp.name)/'archive.sqlite3'
        snapshot=list(plan(GAME,NOW))[3]
        self.row=evaluate(snapshot,'home_advantage',17,'home',evidence(True,'nhl_schedule',NOW,None,{'fixture':1}),CUT,'SIMULATED',SHA)
    def store(self):
        a=LocalArchive(self.path); self.addCleanup(a.close); return a
    def test_persistent_duplicate(self):
        a=self.store(); self.assertEqual(a.append([self.row])['added'],1)
        b=self.store(); self.assertEqual(b.append([{**self.row,'captured_at':'2026-12-01T23:01:00Z'}])['duplicates'],1); self.assertEqual(b.verify(),1)
    def test_category_isolation(self):
        a=self.store(); self.assertEqual(a.append([self.row,{**self.row,'data_category':'RECONSTRUCTED'}])['added'],2)
    def test_conflict_atomic(self):
        a=self.store(); a.append([self.row]); other={**self.row,'data_category':'RECONSTRUCTED'}
        with self.assertRaises(ValueError): a.append([other,{**self.row,'value':False}])
        self.assertEqual(a.verify(),1)
    def test_immutable_triggers(self):
        a=self.store(); a.append([self.row])
        for sql in ('UPDATE records SET payload=\'bad\'','DELETE FROM records'):
            with self.assertRaises(sqlite3.IntegrityError): a.db.execute(sql)
        self.assertEqual(a.verify(),1)
    def test_no_authentic(self):
        with self.assertRaises(ValueError): self.store().append([{**self.row,'data_category':'AUTHENTIC'}])
    def test_future_observation(self):
        with self.assertRaises(ValueError): self.store().append([{**self.row,'source_observed_at':'2026-12-01T23:01:00Z'}])
    def test_pending_window(self):
        with self.assertRaises(ValueError): self.store().append([{**self.row,'captured_at':NOW}])
    def test_foreign_db(self):
        with sqlite3.connect(self.path) as db: db.execute('CREATE TABLE other (x INTEGER)')
        with self.assertRaises(ValueError): LocalArchive(self.path)
    def test_concurrent_duplicate(self):
        def append():
            a=LocalArchive(self.path)
            try: return a.append([self.row])
            finally: a.close()
        with ThreadPoolExecutor(max_workers=2) as pool: results=list(pool.map(lambda _:append(),range(2)))
        self.assertEqual(sum(r['added'] for r in results),1); self.assertEqual(sum(r['duplicates'] for r in results),1)
