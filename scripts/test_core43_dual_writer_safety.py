"""Offline starter-feed contracts. No live network, database or dispatch."""
import datetime as dt
import io
import json
import os
from pathlib import Path
import unittest
from unittest.mock import patch

from scripts import ingest_core43_starter_feed as feed


class Response(io.BytesIO):
    status = 201


class DualWriterSafety(unittest.TestCase):
    def setUp(self):
        now = dt.datetime.now(dt.timezone.utc)
        self.published = (now-dt.timedelta(minutes=5)).isoformat().replace('+00:00', 'Z')
        self.kickoff = (now+dt.timedelta(hours=1)).isoformat()
        self.report = dict(gameId=1, teamCode='DAL', goalieId='123', status='confirmed',
                           confirmationBasis='explicit_pregame_report', sourceName='Example',
                           sourceUrl='https://example.invalid/report', sourcePublishedAt=self.published,
                           confirmationEvidence='Confirmed starter.')
        self.rows = {}
        self.requests = []

    def run_import(self, reports, fail=False):
        def fake_open(req, timeout):
            if req.get_method() == 'POST':
                self.requests.append(req)
                if fail:
                    raise OSError('simulated unavailable')
                for row in json.loads(req.data):
                    key = tuple(row[k] for k in ('game_id','team_code','goalie_id','source_url','source_published_at'))
                    self.rows.setdefault(key, row)
                return Response(b'')
            return Response(json.dumps({'reports': reports}).encode())
        config = dict(CORE43_STARTER_FEED_URL='https://example.invalid/feed', CORE43_STARTER_FEED_TOKEN='fake',
                      SUPABASE_URL='https://test.supabase.co', SUPABASE_SERVICE_ROLE_KEY='fake')
        schedule = [dict(game_id=1, away_team='DAL', home_team='NJD', kickoff_at=self.kickoff)]
        with patch.dict(os.environ, config, clear=True), patch.object(feed, 'fetch_schedule_snapshots', return_value=schedule), \
                patch.object(feed.urllib.request, 'urlopen', side_effect=fake_open), patch('builtins.print'):
            feed.main()

    def test_replay_preserves_first_observation(self):
        self.run_import([self.report])
        original = dict(self.rows)
        self.run_import([self.report, self.report])
        self.assertEqual(self.rows, original)
        self.assertEqual(len(self.rows), 1)
        self.assertEqual(len(json.loads(self.requests[-1].data)), 1)
        self.assertEqual(self.requests[-1].get_header('Prefer'), 'resolution=ignore-duplicates,return=minimal')
        self.assertIn('on_conflict=game_id,team_code,goalie_id,source_url,source_published_at', self.requests[-1].full_url)

    def test_failure_then_retry(self):
        with self.assertRaises(OSError):
            self.run_import([self.report], fail=True)
        self.assertFalse(self.rows)
        self.run_import([self.report])
        self.assertEqual(len(self.rows), 1)

    def test_reverse_payload_disagreement_rejects_both_orders(self):
        changed = {**self.report, 'confirmationEvidence': 'Different evidence text.'}
        for rows in ([self.report, changed], [changed, self.report]):
            self.run_import(rows)
            self.assertFalse(self.requests)

    def test_same_report_different_source_is_not_a_duplicate(self):
        self.run_import([self.report, {**self.report, 'sourceUrl': 'https://other.invalid/report'}])
        self.assertEqual(len(self.rows), 2)

    def test_missing_future_and_postgame_are_not_written(self):
        future = (dt.datetime.now(dt.timezone.utc)+dt.timedelta(minutes=10)).isoformat().replace('+00:00','Z')
        self.run_import([{**self.report,'sourcePublishedAt':future}, {**self.report,'status':'projected'},
                         {**self.report,'confirmationEvidence':None}])
        self.assertFalse(self.requests)
        self.kickoff = (dt.datetime.now(dt.timezone.utc)-dt.timedelta(seconds=1)).isoformat()
        self.run_import([self.report])
        self.assertFalse(self.requests)

    def test_conflict_and_possible_later_change_stay_blocked(self):
        self.run_import([self.report, {**self.report,'goalieId':'456'}])
        earlier = (dt.datetime.now(dt.timezone.utc)-dt.timedelta(minutes=10)).isoformat().replace('+00:00','Z')
        self.run_import([self.report, {**self.report,'goalieId':'456','sourcePublishedAt':earlier}])
        self.assertFalse(self.requests)

    def test_diagnostic_distinguishes_replay_and_unverified_change(self):
        row = dict(game_id=1, team_code='DAL', goalie_id='123', source_url='https://example.invalid/a',
                   source_name='Example', source_published_at='a', article_text='confirmed')
        duplicate = feed.diagnose_batch([row,row,{**row,'article_text':'different'}])
        self.assertEqual(duplicate['repeated_keys'], 2)
        self.assertEqual(duplicate['same_key_payload_disagreements'], 1)
        conflict = feed.diagnose_batch([row,{**row,'goalie_id':'456'}])
        self.assertEqual(conflict['same_publication_time_conflicting_pairs'], 1)
        change = feed.diagnose_batch([row,{**row,'goalie_id':'456','source_published_at':'b'}])
        self.assertEqual(change['possible_change_unverified_pairs'], 1)

    def test_workflow_uses_one_static_group_for_all_triggers(self):
        workflow = (Path(__file__).resolve().parents[1]/'.github/workflows/core43-starter-feed.yml').read_text()
        for fragment in ('  push:', '  workflow_dispatch:', '  schedule:',
                         '\nconcurrency:\n  group: core43-starter-feed-production\n  cancel-in-progress: false',
                         "if: github.ref == 'refs/heads/main'", 'github.run_attempt'):
            self.assertIn(fragment, workflow)
        self.assertNotIn('queue: max', workflow)


class SinglePendingQueueModel:
    """Documented single-pending Actions semantics, not a live Actions emulator."""
    def __init__(self):
        self.active = None
        self.pending = None
        self.replaced = []

    def enqueue(self, run):
        if self.active is None:
            self.active = run
        else:
            if self.pending is not None:
                self.replaced.append(self.pending)
            self.pending = run

    def finish(self):
        self.active, self.pending = self.pending, None


class QueueContractTests(unittest.TestCase):
    def test_two_scheduled_runs(self):
        queue = SinglePendingQueueModel()
        queue.enqueue(('schedule', 1))
        queue.enqueue(('schedule', 2))
        self.assertEqual(queue.active, ('schedule', 1))
        self.assertEqual(queue.pending, ('schedule', 2))
        queue.finish()
        self.assertEqual(queue.active, ('schedule', 2))

    def test_manual_push_and_simulated_cloudflare_replace_pending_not_active(self):
        queue = SinglePendingQueueModel()
        queue.enqueue(('schedule', 1))
        for run in [('workflow_dispatch', 2), ('push', 3), ('workflow_dispatch', 4)]:
            queue.enqueue(run)
            self.assertEqual(queue.active, ('schedule', 1))
        self.assertEqual(queue.replaced, [('workflow_dispatch', 2), ('push', 3)])
        self.assertEqual(queue.pending, ('workflow_dispatch', 4))
        queue.finish()
        self.assertEqual(queue.active, ('workflow_dispatch', 4))
        queue.finish()
        self.assertIsNone(queue.active)


if __name__ == '__main__':
    unittest.main()
