"""Read-only Actions health monitor. No dispatch or database credentials."""
import datetime as dt
import json
import os
import statistics
import urllib.request
import urllib.parse

WORKFLOWS = {
    'core43-starter-feed.yml': (15, 0),
    'core43-pregame-readiness.yml': (30, 7),
    'core43-v2-automatic-dryrun.yml': (10, 7),
}
UTC = dt.timezone.utc

def stamp(value):
    return dt.datetime.fromisoformat(value.replace('Z', '+00:00'))

def seconds(a, b):
    return round((a-b).total_seconds())

def stats(values):
    return {'count': len(values), 'mean': round(statistics.mean(values), 2),
            'median': statistics.median(values), 'max': max(values)} if values else None

def inspect(runs, now, since, interval, offset, complete):
    runs = list({r['id']: r for r in runs}.values())
    runs.sort(key=lambda r: r['created_at'], reverse=True)
    active = [r for r in runs if r['status'] != 'completed']
    success = [r for r in runs if r.get('conclusion') == 'success']
    failed = [r for r in runs if r.get('conclusion') in ('failure', 'timed_out', 'action_required')]
    latest = max((stamp(r['updated_at']) for r in success), default=None)
    age = seconds(now, latest) if latest else None
    scheduled = [r for r in runs if r['event'] == 'schedule']
    # Counts are nominal only: Actions does not expose the original cron slot.
    # Allow a full interval at the end for visibility and delayed creation.
    first = int(since.timestamp()) // 60
    last = int(now.timestamp()) // 60 - interval
    expected = sum(1 for minute in range(first, last+1) if minute % interval == offset)
    actual = sum(1 for r in scheduled if stamp(r['created_at']) < now-dt.timedelta(minutes=interval))
    queues = [seconds(stamp(r['run_started_at']), stamp(r['created_at'])) for r in runs if r.get('run_started_at')]
    durations = [seconds(stamp(r['updated_at']), stamp(r['run_started_at'])) for r in runs if r.get('run_started_at') and r['status']=='completed']
    stale = age is None or age > interval*120
    if not complete: state = 'history_incomplete'
    elif active: state = 'active_or_queued'
    elif runs and runs[0].get('conclusion') in ('failure','timed_out','action_required'): state = 'latest_run_failed'
    elif stale: state = 'no_recent_success'
    else: state = 'recent_success'
    return {'state': state, 'history_complete': complete, 'last_success_at': latest.isoformat() if latest else None,
            'success_age_seconds': age, 'active_ids': [r['id'] for r in active], 'failures': len(failed),
            'cancelled': sum(r.get('conclusion') == 'cancelled' for r in runs),
            'reruns': sum(max(0, r.get('run_attempt', 1)-1) for r in runs),
            'runs': len(runs), 'nominal_expected': expected, 'observed_scheduled': actual,
            'nominal_shortfall': max(0, expected-actual) if complete else None,
            'queue_seconds': stats(queues), 'duration_seconds': stats(durations),
            'cron_delay_seconds': None, 'source_age_seconds': None,
            'fallback': {'enabled': False, 'dispatch': False, 'reason': 'monitor_only'}}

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
            with urllib.request.urlopen(req, timeout=20) as response:
                result = json.load(response)
            batch = result['workflow_runs']
            collected.extend(batch)
            if len(batch)<100: break
        if len(collected)<result['total_count'] or result['total_count']>=1000:
            return rows+collected, False
        rows.extend(collected)
        cursor = end
    return rows, True

def main():
    now = dt.datetime.now(UTC).replace(microsecond=0)
    since = now-dt.timedelta(days=7)
    result = {'schema': 'core43.scheduler.watchdog.v1', 'generated_at': now.isoformat(), 'since': since.isoformat(),
              'mode':'monitor_only','automatic_dispatch':False,'archive_writes':False,'components':{}}
    for workflow, (interval, offset) in WORKFLOWS.items():
        try:
            rows, complete = fetch_runs(os.environ['GITHUB_REPOSITORY'], workflow, since, now, os.environ['GH_TOKEN'])
            result['components'][workflow] = inspect(rows, now, since, interval, offset, complete)
        except (OSError, ValueError, KeyError) as exc:
            result['components'][workflow] = {'state':'history_unavailable', 'error_type':type(exc).__name__, 'history_complete':False}
    print(json.dumps(result, indent=2))

if __name__ == '__main__':
    main()
