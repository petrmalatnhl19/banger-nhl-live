"""Small, content-addressed metadata for the public NHL scheduler.

The data files remain authoritative. Metadata records the exact Git blob identity
and original data timestamp; it never invents or refreshes a timestamp.
"""
import argparse
import datetime as dt
import json
from pathlib import Path
import re
import subprocess

SOURCES = {
    "basic": ("data/nhl.json", "data/nhl-meta.json", "updatedAt"),
    "season": ("data/player-stats.json", "data/player-stats-meta.json", "updatedAt"),
    "historical": ("data/historical-special-teams.json", "data/historical-special-teams-meta.json", "generatedAt"),
}
META_BY_SOURCE = {path: meta for path, meta, field in SOURCES.values()}
SOURCE_BY_META = {meta: path for path, meta, field in SOURCES.values()}
FIELD_BY_SOURCE = {path: field for path, meta, field in SOURCES.values()}

def record(path, payload, blob_sha):
    if path not in FIELD_BY_SOURCE or not isinstance(blob_sha, str) or re.fullmatch(r"[a-f0-9]{40}", blob_sha) is None:
        raise ValueError("Invalid snapshot identity")
    timestamp = payload[FIELD_BY_SOURCE[path]]
    if not isinstance(timestamp, str) or re.search(r"(Z|[+-]\d\d:\d\d)$", timestamp) is None:
        raise ValueError("Missing timezone")
    parsed = dt.datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        raise ValueError("Missing timezone")
    return {"version": 1, "path": path, "blobSha": blob_sha, "timestamp": timestamp}

def valid_metadata(meta, path, payload, blob_sha):
    try:
        return isinstance(meta, dict) and type(meta.get("version")) is int and meta == record(path, payload, blob_sha)
    except (ValueError, KeyError, TypeError, AttributeError, OverflowError):
        return False

def safe_file(root, path):
    f = root / path
    if f.is_symlink() or not f.is_file() or root not in f.resolve().parents:
        raise ValueError("Unexpected file type: " + path)
    return f

def snapshot_record(root, path):
    f = safe_file(root, path)
    # Use the same Git object identity as publication, respecting Git filters.
    sha = subprocess.check_output(["git", "hash-object", "--", path], cwd=root, text=True).strip()
    return record(path, json.loads(f.read_text(encoding="utf-8")), sha)

def write_metadata(root, mode):
    path, meta, _ = SOURCES[mode]
    result = snapshot_record(root, path)
    destination = root / meta
    if destination.is_symlink() or root not in destination.resolve().parents:
        raise ValueError("Unexpected metadata path")
    temporary = destination.with_suffix(".json.tmp")
    if temporary.exists() or temporary.is_symlink():
        raise ValueError("Unexpected metadata temporary file")
    with temporary.open("x", encoding="utf-8") as file:
        file.write(json.dumps(result, separators=(",", ":")) + "\n")
    temporary.replace(destination)
    return result

def verify_metadata(root, mode):
    path, meta, _ = SOURCES[mode]
    value = json.loads(safe_file(root, meta).read_text(encoding="utf-8"))
    expected = snapshot_record(root, path)
    if not valid_metadata(value, path, {FIELD_BY_SOURCE[path]: expected["timestamp"]}, expected["blobSha"]):
        raise ValueError("Metadata mismatch: " + meta)
    return expected

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("write", "verify"))
    parser.add_argument("mode", choices=(*SOURCES, "all"))
    args = parser.parse_args()
    root = Path(subprocess.check_output(["git", "rev-parse", "--show-toplevel"], text=True).strip()).resolve()
    if args.command == "write" and args.mode == "all":
        parser.error("write requires one collector mode")
    modes = SOURCES if args.mode == "all" else (args.mode,)
    for mode in modes:
        result = write_metadata(root, mode) if args.command == "write" else verify_metadata(root, mode)
        print("PUBLIC NHL METADATA", args.command, mode, result["blobSha"], result["timestamp"])

if __name__ == "__main__":
    main()
