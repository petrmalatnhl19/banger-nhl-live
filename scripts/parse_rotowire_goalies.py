"""Read RotoWire team-view goalie projections into a diagnostic JSON file.

No production predictions are modified. Match each record against official
NHL roster names and NHL schedule before accepting it.
"""
import datetime
import html
import json
import re
import urllib.request
from urllib.error import URLError
from zoneinfo import ZoneInfo
import unicodedata
from html.parser import HTMLParser
from pathlib import Path

try:
    from scripts.data_13_game_identity import validate_game_claims
except ModuleNotFoundError as exc:
    if exc.name != "scripts":
        raise
    from data_13_game_identity import validate_game_claims

ROOT = Path(__file__).resolve().parent.parent
URL = "https://www.rotowire.com/hockey/starting-goalies.php?view=teams"
TEAMS = re.compile(r"^(ANA|BOS|BUF|CAR|CBJ|CGY|CHI|COL|DAL|DET|EDM|FLA|LAK|MIN|MTL|NJD|NSH|NYI|NYR|OTT|PHI|PIT|SEA|SJS|STL|TBL|TOR|UTA|VAN|VGK|WPG|WSH)$")
OPPONENT = re.compile(r"^(@|vs\.)\s*(ANA|BOS|BUF|CAR|CBJ|CGY|CHI|COL|DAL|DET|EDM|FLA|LAK|MIN|MTL|NJD|NSH|NYI|NYR|OTT|PHI|PIT|SEA|SJS|STL|TBL|TOR|UTA|VAN|VGK|WPG|WSH)$")
STATUS = {"expected": "projected", "confirmed": "confirmed", "unknown": "unknown"}

class Visible(HTMLParser):
    def __init__(self):
        super().__init__()
        self.chunks = []
        self.hidden = 0
    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "noscript"):
            self.hidden += 1
        if tag in ("div", "td", "tr", "li", "br", "p", "h2", "h3"):
            self.chunks.append("\n")
    def handle_endtag(self, tag):
        if tag in ("script", "style", "noscript"):
            self.hidden = max(0, self.hidden - 1)
        if tag in ("div", "td", "tr", "li", "p", "h2", "h3"):
            self.chunks.append("\n")
    def handle_data(self, value):
        if not self.hidden:
            self.chunks.append(value)

def norm(value):
    return re.sub(r"[^a-z]", "", unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode().lower())

def load(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "text/html,application/json"})
    with urllib.request.urlopen(req, timeout=20) as response:
        return response.read().decode("utf-8", "replace")

def extract(page, rosters):
    parser = Visible()
    parser.feed(page)
    lines = [re.sub(r"\s+", " ", html.unescape(x)).strip() for x in "".join(parser.chunks).splitlines()]
    lines = [x for x in lines if x]
    # Never parse the explanatory legend as game data.
    for i, line in enumerate(lines):
        if "Projected Goalie Status" in line:
            lines = lines[:i]
            break
    names = {}
    for team in rosters.values():
        abbr = team.get("abbrev")
        if abbr:
            names[abbr] = {norm(name): name for name in team.get("goalies", [])}
    candidates = []
    team = None
    for i, line in enumerate(lines):
        # Team headers may be repeated visually (ANAANA).
        header = re.fullmatch(r"([A-Z]{3})\1", line)
        abbr = header.group(1) if header else line
        if TEAMS.fullmatch(abbr):
            team = abbr
            continue
        if not team:
            continue
        goalie = names.get(team, {}).get(norm(line))
        if not goalie:
            continue
        # Team-view cells expose a goalie, opponent and status in order.
        # Searching further can borrow the next cell's opponent or status.
        if i + 2 >= len(lines):
            continue
        opponent = OPPONENT.fullmatch(lines[i + 1])
        if not opponent:
            continue
        status = STATUS.get(lines[i + 2].lower())
        if not status:
            continue
        candidates.append({"team": team, "goalie": goalie, "opponent": opponent.group(2),
                           "venue": "away" if opponent.group(1) == "@" else "home",
                           "status": status})
    return candidates

def match_schedule(candidates, schedule):
    matches = []
    for candidate in candidates:
        possibilities = []
        for day in schedule.get("gameWeek", []):
            for game in day.get("games", []):
                home = game.get("homeTeam", {}).get("abbrev")
                away = game.get("awayTeam", {}).get("abbrev")
                if candidate["venue"] == "home" and home == candidate["team"] and away == candidate["opponent"]:
                    possibilities.append((day["date"], game.get("id"), game.get("startTimeUTC")))
                elif candidate["venue"] == "away" and away == candidate["team"] and home == candidate["opponent"]:
                    possibilities.append((day["date"], game.get("id"), game.get("startTimeUTC")))
        if len(possibilities) == 1:
            date, game_id, start = possibilities[0]
            matches.append({**candidate, "date": date, "gameId": game_id, "startTimeUTC": start, "source": URL})
    return matches

