"""Sensitivity analysis for 95% paired-MAE inference (no empirical variance claim)."""

from math import ceil, sqrt
from statistics import NormalDist

NORMAL = NormalDist()


def sensitivity(n=300, games_per_week=48):
    """Approximate power to reject zero at a true 0.01 goal improvement.

    Use a simple exchangeable within-week design effect for sensitivity.
    Actual prospective inference uses calendar-week blocks.
    """
    z = NORMAL.inv_cdf(0.975)
    minimum = 0.01
    rows = []
    for sd in (0.03, 0.05, 0.08, 0.10):
        for icc in (0.00, 0.01, 0.03):
            design_effect = 1 + (games_per_week - 1) * icc
            signal = minimum * sqrt(n / design_effect) / sd
            rows.append(dict(sd=sd, within_week_icc=icc, design_effect=design_effect,
                             power_at_n=NORMAL.cdf(signal - z),
                             n_for_80_percent=ceil(design_effect *
                                                   (sd * (z + NORMAL.inv_cdf(0.80)) / minimum) ** 2)))
    return rows


if __name__ == "__main__":
    import json
    print(json.dumps(sensitivity(), indent=2))
