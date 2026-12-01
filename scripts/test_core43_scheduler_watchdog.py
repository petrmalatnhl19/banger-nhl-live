import datetime as dt
import unittest
from scripts.core43_scheduler_watchdog import inspect, stamp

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

if __name__ == '__main__':
    unittest.main()
