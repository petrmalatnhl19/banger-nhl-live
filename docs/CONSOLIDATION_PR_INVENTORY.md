# BANGER 13B — inventář otevřených PR

Stav 11. prosince 2026, main `afb475c26bcf435366cb06aa8abf7eb571473770`. Po sloučení #599: 24 otevřených PR. První stránka REST seznamu (per_page=100) obsahuje všechny uvedené položky; před #599 bylo ověřeno i prázdné pokračování. Toto je evidenční inventář, nikoliv hromadné schválení nebo uzavření. Částečně prozkoumané PR jsou označeny jako kandidáti, ne jako prokázané duplicity.

| PR | Kategorie / zjištění | Dispozice |
|---|---|---|
| #532 | Starší vol2-shell; změny classic.html + nový vol2-shell.css; hlavní index dnes nativní | Kandidát k archivaci po kontrole kompatibilního rozhraní |
| #512 | Automatický brankářský datový kandidát, tři JSON; main 09:09 UTC a 98 záznamů, kandidát 07:59 UTC a 82 | Neslučovat starý head; větev může znovu využít automatizace, neodstraňovat |
| #483–489 (7 PR) | Výzkumné etapy FACTOR LAB, draft | Zmrazeno; žádný zásah |
| #443 | Automatický diagnostický export; main 56 zápasů 18.–25.11., kandidát 63 zápasů 1.–9.12. | Nejde o prostou aktualizaci stejného rozsahu; uchovat, zvláštní kontrola |
| #385 | Rozsáhlá výzkumná větev sestav a speciálních týmů, první stránka 100 změn | Ponechat, posoudit jednotlivé funkce proti main |
| #379 | Audit zdrojů a aktuálnosti sestav, 14 souborů | Ponechat jako nedokončený audit; porovnat s novými importy |
| #375 | Tři dokumenty auditu oficiálních video embedů | Historická dokumentace; vyhodnotit zachování unikátní evidence |
| #353 | Kontrola stáří údajů; existující test-data-06.cjs v main cílí na classic.html, CI jej spouští | Částečně nahrazeno; ověřit zbývající diff před uzavřením |
| #279 | Android komentář; v main existují voice/android-commentary.js, dokumentace a browser testy | Kandidát k archivaci po porovnání všech změn |
| #274 | Bezpečnostní audit; v main dokument security274-minimal-integration.md popisuje selektivní přenos pouze TV fixu | Bezpečnostní zbytek ponechat draft; znovu ověřit aktuální oprávnění, žádná SQL změna |
| #270 | Historický experiment českého komentáře | Ponechat pro oddělené posouzení unikátní práce |
| #258 | Historický výzkum | Zmrazeno, obsah zatím neověřen |
| #230 | Historický experiment | Zmrazeno, obsah zatím neověřen |
| #132 | Historický výzkum | Zmrazeno, obsah zatím neověřen |
| #92 | Automatický kandidát novinek, jeden JSON; main 09:08 UTC, kandidát 08:17 UTC | Neslučovat starý head; automatizace může větev znovu využít |
| #34 | Historický výzkum | Zmrazeno, obsah zatím neověřen |
| #33 | Bezpečnostní SQL rozdíl: navrhuje rozšířit REVOKE i na anon/authenticated; main v tomto konkrétním souboru stále uvádí pouze PUBLIC | Neuzavírat; mapovat skutečně nasazené ACL a testy, nic neaplikovat |
| #7 | Jednosouborový testovací dokument kontroly branch protection | Kandidát k archivaci po ověření současných pravidel větve; zelené CI samo ochranu neprokazuje |

## Pravidla další práce

Nejsou evidovány žádné nové otevřené veřejné BASIC/SEASON/HISTORICAL kandidáty v tomto snímku. Automatické PR #512, #443 a #92 se mohou v čase aktualizovat, proto před rozhodnutím vždy ověřit nový head, data a aktivní workflow. Staré konfliktní větve neslučovat hromadně. Archivace/uzavření není mazání větve, ale i uzavření automatického PR může ovlivnit publikaci. Žádný PR z tohoto inventáře nebyl uzavřen. Pro definitivní uzavření je nutná kontrola náhrady, unikátních změn a závislostí.
