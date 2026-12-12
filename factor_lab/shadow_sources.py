"""Bounded public input reads for the isolated CORE 4.3 research collector."""

from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo
import os

from .advanced_team_research import moneypuck_rows
from .local_archive import canonical
from .multifactor_research import FINAL, START_LAG, XG_LAG, load_schedule
from .planner import digest, iso, utc

NHL = "https://api-web.nhle.com/v1/"
MONEYPUCK = "https://moneypuck.com/moneypuck/playerData/careers/gameByGame/all_teams.csv"
MAX_SOURCE_AGE = timedelta(hours=26)


def get(url, maximum):
    if not (url.startswith(NHL) or url==MONEYPUCK):
        raise ValueError("source_not_allowed")
    with urlopen(Request(url,headers={"User-Agent":"BangerNHLResearch/1.0"}),timeout=30) as response:
        if response.geturl()!=url:
            raise ValueError("unexpected_source_redirect")
        content=response.read(maximum+1)
    if len(content)>maximum:
        raise ValueError("source_too_large")
    return content,dict(url=url,observed_at=iso(datetime.now(timezone.utc)),sha256=sha256(content).hexdigest())


def public_day(now):
    return now.astimezone(ZoneInfo("America/New_York")).date()


def schedule_receipt(day):
    raw, receipt=get(f"{NHL}schedule/{day}",2_000_000)
    return json.loads(raw),receipt


def write_once(path, row):
    """Atomic no-replace publish, shared by retries and concurrent workers."""
    path.parent.mkdir(parents=True,exist_ok=True)
    if path.exists():
        return False
    with NamedTemporaryFile(dir=path.parent) as stage:
        stage.write((canonical(row)+"\n").encode())
        stage.flush()
        os.fsync(stage.fileno())
        try:
            os.link(stage.name,path)
        except FileExistsError:
            return False
    return True


def envelope(row):
    return dict(payload=row,sha256=digest(row))


def read_record(path):
    record=json.loads(path.read_bytes())
    if digest(record["payload"])!=record["sha256"]:
        raise ValueError("research_record_checksum_mismatch")
    return record["payload"]


