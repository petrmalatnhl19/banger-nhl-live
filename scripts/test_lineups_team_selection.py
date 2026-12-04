import unittest
from datetime import datetime, timedelta, timezone
from scripts.lineups_team_selection import select_team, select_snapshot, complete

NOW = datetime(2026, 12, 4, tzinfo=timezone.utc)

def record(hours=1, complete=True):
    return {"publishedAt": (NOW-timedelta(hours=hours)).isoformat(),
            "forwards": [[f"f{i}-{j}" for j in range(3)] for i in range(4 if complete else 3)],
            "defense": [[f"d{i}-{j}" for j in range(2)] for i in range(3)]}

class SelectionTests(unittest.TestCase):
    def test_newer(self):
        self.assertEqual(select_team(record(), record(2), NOW)[1], "accepted")
    def test_stale(self):
        old = record(80)
        self.assertEqual(select_team(record(73), old, NOW), (old,"candidate_historical"))
    def test_boundary(self):
        self.assertEqual(select_team(record(72), None, NOW)[1], "accepted")
    def test_older(self):
        self.assertEqual(select_team(record(2), record(), NOW)[1], "candidate_older")
    def test_missing(self):
        old = record()
        self.assertEqual(select_team(None, old, NOW), (old,"candidate_unavailable"))
    def test_undated(self):
        self.assertEqual(select_team({}, record(), NOW)[1], "candidate_timestamp_invalid")
    def test_future(self):
        self.assertEqual(select_team(record(-1), record(), NOW)[1], "candidate_timestamp_invalid")
    def test_regression(self):
        self.assertEqual(select_team(record(1,False), record(2), NOW)[1], "candidate_coverage_regression")
    def test_no_fallback(self):
        self.assertIsNone(select_team(None,None,NOW)[0])
    def test_copy(self):
        old = record()
        selected,_ = select_team(None,old,NOW)
        selected["forwards"].clear()
        self.assertEqual(len(old["forwards"]),4)
    def test_snapshot(self):
        keys = {str(i) for i in range(32)}
        baseline = {k:record(2) for k in keys}
        selected, decisions = select_snapshot({"0":record()},baseline,keys,NOW)
        self.assertEqual(set(selected),keys)
        self.assertEqual(decisions["0"],"accepted")
        self.assertEqual(decisions["1"],"candidate_unavailable")
    def test_unknown_team(self):
        with self.assertRaises(ValueError):
            select_snapshot({"unknown":record()}, {}, {str(i) for i in range(32)}, NOW)
    def test_missing_team(self):
        with self.assertRaises(ValueError):
            select_snapshot({}, {}, {str(i) for i in range(32)}, NOW)

class PublicationIntegrationTests(unittest.TestCase):
    def test_one_stale_club_does_not_block_31(self):
        from copy import deepcopy
        from pathlib import Path
        import json
        from scripts.lineups_reliability import validate
        import tempfile
        fixture=json.loads((Path(__file__).parent/"fixtures/lineups_reliability_snapshot.json").read_text())
        now=datetime.fromisoformat("2026-11-28T18:16:00+00:00")
        baseline=deepcopy(fixture["lineups"]["teams"])
        candidates=deepcopy(baseline)
        key="jets"
        baseline[key]["publishedAt"]=(now-timedelta(hours=80)).isoformat()
        candidates[key]["publishedAt"]=(now-timedelta(hours=73)).isoformat()
        selected, decisions=select_snapshot(candidates,baseline,set(baseline),now)
        self.assertEqual(selected[key],baseline[key])
        self.assertEqual(sum(v=="accepted" for v in decisions.values()),31)
        fixture["lineups"]["teams"]=selected
        fixture["report"]["teams"][key]["publishedAt"]=selected[key]["publishedAt"]
        fixture["report"]["teams"][key]["freshness"]="historical_over_72h"
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            for filename,k in [("lineups.json","lineups"),("lineup_core_report.json","report"),("starting_goalies.json","goalies"),("rotowire_goalies.json","rotowire")]:
                (root/filename).write_text(json.dumps(fixture[k]))
            self.assertEqual(validate(root,now,set(baseline),baseline),30)

    def test_importer_selection_precedes_archive(self):
        from pathlib import Path
        source=(Path(__file__).parent/"update_lineups.py").read_text()
        self.assertLess(source.index("selected,decisions=select_snapshot"),source.index('ARCHIVE_FILE="lineups_archive.json"'))
        self.assertIn('if decisions[key]=="accepted"',source)
        self.assertIn('"teams":selected,"rosterValidated":True',source)

