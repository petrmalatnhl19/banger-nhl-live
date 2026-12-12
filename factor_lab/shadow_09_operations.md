# CORE 4.3 Factor Lab 09 · izolovaný časový sběr

## Zmrazení

`shadow_freeze_09.json` obsahuje přímo parametry M0–M3 a SHA-256 zdrojových souborů i kódu. Fit M1–M3 používá dříve analyzované tréninkové utkání 2025/26 na totožném vzorku podle Factor Lab 08. M0 používá společný ligový průměr gólů. V manifestu je 928 tréninkových ID a konzervativní vyloučení všech 3 174 známých ID z kontrolovaných rozpisů a archivů včetně dříve zkoumaných prosincových zápasů. Vstupy mimo tento inventář musí současně splnit kickoff po zmrazení a patřit do explicitní kampaně. Parametry se čtou pouze ze souboru se shodným otiskem a shodnými otisky kódu.

Hlavní výsledek je párový rozdíl MAE rozdílu skóre M2 minus M1, praktické zlepšení nejméně 0,02 gólu a horní mez 95% týdenního intervalu pod nulou. Sekundární kontrola připouští bodové zhoršení MAE jednotlivých skóre nejvýše 0,01 gólu. Separátně se vykazují MAE domácích/hostů, úspěšnost mezi nerozhodnými a rozhodnými projekcemi pomocí pokrytí tipů a správnosti rozhodných tipů, pokrytí vzorku a týdenní rozdíly. M2 proti produkční CORE 4.2 se hodnotí pouze na její doložené, časově srovnatelné podmnožině. Kalibrace vyžaduje skutečné pravděpodobnostní výstupy.

## Spuštění na izolovaném Linuxu

Před aktivací určete existujícího správce izolovaného výzkumného executor poolu a samostatný trvalý adresář, přístupný jen výzkumu. Kampaň vytvoří jednou správce s budoucím začátkem v pondělí 00:00 UTC. Sběr trvá 16 kalendářních týdnů. Průběžný report zveřejňuje pouze počty, pokrytí, odmítnutí a integritu. Výsledek se uzavírá po konci kampaně s minimem 400 vyhodnotitelných zápasů a 12 zastoupených týdnů.

```bash
python3 -m factor_lab.shadow_collection prepare-campaign --root "$RESEARCH_DIR" --start FUTURE_UTC_MONDAY
python3 -m factor_lab.shadow_collection refresh --root "$RESEARCH_DIR"
python3 -m factor_lab.shadow_collection tick --root "$RESEARCH_DIR"
scripts/factor_lab_shadow_tick.sh "$RESEARCH_DIR" --core-dir "$READONLY_EXPORT_DIR" --lineup-dir "$REVIEWED_LINEUP_DIR"
python3 -m factor_lab.shadow_collection settle --root "$RESEARCH_DIR"
python3 -m factor_lab.shadow_collection monitor --root "$RESEARCH_DIR"
```

Doporučený časovač je lokální `refresh` jednou denně, `factor_lab_shadow_tick.sh` každých 10 minut a `settle` každou hodinu. Spusťte bez síťových schopností zápisu do Supabase. Operátorský monitor pracuje jen s lokálním JSON. Sběr je podmíněn připravenou kampaní; běžný `tick` bez přepínače `--write` ověřuje NHL a nic neukládá. Atomický zápis přes temp soubor a hard link zachovává první záznam. Zámek časovače omezuje souběh a zámek cache brání duplicitnímu stahování. Po pádu lze volání opakovat. Zmeškané okno se zpětně nevyplňuje. Monitor uvádí pokrytí z předem pozorovaných oficiálních utkání. Pokud stroj celý den neběžel, toto pokrytí samo o sobě nenahrazuje nezávislou kontrolu úplnosti rozpisu.

