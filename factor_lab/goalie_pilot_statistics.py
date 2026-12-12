"""Plan independent validation using excluded live pilot pairs only."""

from collections import defaultdict
from datetime import date, timedelta
from math import ceil, isfinite
from statistics import NormalDist, mean, variance

PILOT_MIN_GAMES = 160
MIN_WEEKS = 12
PRACTICAL_EFFECT = .01


def planning_estimate(rows):
    """Estimate uncertainty in paired MAE using cluster sums over ISO weeks."""
    by_week = defaultdict(list)
    seen = set()
    for row in rows:
        day = date.fromisoformat(row["nhl_date"])
        value = row["mae_delta"]
        if (row["origin"] != "LIVE_PILOT" or row["prospective_eligible"] is not False
                or row["game_id"] in seen or type(value) not in (int, float) or not isfinite(value)):
            raise ValueError("invalid or duplicate pilot observation")
        seen.add(row["game_id"])
        by_week[day-timedelta(days=day.weekday())].append(value)
    n, weeks = len(seen), len(by_week)
    if n < PILOT_MIN_GAMES or weeks < MIN_WEEKS:
        return dict(status="insufficient_pilot", n=n, weeks=weeks, required_games=PILOT_MIN_GAMES,
                    required_weeks=MIN_WEEKS, final_validation_n=None)
    values = [value for block in by_week.values() for value in block]
    center = mean(values)
    marginal = variance(values)
    clustered = weeks/(weeks-1)*sum(sum(value-center for value in block)**2 for block in by_week.values())/n
    # Retain the IID variance as a floor; few pilot weeks can otherwise imply
    # spurious precision when positive and negative week effects cancel.
    effective = max(marginal, clustered)
    critical = NormalDist().inv_cdf(.975) + NormalDist().inv_cdf(.8)
    power_n = ceil(effective*(critical/PRACTICAL_EFFECT)**2)
    return dict(status="planning_estimate_only", n=n, weeks=weeks, paired_sd=marginal**.5,
                design_effect=(clustered/marginal if marginal else None),
                effective_sd=effective**.5, approximate_n_80pct_vs_zero=power_n,
                practical_effect=PRACTICAL_EFFECT,
                final_validation_n=None)
