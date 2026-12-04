#!/usr/bin/env python3
"""CORE 4.3: optional authenticated starter feed ingestion.

Requires CORE43_STARTER_FEED_URL and CORE43_STARTER_FEED_TOKEN secrets.
Feed contract: JSON {"reports":[{"gameId":123,"teamCode":"DAL",
"goalieId":"8479979","status":"confirmed",
"confirmationBasis":"explicit_pregame_report",
"sourceName":"...","sourceUrl":"https://...",
"sourcePublishedAt":"2026-11-07T12:00:00Z"}]}.
Never infer starter from projected/expected/box score or missing source timestamp.
"""
import datetime as dt
import json
import os
import re
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

if __package__:
    from .core43_article_provenance import article_metadata
else:
    from core43_article_provenance import article_metadata

def stamp(value):
    if not isinstance(value,str) or not value.endswith("Z"):
        raise ValueError("Timestamp must be UTC ISO 8601 with Z")
    return dt.datetime.fromisoformat(value.replace("Z","+00:00"))

def valid_nhl_goalie_id(value):
    """Accept only a numeric NHL player ID; never coerce missing values."""
    return isinstance(value, (str, int)) and not isinstance(value, bool) and bool(re.fullmatch(r"\d+", str(value)))


def fetch_schedule_snapshots(sb, key, *, page_size=500, max_rows=50000, opener=urllib.request.urlopen):
    """Read the complete schedule snapshot history or fail closed."""
    schedule=[]
    for offset in range(0, max_rows, page_size):
        endpoint=(sb+"/rest/v1/nhl_core43_schedule_snapshots"
                  "?select=game_id,away_team,home_team,kickoff_at"
                  "&order=fetched_at.desc&limit="+str(page_size)+"&offset="+str(offset))
        request=urllib.request.Request(endpoint,headers={"apikey":key,"Authorization":"Bearer "+key})
        with opener(request,timeout=25) as response:
            page=json.load(response)
        if not isinstance(page,list) or len(page)>page_size:
            raise ValueError("Invalid schedule snapshot page")
        schedule.extend(page)
        if len(page)<page_size:
            return schedule
    raise RuntimeError("Schedule snapshot pagination cap reached; refusing incomplete evidence validation")


def reject_conflicting_starters(rows):
    """Fail closed for game/team pairs with contradictory confirmed goalie IDs."""
    identities={}
    for row in rows:
        pair=(row["game_id"], row["team_code"])
        identities.setdefault(pair,set()).add(row["goalie_id"])
    conflicts={pair for pair, ids in identities.items() if len(ids)>1}
    return [row for row in rows if (row["game_id"],row["team_code"]) not in conflicts], conflicts


def diagnose_batch(rows):
    """Describe validated candidates, not database inserts or proof of a change.

    The uniqueness key matches both writers. Differently timed goalie identities
    may be a genuine change, but never relax the existing conflict rejection.
    """
    pairs = {}
    keys = {}
    for row in rows:
        pair = (row["game_id"], row["team_code"])
        published = row["source_published_at"]
        key = (*pair, row["goalie_id"], row["source_url"], published)
        keys.setdefault(key, []).append(row)
        pairs.setdefault(pair, {}).setdefault(row["goalie_id"], set()).add(published)
    conflicting = [identities for identities in pairs.values() if len(identities) > 1]
    simultaneous = sum(any(times & other for i, times in enumerate(ids.values())
                           for other in list(ids.values())[i+1:]) for ids in conflicting)
    return {
        "validated_candidates": len(rows),
        "repeated_keys": sum(len(group)-1 for group in keys.values()),
        "same_key_payload_disagreements": sum(len({(r["source_name"], r["article_text"]) for r in group}) > 1 for group in keys.values()),
        "conflicting_pairs": len(conflicting),
        "same_publication_time_conflicting_pairs": simultaneous,
        "possible_change_unverified_pairs": len(conflicting)-simultaneous,
    }


def distinct_evidence(rows):
    """Keep first clocks for exact repeats; reject ambiguous same-key payloads."""
    groups = {}
    for row in rows:
        key = tuple(row[k] for k in ("game_id", "team_code", "goalie_id", "source_url", "source_published_at"))
        groups.setdefault(key, []).append(row)
    accepted = []
    rejected = 0
    for group in groups.values():
        if len({(r["source_name"], r["article_text"], r["source_snapshot_at"]) for r in group}) != 1:
            rejected += 1
        else:
            accepted.append(group[0])
    return accepted, rejected


