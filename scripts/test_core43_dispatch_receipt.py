import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import ingest_core43_starter_feed as feed


class DispatchReceiptTests(unittest.TestCase):
    context = {
        "CORE43_FAILOVER_ATTEMPT_ID": "123",
        "GITHUB_RUN_ID": "456",
        "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_EVENT_NAME": "workflow_dispatch",
        "GITHUB_REF": "refs/heads/main",
    }

    def test_schedule_without_correlation_writes_no_receipt(self):
        with patch.dict(os.environ, {"GITHUB_EVENT_NAME": "schedule"}, clear=True):
            with patch.object(feed.Path, "write_text") as write:
                feed.write_dispatch_receipt("no_valid_reports", 0)
                write.assert_not_called()

    def test_invalid_identity_stops_before_network(self):
        for changes in ({"CORE43_FAILOVER_ATTEMPT_ID": "bad"}, {"GITHUB_EVENT_NAME": "schedule"},
                        {"GITHUB_REF": "refs/heads/other"}, {"GITHUB_RUN_ATTEMPT": ""}):
            with self.subTest(changes=changes), patch.dict(os.environ, {**self.context, **changes}, clear=True):
                with patch.object(feed.urllib.request, "urlopen") as network:
                    with self.assertRaises(ValueError):
                        feed.main()
                    network.assert_not_called()

    def test_receipt_outcomes(self):
        with patch.dict(os.environ, self.context, clear=True):
            for outcome, count in (("no_valid_reports", 0), ("submission_acknowledged", 2)):
                with self.subTest(outcome=outcome), patch.object(feed.Path, "write_text") as write:
                    feed.write_dispatch_receipt(outcome, count)
                    receipt = json.loads(write.call_args.args[0])
                    self.assertEqual(receipt["attempt_id"], "123")
                    self.assertEqual(receipt["run_id"], "456")
                    self.assertEqual(receipt["run_attempt"], "1")
                    self.assertEqual(receipt["outcome"], outcome)
                    self.assertEqual(receipt["validated_count"], count)
                    self.assertIsNone(receipt["inserted_count"])

    def test_invalid_outcomes(self):
        with patch.dict(os.environ, self.context, clear=True):
            for outcome, count in (("unknown", 1), ("no_valid_reports", 1), ("submission_acknowledged", 0), ("submission_acknowledged", True)):
                with self.subTest(outcome=outcome, count=count), patch.object(feed.Path, "write_text") as write:
                    with self.assertRaises(ValueError):
                        feed.write_dispatch_receipt(outcome, count)
                    write.assert_not_called()

    def test_regular_receipt_has_no_failover_identity(self):
        env = {**self.context, "CORE43_FAILOVER_ATTEMPT_ID": "", "CORE43_REGULAR_RECEIPT": "1", "GITHUB_EVENT_NAME": "schedule"}
        with patch.dict(os.environ, env, clear=True), patch.object(feed.Path, "write_text") as write:
            feed.write_regular_receipt("no_valid_reports", 0)
            receipt = json.loads(write.call_args.args[0])
            self.assertIsNone(receipt["attempt_id"])
            self.assertEqual(receipt["event"], "schedule")
            self.assertEqual(receipt["validated_count"], 0)
            self.assertIsNone(receipt["inserted_count"])

    def test_correlated_run_cannot_emit_regular_receipt(self):
        with patch.dict(os.environ, {**self.context, "CORE43_REGULAR_RECEIPT": "1"}, clear=True), patch.object(feed.Path, "write_text") as write:
            feed.write_regular_receipt("no_valid_reports", 0)
            write.assert_not_called()
