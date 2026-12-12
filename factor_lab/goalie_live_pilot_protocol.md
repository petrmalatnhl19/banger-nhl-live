# FACTOR LAB 06J–06M — izolovaný pilot CORE 4.1 a brankářského kandidáta

Sběr pro definitivní validaci je vypnutý. Tento pilot může běžet jednorázově z místního prostředí s existujícím read-only připojením PostgreSQL a s přístupem k oficiálním soupiskám NHL.

## Výpočet a zdroje

Izolovaný výpočet reprodukuje nasazenou verzi 28 sběrače `nhl-prediction-collect` k 12. prosinci 2026. Pevné váhy jsou xG4 0,40, Goalie 3.2 0,25, Special Teams 3.3 0,20 a Form 3.1 0,15. Platné jsou obě skóre od 0,4, povinná je xG4 a alespoň jedna další složka. Goalie 3.2 má příznak `goalie_data_missing=false` a nejméně 30 střel na každé straně. Renormalizuj váhy platných komponent a omez výsledky na 0,4 až 6,0. Izolovaná verze navíc vylučuje komponentu vytvořenou po skutečném přijetí archivního řádku a vyžaduje doložený oficiální rozpis a čas výpočtu T−75 až T−45. Cílový čas je T−60.

Archivní test pracuje s historicky skutečně přijatými složkami CORE 4.1. Na 279 skutečných řádcích dal 279 shod při toleranci 1e−9. Největší rozdíl byl 6,22e−15 gólu. Tento audit ověřuje matematiku na přijatých složkách. Neověřuje důvěryhodnost všech původně odmítnutých historických vstupů.

## Příkazy

```bash
python -m factor_lab.goalie_live_pilot --audit-archived --bundle core41-parity.json
python -m factor_lab.goalie_live_pilot --mode RECONSTRUCTED --bundle inputs.json --game NHL_GAME_ID --cutoff ISO_UTC
python -m factor_lab.goalie_live_pilot --mode LIVE_PILOT --game NHL_GAME_ID --coverage verified-coverage.json --output pilot-NHL_GAME_ID.json
```

- Live režim používá `psql` s existujícím read-only připojením podle běžné konfigurace klienta. Jediný SQL export používá transakci `READ ONLY`. Zápas musí být v předzápasovém archivu se stavem pending. Režim zaznamená skutečný čas přijetí exportu, získá původní odpovědi aktuálních soupisek NHL a použije nový skutečný čas výpočtu. Přijme oficiální přesměrování pouze se stejným klubem a ročníkem cílového zápasu. Output je volitelný lokální exkluzivní zápis se SHA-256. Shodné opakování je idempotentní, konflikt soubor nepřepisuje.
- `verified-coverage.json` obsahuje seznam řádků s původním `id` brankářského snapshotu, `coverage_manifest` a `coverage_source_sha256`. Doloží se zdrojové odehrané hry, NHL ID, klub, SA, GA a skutečné časy publikace a přijetí. Z existujících databázových kumulativních řádků tuto evidenci nelze odvodit. Chybějící důkaz vede k odmítnutí kandidáta.
- Režim `RECONSTRUCTED` používá export s časem jeho skutečného přijetí. `SIMULATED` ověřuje pozitivní i odmítací cestu na fixture. `LIVE_PILOT` je samostatný původ předzápasového měření s výslovným vyloučením z prospektivní validace. Vnitřní brankářský gate zůstává v režimu dry-run. Každé Game ID použité k pilotnímu ladění zařaď před zmrazením do definitivního inventáře vyloučení.
- Dne 12. prosince v 12:07 českého času skutečný export BOS–NJD správně skončil jako `core41_outside_pregame_window`. BOS–NJD i CBJ–MTL měly okno 17:45–18:15 českého času. Párovou simulaci gate přijal. Výpočet na skutečných datech v pilotním okně čeká na živý jednorázový pokus a na ověřený týmový ledger.

## Velikost vzorku a časová závislost

Pilotní analýza přijímá nejméně 160 unikátních způsobilých pilotních zápasů v nejméně 12 zastoupených NHL kalendářních týdnech. Má dodat odhad rozptylu a týdenní závislosti, přehled odmítnutí a reálné pokrytí všech plánovaných utkání podle stavů confirmed, mixed a projected. Nezávislý vzorek nebude obsahovat pilotní zápasy. Primární veličina je párový rozdíl MAE na zápas, kandidát minus CORE 4.1. Praktický práh zůstává 0,01 gólu.

`goalie_pilot_statistics.planning_estimate` odhadne marginální směrodatnou odchylku, poměr týdenní shlukové variance k IID varianci a orientační N pro 80% sílu vůči nulovému efektu při skutečném efektu 0,01. Pro definitivní výběr N zohledni interval nejistoty odhadu, očekávaný počet týdnů při skutečném pokrytí a podmínku praktického efektu. Síla vůči nule a pravděpodobnost současného splnění praktického kritéria jsou různé veličiny. Původní návrh 300 je plánovací hodnota. Požadavek na definitivní N zůstává otevřený, dokud nevzniknou skutečná pilotní data.

## Stav integrace

Integrace kódu umožňuje izolovaný pilot. Prospektivní aktivace zůstává pod původními podmínkami. Vyžaduje doložený průchod autentického páru, kompletní týmově svázané GA a SA, úplný inventář předchozích expozic, pevné N a okamžik zmrazení. Koeficient kandidáta zůstává 0,025.

Archivní export pro audit parity lze reprodukovat SELECTem. Ulož pole výsledných řádků jako JSON.

```sql
select p.game_id, p.core41_home, p.core41_away,
       (select jsonb_agg(jsonb_build_object('model', x->'model', 'away', x->'away', 'home', x->'home'))
        from jsonb_array_elements(p.core41_factors->'inputs') x) as inputs
from nhl_prediction_archive p
where p.core41_predicted_at is not null
order by p.game_id;
```
