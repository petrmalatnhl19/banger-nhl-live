import io, json, os, runpy, shutil, subprocess, tempfile, urllib.request
from pathlib import Path
from unittest.mock import patch

root = Path.cwd()
base = os.environ["BASE_SHA"]
cache = {}
original = urllib.request.urlopen
def capture(req, *args, **kwargs):
    url = req.full_url if hasattr(req, "full_url") else req
    if url not in cache:
        try:
            with original(req, *args, **kwargs) as response:
                cache[url] = (response.read(), None)
        except Exception as exc:
            cache[url] = (None, exc)
    data, error = cache[url]
    if error:
        raise error
    return io.BytesIO(data)

with tempfile.TemporaryDirectory() as tmp:
    reports = {}
    for variant in ("before", "after"):
        folder = Path(tmp) / variant
        folder.mkdir()
        for p in root.glob("*.json"):
            shutil.copy2(p, folder / p.name)
        (folder / "scripts").mkdir()
        for name in ("update_lineups.py", "lineup_core_v2.py"):
            path = "scripts/" + name
            data = subprocess.check_output(["git", "show", base + ":" + path], cwd=root) if variant == "before" else (root / path).read_bytes()
            (folder / path).write_bytes(data)
        os.chdir(folder)
        try:
            with patch("urllib.request.urlopen", capture):
                runpy.run_path(str(folder / "scripts/update_lineups.py"), run_name="__main__")
            runpy.run_path(str(folder / "scripts/lineup_core_v2.py"), run_name="__main__")
            reports[variant] = json.loads((folder / "lineup_core_report.json").read_text())
        finally:
            os.chdir(root)
    checks = []
    for team, group, pid, name in [("SEA","forwards",8484241,"Matthew Wood"),("SEA","defensemen",8479372,"Josh Mahura"),("NYI","forwards",8484221,"Calum Ritchie")]:
        url = "https://api-web.nhle.com/v1/roster/" + team + "/current"
        with capture(urllib.request.Request(url, headers={"User-Agent":"BangerNHL/1.0"}), timeout=12) as response:
            roster = json.load(response)
        ok = any(p.get("id")==pid and " ".join(p.get(k,{}).get("default","") for k in ("firstName","lastName"))==name for p in roster.get(group,[]))
        checks.append({"team":team,"id":pid,"name":name,"verified":ok})
    before, after = reports["before"], reports["after"]
    changes = [{"team":k,"before":before["teams"][k]["status"],"after":v["status"]} for k,v in after["teams"].items() if before["teams"][k]["status"]!=v["status"]]
    regressions = [k for k,v in before["teams"].items() if v["complete"] and not after["teams"][k]["complete"]]
    result = {"before":before["summary"],"after":after["summary"],"changes":changes,"regressions":regressions,"identity":checks,"capturedUrls":len(cache),"failedUrls":[k for k,v in cache.items() if v[1]]}
    print("LINEUPS_COMPARISON",json.dumps(result,ensure_ascii=False))
    if not all(c["verified"] for c in checks) or regressions or any(r["summary"]["teams"]!=32 for r in reports.values()):
        raise SystemExit("NO-GO: identity, coverage or regression gate failed")
