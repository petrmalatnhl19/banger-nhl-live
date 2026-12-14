#!/usr/bin/env python3
"""Audit provenance of RotoWire starter records without promoting predictions."""
import datetime as dt
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

def audit(data):
    result = {"total": 0, "projected": 0, "confirmed": 0,
              "confirmed_with_nhl_id": 0, "confirmed_with_published_at": 0,
              "eligible_evidence_candidates": 0, "invalid_timestamp": 0,
              "blocked_by_reason": {}}
    now = dt.datetime.now(dt.timezone.utc)
    for row in data.get("games", []):
        result["total"] += 1
        status = row.get("status")
        if status == "projected":
            result["projected"] += 1
        if status != "confirmed":
            reason = "not_confirmed"
            result["blocked_by_reason"][reason] = result["blocked_by_reason"].get(reason, 0) + 1
            continue
        result["confirmed"] += 1
        has_id = bool(re.fullmatch(r"[0-9]+", str(row.get("goalieId") or "")))
        if has_id:
            result["confirmed_with_nhl_id"] += 1
        published = row.get("sourcePublishedAt")
        valid_time = False
        if isinstance(published, str) and published.endswith("Z"):
            try:
                parsed = dt.datetime.fromisoformat(published.replace("Z", "+00:00"))
                valid_time = parsed <= now
            except ValueError:
                pass
        if published and not valid_time:
            result["invalid_timestamp"] += 1
        if valid_time:
            result["confirmed_with_published_at"] += 1
        # One exclusive reason per rejected record; this is a local source audit,
        # not proof that the report passed the downstream schedule/URL checks.
        if not has_id:
            reason = "missing_goalie_id"
        elif not published:
            reason = "missing_source_publication_time"
        elif not valid_time:
            reason = "invalid_or_future_publication_time"
        elif row.get("confirmationBasis") != "explicit_pregame_report":
            reason = "missing_explicit_confirmation_basis"
        elif not isinstance(row.get("gameId"), int) or isinstance(row.get("gameId"), bool):
            reason = "missing_game_id"
        else:
            result["eligible_evidence_candidates"] += 1
            continue
        result["blocked_by_reason"][reason] = result["blocked_by_reason"].get(reason, 0) + 1
    return result

def audit_source_labels(diagnostic, published):
    """Distinguish lack of a source label from a locally downgraded label."""
    counts = {"confirmed_source_labels": 0, "missing_explicit_article": 0,
              "not_retained_by_publisher": 0, "retained_confirmed": 0}
    published_keys = {(row["gameId"], row["team"], row["goalie"]): row
                      for row in published.get("games", [])}
    for row in diagnostic.get("matches", []):
        if row.get("status") != "confirmed":
            continue
        counts["confirmed_source_labels"] += 1
        key = (row["gameId"], row["team"], row["goalie"])
        delivered = published_keys.get(key)
        if not row.get("sourcePublishedAt") or not row.get("confirmationEvidence"):
            counts["missing_explicit_article"] += 1
        elif delivered and delivered.get("status") == "confirmed":
            counts["retained_confirmed"] += 1
        else:
            counts["not_retained_by_publisher"] += 1
    return counts


def confirmation_events(rows):
    events = {}
    for row in rows:
        for attempt in row.get("attempts", []):
            timing = attempt.get("v2Timing")
            if row["status"] == "accepted" and attempt.get("accepted") and attempt.get("goalie") == row.get("resolvedGoalie"):
                reason = timing if timing in ("published_after_v2_cutoff", "observed_after_v2_cutoff") else None
            elif (row["status"] == "rejected" and timing == "observed_by_v2_cutoff"
                  and attempt.get("explicitWordingCandidate")):
                reason = "unrecognized_wording_before_v2_cutoff"
            else:
                reason = None
            if reason:
                key = (row["gameId"], row["team"], reason)
                events.setdefault(key, attempt)
    return events

def main():
    data = json.loads((ROOT / "rotowire_goalies.json").read_text(encoding="utf-8"))
    counts = audit(data)
    events = {}
    diagnostic = ROOT / "rotowire_goalies_diagnostic.json"
    if diagnostic.is_file():
        source = json.loads(diagnostic.read_text(encoding="utf-8"))
        counts["source_labels"] = audit_source_labels(source, data)
        if "confirmationDiagnostics" in source:
            rows = source["confirmationDiagnostics"]
            events = confirmation_events(rows)
            reason_counts = {}
            attempt_counts = {}
            for row in rows:
                if row["status"] != "rejected":
                    continue
                reason = row["reason"]
                reason_counts[reason] = reason_counts.get(reason, 0) + 1
                for reason in {r for attempt in row["attempts"] for r in attempt["reasons"]}:
                    attempt_counts[reason] = attempt_counts.get(reason, 0) + 1
            counts["confirmation_rejection_reasons"] = reason_counts
            counts["confirmation_article_rejection_reasons"] = attempt_counts
    print("CORE 4.3 RotoWire evidence provenance: " + json.dumps(counts, sort_keys=True))
    summary = Path(__import__("os").environ.get("GITHUB_STEP_SUMMARY", ""))
    if summary.is_file():
        with summary.open("a", encoding="utf-8") as out:
            out.write("\n### CORE 4.3 RotoWire evidence coverage\n")
            for key, value in counts.items():
                out.write(f"- {key}: {value}\n")
            if not counts["eligible_evidence_candidates"]:
                out.write("**No eligible verified starter evidence.** A snapshot check time is not a source publication time.\n")
            if counts["total"] and counts["projected"] == counts["total"]:
                out.write("**Projection-only source:** all parsed rows are projected; no confirmed starters can enter CORE 4.3 from this snapshot.\n")
    for (game_id, team, reason), attempt in sorted(events.items()):
        details = f"{game_id} {team} {reason} {attempt['url']}"
        if reason == "unrecognized_wording_before_v2_cutoff":
            print(f"::warning title=CORE 4.3 goalie wording needs review::{details}")
        else:
            print(f"CORE 4.3 goalie confirmation timing: {details}")
    if counts["total"] and counts["projected"] == counts["total"]:
        print("::warning title=CORE 4.3 projection-only RotoWire snapshot::All parsed rows are projected, so this run cannot supply verified pregame starter evidence")
    if counts["confirmed"] and not counts["eligible_evidence_candidates"]:
        print("::warning title=CORE 4.3 evidence gap::Confirmed goalie statuses exist, but no records have all required individual evidence metadata")

if __name__ == "__main__":
    main()
