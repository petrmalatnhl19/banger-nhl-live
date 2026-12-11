"""Validate a standalone public sports-data refresh before review."""
import datetime as dt
import json
from pathlib import Path


def timestamp(value):
    result = dt.datetime.fromisoformat(value.replace('Z', '+00:00'))
    if result.tzinfo is None:
        raise ValueError('missing timestamp timezone')
    return result


def validate(feed, diagnostic, previous, now, *, max_check_age=dt.timedelta(minutes=30)):
    updated = timestamp(feed['updatedAt'])
    checked = timestamp(diagnostic['checkedAt'])
    if not timestamp(previous['updatedAt']) < updated <= now:
        raise ValueError('non-monotonic or future export')
    if not timestamp(previous['updatedAt']) < checked <= updated or now - checked > max_check_age or updated - checked > dt.timedelta(minutes=30):
        raise ValueError('stale or future source check')
    rows = feed['games']
    candidates, matched = diagnostic['candidateCount'], diagnostic['matchedCount']
    if (type(candidates) is not int or type(matched) is not int or
            not 10 <= matched <= candidates or matched / candidates < .75 or
            not 10 <= len(rows) <= matched or feed['goalieCount'] != len(rows)):
        raise ValueError('insufficient source coverage')
    seen = set()
    for row in rows:
        key = (str(row['gameId']), row['team'])
        if key in seen or not row['goalie'] or row['status'] not in ('confirmed', 'projected'):
            raise ValueError('invalid or duplicate goalie row')
        seen.add(key)
        if timestamp(row['startTimeUTC']) <= updated:
            raise ValueError('game already started at export time')
        if row['status'] == 'confirmed' and (
            row.get('confirmationBasis') != 'explicit_pregame_report' or
            not isinstance(row.get('confirmationEvidence'), str) or
            not row['confirmationEvidence'].strip()):
            raise ValueError('confirmation lacks explicit evidence')

    # A truncated page can leave a perfectly parseable but much smaller set of
    # claims. Compare still-future identities instead of total rows, since
    # completed games and explicitly disputed rows legitimately disappear.
    previous_upcoming = {(str(row["gameId"]), row["team"]) for row in previous.get("games", [])
                         if timestamp(row["startTimeUTC"]) > updated}
    conflicts = {(str(row.get("gameId")), row.get("team")) for row in feed.get("conflicts", [])
                 if row.get("reason") in ("conflicting_goalies", "conflicting_status", "conflicting RotoWire rows")}
    missing = previous_upcoming - seen - conflicts
    if missing and len(missing) > max(2, len(previous_upcoming) // 5):
        raise ValueError(f"source omitted {len(missing)} still-upcoming goalie rows")


if __name__ == '__main__':
    import sys
    read = lambda path: json.loads(Path(path).read_text(encoding='utf-8'))
    validate(read('rotowire_goalies.json'), read('rotowire_goalies_diagnostic.json'),
             read(sys.argv[1]), dt.datetime.now(dt.timezone.utc))
    print('Independent goalie display export validated')
