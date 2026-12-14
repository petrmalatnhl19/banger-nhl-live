"""Read-only Actions health monitor. No dispatch or database credentials."""
from concurrent.futures import ThreadPoolExecutor
import datetime as dt
import json
import http.client
import os
import statistics
import time
import urllib.request
import urllib.parse
import zipfile

if __package__:
    from .core43_watchdog_source import REPO, read_receipt, read_run_artifact
else:
    from core43_watchdog_source import REPO, read_receipt, read_run_artifact

WORKFLOWS = {
    'core43-starter-feed.yml': (15, 0),
    'core43-rotowire-observations.yml': (15, 0),
    'core43-pregame-readiness.yml': (30, 7),
    'core43-v2-automatic-dryrun.yml': (10, 7),
}
UTC = dt.timezone.utc
DRYRUN_CREATED = dt.datetime(2026, 11, 27, 20, 3, 59, tzinfo=UTC)
DRYRUN_CADENCE_CHANGE = dt.datetime(2026, 11, 29, 8, 13, 41, tzinfo=UTC)

def stamp(value):
    return dt.datetime.fromisoformat(value.replace('Z', '+00:00'))

def seconds(a, b):
    return round((a-b).total_seconds())

def stats(values):
    return {'count': len(values), 'mean': round(statistics.mean(values), 2),
            'median': statistics.median(values), 'max': max(values)} if values else None

