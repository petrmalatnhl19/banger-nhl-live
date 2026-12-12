from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from .advanced_team_research import ALL, holdout, official_rows, team_metrics
from .goalie_live_pilot import acquire_supabase_export, supabase_select


class AdvancedTeamTests(unittest.TestCase):
    def test_special_teams_uses_reciprocal_nhl_game_counts(self):
        day = date(2026,1,1)
        g=dict(id=2025020099,day=day,home="DAL",away="WPG")
        row=dict(gameId=g["id"],gameDate=str(day),homeRoad="H",opponentTeamAbbrev="WPG",
                 powerPlayGoalsFor=1,ppOpportunities=3)
        with TemporaryDirectory() as temp:
            pp,pk=(Path(temp)/f"2025-{kind}.json" for kind in ("powerplay","penaltykill"))
            pp.write_text(json.dumps([row]))
            other=dict(gameId=g["id"],gameDate=str(day),homeRoad="R",opponentTeamAbbrev="DAL",
                       ppGoalsAgainst=1,timesShorthanded=2)
            pk.write_text(json.dumps([other]))
            self.assertEqual(official_rows([pp,pk],[g]),{})
            pk.write_text(json.dumps([dict(other,timesShorthanded=3)]))
            self.assertEqual(official_rows([pp,pk],[g])[(g["id"],"DAL","powerplay")],(1,3))

    def test_xg_availability_lag_and_form_windows(self):
        now=datetime(2026,1,30,tzinfo=timezone.utc)
        logs=[dict(id=i,start=now-timedelta(days=24-i),score=(i%3+2,2),opponent_rating=1500,
                   adjusted=(1,1)) for i in range(24)]
        mp={(x["id"],"DAL"):(3000,2,2,1,2) for x in logs}
        mp[(logs[-1]["id"],"DAL")]=(3000,200,2,1,2)
        out=team_metrics("DAL",logs,now,{},mp)
        self.assertAlmostEqual(out["xgf"],2.4)
        self.assertIn("form_weighted",out)
        self.assertEqual(out["defensive_residual"],0)
        self.assertNotIn("pp_pct",out)

    def test_common_complete_ids_in_every_group_and_ablation(self):
        data=[]
        for year in (2024,2025):
            for i in range(8):
                columns={x:(i+j)%3 for j,x in enumerate(ALL)}
                if i==7:
                    columns["pk_pct"]=None
                data.append(dict(game=dict(day=date(year,10,1)+timedelta(days=i)),features=columns,
                                 margin=i%4,year=year))
        out=holdout(data,2024,2025)
        self.assertEqual((out["possible_test"],out["test_n"]),(8,7))
        for group in out["groups"].values():
            self.assertEqual(group["addition"]["n"],7)
            self.assertEqual(group["ablation"]["n"],7)
        self.assertNotIn("home",out["correlation_matrix"])


class SupabasePilotExportTests(unittest.TestCase):
    def test_select_is_read_only_and_validates_numeric_id(self):
        sql=supabase_select("2026020514")
        self.assertTrue(sql.startswith("with"))
        self.assertIn("statement_timestamp()",sql)
        self.assertNotIn("commit",sql.casefold())
        with self.assertRaisesRegex(ValueError,"invalid_nhl_game_id"):
            supabase_select("2026020514;select")

    def test_only_current_game_recent_database_receipt(self):
        now=datetime(2026,12,12,17,tzinfo=timezone.utc)
        with TemporaryDirectory() as temp:
            path=Path(temp)/"export.json"
            bundle=dict(database_observed_at=(now-timedelta(seconds=12)).isoformat(),
                        target_game_id=2026020514,goalies=[])
            path.write_text(json.dumps([{"pilot_export":bundle}]))
            self.assertEqual(acquire_supabase_export(path,"2026020514",[],now)["components_observed_at"],
                             "2026-12-12T16:59:48Z")
            with self.assertRaisesRegex(ValueError,"game_mismatch"):
                acquire_supabase_export(path,"2026020515",[],now)
            with self.assertRaisesRegex(ValueError,"stale_or_future"):
                acquire_supabase_export(path,"2026020514",[],now+timedelta(minutes=3))
