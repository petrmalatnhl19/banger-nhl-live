# Obnova publikace NHL

| Oblast | Import a kontrola | Publikace nebo archivace |
| --- | --- | --- |
| BASIC | `public-nhl-data.yml` | `public-nhl-merge-preview.yml`, pak GitHub Pages |
| SEASON | `public-nhl-season.yml` | Stejná kontrola a GitHub Pages |
| HISTORICAL | `public-nhl-historical.yml` | Stejná kontrola a GitHub Pages. Historie střídání má vlastní stav. |
| LINEUPS | `lineups.yml` | `lineups-auto-merge.yml`, pak GitHub Pages |
| GOALIES | `lineups.yml`; samostatná cesta `goalie-display-refresh.yml` | Ověř v konkrétním běhu zdroj, kontrolu a commit, který vydal export. |
| CORE 4.2 | Supabase cron `banger-nhl-collect` a `banger-nhl-finalize` | `nhl_prediction_archive` |
| CORE 4.3 | Supabase cron `banger-core43-shadow-capture` a `banger-core43-starter-evidence`, samostatné workflow a watchdog | Oddělené stínové tabulky v Supabase |

Cloudflare může spouštět veřejné workflow z `banger-public-nhl-scheduler`. Kód nastavuje pětiminutový cron a samostatnou koordinaci zveřejňování veřejných dat a sestav. Ověř aktivní verzi, logy, potvrzení spuštění a aktivní režim přímo v Cloudflare. GitHub run s typem `workflow_dispatch` dokládá spuštění workflow.

1. Zjisti SHA `main`, aktuální hlavu kandidáta a stav všech jeho kontrol. Rozliš čas importu, sloučení a skutečnou dostupnost souboru na Pages.
2. Pokud je kandidát za `main`, zkontroluj poslední běh kolektoru, ochrannou prodlevu a stav koordinátoru. Při ručním obnovení použij existující import z `main` po skončení aktivních běhů. Vyčkej na CI nového SHA a běžný publikační postup.
3. Pokud jsou údaje ve zdroji neúplné, identifikuj část importu a rozhodnutí validační brány v logu. Při konfliktu sestav prověř hráče a pozice na oficiální soupisce. U brankářů zkontroluj NHL ID utkání, soupeře, stranu a doklad potvrzení.
4. Po sloučení stáhni příslušný soubor z Pages a porovnej ho s commitem. Samotné úspěšné GitHub Actions ani čas v metadatech nepotvrzují dostupnost na Pages.
5. U neuzavřené rezervace ověř přesné ID běhu a jeho stav. Před opakováním zkontroluj, zda se původní spuštění prokazatelně neprovedlo. Ponech ochrany a aktivační přepínače, dokud není dopad změny ověřený.

Pro strojově čitelný stav spusť `python3 -m scripts.data_12_source_health_report --reliability <adresář-s-veřejnými-daty>`. Výstup řádně odlišuje čas kontroly, čas generování exportu a stáří zdrojové klubové projekce. Skutečné časy publikace, kandidáty a archiv doplň z nezávislých ověření GitHub Actions, Pages a Supabase.
