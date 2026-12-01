import unittest
from .lineup_intelligence import LineupEvidence
from .planner import digest
from .test_factor_lab import GAME,NOW,CUT
from . import test_team_intelligence as fixtures
from .team_intelligence import TeamForm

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
