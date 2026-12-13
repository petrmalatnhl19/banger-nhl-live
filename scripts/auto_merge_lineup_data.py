#!/usr/bin/env python3
"""Conservative auto-merge of allowlisted lineup or official goalie data."""
import base64
import datetime as dt
import json
import os
import sys
import time
import urllib.error
import urllib.request

if __package__:
    from .audit_official_final_goalies import validate_publication as validate_official
    from .validate_goalie_display_refresh import timestamp, validate
else:
    from audit_official_final_goalies import validate_publication as validate_official
    from validate_goalie_display_refresh import timestamp, validate

REPO = "petrmalatnhl19/banger-nhl-live"
BRANCH = "automation/refresh-nhl-lineups"
TITLE = "Automated NHL projected lineups refresh"
OFFICIAL_BRANCH = "automation/official-final-goalie-audit"
OFFICIAL_TITLE = "Refresh verified official NHL final goalies"
OFFICIAL_FILE = "diagnostics/official-final-goalies.json"
REQUIRED = {"frontend-smoke", "browser-smoke"}
ALLOWED = {
    "nhl_news.json", "lineups.json", "lineups_archive.json", "nhl_rosters.json",
    "lineups_coverage.json", "starting_goalies.json", "nhl_goalies.json",
    "rotowire_goalies.json", "rotowire_goalies_diagnostic.json",
    "lineups_changes.json", "lineups_source_diagnostics.json",
    "lineups_discovery_diagnostics.json", "lineup_free_sources_probe.json",
    "lineup_source_usage_report.json", "lineup_core_report.json",
    "lineup_rejections_report.json", "lineup_recovery_plan.json",
    "ottawa_game_roster_diagnostic.json", "dallas_game_roster_diagnostic.json",
    "utah_game_roster_diagnostic.json", "detroit_game_roster_diagnostic.json",
    "lineup_identity_audit.json", "tampa_source_excerpt.json",
}

def eligible(pr, files, checks, official=False):
    branch, title = (OFFICIAL_BRANCH, OFFICIAL_TITLE) if official else (BRANCH, TITLE)
    allowed = {OFFICIAL_FILE} if official else ALLOWED
    if pr.get("state") != "open" or pr.get("draft") or pr.get("title") != title:
        return False, "not an open expected data PR"
    if pr.get("head", {}).get("ref") != branch or pr.get("base", {}).get("ref") != "main":
        return False, "unexpected source or target branch"
    if pr.get("head", {}).get("repo", {}).get("full_name") != REPO:
        return False, "unexpected head repository"
    if pr.get("mergeable") is not True:
        return False, "GitHub reports merge conflict or has not calculated mergeability"
    names = [f.get("filename") for f in files]
    if not names or len(names) != pr.get("changed_files") or any(n not in allowed for n in names):
        return False, "changed files outside approved JSON allowlist"
    if any(f.get("status") not in ("modified", "added") for f in files):
        return False, "unexpected file deletion or rename"
    good = {c["name"] for c in checks if c.get("status") == "completed" and c.get("conclusion") == "success" and c.get("app", {}).get("slug") == "github-actions"}
    if not REQUIRED.issubset(good):
        return False, "mandatory CI checks not all successful"
    if any(c.get("conclusion") in ("failure", "cancelled", "timed_out", "action_required") for c in checks):
        return False, "a CI check failed"
    return True, "all guards passed"

def api(path, token, method="GET", payload=None):
    url = "https://api.github.com/repos/" + REPO + path
    data = None if payload is None else json.dumps(payload).encode()
    request = urllib.request.Request(url, data=data, method=method, headers={
        "Authorization": "Bearer " + token,
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "banger-lineups-safe-auto-merge",
        "Content-Type": "application/json",
    })
    with urllib.request.urlopen(request, timeout=25) as response:
        return json.load(response)

def wait_for_mergeability(fetch, number, attempts=8, delay=3, sleep=time.sleep):
    """Poll only while GitHub has not calculated mergeability; never bypass conflicts."""
    for attempt in range(attempts):
        pr = fetch(f"/pulls/{number}")
        if pr.get("mergeable") is not None:
            return pr
        if attempt < attempts - 1:
            sleep(delay)
    return pr


def freshness(feed, now):
    try:
        updated = dt.datetime.fromisoformat(feed["updatedAt"].replace("Z", "+00:00"))
    except (KeyError, ValueError, TypeError, AttributeError):
        return False, "invalid_timestamp", None
    if updated.tzinfo is None:
        return False, "missing_timezone", None
    age = (now - updated).total_seconds()
    if age < -300:
        return False, "future_dated", age
    if age > 3 * 3600:
        return False, "stale", age
    if not feed.get("games"):
        return False, "empty", age
    return True, "fresh", age


