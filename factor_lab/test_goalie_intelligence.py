import unittest
from .goalie_intelligence import collect_goalie_stats
from .test_factor_lab import NOW,CUT

class GoalieTests(unittest.TestCase):
    def setUp(self):
        self.identity={'value':{'goalie_id':123,'status':'confirmed'},'source_observed_at':NOW,'source_published_at':NOW}
        self.row=dict(goalie_id='123',team_code='DET',situation='all',fetched_at='2026-12-01T22:00:00Z',created_at='2026-12-01T22:01:00Z',shots_against=100,goals_against=10,x_goals_against=12,gsax=2,source_sha256='a'*64,coverage_end_at='2026-12-01T20:00:00Z',source_published_at='2026-12-01T21:00:00Z',coverage_verified_at='2026-12-01T22:02:00Z',coverage_source_sha256='b'*64)
    def collect(self,rows): return collect_goalie_stats(rows,self.identity,'DET',CUT)
    def test_metrics(self):
        r=self.collect([self.row]); self.assertAlmostEqual(r['goalie_sv']['value'],.9); self.assertEqual(r['gsax']['value'],2); self.assertEqual(r['gsax_100']['value'],2)
    def test_no_coverage(self):
        r=dict(self.row); del r['coverage_end_at']; self.assertEqual(self.collect([r])['gsax']['rejection'],'coverage_unverified')
    def test_future_coverage(self):
        self.assertEqual(self.collect([{**self.row,'coverage_end_at':'2026-12-02T00:00:00Z'}])['gsax']['rejection'],'future_information')
    def test_zero_shots(self):
        self.assertEqual(self.collect([{**self.row,'shots_against':0}])['gsax']['rejection'],'invalid_value')
    def test_wrong_team(self):
        self.assertEqual(self.collect([{**self.row,'team_code':'CGY'}])['gsax']['rejection'],'source_unavailable')
    def test_conflict(self):
        self.assertEqual(self.collect([self.row,{**self.row,'gsax':3}])['gsax']['rejection'],'conflicting_source_observations')
    def test_identity_required(self):
        self.assertEqual(collect_goalie_stats([self.row],None,'DET',CUT)['gsax']['rejection'],'goalie_identity_unverified')