def nominal_slots(since, end, interval, offset):
    first = int((since.timestamp()+59) // 60)
    last = int(end.timestamp()) // 60
    return sum(1 for minute in range(first, last+1) if minute % interval == offset)

def expected_slots(since, now, interval, offset, workflow):
    end = now-dt.timedelta(minutes=interval)
    if workflow != 'core43-v2-automatic-dryrun.yml':
        return nominal_slots(since, end, interval, offset)
    # Verified main history: #445 introduced 15,45; 834422f changed cadence.
    return (nominal_slots(max(since, DRYRUN_CREATED), min(end, DRYRUN_CADENCE_CHANGE-dt.timedelta(seconds=1)), 30, 15)
            + nominal_slots(max(since, DRYRUN_CADENCE_CHANGE), end, interval, offset))

def inspect(runs, now, since, interval, offset, complete, workflow=None):
    runs = list({r['id']: r for r in runs if since <= stamp(r['created_at']) <= now}.values())
    runs.sort(key=lambda r: r['created_at'], reverse=True)
    active = [r for r in runs if r['status'] != 'completed']
    success = [r for r in runs if r.get('conclusion') == 'success']
    failed = [r for r in runs if r.get('conclusion') in ('failure', 'timed_out', 'action_required')]
    latest = max((stamp(r['updated_at']) for r in success), default=None)
    age = seconds(now, latest) if latest else None
    scheduled = [r for r in runs if r['event'] == 'schedule']
    # Counts are nominal only: Actions does not expose the original cron slot.
    # Allow a full interval at the end for visibility and delayed creation.
    expected = expected_slots(since, now, interval, offset, workflow)
    actual = sum(1 for r in scheduled if stamp(r['created_at']) <= now-dt.timedelta(minutes=interval))
    queues = [seconds(stamp(r['run_started_at']), stamp(r['created_at'])) for r in runs if r.get('run_started_at')]
    durations = [seconds(stamp(r['updated_at']), stamp(r['run_started_at'])) for r in runs if r.get('run_started_at') and r['status']=='completed']
    stale = age is None or age > interval*120
    if not complete: state = 'history_incomplete'
    elif active: state = 'active_or_queued'
    elif runs and runs[0].get('conclusion') in ('failure','timed_out','action_required'): state = 'latest_run_failed'
    elif stale: state = 'no_recent_success'
    else: state = 'recent_success'
    gaps = [seconds(stamp(a['created_at']),stamp(b['created_at'])) for a,b in zip(scheduled, scheduled[1:])]
    return {'state': state, 'history_complete': complete, 'last_success_at': latest.isoformat() if latest else None,
            'success_age_seconds': age, 'active_ids': [r['id'] for r in active], 'failures': len(failed),
            'cancelled': sum(r.get('conclusion') == 'cancelled' for r in runs),
            'reruns': sum(max(0, r.get('run_attempt', 1)-1) for r in runs),
            'runs': len(runs), 'nominal_expected': expected, 'observed_scheduled': actual,
            'nominal_basis':'known_schedule_history_and_one_interval_grace; not exact cron-slot matching',
            'nominal_shortfall': max(0, expected-actual) if complete else None,
            'queue_seconds': stats(queues), 'duration_seconds': stats(durations), 'scheduled_gap_seconds':stats(gaps),
            'cron_delay_seconds': None, 'source_age_seconds': None,
            'fallback': {'enabled': False, 'dispatch': False, 'reason': 'monitor_only',
                         'candidate': complete and not active and stale, 'max_attempts':2, 'cooldown_seconds':1800}}

def inspect_import_receipts(repo, runs, now, token, sample_size=12):
    """Measure recent ordinary import completions independently of workflow success."""
    eligible = sorted((
        run for run in {row['id']: row for row in runs}.values()
        if repo == REPO and (run.get('head_repository') or {}).get('full_name') == repo
        and run.get('head_branch') == 'main' and run.get('path') == '.github/workflows/core43-starter-feed.yml'
        and run.get('status') == 'completed' and run.get('conclusion') == 'success'
        and run.get('display_title') == 'CORE43 starter feed'
        and run.get('event') in ('push', 'schedule', 'workflow_dispatch')
    ), key=lambda run: stamp(run['updated_at']), reverse=True)

    def verify(run):
        result = {'run_id': run['id'], 'attempt': run['run_attempt'], 'event': run['event']}
        try:
            name = f"core43-regular-receipt-{run['id']}-{run['run_attempt']}"
            receipt = read_run_artifact(repo, run, token, name, 'core43-regular-receipt.json')
            if receipt is None:
                return dict(result, state='missing_receipt')
            completed_at = validate_ordinary_import(receipt, run, now)
            return dict(result, state='verified_execution', completed_at=completed_at.isoformat(),
                        outcome=receipt['outcome'], validated_count=receipt['validated_count'])
        except (OSError, ValueError, KeyError, TypeError, OverflowError, http.client.IncompleteRead, zipfile.BadZipFile):
            return dict(result, state='unverified_receipt')

    with ThreadPoolExecutor(max_workers=4) as executor:
        sample = list(executor.map(verify, eligible[:sample_size]))
    verified = [row for row in sample if row['state'] == 'verified_execution']
    completions = sorted(stamp(row['completed_at']) for row in verified)
    return {
        'state': 'verified_sample' if verified else 'not_measured',
        'eligible_workflow_successes': len(eligible),
        'sampled': len(sample),
        'verified': len(verified),
        'last_verified_at': completions[-1].isoformat() if completions else None,
        'last_verified_age_seconds': seconds(now, completions[-1]) if completions else None,
        'sample_verified_gap_seconds': stats([seconds(end, start) for start, end in zip(completions, completions[1:])]),
        'new_database_rows_independently_verified': False,
        'sample': sample,
    }


def validate_ordinary_import(receipt, run, now):
    if (receipt.get('version') != 1 or receipt.get('run_id') != str(run['id'])
            or receipt.get('run_attempt') != str(run['run_attempt']) or receipt.get('event') != run['event']
            or receipt.get('ref') != 'refs/heads/main' or receipt['attempt_id'] is not None
            or receipt['inserted_count'] is not None):
        raise ValueError('import_receipt_identity')
    count, outcome = receipt['validated_count'], receipt['outcome']
    if type(count) is not int or (count == 0 and outcome != 'no_valid_reports') or (
        count > 0 and outcome != 'submission_acknowledged'
    ) or count < 0:
        raise ValueError('import_receipt_outcome')
    if type(receipt['completed_ms']) is not int:
        raise ValueError('import_receipt_timestamp')
    completed = dt.datetime.fromtimestamp(receipt['completed_ms']/1000, UTC)
    if not stamp(run['run_started_at']) <= completed <= min(stamp(run['updated_at']), now):
        raise ValueError('import_receipt_timestamp')
    return completed


def followup_latency(imports, diagnostics):
    """Observed next diagnostic, not proof of causal association."""
    starts = sorted(stamp(r['run_started_at']) for r in diagnostics if r.get('run_started_at'))
    values = []
    for row in {r['id']:r for r in imports}.values():
        if row.get('conclusion') != 'success': continue
        end = stamp(row['updated_at'])
        next_start = next((s for s in starts if s >= end), None)
        if next_start is not None: values.append(seconds(next_start,end))
    return stats(values)

def read_history_page(req):
    """Retry a truncated or interrupted read, never accept partial JSON."""
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=20) as response:
                return json.load(response)
        except (http.client.IncompleteRead, TimeoutError, ConnectionResetError):
            if attempt == 2:
                raise
            time.sleep(2**attempt)