def dispatch_receipt_identity():
    attempt = os.environ.get("CORE43_FAILOVER_ATTEMPT_ID", "")
    if not attempt:
        return
    run_id = os.environ.get("GITHUB_RUN_ID", "")
    run_attempt = os.environ.get("GITHUB_RUN_ATTEMPT", "")
    if not all(re.fullmatch(r"[0-9]{1,20}", value) for value in (attempt, run_id, run_attempt)):
        raise ValueError("Invalid dispatch receipt identity")
    if os.environ.get("GITHUB_EVENT_NAME") != "workflow_dispatch" or os.environ.get("GITHUB_REF") != "refs/heads/main":
        raise ValueError("Unexpected dispatch receipt context")
    return attempt, run_id, run_attempt


def write_dispatch_receipt(outcome, count):
    identity = dispatch_receipt_identity()
    if identity is None:
        return
    if type(count) is not int or not ((outcome == "no_valid_reports" and count == 0) or (outcome == "submission_acknowledged" and count > 0)):
        raise ValueError("Invalid dispatch receipt outcome")
    attempt, run_id, run_attempt = identity
    receipt = {"version": 1, "attempt_id": attempt, "run_id": run_id,
               "run_attempt": run_attempt, "event": "workflow_dispatch",
               "ref": "refs/heads/main", "completed_ms": int(dt.datetime.now(dt.timezone.utc).timestamp()*1000),
               "validated_count": count, "outcome": outcome, "inserted_count": None}
    Path("core43-dispatch-receipt.json").write_text(json.dumps(receipt), encoding="utf-8")


def write_regular_receipt(outcome, count):
    if os.environ.get("CORE43_REGULAR_RECEIPT") != "1":
        return
    if dispatch_receipt_identity() is not None:
        return
    event = os.environ.get("GITHUB_EVENT_NAME", "")
    run_id = os.environ.get("GITHUB_RUN_ID", "")
    attempt = os.environ.get("GITHUB_RUN_ATTEMPT", "")
    if event not in ("schedule", "push", "workflow_dispatch") or os.environ.get("GITHUB_REF") != "refs/heads/main":
        raise ValueError("Invalid regular receipt context")
    if not all(re.fullmatch(r"[1-9][0-9]{0,19}", value) for value in (run_id, attempt)):
        raise ValueError("Invalid regular receipt identity")
    if type(count) is not int or not ((outcome == "no_valid_reports" and count == 0) or (outcome == "submission_acknowledged" and count > 0)):
        raise ValueError("Invalid regular receipt outcome")
    receipt = {"version": 1, "attempt_id": None, "run_id": run_id, "run_attempt": attempt,
               "event": event, "ref": "refs/heads/main", "completed_ms": int(dt.datetime.now(dt.timezone.utc).timestamp()*1000),
               "validated_count": count, "outcome": outcome, "inserted_count": None}
    Path("core43-regular-receipt.json").write_text(json.dumps(receipt), encoding="utf-8")


