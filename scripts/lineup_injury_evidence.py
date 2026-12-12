"""Conservative injury evidence audit; never changes projected formations.

Only explicit NHL status-report text about a named projected player is used.
An injury report is not proof of absence from the next game.
"""
import datetime as dt
import re
import unicodedata
from html.parser import HTMLParser


def fold(value):
    return "".join(c for c in unicodedata.normalize("NFKD", value.casefold())
                   if not unicodedata.combining(c))


def team_key(value):
    return re.sub(r"[^a-z0-9]", "", fold(value))


def has_injury_evidence(diagnostics):
    """Only explicit evidence can authorize a diagnostic-only refresh."""
    return any(entry.get("injuryEvidence") for entry in diagnostics.values())


class ReportParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.team = None
        self.tag = None
        self.parts = []
        self.rows = []
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.skip += 1
        if not self.skip and tag in ("h2", "h3", "h4", "p"):
            self.tag, self.parts = tag, []

    def handle_data(self, data):
        if not self.skip and self.tag:
            self.parts.append(data)

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.skip = max(0, self.skip - 1)
        if self.skip or tag != self.tag:
            return
        text = " ".join("".join(self.parts).split())
        if tag in ("h2", "h3", "h4"):
            self.team = team_key(text)
        elif self.team and text:
            self.rows.append((self.team, text))
        self.tag, self.parts = None, []


def audit_report(raw, selected, team_titles, source, published_at, now):
    """Report newer, explicit injury events involving names in a selected lineup."""
    if published_at.tzinfo is None or now.tzinfo is None:
        return {}
    if not dt.timedelta(0) <= now - published_at <= dt.timedelta(hours=72):
        return {}
    parser = ReportParser()
    parser.feed(raw)
    result = {}
    for key, record in selected.items():
        try:
            stamp = dt.datetime.fromisoformat(record["publishedAt"].replace("Z", "+00:00"))
            if stamp.tzinfo is None or published_at <= stamp:
                continue
        except (KeyError, TypeError, ValueError, AttributeError):
            continue
        players = set()
        for field in ("forwards", "defense", "powerplay", "penaltykill", "goalies"):
            for row in record.get(field, []):
                players.update(row if isinstance(row, list) else [row])
        title = team_key(team_titles[key])
        for team, paragraph in parser.rows:
            if team != title:
                continue
            for sentence in re.split(r"(?<=[.!?])\s+", fold(paragraph)):
                for player in sorted(players):
                    name = re.escape(fold(player))
                    match = re.match(r"^(?:(?:forward|center|defenseman|goalie|goaltender) )?" + name + r"(?=\s|,|\()", sentence)
                    if not match:
                        continue
                    tail = sentence[match.end():]
                    # Match only direct subject predicates; no inference from
                    # another player's injury or a historical injury on return.
                    tail = re.sub(r"^\s*\([^)]{1,80}\)", "", tail).strip()
                    status = None
                    if re.match(r"(?:is|remains|was listed as)\s+(?:questionable|day[- ]to[- ]day)\b", tail):
                        status = "questionable"
                    elif re.match(r"(?:is|remains)\s+week[- ]to[- ]week\b", tail):
                        status = "week_to_week"
                    elif re.match(r"(?:will be out|will miss|is out|is expected to miss|is expected to remain out)\b", tail):
                        status = "reported_out"
                    elif re.match(r"(?:will return (?:for|against|to the lineup)|will (?:also )?play|is expected to play)\b", tail):
                        status = "reported_return"
                    elif re.match(r"(?:was placed on|has been placed on|is on)\s+injured reserve\b", tail):
                        status = "reported_ir"
                    elif re.match(r"(?:sustained|suffered|left)\b", tail) and (
                        re.search(r"\binjur(?:y|ed)\b", tail[:180]) or
                        re.match(r"\s*\(undisclosed(?: injury)?\)\s+left\b", sentence[match.end():])
                    ):
                        status = "injury_reported_availability_unknown"
                    if not status:
                        continue
                    item = {"player": player, "status": status,
                            "source": source, "publishedAt": published_at.isoformat()}
                    items = result.setdefault(key, [])
                    if item not in items:
                        items.append(item)
    return result
