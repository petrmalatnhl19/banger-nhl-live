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
        if not self.skip and tag in ("h2", "p"):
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
        if tag == "h2":
            self.team = fold(text)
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
        title = fold(team_titles[key])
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
                    # Require direct injury wording or an explicit undisclosed
                    # injury plus departure; never infer absence or recovery.
                    injured = re.search(r"\b(?:sustained|suffered|left)\b.{0,180}\binjur(?:y|ed)\b", tail)
                    undisclosed = re.match(r"\s*\(undisclosed(?: injury)?\)\s+left\b", tail)
                    if not (injured or undisclosed):
                        continue
                    item = {"player": player, "status": "injury_reported_availability_unknown",
                            "source": source, "publishedAt": published_at.isoformat()}
                    items = result.setdefault(key, [])
                    if item not in items:
                        items.append(item)
    return result