def main():
    # Reject invalid correlation before any external read or write.
    dispatch_receipt_identity()
    url=os.environ.get("CORE43_STARTER_FEED_URL","").strip()
    token=os.environ.get("CORE43_STARTER_FEED_TOKEN","").strip()
    sb=os.environ.get("SUPABASE_URL","").strip().rstrip("/")
    key=os.environ.get("SUPABASE_SERVICE_ROLE_KEY","").strip()
    use_remote = bool(url and token)
    if bool(url) != bool(token):
        print("::warning title=CORE 4.3 partial feed config::URL and token must both be set; trying local verified reports instead")
    if not sb or not key:
        raise RuntimeError("Missing Supabase service configuration")
    for value in ((url,sb) if use_remote else (sb,)):
        p=urlsplit(value)
        if p.scheme!="https" or not p.hostname or p.username or p.password or p.fragment:
            raise ValueError("Invalid secure endpoint")
    if not urlsplit(sb).hostname.endswith(".supabase.co"):
        raise ValueError("Unexpected Supabase host")
    started=dt.datetime.now(dt.timezone.utc)
    if use_remote:
        req=urllib.request.Request(url,headers={"Authorization":"Bearer "+token,"Accept":"application/json"})
        with urllib.request.urlopen(req,timeout=25) as response:
            feed=json.load(response)
    else:
        local=Path("rotowire_goalies.json")
        raw=json.loads(local.read_text(encoding="utf-8"))
        snapshot=dt.datetime.fromisoformat(str(raw.get("updatedAt","")).replace("Z","+00:00"))
        if snapshot.tzinfo is None or snapshot > started+dt.timedelta(minutes=2) or snapshot < started-dt.timedelta(hours=2):
            raise ValueError("Native RotoWire snapshot is stale or invalid; refusing starter evidence ingestion")
        reports=[]
        for item in raw.get("games",[]):
            if item.get("status")!="confirmed":
                continue
            # A source snapshot time is NOT the publication time of an individual confirmation.
            # Never substitute updatedAt or checkedAt for sourcePublishedAt.
            if (item.get("confirmationBasis")!="explicit_pregame_report"
                    or not article_metadata(item)):
                continue
            reports.append({"gameId":item.get("gameId"),"teamCode":item.get("team"),
                "goalieId":item.get("goalieId"),"status":"confirmed",
                "confirmationBasis":"explicit_pregame_report",
                "sourceName":"RotoWire","sourceUrl":item.get("source"),
                "confirmationEvidence":item["confirmationEvidence"],
                "sourcePublishedAt":item.get("sourcePublishedAt")})
        feed={"reports":reports}
        print(f"Native RotoWire bridge: {len(reports)} explicitly timestamped confirmed reports; source snapshot timestamps alone are insufficient")
    observed=dt.datetime.now(dt.timezone.utc)
    if not isinstance(feed,dict) or not isinstance(feed.get("reports"),list):
        raise ValueError("Invalid feed format")
    if len(feed["reports"])>500:
        raise ValueError("Oversized feed")
    schedule=fetch_schedule_snapshots(sb, key)
    games={}
    ambiguous=set()
    for row in schedule:
        game_id=row["game_id"]
        previous=games.get(game_id)
        if previous and any(previous[field]!=row[field] for field in ("kickoff_at","away_team","home_team")):
            ambiguous.add(game_id)
        else:
            games.setdefault(game_id,row)
    valid=[]
    for r in feed["reports"]:
        if not isinstance(r,dict):
            continue
        g=games.get(r.get("gameId"))
        if not g or r.get("gameId") in ambiguous or r.get("teamCode") not in (g["away_team"],g["home_team"]):
            continue
        if r.get("status")!="confirmed" or r.get("confirmationBasis")!="explicit_pregame_report":
            continue
        if not valid_nhl_goalie_id(r.get("goalieId")):
            continue
        source=r.get("sourceUrl","")
        name=r.get("sourceName","")
        if not isinstance(source,str) or urlsplit(source).scheme!="https" or not urlsplit(source).hostname or not isinstance(name,str) or len(name.strip())<3:
            continue
        try:
            published=stamp(r.get("sourcePublishedAt"))
            kickoff=dt.datetime.fromisoformat(g["kickoff_at"].replace("Z","+00:00"))
        except (ValueError,TypeError):
            continue
        text = r.get("confirmationEvidence")
        if not isinstance(text, str) or not text.strip():
            continue
        if not published<=observed<kickoff or (not use_remote and not published<=snapshot<=observed):
            continue
        verified = dt.datetime.now(dt.timezone.utc)
        if verified >= kickoff:
            continue
        valid.append({"game_id":r["gameId"],"team_code":r["teamCode"],"goalie_id":str(r["goalieId"]),"evidence_status":"confirmed","source_name":name,"source_url":source,"source_published_at":published.isoformat(),"article_text":text, "source_snapshot_at":None if use_remote else snapshot.isoformat(),
            "observed_at":observed.isoformat(), "verified_at":verified.isoformat()})
    print("Starter candidate diagnostics: " + json.dumps(diagnose_batch(valid), sort_keys=True))
    valid, conflicts = reject_conflicting_starters(valid)
    if conflicts:
        print(f"::warning title=CORE 4.3 conflicting starters::Skipped {len(conflicts)} game/team pairs with contradictory confirmed goalie IDs")
    valid, disagreeing_keys = distinct_evidence(valid)
    if disagreeing_keys:
        print(f"::warning title=CORE 4.3 ambiguous evidence::Skipped {disagreeing_keys} keys with differing evidence payloads")
    if ambiguous:
        print(f"Skipped {len(ambiguous)} games with conflicting schedule snapshots")
    if not valid:
        print("::warning title=CORE 4.3 no confirmed starters::No valid explicitly timestamped pregame confirmations; projected or untimestamped reports are never promoted")
        write_dispatch_receipt("no_valid_reports", 0)
        write_regular_receipt("no_valid_reports", 0)
        return
    req=urllib.request.Request(sb+"/rest/v1/nhl_core43_starter_evidence?on_conflict=game_id,team_code,goalie_id,source_url,source_published_at",data=json.dumps(valid).encode(),method="POST",headers={"apikey":key,"Authorization":"Bearer "+key,"Content-Type":"application/json","Prefer":"resolution=ignore-duplicates,return=minimal"})
    with urllib.request.urlopen(req,timeout=30) as response:
        if response.status not in (200,201,204):
            raise RuntimeError("Supabase evidence insert failed")
    print(f"Submitted {len(valid)} timestamped confirmed goalie reports; existing keys ignored by database; inserted count unknown")
    write_dispatch_receipt("submission_acknowledged", len(valid))
    write_regular_receipt("submission_acknowledged", len(valid))

if __name__=="__main__":
    main()
