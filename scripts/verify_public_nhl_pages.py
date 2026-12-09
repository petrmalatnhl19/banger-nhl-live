"""Read-only evidence that GitHub Pages serves the current main public NHL data."""
import datetime as dt
import json
import os
import urllib.parse
import urllib.request
from scripts.auto_merge_lineup_data import api
from scripts.preview_public_nhl_merge import read_json

PAGES = "https://petrmalatnhl19.github.io/banger-nhl-live/"
PATHS = ("data/nhl.json", "data/player-stats.json", "data/historical-special-teams.json")

def read_pages(path, sha):
    # Avoid an old browser/CDN cache; no credentials are sent to Pages.
    query = urllib.parse.urlencode({"verification": sha})
    request = urllib.request.Request(PAGES + path + "?" + query,
                                     headers={"Accept": "application/json", "Cache-Control": "no-cache"})
    with urllib.request.urlopen(request, timeout=20) as response:
        if response.status != 200:
            raise ValueError(f"{path}: HTTP {response.status}")
        return json.load(response)

def verify(fetch, committed, served):
    baseline = fetch("/branches/main")["commit"]["sha"]
    report = {}
    for path in PATHS:
        expected = committed(baseline, path)
        actual = served(path, baseline)
        if expected != actual:
            raise ValueError("Pages does not match pinned main: " + path)
        report[path] = actual.get("updatedAt", actual.get("generatedAt"))
        if path == PATHS[0]:
            snapshot = actual
    games = [g for day in snapshot["scores"].values() for g in day
             if g.get("gameState") in ("OFF", "FINAL")]
    if not games:
        raise ValueError("No completed game available for detail delivery check")
    latest = max(games, key=lambda g: g["startTimeUTC"])
    path = f'data/games/{latest["id"]}.json'
    expected = committed(baseline, path)
    actual = served(path, baseline)
    if expected != actual or actual.get("id") != latest["id"]:
        raise ValueError("Published game detail mismatch: " + path)
    report[path] = actual.get("updatedAt")
    if fetch("/branches/main")["commit"]["sha"] != baseline:
        raise ValueError("Main changed during delivery verification; repeat against a stable baseline")
    return {"main": baseline, "checkedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
            "matched": report}

def main():
    token = os.environ["GITHUB_TOKEN"]
    report = verify(lambda path: api(path, token),
                    lambda sha, path: read_json(sha, path, token), read_pages)
    print("PUBLIC NHL PAGES PASS", json.dumps(report, sort_keys=True))

if __name__ == "__main__":
    main()
