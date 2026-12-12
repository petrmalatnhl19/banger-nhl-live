from concurrent.futures import ThreadPoolExecutor
from datetime import date
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from .shadow_collection import (campaign_check, comparison_core, frozen_predictions, monitoring, tick,
                                within_window)
from .shadow_sources import envelope, extract_features, goalie_timeline, read_record, refresh, write_once

KICKOFF="2026-12-28T19:00:00Z"
CUTOFF="2026-12-28T18:00:00Z"
GAME="2026020900"


def fixture():
    models={
        "M0":dict(intercepts=[3.,3.],shifts={}),
        "M1":dict(intercepts=[3.2,3.],shifts={"rating":[.1,-.1]}),
        "M2":dict(intercepts=[3.2,3.],shifts={"rating":[.1,-.1],"xgf":[.5,-.4]}),
        "M3":dict(intercepts=[3.2,3.],shifts={"rating":[.1,-.1],"xgf":[.5,-.4],"rest":[.1,-.1]}),
    }
    freeze=dict(sha256="f"*64,frozen_at="2026-12-12T12:00:00Z",excluded_game_ids=[2026020001],
                method="factor_lab_test",model_parameters=models)
    campaign=dict(freeze_sha256=freeze["sha256"],start="2026-12-28T00:00:00Z",end="2027-04-19T00:00:00Z")
    return freeze,campaign


