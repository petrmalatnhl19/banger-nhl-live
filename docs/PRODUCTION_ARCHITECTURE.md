# Produkční architektura a provoz — BANGER 13B

Referenční provozní revize je `003ffcba816917494d64c9d41bc7b8ab4f5249cb` z 11. prosince 2026. Následující poznámky rozlišují GitHub Actions, GitHub Pages a konfiguraci Cloudflare.

## Rozhraní a odpovědnosti

| Oblast | Vstup / modul | Odpovědnost |
|---|---|---|
| Hlavní aplikace | index.html | Osm nativních sekcí, společná navigace |
| Aréna, zápasy, statistiky, sestavy, brankáři, novinky | arena.js, arena.css, art.css | Řízení sekcí, lokální preference, veřejná data a klubová grafika |
| Detail zápasu | original-match-detail-native.js, original-match-detail.js | Jediný detail zápasu, načítaný při otevření |
| Analytické zobrazení | analyst-list-view.js, analyst-shared.js, analyst-dialog-view.js, analyst-report.js | Existující uživatelské rozhraní a reporty; neměnit výpočetní logiku |
| Historické a rozšířené statistiky | core-performance.js, expanded-stats.js | Existující statistické zobrazení |
| Kompatibilita | classic.html, styles/vol2-theme.css | Původní nástroje, přístup z patičky; ponechat do ověření náhrady |
| Vzhled | styles/unified-shell.css, art-ice.js, assets/ | Společná grafika a lokální obrazové prostředky |

Hlavní vstup má 11 externích skriptů s atributem defer a čtyři externí styly. To je výchozí stav pro měření výkonu, nikoliv doporučení mazat moduly. Tři samostatné klíče localStorage uchovávají oblíbený klub, klub arény a ručně vybraný klub v sestavách. Classic sdílí oblíbený klub na stejném originu. Karty stejného profilu sdílí localStorage. Samostatné profily mají izolované preference.

## Veřejná data

