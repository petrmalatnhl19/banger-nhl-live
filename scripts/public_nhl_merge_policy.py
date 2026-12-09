"""Fail-closed eligibility policy for public NHL data-only pull requests."""
import re
from scripts.auto_merge_lineup_data import REPO, REQUIRED

POLICIES = {
    "automation/refresh-public-nhl-basic": "Automated public NHL basic data refresh",
    "automation/refresh-public-nhl-season": "Automated public NHL season statistics refresh",
}

def eligible(pr, files, checks):
    head = pr.get("head", {})
    branch = head.get("ref")
    if branch not in POLICIES or pr.get("title") != POLICIES[branch]:
        return False
    if pr.get("state") != "open" or pr.get("draft") or pr.get("mergeable") is not True:
        return False
    if head.get("repo", {}).get("full_name") != REPO or pr.get("base", {}).get("ref") != "main":
        return False
    names = [f.get("filename", "") for f in files]
    if not names or len(names) != pr.get("changed_files") or len(set(names)) != len(names):
        return False
    if any(f.get("status") not in ("added", "modified") for f in files):
        return False
    if branch.endswith("-season"):
        if names != ["data/player-stats.json"]:
            return False
    elif any(n != "data/nhl.json" and not re.fullmatch(r"data/games/[0-9]{10}\.json", n) for n in names):
        return False
    good = {c.get("name") for c in checks if c.get("status") == "completed"
            and c.get("conclusion") == "success" and c.get("app", {}).get("slug") == "github-actions"}
    if not REQUIRED.issubset(good):
        return False
    return all(c.get("status") == "completed" and c.get("conclusion") in ("success", "skipped", "neutral") for c in checks)

def fresh_snapshot(candidate, baseline, now, max_age_seconds):
    """Require timezone-aware, strictly newer snapshots within the freshness window."""
    from datetime import datetime
    def stamp(record):
        value = datetime.fromisoformat(record["updatedAt"].replace("Z", "+00:00"))
        if value.tzinfo is None:
            raise ValueError("missing timezone")
        return value
    try:
        current = stamp(candidate)
        previous = stamp(baseline)
        age = (now - current).total_seconds()
        return current > previous and -120 <= age <= max_age_seconds
    except (KeyError, ValueError, TypeError, AttributeError):
        return False
