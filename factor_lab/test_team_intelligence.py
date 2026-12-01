import unittest
from .team_intelligence import TeamStandings
from .test_factor_lab import GAME,NOW,CUT,SHA
from .planner import evaluate,plan

class TeamTests(unittest.TestCase):
    def setUp(self):
        self.game={**GAME,'season_id':20262027}
        teams=['DET','CGY']+['X'+chr(65+i//26)+chr(65+i%26) for i in range(30)]
        self.payload={'standingsDateTimeUtc':NOW,'standings':[dict(teamAbbrev={'default':t},seasonId=20262027,gameTypeId=2,gamesPlayed=10,goalFor=35,goalAgainst=25) for t in teams]}
    def test_totals(self):
        s=TeamStandings(self.payload,NOW); r=s.collect(self.game,'home',CUT)
        self.assertEqual(r['season_gf']['value'],35); self.assertEqual(r['season_ga']['value'],25)
        self.assertEqual(evaluate(list(plan(self.game,NOW))[3],'season_gf',17,'home',r['season_gf'],NOW,'RECONSTRUCTED',SHA)['value'],35)
    def test_wrong_season(self): self.assertEqual(TeamStandings(self.payload,NOW).collect({**self.game,'season_id':20252026},'home',CUT)['season_gf']['rejection'],'source_unavailable')
    def test_late_snapshot(self): self.assertEqual(TeamStandings(self.payload,NOW).collect(self.game,'home','2026-12-01T22:00:00Z')['season_gf']['rejection'],'future_information')
    def test_incomplete(self):
        self.payload['standings'].pop()
        with self.assertRaises(ValueError): TeamStandings(self.payload,NOW)
    def test_duplicate(self):
        self.payload['standings'][-1]=self.payload['standings'][0]
        with self.assertRaises(ValueError): TeamStandings(self.payload,NOW)
    def test_invalid_goals(self):
        self.payload['standings'][0]['goalFor']=-1
        with self.assertRaises(ValueError): TeamStandings(self.payload,NOW)
    def test_target_final(self): self.assertEqual(TeamStandings(self.payload,NOW).collect({**self.game,'game_state':'OFF'},'home',CUT)['season_gf']['rejection'],'schedule_target_unverified')
