import datetime as dt
import contextlib
import http.client
import io
import json
import unittest
from unittest.mock import patch
from scripts.core43_scheduler_watchdog import inspect, stamp, followup_latency, fetch_runs, expected_slots, main, inspect_import_receipts, REPO

NOW = stamp('2026-12-01T10:00:00Z')
SINCE = NOW-dt.timedelta(hours=1)

def run(id=1, **overrides):
    row = dict(id=id, event='schedule', status='completed', conclusion='success',
               created_at='2026-12-01T09:30:00Z', run_started_at='2026-12-01T09:31:00Z',
               updated_at='2026-12-01T09:55:00Z', run_attempt=1)
    row.update(overrides)
    return row

class WatchdogTests(unittest.TestCase):
    def check(self, runs, complete=True):
        return inspect(runs, NOW, SINCE, 15, 0, complete)

    def test_success(self):
        self.assertEqual(self.check([run()])['state'], 'recent_success')

    def test_failed(self):
        self.assertEqual(self.check([run(conclusion='failure')])['state'], 'latest_run_failed')

    def test_stale(self):
        self.assertEqual(self.check([run(updated_at='2026-12-01T09:20:00Z')])['state'], 'no_recent_success')

    def test_missing(self):
        self.assertGreater(self.check([])['nominal_shortfall'], 0)

    def test_incomplete(self):
        self.assertIsNone(self.check([], False)['nominal_shortfall'])

    def test_queue(self):
        self.assertEqual(self.check([run()])['queue_seconds']['max'], 60)

    def test_duration(self):
        self.assertEqual(self.check([run()])['duration_seconds']['max'], 1440)

    def test_concurrent(self):
        result = self.check([run(status='queued', conclusion=None), run(2,status='in_progress',conclusion=None)])
        self.assertEqual(result['state'], 'active_or_queued')
        self.assertEqual(set(result['active_ids']), {1,2})

    def test_duplicate(self):
        self.assertEqual(self.check([run(),run()])['runs'], 1)

    def test_retry(self):
        self.assertEqual(self.check([run(run_attempt=3)])['reruns'], 2)

    def test_cancelled(self):
        self.assertEqual(self.check([run(conclusion='cancelled')])['cancelled'], 1)

    def test_manual_not_cron(self):
        self.assertEqual(self.check([run(event='workflow_dispatch')])['observed_scheduled'], 0)

    def test_monitor_only_even_if_missing(self):
        self.assertFalse(self.check([])['fallback']['dispatch'])

    def test_unknown_source_not_inferred(self):
        self.assertIsNone(self.check([run()])['source_age_seconds'])

    def test_unknown_cron_delay_not_inferred(self):
        self.assertIsNone(self.check([run()])['cron_delay_seconds'])

    def test_followup_latency(self):
        diagnostic = run(2, run_started_at='2026-12-01T09:56:00Z')
        self.assertEqual(followup_latency([run(),run()], [diagnostic])['median'], 60)

    def test_no_followup_for_failed_import(self):
        self.assertIsNone(followup_latency([run(conclusion='failure')], [run(2)]))

    def test_missing_permission_is_not_empty_history(self):
        with patch('urllib.request.urlopen', side_effect=PermissionError):
            with self.assertRaises(PermissionError):
                fetch_runs('owner/repo','workflow.yml',SINCE,NOW,'placeholder')

    def test_truncated_page_retried_without_duplicate_rows(self):
        class Truncated(io.BytesIO):
            def read(self, *args):
                raise http.client.IncompleteRead(b'', 26693)
        valid = io.BytesIO(json.dumps({'workflow_runs':[run()], 'total_count':1}).encode())
        with patch('urllib.request.urlopen', side_effect=[Truncated(), valid]) as request, \
                patch('scripts.core43_scheduler_watchdog.time.sleep') as delay:
            rows, complete = fetch_runs('owner/repo','workflow.yml',SINCE,NOW,'placeholder')
        self.assertTrue(complete)
        self.assertEqual(rows,[run()])
        self.assertEqual(request.call_count,2)
        self.assertEqual(request.call_args_list[0],request.call_args_list[1])
        delay.assert_called_once_with(1)

    def test_truncated_page_exhausts_three_attempts(self):
        with patch('urllib.request.urlopen', side_effect=http.client.IncompleteRead(b'', 9)) as request, \
                patch('scripts.core43_scheduler_watchdog.time.sleep') as delay:
            with self.assertRaises(http.client.IncompleteRead):
                fetch_runs('owner/repo','workflow.yml',SINCE,NOW,'placeholder')
        self.assertEqual(request.call_count,3)
        self.assertEqual([call.args for call in delay.call_args_list],[(1,),(2,)])

    def test_timeout_retried(self):
        valid = io.BytesIO(b'{"workflow_runs":[],"total_count":0}')
        with patch('urllib.request.urlopen', side_effect=[TimeoutError(),valid]) as request, \
                patch('scripts.core43_scheduler_watchdog.time.sleep'):
            self.assertEqual(fetch_runs('owner/repo','workflow.yml',SINCE,NOW,'placeholder'),([],True))
        self.assertEqual(request.call_count,2)

    def test_permission_error_is_not_retried(self):
        with patch('urllib.request.urlopen', side_effect=PermissionError) as request, \
                patch('scripts.core43_scheduler_watchdog.time.sleep') as delay:
            with self.assertRaises(PermissionError):
                fetch_runs('owner/repo','workflow.yml',SINCE,NOW,'placeholder')
        self.assertEqual(request.call_count,1)
        delay.assert_not_called()

    def test_unavailable_history_is_reported_without_dispatch(self):
        output=io.StringIO()
        with patch.dict('os.environ',{'GITHUB_REPOSITORY':'owner/repo','GH_TOKEN':'placeholder'}), \
                patch('scripts.core43_scheduler_watchdog.fetch_runs', side_effect=http.client.IncompleteRead(b'',9)), \
                patch('scripts.core43_scheduler_watchdog.read_receipt', side_effect=http.client.IncompleteRead(b'',9)), \
                contextlib.redirect_stdout(output):
            main()
        report=json.loads(output.getvalue())
        self.assertEqual(report['mode'],'monitor_only')
        self.assertFalse(report['automatic_dispatch'])
        self.assertFalse(report['archive_writes'])
        self.assertTrue(all(not c['history_complete'] and c['state']=='history_unavailable'
                            for c in report['components'].values()))
        self.assertEqual(report['source_freshness']['state'],'not_measured')
        self.assertEqual(report['source_freshness']['error_type'],'IncompleteRead')

    def test_only_valid_receipt_counts_as_measured_import(self):
        first = run(head_branch='main', head_repository={'full_name': REPO},
                    display_title='CORE43 starter feed', path='.github/workflows/core43-starter-feed.yml')
        second = dict(first, id=2, event='workflow_dispatch')
        receipt = dict(version=1, attempt_id=None, run_id='1', run_attempt='1', event='schedule',
                       ref='refs/heads/main', completed_ms=int(stamp('2026-12-01T09:32:00Z').timestamp()*1000),
                       validated_count=0, inserted_count=None, outcome='no_valid_reports')
        with patch('scripts.core43_scheduler_watchdog.read_run_artifact', return_value=receipt):
            report = inspect_import_receipts(REPO, [first, second, first], NOW, 'fixture')
        self.assertEqual(report['eligible_workflow_successes'], 2)
        self.assertEqual(report['verified'], 1)
        self.assertEqual(report['sample'][1]['state'], 'unverified_receipt')
        self.assertEqual(report['last_verified_age_seconds'], 1680)
        self.assertFalse(report['new_database_rows_independently_verified'])

    def test_success_without_receipt_is_not_measured(self):
        starter = run(head_branch='main', head_repository={'full_name': REPO},
                      display_title='CORE43 starter feed', path='.github/workflows/core43-starter-feed.yml')
        with patch('scripts.core43_scheduler_watchdog.read_run_artifact', return_value=None):
            report = inspect_import_receipts(REPO, [starter], NOW, 'fixture')
        self.assertEqual(report['state'], 'not_measured')
        self.assertEqual(report['sample'][0]['state'], 'missing_receipt')
        self.assertIsNone(report['last_verified_age_seconds'])

    def test_candidate_blocked_by_active_run(self):
        self.assertFalse(self.check([run(status='queued',conclusion=None)])['fallback']['candidate'])

    def test_candidate_blocked_by_incomplete_history(self):
        self.assertFalse(self.check([],False)['fallback']['candidate'])

    def test_fallback_is_advisory_only(self):
        result = self.check([])['fallback']
        self.assertTrue(result['candidate'])
        self.assertFalse(result['enabled'])
        self.assertEqual(result['max_attempts'],2)

    def test_dryrun_cadence_history(self):
        self.assertEqual(expected_slots(NOW-dt.timedelta(days=7), NOW, 10, 7,
                                       'core43-v2-automatic-dryrun.yml'),370)

if __name__ == '__main__':
    unittest.main()
