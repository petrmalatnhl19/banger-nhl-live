import unittest
from .team_intelligence import TeamStandings, TeamSummary, TeamForm, TeamEvents
from .test_factor_lab import GAME,NOW,CUT,SHA
from .planner import evaluate,plan
from .team_advanced import AdvancedTeam
from .planner import digest,utc,iso
from .context_intelligence import ContextEvidence
from .historical_ratings import HistoricalRatings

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
    def test_head_to_head_prior_only(self):
        r=TeamForm(self.form(),NOW,17).head_to_head(self.game,'home',CUT)
        self.assertEqual(r['value']['count'],5); self.assertNotIn(GAME['game_id'],[g['game_id'] for g in r['value']['games']])
    def test_head_to_head_no_history(self):
        p=self.form()
        for g in p['games'][:5]: g['awayTeam']['id']=21
        self.assertEqual(TeamForm(p,NOW,17).head_to_head(self.game,'home',CUT)['rejection'],'source_unavailable')
    def test_head_to_head_late(self): self.assertEqual(TeamForm(self.form(),NOW,17).head_to_head(self.game,'home','2026-12-01T22:00:00Z')['rejection'],'future_information')
    def test_coach_context(self):
        form=TeamForm(self.form(),NOW,17)
        p=dict(kind='coach_change',game_id=GAME['game_id'],team_id=17,scheduled_start_at=GAME['scheduled_start_at'],observed_at=NOW,reviewed_at=NOW,source_url='https://example.test/fixture',license='test fixture',review_status='reviewed_game_context',current_coach_id='B',previous_coach_id='A',previous_game_id=5,previous_observed_at='2026-11-30T00:00:00Z')
        self.assertTrue(ContextEvidence([{'manifest':p,'manifest_sha256':digest(p)}]).collect(self.game,'home',CUT,form)['coach_change']['value'])
        p['previous_game_id']=4
        self.assertEqual(ContextEvidence([{'manifest':p,'manifest_sha256':digest(p)}]).collect(self.game,'home',CUT,form)['coach_change']['rejection'],'coverage_unverified')
    def test_altitude_context(self):
        from .schedule_intelligence import ScheduleHistory
        from . import test_factor_lab as fixtures
        h=ScheduleHistory(fixtures.FactorTests().venue_history(),NOW)
        target=h.by_id[GAME['game_id']]
        p=dict(kind='altitude',game_id=GAME['game_id'],team_id=17,scheduled_start_at=GAME['scheduled_start_at'],observed_at=NOW,reviewed_at=NOW,source_url='https://example.test/fixture',license='test fixture',review_status='reviewed_game_context',elevation_m=123,datum='mean_sea_level',venue=target['venue'],zone=target['zone'])
        self.assertEqual(ContextEvidence([{'manifest':p,'manifest_sha256':digest(p)}]).collect(self.game,'home',CUT,history=h)['altitude']['value'],123)
        p['venue']='wrong venue'
        self.assertEqual(ContextEvidence([{'manifest':p,'manifest_sha256':digest(p)}]).collect(self.game,'home',CUT,history=h)['altitude']['rejection'],'coverage_unverified')
    def historical_rating_fixture(self):
        from datetime import timedelta
        form=TeamForm(self.form(),NOW,17)
        def row(gid,tid,start,rating):
            observed=iso(utc(start)-timedelta(hours=2))
            return dict(game_id=gid,team_id=tid,season_id=20262027,scheduled_start_at=start,rating=rating,coverage_end_at=observed,published_at=observed,observed_at=observed,reviewed_at=observed,source_url='https://example.test/fixture',license='test fixture',methodology_id='fixture-v1',review_status='reviewed_historical_rating')
        rows=[row(GAME['game_id'],17,GAME['scheduled_start_at'],1500)]
        rows.extend(row(g['id'],20,g['startTimeUTC'],1400+g['id']*10) for g in form.games.values() if g['gameState']=='OFF')
        return form,rows
    def test_historical_rating(self):
        form,rows=self.historical_rating_fixture(); r=HistoricalRatings([{'manifest':p,'manifest_sha256':digest(p)} for p in rows]).collect(self.game,'home',CUT,form)
        self.assertEqual(r['elo']['value'],1500); self.assertEqual(r['opponent_strength']['value'],1430)
    def test_historical_rating_missing_opponent(self):
        form,rows=self.historical_rating_fixture(); rows.pop()
        r=HistoricalRatings([{'manifest':p,'manifest_sha256':digest(p)} for p in rows]).collect(self.game,'home',CUT,form)
        self.assertEqual(r['opponent_strength']['rejection'],'source_unavailable')
    def test_historical_rating_future(self):
        form,rows=self.historical_rating_fixture(); r=HistoricalRatings([{'manifest':p,'manifest_sha256':digest(p)} for p in rows]).collect(self.game,'home','2026-12-01T21:00:00Z',form)
        self.assertEqual(r['elo']['rejection'],'future_information')
    def test_historical_rating_mixed_methodology(self):
        form,rows=self.historical_rating_fixture(); rows[-1]['methodology_id']='different'
        r=HistoricalRatings([{'manifest':p,'manifest_sha256':digest(p)} for p in rows]).collect(self.game,'home',CUT,form)
        self.assertEqual(r['opponent_strength']['rejection'],'source_unavailable')
    def advanced(self):
        from datetime import timedelta
        form=TeamForm(self.form(),NOW,17)
        rows=[]
        for g in form.games.values():
            if g['gameState']!='OFF': continue
            ended=iso(utc(g['startTimeUTC'])+timedelta(hours=3))
            rows.append(dict(game_id=g['id'],status='final',completed_at=ended,observed_at=ended,ice_seconds=1800,xgf=1.5,xga=1,corsi_for=60,corsi_against=40,fenwick_for=45,fenwick_against=35,high_danger_for=8,goals_for=2))
        p=dict(team_id=17,season_id=20262027,game_type=2,situation='5on5',review_status='complete_game_level_reconciliation',observed_at=NOW,coverage_end_at=NOW,reviewed_at=NOW,source_url='https://example.test/fixture',license='test fixture',games=rows)
        return form,{'manifest':p,'manifest_sha256':digest(p)}
    def test_advanced_metrics(self):
        form,p=self.advanced(); r=AdvancedTeam(p).collect(self.game,'home',CUT,form)
        self.assertEqual(r['xg_5v5']['value'],{'xgf':3,'xga':2}); self.assertEqual(r['corsi']['value'],.6); self.assertEqual(r['fenwick']['value'],.5625)
        self.assertEqual(r['xg_short']['value'],{'xgf':3,'xga':2}); self.assertEqual(r['xg_long']['rejection'],'coverage_unverified'); self.assertEqual(r['high_danger']['value'],40); self.assertEqual(r['finishing']['value'],2.5)
    def test_advanced_missing_game(self):
        form,p=self.advanced(); p['manifest']['games'].pop(); p['manifest_sha256']=digest(p['manifest'])
        self.assertEqual(AdvancedTeam(p).collect(self.game,'home',CUT,form)['corsi']['rejection'],'coverage_unverified')
    def test_advanced_checksum(self):
        _,p=self.advanced(); p['manifest']['games'][0]['xgf']=2
        with self.assertRaises(ValueError): AdvancedTeam(p)
    def test_advanced_future(self):
        form,p=self.advanced(); self.assertEqual(AdvancedTeam(p).collect(self.game,'home','2026-12-01T22:00:00Z',form)['corsi']['rejection'],'future_information')
    def test_advanced_inconsistent(self):
        _,p=self.advanced(); p['manifest']['games'][0]['fenwick_for']=61; p['manifest_sha256']=digest(p['manifest'])
        with self.assertRaises(ValueError): AdvancedTeam(p)
    def test_special_xg_complete(self):
        form,p=self.advanced()
        for g in p['manifest']['games']: g['special_teams']={'pp':{'ice_seconds':300,'xgf':.5,'xga':.1},'pk':{'ice_seconds':300,'xgf':.1,'xga':.5}}
        p['manifest_sha256']=digest(p['manifest']); r=AdvancedTeam(p).collect(self.game,'home',CUT,form)
        self.assertEqual(r['special_xg']['value']['pp']['xgf'],6); self.assertEqual(r['special_xg']['value']['pk']['xga'],6)
    def test_special_xg_missing(self):
        form,p=self.advanced(); self.assertEqual(AdvancedTeam(p).collect(self.game,'home',CUT,form)['special_xg']['rejection'],'coverage_unverified')
    def event_reports(self):
        return [{'total':32,'data':[dict(teamId=i,seasonId=20262027,gamesPlayed=10,**fields) for i in range(1,33)]} for fields in ({'blockedShots':100,'giveaways':50,'takeaways':30},{'penalties':40,'totalPenaltiesDrawn':42},{'ppOpportunities':35})]
    def test_team_events(self):
        r=TeamEvents(*self.event_reports(),NOW).collect(self.game,'home',CUT)
        self.assertEqual(r['blocks']['value'],100); self.assertEqual(r['turnovers']['value'],{'giveaways':50,'takeaways':30}); self.assertEqual(r['penalties']['value'],{'taken':40,'drawn':42,'pp_opportunities':35})
    def test_team_events_mismatched_games(self):
        p=self.event_reports(); p[2]['data'][16]['gamesPlayed']=11
        self.assertEqual(TeamEvents(*p,NOW).collect(self.game,'home',CUT)['penalties']['rejection'],'invalid_value')
    def test_team_events_late(self): self.assertEqual(TeamEvents(*self.event_reports(),NOW).collect(self.game,'home','2026-12-01T22:00:00Z')['blocks']['rejection'],'future_information')
    def test_team_events_incomplete(self):
        p=self.event_reports(); p[0]['data'].pop()
        with self.assertRaises(ValueError): TeamEvents(*p,NOW)
