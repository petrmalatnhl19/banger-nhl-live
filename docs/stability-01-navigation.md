# STABILITY-01 — Desktop games navigation

Baseline #491 measured four synthetic scenarios. Both 1280px locales had no visible home control after navigating to Games; mobile 390px retained its bottom navigation. Browser Back worked. The cause was `banger-games-functional-compact-v4` in `index.html`: the calendar-visible CSS selector hid the toolbar at all screen sizes. Desktop has no mobile bottom navigation.

Scope: constrain that existing hide rule to the existing mobile breakpoint (760px). The desktop toolbar remains available whenever Games is selected; mobile layout remains unchanged. No change to navigation handlers, game data, analytics, backend, imports or production schedules.

Regression: the existing isolated Fan UI baseline now requires a visible home control in every locale/viewport, checks desktop toolbar visibility vs mobile, clicks home, repeats Games and verifies browser Back. It no longer treats the missing desktop control as an accepted baseline gap. The existing frontend smoke suite remains responsible for match detail closure and associated navigation. Do not mark the change ready for merge until both suites pass on the same head.
