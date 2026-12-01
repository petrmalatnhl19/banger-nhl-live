import unittest
from copy import deepcopy
from pathlib import Path
from .planner import plan,evaluate,digest,RecordSet
from .registry import REGISTRY,IMPLEMENTED
from .sources import Sources, evidence, normalize_schedule
from .__main__ import run,markdown
from .archive_sources import ArchiveSources
from unittest.mock import patch, MagicMock
from urllib.error import URLError
from .sources import fetch_schedule
from .schedule_intelligence import ScheduleHistory
from .venue_intelligence import VenueCatalog, timezone_change, great_circle_km

NOW='2026-12-01T22:58:00Z'; CUT='2026-12-01T23:00:00Z'; SHA='a'*40
GAME=dict(game_id=2026020436,scheduled_start_at='2026-12-02T00:00:00Z',schedule_state='OK',game_state='FUT',neutral_site=False,observed_at=NOW,teams={'home':{'team_id':17,'code':'DET'},'away':{'team_id':20,'code':'CGY'}})

class FactorTests(unittest.TestCase):
    def setUp(self):
        self.snap=list(plan(GAME,NOW))[3]
        self.ev=evidence(True,'nhl_schedule',NOW,'2026-12-01T22:57:00Z',{'test':1},immutable_provenance=True)
    def eval(self,ev=None,category='SIMULATED',snap=None,captured=NOW):
        return evaluate(snap or self.snap,'home_advantage',17,'home',self.ev if ev is None else ev,captured,category,SHA)
    def test_registry(self):
        self.assertEqual(len(REGISTRY),40); self.assertEqual(len(set(REGISTRY)),40)
        for key,m in REGISTRY.items():
            self.assertEqual(key,m['factor_id']); self.assertTrue(set(m['dependencies'])<=set(REGISTRY)); self.assertIn(m['priority'],{'P1','P2','P3'})
    def test_windows(self):
        self.assertEqual([x['window_status'] for x in plan(GAME,NOW)],['missed','missed','missed','due','pending'])
        self.assertTrue(self.snap['reference']); self.assertEqual(self.snap['as_of'],CUT)
    def test_reproducibility(self):
        self.assertEqual(list(plan(GAME,NOW)),list(plan(GAME,NOW))); self.assertEqual(digest({'a':1,'b':2}),digest({'b':2,'a':1}))
    def test_reschedule(self):
        changed={**GAME,'scheduled_start_at':'2026-12-02T01:00:00Z'}
        self.assertNotEqual(self.snap['snapshot_id'],list(plan(changed,NOW))[3]['snapshot_id'])
    def test_cancelled(self):
        self.assertTrue(all(x['window_status']=='inactive' for x in plan({**GAME,'schedule_state':'PPD'},NOW)))
    def test_valid(self): self.assertEqual(self.eval()['value'],True)
    def test_future(self): self.assertEqual(self.eval({**self.ev,'source_observed_at':'2026-12-02T00:00:00Z'})['missing_reason'],'future_information')
    def test_postgame(self): self.assertEqual(self.eval({**self.ev,'postgame':True})['missing_reason'],'postgame_or_revision')
    def test_revision(self): self.assertEqual(self.eval({**self.ev,'revised_after_cutoff':True})['missing_reason'],'postgame_or_revision')
    def test_stale(self): self.assertEqual(self.eval({**self.ev,'source_published_at':'2026-11-29T00:00:00Z'})['missing_reason'],'stale_source')
    def test_bad_value(self): self.assertEqual(self.eval({**self.ev,'value':1})['missing_reason'],'invalid_value')
    def test_missing(self): self.assertEqual(self.eval({})['missing_reason'],'source_unavailable')
    def test_unknown_publication(self):
        ev={**self.ev,'source_published_at':None}
        self.assertEqual(self.eval(ev,'AUTHENTIC')['missing_reason'],'authentic_provenance_unverified')
        self.assertEqual(self.eval(ev,'RECONSTRUCTED')['quality_status'],'valid')
    def test_authentic_window(self):
        self.assertEqual(self.eval(category='AUTHENTIC')['quality_status'],'valid')
        self.assertEqual(self.eval(category='AUTHENTIC',captured='2026-12-02T01:00:00Z')['missing_reason'],'authentic_provenance_unverified')
    def test_duplicates_conflicts(self):
        rs=RecordSet(); r=self.eval(); self.assertEqual(rs.add(r),'added'); self.assertEqual(rs.add(deepcopy(r)),'duplicate')
        self.assertEqual(rs.add({**r,'value':False}),'conflict'); self.assertTrue(rs.records[next(iter(rs.records))]['value'])
        self.assertEqual(rs.add({**r,'data_category':'RECONSTRUCTED'}),'added')
    def test_unimplemented(self):
        r=evaluate(self.snap,'goalie_workload',17,'home',self.ev,NOW,'SIMULATED',SHA); self.assertEqual(r['missing_reason'],'not_implemented')
    def test_pending(self): self.assertEqual(self.eval(snap=list(plan(GAME,NOW))[-1])['missing_reason'],'window_pending')
    def test_report_and_absent_files(self):
        r=run([GAME],Sources('/nonexistent'),NOW,SHA,'SIMULATED')
        self.assertFalse(r['production_writes']); self.assertEqual(len(r['records']),400); self.assertEqual(r['available'],2)
        self.assertEqual(r['implemented'],len(IMPLEMENTED)); self.assertIn('read-only',markdown(r)); self.assertIn('lineups',r['source_errors'])
    def test_official_schema(self):
        g={'id':GAME['game_id'],'gameType':2,'startTimeUTC':GAME['scheduled_start_at'],'gameScheduleState':'OK','gameState':'FUT','neutralSite':False,'homeTeam':{'id':17,'abbrev':'DET'},'awayTeam':{'id':20,'abbrev':'CGY'}}
        self.assertEqual(normalize_schedule({'gameWeek':[{'games':[g]}]},NOW),[GAME])
    def test_repeated_run(self):
        s=Sources('/nonexistent'); a=run([GAME],s,NOW,SHA,'SIMULATED'); b=run([GAME,GAME],s,NOW,SHA,'SIMULATED')
        self.assertEqual(a['records'],b['records']); self.assertEqual(b['duplicates'],400); self.assertEqual(b['conflicts'],0)
    def test_conflicting_schedule_in_batch(self):
        r=run([GAME,{**GAME,'scheduled_start_at':'2026-12-02T01:00:00Z'}],Sources('/nonexistent'),NOW,SHA,'SIMULATED')
        self.assertEqual(r['schedule_conflicts'],[GAME['game_id']]); self.assertEqual(r['records'],[])
    def test_postgame_goalie_not_used(self):
        s=Sources('/nonexistent',{'starters':[{'game_id':GAME['game_id'],'team_code':'DET','goalie_id':123,'evidence_status':'confirmed','source_published_at':NOW,'verified_at':'2026-12-02T02:00:00Z','created_at':'2026-12-02T02:00:00Z'}]})
        self.assertNotIn('goalie_identity',s.collect(GAME,'home',CUT))
    def test_schedule_archive_no_inferred_neutral_site(self):
        row={'game_id':GAME['game_id'],'home_team':'DET','away_team':'CGY','kickoff_at':GAME['scheduled_start_at'],'fetched_at':'2026-11-30T00:00:00Z'}
        s=Sources('/nonexistent',{'schedules':[row]}); self.assertEqual(s.collect(GAME,'home',CUT)['home_advantage']['source'],'nhl_schedule')
    def test_no_production_io(self):
        root=Path(__file__).parent
        for name in ('planner.py','sources.py','archive_sources.py','__main__.py'):
            code=(root/name).read_text(); self.assertNotIn('method=\'POST\'',code); self.assertNotIn('service_role',code)
    def observation(self):
        return dict(game_id=GAME['game_id'],team_code='DET',observed_status='confirmed',article_goalie_id='123',
            article_published_at='2026-12-01T22:00:00Z',source_snapshot_at='2026-12-01T22:54:00Z',
            observed_at='2026-12-01T22:55:00Z',created_at='2026-12-01T22:56:00Z')
    def test_archive_observation(self):
        s=Sources('/nonexistent',{'observations':[self.observation()]})
        ev=s.collect(GAME,'home',CUT)['goalie_identity']; self.assertEqual(ev['value']['goalie_id'],123)
        self.assertEqual(evaluate(self.snap,'goalie_identity',17,'home',ev,NOW,'RECONSTRUCTED',SHA)['quality_status'],'valid')
    def test_archive_observation_future(self):
        row={**self.observation(),'created_at':'2026-12-02T00:01:00Z'}
        self.assertIsNone(ArchiveSources({'observations':[row]}).goalie_observation(GAME['game_id'],'DET',CUT))
    def test_archive_observation_chronology(self):
        row={**self.observation(),'source_snapshot_at':'2026-12-01T21:59:00Z'}
        self.assertIsNone(ArchiveSources({'observations':[row]}).goalie_observation(GAME['game_id'],'DET',CUT))
    def test_archive_observation_conflict(self):
        row=self.observation(); s=Sources('/nonexistent',{'observations':[row,{**row,'article_goalie_id':'456'}]})
        ev=s.collect(GAME,'home',CUT)['goalie_identity']; self.assertEqual(evaluate(self.snap,'goalie_identity',17,'home',ev,NOW,'RECONSTRUCTED',SHA)['missing_reason'],'conflicting_source_observations')
    def test_archive_quality(self):
        s=Sources('/nonexistent',{'observations':[self.observation(),{'bad':1}],'goalies':[],'predictions':[]})
        r=run([GAME],s,NOW,SHA,'SIMULATED'); self.assertEqual(len(r['factor_quality']),40)
        self.assertEqual(r['archive_source_quality']['observations']['rejected'],1)
        self.assertEqual(r['archive_source_quality']['goalies']['value_gate'],'coverage_end_missing')
        self.assertEqual(r['categories']['AUTHENTIC'],0)
    def test_coverage_after_observed(self):
        self.assertEqual(self.eval({**self.ev,'coverage_end_at':'2026-12-01T22:59:00Z'})['missing_reason'],'future_information')
    def test_network_failure_bounded(self):
        opener=MagicMock(); opener.open.side_effect=URLError('unavailable')
        with patch('factor_lab.sources.urllib.request.build_opener',return_value=opener),patch('factor_lab.sources.time.sleep'):
            with self.assertRaises(URLError): fetch_schedule('2026-12-01')
        self.assertEqual(opener.open.call_count,2)
    def schedule_history(self):
        def game(i,start,state='OFF',schedule='OK',home=17,away=20):
            return dict(id=i,startTimeUTC=start,gameState=state,gameScheduleState=schedule,homeTeam={'id':home},awayTeam={'id':away})
        return {'numberOfGames':3,'gameWeek':[{'date':'2026-11-28','games':[game(1,'2026-11-29T00:00:00Z')]},
            {'date':'2026-11-29','games':[]},{'date':'2026-11-30','games':[game(2,'2026-12-01T00:00:00Z')]},
            {'date':'2026-12-01','games':[game(GAME['game_id'],GAME['scheduled_start_at'],'FUT')]}]}
    def test_schedule_rest_b2b_three(self):
        s=ScheduleHistory(self.schedule_history(),NOW); r=s.collect(GAME,'home',CUT)
        self.assertEqual(r['rest_days']['value'],0); self.assertTrue(r['back_to_back']['value']); self.assertTrue(r['three_in_four']['value'])
        self.assertEqual(evaluate(self.snap,'rest_days',17,'home',r['rest_days'],NOW,'RECONSTRUCTED',SHA)['value'],0)
    def test_schedule_one_rest_day(self):
        h=self.schedule_history(); h['gameWeek'][1]['games']=h['gameWeek'][2]['games']; h['gameWeek'][2]['games']=[]
        r=ScheduleHistory(h,NOW).collect(GAME,'home',CUT); self.assertEqual(r['rest_days']['value'],1); self.assertFalse(r['back_to_back']['value'])
    def test_schedule_missing_day_not_empty(self):
        h=self.schedule_history(); del h['gameWeek'][2]; h['numberOfGames']=2; r=ScheduleHistory(h,NOW).collect(GAME,'home',CUT)
        self.assertTrue(all(v['rejection']=='schedule_history_incomplete' for v in r.values()))
    def test_schedule_postponed_prior(self):
        h=self.schedule_history(); h['gameWeek'][2]['games'][0]['gameScheduleState']='PPD'; r=ScheduleHistory(h,NOW).collect(GAME,'home',CUT)
        self.assertEqual(r['back_to_back']['rejection'],'schedule_history_incomplete')
    def test_schedule_later_observation(self):
        r=ScheduleHistory(self.schedule_history(),'2026-12-01T23:01:00Z').collect(GAME,'home',CUT)
        self.assertTrue(all(v['rejection']=='future_information' for v in r.values()))
    def test_schedule_revision(self):
        r=ScheduleHistory(self.schedule_history(),NOW).collect({**GAME,'scheduled_start_at':'2026-12-02T01:00:00Z'},'home',CUT)
        self.assertEqual(r['rest_days']['rejection'],'schedule_revision_conflict')
    def test_schedule_not_completed(self):
        h=self.schedule_history(); h['gameWeek'][2]['games'][0]['gameState']='LIVE'; r=ScheduleHistory(h,NOW).collect(GAME,'home',CUT)
        self.assertEqual(r['rest_days']['rejection'],'schedule_history_incomplete')
    def test_schedule_duplicate_game(self):
        h=self.schedule_history(); h['gameWeek'][1]['games']=h['gameWeek'][0]['games']
        with self.assertRaises(ValueError): ScheduleHistory(h,NOW)
    def test_schedule_truncated_response(self):
        h=self.schedule_history(); h['numberOfGames']=4
        with self.assertRaises(ValueError): ScheduleHistory(h,NOW)
    def venue_history(self):
        h=self.schedule_history()
        for day in h['gameWeek']:
            for g in day['games']:
                previous=g['id']!=GAME['game_id']
                g.update(venue={'default':'West rink' if previous else 'East rink'},venueTimezone='America/Los_Angeles' if previous else 'America/New_York',venueUTCOffset='-08:00' if previous else '-05:00')
        return h
    def catalog(self,observed=NOW):
        common=dict(source_url='https://example.test/fixture',license='test fixture',observed_at=observed,valid_from='2026-01-01',valid_to='2026-12-31')
        return {'venues':[{**common,'venue':'West rink','zone':'America/Los_Angeles','latitude':34,'longitude':-118},
            {**common,'venue':'East rink','zone':'America/New_York','latitude':40,'longitude':-74}]}
    def test_timezone_eastward(self):
        result=ScheduleHistory(self.venue_history(),NOW).collect(GAME,'home',CUT)
        self.assertEqual(result['timezones']['value'],3); self.assertEqual(result['travel']['rejection'],'venue_coordinates_unverified')
    def test_timezone_dst_same_zone(self):
        a={'zone':'America/New_York','offset':'-04:00','start':'2026-10-31T23:00:00Z'}
        b={'zone':'America/New_York','offset':'-05:00','start':'2026-11-02T00:00:00Z'}
        self.assertEqual(timezone_change(a,b),0)
    def test_timezone_mismatched_offset(self):
        h=self.venue_history(); h['gameWeek'][-1]['games'][0]['venueUTCOffset']='-04:00'
        self.assertEqual(ScheduleHistory(h,NOW).collect(GAME,'home',CUT)['timezones']['rejection'],'venue_timezone_unverified')
    def test_travel_catalog(self):
        result=ScheduleHistory(self.venue_history(),NOW,VenueCatalog(self.catalog())).collect(GAME,'home',CUT)
        self.assertGreater(result['travel']['value'],3500); self.assertLess(result['travel']['value'],4500)
        self.assertEqual(great_circle_km((0,0),(0,0)),0)
    def test_travel_late_catalog(self):
        c=VenueCatalog(self.catalog('2026-12-01T23:01:00Z'))
        self.assertEqual(ScheduleHistory(self.venue_history(),NOW,c).collect(GAME,'home',CUT)['travel']['rejection'],'venue_coordinates_unverified')
    def test_travel_invalid_coordinates(self):
        c=self.catalog(); c['venues'][0]['latitude']=100
        with self.assertRaises(ValueError): VenueCatalog(c)
    def test_travel_invalid_validity(self):
        c=self.catalog(); c['venues'][0]['valid_to']='2026-11-01'
        self.assertEqual(ScheduleHistory(self.venue_history(),NOW,VenueCatalog(c)).collect(GAME,'home',CUT)['travel']['rejection'],'venue_coordinates_unverified')
    def test_bundled_venue_catalog(self):
        import json
        from zoneinfo import ZoneInfo
        catalog=VenueCatalog(json.loads(Path(__file__).with_name('venue_catalog.json').read_text()))
        self.assertEqual(len(catalog.rows),32)
        self.assertEqual(len({r['source_url'] for r in catalog.rows.values()}),32)
        for r in catalog.rows.values():
            from .venue_intelligence import canonical_zone
            self.assertEqual(r['license'],'CC0-1.0'); ZoneInfo(canonical_zone(r['zone']))
            self.assertTrue(r['wikidata_statement']); self.assertTrue(r['source_url'].startswith('https://www.wikidata.org/wiki/Q'))
            self.assertIsNone(catalog.lookup({'venue':r['venue'],'zone':r['zone'],'day':r['valid_from']},'2026-11-01T00:00:00Z'))
    def test_timezone_legacy_alias(self):
        from .venue_intelligence import canonical_zone
        self.assertEqual(canonical_zone('US/Eastern'),'America/New_York')
        a={'zone':'US/Pacific','offset':'-08:00','start':'2026-12-01T00:00:00Z'}
        b={'zone':'US/Eastern','offset':'-05:00','start':'2026-12-02T00:00:00Z'}
        self.assertEqual(timezone_change(a,b),3)

if __name__=='__main__': unittest.main()