GitHub Actions ověřuje kód, neměnnost a prázdnou kampaň. Existující cloudový scheduler veřejných dat a CORE 4.3 V2 běží ve svých produkčních působnostech. Workflow z výzkumné větve samo nezaloží plánovaný běh na GitHubu a efemérní hosted runner nemá tuto trvalou lokální paměť. Cloudflare, MAIN, produkční V2 a Supabase se kvůli této etapě nemění. Pro rozběh stačí schválený existující Linux executor s veřejným čtením NHL a MoneyPuck, trvalým lokálním diskem a bez service role klíče, případně schválený read-only transport pro CORE. Rozpočtová hranice pro odsouhlasení je nejvýše jeden plný výstup MoneyPuck denně, dnes přibližně 125 MB přenosu a kolem 150 kB normalizovaného stavu na disk. Za 112 dní je to řádově 14 GB přenosu plus rozpis NHL a maximálně 20 MB normalizované cache. Skutečné účtování závisí na schváleném stávajícím runneru.

## Datová hranice

- Rozpis NHL a stav před utkáním se ověřují v aktuálním oficiálním programu a gamecenter. Je zachycen čas získání i SHA-256 surového zdroje. Předzápasový model vyřadí cílový výsledek, neuzavřený předchozí zápas a chybějící den rozpisu.
- Elo a odpočinek se počítají z předchozích dostupných dokončených utkání. xGF/xGA 5 na 5 se počítají z konzistentních řádků MoneyPuck obou klubů a s dříve stanovenou rezervou 48 hodin. Batch schraňuje normalizovanou sezonní kopii, zdrojový URL a SHA-256 originálu. Zdroj neposkytuje historický jednoznačný čas publikace každého řádku, proto se eviduje skutečný čas získání batch zdroje.
- Výstup `print-core-select --game GAME_ID` je omezený SELECT. Důvěryhodný operátor nebo schválený read-only transport doručí jeho skutečné pole JSON jako `GAME_ID.json` nejvýše 120 sekund od databázového času. CORE 4.1 se lokálně počítá se zmrazeným kandidátem. CORE 4.2 má vlastní produkční čas a musí spadat do stejného okna s nejvýše 15minutovým rozdílem. Chybějící srovnatelné CORE se vykáže jako odmítnuté a úsporný pár může vzniknout samostatně.
- Lokální složka `--lineup-dir` automaticky zařadí jen již ověřené manifesty konkrétního utkání a NHL ID. Podporuje čtveřici útoků, obranné dvojice, PP1/2, PK1/2, absence a explicitně ověřené náhrady. Vstupní status ověření určuje existující importer `LineupEvidence`. Podezření nebo aktuální týmový článek bez Game ID se nepřenáší do projekce. Automatický zdroj takto doložených sestav pro celou NHL zatím chybí.
- `goalie-timeline --goalie-game-ids PATH --snapshot-at UTC_INSTANT` sleduje, které finální stavy byly skutečně viděné před určeným snapshotem. Nový denní batch uchovává čas, URL a SHA původní NHL odpovědi podle každého finálního zápasu. Nástroj nevydává manifest pokrytí ani zpětně nevytváří historické časy. Existující konkrétní gate pro brankářský pilot dál ověřuje identitu, zdrojové součty a doložený časový manifest a používá koeficient 0,025.

## Ověření 12. prosince 2026

Lokální read-only batch získal 535 zápasů z oficiálního rozpisu, 1 026 konzistentních týmových řádků 5v5 MoneyPuck a 513 finálních stavů. V 17:45:13 českého času proběhl z těchto skutečných předzápasových vstupů jednorázový náhled M0–M3 pro BOS–NJD a CBJ–MTL. Obě ID byla již dříve použita v přípravě a jsou explicitně vyloučena. Úsporné výpočty a samostatné pilotní CORE 4.1 jsou zaznamenány v `shadow_09_live_rehearsal_2026-12-12.json`. Jejich rozdílné časy v rámci okna jsou uvedeny u každého bloku.

Čerstvé read-only exporty pro oba brankářské pokusy umožnily skutečně přepočítat CORE 4.1. Brankářský kandidát v obou případech skončil `missing_pregame_starter_observation`. Dříve identifikované mezery 55 historických časových záznamů se tím nezacelily. Nově uložený NHL batch je skutečně dnešní. Dokládá dostupnost finálních stavů od času dnešního sběru pro budoucí snapshoty. Archivované CORE 4.2 prognózy pro tyto dva zápasy měly čas přibližně 07:15 českého času, proto zůstaly mimo párové porovnání. Infrastruktura pro trvalou kampaň zůstala neaktivní.