def snapshot(name, sha, token):
    blob = api(f"/contents/{name}?ref={sha}", token)
    return json.loads(base64.b64decode(blob["content"]))


def validate_goalie_publication(sha, base, now, token):
    feed = snapshot("rotowire_goalies.json", sha, token)
    fresh, reason, age = freshness(feed, now)
    if not fresh:
        return False, reason, age
    diagnostic = snapshot("rotowire_goalies_diagnostic.json", sha, token)
    previous = snapshot("rotowire_goalies.json", base, token)
    # The source check must precede the export. An older or equal bundle may
    # never replace main even if it is still within the review freshness limit.
    validate(feed, diagnostic, previous, now, max_check_age=dt.timedelta(hours=3))
    starters = snapshot("starting_goalies.json", sha, token)
    previous_starters = snapshot("starting_goalies.json", base, token)
    if starters != previous_starters and not timestamp(previous_starters["updatedAt"]) < timestamp(starters["updatedAt"]) <= now:
        raise ValueError("non-monotonic or future starting goalie export")
    if type(starters.get("teams")) is not dict or type(starters.get("conflicts")) is not list:
        raise ValueError("starting goalie source unavailable or invalid")
    return True, reason, age


def main(official=False):
    branch = OFFICIAL_BRANCH if official else BRANCH
    read_token = os.environ["GITHUB_TOKEN"]
    write_token = os.environ["LINEUPS_PR_TOKEN"]
    prs = api("/pulls?state=open&per_page=100", read_token)
    matches = [p for p in prs if p.get("head", {}).get("ref") == branch and p.get("base", {}).get("ref") == "main"]
    if len(matches) != 1:
        print("No unique generated data PR; skipping")
        return
    number = matches[0]["number"]
    pr = wait_for_mergeability(lambda path: api(path, read_token), number)
    # GitHub can report mergeable_state=unstable for pending checks even when
    # mergeable=True. Check the required checks explicitly below instead.
    sha = pr["head"]["sha"]
    files = api(f"/pulls/{number}/files?per_page=100", read_token)
    checks = api(f"/commits/{sha}/check-runs?per_page=100", read_token)["check_runs"]
    ok, reason = eligible(pr, files, checks, official)
    if not ok:
        print("Not merging PR", number, ":", reason)
        return
    base = api("/branches/main", read_token)["commit"]["sha"]
    comparison = api(f"/compare/{base}...{sha}", read_token)
    if comparison.get("status") != "ahead" or comparison.get("behind_by") != 0:
        print("Not merging PR", number, ": candidate not based on current main")
        return
    # Validate actual generated JSON, not just GitHub's green build.
    for file in files:
        name = file["filename"]
        raw_url = "https://raw.githubusercontent.com/" + REPO + "/" + sha + "/" + name
        req = urllib.request.Request(raw_url, headers={"Authorization": "Bearer " + read_token})
        with urllib.request.urlopen(req, timeout=25) as response:
            json.load(response)
    now = dt.datetime.now(dt.timezone.utc)
    if official:
        validate_official(snapshot(OFFICIAL_FILE, sha, read_token),
                          snapshot(OFFICIAL_FILE, base, read_token), now)
    else:
        fresh, reason, age = validate_goalie_publication(sha, base, now, read_token)
        print(json.dumps({"pr": number, "head": sha, "base": base,
                          "checkedAt": now.isoformat(), "ageSeconds": age, "freshness": reason}))
        if not fresh:
            return
    if api("/branches/main", read_token)["commit"]["sha"] != base:
        print("Main changed during data validation; the next review will retry.")
        return
    # GitHub rechecks the exact expected head SHA; branch protection still applies.
    result = api(f"/pulls/{number}/merge", write_token, "PUT", {
        "commit_title": OFFICIAL_TITLE if official else "Update verified NHL lineup data",
        "merge_method": "squash",
        "sha": sha,
    })
    if result.get("merged") is not True:
        raise ValueError(f"GitHub did not merge PR {number}")
    print("Merged verified data PR", number, ":", result["sha"])

if __name__ == "__main__":
    try:
        if sys.argv[1:] not in ([], ["--official-final"]):
            raise ValueError("unexpected publication arguments")
        main(official=bool(sys.argv[1:]))
    except (KeyError, ValueError, urllib.error.HTTPError, urllib.error.URLError) as error:
        print("Auto-merge blocked:", str(error), file=sys.stderr)
        sys.exit(1)
