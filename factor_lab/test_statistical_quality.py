import unittest
from .statistical_quality import summarize,coverage_diagnostics
from .registry import REGISTRY

def row(i=1,value=20,category='RECONSTRUCTED',**extra):
    return dict(game_id=i,side='home',team_id=17,factor_id='shots',factor_version=REGISTRY['shots']['factor_version'],unit='shots_per_game',quality_status='valid',missing_reason=None,value=value,data_category=category,source_sha256='a'*64,as_of='2026-12-01T23:00:00Z',scheduled_start_at='2026-12-02T00:00:00Z',**extra)

class StatisticalQualityTests(unittest.TestCase):
    def test_empty(self):
        r=summarize([]); self.assertEqual(len(r['factors']),40); self.assertFalse(r['production_ready'])
    def test_small_sample(self):
        r=summarize([row()])['factors']['shots']['RECONSTRUCTED']; self.assertEqual(r['descriptive_status'],'insufficient_sample'); self.assertIsNone(r['distribution'])
    def test_distribution(self):
        r=summarize([row(i,i) for i in range(1,31)])['factors']['shots']['RECONSTRUCTED']; self.assertEqual(r['distribution']['mean'],15.5); self.assertEqual(r['distinct_valid_games'],30)
    def test_duplicate_does_not_inflate(self):
        r=summarize([row()]*30)['factors']['shots']['RECONSTRUCTED']; self.assertEqual(r['distinct_valid_games'],1); self.assertEqual(r['duplicate_rows'],29)
    def test_conflict_rejected(self):
        r=summarize([row(),row(value=21)])['factors']['shots']['RECONSTRUCTED']; self.assertEqual(r['valid_game_sides'],0); self.assertEqual(r['missing_reasons']['conflicting_game_side'],1)
    def test_categories_separate(self):
        r=summarize([row(category='SIMULATED'),row()])['factors']['shots']; self.assertEqual(r['SIMULATED']['valid_game_sides'],1); self.assertEqual(r['RECONSTRUCTED']['valid_game_sides'],1)
    def test_other_window(self):
        r=summarize([{**row(),'as_of':'2026-12-01T22:00:00Z'}]); self.assertEqual(r['excluded']['not_reference_window'],1)
    def test_missing_and_invalid(self):
        r=summarize([{**row(),'quality_status':'missing','value':None,'missing_reason':'source_unavailable'},row(2,-1)])['factors']['shots']['RECONSTRUCTED']; self.assertEqual(r['valid_game_sides'],0); self.assertEqual(r['expected_game_sides'],2)
    def test_source_coverage_counts(self):
        a={**row(),'snapshot_id':'a','source':'nhl'}
        b={**row(2),'snapshot_id':'b','source':None,'quality_status':'missing','missing_reason':'source_unavailable','value':None}
        r=coverage_diagnostics([a,a,b]); self.assertEqual(r['records'],2); self.assertEqual(r['sources']['nhl']['missing'],1); self.assertEqual(r['missing_reasons']['source_unavailable'],1)
