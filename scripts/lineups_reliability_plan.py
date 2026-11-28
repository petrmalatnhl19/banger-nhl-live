"""Offline planner. Input is an externally collected, trusted evidence snapshot.
No network, credentials, merge, or dispatch operations are implemented here.
"""
import argparse
import json
from datetime import datetime, timezone
from pathlib import Path
from scripts.lineups_reliability import backup_decision, merge_candidate

def plan(evidence, now):
    runs=evidence["runs"]
    if runs.get("complete") is not True or not runs.get("last_success"):
        backup="unknown"
    else:
        backup=backup_decision(runs["last_success"], bool(runs["active_or_queued"]), now)
    eligible=merge_candidate(evidence["pr"],evidence["paths"],evidence["checks"],evidence["policy"],evidence["head"],evidence["base"])
    return {"mode":"observe_only","backup":backup,"merge_candidate":eligible,"actions_executed":0}

def main():
    p=argparse.ArgumentParser()
    p.add_argument("evidence",type=Path)
    args=p.parse_args()
    print(json.dumps(plan(json.loads(args.evidence.read_text()),datetime.now(timezone.utc))))
if __name__=="__main__":
    main()