| Tok | Snímky | Import |
|---|---|---|
| BASIC | data/nhl.json, data/games/*.json | public-nhl-data.yml |
| SEASON | data/player-stats.json | public-nhl-season.yml |
| HISTORICAL | data/historical-special-teams.json | public-nhl-historical.yml |
| Klubová historie | data/club-history.json, data/club-records.json | Existující verzované snímky; samostatnou aktuálnost ověřovat |
| Sestavy, soupisky a brankáři | lineups.json, nhl_rosters.json, starting_goalies.json, rotowire_goalies.json, nhl_goalies.json a související exporty | lineups.yml; ruční diagnostický artefakt goalie-display-refresh.yml |
| Novinky | nhl_news.json | refresh-nhl-news.yml a volitelný krok lineups.yml |

BASIC, SEASON a HISTORICAL mají kompaktní metadata se skutečným časem zdrojového snímku a Git blob SHA. Publikační kontroly ověřují obsah, aktuálnost, přesný rozsah a shodu metadata/blob. Nezaměňovat čas kandidáta za čas nasazení. Veřejné výsledky a statistiky mají být prezentovány podle skutečného zdrojového stavu; pozorované historické kombinace nejsou potvrzené budoucí sestavy. Novinky vycházejí z oficiálního NHL zdroje, brankářský export zahrnuje RotoWire s odlišením stavu. Předzápasový Game Center ověřuje RotoWire proti identitě zápasu a soupisce NHL. Výslovný důkaz je nutný pro potvrzení. Dohrané detailní zápasy používají skutečné starty z oficiálních boxscores v diagnostics/official-final-goalies.json.

## Automatizace a odpovědnosti

Veřejný plánovač je oddělen od importu sestav. Konfigurace scheduler/public-nhl/wrangler.toml určuje banger-public-nhl-scheduler, integrated-worker.mjs, pětiminutový cron a vlastní koordinační Durable Object; keep_vars zachovává dashboardové přepínače. Samotný cron v Git není důkazem aktivního provozu. Stav dashboardu ani produkční logy Cloudflare nebyly při této kontrole dostupné.

Rozhodovací intervaly v policy.mjs: BASIC 15 min, SEASON 120 min, HISTORICAL 360 min a review 10 min. Nejde o garantované publikační intervaly. Veřejné workflow mají vlastní validační brány a stávající chráněný merge mechanismus. Nativní GitHub plánování závisí na příslušných proměnných; jejich skutečnou hodnotu ověřit v oprávněném prostředí. Nezapínat paralelní plánovače, neupravovat bezpečnostní přepínače, neslučovat zastaralý kandidát. Nezaměňovat úspěšný import, schválenou publikaci a skutečně dostupnou stránku.

Publikace BASIC na main mění data/nhl.json a vyvolá kontrolu věku brankářského exportu. Při věku alespoň 30 minut navazuje stávající LINEUPS. LINEUPS má vlastní plánovaný a ruční vstup a společnou concurrency skupinu pro své běhy. Veřejný historický audit má vlastní šestihodinový interval. Automatické slučování prověřuje přesný head, povinné kontroly, povolené soubory a stáří či úplnost dat proti main.

Ostrý průchod #606 → LINEUPS → #609 → Pages je potvrzený. Aktualizace SEASON v následném main 003ffcb změnila pouze hráčské statistiky, takže LINEUPS nespustila. Dlouhodobá pravidelnost a provozní stav Cloudflare vyžadují další samostatné pozorování.


## Testy a nasazení

- Frontend smoke: kontrola kanonických assetů, datových metadat, publikačních pravidel, bezpečnostních regresí, zdrojové aktuálnosti a browser smoke.
- Fan UI baseline: izolované fixture scénáře, nikoliv reálné uživatelské metriky.
- Node testy: tests/nhl-snapshot.test.mjs, tests/player-stats.test.mjs; runtime plánovače: public-nhl-scheduler-runtime.yml s izolovanými síťovými odpověďmi.
- GitHub Pages: potvrdit run na přesném merge SHA, úspěšný build a deploy; potom přímo ověřit URL, zdroje dat, navigaci a návrat v prohlížeči.
- Cloudflare: samostatně ověřit deployment a skutečné runtime logy; úspěšná CI simulace ani Pages deployment nepotvrzuje provoz Workeru.

PR #599: 8/8 CI před merge; merge `afb475c26bcf435366cb06aa8abf7eb571473770`; 4/4 CI po merge včetně Pages, run 48803233019. Zdrojový strom se zmenšil z 17 513 095 na 11 740 404 bajtů (32,96 %), všech 42 souborů v data/ beze změny. Nejde o změřenou rychlost webu. Přímá produkční kontrola a ověření Cloudflare zůstávají otevřené.

## Obnova

1. Identifikovat postižený kód nebo datový tok a aktuální head main; zaznamenat časy a skutečný stav publikačních workflow.
2. Pokud je nutný rollback kódu, připravit úzce zaměřený revert PR, ne reset main ani force push. Zachovat novější datové commity.
3. Nezasahovat do běžících importů; při incidentu plánovače před případným vypnutím ověřit aktivní dispatch, nerozhodnuté rezervace a konkurenční nativní běhy. Změny provozních přepínačů pouze podle samostatně schváleného incidentního postupu.
4. Zachovat classic.html jako kompatibilní vstup, neoznačovat jej za plnou náhradu hlavní aplikace.
5. Ověřit přesný diff, relevantní CI, Pages deployment a živou stránku po obnově. Předintegrační referenční záloha je popsána v historickém release checklistu; její existence není důkazem provedeného rollbacku.

## Další úklid

Inventář PR je v CONSOLIDATION_PR_INVENTORY.md. Před mazáním kódu ověřit dynamické odkazy, oba HTML vstupy, testy a skutečné chování. Neprovádět optimalizaci před laboratorním měřením s cold/warm cache. LCP, CLS, měřitelný INP, přenosy a dlouhé úlohy vykazovat odděleně od reálných uživatelských dat. Žádné nové služby ani experimentální aktivace nejsou součástí tohoto dokumentačního PR.

## 13C — omezená konsolidace CSS

Audit všech šesti externích CSS souborů našel pět skupin shodných pravidel ve stejných media podmínkách v art.css. Odstraněno šest dřívějších výskytů; poslední výskyty zůstávají na původních místech. Bez změny selektorů, hodnot nebo pořadí ostatních pravidel. Velikost art.css 115 110 → 114 797 bajtů (313 B úspora, nikoli změřený výkon). Změna vyžaduje nové CI na společném head; bez prohlížečové kontroly nejde o potvrzenou vizuální ekvivalenci. Rozsáhlejší úklid JS/CSS až podle měření a mapy závislostí.

## 14A — měřicí základna hlavního rozhraní

Existující fan-baseline workflow nyní spouští samostatný browser-native-performance.cjs. Tři cold/warm dvojice na šířce 390 a 1280 px, verzované veřejné snímky, lokální server, blokované externí HTTPS, bez síťového/CPU throttlingu. Zaznamenává FCP, pozorované LCP a CLS do konce pevného měřicího okna, dlouhé úlohy, lokální přenosy a počty požadavků, čas zobrazení Domů a přepnutí Zápasy/Statistiky/Aréna/Domů. Warm znamená opakovanou navigaci ve stejném kontextu, nikoli zaručený cache hit. INP není měřen. Hodnoty jsou laboratorní, nikoli produkční Core Web Vitals. Výstup native-performance.json a stručné NATIVE_PERF řádky v logu. Bez časových regresních limitů do získání výchozích výsledků. Žádné nové workflow ani produkční změny; výsledky zatím neověřeny.

### První platné měření 14A (referenční snímek před publikací #602)

GitHub Actions run 48806757767, job 150059090380, head `5bc86383805ada32528dad5bf56acb19ea44aed5`, artifact 16533243282. Všech 12 scénářů PASS. Mediány ze tří opakování:

| Viewport / návštěva | Domů ready (ms) | FCP (ms) | LCP (ms) | Pozorované CLS | Lokální přenos (B) |
|---|---:|---:|---:|---:|---:|
| 390 cold | 168.45 | 60 | 176 | 0 | 632195 |
| 390 warm | 89.92 | 52 | 100 | 0 | 74135 |
| 1280 cold | 185.17 | 84 | 212 | 0.04767 | 632195 |
| 1280 warm | 126.24 | 100 | 168 | 0.04267 | 74135 |

V každém scénáři 22 lokálních požadavků do konce počátečního okna, 21 resource entries, nulové dlouhé úlohy v tomto okně; warm 19 entries s nulovým transferSize a nenulovým encodedBodySize. Přepnutí Zápasy a návrat Domů bez dalších lokálních požadavků, Statistiky jeden, Aréna jeden až dva. Lokální přenos warm je o 88,27 % nižší. Jde o nezrychlený loopback bez externích HTTPS zdrojů, nikoli reálný mobilní výkon. INP není měřen. Následující změny porovnat na shodném snímku, stejných scénářích a podmínkách; po synchronizaci dat jde o novou referenci. Neoptimalizovat pouze na základě časů loopbacku.

### 14B — kontrolovaný experiment načítání rozšířených statistik

Výchozí head 2918f96c13a8e99d1837acb1be32bbd2f1c3cd57, run 48807080413, 12/12 scénářů PASS na snímku po #602. Mediány Domů mobile cold/warm 120,70/55,02 ms, desktop 119,59/81,98 ms; přenos 632195/74135 B, 22 počátečních požadavků. Rozšířené statistiky (25151 B) se v novém experimentu načítají pouze při vstupu do jejich sekce. Modul ani Classic se nemění. Sdílený pending promise zabraňuje souběžnému načtení, stávající ochrana seq potlačí pozdní přechod; neúspěšný skript je odstraněn a lze jej znovu načíst tlačítkem Obnovit. Regrese ověřuje nepřítomnost na Domů, jeden neúspěšný a jeden úspěšný požadavek a opakovaný vstup. Přínos musí potvrdit nové měření stejných scénářů a stejného datového snímku; samotný odklad bajtů není výsledkem měření. Pokud prohlížečové testy selžou, vrátit pouze 14B změny, ne data nebo dokumentaci.
