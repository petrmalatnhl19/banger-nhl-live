> **Historický dokument z 9. prosince 2026.** Následující checklist zachovává tehdejší předintegrační rozhodnutí, nikoli aktuální provozní stav. Pro nynější architekturu a ověřené nasazení viz [PRODUCTION_ARCHITECTURE.md](PRODUCTION_ARCHITECTURE.md).

# UNIFICATION 30B — release checklist and recovery

Scope: fan interface, public NHL results, statistics, rosters and historical combinations. This checklist does not authorize deployment, changes to CORE calculations, database writes, or activation of independent failover.

## Baselines verified on 2026-12-09

- Main before integration: `0afa4d63b60b90c1235845e45ee5f95805f3fddf`.
- Backup ref `backup/pre-unification-20261209` in the main repository points to that same commit.
- VOL2 backup ref of the same name points to `c19043f472c51415450ebde75ef7ab8ef6ee54b5`. VOL2 main had moved two commits beyond that backup; preserve both the current ref and the backup when planning recovery.
- PR #534 tested commit `5086f20cab6ed020e73ecd39686d865d0ea93295`: all ten active workflows succeeded; one optional alias diagnostic was skipped. Frontend run 48288631880 completed all seven jobs successfully.
- Frontend CI run 48286832825: seven jobs passed. Browser logs show the local-only round trip and zero VOL2 data requests during the tested paths, including a simulated failure.
- Live import preview: 32 clubs, seven days, 20 game details, 813 skaters and 81 season goalies. Both data output gates passed.
- Historical special teams preview: 32/32 clubs with at least one group in both regulation numerical situations. These are historical shift overlaps, not future or confirmed lineups.
- Goalie directory: 73 identities from the committed roster catalog, 32 clubs, filter passed. This is not a starting-goalie confirmation feed.

## Before requesting release approval

1. Confirm final PR head, main SHA, full diff, no merge conflicts, and all required checks on that exact head. Do not equate older CI with new CI.
2. Open screenshot artifacts; review mobile and desktop. Validate loaded imagery, page overflow, navigation, statistics, roster switch and unavailable-data states. Screenshots are evidence, not proof of all real devices.
3. Keep the direct classic entry point and the previous backup accessible. Two HTML entry points still exist; the shared shell is a staged integration, not a fully consolidated single document.
4. Verify the newest production data ages and source labels. Production still defaults to the VOL2 public data fallback path. The historical-special-teams output exists only in isolated CI. A manual-only publication workflow is prepared; it must pass its gate and receive approval before publishing.
5. Obtain explicit release approval; do not merge or modify schedules during preparation.

## After approved integration, before changing the default public-data source

- Keep both public NHL schedule variables disabled. The historical workflow has no schedule and defaults to publish=false.
- On main, run the three public NHL refresh workflows manually with publish=false. Inspect validated preview artifacts and timestamps. Historical reports must cover all 32 clubs and contain only dated, observed regulation shift overlaps.
- If the release owner approves opening data-only PRs, run with publish=true. Check scope, actor, freshness, required CI, and the independent read-only publication review. Merge only through normal protected-branch review. Never override protections.
- Verify the resulting GitHub Pages deployment and local snapshot timestamps; check the real application at index.html?data=local. Compare schedule, season stats and completed game details with the official NHL feed.
- Only after a successful observed publication cycle, request a separate approval to enable the schedule variables. Automatic PR creation is not automatic merge; no automated merger is authorized by this checklist.
- Keep VOL2 available until repeated successful own-data publication and freshness are established. Changing the default source is a separate reviewed change, not a side effect of this release.

## Recovery

- Stop new public-data refresh scheduling first if it was explicitly enabled: both schedule variables must no longer equal true. Let active jobs finish; inspect any pending data-only PR before taking action.
- Prefer reverting the specific approved code integration by a reviewed PR. Do not reset main, force-push, or erase subsequent data refresh commits. Compare the revert diff with the verified backup and preserve unrelated later updates.
- If only the fan interface is affected, the direct classic.html entry point is the retained fallback, pending a real production smoke test.
- Recheck GitHub Pages deployment and production routes after any approved rollback. A backup ref comparison is not an executed rollback test.

## Current decision

NO-GO for production cutover. Outstanding: newest exact-head CI after checklist changes, full visual QA, actual public-data publication on main, verification of the new manual historical publication gate and approval of actual publication, and a reviewed integration/recovery decision. No change of production state is performed by this document.