NEWS = "https://www.rotowire.com/hockey/news.php?pos=G"
ARTICLE_LOOKAHEAD = datetime.timedelta(hours=3)
# Mirrors the close of the CORE 4.3 archive safety gate. Diagnostic only.
V2_ARCHIVE_CLOSE_LEAD = datetime.timedelta(minutes=45)


def report_timing(published, observed, kickoff):
    cutoff = kickoff - V2_ARCHIVE_CLOSE_LEAD
    if published > cutoff:
        return "published_after_v2_cutoff"
    if observed > cutoff:
        return "observed_after_v2_cutoff"
    return "observed_by_v2_cutoff"


def headline_slug(name):
    return "-".join(norm(word) for word in name.split())


def missing_card_sides(matches, issues, schedule, rosters, observed):
    """Use the official schedule when a game side has no RotoWire card."""
    covered = {(str(row["gameId"]), row["team"]) for row in [*matches, *issues]
               if row.get("gameId") and row.get("team") and row.get("reason") != "invalid_status"}
    teams = {team["abbrev"] for team in rosters.values() if team.get("goalies")}
    games = {}
    for day in schedule.get("gameWeek", []):
        for game in day.get("games", []):
            games.setdefault(game.get("id"), []).append((day["date"], game))
    for game_id, entries in games.items():
        if type(game_id) is not int or len(entries) != 1:
            continue
        date, game = entries[0]
        start = game.get("startTimeUTC")
        try:
            kickoff = datetime.datetime.fromisoformat(start)
        except (TypeError, ValueError):
            continue
        if kickoff.tzinfo is None or not datetime.timedelta() < kickoff - observed <= ARTICLE_LOOKAHEAD:
            continue
        home = game.get("homeTeam", {}).get("abbrev")
        away = game.get("awayTeam", {}).get("abbrev")
        if home == away or home not in teams or away not in teams:
            continue
        for team, opponent, venue in ((home, away, "home"), (away, home, "away")):
            if (str(game_id), team) not in covered:
                yield {"gameId": game_id, "team": team, "opponent": opponent, "venue": venue,
                       "startTimeUTC": start, "date": date, "goalie": "", "status": "missing"}