def refresh(root):
    today=public_day(datetime.now(timezone.utc))
    destination=root/"cache"/f"{today}.json"
    if destination.exists():
        read_record(destination)
        return "already_cached"
    # Claim the costly public export once per day across concurrent workers.
    # The operating system releases the claim if the process exits.
    lock=root/"cache"/".refresh.lock"
    lock.parent.mkdir(parents=True,exist_ok=True)
    import fcntl
    with lock.open("a") as guard:
        try:
            fcntl.flock(guard,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:
            return "refresh_in_progress"
        if destination.exists():
            read_record(destination)
            return "already_cached"
        return refresh_locked(destination,today)


def refresh_locked(destination,today):
    current,_=schedule_receipt(today)
    start=date.fromisoformat(current["regularSeasonStartDate"])
    if not 0<=(today-start).days<=240:
        raise ValueError("unsupported_current_season_range")
    windows=range(0,(today-start).days+1,7)
    from tempfile import TemporaryDirectory
    with TemporaryDirectory() as tmp:
        receipts,paths,game_receipt_index=[],[],{}
        for n in windows:
            data,receipt=schedule_receipt(start+timedelta(days=n))
            path=Path(tmp)/f"{n}.json"
            path.write_text(canonical(data),encoding="utf-8")
            paths.append(path)
            receipts.append(receipt)
            for slate in data["gameWeek"]:
                for fixture in slate["games"]:
                    if fixture["gameState"] in FINAL:
                        game_receipt_index[str(fixture["id"])]=len(receipts)-1
        days,games=load_schedule(paths)
        if not {start+timedelta(days=n) for n in range((today-start).days+1)}<=days:
            raise ValueError("incomplete_live_schedule_history")
        raw,receipt=get(MONEYPUCK,175_000_000)
        csv=Path(tmp)/"moneypuck.csv"
        csv.write_bytes(raw)
        del raw
        stats=moneypuck_rows(csv,games)
    data=dict(source_kind="public_network_batch_v1",season=start.year,first_day=str(start),through=str(today),
              days=sorted(str(x) for x in days),games=[dict(g,day=str(g["day"]),start=iso(g["start"])) for g in games],
              money_puck=[[i,t,list(v)] for (i,t),v in sorted(stats.items())],
              receipts=dict(nhl=receipts,moneypuck=receipt),official_final_receipt_index=game_receipt_index)
    write_once(destination,envelope(data))
    return "cached"


def goalie_timeline(root, game_ids, snapshot_at):
    """Report observed final-state receipts; never invent completion times."""
    reference=utc(snapshot_at)
    pending=set(str(i) for i in game_ids)
    matched={}
    for path in sorted((root/"cache").glob("*.json")):
        data=read_record(path)
        for key in pending & data["official_final_receipt_index"].keys():
            receipt=data["receipts"]["nhl"][data["official_final_receipt_index"][key]]
            if utc(receipt["observed_at"])<=reference:
                if key not in matched or utc(receipt["observed_at"])<utc(matched[key]["observed_at"]):
                    matched[key]=receipt
    return dict(snapshot_at=snapshot_at,required_n=len(pending),observed_before_snapshot=matched,
                missing_game_ids=sorted(pending-matched.keys()),manifest_issued=False)


def extract_features(cache,target,cutoff):
    """Compute only on eligible prior finals from official sources."""
    now=utc(cutoff)
    receipts=[*cache["receipts"]["nhl"],cache["receipts"]["moneypuck"]]
    if (cache.get("source_kind")!="public_network_batch_v1"
            or any(not timedelta(0)<=now-utc(r["observed_at"])<=MAX_SOURCE_AGE for r in receipts)):
        raise ValueError("missing_late_or_stale_feature_receipt")
    if target["id"]//10**6!=cache["season"] or target["neutral"] is not False:
        raise ValueError("unsupported_season_or_venue")
    if not all(str(target["day"]-timedelta(days=i)) in cache["days"] for i in range(1,15)):
        raise ValueError("incomplete_preceding_schedule_days")
    ratings,history={},{}
    stats={(i,t):v for i,t,v in cache["money_puck"]}
    for g in sorted(cache["games"],key=lambda x:(utc(x["start"]),x["id"])):
        start=utc(g["start"])
        if g["id"]==target["id"] and (g["status"] in FINAL or g["hg"] is not None or g["ag"] is not None):
            raise ValueError("target_outcome_in_feature_source")
        is_prior_date=date.fromisoformat(g["day"])<target["day"]
        intersects=bool({g["home"],g["away"]}&{target["home"],target["away"]})
        if is_prior_date and intersects and g["status"] not in FINAL:
            raise ValueError("unresolved_prior_team_game")
        if start+START_LAG>now or g["status"] not in FINAL:
            continue
        if not all(type(g[k]) is int and g[k]>=0 for k in ("hg","ag")):
            raise ValueError("invalid_prior_score")
        h,a=g["home"],g["away"]
        rh,ra=ratings.get(h,1500.),ratings.get(a,1500.)
        chance=1/(1+10**((ra-rh-(35 if g["neutral"] is False else 0))/400))
        shift=20*((g["hg"]>g["ag"])-chance)
        ratings.update({h:rh+shift,a:ra-shift})
        for team in (h,a):
            history.setdefault(team,[]).append(g)
    features={"rating":(ratings.get(target["home"],1500.)-ratings.get(target["away"],1500.))/100}
    rests,xg=[],[]
    for team in (target["home"],target["away"]):
        games=history.get(team,[])
        if not games:
            raise ValueError("missing_team_history")
        gap=(target["day"]-date.fromisoformat(games[-1]["day"])).days
        if gap<1:
            raise ValueError("unverified_rest_interval")
        rests.append(gap-1)
        eligible=[g for g in games if utc(g["start"])+XG_LAG<=now]
        values=[stats.get((g["id"],team)) for g in eligible]
        if len(values)<20 or not all(values):
            raise ValueError("incomplete_moneypuck_xg_history")
        minutes,gf,ga,*_=map(sum,zip(*values))
        if minutes<=0:
            raise ValueError("invalid_xg_playing_time")
        xg.append((3600*gf/minutes,3600*ga/minutes))
    features.update(rest=rests[0]-rests[1],xgf=xg[0][0]-xg[1][0],xga=xg[0][1]-xg[1][1])
    return features
