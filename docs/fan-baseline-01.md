# BASELINE-01 — fan experience characterization

Reference main: `1ebd3e750f648d17cd3ab21cf61a2523a135a2a9`. This change is restricted to tests/documentation for ordinary hockey viewing. No production application files, prediction model, archive, database, external scheduler or data import is changed.

## Existing coverage reconciliation

PR #7 is a historical documentation-only branch protection smoke experiment, not the baseline suite. Preserve its state. Reuse existing coverage rather than reimplementing domain tests:

| Surface | Existing regression entry point | Remaining verification |
|---|---|---|
| Dashboard / layout / match cards | `.github/scripts/browser-dashboard-design.cjs` | snapshot manifest and fixed locale matrix (new) |
| Match detail / projected and official roster | `scripts/browser_smoke.js`, `tests/ux-lineups-01.test.cjs` | real source freshness; missing formations |
| Player/team statistics | `.github/scripts/browser-mobile-statistics.cjs`, `browser-expanded-stats-visual.cjs` | physical device, performance |
| Club preference | `.github/scripts/browser-favorite-team.cjs`, `tests/favorite-team.test.cjs` | club matrix and accessibility |
| Commentary | `scripts/browser_smoke.js`, `.github/scripts/browser-voice-08.cjs` | physical Android audio and latency |
| Goal video links | `tests/video-10-live-integration.test.cjs` | actual playback and rights |
| Live to final / date races | `.github/scripts/browser-live-final-cache.cjs`, `browser-date-races.cjs` | real live match |
| Offline / recovery | `.github/scripts/browser-offline-navigation.cjs`, `browser-api-interruption.cjs` | actual device network interruption |
| News | dashboard playback fixture only | source age and publication measurement |

## New reproducible contract

The synthetic fixture has an explicit UTC clock, two current games (live and future), one previous final, one player, one standings row. It is not historical evidence. The browser test captures 390px mobile and 1280px desktop in CZ/EN, verifies counts, phase, navigation, no horizontal overflow, and an empty response. Language selection is verified, not full translation completeness. All external browser routes are blocked; only fixture responses and local loopback GETs are allowed; non-GET traffic is blocked. Remote logos may be absent from screenshots by design. Existing tracked static data are tied to the checkout SHA.

Run the new workflow or use a local static server on 127.0.0.1:8765 and `node .github/scripts/browser-fan-baseline.cjs` with Playwright/Chromium installed. `BASELINE_CHROMIUM` optionally selects an installed browser executable. Artifacts include `manifest.json` with source and fixture hashes, explicit scenario status and screenshots. Missing or failed runs must not count as a pass. Existing smoke/workflows remain unchanged. The new job is not asserted to be a branch-protection required check until that is separately verified and approved.

## Known gaps (not golden behavior)

- 0/32 current lineup projections observed on 2 Dec 2026: verify source, rejection and publication timestamps separately. Do not normalize stale coverage as expected.
- News freshness, physical Android voice, real live match, full accessibility, performance and external source licensing remain unverified.
- No production writes, model evaluation, or external data collection. Do not interpret synthetic fixtures as results from actual matches.

Acceptance: local syntax and existing relevant unit regressions pass; the new isolated browser workflow must pass all four scenarios and publish the manifest and screenshots before any merge review. Keep Draft pending this evidence.