def attach_reports(rows, schedule, observed, rosters=None, clock=None):
    """Check article evidence independently of the card label near puck drop."""
    candidates = []
    for row in rows:
        try:
            kickoff = datetime.datetime.fromisoformat(row["startTimeUTC"])
        except (KeyError, TypeError, ValueError):
            continue
        if kickoff.tzinfo is None:
            continue
        if row["status"] == "confirmed" or datetime.timedelta() < kickoff - observed <= ARTICLE_LOOKAHEAD:
            candidates.append((row, kickoff))
    if not candidates:
        return []

    diagnostics = []
    for row, kickoff in candidates:
        diagnostics.append({"gameId": row["gameId"], "team": row["team"],
                            "goalie": row["goalie"], "cardStatus": row["status"],
                            "v2CutoffAt": (kickoff - V2_ARCHIVE_CLOSE_LEAD).isoformat(),
                            "status": "rejected", "attempts": []})
    try:
        index = load(NEWS)
    except (URLError, TimeoutError) as exc:
        print("RotoWire news index unavailable:", type(exc).__name__)
        for entry in diagnostics:
            entry["reason"] = "news_index_unavailable"
        return diagnostics

    paths = list(dict.fromkeys(re.findall(
        r"""href=["'](?:https://www\.rotowire\.com)?(/hockey/headlines/[a-z0-9-]+-\d+)["']""", index)))
    team_goalies = {team["abbrev"]: team.get("goalies", []) for team in (rosters or {}).values()}
    opponents = {}
    for day in schedule.get("gameWeek", []):
        for game in day.get("games", []):
            for side in ("awayTeam", "homeTeam"):
                team = game[side]
                names = [team.get(field, {}).get("default") for field in ("commonName", "placeName")]
                opponents[team["abbrev"]] = [name for name in names if name]

    def read_headline(path):
        url = "https://www.rotowire.com" + path
        try:
            page = load(url)
        except (URLError, TimeoutError) as exc:
            print("RotoWire report unavailable:", path, type(exc).__name__)
            return [], "article_fetch_unavailable", None
        seen = clock() if clock else observed
        blocks = re.findall(r'<script\b[^>]*type=["\']application/ld\+json["\'][^>]*>(.*?)</script>', page, re.S | re.I)
        if not blocks:
            return [], "no_json_ld", seen
        articles = []
        invalid = False
        for block in blocks:
            try:
                data = json.loads(block)
            except ValueError:
                invalid = True
                continue
            articles.extend(article for article in (data if isinstance(data, list) else [data])
                            if isinstance(article, dict) and article.get("@type") == "NewsArticle")
        return articles, "invalid_article_json" if invalid else "no_news_article", seen

    cache = {}
    for (row, kickoff), entry in zip(candidates, diagnostics):
        names = [row["goalie"]] if row["goalie"] else []
        # An alternative roster goalie may replace a projection only when exactly
        # one goalie has explicit evidence. A conflicting confirmed card stays blocked.
        if datetime.timedelta() < kickoff - observed <= ARTICLE_LOOKAHEAD:
            names.extend(name for name in team_goalies.get(row["team"], []) if name != row["goalie"])
        accepted = {}
        for name in dict.fromkeys(names):
            prefix = "/hockey/headlines/" + headline_slug(name) + "-"
            for path in (path for path in paths if path.startswith(prefix)):
                url = "https://www.rotowire.com" + path
                attempt = {"url": url, "goalie": name, "reasons": []}
                entry["attempts"].append(attempt)
                if path not in cache:
                    cache[path] = read_headline(path)
                articles, read_reason, seen = cache[path]
                if not articles:
                    attempt["reasons"].append(read_reason)
                for article in articles:
                    reasons = []
                    evidence = match_report(article, {**row, "goalie": name},
                                            opponents.get(row["opponent"], []), seen,
                                            rejection=reasons.append,
                                            allow_unconfirmed_card=True)
                    attempt["reasons"].extend(reasons)
                    wording_rejected = "unsupported_or_mismatched_start_wording" in reasons
                    if wording_rejected:
                        text = article["description"]
                        attempt["explicitWordingCandidate"] = bool(re.search(
                            r"\b(?:will|has been confirmed to|is confirmed to)\b", text, re.I))
                    if evidence or wording_rejected:
                        # The wording check follows identity and article clock validation.
                        published = datetime.datetime.fromisoformat(article["datePublished"])
                        attempt["sourcePublishedAt"] = published.isoformat()
                        attempt["observedAt"] = seen.isoformat()
                        attempt["v2Timing"] = report_timing(published, seen, kickoff)
                    if evidence:
                        attempt["accepted"] = True
                        match = {**evidence, "goalie": name, "status": "confirmed", "source": url}
                        if name not in accepted or match["sourcePublishedAt"] > accepted[name]["sourcePublishedAt"]:
                            accepted[name] = match
                        break
        if len(accepted) > 1 or (accepted and row["status"] == "confirmed" and row["goalie"] not in accepted):
            entry["reason"] = "conflicting_starter_claims"
        elif accepted:
            row.update(next(iter(accepted.values())))
            entry.update(status="accepted", reason="explicit_pregame_report", resolvedGoalie=row["goalie"])
        else:
            entry["reason"] = "no_eligible_article" if entry["attempts"] else "no_player_headline_link"
    return diagnostics


