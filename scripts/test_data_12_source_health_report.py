"""DATA-12 source-health summary must not treat HTTP success as verified starters."""
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from scripts.data_12_source_health_report import measured_timestamp, reliability_snapshot, summarize
class SourceHealthReportTests(unittest.TestCase):
 def test_http_success_is_not_starter_evidence(self):
  report=summarize({"status":"unavailable","teams":{}},{"results":[{"source":"rotowire","ok":True}]})
  self.assertEqual(report["publishedTeams"],0)
  self.assertEqual(report["sourceConnectivity"][0]["usableStarterClaims"],"not_assessed")
 def test_projected_and_confirmed_are_distinct(self):
  report=summarize({"teams":{"DAL":{"status":"projected"},"BOS":{"status":"confirmed"}}})
  self.assertEqual((report["publishedProjected"],report["publishedConfirmed"]),(1,1))
 def test_future_matches_do_not_count_as_today(self):
  report=summarize({"date":"2026-11-20","teams":{}},diagnostic={"matchedCount":82,"matches":[{"date":"2026-11-21"}]})
  self.assertEqual(report["rotowireScheduleMatchedCandidates"],82)
  self.assertEqual(report["rotowireCandidatesForExportDay"],0)
 def test_missing_diagnostic_does_not_claim_matches(self):
  self.assertEqual(summarize({})["rotowireScheduleMatchedCandidates"],"not_assessed")
 def test_missing_reliability_inputs_stay_unverified(self):
  now=datetime(2026,12,13,16,tzinfo=timezone.utc)
  with TemporaryDirectory() as root:
   report=reliability_snapshot(Path(root),now)
  self.assertEqual(report["snapshots"]["basic"]["snapshotGenerated"]["status"],"unverified")
  self.assertIsNone(report["lineups"]["currentSourceProjections"])
  self.assertEqual(report["supabaseArchive"]["status"],"unverified")
 def test_future_and_old_timestamps_do_not_count_as_current(self):
  now=datetime(2026,12,13,16,tzinfo=timezone.utc)
  self.assertEqual(measured_timestamp("2026-12-13T16:01:00Z",now,15)["status"],"unverified")
  self.assertEqual(measured_timestamp("2026-12-13T15:40:00Z",now,15)["status"],"stale")
if __name__=="__main__":
 unittest.main()
