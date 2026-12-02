import unittest
from .feed_freshness import age_status,audit_exports

class FreshnessTests(unittest.TestCase):
    def test_threshold(self):
        self.assertEqual(age_status('2026-12-01T00:00:00Z','2026-12-02T00:00:00Z',24)['status'],'fresh')
        self.assertEqual(age_status('2026-12-01T00:00:00Z','2026-12-02T00:01:00Z',24)['status'],'stale')
    def test_invalid_future(self):
        self.assertEqual(age_status(None,'2026-12-02T00:00:00Z',12)['status'],'unverified_timestamp')
        self.assertEqual(age_status('2026-12-03T00:00:00Z','2026-12-02T00:00:00Z',12)['status'],'future_timestamp')
    def test_separate_publication(self):
        p={'fetchedAt':'2026-12-02T00:00:00Z','teams':{'a':{'publishedAt':'2026-11-30T00:00:00Z'}}}
        r=audit_exports(p,{}, {},'2026-12-02T00:00:00Z'); self.assertEqual(r['feeds']['lineups']['status'],'fresh'); self.assertEqual(r['feeds']['lineups']['publication_status_counts'],{'stale':1}); self.assertFalse(r['production_writes'])
