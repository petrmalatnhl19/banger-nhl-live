# BANGER NHL LIVE

Neoficiální fanouškovská aplikace pro sledování NHL, výsledků, statistik, sestav, brankářů a klubové historie.

**[Živá aplikace](https://petrmalatnhl19.github.io/banger-nhl-live/)** · [GitHub](https://github.com/petrmalatnhl19/banger-nhl-live)

## Současná architektura

Hlavní vstup je `index.html` s grafikou Volume 2 a osmi nativními sekcemi: Aréna, Domů, Zápasy, Statistiky, Sestavy, Analytika, Brankáři, Novinky. Původní `classic.html` zůstává kompatibilním vstupem pro dosud nepřevedené nástroje; nesmí být odstraněn bez inventáře jeho funkcí a závislostí.

- `arena.js`, `arena.css`, `art.css`: hlavní fanouškovské rozhraní.
- `original-match-detail-native.js`, `original-match-detail.js`: výchozí detail utkání v jednotném rozhraní.
- `analyst-*.js`, `core-performance.js`, `expanded-stats.js`: existující analytické a statistické zobrazení; výpočetní logika je mimo rozsah konsolidace.
- `styles/unified-shell.css`: společný vzhled; `styles/vol2-theme.css`: kompatibilní klasické rozhraní.
- `data/`: publikované veřejné NHL snímky; kořenové JSON soubory: sestavy, soupisky, brankáři a novinky.
- `scripts/`, `.github/workflows/`, `tests/`: importy, validace, testy a chráněná publikace.
- `scheduler/public-nhl/`: oddělený plánovač veřejných dat. Provozní konfiguraci ověřovat nezávisle na zdrojovém kódu.

## Publikace sestav a brankářů

Publikace BASIC do `data/nhl.json` spouští kontrolu stáří brankářského exportu. Pokud má export alespoň 30 minut, pokračuje stávající LINEUPS. Chráněná kontrola publikuje ověřený datový PR, potom jej GitHub Pages vystaví. Pro budoucí zápasy se používá RotoWire vázaný na NHL identitu zápasu. Skutečné starty pro dohrané zápasy pocházejí z oficiálních NHL boxscores.

Obnova aplikace probíhá úzce zaměřeným revert PR, který zachová novější datové commity. Po nasazení porovnej dotčené soubory na Pages s přesným commitem v main.

## Dokumentace a provoz

- [Aktuální mapa architektury a provozu](docs/PRODUCTION_ARCHITECTURE.md)
- [Inventář otevřených PR – 13B](docs/CONSOLIDATION_PR_INVENTORY.md)
- [Technické poznámky plánovače veřejných dat](scheduler/public-nhl/README.md) (historický vývoj, ne potvrzení aktuálních provozních přepínačů)
- [Historický předintegrační release checklist](docs/UNIFICATION_RELEASE_CHECKLIST.md)

## Lokální kontrola

Pro statický náhled z kořene repozitáře: `python3 -m http.server 8000`, poté otevřít `http://localhost:8000/`. Prohlížeč může potřebovat dostupnost veřejných datových a obrazových zdrojů; tento náhled není produkční test.

Základní kontrola po instalaci odpovídajících verzí Node/Python:

```sh
node scripts/test_canonical_assets.cjs
node --test tests/nhl-snapshot.test.mjs tests/player-stats.test.mjs tests/fan-goalie-source.test.cjs tests/favorite-team.test.cjs
python3 -m unittest scripts.test_public_nhl_merge_policy scripts.test_public_nhl_review scripts.test_public_nhl_metadata
```

Úplné požadavky a prohlížečové testy jsou v [frontend-smoke.yml](.github/workflows/frontend-smoke.yml) a [fan-baseline.yml](.github/workflows/fan-baseline.yml).

## Bezpečný vývoj

Chránit aktuální data, dostupnost aplikace a uživatelské preference. Každý PR má mít omezený rozsah, ověřený head, úspěšné relevantní CI a kontrolu souběžné publikace. Odlišovat uloženo, otestováno, sloučeno, nasazeno a produkčně ověřeno. Neměnit existující výpočetní logiku, historické záznamy, výzkumné větve, databázové schéma, klíče ani plánovač bez samostatného schválení a prokázané potřeby. Nepoužívat force push na main.
