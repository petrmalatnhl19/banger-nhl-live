import unittest
from .lineup_intelligence import LineupEvidence
from .planner import digest
from .test_factor_lab import GAME,NOW,CUT
from . import test_team_intelligence as fixtures
from .team_intelligence import TeamForm
from .player_intelligence import PlayerHistory
from .planner import utc,iso

def item(p): return {'manifest':p,'manifest_sha256':digest(p)}

class LineupTests(unittest.TestCase):
    def setUp(self):
        self.game={**GAME,'season_id':20262027}
        self.p=dict(game_id=GAME['game_id'],team_id=17,scheduled_start_at=GAME['scheduled_start_at'],published_at=NOW,observed_at=NOW,reviewed_at=NOW,source_url='https://example.test/fixture',license='test fixture',review_status='reviewed_game_specific_projection',skater_ids=list(range(1,19)),pp_units=[list(range(1,6)),list(range(6,11))],pk_units=[list(range(11,15)),list(range(15,19))],key_absences={'player_ids':[19],'key_player_ids':[19,1],'definition':'fixture'})
    def test_units_and_absence(self):
        r=LineupEvidence([item(self.p)]).collect(self.game,'home',CUT)
        self.assertEqual(len(r['pp_units']['value']['units'][0]),5); self.assertEqual(len(r['pk_units']['value']['units'][0]),4); self.assertEqual(r['key_absences']['value']['player_ids'],[19])
    def test_no_inferred_units(self):
        del self.p['pk_units']; r=LineupEvidence([item(self.p)]).collect(self.game,'home',CUT)
        self.assertEqual(r['pk_units']['rejection'],'source_unavailable')
    def test_duplicate_unit_member(self):
        self.p['pp_units'][1][0]=1
        with self.assertRaises(ValueError): LineupEvidence([item(self.p)])
    def test_absence_conflicts_roster(self):
        self.p['key_absences']['player_ids']=[1]
        with self.assertRaises(ValueError): LineupEvidence([item(self.p)])
    def test_late_review(self): self.assertEqual(LineupEvidence([item(self.p)]).collect(self.game,'home','2026-12-01T22:00:00Z')['pp_units']['rejection'],'future_information')
    def test_wrong_game(self): self.assertEqual(LineupEvidence([item(self.p)]).collect({**self.game,'game_id':1},'home',CUT)['pp_units']['rejection'],'source_unavailable')
    def test_stability(self):
        t=fixtures.TeamTests(); t.setUp(); form=TeamForm(t.form(),NOW,17)
        prev=max((g for g in form.games.values() if g['gameState']=='OFF'),key=lambda g:g['startTimeUTC'])
        old={**self.p,'game_id':prev['id'],'scheduled_start_at':prev['startTimeUTC'],'published_at':'2026-11-30T00:00:00Z','observed_at':'2026-11-30T00:00:00Z','reviewed_at':'2026-11-30T00:00:00Z','skater_ids':list(range(2,20))}
        for k in ('pp_units','pk_units','key_absences'): old.pop(k)
        r=LineupEvidence([item(self.p),item(old)]).collect(self.game,'home',CUT,form)
        self.assertAlmostEqual(r['lineup_stability']['value'],17/18)
    def player_fixture(self):
        from datetime import timedelta
        t=fixtures.TeamTests(); t.setUp(); form=TeamForm(t.form(),NOW,17)
        self.p['even_strength_groups']=[[1,2,3],[4,5,6],[7,8,9],[10,11,12],[13,14],[15,16],[17,18]]
        prev=max((g for g in form.games.values() if g['gameState']=='OFF'),key=lambda g:g['startTimeUTC'])
        old={**self.p,'game_id':prev['id'],'scheduled_start_at':prev['startTimeUTC'],'published_at':'2026-11-30T00:00:00Z','observed_at':'2026-11-30T00:00:00Z','reviewed_at':'2026-11-30T00:00:00Z','even_strength_groups':[[1,2,4],[3,5,6],[7,8,9],[10,11,12],[13,14],[15,16],[17,18]]}
        games=[]
        for g in form.games.values():
            if g['gameState']!='OFF': continue
            ended=iso(utc(g['startTimeUTC'])+timedelta(hours=3))
            games.append(dict(game_id=g['id'],status='final',completed_at=ended,observed_at=ended,players=[dict(player_id=i,ice_seconds=600,goals=1,assists=0,shots=2,individual_xg=.5) for i in range(1,19)],groups=[dict(player_ids=[1,2,3],ice_seconds=300,xgf=.5,xga=.25)]))
        p=dict(team_id=17,season_id=20262027,game_type=2,situation='5on5',review_status='complete_game_level_reconciliation',observed_at=NOW,coverage_end_at=NOW,reviewed_at=NOW,source_url='https://example.test/fixture',license='test fixture',games=games)
        return form,LineupEvidence([item(self.p),item(old)]),p
    def test_player_history_descriptive(self):
        form,lineup,p=self.player_fixture(); r=PlayerHistory(item(p)).collect(self.game,'home',CUT,form,lineup)
        self.assertEqual(r['player_impact']['value']['available_players'],18)
        self.assertEqual(r['player_impact']['value']['players'][0]['goals'],5)
        self.assertEqual(r['new_line_performance']['value']['groups'][0]['xgf_per60'],6)
        self.assertEqual(r['new_line_performance']['value']['available_groups'],1)
    def test_player_history_missing_game(self):
        form,lineup,p=self.player_fixture(); p['games'].pop()
        self.assertEqual(PlayerHistory(item(p)).collect(self.game,'home',CUT,form,lineup)['player_impact']['rejection'],'coverage_unverified')
    def test_no_shared_minutes(self):
        form,lineup,p=self.player_fixture()
        for g in p['games']: g['groups']=[]
        self.assertEqual(PlayerHistory(item(p)).collect(self.game,'home',CUT,form,lineup)['new_line_performance']['rejection'],'coverage_unverified')
    def test_shared_time_inconsistent(self):
        _,_,p=self.player_fixture(); p['games'][0]['groups'][0]['ice_seconds']=601
        with self.assertRaises(ValueError): PlayerHistory(item(p))
    def test_player_history_future(self):
        form,lineup,p=self.player_fixture()
        self.assertEqual(PlayerHistory(item(p)).collect(self.game,'home','2026-12-01T22:00:00Z',form,lineup)['player_impact']['rejection'],'future_information')
