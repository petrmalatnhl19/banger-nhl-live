# FACTOR LAB 07D–07H · pokročilé týmové faktory

## Výsledky

| Faktor | 2025/26 · Δ MAE a 95% týdenní interval | 2026/27 · Δ MAE a 95% týdenní interval |
| --- | ---: | ---: |
| Elo nad domácí prostředí | −0,0442 [−0,0663, −0,0234] | −0,0841 [−0,1941, +0,0128] |
| Oficiální GF/GA | −0,0067 [−0,0127, −0,0006] | −0,0417 [−0,1010, +0,0277] |
| Oficiální střely pro/proti | −0,0183 [−0,0353, −0,0006] | −0,0404 [−0,0667, +0,0084] |
| 5v5 očekávané góly pro/proti | −0,0251 [−0,0366, −0,0124] | −0,0882 [−0,1322, −0,0080] |
| 5v5 skutečné góly pro/proti | −0,0079 [−0,0115, −0,0045] | −0,0231 [−0,0585, +0,0299] |
| Zakončení a defenzivní reziduum 5v5 | −0,0097 [−0,0219, +0,0026] | −0,0245 [−0,0445, +0,0030] |
| Síla soupeřů a očištěný výkon | +0,0232 [+0,0113, +0,0352] | +0,0054 [−0,0085, +0,0144] |
| Krátká forma a časově vážená forma | +0,0169 [+0,0049, +0,0312] | −0,0007 [−0,0231, +0,0288] |
| Přesilovka, oslabení a jejich četnost | +0,0045 [−0,0015, +0,0106] | −0,0035 [−0,0079, +0,0053] |
| Všechny skupiny proti Elo a domácímu prostředí | +0,0053 [−0,0180, +0,0310] | −0,0014 [−0,0568, +0,0502] |

Záporné hodnoty znamenají menší párovou chybu rozdílu skóre. Skupiny 07D přidávají metriku k Elo a domácímu prostředí. Skupiny 07E–07G přidávají faktor k této referenci a sezonním GF/GA. Všechny řádky v rámci jednoho období používají stejný tréninkový a testovací vzorek. Hlavní srovnání použilo 967 tréninkových a **928 z 1 308** testovacích utkání v 20 týdnech. Citlivost použila 928 tréninkových a **173 z 510** testovacích utkání v pěti týdnech. Požadavek nejméně 20 předchozích utkání pro obě strany vysvětluje velkou část vyloučení. Oficiální střely a speciální útvary měly samostatné pokrytí 981 a 183, úplný 5v5 blok 928 a 173. Časové rozdělení vylučuje překryv odhadu a testu. Obě testovací sezony už byly dříve analyzované, proto jsou zde vedené jako retrospektivní srovnání, bez statusu nedotčené validace.

