# FACTOR LAB · pilotní zdroje a registr výsledků

## Priorita zdrojů

| Údaj | Rozhodující zdroj | Pravidlo |
| --- | --- | --- |
| Game ID, soupeři, kickoff, stav nebo odložení | Oficiální NHL | Aktuální veřejný endpoint NHL musí souhlasit se záznamem rozpisu z databáze. Rozpis se kontroluje na začátku i po načtení dalších vstupů. |
| NHL ID a příslušnost ke klubu | Oficiální NHL soupiska a ověření identity | Návrh startéra přebíráme z předzápasového RotoWire s pravidly pro projected a confirmed. Pozápasový startér z NHL patří pouze do popisné analýzy. |
| Klubové SA a GA pro TEAM RELATIVE GOALIE v0 | MoneyPuck `all` v klubovém snapshotu i odpovídajícím zápasovém rozpisu | Doklad musí obsahovat stejnou sadu utkání a stejné SA i GA od stejného zdroje. NHL se uchovává jako kontrola s oddělenými hodnotami. |
| Oficiální konečné skóre, odpočinek, zátěž | Oficiální NHL | Dny vycházejí z NHL slates. Neúplný časový rozsah se vykazuje jako chybějící údaje. |
| 5v5 xGF/xGA | MoneyPuck game level 5on5 | Časově nezpůsobilé a chybějící údaje zůstanou vyřazené. Střely nebo góly NHL se nedosazují za xG. |
| Referenční projekce | Existující archivy komponent CORE 4.1 | CORE 4.1 se nově počítá v okamžiku kandidáta. Minulá projekce se časově nepřeznačuje. |

PR #674 doložil osm součtů MoneyPuck a dvě odchylky oficiálních střel po jedné. Nový pilotní gate navíc požaduje, aby předložený manifest živě souhlasil se skutečně staženými zápasovými hodnotami MoneyPuck. Existující kontrola dobových časů, identity, záznamů a integrity manifestu zůstává v platnosti.

Pilot využívá původní příkaz `python -m factor_lab.goalie_live_pilot --mode LIVE_PILOT --game NHL_GAME_ID --coverage verified-coverage.json --output pilot-NHL_GAME_ID.json`. Před otevřením okna vrátí strukturované odmítnutí bez pokusu o připojení k databázi. V okně vyžaduje `psql` s existujícím read-only připojením a nezávisle doložený soubor pokrytí. Výstup je lokální, s časem, kontrolními otisky, vyloučením z prospektivní validace a původním stavem NHL. Dnešní spuštění BOS–NJD v 12:42 českého času potvrdilo `core41_outside_pregame_window`. Jeho okno se otevírá v 17:45 českého času. Koeficient kandidáta je 0,025.

## Oddělené historické testy

| Faktor | Sezóna 2025/26 | Kontrola citlivosti 2026/27 |
| --- | --- | --- |
| Domácí prostředí | −0,0125 [−0,0283, +0,0016], n = 1 308 | −0,0103 [−0,0329, +0,0159], n = 502 |
| Odpočinek / zátěž nad Elo a domácí prostředí | −0,0146 [−0,0298, −0,0012], n = 1 252 | −0,0013 [−0,0121, +0,0107], n = 455 |
| Back-to-back nad totožný model s odpočinkem | −0,0007 [−0,0106, +0,0091], n = 1 252 | −0,0092 [−0,0185, +0,0006], n = 455 |

Změny jsou párové rozdíly MAE rozdílu skóre v gólech s 95% týdenními bootstrap intervaly. Nižší hodnota znamená nižší chybu. Modely sdílejí tréninkovou a testovací kohortu v rámci každého odpočinkového srovnání. Regrese jsou odhadnuté z předchozí sezóny. Elo se aktualizuje jen na dříve dostupných výsledcích. Rozsah 2026/27 je dílčí a využívá nově rozšířený rozpis od září pro odpočinek/back-to-back. Domácí kontrola z minulého PR má původní říjnový rozsah. Zátěžová sada pokryla 1 252 z 1 308 běžných domácích zápasů v hlavním holdoutu a 455 z 510 v citlivosti. Předchozí prosincová analýza 07B/07C byla použita ke generování hypotéz. Intervaly nevyjadřují příčinný dopad.

V hlavním vzorku byla korelace zátěže za 5 a 7 dní 0,69, korelace back-to-back venku s přesunem mezi různými domácími trhy 0,84 a korelace rozdílu odpočinku s Elo −0,01. Pro hlavní holdout jsou v JSON také odchylky skutečného skóre od modelu po započtení odpočinku pro 88 domácích-only, 191 venkovních-only, 70 oboustranných a 903 ostatních zápasů. Tyto skupiny nejsou párovou kauzální analýzou.

Příkaz pro hlavní holdout je `python -m factor_lab.rest_replication --schedule history/schedule-*.json --train 2024 --test 2025`. Soubor `rest_replication_2026-12-12.json` uvádí SHA-256 jednotlivých oficiálních týdenních exportů. Společný `research_result_registry.json` odkazuje na jednotlivé kontrolované reporty a uchovává stav, definici porovnání, metodiku, pokrytí a nejistotu. Rozlišuje oddělený historický holdout, explorativní týdenní výsledky a dosud neprovedený pilot.
