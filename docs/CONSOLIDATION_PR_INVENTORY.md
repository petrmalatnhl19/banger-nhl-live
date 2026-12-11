# Konsolidace 13 — inventář PR

11. prosince 2026. Snímek před konsolidačním PR na main `003ffcba816917494d64c9d41bc7b8ab4f5249cb`. REST seznam měl 22 otevřených PR, druhá stránka byla prázdná. Po uzavření #7 zůstalo z tohoto snímku 21. Stránkování seznamu změn bylo provedeno i pro rozsáhlé větve.

Sloupce uvádějí počet souborů v diffu, počet stejných cest v main a počet identických blobů na stejných cestách. Přejmenované nebo přepracované náhrady popisuje poslední sloupec.

| PR | Kategorie | Diff / cesta / shodný blob | Dispozice |
|---|---|---:|---|
| [#532](https://github.com/petrmalatnhl19/banger-nhl-live/pull/532) | Konfliktní starší návrh | 2 / 1 / 0 | Nativní Analytika běží v indexu. Dva soubory upravují staré Classic a jeho vlastní CSS. Zachovat do samostatné kontroly kompatibilních detailů. |
| [#489](https://github.com/petrmalatnhl19/banger-nhl-live/pull/489) | Historický experiment FACTOR LAB | 6 / 0 / 0 | Samostatné moduly a analytické důkazy. Ponechat zmrazené. |
| [#488](https://github.com/petrmalatnhl19/banger-nhl-live/pull/488) | Historický experiment FACTOR LAB | 15 / 0 / 0 | Samostatné moduly a analytické důkazy. Ponechat zmrazené. |
| [#487](https://github.com/petrmalatnhl19/banger-nhl-live/pull/487) | Historický experiment FACTOR LAB | 8 / 0 / 0 | Samostatné moduly a analytické důkazy. Ponechat zmrazené. |
| [#486](https://github.com/petrmalatnhl19/banger-nhl-live/pull/486) | Historický experiment FACTOR LAB | 8 / 0 / 0 | Samostatné moduly a analytické důkazy. Ponechat zmrazené. |
| [#485](https://github.com/petrmalatnhl19/banger-nhl-live/pull/485) | Historický experiment FACTOR LAB | 12 / 0 / 0 | Samostatné moduly a analytické důkazy. Ponechat zmrazené. |
| [#484](https://github.com/petrmalatnhl19/banger-nhl-live/pull/484) | Historický experiment FACTOR LAB | 9 / 0 / 0 | Samostatné moduly a analytické důkazy. Ponechat zmrazené. |
| [#483](https://github.com/petrmalatnhl19/banger-nhl-live/pull/483) | Historický experiment FACTOR LAB | 10 / 0 / 0 | Samostatné moduly a analytické důkazy. Ponechat zmrazené. |
| [#385](https://github.com/petrmalatnhl19/banger-nhl-live/pull/385) | Platná nedokončená práce | 119 / 4 / 0 | Projekce a část ověřených sestav už běží. Větev má rozsáhlé unikátní důkazy a testy herních sestav. |
| [#379](https://github.com/petrmalatnhl19/banger-nhl-live/pull/379) | Platná nedokončená práce | 14 / 1 / 0 | Main publikuje vlastní diagnostiku aktuálnosti. Větev doplňuje adaptéry, zdrojová oprávnění a dry-run. |
| [#375](https://github.com/petrmalatnhl19/banger-nhl-live/pull/375) | Historický audit | 3 / 0 / 0 | Tři dokumenty obsahují samostatné důkazy a rozhodnutí k video embedům. Ponechat. |
| [#353](https://github.com/petrmalatnhl19/banger-nhl-live/pull/353) | Částečně nahrazená změna | 4 / 4 / 0 | Main přidal kontrolu stáří zdrojů, dat zápasu a testy. Staré změny současně sahají do odlišného vstupu index.html. Ponechat kvůli zbývajícímu diffu. |
| [#279](https://github.com/petrmalatnhl19/banger-nhl-live/pull/279) | Částečně nahrazená změna | 14 / 9 / 4 | Lokální Android TTS existuje v main. Větev navíc odpojuje starší hlasové komponenty a upravuje starý index. Ponechat. |
| [#274](https://github.com/petrmalatnhl19/banger-nhl-live/pull/274) | Bezpečnostně důležitá změna | 238 / 2 / 0 | Jen dílčí TV oprava byla převzata. Zbytek zahrnuje nezávislé bezpečnostní testy, SQL a důkazy. Ponechat. |
| [#270](https://github.com/petrmalatnhl19/banger-nhl-live/pull/270) | Historický experiment | 8 / 1 / 0 | Vlastní modul a worker komentáře. Ponechat. |
| [#258](https://github.com/petrmalatnhl19/banger-nhl-live/pull/258) | Historický experiment | 41 / 1 / 0 | Unikátní kód a výsledky hodnocení, vlastní workflow. Ponechat. |
| [#230](https://github.com/petrmalatnhl19/banger-nhl-live/pull/230) | Historický experiment | 198 / 0 / 0 | Samostatný dry-run, audit provenance a podpisů. Ponechat bez aktivace. |
| [#132](https://github.com/petrmalatnhl19/banger-nhl-live/pull/132) | Historický experiment | 3 / 0 / 0 | Samostatná read-only evaluace a testy. Ponechat. |
| [#92](https://github.com/petrmalatnhl19/banger-nhl-live/pull/92) | Aktivní automatický datový PR | 1 / 1 / 0 | Pouze nhl_news.json. Větev patří automatizaci, bez zásahu. |
| [#34](https://github.com/petrmalatnhl19/banger-nhl-live/pull/34) | Historický experiment | 3 / 0 / 0 | Samostatný research engine a testy. Ponechat. |
| [#33](https://github.com/petrmalatnhl19/banger-nhl-live/pull/33) | Bezpečnostně důležitá změna | 1 / 1 / 0 | Rozdílný rozsah REVOKE pro anon/authenticated musí projít samostatným ověřením oprávnění. |
| [#7](https://github.com/petrmalatnhl19/banger-nhl-live/pull/7) | Uzavřený testovací PR | 1 / 0 / 0 | Pouze poznámka k povinným checks. Běžné PR již spouštějí frontend-smoke a browser-smoke, ochrana odmítla nezařazené kontroly u #443. |

#443 byl mezitím ověřen proti NHL a automaticky sloučen. Zastaralý #512 byl uzavřen po nahrazení jeho publikační cesty v #607. Automatický #609 byl sloučen a nasazen na Pages.
