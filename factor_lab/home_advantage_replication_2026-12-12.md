# FACTOR LAB 07A · domácí výhoda na oddělených sezónách

| Trénink | Testovací období | Testovacích utkání | MAE bez domácího efektu | MAE s domácím efektem | Párová změna MAE a 95% týdenní interval |
| --- | --- | ---: | ---: | ---: | --- |
| 2024/25 | 2025/26 | 1 308 | 2,165 | 2,153 | −0,0125 [−0,0283, +0,0016] |
| 2024/25 a 2025/26 | 2026/27 do 11. prosince | 502 | 2,210 | 2,200 | −0,0103 [−0,0329, +0,0159] |

Na obou obdobích domácí korekce mírně snížila bodový odhad MAE. Oba intervaly zahrnují nulu. Sezóna 2025/26 je oddělený historický holdout. Dosavadní část 2026/27 už byla použita v původním výzkumu 07A a nyní slouží ke kontrole citlivosti.

Trénink 2024/25 zahrnul 1 306 domácích zápasů. Pro dva kluby se stejným Elo vyšla korekce +0,328 gólu. Po přidání sezóny 2025/26 do tréninku klesla na +0,230. Průměrný rozdíl skóre v plném holdoutu 2025/26 byl +0,129 gólu. Model bez domácího členu podstřeloval domácí rozdíl o +0,132 gólu [0,012, 0,268]. Bodové odhady připouštějí užitečný efekt, jeho velikost se ale mezi sezonami mění.

Oba modely používají stejná tréninková a testovací ID. Pouze druhý přidává konstantní člen pro domácí prostředí vedle rozdílu Elo. Obě regrese jsou fixované po tréninku. Elo se v testu aktualizuje jen z dřívějších zápasů, s šestihodinovou rezervou dostupnosti výsledku a s resetem při startu sezóny. Elo samotné při aktualizaci už obsahuje 35bodovou domácí korekci, takže analýza měří přínos dodatečného členu při predikci skóre. Neutrální a nejednoznačně značené lokality zůstávají mimo srovnání. Intervaly bootstrapují celé týdny. Zdrojem je retrospektivní oficiální rozpis NHL, který může obsahovat pozdější opravy. Jde o výzkumný výsledek vedle CORE 4.1 bez zásahu do modelové produkce.

Výpočet

```bash
python -m factor_lab.home_advantage_replication --schedule history/schedule-*.json --train 2024 --test 2025
```

Do složky `history` patří soubory odpovídající klíčům `source_sha256` ve strojovém reportu. Zdroj jednotlivých týdnů je endpoint `https://api-web.nhle.com/v1/schedule/YYYY-MM-DD`. Druhý výpočet používá navíc týdenní soubory do 10. prosince 2026, `--train 2024 2025` a `--test 2026`.

Výsledek zatím ponechává domácí korekci jako výzkumného kandidáta. Dalším srovnáním je jedna předem definovaná stabilní korekce s menší vahou a ověření proti časově shodné produkční referenci na dalším období.