class FormationTests(unittest.TestCase):
    def alternative(self):
        r=record(1,False)
        r["projectedAlignment"]={"forwards":11,"defense":7,"extraForwardUnit":["extra1","extra2"],"extraDefenders":["extra3"]}
        return r
    def test_valid_alternative(self):
        self.assertTrue(complete(self.alternative()))
    def test_missing_extra(self):
        r=self.alternative()
        r["projectedAlignment"]["extraDefenders"]=[]
        self.assertFalse(complete(r))
    def test_duplicate_extra(self):
        r=self.alternative()
        r["projectedAlignment"]["extraDefenders"]=[r["forwards"][0][0]]
        self.assertFalse(complete(r))
    def test_partial_alternative(self):
        r=self.alternative()
        r["partialFormations"]=[{"group":"forwards"}]
        self.assertFalse(complete(r))
    def test_duplicate_standard(self):
        r=record()
        r["forwards"][1]=r["forwards"][0]
        self.assertFalse(complete(r))
    def test_malformed_standard(self):
        r=record()
        r["defense"][0]=["one"]
        self.assertFalse(complete(r))

class HistoryTimestampTests(unittest.TestCase):
    def test_same_day_older_candidate(self):
        self.assertEqual(select_team(record(2),record(1),NOW)[1],"candidate_older")
    def test_equivalent_offsets(self):
        from scripts.lineups_team_selection import timestamp
        a={"publishedAt":"2026-12-03T22:00:00+00:00"}
        b={"publishedAt":"2026-12-03T23:00:00+01:00"}
        self.assertEqual(timestamp(a,NOW),timestamp(b,NOW))
    def test_repeated_selection_is_stable(self):
        candidate=record()
        first,_=select_team(candidate,record(2),NOW)
        second,_=select_team(candidate,first,NOW)
        self.assertEqual(first,second)
    def test_importer_uses_timestamp_guards(self):
        from pathlib import Path
        source=(Path(__file__).parent/"update_lineups.py").read_text()
        self.assertIn("record_stamp<previous_stamp",source)
        self.assertIn("current_stamp<=previous_stamp",source)

class ArchiveFileIntegrationTests(unittest.TestCase):
    def test_archive_and_history_cycle(self):
        import json
        import datetime as dt
        import tempfile
        from pathlib import Path
        from scripts.lineups_team_selection import timestamp
        source=(Path(__file__).parent/"update_lineups.py").read_text()
        block=source[source.index('ARCHIVE_FILE="lineups_archive.json"'):source.index('out={"source":URL')]
        old=record(2)
        new=record(1)
        new["forwards"][0][0]="new-player"
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            def run(candidate,baseline):
                (root/"lineups.json").write_text(json.dumps({"teams":{"club":baseline}}))
                def local_open(name,*args,**kwargs):
                    return (root/name).open(*args,**kwargs)
                class Clock(dt.datetime):
                    @classmethod
                    def now(cls,tz=None):
                        return NOW.astimezone(tz) if tz else NOW.replace(tzinfo=None)
                from types import SimpleNamespace
                env={"json":json,"datetime":SimpleNamespace(datetime=Clock,timezone=dt.timezone),
                     "timestamp":timestamp,"teams":{"club":candidate},"URL":"https://nhl.com",
                     "normalize":str.casefold,"open":local_open}
                exec(compile(block,"importer_archive_block","exec"),env)
                return tuple(json.loads((root/name).read_text()) for name in
                             ("lineups_archive.json","lineups_changes.json"))
            first=run(new,old)
            self.assertEqual(first[0]["teams"]["club"]["publishedAt"],new["publishedAt"])
            self.assertTrue(first[1]["teams"]["club"]["events"])
            self.assertEqual(run(new,new),first)
            self.assertEqual(run(old,new),first)
