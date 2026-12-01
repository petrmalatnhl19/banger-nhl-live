import unittest
from .goalie_intelligence import collect_goalie_stats
from .test_factor_lab import NOW,CUT
from . import test_factor_lab as fixtures
from .test_factor_lab import GAME
from .schedule_intelligence import ScheduleHistory
from .goalie_workload import GoalieWorkload,minutes_seconds

class GoalieTests(unittest.TestCase):
    def setUp(self):
        self.identity={'value':{'goalie_id':123,'status':'confirmed'},'source_observed_at':NOW,'source_published_at':NOW}
        self.row=dict(goalie_id='123',team_code='DET',situation='all',fetched_at='2026-12-01T22:00:00Z',created_at='2026-12-01T22:01:00Z',shots_against=100,goals_against=10,x_goals_against=12,gsax=2,source_sha256='a'*64,coverage_end_at='2026-12-01T20:00:00Z',source_published_at='2026-12-01T21:00:00Z',coverage_verified_at='2026-12-01T22:02:00Z',coverage_source_sha256='b'*64)
        from .planner import digest
        self.row['coverage_manifest']=dict(snapshot_sha256='a'*64,goalie_id='123',team_code='DET',coverage_end_at=self.row['coverage_end_at'],source_published_at=self.row['source_published_at'],reviewed_at=self.row['coverage_verified_at'],source_url='https://example.test/fixture',review_status='complete_game_level_reconciliation',games=[dict(game_id=1,status='final',completed_at='2026-12-01T19:00:00Z',observed_at='2026-12-01T20:00:00Z',shots_against=100,goals_against=10,x_goals_against=12)])
        self.row['coverage_source_sha256']=digest(self.row['coverage_manifest'])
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
    def test_bare_checksum_not_proof(self):
        r=dict(self.row); del r['coverage_manifest']; self.assertEqual(self.collect([r])['gsax']['rejection'],'coverage_unverified')
    def test_tampered_manifest(self):
        self.row['coverage_manifest']['games'][0]['shots_against']=99
        self.assertEqual(self.collect([self.row])['gsax']['rejection'],'coverage_unverified')
    def test_reconciled_totals_required(self):
        from .planner import digest
        self.row['coverage_manifest']['games'][0]['shots_against']=99
        self.row['coverage_source_sha256']=digest(self.row['coverage_manifest'])
        self.assertEqual(self.collect([self.row])['gsax']['rejection'],'coverage_unverified')

    def workload(self):
        h=ScheduleHistory(fixtures.FactorTests().schedule_history(),NOW)
        doc={'source':'official_nhl_final_boxscore','historicalPredictionMutation':False,'generatedAt':'2026-12-01T22:00:00Z','games':[]}
        for gid,day in [(1,'2026-11-28'),(2,'2026-11-30')]:
            doc['games'].append({'gameId':gid,'gameDate':day,'home':{'participants':[{'playerId':123,'toi':'60:00'}]},'away':{'participants':[{'playerId':456,'toi':'60:00'}]}})
        return h,doc
    def test_workload_minutes(self):
        h,d=self.workload(); self.assertEqual(GoalieWorkload(d,NOW).collect(GAME,'home',CUT,self.identity,h)['value'],120)
    def test_workload_incomplete(self):
        h,d=self.workload(); d['games'].pop(); self.assertEqual(GoalieWorkload(d,NOW).collect(GAME,'home',CUT,self.identity,h)['rejection'],'schedule_history_incomplete')
    def test_workload_target_excluded(self):
        h,d=self.workload(); d['games'].append({'gameId':GAME['game_id'],'gameDate':'2026-12-01','home':{'participants':[{'playerId':123,'toi':'60:00'}]}})
        self.assertEqual(GoalieWorkload(d,NOW).collect(GAME,'home',CUT,self.identity,h)['value'],120)
    def test_workload_future(self):
        h,d=self.workload(); self.assertEqual(GoalieWorkload(d,'2026-12-01T23:01:00Z').collect(GAME,'home',CUT,self.identity,h)['rejection'],'future_information')
    def test_workload_toi_validation(self):
        self.assertEqual(minutes_seconds('56:59'),3419)
        for v in ('60:60','99:00',None):
            with self.assertRaises(ValueError): minutes_seconds(v)