def fetch_runs(repo, workflow, since, now, token):
    # Split into daily windows to stay below GitHub's 1000-result search cap.
    rows = []
    cursor = since
    while cursor < now:
        end = min(cursor+dt.timedelta(days=1), now)
        collected = []
        for page in range(1, 11):
            query = urllib.parse.urlencode({'branch':'main','created':f'{cursor.isoformat()}..{end.isoformat()}', 'per_page':100,'page':page})
            url = f'https://api.github.com/repos/{repo}/actions/workflows/{workflow}/runs?{query}'
            req = urllib.request.Request(url, headers={'Authorization': 'Bearer '+token,'Accept':'application/vnd.github+json'})
            result = read_history_page(req)
            batch = result['workflow_runs']
            collected.extend(batch)
            if len(batch)<100: break
        if len({r['id'] for r in collected})<result['total_count'] or result['total_count']>=1000:
            return rows+collected, False
        rows.extend(collected)
        cursor = end
    return rows, True

def main():
    now = dt.datetime.now(UTC).replace(microsecond=0)
    since = now-dt.timedelta(days=7)
    result = {'schema': 'core43.scheduler.watchdog.v1', 'generated_at': now.isoformat(), 'since': since.isoformat(),
              'mode':'monitor_only','automatic_dispatch':False,'archive_writes':False,'components':{}}
    histories = {}
    for workflow, (interval, offset) in WORKFLOWS.items():
        try:
            rows, complete = fetch_runs(os.environ['GITHUB_REPOSITORY'], workflow, since, now, os.environ['GH_TOKEN'])
            if complete: histories[workflow] = rows
            result['components'][workflow] = inspect(rows, now, since, interval, offset, complete, workflow)
        except (OSError, ValueError, KeyError, http.client.IncompleteRead) as exc:
            result['components'][workflow] = {'state':'history_unavailable', 'error_type':type(exc).__name__, 'history_complete':False}
    result['ordinary_import_execution'] = inspect_import_receipts(
        os.environ['GITHUB_REPOSITORY'], histories.get('core43-starter-feed.yml', []),
        now, os.environ['GH_TOKEN'])
    result['observed_followup_seconds'] = {name: followup_latency(histories['core43-starter-feed.yml'], histories[name])
        for name in histories if name in ('core43-pregame-readiness.yml','core43-v2-automatic-dryrun.yml') and 'core43-starter-feed.yml' in histories}
    try:
        result['source_freshness'] = read_receipt(os.environ['GITHUB_REPOSITORY'], histories.get('core43-rotowire-observations.yml', []), now, os.environ['GH_TOKEN'])
    except (OSError, ValueError, KeyError, TypeError, zipfile.BadZipFile, http.client.IncompleteRead) as exc:
        result['source_freshness'] = {'state':'not_measured','reason':'receipt_unavailable','error_type':type(exc).__name__,'age_seconds':None}
    result['source_freshness']['observation_workflow_success_age_seconds'] = result['components']['core43-rotowire-observations.yml'].get('success_age_seconds')
    print(json.dumps(result, indent=2))

if __name__ == '__main__':
    main()
