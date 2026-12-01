import unittest
from .team_intelligence import TeamStandings, TeamSummary, TeamForm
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
    def summary(self):
        return {'total':32,'data':[dict(teamId=i,seasonId=20262027,gamesPlayed=10,powerPlayPct=.2,penaltyKillPct=.8,shotsForPerGame=30,faceoffWinPct=.51) for i in range(1,33)]}
    def test_summary_metrics(self):
        r=TeamSummary(self.summary(),NOW).collect(self.game,'home',CUT)
        self.assertEqual(r['special_teams']['value'],{'pp':.2,'pk':.8}); self.assertEqual(r['shots']['value'],30); self.assertEqual(r['faceoffs']['value'],.51)
    def test_summary_bad_fraction(self):
        p=self.summary(); p['data'][16]['powerPlayPct']=20
        self.assertEqual(TeamSummary(p,NOW).collect(self.game,'home',CUT)['special_teams']['rejection'],'invalid_value')
    def test_summary_future(self): self.assertEqual(TeamSummary(self.summary(),NOW).collect(self.game,'home','2026-12-01T22:00:00Z')['shots']['rejection'],'future_information')
    def form(self):
        from datetime import timedelta
        from .planner import utc,iso
        rows=[]
        for i in range(84):
            delta=i-5; start=iso(utc(GAME['scheduled_start_at'])+timedelta(days=delta))
            rows.append(dict(id=GAME['game_id'] if delta==0 else i+1,gameType=2,season=20262027,startTimeUTC=start,gameState='OFF' if delta<0 else 'FUT',gameScheduleState='OK',homeTeam={'id':17,'score':3},awayTeam={'id':20,'score':2},gameOutcome={'lastPeriodType':'REG'}))
        return {'currentSeason':20262027,'games':rows}
    def test_form_exact_five(self):
        p=self.form(); p['games'][4]['homeTeam']['score']=1; p['games'][4]['gameOutcome']['lastPeriodType']='OT'
        self.assertEqual(TeamForm(p,NOW,17).collect(self.game,'home',CUT)['value'],.9)
    def test_form_missing_prior(self):
        p=self.form(); p['games'][4]['gameState']='LIVE'
        self.assertEqual(TeamForm(p,NOW,17).collect(self.game,'home',CUT)['rejection'],'schedule_history_incomplete')
    def test_form_incomplete_schedule(self):
        p=self.form(); p['games'].pop()
        with self.assertRaises(ValueError): TeamForm(p,NOW,17)