class ShadowTests(unittest.TestCase):
    def test_exact_utc_window_and_exclusions(self):
        for value in ("2026-12-28T17:45:00Z","2026-12-28T18:15:00Z"):
            self.assertTrue(within_window(KICKOFF,value))
        self.assertFalse(within_window(KICKOFF,"2026-12-28T18:15:01Z"))
        f,c=fixture()
        campaign_check(c,f,KICKOFF,GAME)
        with self.assertRaisesRegex(ValueError,"not_in_independent"):
            campaign_check(c,f,KICKOFF,"2026020001")

    def test_atomic_parallel_and_recovery(self):
        with TemporaryDirectory() as work, ThreadPoolExecutor(max_workers=8) as pool:
            p=Path(work)/"forecast.json"
            records=[envelope({"value":i}) for i in range(16)]
            outcomes=list(pool.map(lambda row:write_once(p,row),records))
            self.assertEqual(sum(outcomes),1)
            value=read_record(p)
            self.assertEqual(value,records[outcomes.index(True)]["payload"])
            self.assertFalse(write_once(p,envelope({"value":100})))
            self.assertEqual(read_record(p),value)
            p.write_text(json.dumps({"payload":{"value":100},"sha256":"0"*64}))
            with self.assertRaisesRegex(ValueError,"checksum"):
                read_record(p)

    def test_frozen_model_does_not_update_on_prediction(self):
        f,_=fixture()
        p=frozen_predictions(f,{"rating":1,"xgf":2,"rest":1})
        self.assertEqual(p["M0"],[3.,3.])
        self.assertAlmostEqual(p["M2"][0],4.3)
        self.assertAlmostEqual(p["M3"][1],2.0)
        self.assertEqual(frozen_predictions(f,{"rating":1,"xgf":2,"rest":1}),p)

    def test_core42_stored_timestamp_must_match_horizon(self):
        with TemporaryDirectory() as work:
            p=Path(work)/"export.json"
            config=dict(game_id=GAME,home_team="DAL",away_team="SEA",
                        kickoff_at=KICKOFF,fetched_at=CUTOFF,source="official_nhl_schedule")
            row=dict(game_id=GAME,home_team="DAL",away_team="SEA",core42_home=3.0,core42_away=2.0,
                     core42_version="test_core42",core42_predicted_at="2026-12-28T17:30:00Z")
            def compare():
                p.write_text(json.dumps([{"observed_at":CUTOFF,"prediction":row}]))
                return comparison_core(p,config,CUTOFF)
            got=compare()
            self.assertEqual(got[1]["CORE42"],"no_authentic_core42_at_comparable_horizon")
            row["core42_predicted_at"]="2026-12-28T17:55:00Z"
            self.assertEqual(compare()[0]["CORE42"],[3.0,2.0])

    def test_monitor_withholds_live_results_and_flags_underpowered_final(self):
        with TemporaryDirectory() as work:
            root=Path(work)
            f,c=fixture()
            write_once(root/"campaign.json",envelope(c))
            write_once(root/"fixtures"/f"{GAME}.json",envelope(dict(game_id=GAME,kickoff_at=KICKOFF)))
            row=dict(game_id=GAME,kickoff_at=KICKOFF,cutoff=CUTOFF,freeze_sha256=f["sha256"],
                     category="AUTHENTIC",forecasts={"M1":[3.,3.2],"M2":[3.4,2.9]},model_rejections={})
            write_once(root/"forecasts"/f"{GAME}.json",envelope(row))
            write_once(root/"outcomes"/f"{GAME}.json",envelope(dict(game_id=GAME,scores=[4,2],
                       source={"observed_at":"2026-12-29T04:00:00Z"})))
            during=monitoring(root,f,"2027-01-02T00:00:00Z")
            self.assertFalse(during["comparisons"])
            self.assertEqual(during["coverage_on_seen_due_fixtures"],1.)
            after=monitoring(root,f,c["end"])
            self.assertEqual(after["status"],"insufficient_sample")
            self.assertFalse(after["primary_criteria_met"])
            self.assertEqual(after["comparisons"]["M2_minus_M1"]["margin_mae"]["n"],1)

    @patch("factor_lab.shadow_collection.schedule_receipt")
    def test_preflight_fetches_schedule_without_creating_campaign(self,read):
        read.return_value=({"gameWeek":[{"date":"2026-12-28","games":[
            dict(id=int(GAME),gameType=2,gameState="FUT",gameScheduleState="OK",startTimeUTC=KICKOFF)]}]},
                          {"observed_at":CUTOFF})
        with TemporaryDirectory() as work:
            path=Path(work)
            self.assertEqual(tick(path,fixture()[0])["available_game_ids"],[GAME])
            self.assertEqual(list(path.iterdir()),[])

    def test_feature_input_rejects_late_source_and_target_outcome(self):
        day=date(2026,12,28)
        target=dict(id=int(GAME),day=day,home="DAL",away="SEA",neutral=False)
        cache=dict(source_kind="public_network_batch_v1",season=2026,money_puck=[],
                   days=[f"2026-12-{n:02}" for n in range(14,28)],
                   receipts={"nhl":[{"observed_at":CUTOFF}],"moneypuck":{"observed_at":"2026-12-28T18:01:00Z"}},
                   games=[])
        with self.assertRaisesRegex(ValueError,"stale_feature_receipt"):
            extract_features(cache,target,CUTOFF)
        cache["receipts"]["moneypuck"]["observed_at"]=CUTOFF
        cache["games"]=[dict(id=int(GAME),start=KICKOFF,day=str(day),status="OFF",hg=5,ag=4)]
        with self.assertRaisesRegex(ValueError,"target_outcome"):
            extract_features(cache,target,CUTOFF)

    @patch("factor_lab.shadow_sources.refresh_locked")
    def test_refresh_reuses_verified_daily_cache(self,fetch):
        from datetime import datetime, timezone
        from .shadow_sources import public_day
        with TemporaryDirectory() as work:
            root=Path(work)
            today=public_day(datetime.now(timezone.utc))
            write_once(root/"cache"/f"{today}.json",envelope({"value":"fresh"}))
            self.assertEqual(refresh(root),"already_cached")
            fetch.assert_not_called()

    def test_goalie_timeline_does_not_backdate(self):
        with TemporaryDirectory() as work:
            root=Path(work)
            record=dict(official_final_receipt_index={GAME:0},receipts={"nhl":[{"observed_at":CUTOFF}]})
            write_once(root/"cache"/"today.json",envelope(record))
            a=goalie_timeline(root,[GAME],"2026-12-28T17:00:00Z")
            self.assertEqual(a["missing_game_ids"],[GAME])
            b=goalie_timeline(root,[GAME],"2026-12-28T18:00:00Z")
            self.assertEqual(b["missing_game_ids"],[])
            self.assertFalse(b["manifest_issued"])