def match_report(article, row, opponent, observed, rejection=None, *, allow_unconfirmed_card=False):
    # Optional diagnostics do not participate in evidence acceptance.
    def reject(reason):
        if rejection is not None:
            rejection(reason)
        return None
    if row.get("status") != "confirmed" and not allow_unconfirmed_card:
        return reject("source_status_not_confirmed")
    about = article.get("about")
    if not isinstance(about, dict) or about.get("name") != row["goalie"]:
        return reject("article_player_mismatch")
    try:
        published = datetime.datetime.fromisoformat(article["datePublished"])
    except (KeyError, TypeError, ValueError):
        return reject("missing_or_invalid_publication_time")
    kickoff = datetime.datetime.fromisoformat(row["startTimeUTC"])
    if published.tzinfo is None:
        return reject("publication_timezone_missing")
    if published > observed:
        return reject("publication_after_observation")
    if observed >= kickoff:
        return reject("observation_at_or_after_kickoff")
    # A changed article cannot prove that its current wording existed at publication.
    if article.get("dateModified") is not None:
        try:
            modified = datetime.datetime.fromisoformat(article["dateModified"])
        except (TypeError, ValueError):
            return reject("invalid_modification_time")
        if modified.tzinfo is None or modified != published:
            return reject("article_modified_or_timezone_missing")
    day = datetime.date.fromisoformat(row["date"])
    published_day = published.astimezone(ZoneInfo("America/New_York")).date()
    if (day - published_day).days not in (0, 1):
        return reject("publication_day_outside_game_window")
    # Accept a direct starter announcement for this venue, opponent and weekday.
    # Keep unfamiliar, conditional and retrospective wording unverified.
    text = article.get("description") or ""
    surname = re.escape(row["goalie"].split()[-1])
    if row.get("venue") not in ("home", "away"):
        return reject("invalid_game_venue")
    venue = "home" if row["venue"] == "home" else "road"
    weekday = day.strftime("%A")
    if not opponent:
        return reject("missing_opponent_names")
    rival = "(?:" + "|".join(re.escape(name) for name in opponent) + ")"
    matchup = rf"(?:against (?:the )?{rival} on {weekday}|in {weekday}'s clash against (?:the )?{rival})"
    credit = r"(?:, (?:[\w’\x27 -]+ of (?:NHL\.com|The Athletic) reports|(?:according to|per) [^.!?]+(?:\.com)?))?"
    crease_verbs = [f"defend the {venue} net", f"patrol the {venue} crease",
                    f"guard the {venue} net", f"patrol the {venue} net"]
    crease_verbs.append(f"be between the {venue} pipes")
    crease_report = rf"(?:{'|'.join(crease_verbs)}) {matchup}{credit}"
    # A reporter credit may follow the complete, schedule-bound start announcement.
    start_report = rf"start {weekday}'s {venue} game against (?:the )?{rival}(?:, [\w’' -]+ of [\w’' -]+ reports)?"
    if not isinstance(text, str) or not text.strip():
        return reject("missing_article_description")
    if not re.fullmatch(
            rf"{surname} will (?:{crease_report}|{start_report})[.]", text, re.I):
        return reject("unsupported_or_mismatched_start_wording")
    return {"confirmationBasis": "explicit_pregame_report", "confirmationEvidence": text,
            "sourcePublishedAt": published.astimezone(datetime.timezone.utc).isoformat().replace("+00:00", "Z")}


def utc_now():
    return datetime.datetime.now(datetime.timezone.utc)


def main():
    with (ROOT / "nhl_rosters.json").open(encoding="utf-8") as handle:
        rosters = json.load(handle)["teams"]
    now = utc_now()
    schedule = json.loads(load("https://api-web.nhle.com/v1/schedule/" + now.astimezone(ZoneInfo("America/New_York")).date().isoformat()))
    candidates = extract(load(URL), rosters)
    schedule_matches = match_schedule(candidates, schedule)
    games = [
        {"gameId": game.get("id"), "date": day.get("date"),
         "home": game.get("homeTeam", {}).get("abbrev"),
         "away": game.get("awayTeam", {}).get("abbrev")}
        for day in schedule.get("gameWeek", [])
        for game in day.get("games", [])
    ]
    matches, identity_issues = validate_game_claims(schedule_matches, games)
    matched_count = len(matches)
    matched_claims = {tuple(m[k] for k in ("team", "goalie", "opponent", "venue")) for m in matches}
    missing = list(missing_card_sides(matches, identity_issues, schedule, rosters, now))
    confirmation_diagnostics = attach_reports([*matches, *missing], schedule, now, rosters, utc_now)
    matches.extend(row for row in missing if row["status"] == "confirmed")
    dates = {str(game["gameId"]): game["date"] for game in games}
    for issue in identity_issues:
        issue["date"] = dates.get(str(issue.get("gameId")))
    result = {"checkedAt": utc_now().isoformat(), "source": URL,
              "candidateCount": len(candidates), "matchedCount": matched_count,
              "gameIdentityIssues": identity_issues,
              "confirmationDiagnostics": confirmation_diagnostics,
              "matches": matches, "unmatched": [c for c in candidates if tuple(c[k] for k in ("team", "goalie", "opponent", "venue")) not in matched_claims]}
    with (ROOT / "rotowire_goalies_diagnostic.json").open("w", encoding="utf-8") as handle:
        json.dump(result, handle, ensure_ascii=False, indent=2)
    print("RotoWire candidates:", len(candidates), "schedule-verified:", matched_count)

if __name__ == "__main__":
    main()
