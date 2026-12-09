"""Read-only review of generated public NHL data PRs. Never merges."""
import datetime as dt
import json
import os
import urllib.request
import urllib.error
from scripts.auto_merge_lineup_data import api, REPO
from scripts.public_nhl_merge_policy import POLICIES, eligible, valid_public_file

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
        check_response = api(f"/commits/{sha}/check-runs?per_page=100", token)
        checks = check_response["check_runs"]
        if check_response.get("total_count") != len(checks):
            print(number, "blocked: incomplete CI listing")
            continue
        if not eligible(pr, files, checks):
            print(number, "blocked by merge policy")
            continue
        baseline = api("/branches/main", token)["commit"]["sha"]
        now = dt.datetime.now(dt.timezone.utc)
        max_age = 7200 if branch.endswith(("-season", "-historical")) else 1800
        for file in files:
            path = file["filename"]
            added = file["status"] == "added"
            try:
                previous = read_json(baseline, path, token)
            except urllib.error.HTTPError as error:
                if not added or error.code != 404:
                    raise
                previous = None
            candidate = read_json(sha, path, token)
            if not valid_public_file(path, candidate, previous, now, max_age, added=added):
                print(number, "blocked by payload validation", path)
                break
        else:
            # Preview only: reject races instead of treating a changed ref as reviewed.
            current_pr = api(f"/pulls/{number}", token)
            current_base = api("/branches/main", token)["commit"]["sha"]
            if current_pr["head"]["sha"] != sha or current_base != baseline:
                print(number, "blocked: source or target changed during preview")
                continue
            print(number, "preview passed; no merge performed", sha, baseline)


if __name__ == "__main__":
    main()
