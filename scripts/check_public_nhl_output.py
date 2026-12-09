"""Read-only pre-publication check for public NHL collector output.

Validate every modified/untracked file against the immutable checkout HEAD.
Never stages files, commits, opens a PR, or writes to a remote.
"""
import argparse
import datetime as dt
import json
from pathlib import Path
import re
import subprocess

from scripts.public_nhl_merge_policy import valid_public_file
from scripts.historical_special_publication import PATH as HISTORICAL_PATH
from scripts.public_nhl_metadata import META_BY_SOURCE, valid_metadata, verify_metadata

REQUIRED_PATHS = {"basic": "data/nhl.json", "season": "data/player-stats.json", "historical": HISTORICAL_PATH}

def allowed_path(mode, path):
    return path in (REQUIRED_PATHS.get(mode), META_BY_SOURCE.get(REQUIRED_PATHS.get(mode))) or (
        mode == "basic" and re.fullmatch(r"data/games/[0-9]{10}\.json", path) is not None
    )

def parse_changes(raw):
    """Fail closed on staged changes, deletes, renames, and unexpected statuses."""
    changes = {}
    for entry in raw.split("\0"):
        if not entry:
            continue
        if entry[:3] not in (" M ", "?? "):
            raise ValueError("Unexpected working-tree status: " + repr(entry[:3]))
        path = entry[3:]
        if not path or path in changes:
            raise ValueError("Invalid change listing")
        changes[path] = entry[:2] == "??"
    return changes

def validate_changes(mode, changes, read_candidate, read_baseline, now, read_blob_sha=None):
    if mode not in REQUIRED_PATHS:
        raise ValueError("Unknown publication mode")
    required = REQUIRED_PATHS[mode]
    if required not in changes:
        raise ValueError("Missing updated snapshot: " + required)
    if any(not allowed_path(mode, path) for path in changes):
        raise ValueError("Unexpected output paths")
    if changes[required] and mode != "historical":
        raise ValueError("Missing committed snapshot baseline")
    age = 1800 if mode == "basic" else 7200
    metadata = META_BY_SOURCE[required]
    if metadata in changes:
        if read_blob_sha is None or not valid_metadata(read_candidate(metadata), required,
                read_candidate(required), read_blob_sha(required)):
            raise ValueError("Rejected paired metadata: " + metadata)
        read_baseline(metadata, changes[metadata])  # verify actual baseline existence
    for path, added in sorted(changes.items()):
        if path == metadata:
            continue
        baseline = read_baseline(path, added)
        candidate = read_candidate(path)
        if not valid_public_file(path, candidate, baseline, now, age, added=added):
            raise ValueError("Rejected public data: " + path)
    return len(changes)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=tuple(REQUIRED_PATHS))
    args = parser.parse_args()
    root = Path(subprocess.check_output(["git", "rev-parse", "--show-toplevel"], text=True).strip())
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
    raw = subprocess.check_output(["git", "status", "--porcelain=v1", "-z", "--untracked-files=all"], cwd=root).decode("utf-8")
    changes = parse_changes(raw)
    def candidate(path):
        target = root / path
        if target.is_symlink() or not target.is_file() or root not in target.resolve().parents:
            raise ValueError("Unexpected output file type: " + path)
        return json.loads(target.read_text(encoding="utf-8"))
    def baseline(path, added):
        result = subprocess.run(["git", "show", head + ":" + path], cwd=root, capture_output=True)
        if result.returncode:
            if added:
                # Verify absence in the pinned tree independently of git show failure.
                entries = subprocess.check_output(["git", "ls-tree", "-z", head, "--", path], cwd=root)
                if not entries:
                    return None
            raise ValueError("Could not read committed baseline: " + path)
        return json.loads(result.stdout)
    metadata = META_BY_SOURCE[REQUIRED_PATHS[args.mode]]
    if metadata not in changes:
        raise ValueError("Missing updated paired metadata: " + metadata)
    verify_metadata(root.resolve(), args.mode)
    def blob_sha(path):
        return subprocess.check_output(["git", "hash-object", "--", path], cwd=root, text=True).strip()
    count = validate_changes(args.mode, changes, candidate, baseline, dt.datetime.now(dt.timezone.utc), blob_sha)
    current = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
    if current != head:
        raise ValueError("Checkout HEAD changed during validation")
    print(f"PUBLIC NHL OUTPUT PASS: {args.mode}; {count} files; baseline {head}")

if __name__ == "__main__":
    main()
