"""Review public NHL data-only PRs; optional protected merge from trusted main."""
import argparse
import datetime as dt
import json
import os
import urllib.request
import urllib.error
from scripts.auto_merge_lineup_data import api, REPO
from scripts.public_nhl_merge_policy import POLICIES, eligible, valid_public_file
from scripts.public_nhl_metadata import SOURCE_BY_META, META_BY_SOURCE, valid_metadata

def read_json(sha, path, token):
    url = f"https://raw.githubusercontent.com/{REPO}/{sha}/{path}"
    request = urllib.request.Request(url, headers={"Authorization": "Bearer " + token})
    with urllib.request.urlopen(request, timeout=25) as response:
        return json.load(response)

def review_one(fetch, read, number, branch, clock, merge=None):
    """Use immutable input refs and recheck both refs and policy before any merge."""
    pr = fetch(f"/pulls/{number}")
    if pr.get("head", {}).get("ref") != branch:
        return "blocked: unexpected branch"
    sha = pr["head"]["sha"]
    baseline = fetch("/branches/main")["commit"]["sha"]
    if pr.get("base", {}).get("sha") != baseline:
        return "blocked: base changed or metadata not current"
    # Require the candidate to incorporate current main; refuse stale ancestry.
    # This avoids racing independent data publication and leaves strict branch
    # protection in force. A subsequent collector run can refresh the data PR.
    comparison = fetch(f"/compare/{baseline}...{sha}")
    if comparison.get("status") != "ahead" or comparison.get("behind_by") != 0:
        return "blocked: candidate not based on current main"
    files = fetch(f"/pulls/{number}/files?per_page=100")
    def good_checks():
        response = fetch(f"/commits/{sha}/check-runs?per_page=100")
        checks = response["check_runs"]
        if response.get("total_count") != len(checks):
            return None
        return checks
    checks = good_checks()
    if checks is None or not eligible(pr, files, checks):
        return "blocked: merge policy or incomplete CI"
    max_age = 7200 if branch.endswith(("-season", "-historical")) else 1800
    payloads = []
    for file in files:
        path = file["filename"]
        added = file["status"] == "added"
        try:
            previous = read(baseline, path)
        except urllib.error.HTTPError as error:
            if not added or error.code != 404:
                raise
            previous = None
        candidate = read(sha, path)
        payloads.append((path, candidate, previous, added))
    by_path = {path: candidate for path, candidate, previous, added in payloads}
    blobs = {file["filename"]: file.get("sha") for file in files}
    def fresh():
        now = clock()
        for path, candidate, previous, added in payloads:
            if path in SOURCE_BY_META:
                source = SOURCE_BY_META[path]
                if (source not in by_path or not valid_metadata(candidate, source, by_path[source], blobs[source])
                        or (added and previous is not None)):
                    return False
            elif not valid_public_file(path, candidate, previous, now, max_age, added=added):
                return False
        return True
    if not fresh():
        return "blocked: payload validation"
    current = fetch(f"/pulls/{number}")
    current_base = fetch("/branches/main")["commit"]["sha"]
    if (current.get("head", {}).get("sha") != sha or current_base != baseline
            or current.get("base", {}).get("sha") != baseline):
        return "blocked: source or target changed during review"
    checks = good_checks()
    if (current.get("head", {}).get("ref") != branch or checks is None
            or not eligible(current, files, checks) or not fresh()):
        return "blocked: final checks or freshness"
    if merge is None:
        return "preview passed; no merge performed"
    if fetch("/branches/main")["commit"]["sha"] != baseline:
        return "blocked: target changed before merge"
    result = merge(number, sha)
    if result.get("merged") is not True:
        return "blocked: GitHub did not merge"
    return "merged"

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--merge", action="store_true")
    args = parser.parse_args()
    token = os.environ["GITHUB_TOKEN"]
    fetch = lambda path: api(path, token)
    write = None
    if args.merge:
        if (os.getenv("PUBLIC_NHL_AUTO_MERGE_ENABLED") != "true"
                or os.getenv("GITHUB_REF") != "refs/heads/main"
                or os.getenv("GITHUB_REPOSITORY") != REPO):
            raise SystemExit("Merge not enabled on trusted main")
        write_token = os.environ["LINEUPS_PR_TOKEN"]
        def write(number, sha):
            return api(f"/pulls/{number}/merge", write_token, "PUT",
                       {"sha": sha, "merge_method": "squash",
                        "commit_title": "Update verified public NHL data"})
    prs = fetch("/pulls?state=open&per_page=100")
    if len(prs) >= 100:
        raise SystemExit("Incomplete open PR list; refusing review")
    for branch in POLICIES:
        matches = [p for p in prs if p.get("head", {}).get("ref") == branch]
        if len(matches) != 1:
            print(branch, "no unique PR")
            continue
        number = matches[0]["number"]
        status = review_one(fetch, lambda sha, path: read_json(sha, path, token),
                            number, branch, lambda: dt.datetime.now(dt.timezone.utc), write)
        print(number, branch, status)
        # One merge per invocation; the next candidate needs a new baseline.
        if status == "merged":
            break

if __name__ == "__main__":
    main()
