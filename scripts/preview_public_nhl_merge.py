"""Read-only review of generated public NHL data PRs. Never merges."""
import datetime as dt
import json
import os
import urllib.request
from scripts.auto_merge_lineup_data import api, REPO
from scripts.public_nhl_merge_policy import POLICIES, eligible, fresh_snapshot

def read_json(sha, path, token):
    url = f"https://raw.githubusercontent.com/{REPO}/{sha}/{path}"
    request = urllib.request.Request(url, headers={"Authorization": "Bearer " + token})
    with urllib.request.urlopen(request, timeout=25) as response:
        return json.load(response)

def main():
    token = os.environ["GITHUB_TOKEN"]
    prs = api("/pulls?state=open&per_page=100", token)
    for branch in POLICIES:
        matches = [p for p in prs if p.get("head", {}).get("ref") == branch]
        if len(matches) != 1:
            print(branch, "no unique PR")
            continue
        number = matches[0]["number"]
        pr = api(f"/pulls/{number}", token)
        sha = pr["head"]["sha"]
        files = api(f"/pulls/{number}/files?per_page=100", token)
        checks = api(f"/commits/{sha}/check-runs?per_page=100", token)["check_runs"]
        if not eligible(pr, files, checks):
            print(number, "blocked by merge policy")
            continue
        baseline = api("/branches/main", token)["commit"]["sha"]
        path = "data/player-stats.json" if branch.endswith("-season") else "data/nhl.json"
        if path not in [f["filename"] for f in files]:
            print(number, "blocked: missing snapshot change")
            continue
        now = dt.datetime.now(dt.timezone.utc)
        fresh = fresh_snapshot(read_json(sha,path,token), read_json(baseline,path,token), now, 7200 if branch.endswith("-season") else 1800)
        if not fresh:
            print(number, "blocked by snapshot freshness")
            continue
        for file in files:
            if not isinstance(read_json(sha,file["filename"],token),dict):
                raise ValueError("Expected JSON object")
        print(number, "preview passed; no merge performed", sha, baseline)

if __name__ == "__main__":
    main()
