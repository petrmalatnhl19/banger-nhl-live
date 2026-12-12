from collections import defaultdict
from datetime import date,timedelta
import unittest

from .lineup_research_audit import inventory
from .parsimonious_benchmark import VARIANTS, archive_benchmark, experiment
from .travel_research import features_for_game
from .venue_intelligence import VenueCatalog


class ParsimoniousTests(unittest.TestCase):
    def test_all_variants_use_common_sample(self):
        rows=[]
        for year in (2024,2025):
            for i in range(8):
                features={k:(i+j)%3 for j,k in enumerate(VARIANTS["M4"])}
                if i==7:
                    features["sa"]=None
                rows.append(dict(year=year,game=dict(day=date(year,10,1)+timedelta(days=i),
                                                     hg=2+i%3,ag=1+i%2),features=features))
        result=experiment(rows,2024,2025)
        self.assertEqual(result["test_n"],7)
        self.assertEqual({m["metrics"]["n"] for m in result["models"].values()},{7})
        self.assertEqual(result["models"]["M0"]["metrics"]["called_n"],0)
        self.assertEqual(result["ablation_remove_from_m4"]["xg"]["score_mae"]["n"],7)

    def test_archived_benchmark_matches_time_and_wont_mix_horizons(self):
        example=dict(game_date="2026-10-01",kickoff_at="2026-10-02T00:00:00Z",
                     actual_home=3,actual_away=1,c40=[3,2,70],c41=[3,1,65],c42=[3,1,90])
        rows=[dict(example,game_id=1),dict(example,game_id=2,c41=[3,1,50])]
        h=archive_benchmark(rows)["horizons"]["goalie_pilot_45_75m"]
        self.assertEqual(h["comparisons"]["c40+c41"]["n"],1)
        self.assertEqual(h["comparisons"]["c40+c41+c42"]["n"],0)
        self.assertEqual(h["comparisons"]["c40+c41"]["metrics"]["c41"]["home_mae"]["mean"],0)

    def test_schedule_timezone_uses_same_instant_across_dst(self):
        g=dict(home="DAL",away="BOS",neutral=False,day=date(2026,11,3),
               venue="East",start="2026-11-04T00:00:00Z",zone="America/New_York",offset="-05:00")
        old=dict(g,day=date(2026,10,31),start="2026-10-31T23:00:00Z",offset="-04:00")
        result,_=features_for_game({"game":g},{"DAL":old,"BOS":old},defaultdict(int),VenueCatalog({"venues":[]}))
        self.assertEqual(result["zones"],0)
        self.assertIsNone(result["distance"])

    def test_unscoped_team_page_cannot_supply_game_identity(self):
        out=inventory({"teams":{"dal":{"publishedAt":"2026-12-01T10:00:00Z",
                                        "skater_ids":list(range(1,19))}}})
        self.assertEqual(out["raw_publication_timestamp"],1)
        self.assertEqual(out["game_and_complete_nhl_ids"],0)
