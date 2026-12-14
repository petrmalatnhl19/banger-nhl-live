"""Read a bounded freshness receipt from a trusted observation run using Actions read only."""
import datetime as dt
import hashlib
import io
import json
import urllib.request
import urllib.parse
import urllib.error
import zipfile

NAME = 'core43-source-freshness'
REPO = 'petrmalatnhl19/banger-nhl-live'

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def trusted(run, repo):
    return (repo == REPO and run.get('head_branch') == 'main'
            and (run.get('head_repository') or {}).get('full_name') == repo
            and run.get('event') in ('schedule', 'workflow_dispatch')
            and run.get('conclusion') == 'success' and run.get('status') == 'completed')

def receipt_age(receipt, run, now):
    if receipt.get('schema') != 'core43.source-freshness.v1' or receipt.get('run_id') != run['id'] or receipt.get('sha') != run['head_sha'] or receipt.get('attempt') != run['run_attempt']:
        raise ValueError('receipt_identity_mismatch')
    source = dt.datetime.fromisoformat(receipt['source_snapshot_at'].replace('Z','+00:00'))
    completed = dt.datetime.fromisoformat(run['updated_at'].replace('Z','+00:00'))
    started = dt.datetime.fromisoformat(run['run_started_at'].replace('Z','+00:00'))
    if not started-dt.timedelta(hours=2) <= source <= min(now,completed):
        raise ValueError('invalid_source_time')
    age = round((now-source).total_seconds())
    return {'state':'stale_source' if age>1800 else 'fresh', 'age_seconds':age,
            'source_snapshot_at':source.isoformat(), 'run_id':run['id'], 'basis':'archived_source_receipt'}

def read_receipt(repo, runs, now, token):
    eligible = sorted((r for r in runs if trusted(r,repo)),key=lambda r:r['updated_at'],reverse=True)
    if not eligible: return {'state':'not_measured','reason':'no_trusted_success','age_seconds':None}
    run = eligible[0]
    receipt = read_run_artifact(repo, run, token, NAME, 'core43-source-freshness.json')
    if receipt is None:
        return {'state':'not_measured','reason':'receipt_absent','age_seconds':None}
    return receipt_age(receipt,run,now)


def read_run_artifact(repo, run, token, name, filename):
    """Read one bounded, digest-checked ZIP from the selected Actions run."""
    if repo != REPO:
        raise ValueError('unexpected_repository')
    base = f'https://api.github.com/repos/{repo}/actions'
    headers = {'Authorization':'Bearer '+token,'Accept':'application/vnd.github+json'}
    opener = urllib.request.build_opener(NoRedirect())
    with opener.open(urllib.request.Request(f'{base}/runs/{run["id"]}/artifacts?{urllib.parse.urlencode(dict(name=name))}',headers=headers),timeout=15) as res:
        listings = json.load(res)
    artifacts = [a for a in listings['artifacts'] if a['name']==name and not a['expired'] and 0<a['size_in_bytes']<=65536]
    if not artifacts: return None
    if len(artifacts)!=1: raise ValueError('ambiguous_receipt')
    artifact = artifacts[0]
    if artifact.get('workflow_run', {}).get('id') != run['id']:
        raise ValueError('artifact_run_mismatch')
    artifact_id = int(artifact['id'])
    try:
        with opener.open(urllib.request.Request(f'{base}/artifacts/{artifact_id}/zip',headers=headers),timeout=15) as res:
            raw = res.read(65537)
    except urllib.error.HTTPError as error:
        if error.code not in (302,303,307): raise
        location = error.headers['Location']
        parsed = urllib.parse.urlsplit(location)
        if (parsed.scheme != 'https' or parsed.username or parsed.password or parsed.port
                or not parsed.hostname or not (parsed.hostname.endswith(('.blob.core.windows.net', '.actions.githubusercontent.com'))
                                                or parsed.hostname == 'objects.githubusercontent.com')):
            raise ValueError('unexpected_artifact_host')
        # Never pass GitHub credentials to redirected storage.
        with opener.open(urllib.request.Request(location),timeout=15) as res:
            raw = res.read(65537)
    if len(raw)>65536: raise ValueError('oversized_receipt')
    if artifact.get('digest') != 'sha256:' + hashlib.sha256(raw).hexdigest():
        raise ValueError('artifact_digest_mismatch')
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        if archive.namelist()!=[filename]: raise ValueError('unexpected_receipt_files')
        info=archive.getinfo(filename)
        if info.file_size>4096: raise ValueError('oversized_json')
        return json.loads(archive.read(info))
