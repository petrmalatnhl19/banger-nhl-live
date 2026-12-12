import tempfile
import unittest
from pathlib import Path
from .readiness import audit,archive_rows,preview
from .local_archive import LocalArchive
from . import test_local_archive as fixtures

class ReadinessTests(unittest.TestCase):
    def test_empty(self):
        r=audit([]); self.assertEqual(r['registered'],40); self.assertEqual(r['statuses'].get('registered_only',0),0); self.assertEqual(r['statuses']['implemented_no_accepted_archive_evidence'],40)
    def test_categories_separate(self):
        f=fixtures.ArchiveTests(); f.setUp(); self.addCleanup(f.doCleanups)
        r=audit([f.row,{**f.row,'data_category':'RECONSTRUCTED'}]); self.assertEqual(r['factors']['home_advantage']['status'],'reconstructed_example_only'); self.assertEqual(r['factors']['home_advantage']['valid_by_category']['SIMULATED'],1)
    def test_readonly_archive(self):
        f=fixtures.ArchiveTests(); f.setUp(); self.addCleanup(f.doCleanups)
        a=LocalArchive(f.path); a.append([f.row]); a.close()
        before=f.path.read_bytes(); self.assertEqual(len(archive_rows(f.path)),1); self.assertEqual(f.path.read_bytes(),before)
    def test_missing_archive_does_not_create(self):
        import sqlite3
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'missing.sqlite3'
            with self.assertRaises(sqlite3.OperationalError): archive_rows(p)
            self.assertFalse(p.exists())
    def test_preview_not_archive(self):
        from .test_factor_lab import GAME,NOW,SHA
        from .sources import Sources
        r=preview([GAME,{**GAME,'game_state':'OFF'}],Sources('/nonexistent'),NOW,SHA)
        self.assertEqual(r['games'],1); self.assertFalse(r['archive_eligible']); self.assertNotIn('records',r)
        self.assertEqual(r['factors']['home_advantage']['available'],2)
    def test_backup_restore(self):
        import sqlite3
        f=fixtures.ArchiveTests(); f.setUp(); self.addCleanup(f.doCleanups)
        a=LocalArchive(f.path); a.append([f.row]); a.close()
        target=f.path.with_name('restored.sqlite3')
        with sqlite3.connect(f.path) as source, sqlite3.connect(target) as copy: source.backup(copy)
        self.assertEqual(archive_rows(f.path),archive_rows(target))