- **07D · slibné.** 5v5 xG zlepšilo párové MAE v obou hodnoceních. Z dílčích veličin přispělo xGF v hlavním období −0,0169 a xGA v novější citlivosti −0,0855 gólu. Zakončení samotné bylo kolem nuly. Defenzivní reziduum mělo bodový přínos −0,0098 a −0,0247, ale společný interval zahrnoval nulu. Další test má použít úsporný 5v5 xG blok a měřit stabilitu přes více sezon.
- **07E · Elo slibné, další očištění nepotvrzené.** Model odečítal dříve dostupnou obranu soupeře od GF a dřívější ofenzivu soupeře od GA. Obtížnost rozpisu je průměr předchozího Elo posledních deseti soupeřů. Očištění společně s obtížností skóre v hlavním období zhoršilo. Očištěné GF korelovalo s hrubými GF **0,81 a 0,91**. Další test má vyhodnotit jednodušší korekci místo přidání všech tří ukazatelů.
- **07F · nestabilní.** Pro formu za 5/10/20 zápasů, časově váženou a sezonní formu vyšlo v hlavním období −0,0005 / +0,0039 / +0,0177 / +0,0073 / přibližně 0. Pětizápasová forma v novější části zlepšila MAE o 0,0050, ale odhad stojí na pěti týdnech. Sezonní forma je rozdíl GF a GA, který už je v referenci. Dvacetizápasová a vážená forma měly r = **0,94 a 0,97**. Zkoumat dál má smysl jeden krátký signál se samostatnou validací.
- **07G · nepotvrzené.** Zápasová četnost je oficiální počet příležitostí a oslabení, účinnost je součet přesilovkových gólů dělený příležitostmi a při oslabení podíl ubráněných příležitostí. Záznamy se musí shodovat s protější stranou v tomtéž utkání. Samostatné příspěvky PP%, PK%, počtu přesilovek a oslabení v hlavním vzorku byly +0,0033, +0,0019, +0,0027 a +0,0017. Další test by měl oddělit četnost od konverze a ověřit, zda konverze funguje po předsmrštění malých vzorků.
- **07H · zřejmá redundance.** Střely pro a 5v5 xGF korelovaly **0,86** v hlavním vzorku. Zakončení je přesně 5v5 GF minus xGF, analogicky u obrany. Po odebrání xG z plného modelu se změnilo MAE jen o +0,0001 a −0,0017. Tím se ukazuje překryv, i když xG samostatně vyšlo dobře. Po odebrání střel se hlavní plný model zlepšil o 0,0224. Plné kombinaci se přínos nepotvrdil. Vhodnějším dalším testem je pár předem zvolených nere­dundantních ukazatelů na novém období.

JSON výstup obsahuje matici Pearsonových korelací, samostatné příspěvky ukazatelů, veškeré ablace, pokrytí a SHA-256 vstupů. Současné oficiální výsledky a statistiky mají při rekonstrukci minimální zpoždění šest hodin od plánovaného startu. MoneyPuck má 48 hodin. Model používá pouze tehdy způsobilé dřívější zápasy a intervaly resamplují celé týdny. Moderní exporty mohou obsahovat pozdější opravy. Výsledky nemění váhy produkčního modelu.

Zdroje jsou [oficiální rozpis NHL](https://api-web.nhle.com/v1/schedule/2026-09-24), zápasové přehledy NHL [střely](https://api.nhle.com/stats/rest/en/team/summary), [přesilovky](https://api.nhle.com/stats/rest/en/team/powerplay) a [oslabení](https://api.nhle.com/stats/rest/en/team/penaltykill) a [MoneyPuck game level 5v5](https://moneypuck.com/data.htm).

## Brankářský pilot · transport a časový doklad

`python -m factor_lab.goalie_live_pilot --game GAME_ID --print-supabase-select` vypíše omezený samotný SELECT pro již existující read-only přístup. Důvěryhodný operátor spustí tento SELECT v Supabase a uloží pole vrácených řádků JSON.

`python -m factor_lab.goalie_live_pilot --game GAME_ID --mode LIVE_PILOT --supabase-export export.json --coverage valid-coverage.json --output pilot-GAME_ID.json` přijme tento výstup pouze pro požadované ID a nejvýše 120 sekund od databázového času. Soubor je důvěryhodný operátorský přenos z konektoru. Nepředstavuje nezávisle podepsané potvrzení databáze. Samotné časové okno se dál měří skutečným časem po načtení aktuálních zdrojů a porovnává se s oficiálním rozpisem. K dispozici zůstává standardní cesta přes psql.

Read-only SELECT přinesl pro oba nejbližší zápasy skutečné komponenty CORE 4.1 a osm brankářských snapshotů včetně serverového času. V požadovaném okně se při tomto běhu nenacházel žádný z těchto zápasů. Supabase historicky zaznamenala finální stav před relevantním snapshotem jen u 61 ze 116 potřebných odlišných utkání. Zbývajícím 55 chybí doložený časový článek. Kontrola identit, původ dat a časová pravidla zůstávají podmínkou živého páru. Koeficient 0,025 zůstává stejný.
